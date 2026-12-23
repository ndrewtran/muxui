import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Button, IconButton } from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, packageRoot } from './harness.mjs';

// Button's outline variant: a transparent Button in neutral's box with a 1px line inside it, whose colour is its own theme role.
// Runs in every engine named by MUXUI_BROWSER_ENGINES.
const h = React.createElement;
const [generatedStyles, generatedThemes] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));
const sizes = ['xs', 'sm', 'md', 'lg'];
const outlineDocument = (body, scheme = 'light') => `<!doctype html><html data-muxui-color-scheme="${scheme}" data-muxui-motion="reduced"><head><style>${generatedStyles}</style><style>${generatedThemes}</style></head><body>${renderToString(body)}</body></html>`;
const plus = () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'aria-hidden': 'true' }, h('path', { d: 'M5 12h14M12 5v14' }));
const outlineBoxes = h('div', null, ...sizes.flatMap((size) => ['neutral', 'outline'].map((variant) => h('div', { key: `${size}-${variant}`, 'data-boxes': `${size}-${variant}` },
  h(Button, { variant, size }, 'Create post'),
  h(Button, { variant, size, icon: plus() }, 'Create post'),
  h(Button, { variant, size, icon: plus(), pending: true }, 'Create post'),
  h(Button, { variant, size, icon: plus(), pending: true, showTextWhileLoading: true }, 'Create post'),
  h(IconButton, { variant, size, 'aria-label': 'Create post' }, plus())))));
const presetThemes = [...new Set([...generatedThemes.matchAll(/data-muxui-theme='([\w-]+)'/gu)].map(([, name]) => name))];
const lineSurfaces = ['background', 'canvas', 'subtle', 'raised'];
const outlineThemes = h('div', null, ...[undefined, ...presetThemes].flatMap((theme) => ['light', 'dark'].map((scheme) => h('section', { key: `${theme}-${scheme}`, 'data-muxui-theme': theme, 'data-muxui-color-scheme': scheme, style: { background: 'var(--muxui-semantic-surface-background)' } },
  ...lineSurfaces.map((surface) => h('div', { key: surface, 'data-case': `${theme ?? 'default'} ${scheme} ${surface}`, style: { background: `var(--muxui-semantic-surface-${surface})` } }, h(Button, { variant: 'outline' }, 'Create post')))))));

// Runs in the page: each surface's line and label contrast at rest and on the variant's own hover and pressed fills. The colours are
// composited on a canvas, so every engine's colour syntax reads alike.
function outlineContrast() {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const luminance = (...fills) => {
    context.clearRect(0, 0, 1, 1);
    for (const fill of fills) { context.fillStyle = fill; context.fillRect(0, 0, 1, 1); }
    const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (one, two) => (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
  return [...document.querySelectorAll('[data-case]')].flatMap((panel) => {
    const button = panel.querySelector('.muxui-button');
    const { outlineColor, color, backgroundColor } = getComputedStyle(button);
    const probe = button.appendChild(document.createElement('i'));
    const fill = (state) => { probe.style.backgroundColor = `var(--muxui-button-background-${state})`; return getComputedStyle(probe).backgroundColor; };
    return Object.entries({ rest: backgroundColor, hover: fill('hover'), pressed: fill('pressed') }).map(([state, tint]) => {
      const ground = [getComputedStyle(panel.parentElement).backgroundColor, getComputedStyle(panel).backgroundColor, tint];
      return { name: `${panel.dataset.case} ${state}`, line: ratio(luminance(...ground), luminance(...ground, outlineColor)), label: ratio(luminance(...ground), luminance(...ground, color)) };
    });
  });
}

for (const engine of browserEngines()) {
  test(`An outline Button in ${engine}`, { timeout: 60_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const paint = (id) => tab.locator(id).evaluate((button) => {
        const { backgroundColor, color, boxShadow, outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(button);
        return { background: backgroundColor, color, shadow: boxShadow, line: `${outlineStyle} ${outlineWidth} ${outlineOffset}`, lineColor: outlineColor };
      });
      const resolved = (...values) => tab.evaluate((colours) => colours.map((value) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.backgroundColor = value;
        const colour = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return colour;
      }), values);

      await t.test('has neutral\'s box at every size, with an icon, pending and as an IconButton', async () => {
        await tab.setContent(outlineDocument(outlineBoxes));
        await awaitFontsAndFrames(tab);
        const boxes = await tab.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-boxes]')].map((row) => [row.dataset.boxes, [...row.children].map((button) => { const { width, height } = button.getBoundingClientRect(); return [width, height]; })])));
        for (const size of sizes) {
          assert.equal(boxes[`${size}-outline`].length, 5);
          assert.deepEqual(boxes[`${size}-outline`], boxes[`${size}-neutral`], size);
        }
      });

      await t.test('paints a line, strong text and a tint on hover and press', async () => {
        for (const scheme of ['light', 'dark']) {
          await tab.setContent(outlineDocument(h('div', null, h(Button, { id: 'plain', variant: 'outline' }, 'Create post'),
            h('div', { style: { '--muxui-component-button-outline-border': 'rgb(10, 20, 30)' } }, h(Button, { id: 'themed', variant: 'outline' }, 'Create post'))), scheme));
          const [clear, strong, line, hover, pressed] = await resolved('transparent', ...['semantic-content-strong', 'component-button-outline-border', 'semantic-action-neutral-background', 'semantic-action-neutral-background-subtle'].map((role) => `var(--muxui-${role})`));
          const rest = { background: clear, color: strong, shadow: 'none', line: 'solid 1px -1px', lineColor: line };
          assert.deepEqual(await paint('#plain'), rest, `${scheme} at rest`);
          assert.equal((await paint('#themed')).lineColor, 'rgb(10, 20, 30)', 'a theme changes the line');
          await tab.locator('#plain').hover();
          assert.deepEqual(await paint('#plain'), { ...rest, background: hover }, `${scheme} hovered`);
          await tab.mouse.down();
          assert.deepEqual(await paint('#plain'), { ...rest, background: pressed }, `${scheme} pressed`);
          await tab.mouse.up();
          await tab.mouse.move(0, 0);
          assert.equal(new Set([clear, hover, pressed]).size, 3, 'the three fills differ');
        }
      });

      await t.test('holds 3:1 for its line and 4.5:1 for its label on four surfaces in every theme', async () => {
        assert.equal(presetThemes.length, 15);
        await tab.setContent(outlineDocument(outlineThemes));
        const cases = await tab.evaluate(outlineContrast);
        assert.equal(cases.length, 16 * 2 * 4 * 3);
        for (const state of ['rest', 'hover', 'pressed']) {
          const lowest = cases.filter(({ name }) => name.endsWith(state)).reduce((low, each) => (each.line < low.line ? each : low));
          t.diagnostic(`lowest line contrast: ${lowest.line.toFixed(2)} (${lowest.name})`);
        }
        assert.deepEqual(cases.filter(({ line, label }) => !(line >= 3 && label >= 4.5)), []);
      });

      await t.test('keeps a visible edge in forced colours', async () => {
        await tab.emulateMedia({ forcedColors: 'active' });
        await tab.setContent(outlineDocument(h('div', null, h(Button, { id: 'plain', variant: 'outline' }, 'Create post'), h(Button, { id: 'disabled', variant: 'outline', disabled: true }, 'Create post'))));
        const [buttonText, grayText, highlight] = await resolved('ButtonText', 'GrayText', 'Highlight');
        const edge = async (id) => { const { line, lineColor } = await paint(id); return [line, lineColor]; };
        assert.deepEqual(await edge('#plain'), ['solid 1px -1px', buttonText]);
        assert.deepEqual(await edge('#disabled'), ['solid 1px -1px', grayText]);
        await tab.keyboard.press('Tab');
        assert.deepEqual(await edge('#plain'), ['solid 2px 2px', highlight], 'focused');
      });
    } finally {
      await browser.close();
    }
  });
}
