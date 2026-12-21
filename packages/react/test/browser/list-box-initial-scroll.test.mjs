import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A scrolling ListBox opens with its first selected item in view, moving its own scroll offsets alone: never the page,
// never focus, and never after the first items render. Runs in every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ListBox } from '/src/collections.mjs';
import { Dialog, Popover } from '/src/overlays.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
// The first "disabledCount" items are disabled.
const { late = false, overlay, ancestor, disabledCount = 0, ...props } = JSON.parse(params.get('props'));
const glyph = h('svg', { viewBox: '0 0 24 24' }, h('path', { d: 'M4 12h16' }));
const items = Array.from({ length: 100 }, (_, index) => ({ id: String(index + 1), label: 'Item ' + (index + 1), icon: glyph, disabled: index < disabledCount }));

function List() {
  const [selectedIds, setSelected] = React.useState(props.selectedIds);
  const [shown, setShown] = React.useState(late ? [] : items);
  window.select = (id) => setSelected([id]);
  window.arrive = () => setShown(items);
  return h(ListBox, { 'aria-label': 'Items', ...props, ...(props.selectedIds ? { selectedIds } : {}), items: shown, renderEmptyState: () => 'None' });
}

// Ancestors the list is not simply painted at the scale of, or not painted in at first.
const ancestors = {
  // In the top layer, which leaves the scale of the elements around it behind.
  dialog: function ModalInScaled() {
    const ref = React.useRef(null);
    const [open, setOpen] = React.useState(false);
    React.useLayoutEffect(() => { ref.current.showModal(); setOpen(true); }, []);
    return h('div', { style: { scale: '0.5' } }, h('dialog', { ref }, open ? h(List) : null));
  },
  // A scale does not apply to an inline box.
  span: () => h('span', { style: { scale: '0.5' } }, h(List)),
  hidden: () => h('div', { id: 'panel', style: { display: 'none' } }, h(List)),
};

// A web font that swaps in after the list opens widens the labels, which moves a horizontal list's items.
await Promise.all([...document.fonts].map((font) => font.load()));

// The offsets in the frame that first paints the items: a rAF callback runs before its frame paints.
requestAnimationFrame(function sample() {
  const list = document.querySelector('.muxui-list-box');
  if (list?.querySelector('[data-key]')) window.firstPaint = [list.scrollLeft, list.scrollTop];
  else requestAnimationFrame(sample);
});

// How far each edge of the selection layer is from the item it should be on.
window.layerGaps = (item = document.querySelector('[role="option"][aria-selected="true"]')) => {
  const a = item.getBoundingClientRect();
  const b = document.querySelector('[data-muxui-list-box-selection]').getBoundingClientRect();
  return { name: item.textContent, gaps: ['left', 'top', 'right', 'bottom'].map((key) => Math.abs(a[key] - b[key])) };
};
// In a Dialog, the scale the layer was first seen at, and where its slide starts if "next" is chosen then.
if (overlay === 'Dialog') requestAnimationFrame(function sample() {
  const layer = document.querySelector('[data-muxui-list-box-selection]');
  if (!layer) return requestAnimationFrame(sample);
  const list = layer.parentElement;
  const scale = () => list.getBoundingClientRect().width / list.offsetWidth;
  const next = params.get('next');
  const from = list.querySelector('[aria-selected="true"]');
  window.opening = { scale: scale() };
  if (!next) return;
  new MutationObserver((_, observer) => {
    if (list.querySelector('[aria-selected="true"]') === from) return;
    observer.disconnect();
    window.opening.slide = { scale: scale(), ...window.layerGaps(from) };
  }).observe(layer, { attributes: true, attributeFilter: ['style'] });
  window.select(next);
});
createRoot(document.getElementById('root')).render(overlay ? h({ Dialog, Popover }[overlay], { 'aria-label': 'Picker', trigger: h('button', null, 'Open') }, h(List)) : h(ancestors[ancestor] ?? List));
`;

// The list sits below the fold, unless an overlay holds it, so revealing its item by scrolling the page would show.
const page = (url) => pageShell({
  attributes: `data-muxui-motion="${url.searchParams.get('motion')}"`,
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: `<div style="height: ${url.searchParams.get('above')}px"></div><div id="root" dir="${url.searchParams.get('dir')}"></div><div style="height: 1200px"></div>`,
  entry: '/list-box-initial-scroll-entry.mjs',
});

const box = { boxSizing: 'border-box', width: '20rem', maxHeight: '12rem' };
const grid = { layout: 'grid', iconOnly: true, style: box };

// The list's offsets, and the room left between the first selected item and each edge of the list's scrollport.
function measure() {
  const list = document.querySelector('.muxui-list-box');
  const rect = list.getBoundingClientRect();
  const item = list.querySelector('[role="option"][aria-selected="true"]');
  const tile = item?.getBoundingClientRect();
  const left = rect.left + list.clientLeft;
  const top = rect.top + list.clientTop;
  return {
    offset: [list.scrollLeft, list.scrollTop], firstPaint: window.firstPaint, page: [scrollX, scrollY], focus: document.activeElement.tagName,
    name: item?.textContent, padding: parseFloat(getComputedStyle(list).scrollPaddingTop), overflows: list.scrollHeight > list.clientHeight || list.scrollWidth > list.clientWidth,
    room: tile && { left: tile.left - left, top: tile.top - top, right: left + list.clientWidth - tile.right, bottom: top + list.clientHeight - tile.bottom },
  };
}

for (const engine of browserEngines()) {
  test(`a ListBox opens with its selected item in view in ${engine}`, { timeout: 110_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs', 'src/overlays.ts'],
      pages: { '/list-box-initial-scroll.html': page },
      modules: { '/list-box-initial-scroll-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const within = async (props, run, { dir = 'ltr', motion = 'full', above = 1200, next } = {}) => {
        const tab = await browser.newPage({ viewport: { width: 800, height: 600 } });
        try {
          tab.setDefaultTimeout(10_000);
          tab.on('pageerror', (error) => errors.push(error.message));
          tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          await tab.goto(`${url}/list-box-initial-scroll.html?${new URLSearchParams({ dir, motion, above, ...(next && { next }), props: JSON.stringify(props) })}`, { waitUntil: 'load' });
          if (props.overlay) await tab.getByRole('button', { name: 'Open' }).click();
          await tab.locator('.muxui-list-box').waitFor({ state: 'attached' });
          if (!props.late) await tab.locator('[role="option"]').first().waitFor({ state: 'attached' });
          await awaitFontsAndFrames(tab);
          await run(tab);
        } finally {
          await tab.close();
        }
      };
      // The item is whole, inside the scroll padding, with the least scroll: its far edge rests on that padding,
      // to the pixel WebKit rounds a scroll offset down to, which still leaves room for the 3px focus ring.
      const assertOpened = (state, name, edge) => {
        assert.equal(state.name, name);
        for (const [side, room] of Object.entries(state.room)) assert.ok(room >= state.padding - 1, `${name} has ${room}px at its ${side}`);
        assert.ok(Math.abs(state.room[edge] - state.padding) <= 1, `${name} is ${state.room[edge]}px from the ${edge}, not the ${state.padding}px padding`);
        assert.deepEqual(state.firstPaint, state.offset, 'the first painted frame is already scrolled');
        assert.deepEqual([state.page, state.focus], [[0, 0], 'BODY'], 'the page and focus stay put');
      };

      for (const [name, props, edge, options] of [
        ['an icon-only grid', { ...grid, defaultSelectedIds: ['77'] }, 'bottom'],
        ['a labelled vertical list', { style: box, defaultSelectedIds: ['77'] }, 'bottom'],
        ['a horizontal list', { style: box, orientation: 'horizontal', defaultSelectedIds: ['77'] }, 'right'],
        ['a right-to-left horizontal list', { style: box, orientation: 'horizontal', defaultSelectedIds: ['77'] }, 'left', { dir: 'rtl' }],
        ['reduced motion', { ...grid, defaultSelectedIds: ['77'] }, 'bottom', { motion: 'reduced' }],
        ['smooth scrolling', { ...grid, style: { ...box, scrollBehavior: 'smooth' }, defaultSelectedIds: ['77'] }, 'bottom'],
        ['the first of a multiple selection', { ...grid, selectionMode: 'multiple', defaultSelectedIds: ['90', '77'] }, 'bottom'],
      ]) {
        await t.test(name, () => within(props, async (tab) => assertOpened(await tab.evaluate(measure), 'Item 77', edge), options));
      }

      await t.test('the list stays at the start with nothing, an item already in view, or everything selected', async () => {
        for (const props of [{}, { defaultSelectedIds: ['2'] }, { selectionMode: 'multiple', defaultSelectedIds: 'all', disabledCount: 60 }]) {
          await within({ ...grid, ...props }, async (tab) => {
            const { offset, overflows } = await tab.evaluate(measure);
            assert.deepEqual([offset, overflows], [[0, 0], true], JSON.stringify(props));
          });
        }
      });

      await t.test('a later selection never scrolls, and the selection layer sits on the item', async () => {
        await within({ ...grid, selectedIds: ['77'] }, async (tab) => {
          const waitForLayer = (name) => tab.waitForFunction((label) => {
            const item = document.querySelector('[role="option"][aria-selected="true"]');
            const a = item.getBoundingClientRect();
            const b = document.querySelector('[data-muxui-list-box-selection]').getBoundingClientRect();
            return item.textContent === label && ['left', 'top', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) < 0.5);
          }, name);
          await waitForLayer('Item 77');
          const { offset } = await tab.evaluate(measure);
          await tab.evaluate(() => window.select('1'));
          await waitForLayer('Item 1');
          assert.deepEqual((await tab.evaluate(measure)).offset, offset);
        });
        await within(grid, async (tab) => {
          await tab.locator('[role="option"]').first().click();
          await tab.locator('[role="option"][aria-selected="true"]').waitFor();
          await awaitFontsAndFrames(tab);
          assert.deepEqual((await tab.evaluate(measure)).offset, [0, 0]);
        });
      });

      await t.test('items that arrive later scroll the list then, once', () => within({ ...grid, late: true, selectedIds: ['77'] }, async (tab) => {
        assert.equal(await tab.locator('[role="option"]').textContent(), 'None', 'React Aria renders its empty state as an option');
        await tab.evaluate(() => window.arrive());
        await tab.waitForFunction(() => window.firstPaint);
        await awaitFontsAndFrames(tab);
        const opened = await tab.evaluate(measure);
        assertOpened(opened, 'Item 77', 'bottom');
        await tab.evaluate(() => window.select('1'));
        await tab.waitForFunction(() => document.querySelector('[aria-selected="true"]')?.textContent === 'Item 1');
        await awaitFontsAndFrames(tab);
        assert.deepEqual((await tab.evaluate(measure)).offset, opened.offset);
      }));

      await t.test('a list scaled as it opens, as in a popup that scales in', () => within({ ...grid, style: { ...box, scale: 0.9 }, defaultSelectedIds: ['77'] }, async (tab) => {
        await tab.locator('.muxui-list-box').evaluate((list) => { list.style.scale = '1'; });
        assertOpened(await tab.evaluate(measure), 'Item 77', 'bottom');
      }));

      await t.test('an ancestor whose scale does not reach the list leaves its scroll and selection layer right', async () => {
        for (const ancestor of ['dialog', 'span']) {
          await within({ ...grid, ancestor, defaultSelectedIds: ['77'] }, async (tab) => {
            const { room, padding } = await tab.evaluate(measure);
            assert.ok(Math.abs(room.bottom - padding) <= 1, `${ancestor}: ${JSON.stringify(room)}`);
            const { gaps } = await tab.evaluate(() => window.layerGaps());
            assert.ok(gaps.every((gap) => gap < 0.5), `${ancestor}: ${gaps}`);
          });
        }
      });

      await t.test('a list that mounts hidden opens when it is first shown', () => within({ ...grid, ancestor: 'hidden', selectedIds: ['77'] }, async (tab) => {
        await tab.evaluate(() => { document.getElementById('panel').style.display = ''; });
        await awaitFontsAndFrames(tab);
        const { offset, room, padding } = await tab.evaluate(measure);
        assert.ok(Math.abs(room.bottom - padding) <= 1, JSON.stringify(room));
        // Once only: a change of size later is not another opening.
        await tab.evaluate(() => { window.select('1'); document.querySelector('.muxui-list-box').style.maxHeight = '11rem'; });
        await tab.waitForFunction(() => document.querySelector('[aria-selected="true"]')?.textContent === 'Item 1');
        await awaitFontsAndFrames(tab);
        assert.deepEqual((await tab.evaluate(measure)).offset, offset);
      }));

      await t.test('the selection layer sits on the item in a Dialog, chosen before or while it scales up', async () => {
        for (const next of [null, '70']) {
          await within({ ...grid, overlay: 'Dialog', selectedIds: ['77'] }, async (tab) => {
            await tab.waitForFunction(() => !document.querySelector('[role="dialog"]').closest('[style*="--muxui-modal-scale"]') && !document.querySelector('[data-muxui-list-box-selection]').getAnimations().length);
            await awaitFontsAndFrames(tab);
            const { settled, opening } = await tab.evaluate(() => ({ settled: window.layerGaps(), opening: window.opening }));
            assert.ok(opening.scale < 1, 'the layer was first drawn while the Dialog scaled up');
            assert.equal(settled.name, next ? 'Item 70' : 'Item 77');
            assert.ok(settled.gaps.every((gap) => gap < 0.5), `${settled.name}, settled: ${settled.gaps}`);
            if (next) {
              assert.ok(opening.slide.scale < 1, 'the slide started while the Dialog scaled up');
              assert.ok(opening.slide.gaps.every((gap) => gap < 0.5), `the slide starts on Item 77: ${opening.slide.gaps}`);
            }
          }, { above: 0, next });
        }
      });

      await t.test('focus moving into the list keeps the offset, by Tab in a Popover, by autoFocus and on return', async () => {
        for (const props of [{ overlay: 'Popover' }, { autoFocus: true }]) {
          await within({ ...grid, ...props, defaultSelectedIds: ['77'] }, async (tab) => {
            // A Popover takes the focus itself.
            if (props.overlay) await tab.keyboard.press('Tab');
            await tab.waitForFunction(() => document.activeElement?.textContent === 'Item 77');
            await awaitFontsAndFrames(tab);
            const { room, padding, offset, firstPaint } = await tab.evaluate(measure);
            assert.ok(Math.abs(room.bottom - padding) < 1, `${JSON.stringify(props)}: ${JSON.stringify(room)}`);
            assert.deepEqual(offset, firstPaint, JSON.stringify(props));
            // React Aria restores the offset it last saw when focus returns.
            await tab.evaluate(() => { const item = document.activeElement; item.blur(); item.focus({ preventScroll: true }); });
            await awaitFontsAndFrames(tab);
            assert.deepEqual((await tab.evaluate(measure)).offset, offset, `${JSON.stringify(props)}: on return`);
          }, { above: 0 });
        }
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
