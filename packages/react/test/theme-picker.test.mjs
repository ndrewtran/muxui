import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
// The picker imports the generated themes module, so the tests read the built package.
import { ThemePicker } from '../generated/theme-picker.js';
import { MUXUI_THEME_ACTION_BACKGROUNDS, MUXUI_THEME_PRESETS } from '../generated/themes.mjs';
import { createDom } from './support/dom.mjs';

const h = React.createElement;
const ids = MUXUI_THEME_PRESETS.map(({ id }) => id);

const parse = (element) => new JSDOM(renderToString(element)).window.document;
const radios = (doc = document) => [...doc.querySelectorAll('input[type="radio"]')];
const checked = (doc = document) => radios(doc).filter((radio) => radio.checked).map((radio) => radio.value);
const toggle = (doc = document) => doc.querySelector('.muxui-theme-picker__random');
const pick = (id) => act(async () => radios().find((radio) => radio.value === id).click());
const pressRandom = () => act(async () => toggle().click());

/** Runs `run` against a ThemePicker rendered in a fresh jsdom page. */
async function inPage(props, run) {
  const { restore } = createDom();
  const root = createRoot(document.querySelector('#root'));
  try {
    await act(async () => root.render(h(ThemePicker, props)));
    await run({ root, render: (next) => act(async () => root.render(h(ThemePicker, next))) });
  } finally {
    await act(async () => root.unmount());
    restore();
  }
}

/** Presses `key` on the focused radio, as a keyboard would. */
async function press(key) {
  await act(async () => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

async function focusOn(id) {
  await act(async () => radios().find((radio) => radio.value === id).focus());
}

test('ThemePicker renders one named radio group of every preset', () => {
  const doc = parse(h(ThemePicker));
  const root = doc.querySelector('.muxui-theme-picker');
  const group = root.querySelector('[role="radiogroup"]');
  assert.equal(group.getAttribute('aria-label'), 'Theme');
  assert.ok(group.classList.contains('muxui-theme-picker__presets'));
  assert.deepEqual(radios(doc).map((radio) => radio.value), ids, 'the package order');
  assert.deepEqual(radios(doc).map((radio) => radio.closest('label').textContent), MUXUI_THEME_PRESETS.map(({ name }) => name));
  assert.equal(new Set(MUXUI_THEME_PRESETS.map(({ name }) => name)).size, ids.length, 'no two presets share a name');
  assert.equal(radios(doc).some((radio) => radio.hasAttribute('aria-label')), false, 'each radio is named by its visible label');
  assert.equal(toggle(doc), null, 'no Random toggle without onRandomChange');
  assert.deepEqual(checked(doc), [], 'nothing is selected without a value');
  assert.equal(parse(h(ThemePicker, { 'aria-label': 'Site theme' })).querySelector('[role="radiogroup"]').getAttribute('aria-label'), 'Site theme');
  const labelled = parse(h(ThemePicker, { 'aria-labelledby': 'heading' })).querySelector('[role="radiogroup"]');
  assert.deepEqual([labelled.getAttribute('aria-labelledby'), labelled.getAttribute('aria-label')], ['heading', null]);
});

test('ThemePicker shows Random as a pressed-state toggle after the radio group, in the cell after the last preset', () => {
  const doc = parse(h(ThemePicker, { onRandomChange: () => {}, defaultRandom: true }));
  const random = toggle(doc);
  assert.equal(random.tagName, 'BUTTON');
  assert.equal(random.getAttribute('aria-pressed'), 'true');
  assert.equal(random.textContent, 'Random');
  assert.equal(random.getAttribute('aria-label'), 'Random theme', 'the visible text starts the accessible name');
  assert.equal(random.closest('[role="radiogroup"]'), null, 'Random is outside the radio group');
  assert.equal(random.parentElement, doc.querySelector('.muxui-theme-picker'));
  assert.equal(doc.querySelector('[role="radiogroup"]').compareDocumentPosition(random) & 4, 4, 'Random comes after the presets');
  assert.ok(random.querySelector('.muxui-theme-picker__swatch svg'), 'a shuffle glyph sits where a preset has its colour');
  const rows = Math.ceil(ids.length / 4);
  assert.match(doc.querySelector('[role="radiogroup"]').getAttribute('style'), new RegExp(`grid-row:1 / span ${rows}`, 'u'));
  assert.match(random.getAttribute('style'), new RegExp(`grid-row:${rows};grid-column:${(ids.length % 4) + 1}`, 'u'));
  assert.equal(toggle(parse(h(ThemePicker, { onRandomChange: () => {} }))).getAttribute('aria-pressed'), 'false', 'Random starts off');
  assert.equal(toggle(parse(h(ThemePicker, { onRandomChange: () => {}, random: true, defaultRandom: false }))).getAttribute('aria-pressed'), 'true', 'random wins over defaultRandom');
});

test('ThemePicker carries each preset colour for both schemes on its swatch, with no theme stylesheet', () => {
  const doc = parse(h(ThemePicker));
  const swatches = [...doc.querySelectorAll('.muxui-theme-picker__swatch')];
  assert.equal(swatches.length, ids.length);
  swatches.forEach((swatch, index) => {
    const { light, dark } = MUXUI_THEME_ACTION_BACKGROUNDS[MUXUI_THEME_PRESETS[index].id];
    const style = swatch.getAttribute('style');
    assert.ok(style.includes(`--muxui-theme-picker-swatch-light:${light}`), style);
    assert.ok(style.includes(`--muxui-theme-picker-swatch-dark:${dark}`), style);
    assert.match(light, /^#[0-9a-f]{6}$/u);
    assert.notEqual(light, dark);
  });
});

test('ThemePicker hydrates the server markup without a mismatch', async () => {
  const props = { onRandomChange: () => {}, defaultRandom: true, defaultValue: 'standard-fern' };
  const markup = renderToString(h(ThemePicker, props));
  const { restore } = createDom(`<div id="root">${markup}</div>`);
  let root;
  try {
    const errors = [];
    await act(async () => { root = hydrateRoot(document.querySelector('#root'), h(ThemePicker, props), { onRecoverableError: (error) => errors.push(error) }); });
    assert.deepEqual(errors, []);
    assert.deepEqual(checked(), ['standard-fern']);
    assert.equal(toggle().getAttribute('aria-pressed'), 'true');
  } finally {
    await act(async () => root?.unmount());
    restore();
  }
});

test('an uncontrolled ThemePicker selects what the user picks and reports the theme ID', async () => {
  const changes = [];
  await inPage({ defaultValue: 'standard-harbour', onChange: (value) => changes.push(value) }, async () => {
    assert.deepEqual(checked(), ['standard-harbour']);
    await pick('monochrome-teal');
    assert.deepEqual(checked(), ['monochrome-teal']);
    await pick('monochrome-teal');
    assert.deepEqual(changes, ['monochrome-teal'], 'a press on the selected preset, with Random off, reports nothing');
  });
});

test('a controlled ThemePicker shows the value it is given and leaves the choice to the page', async () => {
  const changes = [];
  await inPage({ value: 'standard-lagoon', onChange: (value) => changes.push(value) }, async ({ render }) => {
    await pick('standard-fern');
    assert.deepEqual(changes, ['standard-fern']);
    assert.deepEqual(checked(), ['standard-lagoon']);
    await render({ value: 'standard-fern' });
    assert.deepEqual(checked(), ['standard-fern']);
  });
});

// The page that uses Random: it rolls `rolled` when Random turns on, as the theme settings block does.
function RandomPage({ rolled, log }) {
  const [value, setValue] = React.useState('standard-harbour');
  const [random, setRandom] = React.useState(false);
  return h(ThemePicker, {
    value,
    random,
    onChange: (id) => { log.push(['change', id]); setValue(id); },
    onRandomChange: (on) => {
      log.push(['random', on]);
      setRandom(on);
      if (on) setValue(rolled);
    },
  });
}

async function withRandomPage(run) {
  const { restore } = createDom();
  const root = createRoot(document.querySelector('#root'));
  const log = [];
  try {
    await act(async () => root.render(h(RandomPage, { rolled: 'monochrome-mauve', log })));
    await run(log);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
}

const pressed = () => toggle().getAttribute('aria-pressed');

test('turning Random on lets the page roll a preset, and picking a preset turns it off', async () => {
  await withRandomPage(async (log) => {
    await pressRandom();
    assert.deepEqual([pressed(), checked()], ['true', ['monochrome-mauve']], 'the ring moves to the rolled preset');
    await pick('standard-fern');
    assert.deepEqual([pressed(), checked()], ['false', ['standard-fern']]);
    assert.deepEqual(log, [['random', true], ['change', 'standard-fern'], ['random', false]]);
  });
});

test('pressing the rolled preset while Random is on keeps it and turns Random off', async () => {
  await withRandomPage(async (log) => {
    await pressRandom();
    await pick('monochrome-mauve');
    assert.deepEqual([pressed(), checked()], ['false', ['monochrome-mauve']]);
    assert.deepEqual(log, [['random', true], ['change', 'monochrome-mauve'], ['random', false]]);
  });
});

test('turning Random on and then off keeps the rolled value', async () => {
  await withRandomPage(async (log) => {
    await pressRandom();
    await pressRandom();
    assert.deepEqual([pressed(), checked()], ['false', ['monochrome-mauve']]);
    assert.deepEqual(log, [['random', true], ['random', false]]);
  });
});

test('an uncontrolled Random toggles itself and reports each change', async () => {
  const changes = [];
  await inPage({ onRandomChange: (on) => changes.push(on), defaultValue: 'standard-fern' }, async () => {
    await pressRandom();
    assert.equal(pressed(), 'true');
    await pressRandom();
    assert.equal(pressed(), 'false');
    await pressRandom();
    await pick('standard-lagoon');
    assert.equal(pressed(), 'false', 'a pick turns Random off');
    assert.deepEqual(changes, [true, false, true, false]);
  });
});

test('ThemePicker selects nothing for an ID no preset has, and keeps the group enterable', async () => {
  const tabStops = () => radios().filter((radio) => radio.tabIndex === 0).length;
  let unselected;
  await inPage({}, async () => { unselected = tabStops(); });
  assert.ok(unselected > 0);
  for (const props of [{ value: 'monochrome-terracotta' }, { defaultValue: 'monochrome-terracotta' }]) {
    await inPage(props, async () => {
      assert.deepEqual(checked(), [], JSON.stringify(props));
      assert.equal(tabStops(), unselected, `${JSON.stringify(props)}: the group keeps its tab stop`);
    });
  }
});

test('Random is never on without onRandomChange, so a press on the selected preset reports nothing', async () => {
  const changes = [];
  await inPage({ value: 'standard-fern', random: true, onChange: (value) => changes.push(value) }, async () => {
    assert.equal(toggle(), null);
    await pick('standard-fern');
  });
  // Random on, then the toggle goes away.
  await inPage({ value: 'standard-fern', random: true, onChange: (value) => changes.push(value), onRandomChange: () => {} }, async ({ render }) => {
    await render({ value: 'standard-fern', random: true, onChange: (value) => changes.push(value) });
    await pick('standard-fern');
  });
  assert.deepEqual(changes, []);
});

test('ThemePicker only reports: it writes nothing to the document, its root, or storage', async () => {
  const before = { html: null, storage: null };
  await inPage({ defaultValue: 'standard-harbour', onRandomChange: () => {} }, async () => {
    before.html = document.documentElement.outerHTML.replace(/<body>[\s\S]*<\/body>/u, '');
    await pick('standard-fern');
    await pressRandom();
    assert.equal(document.documentElement.outerHTML.replace(/<body>[\s\S]*<\/body>/u, ''), before.html);
    assert.equal(document.documentElement.hasAttribute('data-muxui-theme'), false);
    assert.equal(window.localStorage.length, 0);
    assert.equal(document.cookie, '');
  });
});

test('a disabled ThemePicker ignores input, Random included', async () => {
  const changes = [];
  await inPage({ disabled: true, onChange: (value) => changes.push(value), onRandomChange: (on) => changes.push(on) }, async () => {
    assert.equal(radios().every((radio) => radio.disabled), true);
    assert.equal(toggle().disabled, true);
    await act(async () => radios()[1].click());
    await pressRandom();
    assert.deepEqual(changes, []);
    assert.equal(pressed(), 'false');
  });
});

// The presets are rows of four in one grid: the keyboard moves a row at a time.
test('ThemePicker arrow keys move by one and by a row of four', async () => {
  await inPage({ onRandomChange: () => {}, defaultValue: 'standard-harbour' }, async () => {
    await focusOn('standard-harbour');
    await press('ArrowRight');
    assert.deepEqual(checked(), ['standard-lagoon']);
    await press('ArrowDown');
    assert.deepEqual(checked(), ['standard-terracotta'], 'one row down keeps the column');
    await press('ArrowDown');
    assert.deepEqual(checked(), [ids[9]], 'the next row runs on into the Monochrome presets');
    assert.equal(document.activeElement.value, ids[9], 'focus follows the selection');
    await press('ArrowUp');
    assert.deepEqual(checked(), ['standard-terracotta']);
    await press('ArrowLeft');
    assert.deepEqual(checked(), ['standard-wildflower']);
    await press('ArrowLeft');
    assert.deepEqual(checked(), ['standard-violet-dusk'], 'Left moves by one, to the end of the row above');
  });
});

test('ThemePicker arrow keys never reach Random, and stop at the first and last row', async () => {
  await inPage({ onRandomChange: () => {}, defaultValue: 'standard-blueprint' }, async () => {
    await focusOn('standard-blueprint');
    await press('ArrowUp');
    assert.deepEqual(checked(), ['standard-blueprint'], 'nothing is above the first row');
    await focusOn(ids[0]);
    await press('ArrowLeft');
    assert.deepEqual(checked(), [ids.at(-1)], 'Left and Right wrap through the presets only');
    assert.equal(document.activeElement.value, 'monochrome-sienna');
    await press('ArrowRight');
    assert.deepEqual(checked(), [ids[0]], 'Right from the last preset wraps past Random');
    await press('End');
    await press('ArrowDown');
    assert.deepEqual(checked(), [ids.at(-1)], 'nothing is below the last row');
    await press('ArrowUp');
    await press('ArrowRight');
    assert.deepEqual(checked(), [ids.at(-4)], 'the end of the row above');
    await press('ArrowDown');
    assert.deepEqual(checked(), [ids.at(-1)], 'a shorter last row takes its last preset, not Random');
    assert.equal(pressed(), 'false');
  });
});

test('ThemePicker Home and End go to the first and last preset', async () => {
  await inPage({ onRandomChange: () => {}, defaultValue: 'standard-fern' }, async () => {
    await focusOn('standard-fern');
    await press('Home');
    assert.deepEqual(checked(), [ids[0]]);
    await press('End');
    assert.deepEqual(checked(), [ids.at(-1)]);
  });
});
