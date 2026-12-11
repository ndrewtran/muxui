import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Select, Tree } from '../../generated/index.mjs';
import { MUXUI_THEME_ACTION_BACKGROUNDS, MUXUI_THEME_PRESETS } from '../../generated/themes.mjs';
import { contrastRatio } from '../support/contrast.mjs';
import { browserEngines, launchBrowser, packageRoot } from './harness.mjs';

// The Tree's disclosure chevron is a graphic that tells the row expands, so it reaches 3:1 against the surface it is drawn on
// (WCAG 1.4.11): at rest, on a hovered row, on a selected row and on a hovered selected row, in both schemes of the default theme
// and of every theme preset. On an unselected row it paints Select's arrow colour in each of those scopes, and on a selected row
// the row's own text colour. Under forced colours a hovered or pressed chevron on a selected row keeps a transparent toggle, so
// it paints the row's HighlightText on the row's Highlight fill in either system palette instead of vanishing into a ButtonFace
// fill.
const items = ['rest', 'hovered', 'selected', 'hovered-selected'].map((id) => ({ id, label: id, children: [{ id: `${id}-child`, label: 'Child' }] }));
const tree = renderToString(React.createElement(Tree, {
  'aria-label': 'Chevron contrast',
  items,
  selectionMode: 'multiple',
  defaultSelectedIds: ['selected', 'hovered-selected'],
}));
const select = renderToString(React.createElement(Select, { label: 'Fruit', placeholder: 'Pick a fruit', items: [{ id: 'apple', label: 'Apple' }] }));
const [stylesheet, themes] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));
// Every preset the package ships, so a preset whose stylesheet rule goes missing still has a scope here, and fails. Each preset
// scope sits inside another preset whose action colours differ in both schemes, so a scope its own rule misses shows that
// preset's palette, not the default theme's, which can match its own.
const presets = MUXUI_THEME_PRESETS.map(({ id }) => id);
const actions = (preset) => Object.values(MUXUI_THEME_ACTION_BACKGROUNDS[preset]);
const around = (preset) => presets.find((other) => actions(other).every((color, index) => color !== actions(preset)[index]));
const scopes = [null, ...presets].flatMap((preset) => ['light', 'dark'].map((scheme) => ({
  name: `${preset ?? 'default'} ${scheme}`,
  preset,
  scheme,
  around: preset && around(preset),
  attributes: `${preset ? `data-muxui-theme="${preset}" ` : ''}data-muxui-color-scheme="${scheme}"`,
})));
const canvas = 'var(--muxui-semantic-surface-canvas)';
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${stylesheet}</style><style>${themes}</style></head><body style="margin:0">`
  + scopes.map(({ name, attributes, around }) => {
    const section = `<section ${attributes} data-scope="${name}" style="background:${canvas};padding:8px;width:320px">${tree}${select}</section>`;
    return around ? `<div data-muxui-theme="${around}">${section}</div>` : section;
  }).join('')
  // The system's selected-item pair on the system's Canvas, as forced colours draw a selected row: HighlightText on Highlight.
  + '<div style="forced-color-adjust:none;background:Canvas"><div id="system-highlight" style="background:Highlight;color:HighlightText">Highlight</div></div>'
  + '</body></html>';

/** Runs in the page: marks the hovered rows and their toggles, as React Aria does, and lets the fill transitions settle. */
async function hover() {
  for (const row of document.querySelectorAll('.muxui-tree__item[data-key^="hovered"]')) {
    row.setAttribute('data-muxui-state-hovered', 'true');
    row.querySelector('.muxui-tree__toggle').setAttribute('data-muxui-state-hovered', 'true');
  }
  await Promise.all(document.getAnimations().map((animation) => {
    animation.finish();
    return animation.finished;
  }));
}

/**
 * Runs in the page: what each chevron matching `selector` paints and the surface below it, composited through a canvas over
 * white so every engine resolves colour functions alike, with what Select's arrow paints in its scope. The surface is every
 * background from the root down to the toggle. An icon paints its path's stroke at the product of every opacity from the
 * path up to the root, and paints nothing when hidden, stroked with none or at no width, or with no rendered geometry: a path
 * under `display: none`, or one with an empty outline, still computes a stroke and an opacity. The first has no client rect;
 * the second has an empty `getBBox()`, though Firefox's client rect still counts its stroke. Chromium and WebKit still report
 * a path's geometry when its `<svg>` has collapsed to nothing, so the `<svg>` needs a box too. Also each scope's action
 * background, to prove its preset is in force, and the system's Highlight pair drawn on the page.
 */
function chevrons(selector = '.muxui-tree__toggle') {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (layers, top) => {
    context.globalAlpha = 1;
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1, 1);
    for (const color of layers) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    if (top) {
      context.globalAlpha = top.opacity;
      context.fillStyle = top.stroke;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  const backgrounds = (element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
    return layers;
  };
  const ink = (icon) => {
    const path = icon.querySelector('path');
    const style = getComputedStyle(path);
    const stroke = /currentcolor/iu.test(style.stroke) ? style.color : style.stroke;
    let opacity = Number(style.strokeOpacity);
    for (let node = path; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    const rect = path.getBoundingClientRect();
    const box = path.getBBox();
    const canvas = path.ownerSVGElement.getBoundingClientRect();
    const shaped = canvas.width > 0 && canvas.height > 0 && (rect.width > 0 || rect.height > 0) && (box.width > 0 || box.height > 0);
    const drawn = shaped && style.visibility === 'visible' && stroke !== 'none' && Number.parseFloat(style.strokeWidth) > 0;
    return { stroke, opacity: drawn ? opacity : 0 };
  };
  const swatch = document.getElementById('system-highlight');
  const rows = [...document.querySelectorAll(selector)].map((toggle) => {
    const layers = backgrounds(toggle);
    const scope = toggle.closest('[data-scope]');
    const row = toggle.closest('.muxui-tree__item');
    const drawn = ink(toggle.querySelector('svg'));
    return {
      scope: scope.dataset.scope,
      row: row.dataset.key,
      text: getComputedStyle(row).color,
      fill: getComputedStyle(toggle).backgroundColor,
      ink: drawn,
      arrow: ink(scope.querySelector('.muxui-select__arrow')),
      chevron: paint(layers, drawn),
      ground: paint(layers),
    };
  });
  const scopes = Object.fromEntries([...document.querySelectorAll('[data-scope]')].map((scope) => [
    scope.dataset.scope,
    paint([getComputedStyle(scope).getPropertyValue('--muxui-semantic-action-background')]),
  ]));
  const system = { highlight: paint(backgrounds(swatch)), highlightText: paint(backgrounds(swatch), { stroke: getComputedStyle(swatch).color, opacity: 1 }) };
  return { rows, scopes, system };
}

const hex = (value) => {
  const [r, g, b] = [1, 3, 5].map((start) => Number.parseInt(value.slice(start, start + 2), 16));
  return { r, g, b };
};

for (const engine of browserEngines()) {
  test(`Tree chevron reaches 3:1 on its row at rest, hovered and selected, in every preset and scheme in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      await tab.setContent(page);
      await tab.evaluate(hover);
      const { rows, scopes: palettes } = await tab.evaluate(chevrons);
      // Each preset's palette is in force in its scope, so the rows below measure that preset.
      const unthemed = scopes.filter(({ preset }) => preset).filter(({ name, preset, scheme }) => {
        const { r, g, b } = palettes[name] ?? {};
        const expected = hex(MUXUI_THEME_ACTION_BACKGROUNDS[preset][scheme]);
        return r !== expected.r || g !== expected.g || b !== expected.b;
      }).map(({ name }) => name);
      assert.deepEqual(unthemed, [], 'each preset scope draws its own palette');
      assert.equal(rows.length, scopes.length * items.length, 'every scope draws every row');
      const below = rows.flatMap(({ scope, row, chevron, ground }) => {
        const ratio = contrastRatio(chevron, ground);
        return ratio < 3 ? [`${scope} ${row}: ${ratio.toFixed(2)}`] : [];
      });
      assert.deepEqual(below, []);
      const unlike = rows.filter(({ row, ink, arrow }) => !row.includes('selected') && (ink.stroke !== arrow.stroke || ink.opacity !== arrow.opacity))
        .map(({ scope, row, ink, arrow }) => `${scope} ${row}: ${JSON.stringify(ink)}, arrow ${JSON.stringify(arrow)}`);
      assert.deepEqual(unlike, [], 'an unselected row\'s chevron paints Select\'s arrow colour');
      const offText = rows.filter(({ row, ink, text }) => row.includes('selected') && (ink.stroke !== text || ink.opacity !== 1))
        .map(({ scope, row, ink, text }) => `${scope} ${row}: ${JSON.stringify(ink)}, text ${text}`);
      assert.deepEqual(offText, [], 'a selected row\'s chevron paints the row\'s text colour');
    } finally {
      await browser.close();
    }
  });

  test(`a hovered or pressed Tree chevron stays on its row's fill under forced colours in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      for (const colorScheme of ['light', 'dark']) {
        await tab.emulateMedia({ forcedColors: 'active', colorScheme });
        await tab.setContent(page);
        const selector = '[data-scope="default light"] .muxui-tree__item[data-key="selected"] .muxui-tree__toggle';
        const toggle = tab.locator(selector);
        // A real pointer over the toggle, for `:hover` and `:active`, and React Aria's state attributes.
        await toggle.hover();
        for (const state of ['hovered', 'pressed']) {
          if (state === 'pressed') await tab.mouse.down();
          await toggle.evaluate((node, name) => node.setAttribute(`data-muxui-state-${name}`, 'true'), state);
          const { rows: [read], system } = await tab.evaluate(chevrons, selector);
          assert.equal(read.fill, 'rgba(0, 0, 0, 0)', `${colorScheme} ${state}: the toggle has no fill of its own`);
          // With no fill of its own the toggle shows the row's Highlight fill, and the chevron paints the row's HighlightText: the
          // system's own pair, as the swatch on the same page draws it, whatever contrast the palette gives it.
          const rowText = await tab.locator(selector).evaluate((node) => getComputedStyle(node.closest('.muxui-tree__item')).color);
          assert.deepEqual(read.ink, { stroke: rowText, opacity: 1 }, `${colorScheme} ${state}: the chevron paints the row's text`);
          assert.deepEqual(read.ground, system.highlight, `${colorScheme} ${state}: the chevron sits on the system's Highlight`);
          assert.deepEqual(read.chevron, system.highlightText, `${colorScheme} ${state}: the chevron paints the system's HighlightText`);
        }
        await tab.mouse.up();
      }
    } finally {
      await browser.close();
    }
  });
}
