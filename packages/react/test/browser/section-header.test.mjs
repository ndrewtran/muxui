import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A section title in a Menu, a ListBox or a ComboBox takes the shared group-label style: the label face at the
// group-label size, line height and muted colour, not the size, weight and colour it would inherit. The expected values
// come from a probe that reads the same custom properties in the page, so no theme value is written here. A Menu title is
// also set as written, clear of the line above it and of its first item. Runs in every engine named by
// MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ComboBox, ListBox, Menu } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
document.documentElement.dataset.muxuiColorScheme = params.get('scheme') ?? 'light';
const cases = {
  menu: () => h(Menu.Root, { defaultOpen: true },
    h(Menu.Trigger, null, 'Actions'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions' },
      h(Menu.Section, { title: 'Edit' }, h(Menu.Item, { id: 'rename' }, 'Rename'), h(Menu.Item, { id: 'duplicate' }, 'Duplicate'))))),
  'list-box': () => h(ListBox, { 'aria-label': 'Fruit' },
    h(ListBox.Section, { title: 'Edit' }, h(ListBox.Item, { id: 'lemon' }, 'Lemon'), h(ListBox.Item, { id: 'lime' }, 'Lime'))),
  'combo-box': () => h(ComboBox, { label: 'Topic', sections: [{ id: 'edit', title: 'Edit', items: [{ id: 'baking', label: 'Baking' }, { id: 'bikes', label: 'Bikes' }] }] }),
  // One title at the top, one after a line, one after items, and one an app styles with a class of its own.
  'menu-titles': () => h(Menu, { 'aria-label': 'Actions', selectionMode: 'multiple' },
    h(Menu.Section, { title: 'Top' }, h(Menu.Item, { id: 'rename' }, 'Rename')),
    h(Menu.Separator),
    h(Menu.Section, { title: 'Line' }, h(Menu.Item, { id: 'share', icon: h('svg', { viewBox: '0 0 24 24' }) }, 'Share')),
    h(Menu.Section, { title: 'Items' }, h(Menu.Item, { id: 'export' }, 'Export')),
    h(Menu.Separator),
    h(Menu.Section, null, h(Menu.Header, { className: 'app-title' }, 'App'), h(Menu.Item, { id: 'delete' }, 'Delete'))),
};
createRoot(document.getElementById('root')).render(cases[params.get('case')]());
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  // The app's class is in Mux's own layer and ahead of its sheet, so only specificity can make it win.
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><style>@layer reset, muxui.tokens, muxui.components, muxui.utilities; @layer muxui.components { .app-title { padding-block: 20px 12px; text-transform: uppercase; } }</style><link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/section-header-entry.mjs',
});

// How each case shows its section title.
const cases = [
  { name: 'menu', ready: 'menu', header: '.muxui-menu__header', open: async () => {} },
  { name: 'list-box', ready: 'listbox', header: '.muxui-list-box__header', open: async () => {} },
  { name: 'combo-box', ready: 'combobox', header: '.muxui-combo-box__header', open: async (tab) => tab.locator('.muxui-combo-box__trigger').click() },
];

/**
 * Each section title by its text: its case and letter spacing, the room from what is above it (a line, an item or the
 * list's own edge) to its text, and the room from its text to its first item. Runs in the page.
 */
function readTitles(selector) {
  const px = (value) => Number.parseFloat(value);
  const round = (value) => Math.round(value * 100) / 100;
  return Object.fromEntries([...document.querySelectorAll(selector)].map((title) => {
    const style = getComputedStyle(title);
    const box = title.getBoundingClientRect();
    const before = title.parentElement.previousElementSibling;
    const list = title.parentElement.parentElement;
    const top = before ? before.getBoundingClientRect().bottom : list.getBoundingClientRect().top + px(getComputedStyle(list).borderTopWidth);
    return [title.textContent, {
      textTransform: style.textTransform,
      letterSpacing: style.letterSpacing,
      above: round(box.top + px(style.paddingTop) - top),
      below: round(title.nextElementSibling.getBoundingClientRect().top - box.bottom + px(style.paddingBottom)),
    }];
  }));
}

for (const engine of browserEngines()) {
  test(`a section title takes the group-label style in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/section-header.html': page },
      modules: { '/section-header-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const load = async (options, search) => {
        const tab = await browser.newPage({ locale: 'en-US', ...options });
        tab.on('pageerror', (error) => errors.push(error.message));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await tab.goto(`${url}/section-header.html?${search}`, { waitUntil: 'load' });
        return tab;
      };
      const desktop = { viewport: { width: 1440, height: 900 } };
      for (const { name, ready, header, open } of cases) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`${name} in the ${scheme} scheme`, async () => {
            const tab = await load(desktop, `case=${name}&scheme=${scheme}`);
            await tab.getByRole(ready).waitFor();
            await awaitFontsAndFrames(tab);
            await open(tab);
            const title = tab.locator(header);
            await title.waitFor();
            assert.equal(await title.textContent(), 'Edit');
            const styles = await title.evaluate((node) => {
              const keys = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color'];
              const pick = (style) => Object.fromEntries(keys.map((key) => [key, style[key]]));
              const probe = document.createElement('span');
              probe.style.cssText = 'font-family: var(--muxui-semantic-typography-label-font-family); font-size: var(--muxui-group-label-font-size); font-weight: var(--muxui-semantic-typography-label-font-weight); line-height: var(--muxui-group-label-line-height); color: var(--muxui-group-label-color)';
              document.body.append(probe);
              const expected = pick(getComputedStyle(probe));
              probe.remove();
              return { actual: pick(getComputedStyle(node)), expected, body: getComputedStyle(document.body).fontSize };
            });
            assert.deepEqual(styles.actual, styles.expected, `the ${name} section title computes to the group label`);
            assert.notEqual(styles.expected.fontSize, styles.body, 'the group-label size resolves in the page');
            assert.notEqual(styles.actual.fontSize, styles.body, 'the title does not inherit the page size');
            await tab.close();
          });
        }
      }
      // Firefox takes no isMobile; a touch context there reports a coarse pointer from hasTouch alone.
      const touch = { viewport: { width: 390, height: 844 }, hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) };
      for (const [name, options] of [['1440px wide with a mouse', desktop], ['390px wide on touch', touch]]) {
        await t.test(`Menu titles are set as written, 8px under a line and 4px over their items, ${name}`, async () => {
          const tab = await load(options, 'case=menu-titles');
          await tab.getByRole('menu').waitFor();
          await awaitFontsAndFrames(tab);
          const quiet = { textTransform: 'none', letterSpacing: 'normal' };
          assert.deepEqual(await tab.evaluate(readTitles, '.muxui-menu__header'), {
            Top: { ...quiet, above: 8, below: 4 },
            Line: { ...quiet, above: 8, below: 4 },
            Items: { ...quiet, above: 4, below: 4 },
            App: { textTransform: 'uppercase', letterSpacing: 'normal', above: 28, below: 12 },
          });
          await tab.close();
        });
      }
      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
