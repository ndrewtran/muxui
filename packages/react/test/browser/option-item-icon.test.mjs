import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// The option families' item icon, as Menu.Item's: a ListBox item's, and a Select or ComboBox option's in its open popup. A
// decorative box before the label, the item's line height square, with a glyph of --muxui-item-icon-size (16px; 20px in a
// large Select or ComboBox popup only on a phone-width viewport or a touch screen). It rests in the secondary content colour, takes the item's colour when the item is hovered or
// selected or, in a Select or ComboBox, focused (a ListBox item's keyboard focus recolours neither label nor icon), fades
// once with a disabled item, and draws in the item's system colour in forced colours. The item's
// name stays its label, and the Select trigger never shows the icon. Runs in every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ComboBox, ListBox, Select } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
// A glyph with no size of its own, so the item's CSS sizes it.
const glyph = () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }, h('path', { d: 'M4 12h16' }));
const cities = [
  { id: 'mel', label: 'Melbourne', icon: glyph() },
  { id: 'syd', label: 'Sydney', icon: glyph() },
  { id: 'per', label: 'Perth', icon: glyph(), disabled: true },
  { id: 'hob', label: 'Hobart' },
];
const size = params.get('size') ?? 'md';
const cases = {
  // A composed ListBox; ?mode picks the selection mode, with Inbox selected.
  'list-box': () => h(ListBox, { 'aria-label': 'Views', selectionMode: params.get('mode') ?? 'single', defaultSelectedIds: ['inbox'] },
    h(ListBox.Item, { id: 'inbox', icon: glyph() }, 'Inbox'),
    h(ListBox.Item, { id: 'starred', icon: glyph() }, 'Starred'),
    h(ListBox.Item, { id: 'drafts', icon: glyph() }, 'Drafts'),
    h(ListBox.Item, { id: 'trash', icon: glyph(), disabled: true }, 'Trash'),
    h(ListBox.Item, { id: 'help' }, 'Help')),
  select: () => h(Select, { label: 'City', items: cities, size, defaultOpen: true, defaultValue: 'syd' }),
  // A composed Select whose Select.Value shows its default content, the selected item's children.
  'select-composed': () => h(Select.Root, { label: 'City', defaultValue: 'mel' },
    h(Select.Trigger, null, h(Select.Value)),
    h(Select.Popup, null, h(Select.List, null,
      h(Select.Item, { id: 'mel', icon: glyph() }, 'Melbourne'),
      h(Select.Item, { id: 'syd', icon: glyph() }, 'Sydney')))),
  'combo-box': () => h(ComboBox, { label: 'City', items: cities, size }),
};
createRoot(document.getElementById('root')).render(h(cases[params.get('case')]));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/option-item-icon-entry.mjs',
});

// Each family's item and icon classes, and the role its list takes.
const families = {
  'list-box': { item: 'muxui-list-box__item', icon: 'muxui-list-box__item-icon' },
  select: { item: 'muxui-select__option', icon: 'muxui-select__option-icon' },
  'combo-box': { item: 'muxui-combo-box__option', icon: 'muxui-combo-box__option-icon' },
};

for (const engine of browserEngines()) {
  test(`ListBox, Select and ComboBox item icons in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/option-item-icon.html': page },
      modules: { '/option-item-icon-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      // Opens a case and shows its options: a Select opens itself, a ComboBox from its trigger.
      const open = async (name, search = '', options = {}) => {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 }, locale: 'en-US', ...options });
        const tab = await context.newPage();
        tab.setDefaultTimeout(10_000);
        tab.on('pageerror', (error) => errors.push(error.message));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await tab.goto(`${url}/option-item-icon.html?case=${name}&${search}`, { waitUntil: 'load' });
        await tab.locator('.muxui-list-box, .muxui-select, .muxui-combo-box').first().waitFor();
        if (name === 'combo-box') await tab.locator('.muxui-combo-box__trigger').click();
        if (name !== 'select-composed') await tab.locator('[role="option"]').first().waitFor();
        await awaitFontsAndFrames(tab);
        return { context, tab };
      };
      // A colour resolved in the list, so it takes the list's scheme: a probe that paints it and is then removed.
      const resolveColour = (tab, value) => tab.locator('[role="listbox"]').evaluate((node, colour) => {
        const probe = document.createElement('span');
        probe.style.color = colour;
        node.append(probe);
        const resolved = getComputedStyle(probe).color;
        probe.remove();
        return resolved;
      }, value);
      const option = (tab, name) => tab.getByRole('option', { name, exact: true });
      const iconState = (item, iconClass) => item.evaluate((node, className) => {
        const icon = node.querySelector(`:scope > .${className}`);
        const glyph = icon.firstElementChild;
        return {
          item: getComputedStyle(node).color, icon: getComputedStyle(icon).color, glyph: getComputedStyle(glyph).color,
          opacity: [getComputedStyle(node).opacity, getComputedStyle(icon).opacity, getComputedStyle(glyph).opacity],
        };
      }, iconClass);
      const familyOf = (name) => families[name.startsWith('select') ? 'select' : name];

      await t.test('the icon is decoration before the label, and the label names the item', async () => {
        for (const name of ['list-box', 'select', 'combo-box']) {
          const { context, tab } = await open(name);
          try {
            const { item, icon } = familyOf(name);
            const rows = await tab.locator(`[role="listbox"] .${item}`).evaluateAll((nodes, iconClass) => nodes.map((node) => {
              const box = node.querySelector(`:scope > .${iconClass}`);
              return { label: node.textContent, hidden: box?.getAttribute('aria-hidden') ?? null, first: box ? node.firstElementChild === box && node.firstChild === box : null, beforeLabel: box ? box.nextSibling?.nodeType === Node.TEXT_NODE : null };
            }), icon);
            const labels = name === 'list-box' ? ['Inbox', 'Starred', 'Drafts', 'Trash', 'Help'] : ['Melbourne', 'Sydney', 'Perth', 'Hobart'];
            assert.deepEqual(rows.map(({ label, hidden }) => [label, hidden]), labels.map((label, index) => [label, index === labels.length - 1 ? null : 'true']),
              `${name}: every item given an icon has one, hidden from assistive technology, and the item without one has no box`);
            for (const row of rows.filter(({ hidden }) => hidden)) assert.ok(row.first && row.beforeLabel, `${name} ${row.label}: the icon leads the item, right before its label`);
            for (const label of labels) assert.equal(await option(tab, label).count(), 1, `${name}: ${label} is named by its label`);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('on a touch screen a large popup\'s glyph is 20px', async () => {
        // Firefox takes no isMobile; a touch context there reports a coarse pointer from hasTouch alone.
        const touch = engine === 'firefox' ? { hasTouch: true } : { isMobile: true, hasTouch: true };
        for (const name of ['select', 'combo-box']) {
          const { context, tab } = await open(name, 'size=lg', { viewport: { width: 900, height: 700 }, ...touch });
          try {
            assert.equal(await tab.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
            const glyph = await option(tab, 'Melbourne').evaluate((node, className) => {
              const { width, height } = node.querySelector(`.${className} > svg`).getBoundingClientRect();
              return [width, height];
            }, familyOf(name).icon);
            assert.deepEqual(glyph, [20, 20], `${name} size=lg: the glyph is 20px square`);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('the Select trigger shows the selected label without its icon', async () => {
        for (const [name, label] of [['select', 'Sydney'], ['select-composed', 'Melbourne']]) {
          const { context, tab } = await open(name);
          try {
            const trigger = tab.locator('.muxui-select__trigger');
            await tab.waitForFunction((expected) => document.querySelector('.muxui-select__value')?.textContent === expected, label);
            assert.equal(await trigger.locator('svg:not(.muxui-select__arrow), .muxui-select__option-icon').count(), 0, `${name}: the trigger draws no option icon`);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('the box is the item\'s line height and the glyph the item icon size, at each size', async () => {
        const cases = [['list-box', '', 16], ...['sm', 'md', 'lg'].flatMap((size) => ['select', 'combo-box'].map((name) => [name, `size=${size}`, 16]))];
        for (const [name, search, expected] of cases) {
          const { context, tab } = await open(name, search);
          try {
            const { icon } = familyOf(name);
            const state = await option(tab, name === 'list-box' ? 'Starred' : 'Melbourne').evaluate((node, className) => {
              const box = node.querySelector(`.${className}`).getBoundingClientRect();
              const glyph = node.querySelector(`.${className} > svg`).getBoundingClientRect();
              return { lineHeight: parseFloat(getComputedStyle(node).lineHeight), box: [box.width, box.height], glyph: [glyph.width, glyph.height] };
            }, icon);
            assert.deepEqual(state.box, [state.lineHeight, state.lineHeight], `${name} ${search}: the box is the item's ${state.lineHeight}px line height square`);
            assert.deepEqual(state.glyph, [expected, expected], `${name} ${search}: the glyph is ${expected}px square`);
            assert.ok(state.lineHeight >= expected, `${name} ${search}: the ${expected}px glyph fits the ${state.lineHeight}px box`);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('the icon rests in the secondary colour and follows the item as the label does when it is focused', async () => {
        for (const name of ['list-box', 'select', 'combo-box']) {
          const { context, tab } = await open(name);
          try {
            const { icon } = familyOf(name);
            const label = name === 'list-box' ? 'Starred' : 'Melbourne';
            const item = option(tab, label);
            const secondary = await resolveColour(tab, 'var(--muxui-semantic-content-secondary)');
            const rest = await iconState(item, icon);
            assert.equal(rest.icon, secondary, `${name}: at rest the icon is the secondary content colour`);
            assert.equal(rest.glyph, secondary, `${name}: and the glyph draws in it`);
            assert.notEqual(rest.icon, rest.item, `${name}: the icon rests apart from the label`);
            // A ListBox and a Select take focus on their options; a ComboBox keeps focus in its input and moves a virtual focus.
            if (name === 'combo-box') {
              await tab.locator('.muxui-combo-box input').press('ArrowDown');
            } else {
              await item.focus();
            }
            await tab.waitForFunction((text) => document.querySelector('[role="option"][data-muxui-state-focused]')?.textContent === text, label);
            const focused = await iconState(item, icon);
            // A ListBox's keyboard focus, without the pointer, keeps the item's resting colour, and the icon its resting
            // secondary colour, apart from the label as at rest; a Select or ComboBox option takes the item focus colour.
            const expected = await resolveColour(tab, name === 'list-box' ? 'var(--muxui-item-color)' : 'var(--muxui-item-focus-color)');
            assert.equal(focused.item, expected, `${name}: the focused item is ${expected}`);
            if (name === 'list-box') {
              assert.deepEqual([focused.icon, focused.glyph], [secondary, secondary], `${name}: focused, the icon keeps its resting colour, as the label does`);
            } else {
              assert.deepEqual([focused.icon, focused.glyph], [focused.item, focused.item], `${name}: focused, the icon takes the item's colour`);
              // A focus colour of the item's own, so the icon is seen to follow the token rather than happen to match.
              await item.evaluate((node) => node.style.setProperty('--muxui-item-focus-color', 'rgb(200, 0, 0)'));
              const own = await iconState(item, icon);
              assert.deepEqual([own.item, own.icon, own.glyph], ['rgb(200, 0, 0)', 'rgb(200, 0, 0)', 'rgb(200, 0, 0)']);
            }
          } finally {
            await context.close();
          }
        }
      });

      await t.test('a hovered or selected ListBox item, and a selected Select option, recolour the icon with the label', async () => {
        const list = await open('list-box');
        try {
          const selected = await iconState(option(list.tab, 'Inbox'), families['list-box'].icon);
          assert.equal(selected.icon, selected.item, 'the selected item\'s icon takes its colour on the selection fill');
          const starred = option(list.tab, 'Starred');
          await starred.hover();
          await list.tab.waitForFunction(() => [...document.querySelectorAll('[role="option"]')].find((node) => node.textContent === 'Starred')?.matches(':hover'));
          const hovered = await iconState(starred, families['list-box'].icon);
          assert.equal(hovered.item, await resolveColour(list.tab, 'var(--muxui-item-focus-color)'), 'the hovered item takes the item focus colour');
          assert.equal(hovered.icon, hovered.item, 'and its icon follows');
        } finally {
          await list.context.close();
        }
        const select = await open('select');
        try {
          const state = await iconState(option(select.tab, 'Sydney'), families.select.icon);
          assert.equal(state.item, await resolveColour(select.tab, 'var(--muxui-semantic-selection-track)'), 'the selected option takes the selection colour');
          assert.equal(state.icon, state.item, 'and its icon follows');
        } finally {
          await select.context.close();
        }
      });

      await t.test('a disabled item fades its icon once, in the item\'s colour', async () => {
        for (const name of ['list-box', 'select', 'combo-box']) {
          const { context, tab } = await open(name);
          try {
            const state = await iconState(option(tab, name === 'list-box' ? 'Trash' : 'Perth'), familyOf(name).icon);
            assert.deepEqual(state.opacity, ['0.45', '1', '1'], `${name}: the item fades, and neither the icon nor its glyph adds a fade`);
            assert.equal(state.icon, state.item, `${name}: the icon takes the disabled item's colour`);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('in a ListBox with multiple selection the icons and labels line up, selected or not', async () => {
        const { context, tab } = await open('list-box', 'mode=multiple');
        try {
          const rows = await tab.locator('[role="listbox"] .muxui-list-box__item').evaluateAll((nodes) => nodes.slice(0, 2).map((node) => {
            const range = document.createRange();
            range.selectNodeContents([...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE));
            return { selected: node.getAttribute('aria-selected'), icon: node.querySelector('.muxui-list-box__item-icon').getBoundingClientRect().left, label: range.getBoundingClientRect().left };
          }));
          assert.deepEqual(rows.map(({ selected }) => selected), ['true', 'false'], 'Inbox is selected and Starred is not');
          assert.ok(Math.abs(rows[0].icon - rows[1].icon) <= 0.5, `the icons line up: ${rows[0].icon} and ${rows[1].icon}`);
          assert.ok(Math.abs(rows[0].label - rows[1].label) <= 0.5, `the labels line up: ${rows[0].label} and ${rows[1].label}`);
        } finally {
          await context.close();
        }
      });

      await t.test('in forced colours the icon draws in the item\'s system colour', async () => {
        if (engine !== 'chromium') {
          t.diagnostic(`skipped in ${engine}: forced colours are emulated in Chromium only`);
          return;
        }
        for (const name of ['list-box', 'select', 'combo-box']) {
          const { context, tab } = await open(name);
          try {
            await tab.emulateMedia({ forcedColors: 'active' });
            const { icon } = familyOf(name);
            const label = name === 'list-box' ? 'Starred' : 'Melbourne';
            const rest = await iconState(option(tab, label), icon);
            assert.deepEqual([rest.icon, rest.glyph], [rest.item, rest.item], `${name}: at rest the icon is the item's colour`);
            assert.equal(rest.icon, await resolveColour(tab, 'CanvasText'), `${name}: which is CanvasText`);
            const disabled = await iconState(option(tab, name === 'list-box' ? 'Trash' : 'Perth'), icon);
            assert.equal(disabled.icon, disabled.item, `${name}: a disabled item's icon is its colour`);
            assert.equal(disabled.opacity[0], '1', `${name}: and the item does not fade`);
          } finally {
            await context.close();
          }
        }
      });

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
