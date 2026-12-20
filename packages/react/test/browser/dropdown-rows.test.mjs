import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// With a fine pointer wider than a phone, a field's dropdown rows are a size below the field's: 32px for sm and md
// lists, 36px for lg, and a Menu's 32px. An item's text starts under the field's text, and a Menu's section header
// lines up with its items. On a phone-width viewport, as on a touch screen, rows keep the field's size. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Autocomplete } from '/src/fields.ts';
  import { Menu } from '/src/collections.mjs';
  import { Select } from '/src/select.ts';
  import { ComboBox } from '/src/combo-box.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const items = ['Melbourne', 'Sydney'];
  const fields = ['md', 'lg'].flatMap((size) => [
    h('div', { id: 'select-' + size, key: 'select-' + size }, h(Select, { size, label: 'City', items, placeholder: 'Select' })),
    h('div', { id: 'combo-' + size, key: 'combo-' + size }, h(ComboBox, { size, label: 'City', items, placeholder: 'Choose' })),
    h('div', { id: 'auto-' + size, key: 'auto-' + size }, h(Autocomplete, { size, label: 'City', items })),
  ]);
  createRoot(document.getElementById('root')).render(h('main', null, ...fields,
    h('div', { id: 'menu' }, h(Menu.Root, null, h(Menu.Trigger, null, 'Actions'),
      h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions' },
        h(Menu.Section, { title: 'Panels' }, h(Menu.Item, { id: 'grid' }, 'Show grid'), h(Menu.Item, { id: 'rulers' }, 'Show rulers'))))))));
  document.documentElement.dataset.ready = 'true';`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/fields.ts', 'src/collections.mjs', 'src/select.ts', 'src/combo-box.ts'],
    pages: {
      '/dropdown-rows.html': pageShell({
        attributes: 'data-muxui-color-scheme="light"',
        head: '<meta name="viewport" content="width=device-width,initial-scale=1"><style>main { display: grid; gap: 24px; padding: 24px; inline-size: 320px; }</style>',
        body: '<div id="root"></div>',
        entry: '/dropdown-rows-entry.mjs',
      }),
    },
    modules: { '/dropdown-rows-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

const openers = { select: '.muxui-select__trigger', combo: 'input', auto: 'input', menu: '.muxui-menu__trigger, button' };

/** Opens one dropdown and reads its first row's height, and the left edges of the field's text and the row's text. */
async function open(page, id) {
  const kind = id.split('-')[0];
  const opener = page.locator(`#${id} :is(${openers[kind]})`).first();
  await opener.click();
  if (kind === 'combo' || kind === 'auto') await opener.press('ArrowDown');
  const row = page.locator('[role="option"], [role="menuitem"]').first();
  await row.waitFor();
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  await awaitFontsAndFrames(page);
  const read = await page.evaluate(({ id, kind }) => {
    const textLeft = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.textContent.trim()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect().left;
        }
      }
      return Number.NaN;
    };
    const row = document.querySelector('[role="option"], [role="menuitem"]');
    const field = document.querySelector(`#${id} :is(.muxui-select__trigger, input)`);
    const style = field && getComputedStyle(field);
    const header = document.querySelector('.muxui-menu__header');
    return {
      height: row.getBoundingClientRect().height,
      // The field's text starts at its padding, as a placeholder or an empty input's text does.
      fieldText: kind === 'menu' ? null : field.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft),
      rowText: textLeft(row),
      headerText: header ? textLeft(header) : null,
    };
  }, { id, kind });
  await page.keyboard.press('Escape');
  await row.waitFor({ state: 'detached' });
  return read;
}

for (const engine of browserEngines()) {
  test(`Dropdown rows sit a size below their field and align to its text in ${engine}`, { timeout: 120_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    try {
      const load = async (options) => {
        const context = await browser.newContext(options);
        const page = await context.newPage();
        await page.goto(`${server.url}/dropdown-rows.html`, { waitUntil: 'load' });
        await page.locator('html[data-ready="true"] #menu button').waitFor();
        await awaitFontsAndFrames(page);
        return { page, context };
      };

      await t.test('with a fine pointer, md lists are 32px, lg 36px, and item text starts under the field text', async () => {
        const { page, context } = await load({ viewport: { width: 1280, height: 900 } });
        for (const kind of ['select', 'combo', 'auto']) {
          for (const [size, height] of [['md', 32], ['lg', 36]]) {
            const read = await open(page, `${kind}-${size}`);
            assert.equal(read.height, height, `${kind} ${size} row height`);
            assert.ok(Math.abs(read.rowText - read.fieldText) <= 0.5, `${kind} ${size} item text at ${read.rowText}, field text at ${read.fieldText}`);
          }
        }
        const menu = await open(page, 'menu');
        assert.equal(menu.height, 32, 'Menu row height');
        assert.ok(Math.abs(menu.headerText - menu.rowText) <= 0.5, `Menu header text at ${menu.headerText}, item text at ${menu.rowText}`);
        await context.close();
      });

      await t.test('on a phone-width viewport rows keep the field size', async () => {
        const { page, context } = await load({ viewport: { width: 375, height: 900 } });
        assert.equal(await page.evaluate(() => matchMedia('(max-width: 30rem)').matches), true);
        assert.equal((await open(page, 'select-md')).height, 36);
        assert.equal((await open(page, 'select-lg')).height, 40);
        await context.close();
      });
    } finally {
      await browser.close();
    }
  });
}
