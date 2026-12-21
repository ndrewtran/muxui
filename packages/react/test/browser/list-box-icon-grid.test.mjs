import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// An icon picker: ListBox layout="grid" iconOnly disallowEmptySelection. Each item is its icon alone, 16px and centred in
// a tile at least the control size, with the label clipped but still its name and typeahead text, from items and from
// children alike. Runs in every engine named by MUXUI_BROWSER_ENGINES.

const names = ['No icon', 'Bell', 'Book', 'Bookmark', 'Briefcase', 'Calendar', 'Camera', 'Clock', 'Cloud', 'Code', 'Compass', 'Database', 'Download',
  'File', 'Flag', 'Folder', 'Gift', 'Globe', 'Heart', 'House', 'Image', 'Inbox', 'Key', 'Laptop', 'Layers', 'Link', 'Lock', 'Mail', 'Map', 'Music'];

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ListBox } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
// \`source\` gives the items as data, children or a section; \`controlled\` holds the selection in the parent.
const { source = 'children', controlled = false, names = ${JSON.stringify(names)}, disabled, ...props } = JSON.parse(params.get('props'));
const glyph = () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }, h('path', { d: 'M4 12h16' }));
const records = names.map((label) => ({ id: label, label, icon: glyph(), disabled: label === disabled }));
const children = () => records.map(({ id, label, ...item }) => h(ListBox.Item, { key: id, id, title: label, ...item }, label));
window.changes = [];
window.escapes = 0;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') window.escapes += 1; });

function Picker() {
  const [selected, setSelected] = React.useState(props.defaultSelectedIds ?? []);
  const selection = controlled ? { selectedIds: selected, defaultSelectedIds: undefined } : {};
  const all = {
    'aria-label': 'Icon', layout: 'grid', iconOnly: true, ...props, ...selection,
    onSelectionChange: (ids) => { window.changes.push(ids); setSelected(ids); },
  };
  if (source === 'items') return h(ListBox, { ...all, items: records });
  return h(ListBox, all, source === 'section' ? h(ListBox.Section, { title: 'Objects' }, children()) : children());
}
createRoot(document.getElementById('root')).render(h(Picker));
`;

const page = (url) => pageShell({
  attributes: `data-muxui-color-scheme="${url.searchParams.get('scheme')}" data-muxui-motion="reduced"`,
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/list-box-icon-grid-entry.mjs',
});

// The approved mock's box: 20rem wide, border and padding included, and 12rem tall.
const box = { boxSizing: 'border-box', width: '20rem', maxHeight: '12rem' };

// The list's box and scroll extent, and each item's box and glyph, in CSS pixels.
function measure() {
  const list = document.querySelector('.muxui-list-box');
  const style = getComputedStyle(list);
  const padding = parseFloat(style.paddingLeft);
  const items = [...list.querySelectorAll('.muxui-list-box__item')].map((node) => {
    const tile = node.getBoundingClientRect();
    const glyph = node.querySelector('svg').getBoundingClientRect();
    return {
      left: tile.left, top: tile.top, width: tile.width, height: tile.height, glyph: [glyph.width, glyph.height],
      off: [(glyph.left + glyph.right - tile.left - tile.right) / 2, (glyph.top + glyph.bottom - tile.top - tile.bottom) / 2],
    };
  });
  return {
    items, padding, gap: parseFloat(style.columnGap), content: list.clientWidth - 2 * padding,
    scrollbar: list.offsetWidth - list.clientWidth - 2 * parseFloat(style.borderLeftWidth),
    client: [list.clientWidth, list.clientHeight], scroll: [list.scrollWidth, list.scrollHeight],
    columns: new Set(items.map(({ left }) => Math.round(left))).size, rows: new Set(items.map(({ top }) => Math.round(top))).size,
  };
}

for (const engine of browserEngines()) {
  test(`an icon-only ListBox grid in ${engine}`, { timeout: 110_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/list-box-icon-grid.html': page },
      modules: { '/list-box-icon-grid-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const within = async (props, run, scheme = 'light') => {
        const tab = await browser.newPage({ viewport: { width: 800, height: 600 } });
        try {
          tab.setDefaultTimeout(10_000);
          tab.on('pageerror', (error) => errors.push(error.message));
          tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          await tab.goto(`${url}/list-box-icon-grid.html?scheme=${scheme}&props=${encodeURIComponent(JSON.stringify(props))}`, { waitUntil: 'load' });
          await tab.locator('[role="option"]').first().waitFor();
          await awaitFontsAndFrames(tab);
          await run(tab);
        } finally {
          await tab.close();
        }
      };
      const option = (tab, name) => tab.getByRole('option', { name, exact: true });
      const waitForFocus = (tab, name) => tab.waitForFunction((label) => document.activeElement?.matches('[role="option"]') && document.activeElement.textContent === label, name);
      const waitForSelected = (tab, name) => tab.waitForFunction((label) => {
        const selected = [...document.querySelectorAll('[role="option"][aria-selected="true"]')];
        return selected.length === 1 && selected[0].textContent === label;
      }, name);

      await t.test('tiles and glyphs measure as the mock\'s, and the icon takes the item\'s colour, in light and dark', async () => {
        for (const scheme of ['light', 'dark']) {
          await within({ defaultSelectedIds: ['Calendar'], disabled: 'Clock', style: box }, async (tab) => {
            const { items, gap, content, scrollbar, client, scroll, padding, rows } = await tab.evaluate(measure);
            const columns = Math.floor((content + gap) / (36 + gap));
            const width = (content - (columns - 1) * gap) / columns;
            for (const item of items) {
              assert.ok(Math.abs(item.width - width) < 0.1 && item.width >= 36, `${scheme}: the tracks auto-fill at 36px and stretch to ${width}px, not ${item.width}px`);
              assert.equal(item.height, 36, `${scheme}: a tile keeps the item height`);
              assert.deepEqual(item.glyph, [16, 16], `${scheme}: the glyph is 16px`);
              assert.ok(item.off.every((distance) => Math.abs(distance) <= 0.5), `${scheme}: the glyph is centred, off by ${item.off}`);
            }
            // The mock's tile, 40.8 by 36, where the scrollbar takes no room, as in the mock.
            if (scrollbar === 0) assert.ok(Math.abs(items[0].width - 40.8) < 0.1, `${scheme}: a tile is ${items[0].width}px wide`);
            else t.diagnostic(`${engine}: a ${scrollbar}px scrollbar narrows the tiles to ${items[0].width}px`);
            // The clipped labels add nothing to the scroll extent: the rows, their gaps and the padding are all of it.
            assert.deepEqual(scroll, [client[0], rows * 36 + (rows - 1) * gap + 2 * padding], `${scheme}: no stray scroll extent`);

            const paint = (name) => option(tab, name).evaluate((node) => {
              const probe = node.parentElement.appendChild(document.createElement('span'));
              const colour = (value) => { probe.style.color = value; return getComputedStyle(probe).color; };
              const tokens = { rest: colour('var(--muxui-item-color)'), selected: colour('var(--muxui-semantic-color-neutral-5)'), hovered: colour('var(--muxui-item-focus-color)') };
              probe.remove();
              return { item: getComputedStyle(node).color, glyph: getComputedStyle(node.querySelector('svg')).color, opacity: getComputedStyle(node).opacity, outline: getComputedStyle(node).outlineStyle, tokens };
            });
            const rest = await paint('Bell');
            assert.notEqual(rest.tokens.selected, rest.tokens.rest);
            assert.deepEqual([rest.item, rest.glyph], [rest.tokens.rest, rest.tokens.rest], `${scheme}: at rest`);
            const selected = await paint('Calendar');
            assert.deepEqual([selected.item, selected.glyph], [selected.tokens.selected, selected.tokens.selected], `${scheme}: selected`);
            const disabled = await paint('Clock');
            assert.deepEqual([disabled.glyph, disabled.opacity], [disabled.item, '0.45'], `${scheme}: disabled`);
            await option(tab, 'Book').hover();
            await tab.waitForFunction(() => document.querySelector('[role="option"]:hover')?.textContent === 'Book');
            const hovered = await paint('Book');
            assert.deepEqual([hovered.item, hovered.glyph], [hovered.tokens.hovered, hovered.tokens.hovered], `${scheme}: hovered`);
            await tab.keyboard.press('Tab');
            await waitForFocus(tab, 'Calendar');
            assert.equal((await paint('Calendar')).outline, 'solid', `${scheme}: keyboard focus draws its ring`);
          }, scheme);
        }
      });

      await t.test('the clipped label names each item and drives typeahead, from items and from children', async () => {
        for (const source of ['items', 'children']) {
          await within({ source, style: box }, async (tab) => {
            assert.equal(await tab.locator('[role="option"][aria-label]').count(), 0);
            for (const name of names) assert.equal(await option(tab, name).count(), 1, `${source}: ${name} is named by its label`);
            const label = await option(tab, 'Camera').locator('.muxui-list-box__item-label').boundingBox();
            assert.ok(label.width <= 1 && label.height <= 1, `${source}: the label takes no visible room`);
            await option(tab, 'No icon').focus();
            await tab.keyboard.type('cam');
            await waitForFocus(tab, 'Camera');
          });
        }
        await within({}, async (tab) => assert.equal(await option(tab, 'Bell').getAttribute('title'), 'Bell', 'an item\'s title reaches the option'));
      });

      await t.test('style overrides the default tracks, and a section header spans them', async () => {
        await within({ source: 'section', style: { ...box, gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } }, async (tab) => {
          const { columns, items, content } = await tab.evaluate(measure);
          assert.equal(columns, 4);
          const header = await tab.locator('.muxui-list-box__header').boundingBox();
          assert.ok(Math.abs(header.width - content) < 0.1 && header.height >= 16, 'the header is visible and spans the grid');
          assert.ok(header.y + header.height <= items[0].top, 'above the first row');
        });
      });

      await t.test('other layouts keep a tile at least the control size', async () => {
        for (const props of [{ orientation: 'horizontal' }, { layout: 'stack', orientation: 'horizontal' }, { layout: 'stack' }]) {
          await within({ ...props, style: box }, async (tab) => {
            const { items, rows, columns, scroll, client } = await tab.evaluate(measure);
            const label = JSON.stringify(props);
            assert.ok(items.every(({ width, height, off }) => width >= 36 && height >= 36 && Math.abs(off[0]) <= 0.5), `${label}: ${JSON.stringify(items[0])}`);
            assert.deepEqual([rows, columns], props.orientation ? [1, names.length] : [names.length, 1], label);
            assert.equal(scroll[props.orientation ? 1 : 0], client[props.orientation ? 1 : 0], `${label}: scrolls one way`);
          });
        }
      });

      await t.test('Up and Down move by row, Left and Right by item', async () => {
        await within({ style: box }, async (tab) => {
          const { columns } = await tab.evaluate(measure);
          await option(tab, names[1]).focus();
          for (const [key, index] of [['ArrowDown', columns + 1], ['ArrowDown', 2 * columns + 1], ['ArrowUp', columns + 1], ['ArrowRight', columns + 2], ['ArrowLeft', columns + 1]]) {
            await tab.keyboard.press(key);
            await waitForFocus(tab, names[index]);
          }
        });
      });

      for (const [props, forward, back, steps] of [
        [{}, 'ArrowDown', 'ArrowUp', 4],
        [{ iconOnly: false, layout: 'stack' }, 'ArrowDown', 'ArrowUp', 8],
        [{ iconOnly: false, layout: 'stack', orientation: 'horizontal' }, 'ArrowRight', 'ArrowLeft', 8],
        [{ orientation: 'horizontal' }, 'ArrowRight', 'ArrowLeft', 12],
      ]) {
        const label = JSON.stringify(props);
        await t.test(`a focused item scrolls into view with room for its whole ring: ${label}`, () => within({ ...props, style: box }, async (tab) => {
          // The scroll offset, and the least room left between the focused item's ring and the scrollport's edges.
          const readRing = () => tab.evaluate(() => {
            const list = document.querySelector('.muxui-list-box');
            const item = document.activeElement;
            const style = getComputedStyle(item);
            const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
            const tile = item.getBoundingClientRect();
            const rect = list.getBoundingClientRect();
            const left = rect.left + list.clientLeft;
            const top = rect.top + list.clientTop;
            return {
              name: item.textContent, ring, shown: style.outlineStyle, scrolled: list.scrollTop + list.scrollLeft,
              room: Math.min(tile.left - left, tile.top - top, left + list.clientWidth - tile.right, top + list.clientHeight - tile.bottom) - ring,
            };
          });
          await tab.keyboard.press('Tab');
          await waitForFocus(tab, names[0]);
          let furthest = 0;
          for (const key of [...Array(steps).fill(forward), ...Array(steps).fill(back)]) {
            const before = await tab.evaluate(() => document.activeElement.textContent);
            await tab.keyboard.press(key);
            await tab.waitForFunction((name) => document.activeElement?.matches('[role="option"][data-muxui-state-focus-visible]') && document.activeElement.textContent !== name, before);
            await awaitFontsAndFrames(tab);
            const { name, ring, shown, room, scrolled } = await readRing();
            assert.deepEqual([ring, shown], [3, 'solid'], `${label}: ${name} draws its ring`);
            assert.ok(room >= 0, `${label}: after ${key} the ring of ${name} is cut off by ${-room}px`);
            furthest = Math.max(furthest, scrolled);
          }
          assert.ok(furthest > 0, `${label}: the focus went past the visible items`);
        }));
      }

      await t.test('disallowEmptySelection keeps the selected item on a press, a key and Escape, controlled or not', async () => {
        for (const controlled of [false, true]) {
          await within({ controlled, disallowEmptySelection: true, defaultSelectedIds: ['Calendar'], style: box }, async (tab) => {
            await option(tab, 'Calendar').click();
            for (const key of ['Enter', 'Space', 'Escape']) await tab.keyboard.press(key);
            assert.equal(await tab.evaluate(() => window.escapes), 1, 'an unused Escape still reaches a parent, such as a popover to close');
            await waitForSelected(tab, 'Calendar');
            await option(tab, 'Camera').click();
            await waitForSelected(tab, 'Camera');
            assert.deepEqual(await tab.evaluate(() => window.changes), [['Camera']], `controlled ${controlled}: only the new choice is a change`);
          });
          // It may start empty, and without the prop a press and Escape each clear the selection.
          await within({ controlled, disallowEmptySelection: true, style: box }, async (tab) => {
            assert.equal(await tab.locator('[role="option"][aria-selected="true"]').count(), 0);
            await option(tab, 'Bell').click();
            await waitForSelected(tab, 'Bell');
          });
          await within({ controlled, defaultSelectedIds: ['Calendar'], style: box }, async (tab) => {
            await option(tab, 'Calendar').click();
            await tab.waitForFunction(() => !document.querySelector('[role="option"][aria-selected="true"]'));
            await tab.keyboard.press('Space');
            await waitForSelected(tab, 'Calendar');
            await tab.keyboard.press('Escape');
            await tab.waitForFunction(() => !document.querySelector('[role="option"][aria-selected="true"]'));
            assert.deepEqual(await tab.evaluate(() => window.changes), [[], ['Calendar'], []]);
          });
        }
      });
      await t.test('disallowEmptySelection keeps the last item of a multiple selection', async () => {
        await within({ selectionMode: 'multiple', disallowEmptySelection: true, defaultSelectedIds: ['Bell', 'Calendar'], style: box }, async (tab) => {
          await option(tab, 'Bell').click();
          await waitForSelected(tab, 'Calendar');
          await option(tab, 'Calendar').click();
          await tab.keyboard.press('Escape');
          await option(tab, 'Camera').click();
          await tab.waitForFunction(() => window.changes.length > 1);
          assert.deepEqual(await tab.evaluate(() => window.changes), [['Calendar'], ['Calendar', 'Camera']], 'neither the press nor Escape cleared Calendar');
        });
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
