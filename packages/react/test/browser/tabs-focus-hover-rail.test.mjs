import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { pointOnto, settledOn } from './hover-layer-probes.mjs';
import { contrast, hoverSetups, hoverVariants, schemePage } from './tabs-fixture.mjs';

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
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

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

for (const engine of browserEngines()) {
  test(`a hovered unselected Tab takes the default content colour in every variant and scheme in ${engine}`, { timeout: 120_000 }, async (t) => {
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

// The default theme in each scheme and density, then a pill radius under the computed corner, which the cap must keep (larger than the
// 8px rail inset, so the arrows still reach into its corners),
// a theme rail inset written as a unitless zero, which must still add to lengths, and a negative one, which counts as zero.
const railCases = [
  ...['light', 'dark'].flatMap((scheme) => ['comfortable', 'compact'].map((density) => ({ name: `${scheme} ${density}`, scheme, density, theme: {} }))),
  { name: 'a 12px pill radius', scheme: 'light', density: 'comfortable', theme: { '--muxui-semantic-shape-pill-radius': '12px' } },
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
    // How far the selected tab stays clear of the up and down arrows; negative is overlap. An arrow shows only while the
    // rail can scroll its way, so at either end of the rail that end's arrow is hidden and does not count.
    beforeClearance: before ? selected.top - before.bottom : null,
    afterClearance: after ? after.top - selected.bottom : null,
    arrowsShown: ['before', 'after'].map((end) => {
      const node = root.querySelector(`.muxui-tabs__motion-edge--${end}`);
      return Boolean(node) && getComputedStyle(node).visibility === 'visible';
    }),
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
  test(`a vertical pill or overflow Tabs rail has its horizontal rail's corners in ${engine}`, { timeout: 120_000 }, async (t) => {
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
            if (theme['--muxui-semantic-shape-pill-radius'] && horizontal.radii.some((radius) => off(radius, 12))) problems.push(`${where}: the horizontal rail did not take the 12px theme radius (${horizontal.radii})`);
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
                if (first.arrowsShown[0] || !first.arrowsShown[1]) problems.push(`${where}: at the top the arrows shown are ${first.arrowsShown}, wanted only the down arrow`);
                if (!(first.afterClearance >= -0.5)) problems.push(`${where}: the down arrow covers the selected first tab by ${-first.afterClearance}px`);
              }
            }
            await selectEnd(root, 'End');
            const last = await root.evaluate(readRail);
            if (last.selectedOutside > 0.5) problems.push(`${where}: the selected last tab is ${last.selectedOutside.toFixed(2)}px past the rail`);
            if (Math.abs(last.scrollLeft) > 0.5) problems.push(`${where}: selecting the last tab scrolled the rail ${last.scrollLeft}px sideways`);
            if (arrows && (!last.arrowsShown[0] || last.arrowsShown[1])) problems.push(`${where}: at the bottom the arrows shown are ${last.arrowsShown}, wanted only the up arrow`);
            if (arrows && !(last.beforeClearance >= -0.5)) problems.push(`${where}: the up arrow covers the selected last tab by ${-last.beforeClearance}px`);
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

// A segment rail is set in space-4xs round its tabs in either orientation, while pill and overflow keep space-3xs.
// Computed padding, not box gaps, since a vertical rail's list also carries an end border. A segment tab's shapes (the
// selected indicator, the hover layer and the tab itself) sit concentric in the rail: its 8px radius less the 4px inset.
// Pill and overflow keep the pill radius; a vertical pill or overflow rail's own corners are the test above.
const pill = '9999px';
const insetVariants = {
  segment: { padding: '4px', rail: '8px', indicator: '4px', hover: '4px', tab: '4px' },
  pill: { padding: '8px', rail: pill, indicator: pill, hover: pill, tab: pill },
  overflow: { padding: '8px', rail: pill, indicator: pill, hover: pill, tab: pill },
};

const insetEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';

const h = React.createElement;
const items = ['Day', 'Week', 'Month'].map((label, index) => ({ id: 'tab-' + index, label, panel: h('p', null, label) }));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  ${JSON.stringify(Object.keys(insetVariants))}.flatMap((variant) => ['horizontal', 'vertical'].map((orientation) =>
    h('div', { key: variant + '-' + orientation, id: variant + '-' + orientation },
      h(Tabs, { 'aria-label': variant + ' ' + orientation, items, defaultValue: 'tab-0', variant, orientation }))))));
`;

const insetPage = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/tabs-inset-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`a segment Tabs rail is set in 4px round concentric tabs and pill and overflow 8px, in both orientations, in ${engine}`, { timeout: 60_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/tabs-inset.html': insetPage },
      modules: { '/tabs-inset-entry.mjs': insetEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 900 } });
      await tab.goto(`${url}/tabs-inset.html`, { waitUntil: 'load' });
      await tab.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, Object.keys(insetVariants).length * 2);
      await awaitFontsAndFrames(tab);
      assert.equal(await tab.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
      const shapes = await tab.evaluate((variants) => Object.fromEntries(variants.flatMap((variant) => ['horizontal', 'vertical'].map((orientation) => {
        const root = document.querySelector(`#${variant}-${orientation}`);
        const style = (selector) => getComputedStyle(root.querySelector(selector));
        const list = style('.muxui-tabs__list');
        const shape = {
          padding: [list.paddingTop, list.paddingRight, list.paddingBottom, list.paddingLeft],
          indicator: style('.muxui-tabs__motion-underline').borderTopLeftRadius,
          hover: style('.muxui-tabs__hover').borderTopLeftRadius,
          tab: style('[role="tab"][aria-selected="true"]').borderTopLeftRadius,
        };
        if (variant === 'segment' || orientation === 'horizontal') shape.rail = style('.muxui-tabs__motion').borderTopLeftRadius;
        return [`${variant}-${orientation}`, shape];
      }))), Object.keys(insetVariants));
      const expected = Object.fromEntries(Object.entries(insetVariants).flatMap(([variant, { padding, rail, ...radii }]) => ['horizontal', 'vertical'].map((orientation) => [
        `${variant}-${orientation}`,
        { padding: Array(4).fill(padding), ...radii, ...(variant === 'segment' || orientation === 'horizontal' ? { rail } : {}) },
      ])));
      assert.deepEqual(shapes, expected);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
