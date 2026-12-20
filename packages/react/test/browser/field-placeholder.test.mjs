import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { SelectNative } from '../../generated/index.mjs';
import { browserEngines, launchBrowser } from './harness.mjs';
import { documentFor, families, ownColourFamilies, valueFamilies } from './placeholder-contrast-probes.mjs';

// Every field family draws its placeholder italic, and the families on the field placeholder role draw it in neutral 60;
// typed text stays upright. A native Select on its empty choice shows that choice as a placeholder, while its options and
// group labels keep the field text, upright. Server-rendered markup in the default theme, light and dark.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const h = React.createElement;
const months = [
  h('option', { key: 'none', value: '' }, 'Choose one'),
  h('option', { key: 'jan', value: 'jan' }, 'January'),
  h('optgroup', { key: 'later', label: 'Later' }, h('option', { value: 'feb', disabled: true }, 'February')),
];
const nativeSelects = {
  'select-native-empty': h(SelectNative, { label: 'Month', defaultValue: '' }, months),
  'select-native-value': h(SelectNative, { label: 'Month', defaultValue: 'jan' }, months),
};

/** Runs in the page: each shown placeholder's colour and style, and neutral 60 and the field colour where it sits. */
function readPlaceholders() {
  const resolve = (element, value) => {
    const probe = element.parentElement.appendChild(document.createElement('span'));
    probe.style.color = value;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  };
  const rows = [];
  const add = (element, style) => rows.push({
    family: element.closest('[data-family]').dataset.family,
    color: style.color,
    style: style.fontStyle,
    neutral60: resolve(element, 'var(--muxui-semantic-color-neutral-60)'),
  });
  for (const element of document.querySelectorAll('input[placeholder]:placeholder-shown, textarea[placeholder]:placeholder-shown')) {
    if (element.getClientRects().length > 0) add(element, getComputedStyle(element, '::placeholder'));
  }
  for (const element of document.querySelectorAll('[data-muxui-state-placeholder]:not([data-muxui-state-type="literal"]), .muxui-multi-select__value--placeholder, .muxui-token-field__placeholder')) {
    if (element.getClientRects().length > 0 && !element.querySelector('[data-muxui-state-placeholder]') && element.textContent.trim() !== '') add(element, getComputedStyle(element));
  }
  return rows;
}

for (const engine of browserEngines()) {
  test(`Field placeholders are italic and in neutral 60, and an empty native Select reads as one, in ${engine}`, { timeout: 120_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      for (const scheme of ['light', 'dark']) {
        await t.test(`${scheme}: every family's placeholder is italic; the role's families paint neutral 60`, async () => {
          await tab.setContent(documentFor(scheme, { ...families, ...ownColourFamilies }));
          const rows = await tab.evaluate(readPlaceholders);
          assert.deepEqual([...Object.keys(families), ...Object.keys(ownColourFamilies)].filter((family) => !rows.some((row) => row.family === family)), [], 'every family shows a placeholder');
          assert.deepEqual(rows.filter((row) => row.style !== 'italic').map((row) => row.family), []);
          assert.deepEqual(rows.filter((row) => Object.hasOwn(families, row.family) && row.color !== row.neutral60).map((row) => `${row.family}: ${row.color}`), []);
        });

        await t.test(`${scheme}: typed text stays upright`, async () => {
          await tab.setContent(documentFor(scheme, valueFamilies));
          const slanted = await tab.evaluate(() => [...document.querySelectorAll('input, textarea')]
            .filter((element) => element.value !== '' && getComputedStyle(element).fontStyle !== 'normal')
            .map((element) => element.closest('[data-family]').dataset.family));
          assert.deepEqual(slanted, []);
        });

        await t.test(`${scheme}: a native Select on its empty choice shows it as a placeholder; its options keep the field text`, async () => {
          await tab.setContent(documentFor(scheme, nativeSelects));
          const read = await tab.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-family]')].map((wrapper) => {
            const select = wrapper.querySelector('select');
            const style = getComputedStyle(select);
            const paint = (value) => {
              const probe = wrapper.appendChild(document.createElement('span'));
              probe.style.color = value;
              return getComputedStyle(probe).color;
            };
            return [wrapper.dataset.family, {
              select: `${style.color} ${style.fontStyle}`,
              options: [...select.querySelectorAll('option, optgroup')].map((option) => `${getComputedStyle(option).color} ${getComputedStyle(option).fontStyle}`),
              placeholder: paint('var(--muxui-field-placeholder-color)'),
              field: paint('var(--muxui-field-color)'),
            }];
          })));
          const { 'select-native-empty': empty, 'select-native-value': chosen } = read;
          assert.notEqual(empty.placeholder, empty.field);
          assert.equal(empty.select, `${empty.placeholder} italic`);
          assert.deepEqual(empty.options, Array(4).fill(`${empty.field} normal`), 'options, a disabled one and a group label');
          assert.equal(chosen.select, `${chosen.field} normal`);
        });
      }
    } finally {
      await browser.close();
    }
  });
}
