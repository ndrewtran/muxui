import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { BADGES, CONTENT_ROWS, CONTENT_TOKENS, SelectedContentFixture } from '../fixtures/tabs-selected-content-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Secondary text in a selected filled tab, such as a muted count, a link or a Badge, for Tabs and TabNav in pill, segment
// and overflow: every content colour a label's markup may use, and each Badge's text on its own fill, reads at 4.5:1 on
// the selected fill, at rest, hovered and pressed, in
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
function measureRow([id, tokens, badges]) {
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
  // A span's text against what paints under it: the background given, and the span's own fill (a Badge's) over it.
  const contrastOf = (span, background) => {
    paint(`rgb(${background})`);
    paint(getComputedStyle(span).backgroundColor);
    const under = pixel();
    paint(getComputedStyle(span).color);
    return ratio(pixel(), under);
  };
  const parts = (label) => [
    ...tokens.map((token) => [token, label.querySelector(`[data-token="${token}"]`)]),
    ...badges.map((badge) => [`${badge} Badge`, label.querySelector(`[data-badge="${badge}"]`)]),
  ];
  const copies = ready ? [...motion.querySelectorAll('.muxui-tabs__motion-foreground .muxui-tabs__motion-label')] : [];
  const visibleLabel = ready ? copies[0] : selected;
  const states = {};
  for (const state of ['rest', 'hovered', 'pressed']) {
    if (state !== 'rest') selected.setAttribute(`data-muxui-state-${state}`, '');
    const background = fill();
    states[state] = Object.fromEntries(parts(visibleLabel).map(([name, node]) => [name, contrastOf(node, background)]));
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
    copies: ready ? Object.fromEntries(parts(copies[1]).map(([name, node]) => [name, contrastOf(node, restFill)])) : null,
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
              const row = await page.evaluate(measureRow, [id, CONTENT_TOKENS, Object.keys(BADGES)]);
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

      // Forced colours: a selected filled tab is Highlight with HighlightText, its label's content colours included,
      // hovered or not, before hydration and after; its links and every Badge's text read at 4.5:1 there, a solid Badge
      // on its own fill. Only Chromium emulates forced colours.
      if (engine === 'chromium') {
        await page.emulateMedia({ forcedColors: 'active' });
        for (const [path, hydrated] of [['static.html', false], ['selected-content.html', true]]) {
          await page.goto(`${url}/${path}`, { waitUntil: 'load' });
          if (hydrated) await page.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, CONTENT_ROWS.length);
          else await page.waitForSelector('.muxui-tabs__motion');
          await awaitFontsAndFrames(page);
          for (const { id } of CONTENT_ROWS) {
            const tab = page.locator(`#${id} .muxui-tabs__tab`).first();
            for (const hovered of [false, true]) {
              if (hovered) await tab.hover();
              else await page.mouse.move(0, 0);
              await awaitFontsAndFrames(page);
              const read = await tab.evaluate((node, badges) => {
                const probe = document.body.appendChild(document.createElement('span'));
                probe.style.cssText = 'forced-color-adjust: none; background-color: Highlight; color: HighlightText';
                const system = { background: getComputedStyle(probe).backgroundColor, text: getComputedStyle(probe).color };
                probe.remove();
                const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
                const paint = (color) => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
                const pixel = () => [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
                const luminance = (rgb) => rgb.map((value) => value / 255)
                  .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
                  .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
                // A span's text against what paints under it: the page down to the tab (Highlight can be translucent), with
                // the span's own fill (a Badge's) over it.
                const ratio = (span) => {
                  paint('#fff');
                  const chain = [];
                  for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) chain.unshift(ancestor);
                  for (const ancestor of chain) paint(getComputedStyle(ancestor).backgroundColor);
                  paint(getComputedStyle(span).backgroundColor);
                  const under = pixel();
                  paint(getComputedStyle(span).color);
                  const [high, low] = [luminance(pixel()), luminance(under)].sort((a, b) => b - a);
                  return (high + 0.05) / (low + 0.05);
                };
                const parts = [
                  ...['link', 'link-hover', 'link-pressed'].map((token) => [token, node.querySelector(`[data-token="${token}"]`)]),
                  ...badges.map((badge) => [`${badge} Badge`, node.querySelector(`[data-badge="${badge}"]`)]),
                ];
                return {
                  system,
                  background: getComputedStyle(node).backgroundColor,
                  muted: getComputedStyle(node.querySelector('[data-token="muted"]')).color,
                  ratios: Object.fromEntries(parts.map(([name, span]) => [name, ratio(span)])),
                };
              }, Object.keys(BADGES));
              const where = `${id}, forced colours, ${hydrated ? 'hydrated' : 'static'}${hovered ? ', hovered' : ''}`;
              assert.equal(read.background, read.system.background, `${where}: the selected tab is Highlight`);
              assert.equal(read.muted, read.system.text, `${where}: a muted count is HighlightText`);
              for (const [name, value] of Object.entries(read.ratios)) {
                assert.ok(value >= 4.5, `${where}: ${name} reads ${value.toFixed(2)}:1 on Highlight`);
              }
            }
          }
        }
        await page.emulateMedia({ forcedColors: 'none' });
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
