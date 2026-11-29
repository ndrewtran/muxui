import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { pointOnto, settledOn } from './hover-layer-probes.mjs';

// React Aria makes a tab panel a focus stop only when it has no tabbable content.
// That stop draws the Tabs focus ring for keyboard focus, never for pointer focus
// (including the first click on a fresh page), and a panel that wraps tabbable content
// draws none. The page's aria-label names the tablist in the accessibility tree. Runs in every engine named
// by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';

const h = React.createElement;
// WebKit on macOS skips plain buttons in sequential navigation; an explicit tabindex keeps them focusable.
const items = [
  { id: 'plain', label: 'Plain', panel: h('p', { id: 'plain-text' }, 'Text with nothing to tab to') },
  { id: 'wrapped', label: 'Wrapped', panel: h('button', { id: 'inner-button', type: 'button', tabIndex: 0 }, 'Inside the panel') },
];
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h('button', { id: 'before', tabIndex: 0 }, 'Before'),
  h(Tabs, { 'aria-label': 'Sections', items, defaultValue: 'plain' })));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/tabs-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`Tabs panel shows keyboard focus only where it is the focus stop in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/tabs.html': page },
      modules: { '/tabs-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/tabs.html`, { waitUntil: 'load' });
      const panel = tab.locator('[role="tabpanel"]');
      await panel.waitFor();
      await awaitFontsAndFrames(tab);

      const readPanel = () => panel.evaluate((node) => {
        const probe = document.createElement('span');
        probe.style.outlineColor = 'var(--muxui-semantic-focus-ring)';
        node.parentElement.append(probe);
        const ring = getComputedStyle(probe).outlineColor;
        probe.remove();
        const style = getComputedStyle(node);
        return {
          focused: node === document.activeElement,
          focusVisible: node.matches(':focus-visible'),
          tabIndex: node.getAttribute('tabindex'),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineColor: style.outlineColor,
          ring,
        };
      });
      const selectTab = async (name) => {
        await tab.getByRole('tab', { name }).click();
        await tab.getByRole('tab', { name, selected: true }).waitFor();
      };

      await t.test('the aria-label names the tablist, which is what a screen reader announces', async () => {
        assert.equal(await tab.getByRole('tablist', { name: 'Sections' }).count(), 1);
      });

      await t.test('a panel with no tabbable content draws the ring on keyboard focus', async () => {
        await selectTab('Plain');
        assert.equal((await readPanel()).tabIndex, '0', 'the panel is a focus stop');
        assert.equal((await readPanel()).outlineStyle, 'none', 'a resting panel draws no ring');
        await tab.getByRole('tab', { name: 'Plain' }).focus();
        await tab.keyboard.press('Tab');
        const focused = await readPanel();
        assert.equal(focused.focused, true, 'Tab from the tab reaches the panel');
        assert.equal(focused.outlineStyle, 'solid');
        assert.equal(focused.outlineWidth, '2px');
        assert.equal(focused.outlineColor, focused.ring, 'the ring is the focus ring token');
      });

      await t.test('pointer focus on the panel draws no ring', async () => {
        await tab.locator('#before').focus();
        await panel.click({ position: { x: 4, y: 4 } });
        await tab.mouse.move(0, 0);
        const pressed = await readPanel();
        assert.equal(pressed.focused, true, 'a click focuses the panel');
        assert.equal(pressed.focusVisible, false);
        assert.equal(pressed.outlineStyle, 'none');
      });

      // On a fresh page no element has been focused yet, where a browser's own :focus-visible can match a first pointer click.
      await t.test('the first pointer click on a fresh page draws no ring, and the keyboard then does', async () => {
        const fresh = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
        const freshErrors = [];
        fresh.on('pageerror', (error) => freshErrors.push(error.message));
        await fresh.goto(`${url}/tabs.html`, { waitUntil: 'load' });
        const freshPanel = fresh.locator('[role="tabpanel"]');
        await freshPanel.waitFor();
        await awaitFontsAndFrames(fresh);
        const read = () => freshPanel.evaluate((node) => ({ focused: node === document.activeElement, outlineStyle: getComputedStyle(node).outlineStyle }));
        const box = await freshPanel.boundingBox();
        await fresh.mouse.move(box.x + 4, box.y + 4);
        await fresh.mouse.down();
        await fresh.mouse.up();
        const pressed = await read();
        assert.equal(pressed.focused, true, 'the click focuses the panel');
        assert.equal(pressed.outlineStyle, 'none', 'pointer focus draws no ring');

        await fresh.getByRole('tab', { name: 'Plain' }).focus();
        await fresh.keyboard.press('Tab');
        const keyed = await read();
        assert.equal(keyed.focused, true, 'Tab from the tab reaches the panel');
        assert.equal(keyed.outlineStyle, 'solid', 'keyboard focus then draws the ring');
        assert.deepEqual(freshErrors, []);
        await fresh.close();
      });

      await t.test('a panel that wraps tabbable content is not a focus stop and draws no ring', async () => {
        await selectTab('Wrapped');
        assert.equal((await readPanel()).tabIndex, null, 'the panel has no tabindex');
        await tab.getByRole('tab', { name: 'Wrapped' }).focus();
        await tab.keyboard.press('Tab');
        assert.ok(await tab.locator('#inner-button').evaluate((node) => node === document.activeElement), 'Tab goes to the content inside the panel');
        const wrapping = await readPanel();
        assert.equal(wrapping.focused, false);
        assert.equal(wrapping.outlineStyle, 'none');
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}

// An unselected tab under the pointer takes the default content colour, whichever way the page sets its scheme: the
// scheme attribute (where a scheme-scoped rule gives resting tabs the muted label), the CSS `color-scheme` property
// alone, or both. The label must reach 4.5:1 against the fill the hover layer paints behind it.
const hoverVariants = ['underline', 'pill', 'segment', 'overflow'];

const hoverEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';

const h = React.createElement;
const items = ['First', 'Second', 'Third'].map((label) => ({ id: label.toLowerCase(), label, panel: h('p', null, label + ' panel') }));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  ${JSON.stringify(hoverVariants)}.map((variant) => h('div', { key: variant, id: 'tabs-' + variant, style: { marginBlockEnd: '24px' } },
    h(Tabs, { 'aria-label': variant, items, defaultValue: 'first', variant })))));
`;

const hoverSetups = {
  attribute: (scheme) => ({ attributes: `data-muxui-color-scheme="${scheme}"`, style: '' }),
  property: (scheme) => ({ attributes: '', style: `color-scheme: ${scheme};` }),
  both: (scheme) => ({ attributes: `data-muxui-color-scheme="${scheme}"`, style: `color-scheme: ${scheme};` }),
};

const hoverPage = (url) => {
  const { attributes, style } = hoverSetups[url.searchParams.get('setup')](url.searchParams.get('scheme'));
  return pageShell({
    attributes: `${attributes} data-muxui-motion="full"${style ? ` style="${style}"` : ''}`,
    head: '<link rel="stylesheet" href="/generated/styles.css">',
    bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
    body: '<div id="root"></div>',
    entry: '/tabs-hover-entry.mjs',
  });
};

// Serialized into the page. Paints the backgrounds under the hovered tab, the hover layer among them, onto a pixel,
// then the label over that fill, and reads both back with the default content colour resolved beside the tab.
function readHoverLabel(root) {
  const tab = root.querySelectorAll('[role="tab"]')[1];
  const label = tab.querySelector('.muxui-tabs__tab-label') ?? tab;
  const layer = root.querySelector('.muxui-tabs__hover');
  const chain = [];
  for (let node = tab; node; node = node.parentElement) chain.unshift(node);
  const host = chain.indexOf(layer.parentElement);
  if (host >= 0) chain.splice(host + 1, 0, layer);
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pixel = () => Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  const paint = (color, alpha = 1) => {
    context.globalAlpha = alpha;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  };
  paint('#fff');
  for (const node of chain) paint(getComputedStyle(node).backgroundColor, node === layer ? Number(getComputedStyle(node).opacity) : 1);
  const fill = pixel();
  paint(getComputedStyle(label).color);
  const text = pixel();
  const probe = document.createElement('span');
  probe.style.color = 'var(--muxui-semantic-content-default)';
  tab.parentElement.append(probe);
  paint('#fff');
  paint(getComputedStyle(probe).color);
  const expected = pixel();
  probe.remove();
  paint('#fff');
  paint(getComputedStyle(label).color);
  return { fill, text, label: pixel(), expected, hovered: tab.matches(':hover') };
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
};
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

for (const engine of browserEngines()) {
  test(`a hovered unselected Tab takes the default content colour in every variant and scheme in ${engine}`, { timeout: 180_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/tabs-hover.html': hoverPage },
      modules: { '/tabs-hover-entry.mjs': hoverEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 800, height: 800 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      for (const setup of Object.keys(hoverSetups)) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`${scheme} scheme set by ${setup}`, async () => {
            await tab.goto(`${url}/tabs-hover.html?setup=${setup}&scheme=${scheme}`, { waitUntil: 'load' });
            await tab.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, hoverVariants.length);
            await awaitFontsAndFrames(tab);
            const problems = [];
            for (const variant of hoverVariants) {
              const subject = { page: tab, layer: `#tabs-${variant} .muxui-tabs__hover`, items: `#tabs-${variant} [role="tab"]` };
              await pointOnto(subject, 1);
              await settledOn(subject, 1);
              await tab.waitForFunction((selector) => {
                const node = document.querySelectorAll(selector)[1];
                return node.getAnimations({ subtree: true }).length === 0;
              }, subject.items);
              const read = await tab.locator(`#tabs-${variant}`).evaluate(readHoverLabel);
              const ratio = contrast(read.text, read.fill);
              const where = `${variant} tab in the ${scheme} scheme set by ${setup}`;
              if (!read.hovered) problems.push(`${where}: the pointer is not on the tab`);
              if (String(read.label) !== String(read.expected)) problems.push(`${where}: label rgb(${read.label}) is not the default content colour rgb(${read.expected})`);
              if (ratio < 4.5) problems.push(`${where}: label rgb(${read.text}) on fill rgb(${read.fill}) is ${ratio.toFixed(2)}:1`);
              await tab.mouse.move(0, 0);
            }
            assert.deepEqual(problems, []);
          });
        }
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
