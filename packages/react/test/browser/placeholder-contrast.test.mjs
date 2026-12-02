import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import * as M from '../../generated/index.mjs';
import { MUXUI_THEME_ACTION_BACKGROUNDS } from '../../generated/themes.mjs';
import { compileTokenGraph } from '@muxui/tokens';
import { compileScalePresetTheme } from '@muxui/tokens/authoring';
import source from '../../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { contrastRatio } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

// Enabled placeholder text is text: it reaches 4.5:1 against the field surface it is drawn on, in both schemes of the default theme
// and of every theme preset (WCAG 1.4.3). Disabled fields are exempt and keep their own colours. The fields are server markup: an
// empty field shows its placeholder before hydration, a date or time field its placeholder segments, and a Select or MultiSelect
// its placeholder value. The parts that exist only on the client (a CommandPalette's search row, a TextEditor's document, a
// MultiSelect's search) are rendered on a page of their own. Every family here draws its placeholder in the field placeholder
// role, so putting that role back to a lower step fails each of them; the few placeholders with a colour of their own have a
// test of their own.
const h = React.createElement;
const items = ['Melbourne', 'Sydney'];
const options = [{ id: 'react', label: 'React' }, { id: 'css', label: 'CSS' }];
const families = {
  'text-field': h(M.TextField, { label: 'Name', placeholder: 'Ada Lovelace' }),
  'text-area': h(M.TextArea.Root, null, h(M.TextArea.Label, null, 'Notes'), h(M.TextArea.TextArea, { rows: 3, placeholder: 'Write a note' })),
  input: h(M.Input.Root, null, h(M.Input.Label, null, 'Name'), h(M.Input.Input, { placeholder: 'Ada Lovelace' })),
  'payment-input': h(M.PaymentInput.Root, null, h(M.PaymentInput.Label, null, 'Card number'), h(M.PaymentInput.Group, null, h(M.PaymentInput.Input, { placeholder: '1234 1234 1234 1234' }))),
  'search-field': h(M.SearchField, { label: 'Search', placeholder: 'Search files' }),
  'number-field': h(M.NumberField, { label: 'Quantity', placeholder: 'Any amount' }),
  'color-field': h(M.ColorField, { label: 'Colour', placeholder: '#000000' }),
  'combo-box': h(M.ComboBox, { label: 'City', items, placeholder: 'Choose a city' }),
  autocomplete: h(M.Autocomplete, { label: 'City', items, placeholder: 'Find a city' }),
  select: h(M.Select, { label: 'City', items, placeholder: 'Choose a city' }),
  'multi-select': h(M.MultiSelect.Root, { label: 'Technologies', items: options, placeholder: 'Choose' }, (item) => h(M.MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)),
  'tag-select': h(M.TagSelect.Root, { label: 'Tags', items: options, placeholder: 'Add a tag' }, (item) => item.label),
  'input-tags': h(M.InputTags.Root, { label: 'Technologies', placeholder: 'Add a tag' }),
  'date-field': h(M.DateField, { label: 'Birthday' }),
  'time-field': h(M.TimeField, { label: 'Start time' }),
  'date-picker': h(M.DatePicker, { label: 'Due date' }),
  'date-range-picker': h(M.DateRangePicker, { label: 'Stay' }),
  sidebar: h('div', { style: { width: '16rem' } }, h(M.Sidebar.Root, { 'aria-label': 'Workspace' }, h(M.Sidebar.Header, null, h(M.Sidebar.Search)))),
};

// Placeholders that keep a colour of their own, not the field placeholder role: only their ratio is held. The TextEditor's
// selection bar field is held to its own colour and contrast in text-editor-selection-actions.test.mjs.
const ownColourFamilies = {
  'prompt-composer': h(M.PromptComposer, { inputProps: { placeholder: 'Ask anything' } }),
  'token-field': h(M.TokenField, { label: 'Tags', placeholder: 'Add a tag' }),
};

// Every family with an entered or selected value, for the value's contrast inside presets. The Sidebar's search takes its
// value in the page, since it forwards no default value.
const valueItems = [{ id: 'melbourne', label: 'Melbourne' }, { id: 'sydney', label: 'Sydney' }];
const valueFamilies = {
  'text-field': h(M.TextField, { label: 'Name', defaultValue: 'Ada Lovelace' }),
  'text-area': h(M.TextArea.Root, { defaultValue: 'A note' }, h(M.TextArea.Label, null, 'Notes'), h(M.TextArea.TextArea, { rows: 3 })),
  input: h(M.Input.Root, { defaultValue: 'Ada Lovelace' }, h(M.Input.Label, null, 'Name'), h(M.Input.Input)),
  'payment-input': h(M.PaymentInput.Root, { defaultValue: '4242 4242 4242 4242' }, h(M.PaymentInput.Label, null, 'Card number'), h(M.PaymentInput.Group, null, h(M.PaymentInput.Input))),
  'search-field': h(M.SearchField, { label: 'Search', defaultValue: 'Report' }),
  'number-field': h(M.NumberField, { label: 'Quantity', defaultValue: 42 }),
  'color-field': h(M.ColorField, { label: 'Colour', defaultValue: '#336699' }),
  'combo-box': h(M.ComboBox, { label: 'City', items, defaultValue: 'Sydney' }),
  autocomplete: h(M.Autocomplete, { label: 'City', items, defaultValue: 'Syd' }),
  select: h(M.Select, { label: 'City', items: valueItems, defaultValue: 'sydney' }),
  'multi-select': h(M.MultiSelect.Root, { label: 'Technologies', items: options, defaultSelectedKeys: new Set(['react']) }, (item) => h(M.MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)),
  'tag-select': h(M.TagSelect.Root, { label: 'Tags', items: options, defaultSelectedKeys: new Set(['react']) }, (item) => item.label),
  'token-field': h(M.TokenField, { label: 'Tags', defaultValue: ['alpha'] }),
  'input-tags': h(M.InputTags.Root, { label: 'Technologies', defaultValue: ['React'] }),
  'date-field': h(M.DateField, { label: 'Birthday', defaultValue: '2026-08-26' }),
  'time-field': h(M.TimeField, { label: 'Start time', defaultValue: '09:30' }),
  'date-picker': h(M.DatePicker, { label: 'Due date', defaultValue: '2026-08-26' }),
  'date-range-picker': h(M.DateRangePicker, { label: 'Stay', defaultValue: { start: '2026-08-26', end: '2026-09-01' } }),
  sidebar: h('div', { style: { width: '16rem' } }, h(M.Sidebar.Root, { 'aria-label': 'Workspace' }, h(M.Sidebar.Header, null, h(M.Sidebar.Search)))),
  'prompt-composer': h(M.PromptComposer, { defaultValue: 'Summarise the thread' }),
};
// The value families named only for assistive technology, with no visible label.
const unlabelled = new Set(['sidebar', 'prompt-composer']);

// Disabled placeholders are exempt from the contrast rule and keep the colour they had before it: the role each family drew a
// disabled placeholder in, per scheme. The disabled treatment's opacity is declared elsewhere and comes on top of that colour.
const disabledFamilies = {
  'text-field': h(M.TextField, { label: 'Name', placeholder: 'Ada Lovelace', disabled: true }),
  'text-area': h(M.TextArea.Root, { disabled: true }, h(M.TextArea.Label, null, 'Notes'), h(M.TextArea.TextArea, { rows: 3, placeholder: 'Write a note' })),
  input: h(M.Input.Root, { disabled: true }, h(M.Input.Label, null, 'Name'), h(M.Input.Input, { placeholder: 'Ada Lovelace' })),
  'payment-input': h(M.PaymentInput.Root, { disabled: true }, h(M.PaymentInput.Label, null, 'Card number'), h(M.PaymentInput.Group, null, h(M.PaymentInput.Input, { placeholder: '1234 1234 1234 1234' }))),
  'search-field': h(M.SearchField, { label: 'Search', placeholder: 'Search files', disabled: true }),
  'number-field': h(M.NumberField, { label: 'Quantity', placeholder: 'Any amount', disabled: true }),
  'color-field': h(M.ColorField, { label: 'Colour', placeholder: '#000000', disabled: true }),
  'combo-box': h(M.ComboBox, { label: 'City', items, placeholder: 'Choose a city', disabled: true }),
  autocomplete: h(M.Autocomplete, { label: 'City', items, placeholder: 'Find a city', disabled: true }),
  select: h(M.Select, { label: 'City', items, placeholder: 'Choose a city', disabled: true }),
  'multi-select': h(M.MultiSelect.Root, { label: 'Technologies', items: options, placeholder: 'Choose', disabled: true }, (item) => h(M.MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)),
  'tag-select': h(M.TagSelect.Root, { label: 'Tags', items: options, placeholder: 'Add a tag', disabled: true }, (item) => item.label),
  'input-tags': h(M.InputTags.Root, { label: 'Technologies', placeholder: 'Add a tag', disabled: true }),
  'date-field': h(M.DateField, { label: 'Birthday', disabled: true }),
  'time-field': h(M.TimeField, { label: 'Start time', disabled: true }),
  'date-picker': h(M.DatePicker, { label: 'Due date', disabled: true }),
  'date-range-picker': h(M.DateRangePicker, { label: 'Stay', disabled: true }),
  // The Sidebar's search is disabled only by a disabled fieldset around it.
  sidebar: h('fieldset', { disabled: true, style: { width: '16rem' } }, h(M.Sidebar.Root, { 'aria-label': 'Workspace' }, h(M.Sidebar.Header, null, h(M.Sidebar.Search)))),
};
const neutral50 = 'semantic.color.neutral-50';
const fixed60 = 'semantic.color.neutral-default-60';
const disabledRoles = {
  'number-field': { light: 'semantic.content.muted', dark: fixed60 },
  'color-field': { light: fixed60, dark: fixed60 },
  'multi-select': { light: 'semantic.color.neutral-60', dark: 'semantic.color.neutral-60' },
  sidebar: { light: 'semantic.color.neutral-70', dark: 'semantic.color.neutral-40' },
  ...Object.fromEntries(['date-field', 'time-field', 'date-picker', 'date-range-picker'].map((family) => [family, { light: fixed60, dark: fixed60 }])),
};
const disabledRole = (family, scheme) => disabledRoles[family]?.[scheme] ?? neutral50;
/**
 * The colour a disabled placeholder must paint, compiled from the token source rather than read from the page: the family's role
 * in `scheme`, from `preset` (an ID such as `standard-lagoon`) or, without one, from the default theme.
 */
const compiledTokens = new Map();
function disabledColour(family, scheme, preset) {
  const key = `${preset} ${scheme}`;
  if (!compiledTokens.has(key)) {
    const [collection, ...name] = preset?.split('-') ?? [];
    compiledTokens.set(key, preset
      ? compileScalePresetTheme({ source, collection, presetId: name.join('-'), modes: { colorScheme: scheme, contrast: 'standard' } }).compiled.tokens
      : compileTokenGraph(source, { modes: { colorScheme: scheme } }).tokens);
  }
  const hex = compiledTokens.get(key)[disabledRole(family, scheme)].value;
  const [r, g, b] = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  return { r, g, b };
}

const [stylesheet, themes] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));
/** Each family's server markup in a wrapper that names it, `prefix|family` when a prefix names its scope. */
const markup = (set, prefix = '') => Object.entries(set).map(([family, element]) => `<div data-family="${prefix}${family}" style="padding:8px">${renderToString(element)}</div>`).join('');
const disabledDocument = (scheme) => `<!doctype html><html data-muxui-color-scheme="${scheme}"><head><meta charset="utf-8"><style>${stylesheet}</style></head>`
  + `<body style="margin:0;background:var(--muxui-semantic-surface-canvas)">${markup(disabledFamilies)}</body></html>`;
const documentFor = (scheme, set = families) => `<!doctype html><html data-muxui-color-scheme="${scheme}"><head><meta charset="utf-8"><style>${stylesheet}</style></head>`
  + `<body style="margin:0;background:var(--muxui-semantic-surface-canvas)">${markup(set)}</body></html>`;

/**
 * Runs in the page: each placeholder's colour and the surface below it, both composited through a canvas so every engine resolves
 * colour functions the same way. The surface is every background from the root down to the field, over white; the placeholder adds
 * its colour at its own opacity. A native placeholder is read from `::placeholder`, a placeholder value, segment or token-field prompt from itself.
 * `values` reads entered and selected values and field labels too, `parts` the elements it names (an icon, held to 3:1), and
 * `within` limits the reading to one element.
 */
function placeholders({ values = false, parts, within } = {}) {
  const scope = within ? document.querySelector(within) : document;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const paint = (layers) => {
    context.clearRect(0, 0, 1, 1);
    context.globalAlpha = 1;
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1, 1);
    for (const { color, opacity = 1 } of layers) {
      context.globalAlpha = opacity;
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  const surfaces = (element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) layers.unshift({ color: getComputedStyle(node).backgroundColor });
    return layers;
  };
  const rows = [];
  const add = (element, style, own, kind = own === undefined ? 'value' : 'placeholder') => {
    const ground = surfaces(element);
    rows.push({
      // A portaled popup is outside every [data-family] wrapper; its page names the family on the body.
      family: (element.closest('[data-family]') ?? document.body).dataset.family,
      part: [...element.classList].find((name) => name.startsWith('muxui-')) ?? element.localName,
      own,
      kind,
      color: style.color,
      text: paint([...ground, { color: style.color, opacity: Number(style.opacity) }]),
      // The colour itself, and the field placeholder role where the element sits, to tell whether it follows the role.
      painted: paint([{ color: style.color }]),
      role: paint([{ color: getComputedStyle(element).getPropertyValue('--muxui-semantic-field-placeholder') }]),
      ground: paint(ground),
    });
  };
  for (const element of scope.querySelectorAll('input[placeholder]:placeholder-shown, textarea[placeholder]:placeholder-shown')) {
    if (element.getClientRects().length === 0) continue;
    add(element, getComputedStyle(element, '::placeholder'), getComputedStyle(element).color);
  }
  for (const element of scope.querySelectorAll('.ProseMirror p.is-editor-empty:first-child')) add(element, getComputedStyle(element, '::before'), null);
  // Only what is shown counts: an element hidden by display, visibility or a transparent ancestor is left out, so a value that
  // disappears is missing rather than measured. A date field's native input is hidden from assistive technology and left out.
  const seen = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const shown = (element) => seen(element) && !element.closest('[aria-hidden="true"]');
  if (values) {
    // An entered value, read the same way: a text control's own value, a filled date or time segment, a selected value or tag.
    for (const element of scope.querySelectorAll('input, textarea')) {
      if (element.value !== '' && shown(element)) add(element, getComputedStyle(element), undefined);
    }
    for (const element of scope.querySelectorAll([
      '.muxui-date-segment:not([data-muxui-state-placeholder], [data-muxui-state-type="literal"])',
      '.muxui-select__value:not([data-muxui-state-placeholder])',
      '.muxui-multi-select__value--selected',
      '.muxui-tag-select__tag-text',
      '.muxui-input-tags__tag',
      '.muxui-token-field__token',
    ].join(', '))) {
      if (element.textContent.trim() !== '' && shown(element)) add(element, getComputedStyle(element), undefined);
    }
    // Each family's visible label.
    for (const element of scope.querySelectorAll([
      '.muxui-field-label',
      '.muxui-text-area__label',
      '.muxui-input__label',
      '.muxui-payment-input__label',
      '.muxui-multi-select__label',
      '.muxui-tag-select__label',
      '.muxui-input-tags__label',
    ].join(', '))) {
      if (element.textContent.trim() !== '' && shown(element)) add(element, getComputedStyle(element), undefined, 'label');
    }
  }
  // A part is decorative, so it may be hidden from assistive technology, but it is still seen.
  if (parts) for (const element of scope.querySelectorAll(parts)) if (seen(element)) add(element, getComputedStyle(element), undefined, 'part');
  for (const element of scope.querySelectorAll('[data-muxui-state-placeholder]:not([data-muxui-state-type="literal"]), .muxui-multi-select__value--placeholder, .muxui-token-field__placeholder')) {
    if (element.getClientRects().length === 0 || element.querySelector('[data-muxui-state-placeholder]') || element.textContent.trim() === '') continue;
    add(element, getComputedStyle(element), null);
  }
  return rows;
}

// Every shipped theme preset, read from the generated theme stylesheet.
const presets = [...new Set([...themes.matchAll(/\[data-muxui-theme='([a-z-]+)'\]/gu)].map(([, id]) => id))];
// Every preset four ways, scheme and contrast named on its scope; dark again with the scope transparent over the dark page; and
// without a scheme of its own under a dark and under a light scheme, painted and transparent, where it follows that scheme. An
// unknown preset ID, and a known one without themes.css, match no preset declarations and inherit the scope around them. Each
// scope names the scheme in force, and the compiled preset whose palette must be in force there (none where the page's is).
const canvas = 'var(--muxui-semantic-surface-canvas)';
const inherited = (name, attributes, preset) => ['dark', 'light'].flatMap((under) => [true, false].map((painted) => ({
  name: `${name} under ${under}${painted ? '' : ' transparent'}`, attributes, preset, scheme: under, under, painted, nested: true,
})));
const presetScopes = presets.flatMap((preset) => [
  ...['light', 'dark'].flatMap((scheme) => ['standard', 'more'].map((contrast) => ({
    name: `${preset} ${scheme} ${contrast}`,
    attributes: `data-muxui-theme="${preset}" data-muxui-color-scheme="${scheme}"${contrast === 'more' ? ' data-muxui-contrast="more"' : ''}`,
    preset, scheme, under: 'dark', painted: true,
  }))),
  ...['standard', 'more'].map((contrast) => ({
    name: `${preset} dark ${contrast} transparent`,
    attributes: `data-muxui-theme="${preset}" data-muxui-color-scheme="dark"${contrast === 'more' ? ' data-muxui-contrast="more"' : ''}`,
    preset, scheme: 'dark', under: 'dark', painted: false,
  })),
  ...inherited(preset, `data-muxui-theme="${preset}"`, preset),
]);
// The documents a preset check reads: every preset and an unknown ID with themes.css, and one preset without it.
const presetFixtures = [
  { themes: true, scopes: [...presetScopes, ...inherited('unknown preset', 'data-muxui-theme="no-such-preset"', null)] },
  { themes: false, scopes: inherited('standard-lagoon without themes.css', 'data-muxui-theme="standard-lagoon"', null) },
];
const section = ({ name, attributes, under, painted }, set) => {
  const scope = `<section ${attributes} data-scope="${name}"${painted ? ` style="background:${canvas}"` : ''}>${markup(set, `${name}|`)}</section>`;
  return under === 'light' ? `<div data-muxui-color-scheme="light" style="background:${canvas}">${scope}</div>` : scope;
};
const presetDocument = (set, { scopes, themes: withThemes }) => `<!doctype html><html data-muxui-color-scheme="dark"><head><meta charset="utf-8"><style>${stylesheet}</style>${withThemes ? `<style>${themes}</style>` : ''}</head>`
  + `<body style="margin:0;background:${canvas}">${scopes.map((scope) => section(scope, set)).join('')}</body></html>`;

/** Runs in the page: each scope's action background, its parent's, and the compiled one it expects, as the colours they paint. */
function palettes(scopes) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(',');
  };
  const role = (element) => paint(getComputedStyle(element).getPropertyValue('--muxui-semantic-action-background'));
  return scopes.map(({ name, selector, expected }) => {
    const element = document.querySelector(selector ?? `[data-scope="${name}"]`);
    return { name, actual: role(element), around: role(element.parentElement), expected: expected && paint(expected) };
  });
}

/** The palette in force in each scope is the compiled preset's for its scheme, or the one around it where no preset applies. */
async function assertPalettes(tab, scopes) {
  const expected = scopes.map((scope) => ({ ...scope, expected: scope.preset && MUXUI_THEME_ACTION_BACKGROUNDS[scope.preset][scope.scheme] }));
  const wrong = (await tab.evaluate(palettes, expected)).filter(({ actual, around, expected: want }) => actual !== (want ?? around));
  assert.deepEqual(wrong, [], 'each scope draws the palette in force there');
}

/** Splits a row's `scope|family` label. */
const scoped = (row) => {
  const [scope, family] = row.family.split('|');
  return { ...row, scope, family };
};

/** The rows of `rows` below `minimum` (4.5:1 for text), labelled for the failure list. */
const below = (rows, label, minimum = 4.5) => rows.flatMap(({ family, part, kind, text, ground }) => {
  const ratio = contrastRatio(text, ground);
  return ratio < minimum ? [`${label} ${family} ${part}${kind === 'placeholder' ? '' : ` ${kind}`}: ${ratio.toFixed(2)}`] : [];
});

// The client-rendered parts. A translucent CommandPalette shows the page through its search row, so it is measured over the
// darkest and the lightest page a backdrop can show (a blur of one colour is that colour) as well as over the canvas, and over
// black and white once more in every preset, in each scheme and contrast.
const clientCases = [
  { family: 'command-palette', ready: '.muxui-command-palette__input', value: 'Open settings' },
  { family: 'command-palette-translucent', backdrops: ['canvas', 'black', 'white'], ready: '.muxui-command-palette__input', value: 'Open settings', presets: true },
  { family: 'text-editor', ready: '.ProseMirror p.is-editor-empty' },
  { family: 'multi-select-search', open: '.muxui-multi-select__trigger', ready: '.muxui-multi-select__search-input' },
];
const clientEntries = ['src/supplemental/command-palette.ts', 'src/text-editor/index.ts', 'src/supplemental/multi-select.ts'];
const clientEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';
import { MultiSelect } from '/src/supplemental/multi-select.ts';
import { TextEditor } from '/src/text-editor/index.ts';

const h = React.createElement;
const family = new URLSearchParams(location.search).get('family');
document.body.dataset.family = family;
const palette = (translucent) => h(CommandPalette.Root, { defaultOpen: true },
  h(CommandPalette.Trigger, null, 'Commands'),
  h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { translucent, 'aria-label': 'Commands' },
    h(CommandPalette.Content, null,
      h(CommandPalette.SearchField, null, h(CommandPalette.Input, { 'aria-label': 'Search commands', placeholder: 'Search commands' })),
      h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'settings', title: 'Open settings', textValue: 'Open settings' }))))));
const parts = {
  'command-palette': () => palette(false),
  'command-palette-translucent': () => palette(true),
  'text-editor': () => h(TextEditor, { label: 'Note', placeholder: 'Write a note', toolbar: false }),
  'multi-select-search': () => h(MultiSelect.Root, { label: 'Technologies', items: [{ id: 'react', label: 'React' }] }, (item) => h(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)),
};
createRoot(document.getElementById('root')).render(parts[family]());
`;
const backdrops = { canvas: 'var(--muxui-semantic-surface-canvas)', black: '#000', white: '#fff' };
const clientPage = (url) => pageShell({
  attributes: `lang="en" data-muxui-color-scheme="${url.searchParams.get('scheme')}"`,
  head: '<link rel="stylesheet" href="/generated/styles.css"><link rel="stylesheet" href="/generated/themes.css">',
  bodyAttributes: `style="margin:24px;background:${backdrops[url.searchParams.get('backdrop')]}"`,
  body: '<div id="root"></div>',
  entry: '/placeholders-entry.mjs',
});

/** Reads each row's colours where the browser resolved them; `painted` must equal `want` channel for channel. */
const same = (left, right) => left.r === right.r && left.g === right.g && left.b === right.b;

for (const engine of browserEngines()) {
  test(`Enabled placeholder text reaches 4.5:1 on its field surface in both schemes in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const shortfalls = [];
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(families).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every family shows a placeholder`);
        // A native placeholder read back as the field's own colour would mean the engine ignored the pseudo-element.
        assert.deepEqual(rows.filter((row) => row.own !== null && row.own === row.color).map((row) => row.family), [], `${scheme}: placeholder colours are read from ::placeholder`);
        shortfalls.push(...below(rows, scheme));
      }
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });

  test(`Placeholders with a colour of their own reach 4.5:1 on their field surface in both schemes in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const shortfalls = [];
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme, ownColourFamilies));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(ownColourFamilies).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every family shows a placeholder`);
        shortfalls.push(...below(rows, scheme));
      }
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });

  test(`Disabled placeholders keep the colour each family drew them in before in both schemes and in presets in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const changed = [];
      const compare = (rows, scheme, preset, label) => {
        for (const { family, part, painted } of rows) {
          const want = disabledColour(family, scheme, preset);
          if (!same(painted, want)) changed.push(`${label} ${family} ${part}: ${JSON.stringify(painted)}, wants ${JSON.stringify(want)}`);
        }
      };
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(disabledDocument(scheme));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(disabledFamilies).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every disabled family shows a placeholder`);
        compare(rows, scheme, null, scheme);
      }
      // A preset without a scheme of its own follows the scheme around it, so its disabled placeholders take that scheme's roles
      // from the preset: under a dark page the dark preset's neutral step 50, step 60 for MultiSelect, fixed step 60 for
      // ColorField, NumberField and the date and time fields, and step 40 for the Sidebar search. An unknown ID, or a preset
      // without themes.css, takes the default theme's.
      for (const fixture of presetFixtures) {
        const nested = fixture.scopes.filter((scope) => scope.nested);
        await tab.setContent(presetDocument(disabledFamilies, { ...fixture, scopes: nested }));
        await assertPalettes(tab, nested);
        const rows = (await tab.evaluate(placeholders)).map(scoped);
        assert.deepEqual(nested.filter(({ name }) => !Object.keys(disabledFamilies).every((family) => rows.some((row) => row.scope === name && row.family === family))).map(({ name }) => name), [], 'every scope shows every disabled family');
        for (const { name, scheme, preset } of nested) compare(rows.filter((row) => row.scope === name), scheme, preset, name);
      }
      assert.deepEqual([...new Set(changed)], []);
    } finally {
      await browser.close();
    }
  });

  test(`Placeholders follow every theme preset's role and reach 4.5:1 in each scheme and contrast in ${engine}`, { timeout: 180_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      assert.equal(presets.length, 15, 'the shipped presets are found');
      const strays = [];
      const shortfalls = [];
      for (const fixture of presetFixtures) {
        await tab.setContent(presetDocument({ ...families, ...ownColourFamilies }, fixture));
        await assertPalettes(tab, fixture.scopes);
        const rows = (await tab.evaluate(placeholders)).map(scoped);
        assert.deepEqual(fixture.scopes.flatMap(({ name }) => [...Object.keys(families), ...Object.keys(ownColourFamilies)].filter((family) => !rows.some((row) => row.scope === name && row.family === family)).map((family) => `${name} ${family}`)), [], 'every scope shows every placeholder');
        // PromptComposer and TokenField keep colours of their own, so only their ratio is held.
        strays.push(...rows.filter((row) => !Object.hasOwn(ownColourFamilies, row.family) && !same(row.painted, row.role)).map((row) => `${row.scope} ${row.family} ${row.part}`));
        shortfalls.push(...rows.flatMap((row) => below([row], row.scope)));
      }
      assert.deepEqual([...new Set(strays)], [], 'each placeholder takes the field placeholder role of its scope');
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });

  test(`Entered and selected values reach 4.5:1 in every theme preset in each scheme and contrast in ${engine}`, { timeout: 300_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const shortfalls = [];
      for (const fixture of presetFixtures) {
        await tab.setContent(presetDocument(valueFamilies, fixture));
        await assertPalettes(tab, fixture.scopes);
        await tab.evaluate(() => {
          for (const input of document.querySelectorAll('.muxui-sidebar__search-input')) input.value = 'Docs';
        });
        const rows = (await tab.evaluate(placeholders, { values: true })).filter((row) => row.kind !== 'placeholder').map(scoped);
        // A visible value and a visible label of its own, each, in every family and scope.
        const missing = fixture.scopes.flatMap(({ name }) => Object.keys(valueFamilies).flatMap((family) => ['value', ...(unlabelled.has(family) ? [] : ['label'])]
          .filter((kind) => !rows.some((row) => row.scope === name && row.family === family && row.kind === kind)).map((kind) => `${name} ${family} ${kind}`)));
        assert.deepEqual(missing, [], 'every scope shows every value and label');
        shortfalls.push(...rows.flatMap((row) => below([row], row.scope)));
        // A selected Select value, and its arrow at 3:1, on a hovered and on a keyboard-focused trigger, where the trigger takes
        // another surface, in each scope.
        for (const { name } of fixture.scopes) {
          const trigger = tab.locator(`[data-family="${name}|select"] .muxui-select__trigger`);
          const read = async (state) => {
            const read = await tab.evaluate(placeholders, { values: true, parts: '.muxui-select__arrow', within: `[data-family="${name}|select"]` });
            const selected = read.filter((row) => row.part === 'muxui-select__value');
            const arrows = read.filter((row) => row.kind === 'part');
            assert.equal(selected.length, 1, `${name}: the ${state} Select shows its value`);
            assert.equal(arrows.length, 1, `${name}: the ${state} Select shows its arrow`);
            shortfalls.push(...below(selected, `${name} ${state}`), ...below(arrows, `${name} ${state}`, 3));
          };
          await trigger.hover();
          await read('hovered');
          await tab.mouse.move(0, 0);
          await tab.keyboard.press('Shift');
          await trigger.focus();
          assert.ok(await trigger.evaluate((element) => element.matches(':focus-visible')), `${name}: the Select trigger shows keyboard focus`);
          await read('focused');
          await trigger.blur();
        }
      }
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });

  test(`The placeholders of client-rendered parts reach 4.5:1 on their surface in both schemes in ${engine}`, { timeout: 300_000 }, async () => {
    const { url, close } = await startServer({ entries: clientEntries, pages: { '/placeholders.html': clientPage }, modules: { '/placeholders-entry.mjs': clientEntry } });
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 900, height: 700 } });
      const shortfalls = [];
      const seen = [];
      // Measures the placeholder, or the typed value where `value` is set, in the default theme and then, for a part that asks
      // for it, in each preset in each contrast, named on the root.
      // Measures the placeholder, or the typed value where `values` is set, in the default theme and then, for a part that asks
      // for it, in each preset: named on the root in each contrast, and on <body> without a scheme of its own, where it follows
      // the root's, with the backdrop painted on <body> and on the root. The popup portals into <body>, inside the preset.
      const measure = async ({ family, presets: inPresets }, scheme, label, values = false) => {
        const scopes = [{ name: '' }];
        if (inPresets) {
          scopes.push(...presets.flatMap((theme) => [
            ...['standard', 'more'].map((contrast) => ({ name: ` ${theme} ${contrast}`, theme, contrast, on: 'root' })),
            ...['body', 'root'].map((paint) => ({ name: ` ${theme} on body, backdrop on ${paint}`, theme, on: 'body', paint })),
          ]));
        }
        for (const { name, theme, contrast, on, paint } of scopes) {
          await tab.evaluate(({ theme, contrast, on, paint }) => {
            const { documentElement: root, body } = document;
            window.backdrop ??= body.style.background;
            for (const element of [root, body]) {
              delete element.dataset.muxuiTheme;
              delete element.dataset.muxuiContrast;
              element.style.background = '';
            }
            (paint === 'root' ? root : body).style.background = window.backdrop;
            if (theme) (on === 'body' ? body : root).dataset.muxuiTheme = theme;
            if (contrast === 'more') root.dataset.muxuiContrast = contrast;
          }, { theme, contrast, on, paint });
          await awaitFontsAndFrames(tab);
          if (theme) await assertPalettes(tab, [{ name, selector: '.muxui-command-palette__popup', preset: theme, scheme }]);
          const rows = (await tab.evaluate(placeholders, { values })).filter((row) => (row.kind === 'value') === values);
          assert.ok(rows.length > 0, `${label}${name}: ${family} shows its ${values ? 'value' : 'placeholder'}`);
          shortfalls.push(...below(rows, `${label}${name}${values ? ' value' : ''}`));
        }
      };
      for (const scheme of ['light', 'dark']) {
        for (const clientCase of clientCases) {
          const { family, backdrops = ['canvas'], open, ready, value } = clientCase;
          for (const backdrop of backdrops) {
            await tab.goto(`${url}/placeholders.html?family=${family}&scheme=${scheme}&backdrop=${backdrop}`, { waitUntil: 'load' });
            await tab.locator(open ?? ready).first().waitFor();
            if (open) await tab.locator(open).first().click();
            await tab.locator(ready).first().waitFor();
            await awaitFontsAndFrames(tab);
            const label = `${scheme} over ${backdrop}`;
            // The canvas follows the preset, so only the black and white pages are measured in presets.
            const where = { ...clientCase, presets: clientCase.presets && backdrop !== 'canvas' };
            await measure(where, scheme, label);
            seen.push(family);
            if (value) {
              // The typed value in the same row, over the same backdrop, stays readable too.
              await tab.locator(ready).first().fill(value);
              await measure(where, scheme, label, true);
            }
          }
        }
      }
      assert.deepEqual(clientCases.map(({ family }) => family).filter((family) => !seen.includes(family)), []);
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
      await close();
    }
  });
}
