import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { warmUpServer } from './grid-list-probes.mjs';

// Cross-engine proof for Sidebar row height and the space around a NavDivider. Open rows are the medium control height
// and compact rows the small one, whatever the row holds. A NavDivider before each Section has as much space from the
// text above to its hairline as from the hairline to the heading below, with collapsible, closed and plain sections, in
// both densities; the folded rail draws one line per divider with equal space either side; and a NavDivider between
// plain rows keeps its margins. A row's icon, label and trailing part sit 8px apart in either density, at every level and
// in the drawer, and the folded icon stays centred in the rail. Every row's label and badge are the body weight, the
// current one's too, and nothing moves on hover, on focus or when a row becomes current. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Sidebar } from '/src/supplemental/sidebar.ts';
import { IconButton } from '/src/supplemental/icon-button.ts';

const h = React.createElement;
const Icon = ({ className }) => h('svg', { className, viewBox: '0 0 24 24', 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 16, height: 16 }));
const item = (name, label, props = {}) => h(Sidebar.NavItem, { key: label, href: '#' + name + '-' + label.toLowerCase(), icon: Icon, ...props }, label);
// A nested group, a row with a badge and a row with an action, then a NavDivider before each Section.
const list = (name, { collapsible = true, closed } = {}) => h(Sidebar.NavList, { 'aria-label': name + ' pages' },
  item(name, 'Catalog', { defaultExpanded: true, items: [{ label: 'Alpha', href: '#' + name + '-alpha' }] }),
  item(name, 'Inbox', { badge: '12' }),
  item(name, 'Starred', { action: h(IconButton, { size: 'sm', 'aria-label': 'Pin Starred' }, h(Icon)) }),
  ...['Team', 'Projects', 'Archive'].flatMap((label) => [
    h(Sidebar.NavDivider, { key: 'divider-' + label }),
    h(Sidebar.Section, { key: label, label, collapsible, defaultExpanded: closed !== label }, item(name, label + ' one'), item(name, label + ' two')),
  ]));
const root = (name, props, options) => h(Sidebar.Root, { 'aria-label': name, ...props }, list(name, options),
  h(Sidebar.Footer, null, h(Sidebar.NavList, null, item(name, 'Help'))));
createRoot(document.getElementById('root')).render(h('div', { className: 'rails' },
  root('open', {}),
  root('closed', {}, { closed: 'Team' }),
  root('plain', {}, { collapsible: false }),
  root('compact', { density: 'compact' }),
  root('compact-closed', { density: 'compact' }, { closed: 'Team' }),
  root('compact-plain', { density: 'compact' }, { collapsible: false }),
  h(Sidebar.Provider, { collapsed: true }, root('rail', {})),
  h(Sidebar.Provider, { collapsed: true }, root('rail-plain', {}, { collapsible: false })),
  h(Sidebar.Provider, { collapsed: true }, root('rail-compact-plain', { density: 'compact' }, { collapsible: false })),
  h(Sidebar.Root, { 'aria-label': 'rows' }, h(Sidebar.NavList, { 'aria-label': 'rows pages' }, item('rows', 'One'), item('rows', 'Two'), h(Sidebar.NavDivider), item('rows', 'Three')))));
`;

const page = () => pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css"><style>.rails { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 16px; } .rails > aside { inline-size: 16rem; block-size: auto; }</style>',
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/sidebar-divider-entry.mjs',
});

/**
 * Each hairline in one Root with the space either side, its rows' heights, and the tokens they come from; runs in the
 * page. Open: from the baseline of the text above to the hairline, and from the hairline to the cap top of the text
 * below (the baseline less the font's cap height). Folded: from the row box above, and to the row box below.
 */
function dividerMetrics(name) {
  const root = document.querySelector(`aside[aria-label="${name}"]`);
  const px = (value) => Number.parseFloat(value) || 0;
  const token = (id) => {
    const probe = document.createElement('div');
    probe.style.inlineSize = `var(--muxui-${id})`;
    root.append(probe);
    const { width } = probe.getBoundingClientRect();
    probe.remove();
    return width;
  };
  const context = document.createElement('canvas').getContext('2d');
  const ink = (element) => {
    const style = getComputedStyle(element);
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    element.append(probe);
    const base = probe.getBoundingClientRect().top;
    probe.remove();
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return { base, cap: base - context.measureText('H').actualBoundingBoxAscent };
  };
  const visible = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
  const list = root.querySelector(':scope > .muxui-sidebar__nav-list');
  const hairlines = [];
  for (const divider of list.querySelectorAll('.muxui-sidebar__nav-divider')) {
    const top = divider.getBoundingClientRect().top + px(getComputedStyle(divider).paddingTop);
    hairlines.push({ top, bottom: top + px(getComputedStyle(divider, '::before').borderTopWidth) });
  }
  for (const section of list.querySelectorAll('.muxui-sidebar__section')) {
    const line = getComputedStyle(section, '::before');
    if (line.content === 'none' || line.display === 'none' || !px(line.borderTopWidth)) continue;
    const top = section.getBoundingClientRect().top + px(line.marginTop);
    hairlines.push({ top, bottom: top + px(line.borderTopWidth) });
  }
  hairlines.sort((a, b) => a.top - b.top);
  const links = [...list.querySelectorAll('.muxui-sidebar__nav-link')].filter(visible).map((link) => link.getBoundingClientRect());
  let lines;
  if (root.hasAttribute('data-muxui-collapsed')) {
    const boxes = [...links.map(({ top, bottom }) => ({ top, bottom })), ...hairlines.map((line) => ({ ...line, line: true }))].sort((a, b) => a.top - b.top);
    lines = boxes.flatMap((box, index) => (box.line ? [{ kind: 'rail', above: box.top - boxes[index - 1].bottom, below: boxes[index + 1].top - box.bottom }] : []));
  } else {
    const texts = [...list.querySelectorAll('.muxui-sidebar__nav-label, .muxui-sidebar__section-label')].filter(visible)
      .map((element) => ({ kind: element.matches('.muxui-sidebar__nav-label') ? 'row' : element.closest('.muxui-sidebar__section-toggle') ? 'toggle' : 'plain', ...ink(element) }));
    lines = hairlines.map((line) => {
      const above = texts.filter((text) => text.base <= line.top).at(-1);
      const below = texts.find((text) => text.cap >= line.bottom);
      return { kind: `${above.kind}>${below.kind}`, above: line.top - above.base, below: below.cap - line.bottom };
    });
  }
  const rows = [...root.querySelectorAll('.muxui-sidebar__nav-link')].filter(visible).map((link) => ({ label: link.textContent, height: link.getBoundingClientRect().height }));
  const divider = getComputedStyle(list.querySelector('.muxui-sidebar__nav-divider'));
  const heading = list.querySelector('.muxui-sidebar__nav-divider + .muxui-sidebar__section .muxui-sidebar__section-label');
  return {
    lines,
    rows,
    // Two neighbouring top-level rows.
    pitch: root.querySelector('a[href$="-starred"]')?.getBoundingClientRect().top - root.querySelector('a[href$="-inbox"]')?.getBoundingClientRect().top,
    dividers: list.querySelectorAll('.muxui-sidebar__nav-divider').length,
    dividerMargins: [px(divider.marginTop), px(divider.marginBottom)],
    labelPaddingTop: heading && px(getComputedStyle(heading).paddingTop),
    tokens: { sizeSm: token('control-size-sm'), sizeMd: token('control-size-md'), denseGap: token('semantic-layout-dense-gap') },
  };
}

const gapEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Sidebar } from '/src/supplemental/sidebar.ts';

const h = React.createElement;
const Icon = ({ className }) => h('svg', { className, viewBox: '0 0 24 24', 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 16, height: 16 }));
const item = (label, props = {}) => h(Sidebar.NavItem, { href: '#' + label.toLowerCase(), icon: Icon, ...props }, label);
// Rows with a badge, a long label, no icon and an external icon, then a details group and a link group two levels deep.
const list = (current = 'Home') => h(React.Fragment, null,
  h(Sidebar.NavList, { 'aria-label': 'Pages' },
    item('Home', { current: current === 'Home', badge: '3' }),
    item('Quarterly planning and review documents', { href: '#long', badge: '12', current: current === 'Long' }),
    item('Plain', { icon: undefined }),
    item('Site', { external: true }),
    item('Files', { href: undefined, defaultExpanded: true, items: [{ label: 'Alpha', icon: Icon, defaultExpanded: true, items: [{ label: 'Deep', href: '#deep' }] }] }),
    item('Teams', { defaultExpanded: true, items: [{ label: 'Red', href: '#red', icon: Icon, defaultExpanded: true, items: [{ label: 'Rose', href: '#rose', current: true }] }] }),
    h(Sidebar.Section, { label: 'Team', collapsible: true }, item('Notes')),
    h(Sidebar.Section, { label: 'Archive' }, item('Old'))),
  h(Sidebar.Footer, null, h(Sidebar.NavList, null, item('Help'))));
const root = (name, density, current) => h(Sidebar.Root, { 'aria-label': name, density }, list(current));
function Moving() {
  const [current, setCurrent] = React.useState('Home');
  window.__setCurrent = setCurrent;
  return root('moving', undefined, current);
}
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h('div', { className: 'rails' },
    root('default'),
    root('compact', 'compact'),
    h(Moving),
    h(Sidebar.Provider, null, root('foldable')),
    h(Sidebar.Provider, { collapsed: true }, root('rail')),
    h(Sidebar.Provider, { collapsed: true }, root('rail-compact', 'compact'))),
  h(Sidebar.MobileTrigger, null, list())));
`;

// 12rem is well under the 16rem open width, so the long label truncates beside its badge.
const gapPage = () => pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css"><style>.rails { display: flex; align-items: flex-start; gap: 16px; } .rails > aside { block-size: auto; } .rails > aside:not([data-muxui-collapsed]) { inline-size: 12rem; }</style>',
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/sidebar-gap-entry.mjs',
});

/** Each row by its label: where its text starts and the space to its icon and trailing part, in px; runs in the page. */
function rowMetrics(selector) {
  const root = document.querySelector(selector);
  const start = root.querySelector('.muxui-sidebar__nav-link').getBoundingClientRect().left;
  return Object.fromEntries([...root.querySelectorAll('.muxui-sidebar__nav-link')].map((link) => {
    // A nested row's label is the link's own text, with no element around it.
    const label = link.querySelector('.muxui-sidebar__nav-label');
    const range = document.createRange();
    range.selectNodeContents(label ?? [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE));
    const text = (label ?? range).getBoundingClientRect();
    const row = link.getBoundingClientRect();
    const icon = link.querySelector('.muxui-sidebar__nav-icon')?.getBoundingClientRect();
    const trailing = link.querySelector('.muxui-sidebar__nav-badge, .muxui-sidebar__nav-external, .muxui-sidebar__nav-chevron')?.getBoundingClientRect();
    return [range.toString(), {
      textStart: text.left - start,
      iconGap: icon && text.left - icon.right,
      // A nested label is as wide as its text, so only a top-level row's trailing part sits right after its label.
      trailingGap: label && trailing && trailing.left - text.right,
      trailing: trailing && { width: trailing.width, end: row.right - trailing.right },
      weights: [link, ...link.querySelectorAll('.muxui-sidebar__nav-label, .muxui-sidebar__nav-badge')].map((node) => getComputedStyle(node).fontWeight),
      truncated: Boolean(label) && label.scrollWidth > label.clientWidth && getComputedStyle(label).textOverflow === 'ellipsis',
    }];
  }));
}

/** The centres of the top-level icons and stand-in marks in a folded Root, and of the rail inside its 1px edge; runs in the page. */
function railCentres(name) {
  const root = document.querySelector(`aside[aria-label="${name}"]`);
  const box = root.getBoundingClientRect();
  return {
    rail: box.left + (box.width - Number.parseFloat(getComputedStyle(root).borderRightWidth)) / 2,
    icons: [...root.querySelectorAll('.muxui-sidebar__nav-link:not(.muxui-sidebar__nav-child-link) :is(.muxui-sidebar__nav-icon, .muxui-sidebar__nav-mark)')].map((node) => {
      const { left, width } = node.getBoundingClientRect();
      return left + width / 2;
    }),
  };
}

/** The boxes of a Root's rows and of every part in them, in px; runs in the page. */
function rowBoxes(name) {
  return [...document.querySelectorAll(`aside[aria-label="${name}"] .muxui-sidebar__nav-link, aside[aria-label="${name}"] .muxui-sidebar__nav-link *`)].map((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return [left, top, width, height].map((value) => Math.round(value * 100) / 100);
  });
}

/** The weights of the text Sidebar sets apart from its rows; runs in the page. */
function otherWeights() {
  const weight = (selector) => getComputedStyle(document.querySelector(selector)).fontWeight;
  return {
    toggle: weight('.muxui-sidebar__section-toggle > .muxui-sidebar__section-label'),
    heading: weight('.muxui-sidebar__section-heading > .muxui-sidebar__section-label'),
    mark: weight('.muxui-sidebar__nav-mark'),
  };
}

/** The fill and the colours of a row's text and icon, against the system colours; runs in the page. */
function forcedColours(selector) {
  const row = document.querySelector(selector);
  const style = getComputedStyle(row);
  const probe = document.body.appendChild(document.createElement('span'));
  const system = Object.fromEntries(['Highlight', 'HighlightText', 'LinkText'].map((name) => {
    probe.style.color = name;
    return [name, getComputedStyle(probe).color];
  }));
  probe.remove();
  return { system, fill: style.backgroundColor, adjust: style.forcedColorAdjust, outline: style.outlineColor, colours: [row, ...row.children].map((node) => getComputedStyle(node).color) };
}

for (const engine of browserEngines()) {
  test(`Sidebar rows are the control height and a divider before a Section has equal space either side in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/supplemental/icon-button.ts'],
      pages: { '/sidebar-divider.html': page },
      modules: { '/sidebar-divider-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar-divider.html`, 'aside');
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
      try {
        const tab = await context.newPage();
        const errors = [];
        tab.on('pageerror', (error) => errors.push(error.message));
        await tab.goto(`${url}/sidebar-divider.html`, { waitUntil: 'load' });
        await tab.locator('aside[aria-label="rail"][data-muxui-collapsed]').waitFor();
        await tab.locator('aside[aria-label="rows"] a[href="#rows-three"]').waitFor();
        await awaitFontsAndFrames(tab);
        const names = ['open', 'closed', 'plain', 'compact', 'compact-closed', 'compact-plain', 'rail', 'rail-plain', 'rail-compact-plain', 'rows'];
        const metrics = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await tab.evaluate(dividerMetrics, name)])));
        const { tokens: t } = metrics.open;
        const label = (name, message) => `${engine} ${name}: ${message} (${JSON.stringify(metrics[name].lines)})`;

        // Every row, whatever it holds (a badge, an action, a nested link, the footer), is the control height, open and folded.
        for (const name of ['open', 'plain', 'rail', 'rows']) {
          for (const row of metrics[name].rows) assert.ok(Math.abs(row.height - t.sizeMd) < 0.05, `${engine} ${name}: row ${row.label} is ${t.sizeMd}px tall (${row.height})`);
          if (name !== 'rows') assert.ok(Math.abs(metrics[name].pitch - (t.sizeMd + t.denseGap)) < 0.05, `${engine} ${name}: rows step by their height and the list's gap (${metrics[name].pitch})`);
        }
        for (const name of ['compact', 'compact-plain']) {
          for (const row of metrics[name].rows) assert.ok(Math.abs(row.height - t.sizeSm) < 0.05, `${engine} ${name}: row ${row.label} is ${t.sizeSm}px tall (${row.height})`);
        }

        // Open, closed and plain sections in both densities: the text above and below sit equally far from each hairline.
        const kinds = { open: 'row>toggle', closed: 'toggle>toggle', plain: 'row>plain', compact: 'row>toggle', 'compact-closed': 'toggle>toggle', 'compact-plain': 'row>plain' };
        for (const [name, kind] of Object.entries(kinds)) {
          assert.equal(metrics[name].lines.length, 3, label(name, 'one line per divider'));
          assert.ok(metrics[name].lines.some((line) => line.kind === kind), label(name, `measures a ${kind} divider`));
          for (const line of metrics[name].lines) assert.ok(Math.abs(line.above - line.below) <= 1, label(name, `${line.kind} has equal space above and below`));
        }
        // A plain heading starts where a collapsible one does.
        for (const [plain, collapsible] of [['plain', 'open'], ['compact-plain', 'compact']]) {
          assert.ok(Math.abs(metrics[plain].lines[0].below - metrics[collapsible].lines[0].below) <= 0.05, label(plain, `a plain heading sits as far below its divider as a collapsible one (${metrics[collapsible].lines[0].below})`));
        }

        // Folded, each divider before a Section is the one line, with the same space to the row above and below.
        // A folded plain heading keeps the rail's padding reset, in either density.
        for (const name of ['rail', 'rail-plain', 'rail-compact-plain']) {
          assert.equal(metrics[name].lines.length, metrics[name].dividers, label(name, 'one line per divider'));
          for (const line of metrics[name].lines) assert.ok(Math.abs(line.above - line.below) <= 1, label(name, 'equal space either side of the line'));
          assert.equal(metrics[name].labelPaddingTop, 0, `${engine} ${name}: the clipped heading has no padding (${metrics[name].labelPaddingTop})`);
        }

        // A NavDivider between plain rows keeps its dense-gap margins and sits midway between them.
        assert.deepEqual(metrics.rows.dividerMargins, [t.denseGap, t.denseGap], `${engine}: a divider between rows keeps its margins`);
        for (const line of metrics.rows.lines) assert.ok(Math.abs(line.above - line.below) <= 1, label('rows', 'a divider between rows sits midway'));
        assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
      } finally {
        await context.close();
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
  test(`Sidebar rows keep 8px between the icon, the label and what trails it in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts'],
      pages: { '/sidebar-gap.html': gapPage },
      modules: { '/sidebar-gap-entry.mjs': gapEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar-gap.html`, 'aside');
      const tab = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/sidebar-gap.html`, { waitUntil: 'load' });
      await tab.locator('aside[aria-label="rail-compact"][data-muxui-collapsed]').waitFor();
      await awaitFontsAndFrames(tab);
      const rows = Object.fromEntries(await Promise.all(['default', 'compact', 'foldable'].map(async (name) => [name, await tab.evaluate(rowMetrics, `aside[aria-label="${name}"]`)])));
      const rails = Object.fromEntries(await Promise.all(['rail', 'rail-compact'].map(async (name) => [name, await tab.evaluate(railCentres, name)])));
      await tab.locator('.muxui-sidebar__mobile-trigger').click();
      await tab.locator('.muxui-sidebar__mobile-dialog a[href="#help"]').waitFor();
      rows.drawer = await tab.evaluate(rowMetrics, '.muxui-sidebar__mobile-dialog');

      const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.1, `${engine} ${message} (${actual} vs ${expected})`);
      const long = 'Quarterly planning and review documents';
      for (const [name, metrics] of Object.entries(rows)) {
        for (const [label, { weights }] of Object.entries(metrics)) assert.deepEqual([...new Set(weights)], ['400'], `${engine} ${name}: ${label} and its badge are the body weight`);
        for (const label of ['Home', long, 'Site', 'Files', 'Alpha', 'Teams', 'Red', 'Help']) near(metrics[label].iconGap, 8, `${name}: ${label} is 8px from its icon`);
        for (const label of ['Home', long, 'Site', 'Files']) near(metrics[label].trailingGap, 8, `${name}: what trails ${label} is 8px from it`);
        assert.ok(metrics[long].truncated, `${engine} ${name}: the long label ends in an ellipsis`);
        assert.ok(metrics[long].trailing.width > 0, `${engine} ${name}: the long label's badge still shows`);
        near(metrics[long].trailing.end, metrics.Home.trailing.end, `${name}: the long label's badge ends where the others do`);
        // A stand-in mark waiting in a folding Root takes no room, so a row without an icon starts where it always does.
        near(metrics.Plain.textStart, rows.default.Plain.textStart, `${name}: a row without an icon starts at the row's padding`);
      }
      // In the default density, rows two levels deep start at their parent's label when it has an icon.
      for (const name of ['default', 'foldable', 'drawer']) {
        for (const [parent, child] of [['Alpha', 'Deep'], ['Red', 'Rose']]) near(rows[name][child].textStart, rows[name][parent].textStart, `${name}: ${child} starts at the label of ${parent}`);
      }
      for (const [name, { rail, icons }] of Object.entries(rails)) {
        assert.equal(icons.length, 9, `${engine} ${name}: every top-level row keeps an icon or a mark`);
        for (const icon of icons) assert.ok(Math.abs(icon - rail) <= 0.5, `${engine} ${name}: the folded icon is centred in the rail (${icon} vs ${rail})`);
      }
      assert.deepEqual(await tab.evaluate(otherWeights), { toggle: '600', heading: '600', mark: '600' }, `${engine}: headings and marks keep their weight`);

      // Hover, focus and becoming current leave every row and part where it was.
      await tab.keyboard.press('Escape');
      await tab.locator('.muxui-sidebar__mobile-dialog').waitFor({ state: 'detached' });
      const moving = 'aside[aria-label="moving"] a[href="#long"]';
      const boxes = await tab.evaluate(rowBoxes, 'moving');
      await tab.locator(moving).hover();
      assert.deepEqual(await tab.evaluate(rowBoxes, 'moving'), boxes, `${engine}: nothing moves on hover`);
      await tab.locator(moving).focus();
      assert.deepEqual(await tab.evaluate(rowBoxes, 'moving'), boxes, `${engine}: nothing moves on focus`);
      await tab.evaluate(() => window.__setCurrent('Long'));
      await tab.locator(`${moving}[aria-current="page"]`).waitFor();
      assert.deepEqual(await tab.evaluate(rowBoxes, 'moving'), boxes, `${engine}: nothing moves when a row becomes current`);

      // Forced colours remove the current row's fill, so it takes the Highlight pair. WebKit has no forced-colors mode.
      if (engine !== 'webkit') {
        await tab.emulateMedia({ forcedColors: 'active' });
        const current = await tab.evaluate(forcedColours, 'aside[aria-label="default"] a[href="#home"]');
        const { Highlight, HighlightText, LinkText } = current.system;
        assert.deepEqual({ fill: current.fill, adjust: current.adjust, outline: current.outline }, { fill: Highlight, adjust: 'none', outline: Highlight }, `${engine}: under forced colours the current row is filled with Highlight`);
        assert.deepEqual([...new Set(current.colours)], [HighlightText], `${engine}: its label, icon and badge are HighlightText`);
        const resting = await tab.evaluate(forcedColours, 'aside[aria-label="default"] a[href="#long"]');
        assert.ok(resting.fill !== Highlight && resting.colours[0] === LinkText, `${engine}: a resting row keeps LinkText and no Highlight fill (${JSON.stringify(resting)})`);
      }
      assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
