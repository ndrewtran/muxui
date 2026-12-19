import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { CONTENT_ROWS, CONTENT_TOKENS, SelectedContentFixture } from '../fixtures/tabs-selected-content-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Secondary text in a selected filled tab, such as a muted count, for Tabs and TabNav in pill, segment and overflow:
// every content colour a label's markup may use reads at 4.5:1 on the selected fill, at rest, hovered and pressed, in
// the base theme and a preset, light and dark. Before hydration that is the tab's own text; once hydrated it is the
// foreground layer's copy, which the selected shape reveals, and every copy is remapped since the shape crosses the
// others as it slides. An unselected tab's own text keeps the page's colours. One server-rendered page is served twice:
// /static.html without its script, and /selected-content.html hydrated.

const ENTRY = '/test/fixtures/tabs-selected-content-browser-entry.mjs';
const THEMES = [null, 'standard-harbour'];

function documentHtml(entry) {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(SelectedContentFixture)));
  return pageShell({
    attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
    head: '<link rel="stylesheet" href="/generated/styles.css"><link rel="stylesheet" href="/generated/themes.css"><style>.muxui-tabs__panels { display: none; }</style>',
    bodyAttributes: 'style="margin: 0; padding: 16px; background: var(--muxui-semantic-surface-canvas)"',
    body,
    entry,
  });
}

// Serialized into the page. For row `id`: the contrast of each content colour in the selected label against what
// paints under it, at rest, hovered and pressed; the contrast of the copies of an unselected label in the foreground
// layer; and whether an unselected tab's own spans keep the page's colours.
function measureRow([id, tokens]) {
  const root = document.getElementById(id);
  const motion = root.querySelector('.muxui-tabs__motion');
  const ready = motion.hasAttribute('data-muxui-tabs-ready');
  const [selected, unselected] = motion.querySelectorAll('.muxui-tabs__tab');
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const paint = (color) => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
  const pixel = () => [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  const luminance = (rgb) => rgb.map((value) => value / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const ratio = (a, b) => { const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (high + 0.05) / (low + 0.05); };
  // What paints under the selected label: the page down to the tab, with the moving shape under the list once ready.
  const fill = () => {
    const chain = [];
    for (let node = selected; node; node = node.parentElement) {
      chain.unshift(node);
      if (ready && node === motion) chain.splice(1, 0, motion.querySelector('.muxui-tabs__motion-underline'));
    }
    paint('#fff');
    for (const node of chain) paint(getComputedStyle(node).backgroundColor);
    return pixel();
  };
  const contrastOf = (span, background) => {
    paint(`rgb(${background})`);
    paint(getComputedStyle(span).color);
    return ratio(pixel(), background);
  };
  const copies = ready ? [...motion.querySelectorAll('.muxui-tabs__motion-foreground .muxui-tabs__motion-label')] : [];
  const visibleLabel = ready ? copies[0] : selected;
  const states = {};
  for (const state of ['rest', 'hovered', 'pressed']) {
    if (state !== 'rest') selected.setAttribute(`data-muxui-state-${state}`, '');
    const background = fill();
    states[state] = Object.fromEntries(tokens.map((token) => [token, contrastOf(visibleLabel.querySelector(`[data-token="${token}"]`), background)]));
    if (state !== 'rest') selected.removeAttribute(`data-muxui-state-${state}`);
  }
  const restFill = fill();
  const probe = root.appendChild(document.createElement('span'));
  const unchanged = tokens.filter((token) => {
    probe.style.color = `var(--muxui-semantic-content-${token})`;
    return getComputedStyle(unselected.querySelector(`[data-token="${token}"]`)).color === getComputedStyle(probe).color;
  });
  probe.remove();
  return {
    ready,
    states,
    unchanged,
    copies: ready ? Object.fromEntries(tokens.map((token) => [token, contrastOf(copies[1].querySelector(`[data-token="${token}"]`), restFill)])) : null,
  };
}

const schemes = (page, theme, scheme) => page.evaluate(([theme, scheme]) => {
  const html = document.documentElement;
  html.setAttribute('data-muxui-color-scheme', scheme);
  if (theme) html.setAttribute('data-muxui-theme', theme);
  else html.removeAttribute('data-muxui-theme');
}, [theme, scheme]);

for (const engine of browserEngines()) {
  test(`secondary text in a selected filled tab keeps 4.5:1 in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: [ENTRY.slice(1)],
      pages: { '/static.html': () => documentHtml(), '/selected-content.html': () => documentHtml(ENTRY) },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      const problems = [];
      for (const [path, hydrated] of [['static.html', false], ['selected-content.html', true]]) {
        await page.goto(`${url}/${path}`, { waitUntil: 'load' });
        if (hydrated) {
          await page.waitForFunction((count) => document.documentElement.dataset.selectedContentHydrated === 'true'
            && document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, CONTENT_ROWS.length);
        } else {
          await page.waitForSelector('.muxui-tabs__motion');
        }
        await awaitFontsAndFrames(page);
        for (const theme of THEMES) {
          for (const scheme of ['light', 'dark']) {
            await schemes(page, theme, scheme);
            await awaitFontsAndFrames(page);
            for (const { id } of CONTENT_ROWS) {
              const where = `${id}, ${theme ?? 'base'} ${scheme}, ${hydrated ? 'hydrated' : 'static'}`;
              const row = await page.evaluate(measureRow, [id, CONTENT_TOKENS]);
              assert.equal(row.ready, hydrated, `${where}: the motion is ${hydrated ? '' : 'not '}ready`);
              for (const [state, ratios] of Object.entries(row.states)) {
                for (const [token, value] of Object.entries(ratios)) {
                  if (value < 4.5) problems.push(`${where}: ${token} in the selected label reads ${value.toFixed(2)}:1 ${state}`);
                }
              }
              for (const [token, value] of Object.entries(row.copies ?? {})) {
                if (value < 4.5) problems.push(`${where}: ${token} in an unselected label's copy reads ${value.toFixed(2)}:1 on the selected fill`);
              }
              const changed = CONTENT_TOKENS.filter((token) => !row.unchanged.includes(token));
              if (changed.length) problems.push(`${where}: an unselected tab's ${changed} changed colour`);
            }
          }
        }
      }
      assert.deepEqual(problems, []);
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
