import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Content autoFocusFirst: the first enabled item, through the sections, is focused at rest and after every query
// change (typed, deleted, or set by the application), and only while the search input has DOM focus. At rest the
// focus follows the first item as items arrive; once an arrow key moved it, a re-render keeps the focused item.
// Enter activates the focused item. Results replaced without a query change (through an empty interim list) and
// results disabled and enabled again focus the first enabled item, so the highlight, the input's active descendant and
// Enter name one item. ?uncontrolled leaves the Input's value to the palette, and ?bare puts it outside a SearchField.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).
const autoFocusEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
const sections = [
  { id: 'tabs', title: 'Tabs', items: [{ id: 'zero', title: 'Zero', disabled: true }, { id: 'alpha', title: 'Alpha' }, { id: 'beta', title: 'Beta' }] },
  { id: 'commands', title: 'Commands', items: [{ id: 'gamma', title: 'Gamma' }, { id: 'delta', title: 'Delta' }] },
];
window.activated = [];
const params = new URLSearchParams(location.search);
function Palette() {
  const [query, setQuery] = React.useState('');
  const [revision, setRevision] = React.useState(0);
  window.setQuery = setQuery;
  window.rerender = () => setRevision((value) => value + 1);
  // Adds an item at the top, as data that arrives after the palette opened.
  const [extra, setExtra] = React.useState([]);
  window.prepend = (title) => setExtra((items) => [{ id: title.toLowerCase(), title }, ...items]);
  // Replaces every result while the query stays, as an asynchronous source does; null shows the sections again.
  const [results, setResults] = React.useState(null);
  window.setResults = setResults;
  const [disabledAll, setDisabledAll] = React.useState(false);
  window.setDisabledAll = setDisabledAll;
  const search = query.trim().toLowerCase();
  const source = results ? [{ id: 'results', title: 'Results', items: results }] : [{ id: 'new', title: 'New', items: extra }, ...sections];
  const shown = source.map((section) => ({ ...section, items: section.items.filter((item) => item.title.toLowerCase().includes(search)) })).filter((section) => section.items.length > 0);
  const input = h(CommandPalette.Input, params.has('uncontrolled') ? { id: 'palette-input' } : { id: 'palette-input', value: query, onChange: (event) => setQuery(event.currentTarget.value) });
  return h(CommandPalette.Root, { defaultOpen: true, closeOnSelect: false },
    h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, null,
      h(CommandPalette.Title, null, 'Commands'),
      h(CommandPalette.Close, { id: 'palette-close' }),
      h(CommandPalette.Content, { autoFocusFirst: true },
        params.has('bare') ? input : h(CommandPalette.SearchField, null, input),
        h(CommandPalette.ListBox, null, shown.map((section) => h(CommandPalette.Section, { key: section.id },
          h(CommandPalette.SectionHeader, null, section.title),
          section.items.map((item) => h(CommandPalette.Item, { key: item.id, id: item.id, title: item.title, disabled: item.disabled || disabledAll, 'data-revision': revision, onActivate: ({ id }) => window.activated.push(id) })))))))));
}
createRoot(document.getElementById('root')).render(h(Palette));
`;

const autoFocusPage = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/command-palette-auto-focus-entry.mjs',
});

// Opens the autoFocusFirst page with these search parameters, and reads which item is focused.
async function openAutoFocus(browser, url, search = '') {
  const tab = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  await tab.goto(`${url}/command-palette-auto-focus.html${search}`, { waitUntil: 'load' });
  const input = tab.locator('#palette-input');
  await input.waitFor();
  await awaitFontsAndFrames(tab);
  // The text of each focused option, which names the item.
  const focused = () => tab.evaluate(() => [...document.querySelectorAll('[role="option"][data-muxui-state-focused]')].map((node) => node.textContent));
  const expectFocused = async (title, message) => {
    await tab.waitForFunction((expected) => {
      const rows = [...document.querySelectorAll('[role="option"][data-muxui-state-focused]')];
      return rows.length === 1 && rows[0].textContent === expected;
    }, title).catch(() => {});
    assert.deepEqual(await focused(), [title], message);
  };
  // The highlighted item, the item the input names as its active descendant, and the item Enter activates are one.
  const expectNamed = async (title, id, message) => {
    await expectFocused(title, message);
    const descendant = await input.getAttribute('aria-activedescendant');
    assert.equal(await tab.evaluate((node) => document.getElementById(node)?.textContent, descendant), title, `${message}: the input names it`);
    await tab.evaluate(() => { window.activated = []; });
    await tab.keyboard.press('Enter');
    assert.deepEqual(await tab.evaluate(() => window.activated), [id], `${message}: Enter activates it`);
  };
  const optionCount = (count) => tab.waitForFunction((expected) => document.querySelectorAll('[role="option"]').length === expected, count);
  return { tab, input, errors, focused, expectFocused, expectNamed, optionCount };
}

for (const engine of browserEngines()) {
  test(`CommandPalette Content autoFocusFirst keeps the first item focused in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/command-palette.ts'],
      pages: { '/command-palette-auto-focus.html': autoFocusPage },
      modules: { '/command-palette-auto-focus-entry.mjs': autoFocusEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const { tab, input, errors, focused, expectFocused } = await openAutoFocus(browser, url);

      await t.test('the first enabled item is focused at rest, and ArrowDown moves to the next', async () => {
        assert.ok(await input.evaluate((node) => node === document.activeElement), 'the input has focus');
        await expectFocused('Alpha', 'the first enabled item, past a disabled one, is focused at rest');
        const descendant = await input.getAttribute('aria-activedescendant');
        assert.equal(await tab.evaluate((id) => document.getElementById(id)?.textContent, descendant), 'Alpha', 'the input names the focused item');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Beta', 'ArrowDown lands on the second item');
      });

      await t.test('a re-render that keeps the query keeps the focused item', async () => {
        await tab.evaluate(() => window.rerender());
        await tab.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.deepEqual(await focused(), ['Beta']);
      });

      await t.test('typing, deleting and a query the application sets each focus the first item', async () => {
        await tab.keyboard.type('a');
        await expectFocused('Alpha', 'typed text focuses the first match');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Beta', 'ArrowDown after typing lands on the second match');
        await tab.keyboard.type('l');
        await expectFocused('Alpha', 'more typed text focuses the first match again');
        await tab.keyboard.press('Backspace');
        await expectFocused('Alpha', 'a deletion focuses the first item');
        await tab.keyboard.press('ArrowDown');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Gamma', 'arrows cross into the next section');
        await tab.evaluate(() => window.setQuery(''));
        await expectFocused('Alpha', 'a query the application clears focuses the first item');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Beta', 'ArrowDown then lands on the second item');
        await tab.keyboard.press('Enter');
        assert.deepEqual(await tab.evaluate(() => window.activated), ['beta'], 'Enter activates the focused item');
      });

      await t.test('the reset waits while another element has focus, and applies when the input takes it back', async () => {
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Gamma', 'a later item is focused');
        await tab.locator('#palette-close').focus();
        // Each query renders before the next, or React would batch them into no change at all.
        await tab.evaluate(() => window.setQuery('e'));
        await tab.waitForFunction(() => document.querySelectorAll('[role="option"]').length === 3);
        await tab.evaluate(() => window.setQuery(''));
        await tab.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await tab.locator('#palette-close').evaluate((node) => node === document.activeElement), 'the Close button keeps DOM focus');
        await input.focus();
        await expectFocused('Alpha', 'the input taking focus back applies the reset');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Beta');
      });

      await t.test('a caret move or a press in the input keeps the focused item', async () => {
        await tab.keyboard.type('a');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Beta');
        await tab.keyboard.press('ArrowLeft');
        await expectFocused('Beta', 'ArrowLeft moves the caret and keeps the item');
        await input.click();
        await expectFocused('Beta', 'a press in the input keeps the item');
        await tab.evaluate(() => { window.activated = []; });
        await tab.keyboard.press('Enter');
        assert.deepEqual(await tab.evaluate(() => window.activated), ['beta'], 'Enter activates it');
        await tab.evaluate(() => window.setQuery(''));
        await expectFocused('Alpha');
      });

      await t.test('items that arrive at rest take the focus, and not after ArrowDown', async () => {
        // A query change starts a rest again.
        await tab.keyboard.type('g');
        await expectFocused('Gamma');
        await tab.keyboard.press('Backspace');
        await expectFocused('Alpha');
        await tab.evaluate(() => window.prepend('Early'));
        await expectFocused('Early', 'an item that arrives first takes the focus at rest');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Alpha');
        await tab.evaluate(() => window.prepend('Late'));
        await tab.waitForFunction(() => document.querySelector('[role="option"]')?.textContent === 'Late');
        assert.deepEqual(await focused(), ['Alpha'], 'after ArrowDown the focus stays on its item');
        await tab.keyboard.press('ArrowDown');
        await expectFocused('Beta');
      });

      await t.test('results replaced through an empty list without a query change focus the first enabled item', async () => {
        const page = await openAutoFocus(browser, url);
        await page.expectFocused('Alpha', 'Alpha is focused at rest');
        await page.tab.evaluate(() => window.setResults([]));
        await page.optionCount(0);
        await page.tab.evaluate(() => window.setResults([{ id: 'beta', title: 'Beta' }, { id: 'alpha', title: 'Alpha' }]));
        await page.optionCount(2);
        await page.expectNamed('Beta', 'beta', 'the refreshed first item');
        // After the user moved the focus, an empty interim list ends that choice too.
        await page.tab.keyboard.press('ArrowDown');
        await page.expectFocused('Alpha');
        await page.tab.evaluate(() => window.setResults([]));
        await page.optionCount(0);
        await page.tab.evaluate(() => window.setResults([{ id: 'gamma', title: 'Gamma' }, { id: 'alpha', title: 'Alpha' }]));
        await page.optionCount(2);
        await page.expectNamed('Gamma', 'gamma', 'the refreshed first item after a move');
        assert.deepEqual(page.errors, []);
        await page.tab.close();
      });

      await t.test('results disabled and enabled again focus the first enabled item', async () => {
        const page = await openAutoFocus(browser, url);
        await page.expectFocused('Alpha', 'Alpha is focused at rest');
        await page.tab.evaluate(() => window.setDisabledAll(true));
        await page.tab.waitForFunction(() => [...document.querySelectorAll('[role="option"]')].every((node) => node.getAttribute('aria-disabled') === 'true'));
        await page.tab.waitForFunction(() => !document.getElementById('palette-input').hasAttribute('aria-activedescendant')).catch(() => {});
        assert.equal(await page.input.getAttribute('aria-activedescendant'), null, 'the input names no disabled item');
        await page.tab.evaluate(() => window.setDisabledAll(false));
        await page.tab.waitForFunction(() => document.querySelectorAll('[role="option"][aria-disabled="true"]').length === 1);
        await page.expectNamed('Alpha', 'alpha', 'the enabled first item');
        assert.deepEqual(page.errors, []);
        await page.tab.close();
      });

      // The rows stay mounted while they are disabled, so the input still knows the item it last named.
      for (const [rows, label] of [[[{ id: 'beta', title: 'Beta' }, { id: 'alpha', title: 'Alpha' }], 'in a new order'], [[{ id: 'beta', title: 'Beta' }, { id: 'alpha', title: 'Alpha', disabled: true }], 'with only the second one']]) {
        await t.test(`results disabled and enabled again ${label} name the new first item`, async () => {
          const page = await openAutoFocus(browser, url);
          await page.tab.evaluate(() => window.setResults([{ id: 'alpha', title: 'Alpha' }, { id: 'beta', title: 'Beta' }]));
          await page.optionCount(2);
          await page.expectFocused('Alpha', 'Alpha is focused');
          await page.tab.evaluate(() => window.setResults([{ id: 'alpha', title: 'Alpha', disabled: true }, { id: 'beta', title: 'Beta', disabled: true }]));
          await page.tab.waitForFunction(() => !document.getElementById('palette-input').hasAttribute('aria-activedescendant')).catch(() => {});
          assert.equal(await page.input.getAttribute('aria-activedescendant'), null, 'the input names no disabled item');
          await page.tab.evaluate((next) => window.setResults(next), rows);
          await page.expectNamed('Beta', 'beta', 'the enabled first item');
          assert.deepEqual(page.errors, []);
          await page.tab.close();
        });
      }

      // React Aria names a focused item 500 ms after typed text; the keys in that time still reach the highlighted item.
      await t.test('arrow keys right after typed text move the item Enter activates', async () => {
        const page = await openAutoFocus(browser, url, '?uncontrolled');
        await page.expectFocused('Alpha', 'Alpha is focused at rest');
        await page.tab.keyboard.press('ArrowDown');
        await page.expectFocused('Beta');
        await page.tab.evaluate(() => { window.activated = []; });
        // The uncontrolled query filters nothing here, so the results stay as they were.
        await page.tab.keyboard.type('x');
        await page.expectFocused('Alpha', 'typed text focuses the first item');
        await page.tab.keyboard.press('ArrowDown');
        await page.expectFocused('Beta', 'ArrowDown moves to the second item');
        await page.tab.keyboard.press('Enter');
        assert.deepEqual(await page.tab.evaluate(() => window.activated), ['beta'], 'Enter activates the highlighted item');
        await page.tab.waitForTimeout(600);
        assert.deepEqual(await page.focused(), ['Beta']);
        const descendant = await page.input.getAttribute('aria-activedescendant');
        assert.equal(await page.tab.evaluate((id) => document.getElementById(id)?.textContent, descendant), 'Beta', 'the input names the highlighted item');
        assert.deepEqual(page.errors, []);
        await page.tab.close();
      });

      await t.test('a deletion right after typed text that filtered out the focused item names the first item', async () => {
        const page = await openAutoFocus(browser, url);
        await page.expectFocused('Alpha', 'Alpha is focused at rest');
        await page.tab.keyboard.press('ArrowDown');
        await page.expectFocused('Beta');
        await page.tab.keyboard.type('l');
        await page.expectFocused('Alpha', 'typed text that leaves Beta out focuses the first match');
        await page.tab.keyboard.press('Backspace');
        await page.expectNamed('Alpha', 'alpha', 'the deletion focuses the first item');
        assert.deepEqual(page.errors, []);
        await page.tab.close();
      });

      for (const [search, where] of [['?uncontrolled', 'inside a SearchField'], ['?uncontrolled&bare', 'outside a SearchField']]) {
        await t.test(`an uncontrolled Input ${where} reports its query`, async () => {
          const page = await openAutoFocus(browser, url, search);
          await page.expectFocused('Alpha', 'Alpha is focused at rest');
          await page.tab.keyboard.type('a');
          await page.expectFocused('Alpha');
          await page.tab.keyboard.press('ArrowDown');
          await page.expectFocused('Beta');
          await page.tab.keyboard.press('Backspace');
          // The list leaves Backspace to the input: WebKit would take it on the focused item as Back.
          assert.ok(await page.input.evaluate((node) => node === document.activeElement && node.value === ''), 'the input keeps the focus and deletes');
          await page.expectNamed('Alpha', 'alpha', 'a deletion focuses the first item');
          // Typed text after a move starts a rest again, so an item that arrives first takes the focus.
          await page.tab.keyboard.press('ArrowDown');
          await page.expectFocused('Beta');
          await page.tab.keyboard.type('x');
          await page.expectFocused('Alpha');
          await page.tab.evaluate(() => window.prepend('Early'));
          await page.expectNamed('Early', 'early', 'an item that arrives after typing');
          assert.deepEqual(page.errors, []);
          await page.tab.close();
        });
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
