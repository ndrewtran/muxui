import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A Menu item that opens a submenu ends with a decorative chevron, in a plain list and in a checkable list, and no other item
// has one. It sits at the item's inline end, after a shortcut, points where the submenu opens, so it turns right to left, and
// stays drawn while the submenu is open and on a disabled item, which fades it once. The item's name stays its label. Runs in
// every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
document.documentElement.dataset.muxuiColorScheme = params.get('scheme') ?? 'light';
document.documentElement.dataset.muxuiMotion = 'reduced';
document.documentElement.dir = params.get('dir') ?? 'ltr';
const submenu = (id, label, extra) => h(Menu.Submenu, { delay: 0 }, h(Menu.Item, { id, ...extra?.props }, label, extra?.shortcut),
  h(Menu.Popup, null, h(Menu.List, { 'aria-label': label + ' options' }, h(Menu.Item, { id: id + '-first' }, 'First option'))));
// ?mode picks a checkable list; without it the list is plain.
function Page() {
  const mode = params.get('mode');
  const [ids, setIds] = React.useState(['grid']);
  const selection = mode ? { selectionMode: mode, selectedIds: ids, onSelectionChange: setIds } : {};
  return h(Menu.Root, { defaultOpen: true },
    h(Menu.Trigger, null, 'File'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'File', ...selection },
      h(Menu.Item, { id: 'grid' }, 'Show grid'),
      submenu('share', 'Share'),
      submenu('export', 'Export', { props: { textValue: 'Export', 'aria-keyshortcuts': 'Control+E' }, shortcut: h(Menu.Shortcut, { keys: ['Ctrl', 'E'] }) }),
      h(Menu.Item, { id: 'print' }, 'Print', h(Menu.Shortcut, { keys: ['Ctrl', 'P'] })),
      submenu('archive', 'Archive', { props: { disabled: true } }))));
}
createRoot(document.getElementById('root')).render(h(Page));
document.documentElement.dataset.ready = 'true';
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/menu-submenu-chevron-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`Menu submenu item chevron in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/menu-submenu-chevron.html': page },
      modules: { '/menu-submenu-chevron-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      // Right to left, the browser locale is Arabic, so React Aria opens a submenu and takes its arrow keys on the left too.
      const open = async (search, dir = 'ltr') => {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 }, locale: dir === 'rtl' ? 'ar' : 'en-US' });
        const tab = await context.newPage();
        tab.on('pageerror', (error) => errors.push(error.message));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await tab.goto(`${url}/menu-submenu-chevron.html?dir=${dir}&${search}`, { waitUntil: 'load' });
        await tab.locator('.muxui-menu__item').first().waitFor();
        await awaitFontsAndFrames(tab);
        return { context, tab };
      };
      // Each item's label, whether it has a chevron, and the chevron's hidden state, box and place against the item's content edges.
      const chevrons = (tab) => tab.locator('[role="menu"][aria-label="File"] .muxui-menu__item').evaluateAll((nodes) => nodes.map((node) => {
        const icon = node.querySelector(':scope > .muxui-menu__item-chevron');
        if (!icon) return { label: node.textContent, chevron: false };
        const item = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const box = icon.getBoundingClientRect();
        const keys = node.querySelector('.muxui-menu__shortcut')?.getBoundingClientRect();
        return {
          label: node.textContent, chevron: true, last: node.lastElementChild === icon,
          hidden: icon.getAttribute('aria-hidden'), focusable: icon.getAttribute('focusable'),
          width: box.width, height: box.height,
          endGap: style.direction === 'rtl' ? box.left - item.left - parseFloat(style.paddingLeft) : item.right - parseFloat(style.paddingRight) - box.right,
          afterKeys: keys ? (style.direction === 'rtl' ? keys.left - box.right : box.left - keys.right) : null,
          transform: getComputedStyle(icon).transform,
        };
      }));

      for (const [mode, role] of [['', 'menuitem'], ['multiple', 'menuitemcheckbox']]) {
        await t.test(`only a submenu's item has the chevron, at its end after any shortcut, in a ${mode ? 'checkable' : 'plain'} list`, async () => {
          const { context, tab } = await open(mode ? `mode=${mode}` : '');
          try {
            const rows = await chevrons(tab);
            assert.deepEqual(rows.map(({ label, chevron }) => [label, chevron]), [['Show grid', false], ['Share', true], ['ExportCtrlE', true], ['PrintCtrlP', false], ['Archive', true]]);
            for (const row of rows.filter(({ chevron }) => chevron)) {
              assert.equal(row.hidden, 'true', `${row.label}: the chevron is hidden from assistive technology`);
              assert.equal(row.focusable, 'false');
              assert.ok(row.last, `${row.label}: the chevron is the item's last part`);
              assert.ok(row.width === 16 && row.height === 16, `${row.label}: the chevron is 16px square (${row.width} x ${row.height})`);
              assert.ok(Math.abs(row.endGap) <= 1, `${row.label}: the chevron ends ${row.endGap}px from the item's content edge`);
              assert.equal(row.transform, 'none', `${row.label}: left to right the chevron points right`);
            }
            assert.ok(rows[2].afterKeys > 0, `the chevron follows the shortcut by ${rows[2].afterKeys}px`);
            // A submenu's item is a menuitem in every list, and its name stays its label, without the decoration.
            for (const name of ['Share', 'Archive']) assert.equal(await tab.getByRole('menuitem', { name, exact: true }).count(), 1, `${name} keeps its name`);
            assert.equal(await tab.getByRole(role, { name: 'Show grid', exact: true }).count(), 1);
            // The chevron is drawn in the item's colour, as the check mark is, so it follows the label when the item takes focus.
            const shareItem = tab.getByRole('menuitem', { name: 'Share', exact: true });
            const colours = () => shareItem.evaluate((node) => [getComputedStyle(node).color, getComputedStyle(node.querySelector('.muxui-menu__item-chevron')).color]);
            const [label, icon] = await colours();
            assert.equal(icon, label, 'the chevron takes the item colour');
            // The default theme focuses an item in the colour it rests in, so this item is given a focus colour of its own.
            await shareItem.evaluate((node) => node.style.setProperty('--muxui-item-focus-color', 'rgb(200, 0, 0)'));
            await shareItem.focus();
            await tab.waitForFunction(() => document.querySelector('.muxui-menu__item[data-muxui-state-focused] .muxui-menu__item-chevron'));
            assert.deepEqual(await colours(), ['rgb(200, 0, 0)', 'rgb(200, 0, 0)'], 'the focused item\'s chevron changes colour with its label');
          } finally {
            await context.close();
          }
        });
      }

      for (const dir of ['ltr', 'rtl']) {
        await t.test(`the chevron points where the submenu opens and stays drawn while it is open, ${dir}`, async () => {
          const { context, tab } = await open('', dir);
          try {
            const item = tab.getByRole('menuitem', { name: 'Share', exact: true });
            // The keyboard walks to the item, as people reach it, and the forward arrow opens its submenu.
            for (let step = 0; step < 4 && await tab.evaluate(() => document.activeElement?.textContent) !== 'Share'; step += 1) await tab.keyboard.press('ArrowDown');
            assert.equal(await tab.evaluate(() => document.activeElement?.textContent), 'Share');
            await tab.keyboard.press(dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
            // React Aria names a submenu by its item, so it is found by the label the list was given.
            const submenu = tab.locator('[role="menu"][aria-label="Share options"]');
            await submenu.waitFor();
            await tab.waitForFunction(() => document.querySelector('.muxui-menu__item[aria-expanded="true"]')?.hasAttribute('data-muxui-state-open'));
            await awaitFontsAndFrames(tab);
            const state = await item.evaluate((node, menu) => {
              const icon = node.querySelector('.muxui-menu__item-chevron');
              const box = icon.getBoundingClientRect();
              const style = getComputedStyle(icon);
              const popup = menu.getBoundingClientRect();
              const row = node.getBoundingClientRect();
              return {
                width: box.width, visibility: style.visibility, display: style.display, opacity: style.opacity, transform: style.transform,
                opensAfter: popup.left >= row.right - 1, opensBefore: popup.right <= row.left + 1,
                endGap: getComputedStyle(node).direction === 'rtl' ? box.left - row.left - parseFloat(getComputedStyle(node).paddingLeft) : row.right - parseFloat(getComputedStyle(node).paddingRight) - box.right,
              };
            }, await submenu.elementHandle());
            assert.ok(state.width === 16 && state.visibility === 'visible' && state.display !== 'none' && state.opacity === '1', `the chevron stays drawn: ${JSON.stringify(state)}`);
            assert.ok(Math.abs(state.endGap) <= 1, `the chevron sits at the inline end: ${state.endGap}px`);
            if (dir === 'rtl') {
              assert.ok(state.opensBefore, 'right to left the submenu opens on the left');
              // A half turn: the matrix of rotate(180deg), allowing for rounding.
              const [a, , , d] = state.transform.replace(/^matrix\(|\)$/gu, '').split(',').map(Number);
              assert.ok(Math.abs(a + 1) < 1e-6 && Math.abs(d + 1) < 1e-6, `right to left the chevron is turned to point left (${state.transform})`);
            } else {
              assert.ok(state.opensAfter, 'left to right the submenu opens on the right');
              assert.equal(state.transform, 'none');
            }
          } finally {
            await context.close();
          }
        });
      }

      await t.test('a disabled submenu item fades its chevron once, with the rest of the item', async () => {
        const { context, tab } = await open('');
        try {
          const state = await tab.getByRole('menuitem', { name: 'Archive', exact: true }).evaluate((node) => {
            const icon = node.querySelector('.muxui-menu__item-chevron');
            return { item: getComputedStyle(node).opacity, icon: getComputedStyle(icon).opacity, itemColour: getComputedStyle(node).color, iconColour: getComputedStyle(icon).color, width: icon.getBoundingClientRect().width };
          });
          assert.equal(state.item, '0.45', 'the item fades');
          assert.equal(state.icon, '1', 'the chevron adds no fade of its own');
          assert.equal(state.iconColour, state.itemColour, 'the chevron takes the disabled item\'s colour');
          assert.equal(state.width, 16, 'the chevron is still drawn');
        } finally {
          await context.close();
        }
      });

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
