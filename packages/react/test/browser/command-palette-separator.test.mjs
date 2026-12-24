import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// CommandPalette.Separator between the sections of a ListBox: every section after it shows, the arrow keys pass it, and
// a query the application filters by reaches the items on both sides. A separator with no item on one side is hidden,
// whether the application leaves the emptied section out or keeps it with its header alone (?headers), and of two in a
// row one shows. In the list it has no role, since a listbox holds only options and groups; outside a list it is the
// plain separator. One a list's items render function returns takes no attribute from React Aria. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
const headers = new URLSearchParams(location.search).has('headers');
const sections = [['One', ['Alpha', 'Apple']], ['Two', ['Beta']], ['Three', ['Apricot', 'Gamma']]];
window.activated = [];
// ?items draws the list from items and a render function instead of children.
const items = [{ id: 'alpha' }, { id: 'line', separator: true }, { id: 'beta' }];
const fromItems = () => h(CommandPalette.Root, { defaultOpen: true },
  h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { 'aria-label': 'Commands' }, h(CommandPalette.Content, null,
    h(CommandPalette.SearchField, null, h(CommandPalette.Input, { id: 'search' })),
    h(CommandPalette.ListBox, { items }, (item) => (item.separator ? h(CommandPalette.Separator) : h(CommandPalette.Item, { title: item.id })))))));
function Palette() {
  const [query, setQuery] = React.useState('');
  const shown = sections.map(([title, items]) => [title, items.filter((item) => item.toLowerCase().includes(query))]);
  return h(CommandPalette.Root, { defaultOpen: true, closeOnSelect: false },
    h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { 'aria-label': 'Commands' }, h(CommandPalette.Content, null,
      h(CommandPalette.SearchField, null, h(CommandPalette.Input, { id: 'search', value: query, onChange: (event) => setQuery(event.currentTarget.value) })),
      h(CommandPalette.Separator, { id: 'outside' }),
      h(CommandPalette.ListBox, null, shown.map(([title, items], index) => h(React.Fragment, { key: title },
        index > 0 ? h(CommandPalette.Separator, { id: 'before-' + title, className: 'own', ref: (node) => { window['ref' + index] = node?.id; } }) : null,
        items.length > 0 || headers ? h(CommandPalette.Section, null,
          h(CommandPalette.SectionHeader, null, title),
          items.map((item) => h(CommandPalette.Item, { key: item, id: item, title: item, onActivate: ({ id }) => window.activated.push(id) }))) : null)))))));
}
createRoot(document.getElementById('root')).render(h(new URLSearchParams(location.search).has('items') ? fromItems : Palette));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: '<div id="root"></div>',
  entry: '/command-palette-separator-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`CommandPalette.Separator parts the sections of a list in ${engine}`, { timeout: 90_000 }, async () => {
    const server = await startServer({
      entries: ['src/supplemental/command-palette.ts'],
      pages: { '/command-palette-separator.html': page },
      modules: { '/command-palette-separator-entry.mjs': entry },
    });
    try {
      const browser = await launchBrowser(engine);
      try {
        for (const headers of [false, true]) {
          const tab = await browser.newPage({ viewport: { width: 900, height: 700 } });
          tab.setDefaultTimeout(10_000);
          const errors = [];
          tab.on('pageerror', (error) => errors.push(error.message));
          tab.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text()); });
          await tab.goto(`${server.url}/command-palette-separator.html${headers ? '?headers' : ''}`, { waitUntil: 'load' });
          await tab.locator('#search').waitFor();
          await awaitFontsAndFrames(tab);

          // What the list shows from top to bottom: each option, and a line for each separator in view.
          const shown = () => tab.locator('.muxui-command-palette__listbox').evaluate((list) => [...list.querySelectorAll('[role="option"], .muxui-command-palette__separator')]
            .filter((node) => node.checkVisibility()).map((node) => (node.matches('hr') ? '---' : node.textContent)));
          const active = () => tab.evaluate(() => document.getElementById(document.getElementById('search').getAttribute('aria-activedescendant'))?.textContent);
          const all = ['Alpha', 'Apple', '---', 'Beta', '---', 'Apricot', 'Gamma'];

          assert.deepEqual(await shown(), all);
          assert.deepEqual(await tab.locator('.muxui-command-palette__separator').evaluateAll((nodes) => nodes.map((node) => [node.id, node.getAttribute('role'), node.classList.contains('own')])),
            [['outside', null, false], ['before-Two', 'none', true], ['before-Three', 'none', true]]);
          // A line across the list, or across the palette outside it; a flex column would shrink an unstyled rule to a dot.
          const lines = await tab.locator('.muxui-command-palette__separator').evaluateAll((nodes) => nodes.map((node) => {
            const { width, height } = node.getBoundingClientRect();
            const parent = getComputedStyle(node.parentElement);
            return [Math.round(node.parentElement.clientWidth - parseFloat(parent.paddingLeft) - parseFloat(parent.paddingRight) - width), Math.round(height)];
          }));
          assert.deepEqual(lines, [[0, 1], [0, 1], [0, 1]], 'each separator is a full line, 1px high');
          assert.deepEqual(await tab.evaluate(() => [window.ref1, window.ref2]), ['before-Two', 'before-Three'], 'the refs reach the lines');

          const walked = [];
          for (let index = 0; index < 5; index += 1) {
            await tab.keyboard.press('ArrowDown');
            await tab.waitForFunction((before) => {
              const id = document.getElementById('search').getAttribute('aria-activedescendant');
              return id && document.getElementById(id)?.textContent !== before;
            }, walked.at(-1) ?? null);
            walked.push(await active());
          }
          assert.deepEqual(walked, all.filter((name) => name !== '---'), 'ArrowDown passes the separators');
          await tab.keyboard.press('Enter');
          assert.deepEqual(await tab.evaluate(() => window.activated), ['Gamma'], 'Enter runs an item after them');

          for (const [query, expected] of [
            ['ap', ['Apple', '---', 'Apricot']], // the section between two separators is empty
            ['al', ['Alpha']], // every section after
            ['gam', ['Gamma']], // every section before
            ['bet', ['Beta']], // both sides
            ['zz', []],
            ['', all],
          ]) {
            await tab.locator('#search').fill(query);
            await awaitFontsAndFrames(tab);
            assert.deepEqual(await shown(), expected, `the query "${query}"${headers ? ' with the headers kept' : ''}`);
          }
          assert.deepEqual(errors, [], errors.join('\n'));
          await tab.close();
        }

        const tab = await browser.newPage();
        await tab.goto(`${server.url}/command-palette-separator.html?items`, { waitUntil: 'load' });
        const line = tab.locator('.muxui-command-palette__listbox .muxui-command-palette__separator');
        await line.waitFor();
        assert.deepEqual(await line.evaluate((node) => node.getAttributeNames().sort()), ['class', 'id', 'role'], 'a separator from a render function');
        assert.equal(await tab.getByRole('option').count(), 2, 'the items around it');
        await tab.close();
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  });
}
