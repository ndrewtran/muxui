import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Calendar } from '../src/calendar.ts';
import { NumberField } from '../src/fields.ts';
import { MUXUI_DEFAULT_LABELS } from '../src/mux-labels.ts';
import { MuxProvider } from '../src/mux-provider.ts';
import { Banner } from '../src/supplemental/banner.ts';
import { ColorModePicker } from '../src/supplemental/color-mode-picker.ts';
import { createDom } from './support/dom.mjs';

const h = React.createElement;
const sourceRoot = resolve(import.meta.dirname, '../src');
const parse = (element) => new JSDOM(renderToString(element)).window.document;
const named = (doc, selector) => doc.querySelector(selector)?.getAttribute('aria-label');

const moduleEnvironment = createDom('<div id="root"></div>', { layoutStubs: true });
const { Dialog } = await import('../src/overlays.ts');
moduleEnvironment.restore();

// test/mux-labels-markers.test.mjs renders the components with every label replaced. This cheaper check reads the
// sources for a name or text written as a literal: an English accessible name, placeholder, title, alt or Tooltip content.
test('no component source writes a label of its own as a literal: each one reads MuxLabels', () => {
  const generator = /^(?:generate|publish-guard|r1-contracts|runtime-sources|renderer-descriptor|assistive-technology|button-fixture|flat-modules|supplemental-mapping)\.mjs$/u;
  const sources = readdirSync(sourceRoot, { recursive: true })
    .filter((file) => /\.(?:ts|mjs)$/u.test(file) && !file.endsWith('.d.mts') && !file.endsWith('mux-labels.ts') && !generator.test(file));
  // The key, then a literal right after the colon or after a ?, : or ?? in the value. A template literal counts when text,
  // not a substitution, starts it.
  const literal = /(?:['"]aria-label['"]|\bplaceholder|\btitle|\bcontent|\balt):(?:[^,;{}\n]*?[?:])?\s*(['"`])(?:\$\{[^}]*\}\s*)*[A-Za-z]/u;
  const found = sources.flatMap((file) => readFileSync(resolve(sourceRoot, file), 'utf8').split('\n')
    .flatMap((line, index) => (!/^\s*(?:\/\/|\*)/u.test(line) && literal.test(line) ? [`${file}:${index + 1}`] : [])));
  assert.deepEqual(found, []);
  for (const line of ["{ 'aria-label': 'Close' }", "'aria-label': props['aria-label'] ?? \"Close\"", "placeholder: x ? 'A' : 'B'", 'title: `Remove ${name}`', "content: 'Copied'"]) {
    assert.match(line, literal, line);
  }
});

test('the default labels are frozen English strings, and functions build whole phrases from the values they embed', () => {
  assert.ok(Object.isFrozen(MUXUI_DEFAULT_LABELS));
  assert.equal(MUXUI_DEFAULT_LABELS.dialogClose, 'Close dialog');
  assert.equal(MUXUI_DEFAULT_LABELS.multiSelectSelectedCount(3), '3 selected');
  assert.equal(MUXUI_DEFAULT_LABELS.multiSelectStatus({ required: true, invalid: true }), 'Required, Invalid');
  assert.equal(MUXUI_DEFAULT_LABELS.dataDiffTotals({ removals: 1, additions: 2, updates: 0 }), '1 removal · 2 additions');
  assert.equal(MUXUI_DEFAULT_LABELS.dataDiffTotals({ removals: 0, additions: 0, updates: 0 }), 'No changes selected');
  assert.equal(MUXUI_DEFAULT_LABELS.activityAnnouncement({ label: 'Build' }), 'Build: No activity.');
});

test('Calendar takes its month buttons from MuxProvider labels', () => {
  const doc = parse(h(MuxProvider, { labels: { dialogClose: 'Schließen', calendarNextMonth: 'Nächster Monat' } }, h(Calendar, { 'aria-label': 'Termin' })));
  assert.equal(named(doc, '.muxui-calendar__next'), 'Nächster Monat');
  // A key the provider leaves out keeps its English default.
  assert.equal(named(doc, '.muxui-calendar__previous'), 'Previous month');
});

test('Dialog, in both presentations, takes its close button name from MuxProvider labels', async () => {
  for (const presentation of ['center', 'sheet']) {
    const env = createDom('<div id="root"></div>', { layoutStubs: true });
    const root = createRoot(document.querySelector('#root'));
    try {
      await act(async () => root.render(h(MuxProvider, { labels: { dialogClose: 'Schließen', calendarNextMonth: 'Nächster Monat' } },
        h(Dialog, { title: 'Filter', defaultOpen: true, presentation }, 'Inhalt'))));
      assert.equal(named(document.body, '.muxui-dialog__close'), 'Schließen', presentation);
    } finally {
      await act(async () => root.unmount());
      env.restore();
    }
  }
});

test('a label prop on the instance wins over MuxProvider labels', () => {
  const labels = { bannerDismiss: 'Hinweis schließen', colorModePickerName: 'Farbmodus' };
  const doc = parse(h(MuxProvider, { labels },
    h(Banner, { dismissible: true, dismissLabel: 'Ausblenden' }, 'Gespeichert'),
    h(Banner, { dismissible: true }, 'Gespeichert'),
    h(ColorModePicker, { 'aria-label': 'Darstellung' }),
    h(ColorModePicker)));
  assert.deepEqual([...doc.querySelectorAll('.muxui-banner__dismiss')].map((button) => button.getAttribute('aria-label')), ['Ausblenden', 'Hinweis schließen']);
  assert.deepEqual([...doc.querySelectorAll('.muxui-color-mode-picker')].map((group) => group.getAttribute('aria-label')), ['Darstellung', 'Farbmodus']);
});

test('nested providers merge: the inner one wins its keys and keeps the outer labels and locale', () => {
  const doc = parse(h(MuxProvider, { locale: 'de-DE', labels: { calendarNextMonth: 'Weiter', calendarPreviousMonth: 'Zurück' } },
    h(MuxProvider, { labels: { calendarNextMonth: 'Nächster Monat', calendarPreviousMonth: undefined, dialogClose: null } },
      h(Calendar, { 'aria-label': 'Termin' }),
      h(NumberField, { label: 'Betrag', defaultValue: 1234.5, step: 0.01, formatOptions: { style: 'currency', currency: 'EUR' } }))));
  assert.equal(named(doc, '.muxui-calendar__next'), 'Nächster Monat');
  // A key given as undefined or null keeps the outer provider's string.
  assert.equal(named(doc, '.muxui-calendar__previous'), 'Zurück');
  assert.match(doc.querySelector('input').getAttribute('value'), /^1\.234,50\s€$/u);
});

test('adding and removing labels or a locale never remounts what the provider wraps', async () => {
  const env = createDom('<div id="root"></div>');
  const root = createRoot(document.querySelector('#root'));
  function Counter() {
    const [count, setCount] = React.useState(0);
    return h('button', { type: 'button', id: 'count', onClick: () => setCount(count + 1) }, String(count));
  }
  const render = (props) => act(async () => root.render(h(MuxProvider, props, h(Counter), h(Calendar, { 'aria-label': 'Termin' }))));
  try {
    await render({});
    await act(async () => document.querySelector('#count').click());
    for (const props of [{ labels: { calendarNextMonth: 'Weiter' } }, { labels: { calendarNextMonth: 'Weiter' }, locale: 'de-DE' }, { locale: 'de-DE' }, {}]) {
      await render(props);
      assert.equal(document.querySelector('#count').textContent, '1', JSON.stringify(props));
      assert.equal(named(document, '.muxui-calendar__next'), props.labels ? 'Weiter' : 'Next month');
    }
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('without a provider components keep their English strings', () => {
  const doc = parse(h(React.Fragment, null, h(Calendar, { 'aria-label': 'Date' }), h(ColorModePicker)));
  assert.equal(named(doc, '.muxui-calendar__next'), 'Next month');
  assert.deepEqual([...doc.querySelectorAll('.muxui-color-mode-picker button')].map((button) => button.textContent), ['Light', 'Dark', 'System']);
});
