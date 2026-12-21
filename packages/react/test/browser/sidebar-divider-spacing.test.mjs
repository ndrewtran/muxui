import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { warmUpServer } from './grid-list-probes.mjs';

// Cross-engine proof for Sidebar row height and the space around a NavDivider. Open rows are the medium control height
// and compact rows the small one, whatever the row holds. A NavDivider before each Section has as much space from the
// text above to its hairline as from the hairline to the heading below, with collapsible, closed and plain sections, in
// both densities; the folded rail draws one line per divider with equal space either side; and a NavDivider between
// plain rows keeps its margins. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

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
}
