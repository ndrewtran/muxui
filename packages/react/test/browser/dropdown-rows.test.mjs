import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// With a fine pointer wider than a phone, a field's dropdown rows are a size below the field's: 32px for sm and md
// lists, 36px for lg, and a Menu's 32px. An item's text (a MultiSelect item's checkbox) starts under the field's text,
// and section headers line up with the items. Only the lists change: the MultiSelect search keeps the field's size. A
// touch screen and a phone-width viewport keep rows at the field's size, padded as the field is. Runs in every engine
// named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Autocomplete } from '/src/fields.ts';
  import { Menu } from '/src/collections.mjs';
  import { Select } from '/src/select.ts';
  import { ComboBox } from '/src/combo-box.ts';
  import { MultiSelect } from '/src/supplemental/multi-select.ts';
  import { TagSelect } from '/src/supplemental/tag-select.ts';
  const h = React.createElement;
  const items = ['Melbourne', 'Sydney'];
  const options = [{ id: 'react', label: 'React' }, { id: 'css', label: 'CSS' }];
  const sections = [{ id: 'au', title: 'Australia', items }];
  const fields = ['sm', 'md', 'lg'].flatMap((size) => [
    h('div', { id: 'select-' + size, key: 'select-' + size }, h(Select, { size, label: 'City', items, placeholder: 'Select' })),
    h('div', { id: 'combo-' + size, key: 'combo-' + size }, h(ComboBox, { size, label: 'City', items, placeholder: 'Choose' })),
    h('div', { id: 'auto-' + size, key: 'auto-' + size }, h(Autocomplete, { size, label: 'City', items })),
    h('div', { id: 'multi-' + size, key: 'multi-' + size }, h(MultiSelect.Root, { size, label: 'Tech', items: options, placeholder: 'Choose' },
      (item) => h(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label))),
    h('div', { id: 'tags-' + size, key: 'tags-' + size }, h(TagSelect.Root, { size, label: 'Tags', items: options, placeholder: 'Add' }, (item) => item.label)),
  ]);
  createRoot(document.getElementById('root')).render(h('main', null, ...fields,
    h('div', { id: 'sections-md' }, h(ComboBox, { label: 'City', sections, placeholder: 'Choose' })),
    h('div', { id: 'menu' }, h(Menu.Root, null, h(Menu.Trigger, null, 'Actions'),
      h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions' },
        h(Menu.Section, { title: 'Panels' }, h(Menu.Item, { id: 'grid' }, 'Show grid'), h(Menu.Item, { id: 'rulers' }, 'Show rulers'))))))));
  document.documentElement.dataset.ready = 'true';`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/fields.ts', 'src/collections.mjs', 'src/select.ts', 'src/combo-box.ts', 'src/supplemental/multi-select.ts', 'src/supplemental/tag-select.ts'],
    pages: {
      '/dropdown-rows.html': pageShell({
        attributes: 'data-muxui-color-scheme="light"',
        head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css"><style>main { display: grid; gap: 24px; padding: 24px; inline-size: 320px; }</style>',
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

const openers = {
  select: '.muxui-select__trigger',
  combo: 'input',
  sections: 'input',
  auto: 'input',
  multi: '.muxui-multi-select__trigger',
  tags: 'input',
  menu: 'button',
};
// The field part whose padding starts its text.
const fieldParts = '.muxui-select__trigger, .muxui-multi-select__trigger-inner, .muxui-tag-select__group, input';

/** Opens one dropdown and reads its first row, where the field's text and the row's start, and any header and search. */
async function open(page, id) {
  const kind = id.split('-')[0];
  const opener = page.locator(`#${id} :is(${openers[kind]})`).first();
  await opener.click();
  if (['combo', 'sections', 'auto'].includes(kind)) await opener.press('ArrowDown');
  const row = page.locator('[role="option"], [role="menuitem"]').first();
  await row.waitFor();
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  await awaitFontsAndFrames(page);
  const read = await page.evaluate(({ id, kind, fieldParts }) => {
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
    // A popup at a fractional position adds float noise to its boxes, so heights compare to the hundredth.
    const heightOf = (element) => Math.round(element.getBoundingClientRect().height * 100) / 100;
    const row = document.querySelector('[role="option"], [role="menuitem"]');
    // A Menu has no field.
    const field = kind === 'menu' ? row : document.querySelector(`#${id}`).querySelector(fieldParts);
    const style = getComputedStyle(field);
    const header = document.querySelector('.muxui-menu__header, .muxui-combo-box__header');
    const check = row.querySelector('.muxui-multi-select__item-check');
    const search = document.querySelector('.muxui-multi-select__search-input');
    return {
      height: heightOf(row),
      padding: Number.parseFloat(getComputedStyle(row).paddingLeft),
      fieldPadding: Number.parseFloat(style.paddingLeft),
      // The field's text starts at its padding, as a placeholder or an empty input's text does.
      fieldText: kind === 'menu' ? null : field.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft),
      rowText: check ? check.getBoundingClientRect().left : textLeft(row),
      headerText: header ? textLeft(header) : null,
      search: search ? heightOf(search) : null,
    };
  }, { id, kind, fieldParts });
  await page.keyboard.press('Escape');
  if (kind === 'multi' && await row.isVisible()) await page.keyboard.press('Escape');
  await row.waitFor({ state: 'detached' });
  return read;
}

const near = (actual, expected) => Math.abs(actual - expected) <= 0.5;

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

      await t.test('with a fine pointer, rows are a size below the field and items start under its text', async () => {
        // Tall enough for every field, so no list opens past the page's end.
        const { page, context } = await load({ viewport: { width: 1280, height: 2400 } });
        for (const kind of ['select', 'combo', 'auto', 'multi', 'tags']) {
          for (const [size, height] of [['sm', 32], ['md', 32], ['lg', 36]]) {
            const read = await open(page, `${kind}-${size}`);
            assert.equal(read.height, height, `${kind} ${size} row height`);
            assert.ok(near(read.rowText, read.fieldText), `${kind} ${size} item at ${read.rowText}, field text at ${read.fieldText}`);
            if (kind === 'multi') assert.equal(read.search, { sm: 32, md: 36, lg: 40 }[size], `multi ${size} search keeps the field's size`);
          }
        }
        const sections = await open(page, 'sections-md');
        assert.ok(near(sections.headerText, sections.fieldText), `ComboBox header at ${sections.headerText}, field text at ${sections.fieldText}`);
        const menu = await open(page, 'menu');
        assert.equal(menu.height, 32, 'Menu row height');
        assert.ok(near(menu.headerText, menu.rowText), `Menu header text at ${menu.headerText}, item text at ${menu.rowText}`);
        await context.close();
      });

      // Firefox takes no isMobile; a touch context there reports a coarse pointer from hasTouch alone.
      const touch = engine === 'firefox' ? { hasTouch: true } : { isMobile: true, hasTouch: true };
      for (const [name, options, query] of [
        ['a touch screen', { viewport: { width: 900, height: 900 }, ...touch }, '(pointer: coarse)'],
        ['a phone-width viewport', { viewport: { width: 375, height: 900 } }, '(max-width: 30rem)'],
      ]) {
        await t.test(`on ${name} rows keep the field's size and padding`, async () => {
          const { page, context } = await load(options);
          assert.equal(await page.evaluate((media) => matchMedia(media).matches, query), true, query);
          for (const [id, height] of [['select-md', 36], ['select-lg', 40]]) {
            const read = await open(page, id);
            assert.equal(read.height, height, `${id} row height`);
            assert.equal(read.padding, read.fieldPadding, `${id} row padding`);
          }
          await context.close();
        });
      }
    } finally {
      await browser.close();
    }
  });
}
