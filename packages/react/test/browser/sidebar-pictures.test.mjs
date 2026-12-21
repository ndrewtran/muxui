import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { warmUpServer } from './grid-list-probes.mjs';

// Cross-engine proof for a Sidebar row's picture and Provider's `pictures` setting, in light and dark: a picture is
// centred on the icons' line in a taller row, open, folded, in the drawer and in a compact Root; the setting lines every
// top-level label up with the ones beside pictures, with or without a picture, and nested rows follow their parent's
// label; the slot sizes whatever picture it is given; nothing clips a ring drawn just outside one; nothing in a row moves as
// the rail folds; and under forced colours a Badge, muted text and a picture in the current row all read. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Avatar } from '/src/supplemental/avatar.ts';
import { Badge } from '/src/supplemental/badge.ts';
import { Sidebar } from '/src/supplemental/sidebar.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
const Icon = ({ className }) => h('svg', { className, viewBox: '0 0 24 24', 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 16, height: 16 }));
const picture = (className) => h(Avatar.Root, { size: 'sm', className }, h(Avatar.Fallback, null, 'C'));
const image = h('img', { width: 64, height: 64, alt: '', src: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>') });
const item = (label, props) => h(Sidebar.NavItem, { key: label, href: '#' + label.toLowerCase(), ...props }, label);
const items = (name) => [{ label: name + ' plan', href: '#' + name + '-plan' }, { label: name + ' notes', href: '#' + name + '-notes', icon: Icon, defaultExpanded: true, items: [{ label: name + ' draft', href: '#' + name + '-draft' }] }];
// Icon rows and a row with neither, then picture rows: plain, ringed with a badge, a link group, a details group and a 64px image.
const list = (name, { pictured = true } = {}) => h(React.Fragment, null,
  h(Sidebar.NavList, { 'aria-label': name + ' pages' },
    item('Home', { icon: Icon, badge: '2' }),
    item('Plain'),
    item('Shelf', { icon: Icon, defaultExpanded: true, items: items('shelf') }),
    pictured && h(Sidebar.Section, { label: 'Teams', collapsible: true },
      item('Ceramics', { picture: picture(), current: true }),
      item('Letterpress', { picture: picture('ringed'), badge: 'Invited' }),
      item('Weaving', { picture: picture(), defaultExpanded: true, items: items('weaving') }),
      item('Dyeing', { href: undefined, picture: picture(), defaultExpanded: true, items: items('dyeing') }),
      item('Glass', { picture: image }))),
  h(Sidebar.Footer, null, h(Sidebar.NavList, null, item('Help', { icon: Icon }))));
const root = (name, options, props) => h(Sidebar.Root, { 'aria-label': name, ...props }, list(name, options));
const views = {
  still: () => h(React.Fragment, null,
    h('div', { className: 'rails' },
      h(Sidebar.Provider, { pictures: true }, root('on')),
      h(Sidebar.Provider, { pictures: true }, root('on-empty', { pictured: false })),
      h(Sidebar.Provider, null, root('off')),
      h(Sidebar.Provider, { pictures: true }, root('compact', {}, { density: 'compact' })),
      h(Sidebar.Provider, { pictures: true, collapsed: true }, root('rail')),
      h(Sidebar.Provider, { pictures: true, collapsed: true }, root('rail-compact', {}, { density: 'compact' }))),
    h(Sidebar.Provider, { pictures: true }, h(Sidebar.MobileTrigger, null, list('drawer')))),
  // Current rows holding text with colours of its own; \`data-reads\` names the pair each should read in.
  forced: () => h(Sidebar.Root, { 'aria-label': 'forced' }, h(Sidebar.NavList, { 'aria-label': 'forced pages' },
    ...['neutral', 'success'].flatMap((tone) => ['soft', 'solid'].map((variant) => item(tone + ' ' + variant, { icon: Icon, current: true, badge: h('span', { 'data-reads': variant }, h(Badge, { tone, variant }, 'New')) }))),
    h(Sidebar.NavItem, { href: '#muted', current: true }, h('span', null, 'Archive ', h('span', { 'data-reads': 'soft', style: { color: 'var(--muxui-semantic-content-muted)' } }, 'read only'))),
    h(Sidebar.NavItem, { href: '#picture', current: true, picture: h('span', { 'data-reads': 'picture', style: { display: 'contents' } }, picture()) }, 'Ceramics'),
    h(Sidebar.NavItem, { current: true, defaultExpanded: true, items: [{ href: '#child', current: true, label: h(Badge, { variant: 'solid' }, h('span', { 'data-reads': 'solid' }, 'Beta')) }] }, 'Group'))),
  fold: () => h(Sidebar.Provider, { pictures: true }, h(Sidebar.Toggle), h('div', { className: 'rails' }, root('fold'))),
};
createRoot(document.getElementById('root')).render(views[params.get('view')]());
`;

const page = (url) => pageShell({
  attributes: `data-muxui-color-scheme="${url.searchParams.get('scheme') ?? 'light'}"`,
  head: '<link rel="stylesheet" href="/generated/styles.css"><style>.rails { display: flex; align-items: flex-start; gap: 16px; } .rails > aside { flex: none; block-size: auto; } .ringed { outline: 1px dashed; outline-offset: 1px; }</style>',
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/sidebar-pictures-entry.mjs',
});

/**
 * Each row by its label, in px from the row's own inline start: the centre of its icon or picture, its label's start and
 * its height. A row nested in another measures from the column's rows, so nesting shows. Runs in the page.
 */
function rowMetrics(selector) {
  const root = document.querySelector(selector);
  const start = root.querySelector('.muxui-sidebar__nav-link').getBoundingClientRect().left;
  return Object.fromEntries([...root.querySelectorAll('.muxui-sidebar__nav-link')].filter((link) => link.checkVisibility({ visibilityProperty: true })).map((link) => {
    const label = link.querySelector('.muxui-sidebar__nav-label');
    const range = document.createRange();
    range.selectNodeContents(label ?? [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE));
    const row = link.getBoundingClientRect();
    const mark = link.querySelector('.muxui-sidebar__nav-picture > *, .muxui-sidebar__nav-icon')?.getBoundingClientRect();
    return [range.toString(), {
      centre: mark && mark.left + mark.width / 2 - start,
      middle: mark && mark.top + mark.height / 2 - (row.top + row.height / 2),
      size: mark?.width,
      text: (label ?? range).getBoundingClientRect().left - start,
      height: row.height,
      mark: link.querySelector('.muxui-sidebar__nav-mark') !== null,
    }];
  }));
}

/** Where a 1px ring 1px outside the ringed picture ends, against its row, its label and every box that clips; runs in the page. */
function ringMetrics(selector) {
  const picture = document.querySelector(`${selector} .ringed`);
  const link = picture.closest('.muxui-sidebar__nav-link');
  const { left, top, right, bottom } = picture.getBoundingClientRect();
  const ring = { left: left - 2, top: top - 2, right: right + 2, bottom: bottom + 2 };
  const room = (box) => Math.min(ring.left - box.left, ring.top - box.top, box.right - ring.right, box.bottom - ring.bottom);
  const clips = (style) => style.overflowX !== 'visible' || style.overflowY !== 'visible' || style.clipPath !== 'none' || /paint|strict|content/u.test(style.contain);
  const clipping = [];
  for (let node = picture.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    if (clips(getComputedStyle(node))) clipping.push({ node: node.className || node.localName, room: room(node.getBoundingClientRect()), inRow: link.contains(node) });
  }
  return { row: room(link.getBoundingClientRect()), label: link.querySelector('.muxui-sidebar__nav-label').getBoundingClientRect().left - ring.right, clipping };
}

/**
 * Every text in the current rows under forced colours: its colour, the fill it is painted on, their contrast, and whether
 * the two are the system's own Highlight pair, whose contrast is the system's. Runs in the page.
 */
function forcedText() {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const paint = (...colors) => {
    context.clearRect(0, 0, 1, 1);
    for (const color of colors) { context.fillStyle = color; context.fillRect(0, 0, 1, 1); }
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const probe = document.body.appendChild(document.createElement('span'));
  probe.style.forcedColorAdjust = 'none';
  const system = (name) => { probe.style.color = name; return getComputedStyle(probe).color; };
  const [canvas, canvasText, highlight, highlightText] = ['Canvas', 'CanvasText', 'Highlight', 'HighlightText'].map(system);
  probe.remove();
  const pairs = { soft: [highlightText, paint(canvas, highlight)], solid: [highlight, paint(canvas, highlight, highlightText)], picture: [canvasText, paint(canvas)] };
  const luminance = (rgb) => rgb.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const texts = [];
  const walker = document.createTreeWalker(document.querySelector('aside'), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const { parentElement } = node;
    if (!parentElement.closest('.muxui-sidebar__nav-link--current')) continue;
    const fills = [];
    for (let element = parentElement; element; element = element.parentElement) fills.unshift(getComputedStyle(element).backgroundColor);
    const { color } = getComputedStyle(parentElement);
    const ground = paint(canvas, ...fills);
    const [high, low] = [luminance(paint(canvas, ...fills, color)), luminance(ground)].sort((a, b) => b - a);
    const expected = parentElement.closest('[data-reads]')?.dataset.reads ?? 'soft';
    texts.push({
      text: `${node.data} (${expected}) in ${parentElement.closest('.muxui-sidebar__nav-link').textContent}`,
      color, ground: ground.join(), ratio: Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100,
      expected: `${pairs[expected][0]} on ${pairs[expected][1].join()}`,
      highlightPair: ['soft', 'solid'].some((pair) => color === pairs[pair][0] && ground.join() === pairs[pair][1].join()),
    });
  }
  return texts;
}

/**
 * Folds or unfolds Root and, each frame until it holds its final width, records every top-level row's height, its icon's
 * or picture's place from the row's start, and its label's for as long as the label shows. Runs in the page.
 */
async function sampleFold() {
  const root = document.querySelector('aside');
  const links = [...root.querySelectorAll('.muxui-sidebar__nav-link:not(.muxui-sidebar__nav-child-link)')];
  const read = () => links.map((link) => {
    const row = link.getBoundingClientRect();
    const mark = link.querySelector('.muxui-sidebar__nav-picture, .muxui-sidebar__nav-icon')?.getBoundingClientRect();
    const label = link.querySelector('.muxui-sidebar__nav-label');
    const shows = Number(getComputedStyle(label).opacity) > 0;
    return [row.height, mark && mark.left - row.left, mark && mark.top - row.top, shows && label.getBoundingClientRect().left - row.left].map((value) => value && Math.round(value * 10) / 10);
  });
  const from = root.getBoundingClientRect().width;
  const samples = [{ width: from, rows: read() }];
  document.querySelector('.muxui-sidebar__toggle').click();
  await new Promise((resolve) => {
    let last;
    const step = () => {
      const { width } = root.getBoundingClientRect();
      samples.push({ width, rows: read() });
      if (width !== from && width === last && root.getAnimations({ subtree: true }).every(({ playState }) => playState !== 'running')) resolve();
      else { last = width; requestAnimationFrame(step); }
    };
    requestAnimationFrame(step);
  });
  return samples;
}

for (const engine of browserEngines()) {
  test(`Sidebar pictures sit on the icons' line and every label lines up with them in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/supplemental/avatar.ts', 'src/supplemental/badge.ts'],
      pages: { '/sidebar-pictures.html': page },
      modules: { '/sidebar-pictures-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar-pictures.html?view=still`, 'aside');
      const errors = [];
      const open = async (query, options) => {
        const tab = await browser.newPage({ viewport: { width: 1500, height: 1000 }, locale: 'en-US', ...options });
        tab.on('pageerror', (error) => errors.push(error.message));
        await tab.goto(`${url}/sidebar-pictures.html?${query}`, { waitUntil: 'load' });
        await tab.locator('aside[data-muxui-sidebar-ready]').first().waitFor();
        await awaitFontsAndFrames(tab);
        return tab;
      };
      const ringed = ['Letterpress'];
      const pictured = ['Ceramics', ...ringed, 'Weaving', 'Dyeing', 'Glass'];
      const icons = ['Home', 'Shelf', 'Help'];

      for (const scheme of ['light', 'dark']) {
        const tab = await open(`view=still&scheme=${scheme}`, { reducedMotion: 'reduce' });
        const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.1, `${engine} ${scheme} ${message} (${actual} vs ${expected})`);
        const column = (name) => `aside[aria-label="${name}"]`;
        const read = async (name) => tab.evaluate(rowMetrics, column(name));
        const names = ['on', 'on-empty', 'off', 'compact', 'rail', 'rail-compact'];
        const rows = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await read(name)])));
        const rings = Object.fromEntries(await Promise.all(['on', 'off', 'compact', 'rail', 'rail-compact'].map(async (name) => [name, await tab.evaluate(ringMetrics, column(name))])));
        const railWidth = await tab.locator(column('rail')).evaluate((node) => node.getBoundingClientRect().width - Number.parseFloat(getComputedStyle(node).borderRightWidth));
        await tab.locator('.muxui-sidebar__mobile-trigger').click();
        await tab.locator('.muxui-sidebar__mobile-dialog a[href="#help"]').waitFor();
        rows.drawer = await tab.evaluate(rowMetrics, '.muxui-sidebar__mobile-dialog');
        rings.drawer = await tab.evaluate(ringMetrics, '.muxui-sidebar__mobile-dialog');

        // One line of icons and pictures, 22px from the row's edge, wherever the rows are; only a picture's row is taller.
        near(railWidth, 60, 'the rail keeps its width');
        for (const name of ['rail', 'rail-compact']) assert.ok(await tab.locator(`${column(name)} > .muxui-sidebar__nav-list`).evaluate((list) => list.scrollWidth <= list.clientWidth), `${engine} ${scheme} ${name}: the list does not scroll sideways`);
        for (const [name, metrics] of Object.entries(rows)) {
          const compact = name.includes('compact');
          for (const label of [...icons, ...(name === 'on-empty' ? [] : pictured)]) {
            near(metrics[label].centre, 22, `${name}: ${label} is centred on the icons' line`);
            near(metrics[label].middle, 0, `${name}: ${label} is centred in its row`);
            const isPicture = pictured.includes(label);
            near(metrics[label].size, isPicture ? (compact ? 24 : 32) : 20, `${name}: the size of ${label}`);
            near(metrics[label].height, compact ? 32 : isPicture ? 40 : 36, `${name}: the height of ${label}`);
            assert.equal(metrics[label].mark, false, `${engine} ${name}: ${label} has no stand-in letter`);
          }
          near(metrics.Plain.height, compact ? 32 : 36, `${name}: a row with neither keeps its height`);
        }

        // With the setting on, every label starts 8px after a picture, pictures or not; a row with neither stays put.
        for (const [name, start] of [['on', 46], ['on-empty', 46], ['drawer', 46], ['compact', 42]]) {
          for (const label of [...icons, ...(name === 'on-empty' ? [] : pictured)]) near(rows[name][label].text, start, `${name}: ${label} starts on the one line of names`);
          near(rows[name].Plain.text, 12, `${name}: a row with neither starts where it did`);
        }
        // Off, only a row with a picture has its label moved along.
        for (const label of icons) near(rows.off[label].text, 40, `off: ${label} starts 8px after its icon`);
        for (const label of pictured) near(rows.off[label].text, 46, `off: ${label} starts 8px after its picture`);

        // Nested rows keep the place they have against their parent's label without the setting or a picture.
        for (const [name, parents, gaps] of [
          ['on', ['Shelf', 'Weaving', 'Dyeing'], [0, 24]], ['on-empty', ['Shelf'], [0, 24]], ['off', ['Shelf', 'Weaving', 'Dyeing'], [0, 24]], ['drawer', ['Shelf', 'Weaving', 'Dyeing'], [0, 24]], ['compact', ['Shelf', 'Weaving', 'Dyeing'], [-8, 16]],
        ]) {
          for (const parent of parents) {
            const [plan, notes] = ['plan', 'notes'].map((entry) => rows[name][`${parent.toLowerCase()} ${entry}`].text - rows[name][parent].text);
            near(plan, gaps[0], `${name}: a row under ${parent} keeps its place against its label`);
            near(notes, gaps[1], `${name}: a row with an icon under ${parent} does too`);
          }
        }

        for (const [name, { row, label, clipping }] of Object.entries(rings)) {
          assert.ok(row >= 2 - 0.1, `${engine} ${scheme} ${name}: the ring stays clear of its row's edge (${row})`);
          if (!name.startsWith('rail')) near(label, 6, `${name}: the ring stays clear of the label`);
          assert.deepEqual(clipping.filter(({ inRow, room }) => inRow || room < 0), [], `${engine} ${scheme} ${name}: nothing clips the ring`);
          assert.ok(clipping.length > 0, `${engine} ${scheme} ${name}: the boxes that do clip were checked`);
        }
        await tab.close();
      }

      // Under forced colours the current row's fill is Highlight, and everything in it that brings a colour of its own reads
      // there: a soft Badge and muted text in HighlightText, a solid Badge inverted, a picture on its own Canvas disc.
      // WebKit has no forced-colors mode.
      for (const scheme of engine === 'webkit' ? [] : ['light', 'dark']) {
        const tab = await open(`view=forced&scheme=${scheme}`, { reducedMotion: 'reduce', forcedColors: 'active', colorScheme: scheme });
        for (const hovered of [false, true]) {
          if (hovered) await tab.locator('a[href="#neutral solid"]').hover();
          const texts = await tab.evaluate(forcedText);
          if (process.env.SIDEBAR_FORCED_PRINT) console.log(engine, scheme, hovered, JSON.stringify(texts, null, 1));
          assert.equal(texts.length, 14, `${engine} ${scheme}: every text in the current rows was read`);
          for (const { text, color, ground, ratio, expected, highlightPair } of texts) {
            const where = `${engine} ${scheme}${hovered ? ', a row hovered' : ''}: ${text}`;
            assert.equal(`${color} on ${ground}`, expected, where);
            assert.ok(ratio >= 4.5 || highlightPair, `${where} reads ${ratio}:1`);
          }
        }
        await tab.close();
      }

      // Folding and unfolding with motion, a row's height and its icon or picture stay where they are in it.
      const tab = await open('view=fold');
      for (const direction of ['folding', 'unfolding']) {
        const samples = await tab.evaluate(sampleFold);
        const open = samples[direction === 'folding' ? 0 : samples.length - 1].rows;
        const widths = new Set(samples.map(({ width }) => width));
        assert.ok(widths.size > 3, `${engine} ${direction}: the width was sampled on its way (${[...widths]})`);
        for (const { width, rows } of samples) {
          assert.deepEqual(rows, rows.map((row, index) => [...open[index].slice(0, 3), row[3] === false ? false : open[index][3]]), `${engine} ${direction}: nothing moves in a row at ${width}px`);
        }
        assert.ok(samples.slice(1, -1).some(({ rows }) => rows[0][3] !== false), `${engine} ${direction}: labels were still showing on the way`);
      }
      assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
