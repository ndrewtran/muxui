import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { ListBoxSchemeSelectedFixture } from '../fixtures/list-box-scheme-selected-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A selected ListBox item reads in both colour schemes: its label and icon keep at least 4.5:1 against the fill under
// them, in the server markup (the item's own fill) and once the sliding selection layer is ready and has settled (the
// layer's fill under a clear item), and after a click moves the selection, which also focuses the new item. In multiple
// selection, with no layer, a clicked and so focused selected item paints as an unfocused selected one. An unselected
// item keeps the item colour. A disabled selected item keeps an enabled selected item's paint, faded with the item: its
// own fill with no layer (multiple selection, or the server markup), the layer's under a clear item once ready. Its
// contrast ratios are logged as diagnostics. Runs in every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { ListBoxSchemeSelectedFixture } from '/test/fixtures/list-box-scheme-selected-fixture.mjs';

hydrateRoot(document.getElementById('root'), React.createElement(ListBoxSchemeSelectedFixture));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 0"',
  body: `<div id="root">${renderToString(React.createElement(ListBoxSchemeSelectedFixture))}</div>`,
  entry: '/list-box-scheme-selected-entry.mjs',
});

const schemes = ['dark', 'light'];

// Serialized into the page, so it stays self-contained. Paints every fill from the page down to the item's parent onto a
// canvas, with the selection layer over them when it shows. The item is a group: its own fill, then the label's or the
// icon's colour, composited at the item's opacity (a disabled item fades as a whole). Returns each colour's contrast
// against the fill the group paints over the same backdrop. Assumes no ancestor fades, and reports it if one does.
function readSelected({ list, name }) {
  const root = document.querySelector(list);
  const item = [...root.querySelectorAll('[role="option"]')].find((option) => option.textContent.trim() === name);
  const icon = item.querySelector('.muxui-list-box__item-icon');
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  let label = null;
  while (!label && walker.nextNode()) if (walker.currentNode.textContent.trim()) label = walker.currentNode.parentElement;
  const layer = root.querySelector('[data-muxui-list-box-selection]');
  const layerStyle = layer ? getComputedStyle(layer) : null;
  const layerShows = Boolean(layer && !layer.hidden && layerStyle.display !== 'none' && layerStyle.visibility !== 'hidden');
  const itemStyle = getComputedStyle(item);
  const under = [];
  let ancestorOpacity = 1;
  for (let node = item.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    under.unshift(style.backgroundColor);
    ancestorOpacity *= Number(style.opacity);
  }
  if (layerShows) under.push(layerStyle.backgroundColor);
  const opacity = Number(itemStyle.opacity);

  const canvas = (size = 1) => Object.assign(document.createElement('canvas'), { width: size, height: size });
  const backdrop = canvas().getContext('2d', { willReadFrequently: true });
  const group = canvas().getContext('2d');
  const paint = (context, color) => {
    // An unparseable colour leaves fillStyle untouched, so detect that instead of reusing a stale one.
    context.fillStyle = '#010203';
    context.fillStyle = color;
    if (context.fillStyle === '#010203') throw new Error(`Unparseable colour: ${color}`);
    context.fillRect(0, 0, 1, 1);
  };
  // The pixel the backdrop shows once the item's group, its fill and then `color` if given, lands on it.
  const composite = (color) => {
    under.forEach((fill) => paint(backdrop, fill));
    group.clearRect(0, 0, 1, 1);
    paint(group, itemStyle.backgroundColor);
    if (color) paint(group, color);
    backdrop.globalAlpha = opacity;
    backdrop.drawImage(group.canvas, 0, 0);
    backdrop.globalAlpha = 1;
    return [...backdrop.getImageData(0, 0, 1, 1).data];
  };
  const luminance = ([red, green, blue]) => {
    const [r, g, b] = [red, green, blue].map((channel) => {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const background = composite();
  const contrast = (color) => {
    const [lighter, darker] = [luminance(background), luminance(composite(color))].sort((left, right) => right - left);
    return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
  };
  const labelColor = getComputedStyle(label).color;
  const iconColor = getComputedStyle(icon).color;
  return {
    item: name,
    selected: item.getAttribute('aria-selected') === 'true',
    disabled: item.hasAttribute('data-muxui-state-disabled') || item.getAttribute('aria-disabled') === 'true',
    focused: item.hasAttribute('data-muxui-state-focused'),
    background: itemStyle.backgroundColor,
    opacity,
    ancestorOpacity,
    ready: root.getAttribute('data-muxui-list-box-selection-ready') === 'true',
    layerShows,
    under,
    labelColor,
    iconColor,
    labelRatio: contrast(labelColor),
    iconRatio: contrast(iconColor),
  };
}

// The selection layer has reached the selected item and nothing on the page is still animating.
async function waitForSettled(page, selector) {
  await page.waitForFunction((rootSelector) => {
    const root = document.querySelector(rootSelector);
    const item = root?.querySelector('[role="option"][aria-selected="true"]');
    const layer = root?.querySelector('[data-muxui-list-box-selection]');
    if (root?.getAttribute('data-muxui-list-box-selection-ready') !== 'true' || !item || !layer) return false;
    const a = item.getBoundingClientRect();
    const b = layer.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5
      && document.getAnimations().every((animation) => animation.playState !== 'running');
  }, selector);
}

// Nothing on the page is still animating, such as a state's colour transition.
async function waitForIdle(page) {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
}

function assertReadable(reading, label) {
  const detail = `${label}: ${JSON.stringify(reading)}`;
  assert.equal(reading.selected, true, `the item is selected. ${detail}`);
  assert.ok(reading.labelRatio >= 4.5, `the label reads at 4.5:1 or more against its fill. ${detail}`);
  assert.equal(reading.iconColor, reading.labelColor, `the icon takes the label's colour. ${detail}`);
}

// A disabled selected item: faded, with one fill under it, its own or the layer's but never both, and the label colour
// and fill of `enabled`, an enabled selected item in the same state.
function assertFaded(reading, enabled, label, t) {
  const detail = `${label}: ${JSON.stringify({ reading, enabled })}`;
  t.diagnostic(`${label}: label ${reading.labelRatio}:1, icon ${reading.iconRatio}:1`);
  assert.equal(reading.selected, true, `the item is selected. ${detail}`);
  assert.equal(reading.disabled, true, `the item is disabled. ${detail}`);
  assert.ok(reading.opacity < 1 && reading.ancestorOpacity === 1, `the item, and only the item, fades. ${detail}`);
  assert.equal(reading.background === 'rgba(0, 0, 0, 0)', reading.layerShows, `the item's own fill shows exactly when the layer does not. ${detail}`);
  assert.equal(reading.layerShows, enabled.layerShows, `the item has the enabled item's fill source. ${detail}`);
  assert.equal(reading.layerShows ? reading.under.at(-1) : reading.background, enabled.layerShows ? enabled.under.at(-1) : enabled.background, `the item keeps the selected fill. ${detail}`);
  assert.equal(reading.labelColor, enabled.labelColor, `the item keeps the selected text colour. ${detail}`);
  assert.equal(reading.iconColor, reading.labelColor, `the icon takes the label's colour. ${detail}`);
}

for (const engine of browserEngines()) {
  test(`a selected ListBox item reads in dark and light, before and after its selection layer settles, in ${engine}`, { timeout: 90_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['test/fixtures/list-box-scheme-selected-fixture.mjs'],
      pages: { '/list-box-scheme-selected.html': page },
      modules: { '/list-box-scheme-selected-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const open = async (hydrate) => {
        const tab = await browser.newPage({ viewport: { width: 600, height: 600 } });
        // Without its entry module the page stays the server markup, before the selection layer is ready.
        if (hydrate) {
          tab.on('pageerror', (error) => errors.push(error.message));
          tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        } else {
          await tab.route('**/list-box-scheme-selected-entry.mjs', (route) => route.abort());
        }
        await tab.goto(`${url}/list-box-scheme-selected.html`, { waitUntil: 'load' });
        if (hydrate) for (const scheme of schemes) for (const list of ['list', 'disabled']) await waitForSettled(tab, `#${scheme}-${list}`);
        await awaitFontsAndFrames(tab);
        return tab;
      };

      const server = await open(false);
      for (const scheme of schemes) {
        const reading = await server.evaluate(readSelected, { list: `#${scheme}-list`, name: 'Inbox' });
        assert.equal(reading.ready, false, `${scheme} server markup has no ready selection layer`);
        assertReadable(reading, `${scheme} server markup`);
        const multiple = await server.evaluate(readSelected, { list: `#${scheme}-multiple`, name: 'Inbox' });
        assertFaded(await server.evaluate(readSelected, { list: `#${scheme}-multiple`, name: 'Drafts' }), multiple, `${scheme} server markup, multiple, disabled`, t);
        assertFaded(await server.evaluate(readSelected, { list: `#${scheme}-disabled`, name: 'Inbox' }), reading, `${scheme} server markup, disabled list`, t);
      }

      const hydrated = await open(true);
      for (const scheme of schemes) {
        const list = `#${scheme}-list`;
        const settled = await hydrated.evaluate(readSelected, { list, name: 'Inbox' });
        assert.equal(settled.layerShows, true, `${scheme} selection layer draws the fill`);
        assertReadable(settled, `${scheme} settled`);
        const multipleEnabled = await hydrated.evaluate(readSelected, { list: `#${scheme}-multiple`, name: 'Inbox' });
        assertFaded(await hydrated.evaluate(readSelected, { list: `#${scheme}-multiple`, name: 'Drafts' }), multipleEnabled, `${scheme} hydrated, multiple, disabled`, t);
        assertFaded(await hydrated.evaluate(readSelected, { list: `#${scheme}-disabled`, name: 'Inbox' }), settled, `${scheme} settled, disabled list`, t);

        const unselected = await hydrated.locator(list).getByRole('option', { name: 'Drafts' }).evaluate((item) => {
          const probe = item.parentElement.appendChild(Object.assign(document.createElement('span'), { style: 'color: var(--muxui-item-color)' }));
          const expected = getComputedStyle(probe).color;
          probe.remove();
          return { color: getComputedStyle(item).color, expected };
        });
        assert.equal(unselected.color, unselected.expected, `${scheme} unselected item keeps the item colour`);

        await hydrated.locator(list).getByRole('option', { name: 'Starred' }).click();
        await hydrated.waitForFunction((root) => document.querySelector(`${root} [role="option"][aria-selected="true"]`)?.textContent.trim() === 'Starred', list);
        await waitForSettled(hydrated, list);
        const clicked = await hydrated.evaluate(readSelected, { list, name: 'Starred' });
        assert.equal(clicked.focused, true, `${scheme} clicked item is focused`);
        assertReadable(clicked, `${scheme} clicked`);

        const multiple = `#${scheme}-multiple`;
        await hydrated.locator(multiple).getByRole('option', { name: 'Starred' }).click();
        await hydrated.waitForFunction((root) => document.querySelectorAll(`${root} [role="option"][aria-selected="true"]`).length === 3, multiple);
        await waitForIdle(hydrated);
        const resting = await hydrated.evaluate(readSelected, { list: multiple, name: 'Inbox' });
        const focused = await hydrated.evaluate(readSelected, { list: multiple, name: 'Starred' });
        assert.equal(focused.focused, true, `${scheme} multiple clicked item is focused`);
        assertReadable(resting, `${scheme} multiple resting`);
        assertReadable(focused, `${scheme} multiple clicked`);
        assert.deepEqual([focused.background, focused.labelColor], [resting.background, resting.labelColor], `${scheme} focus keeps the selected paint: ${JSON.stringify({ focused, resting })}`);
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
