import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A checkable Menu.List exposes its items as radio or checkbox items whose aria-checked follows the ids the application
// passes, draws a check mark only on a checked item, and keeps that state apart from aria-current. A radio list keeps its
// checked item when it is pressed again, the action callbacks still run for a checked item, the menu closes as the menu
// pattern does unless shouldCloseOnSelect says otherwise, a submenu's item is never checked, select-all is off, a disabled
// list reports nothing, and a list in a popup shows the application's ids when it opens again. Runs in every engine named
// by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
window.events = [];
// The last key press, kept from the capture phase, since a handler may stop it, and read once React Aria has handled it.
window.addEventListener('keydown', (event) => { window.lastKey = event; }, true);
const params = new URLSearchParams(location.search);
document.documentElement.dataset.muxuiColorScheme = params.get('scheme') ?? 'light';
document.documentElement.dataset.muxuiMotion = 'reduced';
const log = (name) => (value) => window.events.push([name, value]);
// A radio list in an open popup that stays open, with a current item, a shortcut and a disabled item.
function Levels() {
  const [ids, setIds] = React.useState(['normal']);
  return h(Menu.Root, { defaultOpen: true, shouldCloseOnSelect: false },
    h(Menu.Trigger, null, 'Text style'),
    h(Menu.Popup, null, h(Menu.List, {
      'aria-label': 'Text style', selectionMode: 'single', selectedIds: ids,
      onSelectionChange: (next) => { log('selection')(next); setIds(next); },
      onAction: (item) => log('action')(item?.id),
    },
      h(Menu.Item, { id: 'normal', 'aria-current': 'true' }, 'Normal text'),
      h(Menu.Item, { id: 'heading', textValue: 'Heading', 'aria-keyshortcuts': 'Control+Alt+1' }, 'Heading', h(Menu.Shortcut, { keys: ['Ctrl', 'Alt', '1'] })),
      h(Menu.Item, { id: 'quote', disabled: true }, 'Quote'))));
}
// A standalone checkbox list.
function Options() {
  const [ids, setIds] = React.useState(['grid']);
  return h(Menu, {
    'aria-label': 'View options', selectionMode: 'multiple', selectedIds: ids,
    onSelectionChange: (next) => { log('selection')(next); setIds(next); },
  }, h(Menu.Item, { id: 'grid' }, 'Show grid'), h(Menu.Item, { id: 'rulers' }, 'Show rulers'));
}
// A list in a popup, which unmounts while the menu is closed. ?mode picks single or multiple, or plain actions without one,
// and ?close sets the root's shouldCloseOnSelect.
function Popup() {
  const mode = params.get('mode');
  const [ids, setIds] = React.useState(['grid']);
  const selection = mode === 'plain' ? { onAction: (item) => log('action')(item?.id) } : {
    selectionMode: mode, selectedIds: ids, onSelectionChange: (next) => { log('selection')(next); setIds(next); },
  };
  return h(Menu.Root, params.has('close') ? { shouldCloseOnSelect: params.get('close') === 'true' } : null,
    h(Menu.Trigger, null, 'View'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'View', ...selection },
      h(Menu.Item, { id: 'grid' }, 'Show grid'), h(Menu.Item, { id: 'rulers' }, 'Show rulers'))));
}
// A checkbox list with a section and a submenu whose item id the checked ids name.
function Nested() {
  const [ids, setIds] = React.useState(['grid', 'share']);
  return h(Menu.Root, { defaultOpen: true },
    h(Menu.Trigger, null, 'View'),
    h(Menu.Popup, null, h(Menu.List, {
      'aria-label': 'View', selectionMode: 'multiple', selectedIds: ids,
      onSelectionChange: (next) => { log('selection')(next); setIds(next); },
    },
      h(Menu.Section, { title: 'Panels' }, h(Menu.Item, { id: 'grid' }, 'Show grid'), h(Menu.Item, { id: 'rulers' }, 'Show rulers')),
      h(Menu.Submenu, { delay: 0 }, h(Menu.Item, { id: 'share' }, 'Share'),
        h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share' }, h(Menu.Item, { id: 'copy-link' }, 'Copy link')))),
      h(Menu.Item, { id: 'guides' }, 'Show guides'))));
}
// A disabled checkable list, and a checkable list under a disabled root, neither of which reports a change.
function Disabled() {
  const list = (label, props) => h(Menu.List, {
    'aria-label': label, selectionMode: 'multiple', selectedIds: ['grid'], onSelectionChange: log('selection'), ...props,
  }, h(Menu.Item, { id: 'grid' }, 'Show grid'), h(Menu.Item, { id: 'rulers' }, 'Show rulers'));
  return h(React.Fragment, null,
    h(Menu, { ...list('Disabled view', { disabled: true }).props }),
    h(Menu.Root, { disabled: true, defaultOpen: true }, h(Menu.Trigger, null, 'Disabled menu'), h(Menu.Popup, null, list('Root view'))));
}
const cases = { multiple: Options, popup: Popup, nested: Nested, disabled: Disabled };
createRoot(document.getElementById('root')).render(h(cases[params.get('case')] ?? Levels));
document.documentElement.dataset.ready = 'true';
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/menu-selection-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`Menu checkable items in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/menu-selection.html': page },
      modules: { '/menu-selection-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      const open = async (search) => {
        await tab.goto(`${url}/menu-selection.html?${search}`, { waitUntil: 'load' });
        await tab.locator('.muxui-menu__item').first().waitFor();
        await awaitFontsAndFrames(tab);
      };
      // Each item's role, checked and current state, and whether it draws a check mark.
      const items = () => tab.locator('.muxui-menu__item').evaluateAll((nodes) => nodes.map((node) => ({
        role: node.getAttribute('role'),
        checked: node.getAttribute('aria-checked'),
        current: node.getAttribute('aria-current'),
        mark: Boolean(node.querySelector('.muxui-menu__item-indicator[aria-hidden="true"] .muxui-menu__item-check')),
        selected: node.hasAttribute('data-muxui-state-selected'),
      })));
      const events = () => tab.evaluate(() => window.events);

      await t.test('a single-selection list is radio items, checked apart from current', async () => {
        await open('case=single');
        assert.deepEqual(await items(), [
          { role: 'menuitemradio', checked: 'true', current: 'true', mark: true, selected: true },
          { role: 'menuitemradio', checked: 'false', current: null, mark: false, selected: false },
          { role: 'menuitemradio', checked: 'false', current: null, mark: false, selected: false },
        ]);
        await tab.getByRole('menuitemradio', { name: 'Heading' }).click();
        assert.deepEqual((await items()).map(({ checked, current, mark }) => [checked, current, mark]), [['false', 'true', false], ['true', null, true], ['false', null, false]], 'pressing an item checks it alone; current stays where it was');
        // Pressing the checked radio item keeps it checked and reports no change, but it is still an action.
        await tab.getByRole('menuitemradio', { name: 'Heading' }).click();
        assert.equal((await items())[1].checked, 'true', 'the checked radio item stays checked');
        // The keyboard checks an item too, and a disabled item never does.
        await tab.keyboard.press('ArrowUp');
        await tab.keyboard.press('Space');
        assert.equal((await items())[0].checked, 'true', 'Space checks the focused item');
        await tab.getByRole('menuitemradio', { name: 'Quote' }).click({ force: true });
        assert.deepEqual(await events(), [
          ['selection', ['heading']], ['action', 'heading'],
          ['action', 'heading'],
          ['selection', ['normal']], ['action', 'normal'],
        ], 'one change per newly checked item, an action for every press, nothing for the disabled item');
      });

      await t.test('a multiple-selection list is checkbox items that each toggle', async () => {
        await open('case=multiple');
        assert.deepEqual((await items()).map(({ role, checked, mark }) => [role, checked, mark]), [['menuitemcheckbox', 'true', true], ['menuitemcheckbox', 'false', false]]);
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).click();
        await tab.getByRole('menuitemcheckbox', { name: 'Show grid' }).click();
        assert.deepEqual((await items()).map(({ checked }) => checked), ['false', 'true']);
        assert.deepEqual(await events(), [['selection', ['grid', 'rulers']], ['selection', ['rulers']]]);
      });

      const openPopup = async (search) => {
        await tab.goto(`${url}/menu-selection.html?case=popup&${search}`, { waitUntil: 'load' });
        const trigger = tab.getByRole('button', { name: 'View' });
        await trigger.waitFor();
        await awaitFontsAndFrames(tab);
        await trigger.click();
        await tab.getByRole('menu').waitFor();
        return trigger;
      };
      const menuOpen = async () => (await tab.getByRole('menu').count()) > 0;
      const closed = () => tab.getByRole('menu').waitFor({ state: 'detached' });

      // The list in a popup unmounts while the menu is closed; reopening shows the ids the application kept.
      await t.test('a checkable list in a popup shows the kept ids when it opens again', async () => {
        const trigger = await openPopup('mode=single');
        await tab.getByRole('menuitemradio', { name: 'Show rulers' }).click();
        await closed();
        await trigger.click();
        await tab.getByRole('menu').waitFor();
        assert.deepEqual((await items()).map(({ checked }) => checked), ['false', 'true'], 'the reopened list shows the checked item');
        assert.deepEqual(await events(), [['selection', ['rulers']]]);
        await tab.keyboard.press('Escape');
        await closed();
      });

      // Without a shouldCloseOnSelect, a checkable list closes as the menu pattern does, and a plain list closes.
      await t.test('a pointer check closes a single list and keeps a multiple list open, and a plain list closes', async () => {
        await openPopup('mode=single');
        await tab.getByRole('menuitemradio', { name: 'Show rulers' }).click();
        await closed();
        await openPopup('mode=multiple');
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).click();
        await tab.getByRole('menuitemcheckbox', { name: 'Show grid' }).click();
        assert.ok(await menuOpen(), 'the multiple list stays open');
        assert.deepEqual((await items()).map(({ checked }) => checked), ['false', 'true']);
        await tab.keyboard.press('Escape');
        await closed();
        await openPopup('mode=plain');
        await tab.getByRole('menuitem', { name: 'Show rulers' }).click();
        await closed();
        assert.deepEqual(await events(), [['action', 'rulers']], 'the plain list ran its action and closed');
      });

      for (const [mode, role] of [['single', 'menuitemradio'], ['multiple', 'menuitemcheckbox']]) {
        await t.test(`Space toggles a ${mode} item and keeps the menu open, and Enter toggles one and closes it`, async () => {
          await openPopup(`mode=${mode}`);
          await tab.getByRole(role, { name: 'Show grid' }).focus();
          await tab.keyboard.press('ArrowDown');
          await tab.keyboard.press('Space');
          assert.ok(await menuOpen(), 'Space keeps the menu open');
          assert.equal((await items())[1].checked, 'true', 'Space checked the item');
          await tab.keyboard.press('ArrowUp');
          await tab.keyboard.press('Enter');
          await closed();
          // Show grid starts checked: Enter checks it in a radio list and unchecks it in a checkbox list.
          assert.deepEqual(await events(), [['selection', mode === 'single' ? ['rulers'] : ['grid', 'rulers']], ['selection', mode === 'single' ? ['grid'] : ['rulers']]]);
        });
      }

      await t.test("the root's shouldCloseOnSelect wins over the menu pattern", async () => {
        await openPopup('mode=multiple&close=true');
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).click();
        await closed();
        await openPopup('mode=single&close=false');
        await tab.getByRole('menuitemradio', { name: 'Show rulers' }).click();
        assert.ok(await menuOpen(), 'the single list stays open');
        await tab.keyboard.press('Escape');
        await closed();
      });

      // A submenu's item in a checkable list keeps the slot but is never checked, though the ids name it, and select-all is off.
      const checkboxes = () => tab.getByRole('menuitemcheckbox').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-checked')));

      await t.test('a submenu item in a checkable list is a plain menu item, and is never reported as checked', async () => {
        await open('case=nested');
        const share = tab.getByRole('menuitem', { name: 'Share' });
        assert.deepEqual(await share.evaluate((node) => ({
          checked: node.getAttribute('aria-checked'),
          slot: Boolean(node.querySelector('.muxui-menu__item-indicator')),
          mark: Boolean(node.querySelector('.muxui-menu__item-check')),
        })), { checked: null, slot: true, mark: false });
        assert.deepEqual(await checkboxes(), ['true', 'false', 'false']);
        // The application's ids name the submenu's item, and the change the list reports leaves it out.
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).click();
        assert.deepEqual(await events(), [['selection', ['grid', 'rulers']]]);
      });

      // Select-all is off: React Aria leaves Cmd or Ctrl+A alone, so the key is not default-prevented and nothing is checked.
      await t.test('Cmd or Ctrl+A in a checkbox list selects nothing and is left to the browser', async () => {
        await open('case=nested');
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).focus();
        await tab.keyboard.press('ControlOrMeta+a');
        assert.deepEqual(await tab.evaluate(() => [window.lastKey.key, window.lastKey.defaultPrevented]), ['a', false], 'the list does not take the key');
        assert.deepEqual(await checkboxes(), ['true', 'false', 'false'], 'select-all checks nothing');
        assert.deepEqual(await events(), [], 'and reports nothing');
      });

      // Shift with the navigation keys only moves focus in a checkable list, onto a submenu's item too. React Aria extends a
      // range on Ctrl+Shift+Home and End only off a Mac (there its Ctrl combinations take Alt and never extend), so this page
      // reports a Linux platform and the Control combinations extend in every engine.
      await t.test('Shift with arrows, Home and End moves focus without checking or reporting anything', async () => {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
        try {
          await context.addInitScript(() => {
            Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'Linux x86_64' });
            Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
          });
          const page = await context.newPage();
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${url}/menu-selection.html?case=nested`, { waitUntil: 'load' });
          await page.locator('.muxui-menu__item').first().waitFor();
          await awaitFontsAndFrames(page);
          const focused = () => page.evaluate(() => document.activeElement?.textContent);
          await page.getByRole('menuitemcheckbox', { name: 'Show rulers' }).focus();
          await page.keyboard.press('Shift+ArrowDown');
          assert.equal(await focused(), 'Share', 'Shift+ArrowDown moves onto the submenu item');
          await page.keyboard.press('Shift+ArrowDown');
          assert.equal(await focused(), 'Show guides');
          await page.keyboard.press('Shift+ArrowUp');
          assert.equal(await focused(), 'Share');
          await page.keyboard.press('Control+Shift+Home');
          assert.equal(await focused(), 'Show grid');
          await page.keyboard.press('Control+Shift+End');
          assert.equal(await focused(), 'Show guides');
          assert.deepEqual(await page.getByRole('menuitemcheckbox').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-checked'))), ['true', 'false', 'false'], 'nothing is checked');
          assert.deepEqual(await page.evaluate(() => window.events), [], 'and nothing is reported');
        } finally {
          await context.close();
        }
      });

      await t.test('Shift+click toggles a checkbox item as a click does', async () => {
        await open('case=multiple');
        await tab.getByRole('menuitemcheckbox', { name: 'Show grid' }).click({ modifiers: ['Shift'] });
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).click({ modifiers: ['Shift'] });
        assert.deepEqual((await items()).map(({ checked }) => checked), ['false', 'true']);
        assert.deepEqual(await events(), [['selection', []], ['selection', ['rulers']]]);
      });

      await t.test('a disabled checkable list and a list under a disabled root report no change', async () => {
        await tab.goto(`${url}/menu-selection.html?case=disabled`, { waitUntil: 'load' });
        await tab.locator('.muxui-menu__item').first().waitFor();
        await awaitFontsAndFrames(tab);
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).click({ force: true });
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).focus();
        await tab.keyboard.press('Space');
        await tab.keyboard.press('Enter');
        // A disabled root keeps its menu closed, so its list cannot be reached to check.
        await tab.getByRole('button', { name: 'Disabled menu' }).click({ force: true });
        assert.equal(await tab.getByRole('menu', { name: 'Root view' }).count(), 0, 'the disabled root stays closed');
        assert.deepEqual(await tab.getByRole('menu', { name: 'Disabled view' }).getByRole('menuitemcheckbox').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-checked'))), ['true', 'false']);
        assert.deepEqual(await events(), []);
      });

      for (const scheme of ['light', 'dark']) {
        await t.test(`a checkable item's shortcut and label clear its check mark slot, in the ${scheme} scheme`, async () => {
          await open(`case=single&scheme=${scheme}`);
          const item = tab.getByRole('menuitemradio', { name: 'Heading', exact: true });
          const layout = await item.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            const keys = node.querySelector('.muxui-menu__shortcut').getBoundingClientRect();
            const mark = node.querySelector('.muxui-menu__item-indicator').getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(node.querySelector('.muxui-menu__item-indicator').nextSibling);
            const label = range.getBoundingClientRect();
            return { end: box.right - parseFloat(style.paddingRight) - keys.right, gapAfterLabel: keys.left - label.right, gapAfterMark: label.left - mark.right, markWidth: mark.width };
          });
          assert.ok(Math.abs(layout.end) <= 1, `the keys end ${layout.end}px from the item's content edge`);
          assert.ok(layout.gapAfterLabel > 0, `the keys clear the label by ${layout.gapAfterLabel}px`);
          assert.ok(layout.gapAfterMark > 0 && layout.markWidth > 0, `the label clears the check mark slot by ${layout.gapAfterMark}px`);
          // Every item keeps the slot, so the labels start at one inline position.
          const starts = await tab.locator('.muxui-menu__item-indicator').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().left)));
          assert.equal(new Set(starts).size, 1, `the check mark slots align (${starts.join(', ')})`);
        });
      }

      await tab.emulateMedia({ forcedColors: 'active' });
      await open('case=multiple');
      const forced = await tab.evaluate(() => matchMedia('(forced-colors: active)').matches);
      await t.test('under forced colours only the focused item is highlighted, and a checked one shows its mark', { skip: !forced && `${engine} has no forced-colors mode` }, async () => {
        await tab.getByRole('menuitemcheckbox', { name: 'Show rulers' }).focus();
        await tab.waitForFunction(() => document.querySelectorAll('.muxui-menu__item[data-muxui-state-focused]').length === 1);
        const fills = await tab.locator('.muxui-menu__item').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundColor));
        const canvas = await tab.evaluate(() => {
          const probe = document.body.appendChild(document.createElement('div'));
          probe.style.background = 'Canvas';
          const value = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return value;
        });
        assert.notEqual(fills[0], fills[1], 'the checked item and the focused item differ');
        assert.ok([canvas, 'rgba(0, 0, 0, 0)'].includes(fills[0]), `the checked item keeps the menu's surface (${fills[0]})`);
        assert.ok((await items())[0].mark, 'the checked item shows its check mark');
      });
      await tab.emulateMedia({ forcedColors: 'none' });

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
