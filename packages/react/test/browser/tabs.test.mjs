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

const schemePage = (entry) => (url) => {
  const { attributes, style } = hoverSetups[url.searchParams.get('setup')](url.searchParams.get('scheme'));
  return pageShell({
    attributes: `${attributes} data-muxui-motion="full"${style ? ` style="${style}"` : ''}`,
    head: '<link rel="stylesheet" href="/generated/styles.css">',
    bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
    body: '<div id="root"></div>',
    entry,
  });
};
const hoverPage = schemePage('/tabs-hover-entry.mjs');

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

// A list of navigation tabs is Mux Links that carry the tab classes. Link's own colours (rest, hover, pressed, and the
// dark scheme's) must not reach such a tab: an unselected one paints the label a Tab button paints at rest, and the
// default content colour hovered and pressed, at 4.5:1 on its fill. Pressed is checked under the pointer, with the
// pointer moved off while the button is held (`:active` alone), and from a touch pointer that never hovers. A Tab
// button takes the selection on a mouse press, so its touch press is the unselected pressed reference.
const linkEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';
import { Link } from '/src/components.ts';

const h = React.createElement;
const labels = ['First', 'Second', 'Third'];
const items = labels.map((label) => ({ id: label.toLowerCase(), label, panel: h('p', null, label + ' panel') }));
const links = (variant) => h('nav', { className: 'muxui-tabs', 'aria-label': variant + ' links' },
  h('div', { className: 'muxui-tabs__motion', 'data-muxui-tabs-variant': variant },
    h('div', { className: 'muxui-tabs__list' }, labels.map((label, index) => h(Link, {
      key: label, href: '#' + label, current: index === 0, className: 'muxui-tabs__tab', 'data-muxui-state-selected': index === 0 ? '' : undefined,
    }, h('span', { className: 'muxui-tabs__tab-label' }, label))))));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  ${JSON.stringify(hoverVariants)}.map((variant) => h('div', { key: variant, style: { marginBlockEnd: '16px' } },
    h('div', { id: 'buttons-' + variant }, h(Tabs, { 'aria-label': variant, items, defaultValue: 'first', variant })),
    h('div', { id: 'links-' + variant }, links(variant))))));
`;

// Serialized into the page. Paints the tab's backgrounds onto a pixel and its label over them, and resolves the
// default content and tab foreground colours beside the tab.
function readTabLabel(tab) {
  const label = tab.querySelector('.muxui-tabs__tab-label') ?? tab;
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pixel = () => String(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  const paint = (color) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  };
  const resolved = (value) => {
    const probe = document.createElement('span');
    probe.style.color = value;
    tab.parentElement.append(probe);
    paint('#fff');
    paint(getComputedStyle(probe).color);
    probe.remove();
    return pixel();
  };
  const chain = [];
  for (let node = tab; node; node = node.parentElement) chain.unshift(node);
  paint('#fff');
  for (const node of chain) paint(getComputedStyle(node).backgroundColor);
  const fill = pixel();
  paint(getComputedStyle(label).color);
  const text = pixel();
  paint('#fff');
  paint(getComputedStyle(label).color);
  return {
    fill: fill.split(',').map(Number),
    text: text.split(',').map(Number),
    label: pixel(),
    defaultColor: resolved('var(--muxui-semantic-content-default)'),
    selected: tab.matches('[data-muxui-state-selected], [aria-selected="true"]'),
  };
}

for (const engine of browserEngines()) {
  test(`a link that carries the tab classes paints a Tab's label in every state in ${engine}`, { timeout: 300_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs', 'src/components.ts'],
      pages: { '/tabs-links.html': schemePage('/tabs-links-entry.mjs') },
      modules: { '/tabs-links-entry.mjs': linkEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 800, height: 900 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      const open = async (setup, scheme) => {
        await tab.goto(`${url}/tabs-links.html?setup=${setup}&scheme=${scheme}`, { waitUntil: 'load' });
        await tab.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__tab').length === count, hoverVariants.length * 6);
        await awaitFontsAndFrames(tab);
        await tab.mouse.move(0, 0);
      };
      const settle = (locator) => locator.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
      const read = async (locator) => {
        await settle(locator);
        return locator.evaluate(readTabLabel);
      };
      const touchDown = (locator) => locator.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 2, isPrimary: true, button: 0, buttons: 1 });
      const touchCancel = (locator) => locator.dispatchEvent('pointercancel', { pointerType: 'touch', pointerId: 2, isPrimary: true });

      for (const setup of Object.keys(hoverSetups)) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`${scheme} scheme set by ${setup}`, async () => {
            const problems = [];
            for (const variant of hoverVariants) {
              await open(setup, scheme);
              const button = tab.locator(`#buttons-${variant} [role="tab"]`).nth(1);
              const link = tab.locator(`#links-${variant} .muxui-tabs__tab`).nth(1);
              const where = (state) => `${variant} link tab ${state} in the ${scheme} scheme set by ${setup}`;
              const expectDefault = (state, read) => {
                if (read.selected) problems.push(`${where(state)}: the tab became selected`);
                if (read.label !== read.defaultColor) problems.push(`${where(state)}: label rgb(${read.label}) is not the default content colour rgb(${read.defaultColor})`);
                const ratio = contrast(read.text, read.fill);
                if (ratio < 4.5) problems.push(`${where(state)}: label rgb(${read.text}) on fill rgb(${read.fill}) is ${ratio.toFixed(2)}:1`);
              };

              const [buttonRest, linkRest] = [await read(button), await read(link)];
              if (linkRest.label !== buttonRest.label) problems.push(`${where('at rest')}: label rgb(${linkRest.label}) is not the Tab button's rgb(${buttonRest.label})`);

              await touchDown(button);
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await button.elementHandle());
              const buttonTouch = await read(button);
              await touchCancel(button);
              if (buttonTouch.selected || buttonTouch.label !== buttonTouch.defaultColor) problems.push(`${variant} Tab button pressed by touch in the ${scheme} scheme set by ${setup}: label rgb(${buttonTouch.label}), selected ${buttonTouch.selected}`);

              const box = await link.boundingBox();
              await tab.mouse.move(box.x + (box.width / 2), box.y + (box.height / 2));
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-hovered'), await link.elementHandle());
              expectDefault('hovered', await read(link));
              await tab.mouse.down();
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await link.elementHandle());
              expectDefault('pressed', await read(link));
              await tab.mouse.move(box.x + (box.width / 2), box.y + 400);
              await tab.waitForFunction((node) => !node.matches(':hover') && node.matches(':active'), await link.elementHandle());
              expectDefault('held with the pointer moved off', await read(link));
              await tab.mouse.up();

              await open(setup, scheme);
              await touchDown(link);
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await link.elementHandle());
              expectDefault('pressed by touch', await read(link));
              await touchCancel(link);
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

// A vertical pill or overflow rail takes the corners its horizontal rail renders with, so a selected first or last tab,
// and each overflow arrow, sits inside the rail's rounded corner rather than past a capsule's curve. Every corner is
// compared on its own, at the radius the browser renders: the declared radii scaled down together until adjacent corners
// fit the box, since a pill radius reports its declared value. The constrained rails are vertical Tabs beside a visible
// panel in a narrow container, where a long label makes the list as wide as the rail allows; the long-panel rails sit
// beside a panel long enough to squeeze them down to their minimum.
const railSizes = ['sm', 'md', 'lg'];
const railVariants = ['pill', 'overflow'];

const railEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';

const h = React.createElement;
const items = (count) => Array.from({ length: count }, (_, index) => ({ id: 'tab-' + index, label: 'Tab ' + (index + 1), panel: h('p', null, 'Panel ' + (index + 1)) }));
const constrainedItems = ['Notification preferences', 'Account', 'Billing'].map((label, index) => ({ id: 'tab-' + index, label, panel: h('p', null, label + ' are set here, beside the tabs.') }));
const longPanelItems = ['Email', 'Push', 'Digest'].map((label, index) => ({ id: 'tab-' + index, label, panel: h('p', null, 'Choose which updates reach you by email and which stay in the app. Changes here apply to every workspace you belong to.') }));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  ${JSON.stringify(railSizes)}.flatMap((size) => ${JSON.stringify(railVariants)}.flatMap((variant) => ['horizontal', 'vertical'].map((orientation) =>
    h('div', { key: [variant, orientation, size].join('-'), id: [variant, orientation, size].join('-'), className: 'rail rail-' + orientation },
      h(Tabs, { 'aria-label': [variant, orientation, size].join(' '), items: items(variant === 'overflow' ? 10 : 4), defaultValue: 'tab-0', variant, orientation, size }))))),
  ${JSON.stringify(railVariants)}.map((variant) => h('div', { key: variant + '-constrained', id: variant + '-vertical-constrained', className: 'rail-constrained' },
    h(Tabs, { 'aria-label': variant + ' constrained', items: constrainedItems, defaultValue: 'tab-0', variant, orientation: 'vertical' }))),
  ${JSON.stringify(railVariants)}.map((variant) => h('div', { key: variant + '-long-panel', id: variant + '-vertical-long-panel', className: 'rail-constrained' },
    h(Tabs, { 'aria-label': variant + ' long panel', items: longPanelItems, defaultValue: 'tab-0', variant, orientation: 'vertical' })))));
`;

const railPage = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-density="comfortable" data-muxui-motion="reduced"',
  head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    .rail { margin-block-end: 24px; max-inline-size: 24rem; }
    .rail .muxui-tabs__panels { display: none; }
    .rail-vertical .muxui-tabs { block-size: 14rem; }
    .rail-constrained { inline-size: 320px; margin-block-end: 24px; }
  </style>`,
  bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/tabs-rail-entry.mjs',
});

// The default theme in each scheme and density, then a pill radius under the computed corner, which the cap must keep,
// a theme rail inset written as a unitless zero, which must still add to lengths, and a negative one, which counts as zero.
const railCases = [
  ...['light', 'dark'].flatMap((scheme) => ['comfortable', 'compact'].map((density) => ({ name: `${scheme} ${density}`, scheme, density, theme: {} }))),
  { name: 'an 8px pill radius', scheme: 'light', density: 'comfortable', theme: { '--muxui-semantic-shape-pill-radius': '8px' } },
  { name: 'a unitless zero rail inset', scheme: 'light', density: 'comfortable', theme: { '--muxui-semantic-layout-inset-tiny': '0' } },
  { name: 'a negative rail inset', scheme: 'light', density: 'comfortable', theme: { '--muxui-semantic-layout-inset-tiny': '-3px' } },
];

// Serialized into the page. Reads the rail's rendered corners and how far the selected tab, the overflow viewport and
// each arrow reach past the rail's rounded outline, sampling every rounded corner of each inner shape.
function readRail(root) {
  const corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
  const shape = (node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const declared = corners.map((corner) => parseFloat(style[`border${corner}Radius`]));
    const [topLeft, topRight, bottomRight, bottomLeft] = declared;
    const scale = Math.min(1, box.width / (topLeft + topRight), box.width / (bottomLeft + bottomRight), box.height / (topLeft + bottomLeft), box.height / (topRight + bottomRight));
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, radii: declared.map((radius) => radius * scale) };
  };
  const rail = shape(root.querySelector('.muxui-tabs__motion'));
  // Each corner as its outer point, the direction into the box, and its radius, in the order of `corners`.
  const cornerFrames = (box) => [[box.left, box.top, 1, 1], [box.right, box.top, -1, 1], [box.right, box.bottom, -1, -1], [box.left, box.bottom, 1, -1]]
    .map(([x, y, inX, inY], index) => ({ x, y, inX, inY, radius: box.radii[index] }));
  const outside = (inner) => {
    let worst = 0;
    for (const corner of cornerFrames(inner)) {
      const centreX = corner.x + (corner.inX * corner.radius);
      const centreY = corner.y + (corner.inY * corner.radius);
      for (let step = 0; step <= 16; step += 1) {
        const angle = (step / 16) * (Math.PI / 2);
        const pointX = centreX - (corner.inX * corner.radius * Math.cos(angle));
        const pointY = centreY - (corner.inY * corner.radius * Math.sin(angle));
        worst = Math.max(worst, rail.left - pointX, pointX - rail.right, rail.top - pointY, pointY - rail.bottom);
        for (const outer of cornerFrames(rail)) {
          const outerX = outer.x + (outer.inX * outer.radius);
          const outerY = outer.y + (outer.inY * outer.radius);
          if ((pointX - outerX) * outer.inX < 0 && (pointY - outerY) * outer.inY < 0) worst = Math.max(worst, Math.hypot(pointX - outerX, pointY - outerY) - outer.radius);
        }
      }
    }
    return worst;
  };
  const viewportNode = root.querySelector('.muxui-tabs__motion-overflow-viewport');
  const viewport = viewportNode ? shape(viewportNode) : null;
  const edges = [...root.querySelectorAll('.muxui-tabs__motion-edge')].map(shape);
  const [before, after] = ['before', 'after'].map((end) => {
    const node = root.querySelector(`.muxui-tabs__motion-edge--${end}`);
    return node ? shape(node) : null;
  });
  const selected = shape(root.querySelector('[role="tab"][aria-selected="true"]'));
  return {
    radii: rail.radii,
    listPadding: getComputedStyle(root.querySelector('.muxui-tabs__list')).paddingTop,
    selectedOutside: outside(selected),
    scrollLeft: viewportNode?.scrollLeft ?? 0,
    // How far the selected tab stays clear of the up and down arrows; negative is overlap.
    beforeClearance: before ? selected.top - before.bottom : null,
    afterClearance: after ? after.top - selected.bottom : null,
    viewport: viewport && {
      edgeGaps: ['left', 'top', 'right', 'bottom'].map((side) => Math.abs(viewport[side] - rail[side])),
      radii: viewport.radii,
      outside: outside(viewport),
    },
    edgesOutside: edges.map(outside),
    // The up arrow reaches into the top corners and the down arrow into the bottom ones, so both ends' corners are checked.
    edgesInCorners: [
      Boolean(before) && before.top - rail.top < Math.min(rail.radii[0], rail.radii[1]),
      Boolean(after) && rail.bottom - after.bottom < Math.min(rail.radii[2], rail.radii[3]),
    ],
  };
}

for (const engine of browserEngines()) {
  test(`a vertical pill or overflow Tabs rail has its horizontal rail's corners in ${engine}`, { timeout: 180_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/tabs-rail.html': railPage },
      modules: { '/tabs-rail-entry.mjs': railEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 900 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/tabs-rail.html`, { waitUntil: 'load' });
      await tab.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, (railSizes.length * 2 + 2) * railVariants.length);
      await awaitFontsAndFrames(tab);
      // Selects the first or last tab by keyboard and waits until it lies inside its overflow viewport, so a scrolled rail has settled.
      const selectEnd = async (root, key) => {
        await root.locator('[role="tab"][aria-selected="true"]').focus();
        await tab.keyboard.press(key);
        await tab.waitForFunction(([selector, first]) => {
          const node = document.querySelector(selector);
          const tabs = [...node.querySelectorAll('[role="tab"]')];
          const selected = first ? tabs[0] : tabs.at(-1);
          if (selected.getAttribute('aria-selected') !== 'true') return false;
          const viewport = node.querySelector('.muxui-tabs__motion-overflow-viewport');
          if (!viewport) return true;
          const frame = viewport.getBoundingClientRect();
          const box = selected.getBoundingClientRect();
          return box.top >= frame.top - 0.5 && box.bottom <= frame.bottom + 0.5;
        }, [`#${await root.getAttribute('id')}`, key === 'Home']);
        await awaitFontsAndFrames(tab);
      };
      const off = (actual, expected) => Math.abs(actual - expected) > 0.5;
      for (const { name, scheme, density, theme } of railCases) {
        await t.test(name, async () => {
          await tab.evaluate(([colorScheme, densityMode, properties]) => {
            const html = document.documentElement;
            html.setAttribute('data-muxui-color-scheme', colorScheme);
            html.setAttribute('data-muxui-density', densityMode);
            html.removeAttribute('style');
            for (const [property, value] of Object.entries(properties)) html.style.setProperty(property, value);
          }, [scheme, density, theme]);
          await awaitFontsAndFrames(tab);
          const problems = [];
          const rails = [
            ...railSizes.flatMap((size) => railVariants.map((variant) => ({ variant, id: `${variant}-vertical-${size}`, horizontal: `${variant}-horizontal-${size}`, arrows: variant === 'overflow' }))),
            ...['constrained', 'long-panel'].flatMap((layout) => railVariants.map((variant) => ({ variant, id: `${variant}-vertical-${layout}`, horizontal: `${variant}-horizontal-md`, arrows: false }))),
          ];
          for (const { variant, id, horizontal: horizontalId, arrows } of rails) {
            const where = `${id} in ${name}`;
            const horizontal = await tab.locator(`#${horizontalId}`).evaluate(readRail);
            if (theme['--muxui-semantic-shape-pill-radius'] && horizontal.radii.some((radius) => off(radius, 8))) problems.push(`${where}: the horizontal rail did not take the 8px theme radius (${horizontal.radii})`);
            if (theme['--muxui-semantic-layout-inset-tiny'] && horizontal.listPadding !== '0px') problems.push(`${where}: the horizontal rail's padding is ${horizontal.listPadding}, not the theme inset's zero`);
            const root = tab.locator(`#${id}`);
            const first = await root.evaluate(readRail);
            first.radii.forEach((radius, corner) => {
              if (off(radius, horizontal.radii[corner])) problems.push(`${where}: vertical corner ${corner} is ${radius}px, horizontal ${horizontal.radii[corner]}px`);
            });
            if (first.selectedOutside > 0.5) problems.push(`${where}: the selected first tab is ${first.selectedOutside.toFixed(2)}px past the rail`);
            if (variant === 'overflow') {
              const { viewport } = first;
              if (viewport.edgeGaps.some((gap) => gap > 0.5)) problems.push(`${where}: the viewport's edges are ${viewport.edgeGaps} from the rail's`);
              viewport.radii.forEach((radius, corner) => {
                if (off(radius, first.radii[corner])) problems.push(`${where}: viewport corner ${corner} is ${radius}px, the rail's ${first.radii[corner]}px`);
              });
              if (viewport.outside > 0.5) problems.push(`${where}: the viewport is ${viewport.outside.toFixed(2)}px past the rail`);
              if (arrows) {
                if (first.edgesOutside.length !== 2) problems.push(`${where}: ${first.edgesOutside.length} arrows, wanted 2`);
                if (first.edgesOutside.some((distance) => distance > 0.5)) problems.push(`${where}: an arrow is past the rail (${first.edgesOutside})`);
                if (!first.edgesInCorners.every(Boolean)) problems.push(`${where}: the up arrow is not in the top corners or the down arrow not in the bottom ones (${first.edgesInCorners})`);
                if (!(first.beforeClearance >= -0.5)) problems.push(`${where}: the up arrow covers the selected first tab by ${-first.beforeClearance}px`);
              }
            }
            await selectEnd(root, 'End');
            const last = await root.evaluate(readRail);
            if (last.selectedOutside > 0.5) problems.push(`${where}: the selected last tab is ${last.selectedOutside.toFixed(2)}px past the rail`);
            if (Math.abs(last.scrollLeft) > 0.5) problems.push(`${where}: selecting the last tab scrolled the rail ${last.scrollLeft}px sideways`);
            if (arrows && !(last.afterClearance >= -0.5)) problems.push(`${where}: the down arrow covers the selected last tab by ${-last.afterClearance}px`);
            await selectEnd(root, 'Home');
          }
          assert.deepEqual(problems, []);
        });
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
