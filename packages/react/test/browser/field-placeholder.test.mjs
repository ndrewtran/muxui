import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { CommandPalette, SelectNative } from '../../generated/index.mjs';
import { browserEngines, launchBrowser } from './harness.mjs';
import { documentFor, families, ownColourFamilies, valueFamilies } from './placeholder-contrast-probes.mjs';

// Every field family draws its placeholder italic, and the families on the field placeholder role draw it in neutral 60;
// the Sidebar's search and CommandPalette keep neutral 70, where neutral 60 falls below 4.5:1. Typed and selected values
// stay upright. A single native Select on its empty choice shows that choice as a placeholder, while its enabled options
// and group labels keep the field text, upright, and a disabled option stays dimmed. Server-rendered markup in the default
// theme, light and dark.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const h = React.createElement;
const months = [
  h('option', { key: 'none', value: '' }, 'Choose one'),
  h('option', { key: 'jan', value: 'jan' }, 'January'),
  h('optgroup', { key: 'later', label: 'Later' }, h('option', { value: 'mar' }, 'March')),
  // Outside the group: an option inherits its group's colour, so in Chromium, which dims a disabled option only when it
  // paints the list, a disabled option in a group reads as the group's field colour.
  h('option', { key: 'feb', value: 'feb', disabled: true }, 'February'),
];
const nativeSelects = {
  'select-native-empty': h(SelectNative, { label: 'Month', defaultValue: '' }, months),
  'select-native-value': h(SelectNative, { label: 'Month', defaultValue: 'jan' }, months),
  'select-native-multiple': h(SelectNative, { label: 'Months', multiple: true, defaultValue: ['', 'jan'] }, months),
};
// Neutral 70 placeholders. The palette's Content renders in place without a Popup.
const neutral70Families = {
  sidebar: ownColourFamilies.sidebar,
  'command-palette': h(CommandPalette.Root, null, h(CommandPalette.Content, null,
    h(CommandPalette.SearchField, null, h(CommandPalette.Input, { 'aria-label': 'Search commands', placeholder: 'Search commands' })))),
};

/** Runs in the page: each shown placeholder's colour and style, and neutral 60 and 70 where it sits. */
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
    neutral70: resolve(element, 'var(--muxui-semantic-color-neutral-70)'),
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

        await t.test(`${scheme}: the Sidebar's search and CommandPalette keep neutral 70, italic`, async () => {
          await tab.setContent(documentFor(scheme, neutral70Families));
          const rows = await tab.evaluate(readPlaceholders);
          assert.deepEqual(rows.map(({ family, color, style }) => `${family} ${color} ${style}`), rows.map(({ family, neutral70 }) => `${family} ${neutral70} italic`));
          assert.deepEqual(rows.map(({ family }) => family), Object.keys(neutral70Families));
        });

        await t.test(`${scheme}: typed and selected values stay upright`, async () => {
          await tab.setContent(documentFor(scheme, valueFamilies));
          const read = await tab.evaluate(() => {
            const filled = [
              ...[...document.querySelectorAll('input, textarea')].filter((element) => element.value !== ''),
              ...[...document.querySelectorAll('.muxui-select__value:not([data-muxui-state-placeholder]), .muxui-multi-select__value--selected, .muxui-date-segment:not([data-muxui-state-placeholder], [data-muxui-state-type="literal"])')]
                .filter((element) => element.textContent.trim() !== ''),
            ];
            return {
              families: [...new Set(filled.map((element) => element.closest('[data-family]').dataset.family))],
              slanted: filled.filter((element) => getComputedStyle(element).fontStyle !== 'normal').map((element) => element.closest('[data-family]').dataset.family),
            };
          });
          assert.ok(['select', 'multi-select', 'date-field'].every((family) => read.families.includes(family)), `values read: ${read.families.join(', ')}`);
          assert.deepEqual(read.slanted, []);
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
          const { 'select-native-empty': empty, 'select-native-value': chosen, 'select-native-multiple': multiple } = read;
          assert.notEqual(empty.placeholder, empty.field);
          assert.equal(empty.select, `${empty.placeholder} italic`);
          // The empty choice, January, the group label and March, then the disabled February.
          const [disabled, ...enabled] = [empty.options.at(-1), ...empty.options.slice(0, -1)];
          assert.deepEqual(enabled, Array(4).fill(`${empty.field} normal`), 'enabled options and the group label');
          assert.match(disabled, / normal$/u);
          assert.notEqual(disabled, `${empty.field} normal`, 'a disabled option stays dimmed');
          assert.equal(chosen.select, `${chosen.field} normal`);
          assert.equal(multiple.select, `${multiple.field} normal`, 'a multiple select with the empty option among its choices is no placeholder');
        });
      }
    } finally {
      await browser.close();
    }
  });
}
