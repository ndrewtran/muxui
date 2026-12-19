import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// The filled Tabs rails' shape: a vertical rail's corners, and each variant's inset and concentric radii. Runs in every
// engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).
//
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
// Computed padding, not box gaps. A segment tab's shapes (the selected indicator, the hover layer and the tab itself) sit
// concentric in the rail: its 8px radius less the 4px inset.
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
