import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// The layers Mux UI draws over a measured item (a selected shape, a hover fill, a label copy, a focus ring) in a popup
// that is still scaling up. A measured box is smaller then, and nothing measures again once the popup has settled, so
// each layer must land on its item from that first measurement. Runs in every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { GridList, Menu, RangeCalendar, Tabs, ToggleButtonGroup, Tree } from '/src/collections.mjs';
import { ToggleButton } from '/src/components.ts';
import { Dialog, PreviewTrigger } from '/src/overlays.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
const items = Array.from({ length: 12 }, (_, index) => ({ id: 'i' + index, label: 'Item ' + index, content: '' }));
const tabs = [['underline', {}], ['vertical', { variant: 'underline', orientation: 'vertical' }], ['segment', { variant: 'segment' }], ['pill', { variant: 'pill' }], ['overflow', { variant: 'overflow' }]];

function Content() {
  const [value, setValue] = React.useState('i2');
  window.change = () => setValue('i1');
  const buttons = () => items.slice(0, 4).map(({ id, label }) => h(ToggleButton, { key: id, id }, label));
  return h('div', { style: { width: 260 } },
    h('div', { id: 'scale', style: { width: 100 } }),
    ...tabs.map(([id, props]) => h('div', { key: id, id }, h(Tabs, { 'aria-label': id, items: id === 'overflow' ? items : items.slice(0, 3), value: id === 'overflow' && value === 'i2' ? 'i9' : value, ...props }))),
    h('div', { id: 'toggle' }, h(ToggleButtonGroup, { 'aria-label': 'toggle', selectedIds: [value] }, buttons())),
    h('div', { id: 'ring' }, h(ToggleButtonGroup, { 'aria-label': 'ring', selectionMode: 'multiple' }, buttons())),
    h('div', { id: 'grid' }, h(GridList, { 'aria-label': 'grid', items: items.slice(0, 3) })),
    h('div', { id: 'tree' }, h(Tree, { 'aria-label': 'tree', items: items.slice(0, 3) })),
    h('div', { id: 'range' }, h(RangeCalendar, { 'aria-label': 'range', defaultValue: { start: '2026-03-09', end: '2026-03-10' } })));
}

const all = (selector) => [...document.querySelectorAll(selector)];
const rect = (nodes) => {
  const boxes = nodes.map((node) => node.getBoundingClientRect());
  return { left: Math.min(...boxes.map((box) => box.left)), top: Math.min(...boxes.map((box) => box.top)), right: Math.max(...boxes.map((box) => box.right)), bottom: Math.max(...boxes.map((box) => box.bottom)) };
};
const edges = ['left', 'top', 'right', 'bottom'];
const gap = (layer, target, sides = edges) => {
  if (!layer.length || !target.length) return Infinity;
  const [a, b] = [rect(layer), rect(target)];
  return Math.max(...sides.map((side) => Math.abs(a[side] - b[side])));
};
// The largest distance between an edge of each layer and the edge it should be on.
window.gaps = () => {
  const result = {};
  for (const [id] of tabs) {
    const shape = all('#' + id + ' .muxui-tabs__motion-underline');
    const tab = all('#' + id + ' [role="tab"][aria-selected="true"]');
    const label = all('#' + id + ' [role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
    const list = all('#' + id + ' [role="tablist"]');
    result[id] = id === 'underline' ? Math.max(gap(shape, label, ['left', 'right']), gap(shape, list, ['bottom']))
      : id === 'vertical' ? Math.max(gap(shape, label, ['top', 'bottom']), gap(shape, list, ['right']))
        : gap(shape, tab);
    if (shape[0].style.height !== '2px' && id === 'underline') result[id] = Infinity;
    result[id + ' hover'] = gap(all('#' + id + ' .muxui-tabs__hover'), all('#' + id + ' [role="tab"]').slice(0, 1));
    const labels = all('#' + id + ' .muxui-tabs__tab-label');
    const copies = all('#' + id + ' .muxui-tabs__motion-label');
    if (copies.length) result[id + ' copies'] = Math.max(...copies.map((copy, index) => gap([copy], [labels[index]])));
  }
  const buttons = all('#toggle .muxui-toggle-button:not(.muxui-toggle-button-group__motion-label)');
  result.toggle = gap(all('#toggle .muxui-toggle-button-group__motion-indicator'), buttons.filter((button) => button.matches('[data-muxui-state-selected]')));
  result['toggle hover'] = gap(all('#toggle .muxui-toggle-button-group__hover'), [buttons[0]]);
  result['toggle copies'] = Math.max(...all('#toggle .muxui-toggle-button-group__motion-label').map((copy, index) => gap([copy], [buttons[index]])));
  result['grid hover'] = gap(all('#grid .muxui-grid-list__hover'), all('#grid [role="row"]').slice(1, 2));
  result['tree hover'] = gap(all('#tree .muxui-tree__hover'), all('#tree [role="row"]').slice(1, 2));
  result.range = gap(all('#range .muxui-range-calendar__selection-band'), all('#range .muxui-range-calendar__cell[data-muxui-state-selected]'));
  return result;
};
window.scale = () => document.getElementById('scale').getBoundingClientRect().width / 100;
window.reveal = () => document.querySelector('#overflow .muxui-tabs__motion-overflow-viewport').scrollLeft;
// The edges of the focus ring's two parts, from its group's top left corner, and the sides its inner part draws.
window.ring = () => {
  const { left, top } = document.querySelector('#ring .muxui-toggle-button-group').getBoundingClientRect();
  const [layer, edge] = ['', '-edge'].map((part) => document.querySelector('#ring .muxui-toggle-button-group__focus' + part));
  return {
    edges: [layer, edge].map((node) => node.getBoundingClientRect()).flatMap((box) => [box.left - left, box.top - top, box.right - left, box.bottom - top]),
    sides: ['Top', 'Right', 'Bottom', 'Left'].filter((side) => getComputedStyle(edge)['border' + side + 'Width'] !== '0px'),
  };
};
// Places the ring again, as a window resize does, and reads it.
window.placeRing = () => {
  window.dispatchEvent(new Event('resize'));
  return new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.ring()))); });
};
// The sides the ring draws on each button, placed with the popup at full size and then held at each of a few scales.
window.sidesAt = async (scales) => {
  const buttons = all('#ring .muxui-toggle-button');
  const result = [];
  for (const scale of [1, ...scales]) {
    // A settled Dialog sets no scale of its own, so it takes the root's.
    document.documentElement.style.setProperty('--muxui-modal-scale', scale);
    const sides = [];
    for (const button of buttons) {
      for (const other of buttons) other.toggleAttribute('data-muxui-state-focus-visible', other === button);
      sides.push((await window.placeRing()).sides.join(' '));
    }
    result.push({ scale: Math.round(window.scale() * 100) / 100, sides });
  }
  return result;
};

// The attributes React Aria marks a hovered or focused item with, set by hand so neither waits for a pointer or a key.
const begin = () => {
  for (const [id] of tabs) all('#' + id + ' [role="tab"]')[0].setAttribute('data-muxui-state-hovered', 'true');
  all('#toggle .muxui-toggle-button')[0].setAttribute('data-muxui-state-hovered', 'true');
  all('#tree [role="row"]')[1].setAttribute('data-muxui-state-hovered', 'true');
  all('#ring .muxui-toggle-button')[1].setAttribute('data-muxui-state-focus-visible', 'true');
  all('#grid [role="row"]')[1].dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  document.querySelector('#range [data-muxui-date="2026-03-17"]').click();
  document.querySelector('#range [data-muxui-date="2026-03-19"]').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  if (params.has('change')) window.change();
};
// Whether no layer has moved for this many frames. Call it once a frame.
let last;
let unmoved = 0;
window.still = (count) => {
  const now = JSON.stringify([window.gaps(), window.reveal()]);
  unmoved = now === last ? unmoved + 1 : 0;
  last = now;
  return unmoved >= count;
};
let frames = 0;
requestAnimationFrame(function sample() {
  const drawn = all('#toggle [data-muxui-toggle-motion-ready]').length && all('#range [data-muxui-date="2026-03-19"]').length;
  // A frame for the layers to be drawn on the first items, then the changes, then the popup is let go once the layers have followed.
  if (drawn) frames += 1;
  if (frames === 1) window.opening = [window.scale()];
  if (frames === 3) { begin(); }
  if (frames < 8 || !window.still(3)) { requestAnimationFrame(sample); return; }
  window.opening.push(window.scale());
  document.getElementById('hold').remove();
});

// A Menu opens in a popup of its own, which only slides, so the page scales its list instead.
function MenuContent() {
  React.useLayoutEffect(() => {
    requestAnimationFrame(function hover() {
      const item = all('.muxui-menu__item')[1];
      if (item) item.setAttribute('data-muxui-state-hovered', 'true');
      else requestAnimationFrame(hover);
    });
  }, []);
  return h(Menu.Root, { defaultOpen: true }, h(Menu.Trigger, null, 'Menu'), h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Menu' }, items.slice(0, 3).map(({ id, label }) => h(Menu.Item, { key: id, id }, label)))));
}
window.menuGap = () => gap(all('.muxui-menu__focus'), all('.muxui-menu__item').slice(1, 2));

const popup = { Dialog, PreviewTrigger }[params.get('popup')];
const props = popup === Dialog ? { title: 'Popup' } : { 'aria-label': 'Popup', delay: 0 };
createRoot(document.getElementById('root')).render(params.has('menu') ? h(MenuContent) : popup ? h(popup, { trigger: h('button', null, 'Open'), defaultOpen: true, ...props }, h(Content)) : h(Content));
`;

// The hold keeps a popup at the scale it opens from, however slow the machine, until the page removes it and the popup
// goes on to full size by itself. A Dialog's Motion animation writes its scale inline and a preview's CSS transition
// starts from a change of transform, and an important rule stops both.
const page = (url) => pageShell({
  attributes: `data-muxui-motion="full"${url.searchParams.has('menu') ? ' data-menu-scale' : ''}`,
  head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    [data-menu-scale] .muxui-menu { scale: 0.9; }
  </style><style id="hold">
    .muxui-dialog { --muxui-modal-scale: 0.97 !important; }
    .muxui-preview-trigger { transform: scale(0.97) !important; }
  </style>`,
  body: '<div id="root"></div>',
  entry: '/dialog-selection-layers-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`measured layers land on their items in a popup that scales up in ${engine}`, { timeout: 110_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs', 'src/components.ts', 'src/overlays.ts'],
      pages: { '/dialog-selection-layers.html': page },
      modules: { '/dialog-selection-layers-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const visit = async (query, run) => {
        const tab = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
        tab.setDefaultTimeout(20_000);
        tab.on('pageerror', (error) => errors.push(error.message));
        await tab.goto(`${url}/dialog-selection-layers.html?${query}`, { waitUntil: 'load' });
        // Full size, and no layer has moved for ten frames.
        await tab.waitForFunction(() => window.opening?.length === 2 && window.scale() === 1 && window.still(10));
        const read = await tab.evaluate(run);
        await tab.close();
        return read;
      };
      const open = (query) => visit(query, async () => ({ gaps: window.gaps(), reveal: window.reveal(), opening: window.opening, ring: window.ring(), ringAgain: await window.placeRing() }));
      for (const [name, query] of [['a Dialog', 'popup=Dialog'], ['a Dialog, the selection changed as it opens', 'popup=Dialog&change'], ['a preview', 'popup=PreviewTrigger']]) {
        await t.test(name, async () => {
          // The same content in the page, at full size throughout, scrolls its overflow Tabs to the selected tab as it should.
          const { reveal: expected } = await open(query.replace(/^popup=\w+&?/u, ''));
          const { gaps, reveal, opening, ring, ringAgain } = await open(query);
          assert.ok(opening.every((scale) => scale < 1), `the layers were drawn at ${opening}`);
          for (const [layer, distance] of Object.entries(gaps)) assert.ok(distance < 0.5, `${layer} is ${distance}px off`);
          // WebKit rounds a scroll offset down to a whole pixel.
          assert.ok(Math.abs(reveal - expected) <= 1, `the overflow row scrolled to ${reveal}, not ${expected}`);
          // The ring rounds its edges to device pixels at the size it is placed at, so it can move a pixel or so once placed again.
          ring.edges.forEach((edge, index) => assert.ok(Math.abs(edge - ringAgain.edges[index]) < 2, `the focus ring is at ${ring.edges}, not ${ringAgain.edges}`));
          assert.deepEqual(ring.sides, ringAgain.sides);
        });
      }
      await t.test('a Menu whose list was scaled when its item was measured', async () => {
        const tab = await browser.newPage();
        tab.setDefaultTimeout(20_000);
        tab.on('pageerror', (error) => errors.push(error.message));
        await tab.goto(`${url}/dialog-selection-layers.html?menu`, { waitUntil: 'load' });
        await tab.waitForFunction(() => document.querySelector('.muxui-menu__focus')?.hidden === false);
        const measured = await tab.locator('.muxui-menu').evaluate((menu) => menu.getBoundingClientRect().width / menu.offsetWidth);
        assert.ok(measured < 0.95, `the Menu was scaled by ${measured}`);
        const distance = await tab.evaluate(() => { document.documentElement.removeAttribute('data-menu-scale'); return window.menuGap(); });
        assert.ok(distance < 0.5, `the focus layer is ${distance}px off`);
        await tab.close();
      });
      await t.test('the focus ring draws each side once at any scale', async () => {
        // Two are far below the 0.97 a Dialog opens at, so that the rounding moves the edges in every engine, wherever they are.
        const held = await visit('popup=Dialog', () => window.sidesAt([0.97, 0.75, 0.5]));
        // The group's border carries the top and bottom of every button, and the outer side of the first and last.
        const sides = ['Right', 'Right Left', 'Right Left', 'Left'];
        assert.deepEqual(held, [1, 0.97, 0.75, 0.5].map((scale) => ({ scale, sides })));
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
