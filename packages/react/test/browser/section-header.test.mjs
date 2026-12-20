import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A section title in a Menu, a ListBox or a ComboBox takes the shared group-label style: the label face at the
// group-label size, line height and muted colour, not the size, weight and colour it would inherit. The expected values
// come from a probe that reads the same custom properties in the page, so no theme value is written here. Runs in every
// engine named by MUXUI_BROWSER_ENGINES.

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
};
createRoot(document.getElementById('root')).render(cases[params.get('case')]());
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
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
      const tab = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      for (const { name, ready, header, open } of cases) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`${name} in the ${scheme} scheme`, async () => {
            await tab.goto(`${url}/section-header.html?case=${name}&scheme=${scheme}`, { waitUntil: 'load' });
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
          });
        }
      }
      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
