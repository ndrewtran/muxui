import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Select, Tree } from '../../generated/index.mjs';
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
const presets = [...new Set([...themes.matchAll(/\[data-muxui-theme='([a-z-]+)'\]/gu)].map(([, id]) => id))];
const scopes = [null, ...presets].flatMap((preset) => ['light', 'dark'].map((scheme) => ({
  name: `${preset ?? 'default'} ${scheme}`,
  attributes: `${preset ? `data-muxui-theme="${preset}" ` : ''}data-muxui-color-scheme="${scheme}"`,
})));
const canvas = 'var(--muxui-semantic-surface-canvas)';
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${stylesheet}</style><style>${themes}</style></head><body style="margin:0">`
  + scopes.map(({ name, attributes }) => `<section ${attributes} data-scope="${name}" style="background:${canvas};padding:8px;width:320px">${tree}${select}</section>`).join('')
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
 * Runs in the page: each chevron matching `selector`, its colour and the surface below it, composited through a canvas over white
 * so every engine resolves colour functions alike, and the colour of Select's arrow in its scope. The surface is every background
 * from the root down to the toggle.
 */
function chevrons(selector = '.muxui-tree__toggle') {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (layers) => {
    context.globalAlpha = 1;
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1, 1);
    for (const color of layers) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  return [...document.querySelectorAll(selector)].map((toggle) => {
    const layers = [];
    for (let node = toggle; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
    const scope = toggle.closest('[data-scope]');
    const row = toggle.closest('.muxui-tree__item');
    const color = getComputedStyle(toggle.querySelector('svg')).color;
    return {
      scope: scope.dataset.scope,
      row: row.dataset.key,
      text: getComputedStyle(row).color,
      fill: getComputedStyle(toggle).backgroundColor,
      color,
      arrow: getComputedStyle(scope.querySelector('.muxui-select__arrow')).color,
      chevron: paint([...layers, color]),
      ground: paint(layers),
    };
  });
}

for (const engine of browserEngines()) {
  test(`Tree chevron reaches 3:1 on its row at rest, hovered and selected, in every preset and scheme in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      await tab.setContent(page);
      await tab.evaluate(hover);
      const rows = await tab.evaluate(chevrons);
      assert.equal(rows.length, scopes.length * items.length, 'every scope draws every row');
      const below = rows.flatMap(({ scope, row, chevron, ground }) => {
        const ratio = contrastRatio(chevron, ground);
        return ratio < 3 ? [`${scope} ${row}: ${ratio.toFixed(2)}`] : [];
      });
      assert.deepEqual(below, []);
      const unlike = rows.filter(({ row, color, arrow }) => !row.includes('selected') && color !== arrow).map(({ scope, row, color, arrow }) => `${scope} ${row}: ${color}, arrow ${arrow}`);
      assert.deepEqual(unlike, [], 'an unselected row\'s chevron paints Select\'s arrow colour');
      const offText = rows.filter(({ row, color, text }) => row.includes('selected') && color !== text).map(({ scope, row, color, text }) => `${scope} ${row}: ${color}, text ${text}`);
      assert.deepEqual(offText, [], 'a selected row\'s chevron paints the row\'s text colour');
    } finally {
      await browser.close();
    }
  });

  test(`a hovered or pressed Tree chevron stays on its row's fill under forced colours in ${engine}`, { skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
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
          const [read] = await tab.evaluate(chevrons, selector);
          assert.equal(read.fill, 'rgba(0, 0, 0, 0)', `${colorScheme} ${state}: the toggle has no fill of its own`);
          // With no fill of its own the toggle shows the row's Highlight fill, and the chevron paints the row's HighlightText, the
          // system's own pair, whatever contrast the palette gives it.
          const rowText = await tab.locator(selector).evaluate((node) => getComputedStyle(node.closest('.muxui-tree__item')).color);
          assert.equal(read.color, rowText, `${colorScheme} ${state}: the chevron paints the row's text`);
          // Chromium emulates one fixed palette; Firefox draws the platform's own, so there the chevron only has to differ from its ground.
          assert.ok(contrastRatio(read.chevron, read.ground) > (engine === 'chromium' ? 2 : 1), `${colorScheme} ${state}: the chevron stays visible`);
        }
        await tab.mouse.up();
      }
    } finally {
      await browser.close();
    }
  });
}
