import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Menu.Item's icon: a decorative box before the label, after a checkable list's check mark, the item's line height square
// with a glyph of --muxui-item-icon-size. It rests in the secondary content colour, takes the focus colour with the label,
// fades once with a disabled item, and draws in the item's system colour in forced colours. The item's name and typeahead
// stay its label. Runs in every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
document.documentElement.dataset.muxuiColorScheme = 'light';
document.documentElement.dataset.muxuiMotion = 'reduced';
// A glyph with no size of its own, so the item's CSS sizes it.
const glyph = () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }, h('path', { d: 'M4 12h16' }));
// ?mode picks a checkable list; without it the list is plain.
function Page() {
  const mode = params.get('mode');
  const [ids, setIds] = React.useState(['copy']);
  const selection = mode ? { selectionMode: mode, selectedIds: ids, onSelectionChange: setIds } : {};
  return h(Menu.Root, { defaultOpen: true },
    h(Menu.Trigger, null, 'Edit'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Edit', ...selection },
      h(Menu.Item, { id: 'copy', icon: glyph() }, 'Copy'),
      h(Menu.Item, { id: 'rename', icon: glyph() }, 'Rename'),
      h(Menu.Item, { id: 'print', icon: glyph(), textValue: 'Print', 'aria-keyshortcuts': 'Control+P' }, 'Print', h(Menu.Shortcut, { keys: ['Ctrl', 'P'] })),
      h(Menu.Submenu, { delay: 0 },
        h(Menu.Item, { id: 'share', icon: glyph() }, 'Share'),
        h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share options' }, h(Menu.Item, { id: 'link' }, 'Copy link')))),
      h(Menu.Item, { id: 'archive', icon: glyph(), disabled: true }, 'Archive'),
      h(Menu.Item, { id: 'help' }, 'Help'))));
}
createRoot(document.getElementById('root')).render(h(Page));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/menu-item-icon-entry.mjs',
});

// The item scopes that set the shared item typography: the default, and the small and large lists that override it.
const sizes = [['sm', 'muxui-autocomplete__list--sm', 16], ['md', '', 16], ['lg', 'muxui-autocomplete__list--lg', 20]];

for (const engine of browserEngines()) {
  test(`Menu.Item icon in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/menu-item-icon.html': page },
      modules: { '/menu-item-icon-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const open = async (search = '') => {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
        const tab = await context.newPage();
        tab.on('pageerror', (error) => errors.push(error.message));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await tab.goto(`${url}/menu-item-icon.html?${search}`, { waitUntil: 'load' });
        await tab.locator('[role="menu"][aria-label="Edit"] .muxui-menu__item').first().waitFor();
        await awaitFontsAndFrames(tab);
        return { context, tab };
      };
      const menu = (tab) => tab.locator('[role="menu"][aria-label="Edit"]');
      // A colour resolved in the menu, so it takes the menu's scheme: a probe that paints it and is then removed.
      const resolveColour = (tab, value) => menu(tab).evaluate((node, colour) => {
        const probe = document.createElement('span');
        probe.style.color = colour;
        node.append(probe);
        const resolved = getComputedStyle(probe).color;
        probe.remove();
        return resolved;
      }, value);
      const iconColours = (item) => item.evaluate((node) => {
        const icon = node.querySelector('.muxui-menu__item-icon');
        return { item: getComputedStyle(node).color, icon: getComputedStyle(icon).color, glyph: getComputedStyle(icon.firstElementChild).color };
      });

      await t.test('the icon is decoration before the label, and the label names the item', async () => {
        const { context, tab } = await open();
        try {
          const rows = await menu(tab).locator(':scope > .muxui-menu__item').evaluateAll((nodes) => nodes.map((node) => {
            const icon = node.querySelector(':scope > .muxui-menu__item-icon');
            return {
              label: node.textContent, first: node.firstElementChild === icon, hidden: icon?.getAttribute('aria-hidden') ?? null,
              beforeLabel: icon ? icon.nextSibling?.nodeType === Node.TEXT_NODE : null,
              chevronLast: node.lastElementChild?.classList.contains('muxui-menu__item-chevron') ?? false,
            };
          }));
          assert.deepEqual(rows.map(({ label, hidden }) => [label, hidden]), [
            ['Copy', 'true'], ['Rename', 'true'], ['PrintCtrlP', 'true'], ['Share', 'true'], ['Archive', 'true'], ['Help', null],
          ], 'every item given an icon has one, hidden from assistive technology, and the item without one has no box');
          for (const row of rows.filter(({ hidden }) => hidden)) {
            assert.ok(row.first && row.beforeLabel, `${row.label}: the icon leads the item, right before its label`);
          }
          assert.ok(rows[3].chevronLast, 'a submenu item with an icon still ends with its chevron');
          for (const name of ['Copy', 'Rename', 'Print', 'Archive', 'Help']) assert.equal(await tab.getByRole('menuitem', { name, exact: true }).count(), 1, `${name} is named by its label`);
          assert.equal(await tab.getByRole('menuitem', { name: 'Share', exact: true }).count(), 1);
          // Typeahead matches the label.
          await tab.getByRole('menuitem', { name: 'Copy', exact: true }).focus();
          await tab.keyboard.type('r');
          await tab.waitForFunction(() => document.activeElement?.textContent === 'Rename');
          // The shortcut keeps the item's end with an icon at its start.
          const print = await tab.getByRole('menuitem', { name: 'Print', exact: true }).evaluate((node) => {
            const box = node.getBoundingClientRect();
            return box.right - parseFloat(getComputedStyle(node).paddingRight) - node.querySelector('.muxui-menu__shortcut').getBoundingClientRect().right;
          });
          assert.ok(Math.abs(print) <= 1, `the shortcut ends ${print}px from the item's content edge`);
        } finally {
          await context.close();
        }
      });

      await t.test('the box is the item\'s line height and the glyph the item icon size, at sm, md and lg', async () => {
        const { context, tab } = await open();
        try {
          for (const [size, scope, expected] of sizes) {
            const state = await menu(tab).evaluate((node, scopeClass) => {
              // The scope's item tokens, as it declares them, laid on the menu as a theme would.
              const probe = document.createElement('div');
              probe.className = scopeClass;
              document.body.append(probe);
              const tokens = ['--muxui-item-font-size', '--muxui-item-line-height', '--muxui-item-icon-size'];
              const values = Object.fromEntries(tokens.map((token) => [token, getComputedStyle(probe).getPropertyValue(token).trim()]));
              probe.style.cssText = 'position: absolute; width: var(--muxui-item-icon-size)';
              const iconSize = parseFloat(getComputedStyle(probe).width);
              probe.remove();
              for (const [token, value] of Object.entries(values)) node.style.setProperty(token, value);
              const item = node.querySelector('.muxui-menu__item');
              const icon = item.querySelector('.muxui-menu__item-icon').getBoundingClientRect();
              const glyph = item.querySelector('.muxui-menu__item-icon > svg').getBoundingClientRect();
              const result = { iconSize, lineHeight: parseFloat(getComputedStyle(item).lineHeight), box: [icon.width, icon.height], glyph: [glyph.width, glyph.height] };
              for (const token of tokens) node.style.removeProperty(token);
              return result;
            }, scope);
            assert.equal(state.iconSize, expected, `${size}: the item icon size is ${expected}px`);
            assert.deepEqual(state.box, [state.lineHeight, state.lineHeight], `${size}: the box is the item's ${state.lineHeight}px line height square`);
            assert.deepEqual(state.glyph, [expected, expected], `${size}: the glyph is ${expected}px square`);
          }
        } finally {
          await context.close();
        }
      });

      await t.test('the icon rests in the secondary colour and takes the focus colour with the label', async () => {
        const { context, tab } = await open();
        try {
          const item = tab.getByRole('menuitem', { name: 'Rename', exact: true });
          const secondary = await resolveColour(tab, 'var(--muxui-semantic-content-secondary)');
          const rest = await iconColours(item);
          assert.equal(rest.icon, secondary, 'at rest the icon is the secondary content colour');
          assert.equal(rest.glyph, secondary, 'and the glyph draws in it');
          assert.notEqual(rest.icon, rest.item, 'the icon rests apart from the label');
          await item.focus();
          await tab.waitForFunction(() => document.querySelector('.muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Rename');
          const focusColour = await resolveColour(tab, 'var(--muxui-item-focus-color)');
          assert.deepEqual(await iconColours(item), { item: focusColour, icon: focusColour, glyph: focusColour }, 'focused, the icon takes the item focus colour');
          // A focus colour of the item's own, so the icon is seen to follow the token rather than happen to match.
          await item.evaluate((node) => node.style.setProperty('--muxui-item-focus-color', 'rgb(200, 0, 0)'));
          assert.deepEqual(await iconColours(item), { item: 'rgb(200, 0, 0)', icon: 'rgb(200, 0, 0)', glyph: 'rgb(200, 0, 0)' });
        } finally {
          await context.close();
        }
      });

      await t.test('a disabled item fades its icon once, in the item\'s colour', async () => {
        const { context, tab } = await open();
        try {
          const state = await tab.getByRole('menuitem', { name: 'Archive', exact: true }).evaluate((node) => {
            const icon = node.querySelector('.muxui-menu__item-icon');
            return {
              item: getComputedStyle(node).opacity, icon: getComputedStyle(icon).opacity, glyph: getComputedStyle(icon.firstElementChild).opacity,
              itemColour: getComputedStyle(node).color, iconColour: getComputedStyle(icon).color,
            };
          });
          assert.equal(state.item, '0.45', 'the item fades');
          assert.equal(state.icon, '1', 'the icon adds no fade of its own');
          assert.equal(state.glyph, '1', 'nor does its glyph');
          assert.equal(state.iconColour, state.itemColour, 'the icon takes the disabled item\'s colour');
        } finally {
          await context.close();
        }
      });

      await t.test('in a checkable list the icon follows the check mark and labels stay aligned', async () => {
        const { context, tab } = await open('mode=multiple');
        try {
          const rows = await menu(tab).locator(':scope > .muxui-menu__item').evaluateAll((nodes) => nodes.slice(0, 2).map((node) => {
            const indicator = node.querySelector(':scope > .muxui-menu__item-indicator');
            const icon = node.querySelector(':scope > .muxui-menu__item-icon');
            const range = document.createRange();
            range.selectNodeContents([...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE));
            return {
              checked: node.getAttribute('aria-checked'), mark: Boolean(indicator.querySelector('svg')),
              order: indicator.nextElementSibling === icon, afterMark: icon.getBoundingClientRect().left - indicator.getBoundingClientRect().right,
              icon: icon.getBoundingClientRect().left, label: range.getBoundingClientRect().left,
            };
          }));
          assert.deepEqual(rows.map(({ checked, mark }) => [checked, mark]), [['true', true], ['false', false]], 'Copy is checked and Rename is not');
          for (const row of rows) {
            assert.ok(row.order && row.afterMark >= 0, `the icon follows the check mark slot (${row.afterMark}px after it)`);
          }
          assert.ok(Math.abs(rows[0].icon - rows[1].icon) <= 0.5, `the icons line up: ${rows[0].icon} and ${rows[1].icon}`);
          assert.ok(Math.abs(rows[0].label - rows[1].label) <= 0.5, `the labels line up with and without the check: ${rows[0].label} and ${rows[1].label}`);
        } finally {
          await context.close();
        }
      });

      await t.test('in forced colours the icon draws in the item\'s system colour', async () => {
        if (engine !== 'chromium') {
          t.diagnostic(`skipped in ${engine}: forced colours are emulated in Chromium only`);
          return;
        }
        const { context, tab } = await open();
        try {
          await tab.emulateMedia({ forcedColors: 'active' });
          const item = tab.getByRole('menuitem', { name: 'Rename', exact: true });
          const rest = await iconColours(item);
          assert.equal(rest.icon, rest.item, 'at rest the icon is the item\'s CanvasText');
          assert.equal(rest.icon, await resolveColour(tab, 'CanvasText'));
          await item.focus();
          await tab.waitForFunction(() => document.querySelector('.muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Rename');
          const focused = await iconColours(item);
          assert.equal(focused.icon, focused.item, 'focused, the icon is the item\'s HighlightText');
          assert.equal(focused.icon, await resolveColour(tab, 'HighlightText'));
          const disabled = await iconColours(tab.getByRole('menuitem', { name: 'Archive', exact: true }));
          assert.equal(disabled.icon, disabled.item, 'a disabled item\'s icon is its GrayText');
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
