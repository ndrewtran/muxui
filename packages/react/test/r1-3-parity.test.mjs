import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { CalendarContext, RangeCalendarContext } from 'react-aria-components';
import {
  Calendar, ColorArea, ColorField, ColorPicker, ColorSlider, ColorSwatch, ColorSwatchPicker, ColorWheel,
  ComboBox, GridList, ListBox, Menu, RadioGroup, RangeCalendar, Select, Slider, Table, Tabs, TagGroup,
  TokenField, ToggleButtonGroup, Toolbar, Tree, Virtualizer,
} from '../src/collections.mjs';
import { ToggleButton } from '../src/components.ts';
import { readRuntimeSources, runtimeSourceFor } from '../src/runtime-sources.mjs';
import { runChild } from './support/child-process.mjs';
import { hasClassToken } from './support/class-tokens.mjs';
import { createDom } from './support/dom.mjs';

const REPOSITORY_ROOT = resolve(import.meta.dirname, '../../..');

// Props a derived family must not read or forward. The public-surface check and the compiler hold the declarations,
// but a private render type can read a key the public type leaves out and forward it while the export keeps its
// declared type, which compiles and extracts, so what the source names is read too.
const REJECTED_PROPS = {
  RadioGroup: ['description'],
  TagGroup: ['description', 'errorMessage', 'readOnly', 'required', 'invalid'],
  TokenField: ['description', 'errorMessage', 'required', 'invalid'],
};

const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

/** The source a family's export runs, from `export const <name>` to the next export: the component, not the types above it. */
function componentSurface(source, name) {
  const start = source.indexOf(`export const ${name}`);
  assert.notEqual(start, -1, `${name} runtime export is missing`);
  const next = source.indexOf('\nexport const ', start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

/** The rejected props the component source names outside comments, which a description that mentions one does not count. */
const forwardedRejectedProps = (surface, rejected) => rejected.filter((prop) => new RegExp(`\\b${prop}\\b`, 'u').test(withoutComments(surface)));

test('R1.3 RadioGroup, TagGroup, and TokenField do not read the props they reject', async () => {
  const sources = await readRuntimeSources(REPOSITORY_ROOT);
  for (const [name, rejected] of Object.entries(REJECTED_PROPS)) {
    const owner = runtimeSourceFor(sources, name);
    assert.ok(owner, `${name} has no runtime source`);
    assert.deepEqual(forwardedRejectedProps(componentSurface(sources[owner], name), rejected), [], `${name} reads rejected props`);
  }
  // A private render type that is wider than the public type reads a rejected key, and the export keeps its public type.
  const widened = [
    'type RenderProps = GroupProps & { description?: string };',
    'export const Group: ForwardRefExoticComponent<GroupProps & RefAttributes<HTMLDivElement>> = React.forwardRef<HTMLDivElement, RenderProps>(',
    '  function Group({ label, description }, ref) {',
    "    return React.createElement('div', { ref, 'data-description': description }, label);",
    '  },',
    ');',
  ].join('\n');
  assert.deepEqual(forwardedRejectedProps(componentSurface(widened, 'Group'), ['description', 'errorMessage']), ['description']);
  // The same component without the key, and a comment that only mentions it, are clean.
  const clean = widened.replace('RenderProps = GroupProps & { description?: string }', 'RenderProps = GroupProps').replace('{ label, description }', '{ label }').replace(", 'data-description': description", '');
  assert.deepEqual(forwardedRejectedProps(componentSurface(`// no description here\n${clean}`, 'Group'), ['description', 'errorMessage']), []);
  assert.deepEqual(forwardedRejectedProps(componentSurface(widened.replace('  function Group', '  // description is left out on purpose\n  function Group').replace('{ label, description }', '{ label }').replace(", 'data-description': description", ''), 'Group'), ['description']), []);
});

// jsdom has no layout. `measuredItemHeight` makes every element scroll that tall,
// which is what a measured grid Virtualizer reads to size its rows.
function installVirtualizerDom({ measuredItemHeight } = {}) {
  const env = createDom();
  const elementPrototype = env.dom.window.HTMLElement.prototype;
  const previousWidth = Object.getOwnPropertyDescriptor(elementPrototype, 'clientWidth');
  const previousHeight = Object.getOwnPropertyDescriptor(elementPrototype, 'clientHeight');
  const previousScrollHeight = Object.getOwnPropertyDescriptor(elementPrototype, 'scrollHeight');
  if (measuredItemHeight !== undefined) Object.defineProperty(elementPrototype, 'scrollHeight', { configurable: true, get: () => measuredItemHeight });
  const renderedBlockSize = (element) => Number.parseFloat(element.style.blockSize || element.style.height || '') || 0;
  const observers = new Set();
  Object.defineProperty(elementPrototype, 'clientWidth', { configurable: true, get: () => 600 });
  Object.defineProperty(elementPrototype, 'clientHeight', {
    configurable: true,
    get() { return this.classList.contains('muxui-virtualizer') ? renderedBlockSize(this) : 40; },
  });
  class ResizeObserverMock {
    constructor(callback) {
      this.callback = callback;
      this.elements = new Set();
      observers.add(this);
    }
    observe(element) {
      this.elements.add(element);
      queueMicrotask(() => this.callback([{ target: element, contentRect: { width: 600, height: renderedBlockSize(element) } }]));
    }
    unobserve(element) { this.elements.delete(element); }
    disconnect() { this.elements.clear(); observers.delete(this); }
  }
  globalThis.ResizeObserver = ResizeObserverMock;
  env.dom.window.ResizeObserver = ResizeObserverMock;
  return {
    ...env,
    resize(element) {
      for (const observer of observers) {
        if (observer.elements.has(element)) observer.callback([{ target: element, contentRect: { width: 600, height: renderedBlockSize(element) } }]);
      }
    },
    restore() {
      if (previousWidth) Object.defineProperty(elementPrototype, 'clientWidth', previousWidth);
      else delete elementPrototype.clientWidth;
      if (previousHeight) Object.defineProperty(elementPrototype, 'clientHeight', previousHeight);
      else delete elementPrototype.clientHeight;
      if (previousScrollHeight) Object.defineProperty(elementPrototype, 'scrollHeight', previousScrollHeight);
      else delete elementPrototype.scrollHeight;
      env.restore();
    },
  };
}

function collapseSelection(node) {
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function deleteBeforeInput(node) {
  collapseSelection(node);
  return node.dispatchEvent(new InputEvent('beforeinput', {
    inputType: 'deleteContentBackward',
    bubbles: true,
    cancelable: true,
  }));
}

test('R1.3 collection source preserves glyph alignment state selectors', async () => {
  const styles = await readFile(resolve(import.meta.dirname, '../src/styles/collections.css'), 'utf8');
  assert.match(styles, /\.muxui-calendar\[data-muxui-state-disabled\] \.muxui-calendar__(?:previous|next) svg[\s\S]*?opacity: 0\.45;/u);
  assert.match(styles, /\.muxui-range-calendar\[data-muxui-state-disabled\] \.muxui-calendar__(?:previous|next) svg[\s\S]*?opacity: 0\.45;/u);
  assert.match(styles, /\.muxui-tabs__tab\s*\{[\s\S]*?padding-block: max\(0px, calc\(\(var\(--muxui-control-target-size/u);
  assert.match(styles, /\.muxui-tabs__tab\s*\{[\s\S]*?padding-inline: var\(--muxui-semantic-layout-inset-large\);/u);
  assert.doesNotMatch(styles, /\.muxui-tree__item-content::before/u, 'the Tree indicator is the toggle icon, not a text character');
  assert.match(styles, /\.muxui-tree__toggle-icon\s*\{[\s\S]*?transition:\s*transform var\(--muxui-semantic-motion-interaction-transition-duration\) var\(--muxui-semantic-motion-interaction-transition-easing\);/u);
  assert.match(styles, /\.muxui-tree__item\[data-muxui-state-expanded\] \.muxui-tree__toggle-icon\s*\{[\s\S]*?transform:\s*rotate\(90deg\);/u);
  assert.match(styles, /\.muxui-tree__item:is\(\[data-muxui-state-selected\], \[aria-selected='true'\]\):not\(\[data-muxui-state-disabled\], \[aria-disabled='true'\]\) \.muxui-tree__toggle\s*\{\s*color:\s*HighlightText;/u, 'under forced colours the chevron of a selected Tree item follows the item text');
  assert.match(styles, /\.muxui-tree__toggle\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset-inline-start:\s*var\(--muxui-semantic-layout-inset-small\);[\s\S]*?inset-block-start:\s*0;[\s\S]*?width:\s*1\.25rem;[\s\S]*?height:\s*100%;/u);
  assert.match(styles, /\.muxui-token-field__token\s*\{[\s\S]*?display:\s*inline-flex;[\s\S]*?padding-inline:\s*var\(--muxui-semantic-layout-inset-small\);[\s\S]*?background-color:\s*var\(--muxui-semantic-surface-subtle\);/u, 'TokenField tokens need a visible, separated affordance');
  const baseStyles = await readFile(resolve(import.meta.dirname, '../src/styles/base.css'), 'utf8');
  assert.match(baseStyles, /\.muxui-calendar,\s*\.muxui-range-calendar\s*\{[^}]*box-sizing:\s*content-box;[^}]*background: var\(--muxui-semantic-surface-raised\);[^}]*border: 1px solid var\(--muxui-semantic-border-strong\);/u);
});

test('R1.3 calendars reserve seven token-sized day columns', async () => {
  const styles = await readFile(resolve(import.meta.dirname, '../generated/styles.css'), 'utf8');
  const calendarRule = /\.muxui-calendar,\n\.muxui-range-calendar\s*\{[^}]*\}/u;
  const calendarRuleMatch = styles.match(calendarRule);
  assert.ok(calendarRuleMatch, 'Calendar and RangeCalendar share one root sizing rule');
  const calendarRuleSource = calendarRuleMatch[0];
  assert.match(calendarRuleSource, /inline-size: calc\(var\(--muxui-calendar-cell-size\) \* 7\);/u);
  assert.match(calendarRuleSource, /box-sizing:\s*content-box;/u);
  assert.doesNotMatch(calendarRuleSource, /width:\s*max-content;/u);
});

test('R1.3 temporal adapters preserve ISO values and calendar navigation', async () => {
  const server = renderToString(React.createElement(Calendar, { label: 'Start date', defaultValue: '2025-01-15' }));
  assert.match(server, /January 2025/u);
  const unsupportedCalendarProps = renderToString(React.createElement(Calendar, {
    label: 'Date', defaultValue: '2025-01-15', description: 'UNSUPPORTED_DESCRIPTION', errorMessage: 'UNSUPPORTED_ERROR',
  }));
  assert.doesNotMatch(unsupportedCalendarProps, /UNSUPPORTED_(?:DESCRIPTION|ERROR)/u);
  const unsupportedRangeProps = renderToString(React.createElement(RangeCalendar, {
    label: 'Range', defaultValue: { start: '2025-01-01', end: '2025-01-04' }, description: 'UNSUPPORTED_DESCRIPTION', errorMessage: 'UNSUPPORTED_ERROR',
  }));
  assert.doesNotMatch(unsupportedRangeProps, /UNSUPPORTED_(?:DESCRIPTION|ERROR)/u);
  assert.throws(() => renderToString(React.createElement(Calendar, { label: 'Date', value: '15-01-2025' })), /YYYY-MM-DD/u);
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(Calendar, { label: 'Start date', defaultValue: '2025-01-15', onChange: (value) => changes.push(value) })));
    assert.match(container.querySelector('.muxui-calendar').textContent, /Start date/u);
    assert.match(container.querySelector('.muxui-calendar__heading').textContent, /January 2025/u);
    await act(async () => container.querySelector('button[aria-label="Next month"]').click());
    assert.match(container.querySelector('.muxui-calendar__heading').textContent, /February 2025/u);
    const dateCell = container.querySelector('[aria-label="Wednesday, February 12, 2025"]');
    await act(async () => dateCell.click());
    assert.deepEqual(changes, ['2025-02-12']);

    const focusChanges = [];
    const readOnlySelections = [];
    function ReadOnlyControlledCalendar() {
      const [focusedValue, setFocusedValue] = React.useState('2025-01-15');
      return React.createElement(Calendar, {
        label: 'Read-only date',
        focusedValue,
        defaultValue: '2025-01-15',
        readOnly: true,
        onFocusChange: (next) => { focusChanges.push(next); setFocusedValue(next); },
        onChange: (next) => readOnlySelections.push(next),
      });
    }
    await act(async () => root.render(React.createElement(ReadOnlyControlledCalendar)));
    await act(async () => container.querySelector('button[aria-label="Next month"]').click());
    assert.match(container.querySelector('.muxui-calendar__heading').textContent, /February 2025/u);
    assert.ok(focusChanges.length > 0);
    const readOnlyDateCell = container.querySelector('[aria-label="Wednesday, February 12, 2025"]');
    await act(async () => readOnlyDateCell.click());
    assert.deepEqual(readOnlySelections, []);

    await act(async () => root.render(React.createElement(RangeCalendar, { label: 'Date range', defaultValue: { start: '2025-01-01', end: '2025-01-04' } })));
    assert.equal(container.querySelector('.muxui-range-calendar__cell')?.classList.contains('muxui-range-calendar__cell'), true);
  } finally {
    await act(async () => {
      document.activeElement?.blur();
      root.unmount();
    });
    env.restore();
  }
});

test('embedded RAC button controls inherit the Mux UI button chrome reset', async () => {
  const styles = await readFile(resolve(import.meta.dirname, '../generated/styles.css'), 'utf8');
  const resetStart = styles.indexOf('/* Bare RAC buttons need the same chrome reset as the Mux UI Button base.');
  assert.notEqual(resetStart, -1);
  const reset = styles.slice(resetStart, styles.indexOf('\n}\n', resetStart) + 3);
  for (const className of [
    'muxui-date-trigger', 'muxui-calendar__previous', 'muxui-calendar__next',
    'muxui-combo-box__trigger', 'muxui-select__trigger', 'muxui-tag-group__remove',
    'muxui-tree__toggle', 'muxui-disclosure__trigger', 'muxui-search-field__clear',
  ]) assert.match(reset, new RegExp(`\\.${className}\\b`, 'u'));
  assert.match(reset, /border:\s*0;[\s\S]*outline:\s*1px solid transparent;/u);
  assert.match(reset, /appearance:\s*none;/u);
  assert.match(styles, /\.muxui-calendar__previous,\n\.muxui-calendar__next\s*\{[^}]*padding:\s*0;/u);
  assert.match(styles, /\.muxui-combo-box__trigger\s*\{[^}]*border:\s*none;[\s\S]*background:\s*transparent;/u);
});

test('R1.3 color controls expose Mux UI color strings, anatomy, and disabled guards', async () => {
  assert.throws(() => renderToString(React.createElement(ColorWheel, { 'aria-label': 'Invalid wheel', outerRadius: 4, innerRadius: 4 })), /innerRadius must be less than outerRadius/u);
  assert.throws(() => renderToString(React.createElement(ColorWheel, { 'aria-label': 'Invalid wheel', outerRadius: Number.NaN, innerRadius: 1 })), /outerRadius must be a finite nonnegative number/u);
  const ssr = new JSDOM(renderToString(React.createElement('div', null,
    React.createElement(ColorArea, { 'aria-label': 'SSR area', readOnly: true }),
    React.createElement(ColorSlider, { 'aria-label': 'SSR slider', defaultValue: '#ff0000', readOnly: true }),
    React.createElement(ColorWheel, { 'aria-label': 'SSR wheel', readOnly: true }),
    React.createElement(ColorSwatchPicker, { 'aria-label': 'SSR swatches', items: [{ id: 'red', color: '#ff0000' }], readOnly: true }),
    React.createElement(Slider, { 'aria-label': 'SSR numeric slider', readOnly: true }),
  ))).window.document;
  assert.equal(ssr.querySelector('.muxui-color-area')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-color-area__thumb')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-color-slider')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-color-slider__thumb')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-color-wheel')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-color-wheel__thumb')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-color-swatch-picker[role="listbox"]')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-slider')?.getAttribute('data-muxui-state-read-only'), 'true');
  assert.equal(ssr.querySelector('.muxui-slider__thumb')?.getAttribute('data-muxui-state-read-only'), 'true');
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(ColorField, { label: 'Hex', defaultValue: '#ff0000', onChange: (value) => changes.push(['field', value]) }),
      React.createElement(ColorArea, { 'aria-label': 'Saturation', defaultValue: '#ff0000', onChange: (value) => changes.push(['area', value]) }),
      React.createElement(ColorSlider, { 'aria-label': 'Red channel', defaultValue: '#ff0000', onChange: (value) => changes.push(['slider', value]) }),
      React.createElement(ColorSwatchPicker, { 'aria-label': 'Palette', items: [{ id: 'red', color: '#ff0000' }, { id: 'blue', color: '#0000ff' }], onChange: (value) => changes.push(['picker', value]) }),
      React.createElement(ColorWheel, { 'aria-label': 'Hue', defaultValue: '#ff0000', outerRadius: 40, innerRadius: 20, onChange: (value) => changes.push(['wheel', value]) }),
      React.createElement(ColorPicker, { 'aria-label': 'Picker', defaultValue: '#ff0000' }, React.createElement(React.Fragment, null,
        React.createElement(ColorField, { label: 'Picker color', onChange: (value) => changes.push(['nested', value]) }),
      )),
    )));
    assert.equal(container.querySelectorAll('.muxui-color-field').length, 2);
    assert.ok(container.querySelector('.muxui-color-area__thumb'));
    assert.ok(container.querySelector('.muxui-color-slider__track'));
    assert.equal(container.querySelectorAll('.muxui-color-swatch-picker__item').length, 2);
    assert.ok(container.querySelector('.muxui-color-wheel__track'));
    assert.equal(container.querySelector('.muxui-color-field input').value, '#FF0000');
    await act(async () => container.querySelectorAll('.muxui-color-swatch-picker__item')[1].click());
    assert.equal(changes.some(([kind, value]) => kind === 'picker' && typeof value === 'string' && value.includes('0, 0, 255')), true);

    const disabledChanges = [];
    await act(async () => root.render(React.createElement(ColorSwatchPicker, { 'aria-label': 'Disabled palette', disabled: true, items: [{ id: 'red', color: '#ff0000' }], onChange: (value) => disabledChanges.push(value) })));
    const disabledItem = container.querySelector('.muxui-color-swatch-picker__item');
    assert.equal(disabledItem.getAttribute('aria-disabled'), 'true');
    assert.equal(disabledItem.getAttribute('data-muxui-state-disabled'), 'true');
    await act(async () => disabledItem.click());
    assert.deepEqual(disabledChanges, []);

    const pickerChanges = [];
    await act(async () => root.render(React.createElement(ColorPicker, { disabled: true, defaultValue: '#ff0000' },
      React.createElement(React.Fragment, null,
        React.createElement(ColorField, { label: 'Disabled nested field', onChange: (value) => pickerChanges.push(['field', value]) }),
        React.createElement('div', null, React.createElement(ColorArea, { 'aria-label': 'Disabled nested area', onChange: (value) => pickerChanges.push(['area', value]) })),
        React.createElement(ColorSlider, { 'aria-label': 'Disabled nested slider', onChange: (value) => pickerChanges.push(['slider', value]) }),
        React.createElement(ColorWheel, { 'aria-label': 'Disabled nested wheel', onChange: (value) => pickerChanges.push(['wheel', value]) }),
        React.createElement(ColorSwatchPicker, { 'aria-label': 'Disabled nested swatches', items: [{ id: 'red', color: '#ff0000' }], onChange: (value) => pickerChanges.push(['swatches', value]) }),
        React.createElement(ColorSwatch, { color: '#ff0000' }),
      ))));
    const disabledNestedArea = container.querySelector('.muxui-color-area');
    assert.equal(container.querySelector('.muxui-color-field input').disabled, true);
    const disabledNestedAreaField = disabledNestedArea.closest('.muxui-color-area__field');
    assert.equal(disabledNestedAreaField.getAttribute('aria-disabled'), 'true');
    assert.equal(disabledNestedAreaField.getAttribute('data-muxui-state-disabled'), 'true');
    assert.equal(container.querySelector('.muxui-color-slider input')?.disabled, true);
    assert.equal(container.querySelector('.muxui-color-wheel input')?.disabled, true);
    assert.equal(container.querySelector('.muxui-color-swatch-picker__item')?.getAttribute('aria-disabled'), 'true');
    assert.equal(container.querySelector('.muxui-color-swatch')?.getAttribute('data-muxui-state-disabled'), 'true');
    await act(async () => disabledNestedArea.click());
    assert.deepEqual(pickerChanges, []);

    await act(async () => root.render(React.createElement(ColorPicker, { readOnly: true, defaultValue: '#ff0000' },
      React.createElement(React.Fragment, null,
        React.createElement(ColorField, { label: 'Read-only nested field', onChange: (value) => pickerChanges.push(['field', value]) }),
        React.createElement('div', null, React.createElement(ColorArea, { 'aria-label': 'Read-only nested area', onChange: (value) => pickerChanges.push(['area', value]) })),
        React.createElement(ColorSlider, { 'aria-label': 'Read-only nested slider', onChange: (value) => pickerChanges.push(['slider', value]) }),
        React.createElement(ColorWheel, { 'aria-label': 'Read-only nested wheel', onChange: (value) => pickerChanges.push(['wheel', value]) }),
        React.createElement(ColorSwatchPicker, { 'aria-label': 'Read-only nested swatches', items: [{ id: 'red', color: '#ff0000' }], onChange: (value) => pickerChanges.push(['swatches', value]) }),
        React.createElement(ColorSwatch, { color: '#ff0000' }),
      ))));
    const readOnlyNestedField = container.querySelector('.muxui-color-field input');
    const readOnlyNestedArea = container.querySelector('.muxui-color-area');
    assert.equal(readOnlyNestedField.readOnly, true);
    const readOnlyNestedAreaField = readOnlyNestedArea.closest('.muxui-color-area__field');
    assert.equal(readOnlyNestedAreaField.hasAttribute('aria-readonly'), false);
    assert.equal(readOnlyNestedAreaField.getAttribute('data-muxui-state-read-only'), 'true');
    const readOnlyPicker = container.querySelector('.muxui-color-picker');
    const readOnlySliderWrapper = container.querySelector('.muxui-color-slider')?.parentElement;
    const readOnlyWheelWrapper = container.querySelector('.muxui-color-wheel')?.parentElement;
    const readOnlySwatchPicker = container.querySelector('.muxui-color-swatch-picker');
    const readOnlySwatchPickerWrapper = readOnlySwatchPicker?.parentElement;
    const readOnlyColorSwatch = [...container.querySelectorAll('.muxui-color-swatch')]
      .find((swatch) => swatch.getAttribute('data-muxui-state-read-only') === 'true');
    for (const wrapper of [readOnlyPicker, readOnlySliderWrapper, readOnlyWheelWrapper, readOnlySwatchPickerWrapper, readOnlyColorSwatch]) {
      assert.ok(wrapper);
      assert.equal(wrapper.hasAttribute('aria-readonly'), false);
      assert.equal(wrapper.getAttribute('data-muxui-state-read-only'), 'true');
    }
    const hasReadOnlyMarkers = (target) => target?.getAttribute('aria-readonly') === 'true' && target?.getAttribute('data-muxui-state-read-only') === 'true';
    const readOnlyAreaTargets = [...container.querySelectorAll('.muxui-color-area input[type="range"]')];
    const readOnlySliderTargets = [...container.querySelectorAll('.muxui-color-slider input[type="range"]')];
    const readOnlyWheelTargets = [...container.querySelectorAll('.muxui-color-wheel input[type="range"]')];
    assert.ok(readOnlyAreaTargets.length >= 2);
    assert.ok(readOnlySliderTargets.length > 0);
    assert.ok(readOnlyWheelTargets.length > 0);
    assert.equal(readOnlyAreaTargets.every(hasReadOnlyMarkers), true);
    assert.equal(readOnlySliderTargets.every(hasReadOnlyMarkers), true);
    assert.equal(readOnlyWheelTargets.every(hasReadOnlyMarkers), true);
    const readOnlySlider = readOnlySliderTargets[0];
    const readOnlyWheel = readOnlyWheelTargets[0];
    const readOnlySwatchList = container.querySelector('.muxui-color-swatch-picker[role="listbox"]');
    const readOnlySwatch = container.querySelector('.muxui-color-swatch-picker__item');
    assert.equal(hasReadOnlyMarkers(readOnlySwatchList), true);
    assert.equal(readOnlySwatch?.hasAttribute('aria-readonly'), false);
    await act(async () => readOnlySlider.focus());
    assert.equal(document.activeElement, readOnlySlider);
    assert.equal(readOnlySwatchList.tabIndex >= 0, true);
    assert.deepEqual(pickerChanges, []);
    await act(async () => readOnlySlider.blur());

    await act(async () => root.render(React.createElement(ColorPicker, { defaultValue: '#ff0000' },
      React.createElement(React.Fragment, null,
        React.createElement(ColorArea, { 'aria-label': 'Editable nested area' }),
        React.createElement(ColorSlider, { 'aria-label': 'Editable nested slider' }),
        React.createElement(ColorWheel, { 'aria-label': 'Editable nested wheel', outerRadius: 40, innerRadius: 20 }),
        React.createElement(ColorSwatchPicker, { 'aria-label': 'Editable nested swatches', items: [{ id: 'red', color: '#ff0000' }] }),
      ))));
    const editableTargets = [
      ...container.querySelectorAll('.muxui-color-area input[type="range"]'),
      ...container.querySelectorAll('.muxui-color-slider input[type="range"]'),
      ...container.querySelectorAll('.muxui-color-wheel input[type="range"]'),
      ...container.querySelectorAll('.muxui-color-swatch-picker [role="listbox"]'),
    ];
    assert.ok(editableTargets.length > 0);
    assert.equal(editableTargets.every((target) => !target.hasAttribute('aria-readonly') && !target.hasAttribute('data-muxui-state-read-only')), true);
  } finally {
    await act(async () => {
      document.activeElement?.blur();
      root.unmount();
    });
    env.restore();
  }
});

test('R1.3 colour controls name swatches, reject duplicate colours, and keep upstream props private', async () => {
  const swatchMarkup = renderToString(React.createElement(ColorSwatchPicker, {
    'aria-label': 'Brand', items: [{ id: 'red', color: '#ff0000', label: 'Brand red' }, { id: 'blue', color: '#0000ff' }, { id: 'green', color: '#00ff00', textValue: 'Leaf' }],
  }));
  const swatchDom = new JSDOM(`<!doctype html>${swatchMarkup}`);
  const swatchNames = [...swatchDom.window.document.querySelectorAll('.muxui-color-swatch')].map((swatch) => swatch.getAttribute('aria-label'));
  assert.equal(swatchNames[0], 'Brand red');
  assert.notEqual(swatchNames[1], 'blue', 'an unlabelled item keeps the colour name');
  assert.match(swatchNames[1], /blue/iu);
  assert.equal(swatchNames[2], 'Leaf');
  swatchDom.window.close();
  assert.throws(() => renderToString(React.createElement(ColorSwatchPicker, {
    'aria-label': 'Duplicates', items: [{ id: 'one', color: '#ff0000' }, { id: 'two', color: 'rgb(255, 0, 0)' }],
  })), (error) => error instanceof TypeError && /distinct colors: two/u.test(error.message));
  assert.throws(() => renderToString(React.createElement(ColorWheel, { label: 'Hue' })), (error) => error instanceof TypeError && error.message === 'ColorWheel requires aria-label or aria-labelledby');

  // Upstream-only props such as xChannel and colorSpace are not forwarded.
  const areaMarkup = renderToString(React.createElement(ColorArea, { 'aria-label': 'Area', defaultValue: '#ff8000', xChannel: 'blue', yChannel: 'red', colorSpace: 'hsl' }));
  const plainAreaMarkup = renderToString(React.createElement(ColorArea, { 'aria-label': 'Area', defaultValue: '#ff8000' }));
  const areaValues = (markup) => [...new JSDOM(`<!doctype html>${markup}`).window.document.querySelectorAll('input[type="range"]')].map((input) => input.getAttribute('aria-valuetext'));
  assert.deepEqual(areaValues(areaMarkup), areaValues(plainAreaMarkup));

  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  const upstreamEnds = [];
  try {
    await act(async () => root.render(React.createElement(ColorSlider, { 'aria-label': 'Red', defaultValue: '#800000', onChange: (value) => changes.push(value), onChangeEnd: (value) => upstreamEnds.push(value) })));
    const input = container.querySelector('input[type="range"]');
    await act(async () => input.focus());
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    assert.equal(changes.length, 1);
    assert.deepEqual(upstreamEnds, []);

    await act(async () => root.render(React.createElement('div', null,
      React.createElement(ColorPicker, { 'aria-label': 'Brand colour', disabled: true, defaultValue: '#ff0000' }, React.createElement(ColorSwatch, { color: '#ff0000' })),
      React.createElement(ColorPicker, { disabled: true, defaultValue: '#ff0000' }, React.createElement(ColorSwatch, { color: '#ff0000' })))));
    const [labelledPicker, plainPicker] = container.querySelectorAll('.muxui-color-picker');
    assert.equal(labelledPicker.getAttribute('role'), 'group');
    assert.equal(labelledPicker.getAttribute('aria-label'), 'Brand colour');
    assert.equal(labelledPicker.getAttribute('aria-disabled'), 'true');
    assert.equal(plainPicker.hasAttribute('role'), false);
    assert.equal(plainPicker.hasAttribute('aria-disabled'), false);
    assert.equal(plainPicker.getAttribute('data-muxui-state-disabled'), 'true');
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 ColorSlider validates channel and colour space pairs with Mux UI errors', () => {
  const render = (props) => renderToString(React.createElement(ColorSlider, { 'aria-label': 'Channel', ...props }));
  const rejects = (props, pattern) => assert.throws(() => render(props), (error) => error instanceof TypeError && pattern.test(error.message));
  rejects({ channel: 'hue', defaultValue: '#336699' }, /channel hue is not in the rgb color space; set colorSpace to hsl or hsb/u);
  rejects({ channel: 'red', colorSpace: 'hsl', defaultValue: '#336699' }, /channel red is not in the hsl color space/u);
  rejects({ channel: 'lightness', colorSpace: 'hsb', defaultValue: '#336699' }, /not in the hsb color space/u);
  rejects({ channel: 'chroma', defaultValue: '#336699' }, /channel must be one of/u);
  rejects({ channel: 'red', colorSpace: 'hex', defaultValue: '#336699' }, /colorSpace must be one of: rgb, hsl, hsb/u);
  const hue = new JSDOM(`<!doctype html>${render({ channel: 'hue', colorSpace: 'hsl', defaultValue: '#336699' })}`);
  assert.equal(hue.window.document.querySelector('input[type="range"]').getAttribute('max'), '360');
  hue.window.close();
  assert.doesNotThrow(() => render({ channel: 'alpha', defaultValue: 'hsl(210, 50%, 40%)' }));
  // A nested slider is validated against the picker's colour.
  const nested = (sliderProps, pickerValue = '#336699') => renderToString(React.createElement(ColorPicker, { defaultValue: pickerValue }, React.createElement(ColorSlider, { 'aria-label': 'Nested', ...sliderProps })));
  assert.throws(() => nested({ channel: 'hue' }), (error) => error instanceof TypeError && /channel hue is not in the rgb color space/u.test(error.message));
  assert.doesNotThrow(() => nested({ channel: 'hue', colorSpace: 'hsl' }));
  assert.doesNotThrow(() => nested({ channel: 'hue' }, 'hsl(210, 50%, 40%)'));
  assert.doesNotThrow(() => render({ channel: 'saturation', defaultValue: 'hsl(210, 50%, 40%)' }));
});

test('R1.3 null keeps date and colour values controlled and empty', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const warnings = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  console.warn = (...args) => warnings.push(args.join(' '));
  console.error = (...args) => warnings.push(args.join(' '));
  const swatches = [{ id: 'red', color: '#ff0000' }, { id: 'green', color: '#00ff00' }];
  const changes = [];
  const render = (props) => act(async () => root.render(React.createElement('div', null,
    React.createElement(Calendar, { 'aria-label': 'Date', value: props.date, focusedValue: '2026-03-15', onChange: (value) => changes.push(['date', value]) }),
    React.createElement(RangeCalendar, { 'aria-label': 'Range', value: props.range, focusedValue: '2026-03-15', onChange: (value) => changes.push(['range', value]) }),
    React.createElement(ColorSwatchPicker, { 'aria-label': 'Swatches', value: props.swatch, items: swatches, onChange: (value) => changes.push(['swatch', value]) }),
    React.createElement(ColorField, { label: 'Colour', value: props.color, onChange: (value) => changes.push(['color', value]) }))));
  const selected = () => ({
    date: [...container.querySelectorAll('.muxui-calendar__cell[data-muxui-state-selected="true"]')].map((cell) => cell.textContent),
    range: [...container.querySelectorAll('.muxui-range-calendar__cell[data-muxui-state-selected="true"]')].map((cell) => cell.textContent),
    swatch: [...container.querySelectorAll('.muxui-color-swatch-picker [aria-selected="true"]')].length,
    color: container.querySelector('.muxui-color-field input').value,
  });
  const empty = { date: [], range: [], swatch: 0, color: '' };
  try {
    await render({ date: null, range: null, swatch: null, color: null });
    assert.deepEqual(selected(), empty);
    const day = (selector, label) => [...container.querySelectorAll(selector)].find((cell) => cell.textContent === label);
    await act(async () => day('.muxui-calendar__cell', '10').click());
    await act(async () => container.querySelectorAll('.muxui-color-swatch-picker [role="option"]')[1].click());
    assert.deepEqual(changes, [['date', '2026-03-10'], ['swatch', 'rgba(0, 255, 0, 1)']]);
    assert.deepEqual(selected(), empty, 'controlled empty values ignore interaction until the owner updates');

    await render({ date: '2026-03-10', range: { start: '2026-03-10', end: '2026-03-11' }, swatch: '#00ff00', color: '#00ff00' });
    assert.deepEqual(selected(), { date: ['10'], range: ['10', '11'], swatch: 1, color: '#00FF00' });

    // Clearing the field reports null, which the owner feeds back as a controlled empty value.
    const input = container.querySelector('.muxui-color-field input');
    await act(async () => input.focus());
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Backspace', bubbles: true }));
    });
    await act(async () => input.blur());
    assert.deepEqual(changes.at(-1), ['color', null]);
    await render({ date: null, range: null, swatch: null, color: null });
    assert.deepEqual(selected(), empty);
    assert.deepEqual(warnings, []);
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 ColorArea associates visible and explicit labels with its interactive controls', async () => {
  const server = new JSDOM(renderToString(React.createElement(ColorArea, { label: 'Saturation' }))).window.document;
  const serverLabel = server.querySelector('.muxui-field-label');
  assert.ok(serverLabel?.id);
  const serverInputs = [...server.querySelectorAll('.muxui-color-area input[type="range"]')];
  assert.equal(serverInputs.length, 2);
  assert.equal(serverInputs.every((input) => input.getAttribute('aria-labelledby')?.split(' ').includes(serverLabel.id)), true);

  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(ColorArea, { label: 'Saturation' })));
    const label = container.querySelector('.muxui-field-label');
    const inputs = [...container.querySelectorAll('.muxui-color-area input[type="range"]')];
    assert.ok(label?.id);
    assert.equal(inputs.length, 2);
    assert.equal(inputs.every((input) => input.getAttribute('aria-labelledby')?.split(' ').includes(label.id)), true);

    await act(async () => root.render(React.createElement('div', null,
      React.createElement('span', { id: 'external-color-label' }, 'External saturation'),
      React.createElement(ColorArea, { 'aria-labelledby': 'external-color-label' }))));
    const explicitInputs = [...container.querySelectorAll('.muxui-color-area input[type="range"]')];
    assert.equal(explicitInputs.length, 2);
    assert.equal(explicitInputs.every((input) => input.getAttribute('aria-labelledby')?.split(' ').includes('external-color-label')), true);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// Like ColorSlider without colorSpace, the area emits rgba() for a hex or rgb value and hsla() for an
// hsl or hsb value (Core writes an HSB color as hsla), keeping alpha.
test('R1.3 ColorArea emits a CSS string in the color space of the value it was given', async () => {
  const rgba = (alpha) => new RegExp(`^rgba\\(\\d+, \\d+, \\d+, ${alpha}\\)$`, 'u');
  const hsla = (alpha) => new RegExp(`^hsla\\(210, [\\d.]+%, [\\d.]+%, ${alpha}\\)$`, 'u');
  const cases = [
    ['#3366cc', rgba('1')],
    ['#369', rgba('1')],
    ['#33669980', rgba('0\\.50196\\d*')],
    ['rgb(51, 102, 153)', rgba('1')],
    ['rgba(51, 102, 153, 0.5)', rgba('0\\.5')],
    ['hsl(210, 50%, 40%)', hsla('1')],
    ['hsla(210, 50%, 40%, 0.5)', hsla('0\\.5')],
    ['hsb(210, 60%, 40%)', hsla('1')],
    ['hsba(210, 60%, 40%, 0.5)', hsla('0\\.5')],
    [undefined, rgba('1')],
  ];
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    for (const [defaultValue, emitted] of cases) {
      const uncontrolled = [];
      const controlled = [];
      const sliderChanges = [];
      // Remounting with a key gives every case a fresh area.
      await act(async () => root.render(React.createElement('div', { key: defaultValue },
        React.createElement(ColorArea, { 'aria-label': 'Uncontrolled', defaultValue, onChange: (value) => uncontrolled.push(value) }),
        React.createElement(ColorArea, { 'aria-label': 'Controlled', value: defaultValue ?? '#ffffff', onChange: (value) => controlled.push(value) }),
        React.createElement(ColorSlider, { 'aria-label': 'Slider', defaultValue: defaultValue ?? '#808080', channel: defaultValue?.startsWith('hs') ? 'hue' : 'red', onChange: (value) => sliderChanges.push(value) }))));
      for (const input of container.querySelectorAll('.muxui-color-area input[type="range"]:first-of-type, .muxui-color-slider input')) {
        await act(async () => { input.focus(); keyPress(input, 'ArrowRight'); });
      }
      assert.equal(uncontrolled.length, 1, `${defaultValue} emits once`);
      assert.match(uncontrolled[0], emitted, `${defaultValue} uncontrolled`);
      assert.equal(controlled.length, 1);
      assert.match(controlled[0], emitted, `${defaultValue} controlled`);
      // Same function and field count as the ColorSlider the area is aligned with.
      const shape = (text) => text.replace(/[\d.]+/gu, '0');
      assert.equal(shape(uncontrolled[0]), shape(sliderChanges[0]), `${defaultValue} matches ColorSlider`);
    }
  } finally {
    await act(async () => { document.activeElement?.blur(); root.unmount(); });
    env.restore();
  }
});

test('R1.3 ColorArea inside a ColorPicker edits saturation and brightness and keeps the picker color space', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    for (const [value, channel, notation] of [
      ['#336699', 'red', /^rgba\(\d+, \d+, \d+, 1\)$/u],
      ['hsl(210, 50%, 40%)', 'lightness', /^hsla\(210, [\d.]+%, [\d.]+%, 1\)$/u],
      ['hsb(210, 60%, 40%)', 'brightness', /^hsla\(210, [\d.]+%, [\d.]+%, 1\)$/u],
    ]) {
      const pickerChanges = [];
      const areaChanges = [];
      // A slider without colorSpace throws when the picker color leaves its space, so it proves the space holds.
      await act(async () => root.render(React.createElement(ColorPicker, { key: value, defaultValue: value, onChange: (next) => pickerChanges.push(next) },
        React.createElement(ColorArea, { 'aria-label': 'Area', onChange: (next) => areaChanges.push(next) }),
        React.createElement(ColorSlider, { 'aria-label': 'Channel', channel }))));
      const [x, y] = container.querySelectorAll('.muxui-color-area input[type="range"]');
      assert.match(x.getAttribute('aria-valuetext'), /^Saturation:/u);
      assert.match(y.getAttribute('aria-valuetext'), /^Brightness:/u);
      await act(async () => { x.focus(); keyPress(x, 'ArrowRight'); });
      await act(async () => keyPress(x, 'ArrowRight'));
      assert.equal(pickerChanges.length, 2, `${value} picker changes`);
      assert.match(pickerChanges[1], notation, `${value} picker notation`);
      assert.deepEqual(areaChanges, pickerChanges, `${value} the area reports what the picker reports`);
      assert.equal(container.querySelectorAll('.muxui-color-slider input[type="range"]').length, 1);
    }
  } finally {
    await act(async () => { document.activeElement?.blur(); root.unmount(); });
    env.restore();
  }
});

// Renders a ColorPicker holding the area and one slider and hands `scenario` key presses for each.
async function withAreaAndSlider(pickerProps, sliderProps, scenario) {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const press = async (input, key, times = 1) => {
    await act(async () => input.focus());
    for (let step = 0; step < times; step += 1) await act(async () => keyPress(input, key));
  };
  try {
    await act(async () => root.render(React.createElement(ColorPicker, pickerProps,
      React.createElement(ColorArea, { 'aria-label': 'Area' }),
      React.createElement(ColorSlider, { 'aria-label': 'Slider', ...sliderProps }))));
    const [x, y] = container.querySelectorAll('.muxui-color-area input[type="range"]');
    await scenario({
      channels: () => [x.value, y.value],
      brightness: (key, times) => press(y, key, times),
      slider: (key) => press(container.querySelector('.muxui-color-slider input[type="range"]'), key),
    });
  } finally {
    await act(async () => { document.activeElement?.blur(); root.unmount(); });
    env.restore();
  }
}

test('R1.3 ColorArea in an hsb ColorPicker follows a sibling slider after an edit to black', async () => {
  // A lower saturation in the same black serializes as the same hsla(210, 0%, 0%, 1), but the change is real.
  await withAreaAndSlider({ defaultValue: 'hsb(210, 60%, 40%)' }, { channel: 'saturation' }, async ({ channels, brightness, slider }) => {
    await brightness('PageDown', 4);
    assert.deepEqual(channels(), ['60', '0']);
    await slider('ArrowLeft');
    assert.deepEqual(channels(), ['59', '0'], 'the area shows the slider change');
    await brightness('PageUp');
    assert.deepEqual(channels(), ['59', '10'], 'raising brightness keeps the slider change');
  });
});

test('R1.3 ColorArea in a ColorPicker keeps its remembered hue through an alpha-only change', async () => {
  const changes = [];
  await withAreaAndSlider({ defaultValue: '#336699', onChange: (next) => changes.push(next) }, { channel: 'alpha' }, async ({ brightness, slider }) => {
    await brightness('PageDown', 6);
    assert.equal(changes.at(-1), 'rgba(0, 0, 0, 1)');
    await slider('ArrowLeft');
    assert.equal(changes.at(-1), 'rgba(0, 0, 0, 0.99)');
    await brightness('PageUp');
    // Blue at brightness 10 with the new alpha; without the remembered hue it would be the gray rgba(26, 26, 26, 0.99).
    assert.equal(changes.at(-1), 'rgba(8, 17, 26, 0.99)');
  });
});

test('R1.3 scalar composites preserve string and numeric callbacks with disabled guards', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(ComboBox, { label: 'City', items: [{ id: 'mel', label: React.createElement('strong', null, 'Melbourne') }, 'Sydney'], defaultSelectedId: 'mel' }),
      React.createElement(RadioGroup, { label: 'Plan', value: 'pro', options: [{ value: 'basic', label: 'Basic' }, { value: 'pro', label: 'Pro' }] }),
      React.createElement(Slider, { label: 'Volume', defaultValue: 1, min: 0, max: 3 }),
    )));
    assert.ok(container.querySelector('.muxui-combo-box input'));
    assert.ok(container.querySelector('.muxui-combo-box__trigger'));
    const comboArrow = container.querySelector('svg.muxui-combo-box__arrow');
    assert.ok(comboArrow);
    assert.equal(comboArrow.getAttribute('aria-hidden'), 'true');
    assert.equal(comboArrow.querySelector('path')?.getAttribute('d'), 'm6 9 6 6 6-6');
    assert.equal(container.querySelectorAll('.muxui-radio-group__radio').length, 2);
    assert.equal(container.querySelector('input[type="range"]').value, '1');
    assert.equal(container.querySelector('.muxui-radio-group__radio input[value="pro"]').checked, true);
    assert.equal(container.querySelector('.muxui-combo-box input').value, 'Melbourne');

    document.activeElement?.blur();
    await act(async () => root.render(null));
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(ComboBox, { label: 'Disabled city', disabled: true, items: ['Melbourne'] }),
      React.createElement(RadioGroup, { label: 'Disabled plan', disabled: true, value: 'pro', options: [{ value: 'basic', label: 'Basic' }, { value: 'pro', label: 'Pro' }] }),
      React.createElement(Slider, { label: 'Disabled volume', disabled: true, defaultValue: 1 }),
    )));
    const disabledComboInput = container.querySelector('.muxui-combo-box input');
    assert.equal(disabledComboInput.disabled, true);
    assert.equal(container.querySelector('.muxui-radio-group__radio input').disabled, true);
    const disabledSlider = container.querySelector('input[type="range"]');
    assert.equal(disabledSlider.disabled, true);
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

// React DOM loads before jsdom here, so it detects text edits through its
// keyup value-polling fallback instead of input events.
function typeInto(input, text) {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
  input.dispatchEvent(new KeyboardEvent('keyup', { key: text.at(-1), bubbles: true }));
}

// Deletes the text one character at a time, as a user pressing Backspace does.
async function backspaceAll(input) {
  for (let length = input.value.length - 1; length >= 0; length -= 1) await act(async () => typeInto(input, input.value.slice(0, length)));
}

function keyPress(target, key) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
}

test('R1.3 ComboBox selects, filters, submits, and keeps disabled and read-only items inert', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  // Named forms submit the item id, not item.value.
  const items = [{ id: 'red', label: 'Red' }, { id: 'green', label: 'Green', disabled: true }, { id: 'blue', label: 'Blue', value: 'b' }];
  const options = () => [...document.querySelectorAll('.muxui-combo-box__option')];
  const option = (label) => options().find((candidate) => candidate.textContent === label);
  const input = () => container.querySelector('.muxui-combo-box input');
  const open = async () => act(async () => container.querySelector('.muxui-combo-box__trigger').click());
  const selections = [];
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(ComboBox, { label: 'Color', name: 'color', items, onSelect: (item) => selections.push(item?.id), onChange: (value) => changes.push(value) })));
    await open();
    assert.deepEqual(options().map((candidate) => candidate.textContent), ['Red', 'Green', 'Blue']);
    assert.equal(option('Green').getAttribute('aria-disabled'), 'true');
    await act(async () => option('Green').click());
    assert.deepEqual(selections, []);
    assert.equal(input().value, '');
    assert.deepEqual([...new FormData(form).getAll('color')], ['']);
    await act(async () => option('Blue').click());
    assert.deepEqual(selections, ['blue']);
    assert.equal(input().value, 'Blue');
    assert.deepEqual([...new FormData(form).getAll('color')], ['blue']);

    // Keyboard navigation skips the disabled option.
    await act(async () => input().focus());
    const active = () => document.getElementById(input().getAttribute('aria-activedescendant'))?.textContent;
    await act(async () => keyPress(input(), 'ArrowDown'));
    await act(async () => keyPress(input(), 'ArrowDown'));
    assert.equal(active(), 'Red');
    await act(async () => keyPress(input(), 'ArrowDown'));
    assert.equal(active(), 'Blue');
    await act(async () => keyPress(input(), 'ArrowUp'));
    assert.equal(active(), 'Red');
    await act(async () => keyPress(input(), 'Enter'));
    assert.deepEqual(selections, ['blue', 'red']);
    assert.equal(input().value, 'Red');
    assert.deepEqual([...new FormData(form).getAll('color')], ['red']);

    // Typing reports the input text and filters the open options.
    await act(async () => typeInto(input(), 'bl'));
    assert.equal(changes.at(-1), 'bl');
    assert.deepEqual(options().map((candidate) => candidate.textContent), ['Blue']);
    await act(async () => input().blur());

    // Controlled input text and selection follow their props.
    const controlledChanges = [];
    const controlledSelections = [];
    await act(async () => root.render(React.createElement(ComboBox, { key: 'controlled', label: 'Color', name: 'color', items, value: 'Blue', selectedId: 'blue', onSelect: (item) => controlledSelections.push(item?.id), onChange: (value) => controlledChanges.push(value) })));
    assert.equal(input().value, 'Blue');
    assert.deepEqual([...new FormData(form).getAll('color')], ['blue']);
    await act(async () => typeInto(input(), 'Re'));
    assert.deepEqual(controlledChanges, ['Re']);
    assert.equal(input().value, 'Blue');
    await act(async () => input().blur());

    // Read-only keeps the value and blocks selection and text callbacks.
    const readOnlyCalls = [];
    await act(async () => root.render(React.createElement(ComboBox, { key: 'read-only', label: 'Color', name: 'color', items, readOnly: true, defaultSelectedId: 'red', onSelect: (item) => readOnlyCalls.push(['select', item?.id]), onChange: (value) => readOnlyCalls.push(['change', value]) })));
    assert.equal(input().value, 'Red');
    assert.equal(input().readOnly, true);
    await open();
    await act(async () => option('Blue')?.click());
    await act(async () => typeInto(input(), 'Bl'));
    assert.deepEqual(readOnlyCalls, []);
    assert.deepEqual([...new FormData(form).getAll('color')], ['red']);
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

// Controls the text, the selection, both, or neither, the way an application would.
function ComboBoxClearHarness({ controlText, controlSelection, items, log, initialId = null }) {
  const [text, setText] = React.useState('');
  const [selectedId, setSelectedId] = React.useState(initialId);
  return React.createElement(ComboBox, {
    label: 'Color',
    name: 'color',
    items,
    ...(controlText ? { value: text, onChange: setText } : {}),
    ...(controlSelection ? { selectedId } : {}),
    onSelect: (item) => {
      log.push(item?.id);
      if (controlSelection) setSelectedId(item?.id ?? null);
      // With both controlled, React Aria leaves the text to the application.
      if (controlText && controlSelection) setText(item === undefined ? '' : String(item.label));
    },
  });
}

// The component test selector reads literal test titles, so each control mode has its own test() call.
async function comboBoxClearsSelection(control) {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const items = [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }];
  const input = () => container.querySelector('.muxui-combo-box input');
  const submitted = () => [...new FormData(form).getAll('color')];
  const log = [];
  try {
    await act(async () => root.render(React.createElement(ComboBoxClearHarness, { items, log, ...control })));
    await act(async () => container.querySelector('.muxui-combo-box__trigger').click());
    await act(async () => [...document.querySelectorAll('.muxui-combo-box__option')].find((option) => option.textContent === 'Blue').click());
    assert.deepEqual(log, ['blue']);
    assert.equal(input().value, 'Blue');
    assert.deepEqual(submitted(), ['blue']);

    await backspaceAll(input());
    assert.deepEqual(log, ['blue', undefined], 'clearing reports no item once');
    assert.equal(input().value, '');
    assert.deepEqual(submitted(), [''], 'the form submits an empty value');
    await act(async () => input().blur());
    assert.deepEqual(log, ['blue', undefined], 'leaving the field reports nothing more');
    assert.deepEqual(submitted(), ['']);
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
}

test('R1.3 ComboBox calls onSelect with no item once when the selection clears (uncontrolled)', () => comboBoxClearsSelection({ controlText: false, controlSelection: false }));
test('R1.3 ComboBox calls onSelect with no item once when the selection clears (text controlled)', () => comboBoxClearsSelection({ controlText: true, controlSelection: false }));
test('R1.3 ComboBox calls onSelect with no item once when the selection clears (selection controlled)', () => comboBoxClearsSelection({ controlText: false, controlSelection: true }));
test('R1.3 ComboBox calls onSelect with no item once when the selection clears (text and selection controlled)', () => comboBoxClearsSelection({ controlText: true, controlSelection: true }));

test('R1.3 ComboBox selectedId null is a controlled field with no selection', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const items = [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }];
  const input = () => container.querySelector('.muxui-combo-box input');
  const submitted = () => [...new FormData(form).getAll('color')];
  const render = (props) => act(async () => root.render(React.createElement(ComboBox, { label: 'Color', name: 'color', items, ...props })));
  const selectedOptions = () => [...document.querySelectorAll('.muxui-combo-box__option[aria-selected="true"]')];
  try {
    await render({ selectedId: null });
    assert.equal(input().value, '');
    assert.deepEqual(submitted(), ['']);
    await act(async () => container.querySelector('.muxui-combo-box__trigger').click());
    assert.deepEqual(selectedOptions(), []);
    await act(async () => input().blur());

    // The application moves a controlled selection and an uncontrolled input follows it, back to empty.
    await render({ selectedId: 'blue' });
    assert.equal(input().value, 'Blue');
    assert.deepEqual(submitted(), ['blue']);
    await render({ selectedId: null });
    assert.equal(input().value, '');
    assert.deepEqual(submitted(), ['']);

    // A controlled text keeps its own text while the selection is empty.
    await render({ key: 'text', selectedId: null, value: 'Re', onChange() {} });
    assert.equal(input().value, 'Re');
    assert.deepEqual(submitted(), ['']);
    await act(async () => container.querySelector('.muxui-combo-box__trigger').click());
    assert.deepEqual(selectedOptions(), []);
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 ComboBox text that matches no option is not a cleared selection', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const items = [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }];
  const input = () => container.querySelector('.muxui-combo-box input');
  const submitted = () => [...new FormData(form).getAll('color')];
  try {
    // Over a selection: the selection stays until the field is left, then the input restores its label.
    const kept = [];
    await act(async () => root.render(React.createElement(ComboBoxClearHarness, { key: 'kept', items, log: kept, controlText: false, controlSelection: false })));
    await act(async () => container.querySelector('.muxui-combo-box__trigger').click());
    await act(async () => [...document.querySelectorAll('.muxui-combo-box__option')].find((option) => option.textContent === 'Blue').click());
    await act(async () => typeInto(input(), 'zzz'));
    assert.deepEqual(kept, ['blue']);
    assert.deepEqual(submitted(), ['blue']);
    await act(async () => input().blur());
    assert.deepEqual(kept, ['blue']);
    assert.equal(input().value, 'Blue');
    assert.deepEqual(submitted(), ['blue']);

    // With no selection there is nothing to clear, whichever props are controlled.
    for (const [mode, control] of [['uncontrolled', { controlText: false, controlSelection: false }], ['controlled', { controlText: true, controlSelection: true }]]) {
      const log = [];
      await act(async () => root.render(React.createElement(ComboBoxClearHarness, { key: mode, items, log, ...control })));
      await act(async () => typeInto(input(), 'zzz'));
      await act(async () => input().blur());
      assert.deepEqual(log, [], `${mode}: no clear is reported`);
      assert.deepEqual(submitted(), [''], mode);
    }
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 ComboBox rejects an empty-string selectedId and defaultSelectedId', () => {
  const items = [{ id: 'red', label: 'Red' }];
  assert.throws(() => renderToString(React.createElement(ComboBox, { label: 'Color', items, selectedId: '' })), /ComboBox selectedId .*null/u);
  assert.throws(() => renderToString(React.createElement(ComboBox, { label: 'Color', items, defaultSelectedId: '' })), /ComboBox defaultSelectedId/u);
});

test('R1.3 errorMessage shows only while Select, ComboBox, or ColorField is invalid', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const errors = () => [...container.querySelectorAll('.muxui-field-error')].map((node) => node.textContent);
  const fields = (props) => React.createElement(React.Fragment, null,
    React.createElement(Select, { label: 'Select', name: 'select', items: [{ id: 'red', label: 'Red' }], errorMessage: 'Pick a colour', ...props.select }),
    React.createElement(ComboBox, { label: 'Combo', name: 'combo', items: [{ id: 'red', label: 'Red' }], errorMessage: 'Pick a city', ...props.combo }),
    React.createElement(ColorField, { label: 'Colour', name: 'colour', errorMessage: 'Enter a colour', ...props.color }));
  try {
    // A valid value with errorMessage alone submits and shows no error.
    await act(async () => root.render(fields({ select: { defaultValue: 'red' }, combo: { defaultSelectedId: 'red' }, color: { defaultValue: '#ff0000' } })));
    assert.equal(form.checkValidity(), true);
    assert.deepEqual(errors(), []);
    assert.equal(container.querySelectorAll('[data-muxui-state-invalid]').length, 0);

    // The failed required direction is proven in test/browser/form-fields.test.mjs;
    // native invalid events do not commit React Aria validation in this jsdom setup.
    // invalid still shows the message without a validation failure.
    await act(async () => root.render(fields({ select: { key: 'i', invalid: true, defaultValue: 'red' }, combo: { key: 'i', invalid: true }, color: { key: 'i', invalid: true } })));
    assert.equal(errors().length, 3);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('Slider exposes disabled state on its labelled group while preserving thumb semantics', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(Slider, {
      label: 'Disabled volume', disabled: true, defaultValue: 1, min: 0, max: 3,
    })));
    const slider = container.querySelector('.muxui-slider');
    const input = slider?.querySelector('input[type="range"]');
    assert.equal(slider?.getAttribute('role'), 'group');
    assert.equal(slider?.getAttribute('aria-disabled'), 'true');
    assert.equal(slider?.getAttribute('data-muxui-state-disabled'), 'true');
    assert.equal(slider?.querySelector('.muxui-field-label')?.textContent, 'Disabled volume');
    assert.equal(slider?.querySelector('.muxui-slider__output')?.textContent, '1');
    assert.equal(input?.disabled, true);
    assert.equal(input?.getAttribute('aria-labelledby')?.includes(slider?.querySelector('.muxui-field-label')?.id ?? ''), true);

    await act(async () => root.render(React.createElement(Slider, {
      label: 'Enabled volume', defaultValue: 1, min: 0, max: 3,
    })));
    assert.equal(container.querySelector('.muxui-slider')?.hasAttribute('aria-disabled'), false);
    assert.equal(container.querySelector('input[type="range"]')?.disabled, false);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 RadioGroup owns selected indicator and read-only focus semantics', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(RadioGroup, {
      label: 'Plan', defaultValue: 'pro', options: [
        { value: 'basic', label: 'Basic' },
        { value: 'pro', label: 'Pro' },
        { value: 'legacy', label: 'Legacy', disabled: true },
      ],
    })));
    const radios = [...container.querySelectorAll('.muxui-radio-group__radio')];
    assert.equal(radios.length, 3);
    assert.equal(container.querySelectorAll('.muxui-radio-group__indicator').length, 3);
    assert.equal(radios[1].getAttribute('data-muxui-state-selected'), 'true');
    assert.equal(radios[1].querySelector('.muxui-radio-group__indicator')?.getAttribute('aria-hidden'), 'true');
    assert.equal(radios[0].querySelector('input').disabled, false);
    assert.equal(radios[2].querySelector('input').disabled, true);

    const selectedInput = radios[1].querySelector('input');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      selectedInput.focus();
    });
    assert.equal(document.activeElement, selectedInput);
    assert.equal(radios[1].getAttribute('data-muxui-state-focus-visible'), 'true');

    const changes = [];
    await act(async () => root.render(null));
    await act(async () => root.render(React.createElement(RadioGroup, {
      label: 'Read-only plan', readOnly: true, defaultValue: 'basic', onChange: (value) => changes.push(value), options: [
        { value: 'basic', label: 'Basic' },
        { value: 'pro', label: 'Pro' },
      ],
    })));
    const readOnlyGroup = container.querySelector('[role="radiogroup"]');
    const readOnlyRadios = [...container.querySelectorAll('.muxui-radio-group__radio')];
    const readOnlyInputs = readOnlyRadios.map((radio) => radio.querySelector('input'));
    assert.equal(readOnlyGroup.getAttribute('aria-readonly'), 'true');
    assert.equal(readOnlyRadios.every((radio) => radio.getAttribute('data-muxui-state-read-only') === 'true'), true);
    assert.equal(readOnlyInputs[0].disabled, false);
    assert.equal(readOnlyInputs[0].tabIndex, 0);
    assert.equal(readOnlyInputs[1].tabIndex, -1);
    await act(async () => readOnlyRadios[1].click());
    assert.deepEqual(changes, []);
    assert.equal(readOnlyInputs[0].checked, true);
    assert.equal(readOnlyInputs[1].checked, false);

    await act(async () => root.render(React.createElement(RadioGroup, {
      label: 'Disabled plan', disabled: true, defaultValue: 'basic', options: [
        { value: 'basic', label: 'Basic' },
        { value: 'pro', label: 'Pro' },
      ],
    })));
    assert.equal(container.querySelector('[role="radiogroup"]').getAttribute('aria-disabled'), 'true');
    assert.equal([...container.querySelectorAll('.muxui-radio-group__radio input')].every((input) => input.disabled), true);
    assert.equal([...container.querySelectorAll('.muxui-radio-group__radio')].every((radio) => radio.getAttribute('data-muxui-state-disabled') === 'true'), true);
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 named RadioGroup and Slider submit their values and restore defaults on reset', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const entries = () => [...new FormData(form).entries()];
  try {
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(RadioGroup, { label: 'Plan', name: 'plan', defaultValue: 'basic', options: [{ value: 'basic', label: 'Basic' }, { value: 'pro', label: 'Pro' }] }),
      React.createElement(Slider, { label: 'Volume', name: 'volume', defaultValue: 40 }),
    )));
    assert.deepEqual(entries(), [['plan', 'basic'], ['volume', '40']]);
    await act(async () => container.querySelector('input[type="radio"][value="pro"]').click());
    const slider = container.querySelector('input[type="range"]');
    await act(async () => slider.focus());
    await act(async () => {
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true, cancelable: true }));
      slider.dispatchEvent(new KeyboardEvent('keyup', { key: 'PageUp', bubbles: true, cancelable: true }));
    });
    assert.deepEqual(entries(), [['plan', 'pro'], ['volume', '50']]);
    await act(async () => form.reset());
    assert.deepEqual(entries(), [['plan', 'basic'], ['volume', '40']]);
    assert.equal(container.querySelector('input[type="radio"][value="basic"]').checked, true);
  } finally {
    document.activeElement?.blur();
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 field collections keep unsupported props out of public DOM surfaces', () => {
  const radio = renderToString(React.createElement(RadioGroup, {
    label: 'Plan', options: [{ value: 'pro', label: 'Pro' }],
    description: 'RADIO_DESCRIPTION', errorMessage: 'RADIO_ERROR', 'data-leak': 'RADIO_LEAK',
  }));
  assert.ok(hasClassToken(radio, 'muxui-radio-group'));
  assert.doesNotMatch(radio, /RADIO_(?:DESCRIPTION|ERROR|LEAK)/u);

  const tag = renderToString(React.createElement(TagGroup, {
    label: 'Tags', items: [{ id: 'one', label: 'One' }],
    description: 'TAG_DESCRIPTION', errorMessage: 'TAG_ERROR', readOnly: true, required: true, invalid: true, 'data-leak': 'TAG_LEAK',
  }));
  assert.ok(hasClassToken(tag, 'muxui-tag-group'));
  assert.doesNotMatch(tag, /TAG_(?:DESCRIPTION|ERROR|LEAK)/u);

  const token = renderToString(React.createElement(TokenField, {
    label: 'Tags', defaultValue: ['Design', 'Product research'],
    description: 'TOKEN_DESCRIPTION', errorMessage: 'TOKEN_ERROR', required: true, invalid: true, 'data-leak': 'TOKEN_LEAK',
  }));
  assert.ok(hasClassToken(token, 'muxui-token-field'));
  assert.equal((token.match(/class="muxui-token-field__token"/gu) ?? []).length, 2, 'TokenField SSR keeps both canonical token affordances');
  assert.doesNotMatch(token, /TOKEN_(?:DESCRIPTION|ERROR|LEAK)/u);
});

test('R1.3 menu, table, and tag actions return normalized MuxUI items', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const actions = [];
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(Menu, { 'aria-label': 'Actions', items: [{ id: 'edit', label: React.createElement('strong', null, 'Edit') }], onAction: (item) => actions.push(['menu', item.id]) }),
      React.createElement(Table, { 'aria-label': 'People', columns: [{ id: 'name', label: 'Name', isRowHeader: true }], rows: [{ id: 'ada', name: 'Ada' }], selectionMode: 'single', onRowAction: (row) => actions.push(['table', row.id]) }),
      React.createElement(TagGroup, { label: 'Tags', items: [{ id: 'one', label: 'One' }], onAction: (item) => actions.push(['tag', item.id]), onRemove: (items) => actions.push(['remove', items.map((item) => item.id).join(',')]) }),
    )));
    assert.equal(container.querySelectorAll('[role="menuitem"]').length, 1);
    assert.equal(container.querySelector('[role="menuitem"]').textContent, 'Edit');
    assert.equal(container.querySelectorAll('[role="row"]').length, 3);
    assert.equal(container.querySelectorAll('.muxui-table__cell').length, 1);
    assert.equal(container.querySelectorAll('.muxui-tag-group__tag').length, 1);
    await act(async () => container.querySelector('[role="menuitem"]').click());
    await act(async () => container.querySelector('.muxui-table__row').click());
    await act(async () => container.querySelector('.muxui-tag-group__tag').click());
    await act(async () => container.querySelector('.muxui-tag-group__remove').click());
    assert.deepEqual(actions, [['menu', 'edit'], ['table', 'ada'], ['tag', 'one'], ['remove', 'one']]);

    // Without onRemove, tags neither announce nor handle removal.
    await act(async () => root.render(React.createElement(TagGroup, { label: 'Fixed tags', items: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }] })));
    const fixedTag = container.querySelector('.muxui-tag-group__tag');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      fixedTag.focus();
    });
    assert.equal(document.activeElement, fixedTag);
    assert.equal(fixedTag.hasAttribute('data-allows-removing'), false);
    const describedBy = fixedTag.getAttribute('aria-describedby');
    assert.doesNotMatch(describedBy ? describedBy.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '', /remove/iu);
    for (const key of ['Delete', 'Backspace']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      await act(async () => fixedTag.dispatchEvent(event));
      assert.equal(event.defaultPrevented, false, `${key} is not handled without onRemove`);
    }
    assert.equal(container.querySelectorAll('.muxui-tag-group__tag').length, 2);
    assert.equal(container.querySelector('.muxui-tag-group__remove'), null);

    const disabledActions = [];
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(Menu, { 'aria-label': 'Disabled actions', disabled: true, items: [{ id: 'edit', label: 'Edit' }], onAction: (item) => disabledActions.push(['menu', item.id]) }),
      React.createElement(Table, { 'aria-label': 'Disabled people', disabled: true, columns: [{ id: 'name', label: 'Name', isRowHeader: true }], rows: [{ id: 'ada', name: 'Ada' }], onRowAction: (row) => disabledActions.push(['table', row.id]) }),
      React.createElement(TagGroup, { label: 'Disabled tags', disabled: true, items: [{ id: 'one', label: 'One' }], onAction: (item) => disabledActions.push(['tag', item.id]), onRemove: (items) => disabledActions.push(['remove', items.map((item) => item.id).join(',')]) }),
    )));
    await act(async () => container.querySelector('[role="menuitem"]').click());
    await act(async () => container.querySelector('.muxui-table__row').click());
    await act(async () => container.querySelector('.muxui-tag-group__tag').click());
    await act(async () => container.querySelector('.muxui-tag-group__remove').click());
    assert.deepEqual(disabledActions, []);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup resolves colours and variants, and rejects unknown ones', () => {
  const tags = (props) => [...renderToString(React.createElement(TagGroup, { label: 'Tags', ...props })).matchAll(/data-muxui-color="(\w+)" data-muxui-variant="(\w+)"/gu)].map(([, color, variant]) => `${color} ${variant}`);
  assert.deepEqual(tags({ items: ['One'] }), ['neutral soft']);
  assert.deepEqual(tags({ items: ['One', { id: 'two', label: 'Two', color: 'red' }], color: 'brand', variant: 'dot' }), ['brand dot', 'red dot'], 'an item colour wins over the group colour');
  assert.throws(() => tags({ items: ['One'], color: 'crimson' }), /TagGroup color must be one of/u);
  assert.throws(() => tags({ items: ['One'], variant: 'filled' }), /TagGroup variant must be one of/u);
  assert.throws(() => tags({ items: [{ id: 'one', label: 'One', color: 'crimson' }] }), /TagGroup item color must be one of/u);
});

test('R1.3 TagGroup selects tags and reports the selected ids as a Set', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }, { id: 'three', label: 'Three', disabled: true }];
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  // A new key remounts the group, so each scenario starts from its own defaults.
  const render = (key, props) => act(async () => root.render(React.createElement(TagGroup, { key, label: 'Tags', items, ...props })));
  const reports = [];
  try {
    await render('none', { onSelectionChange: (keys) => reports.push([...keys]) });
    await act(async () => tag('One').click());
    assert.deepEqual([selected(), reports], [[], []], 'tags are not selectable by default');

    // From an empty selection a press selects, a second press clears it, and the next press selects again.
    for (const selectionMode of ['single', 'multiple']) {
      reports.length = 0;
      await render(`empty-${selectionMode}`, { selectionMode, onSelectionChange: (keys) => reports.push([...keys]) });
      await act(async () => tag('One').click());
      await act(async () => tag('One').click());
      await act(async () => tag('One').click());
      assert.deepEqual([reports, selected()], [[['one'], [], ['one']], ['One']], `${selectionMode}: selects from empty, clears, and selects again`);
    }

    await render('single', { selectionMode: 'single', defaultSelectedKeys: new Set(['one']), onSelectionChange: (keys) => reports.push([...keys]) });
    assert.deepEqual(selected(), ['One']);
    await act(async () => tag('Two').click());
    assert.deepEqual([selected(), reports.at(-1)], [['Two'], ['two']], 'single selection replaces the selected tag');
    await act(async () => tag('Three').click());
    assert.deepEqual(selected(), ['Two'], 'a disabled tag cannot be selected');

    // A controlled group shows only what it is given; the application applies the reported Set.
    reports.length = 0;
    await render('controlled', { selectionMode: 'multiple', selectedKeys: new Set(['one']), onSelectionChange: (keys) => reports.push(keys) });
    await act(async () => tag('Two').click());
    assert.ok(reports[0] instanceof Set);
    assert.deepEqual([...reports[0]], ['one', 'two']);
    assert.deepEqual(selected(), ['One'], 'a controlled group waits for selectedKeys');

    reports.length = 0;
    await render('disabled', { selectionMode: 'multiple', defaultSelectedKeys: new Set(['one']), disabled: true, onSelectionChange: (keys) => reports.push(keys) });
    await act(async () => tag('Two').click());
    assert.deepEqual([selected(), reports], [['One'], []], 'a disabled group does not select or report');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup with onAction runs it while nothing is selected and selects once something is', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  const log = [];
  try {
    await act(async () => root.render(React.createElement(TagGroup, {
      label: 'Tags', items: ['One', 'Two'], selectionMode: 'multiple',
      onAction: (item) => log.push(['action', item.id]), onSelectionChange: (keys) => log.push(['select', [...keys]]),
    })));
    await act(async () => tag('One').click());
    assert.deepEqual([log, selected()], [[['action', 'One']], []], 'a press runs the action while nothing is selected');

    // Space selects even with an action, and from then on a press toggles selection instead of running the action.
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); tag('One').focus(); });
    await act(async () => tag('One').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })));
    await act(async () => tag('One').dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true })));
    await act(async () => tag('Two').click());
    assert.deepEqual([log.slice(1), selected()], [[['select', ['One']], ['select', ['One', 'Two']]], ['One', 'Two']]);

    // Clearing the selection hands a press back to the action.
    await act(async () => tag('One').click());
    await act(async () => tag('Two').click());
    await act(async () => tag('Two').click());
    assert.deepEqual([log.at(-1), selected()], [['action', 'Two'], []]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup drops a removed tag from its own selection', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  const log = [];
  // The application owns the items; the group owns the selection.
  function Filters() {
    const [items, setItems] = React.useState(['One', 'Two']);
    return React.createElement(TagGroup, {
      label: 'Tags', items, selectionMode: 'multiple', defaultSelectedKeys: new Set(['One']),
      onRemove: (removed) => setItems((current) => current.filter((item) => !removed.some(({ id }) => id === item))),
      onAction: (item) => log.push(['action', item.id]),
      onSelectionChange: (keys) => log.push(['select', [...keys]]),
    });
  }
  try {
    await act(async () => root.render(React.createElement(Filters)));
    assert.deepEqual(selected(), ['One']);
    await act(async () => tag('One').querySelector('.muxui-tag-group__remove').click());
    assert.deepEqual([[...container.querySelectorAll('.muxui-tag-group__tag')].map((node) => node.textContent), selected(), log], [['Two'], [], []]);

    // The selection is empty, so a press runs the action rather than toggling a lingering 'One'.
    await act(async () => tag('Two').click());
    assert.deepEqual(log, [['action', 'Two']]);

    // Space selects, and the report holds only the current tag.
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); tag('Two').focus(); });
    await act(async () => tag('Two').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })));
    await act(async () => tag('Two').dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true })));
    await act(async () => tag('Two').click());
    assert.deepEqual(log.slice(1), [['select', ['Two']], ['select', []]]);

    // Emptied again, presses go back to the action.
    await act(async () => tag('Two').click());
    assert.deepEqual(log.at(-1), ['action', 'Two']);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// React Aria hands onRemove every selected tag the key press removes, a disabled one among them when it is selected, so the group
// reports only the enabled tags and a disabled tag can never be removed through the selection.
test('R1.3 TagGroup reports only the enabled tags among the removed ones', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const removed = [];
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent.startsWith(name));
  const items = [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta', disabled: true }, { id: 'c', label: 'Gamma' }];
  try {
    await act(async () => root.render(React.createElement(TagGroup, {
      label: 'Tags', items, selectionMode: 'multiple', selectedKeys: new Set(['a', 'b']), onSelectionChange() {},
      onRemove: (list) => removed.push(list.map((item) => item.id)),
    })));
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); tag('Alpha').focus(); });
    await pressKey('Delete');
    assert.deepEqual(removed, [['a']]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// Dispatches a key to the focused element the way a browser delivers it: keydown, then keyup.
async function pressKey(name, init = {}) {
  const target = document.activeElement;
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init })); });
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keyup', { key: name, bubbles: true, cancelable: true, ...init })); });
}

test('R1.3 TagGroup keeps React Aria range selection in an uncontrolled multiple group', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  try {
    await act(async () => root.render(React.createElement(TagGroup, { label: 'Tags', items: ['One', 'Two', 'Three'], selectionMode: 'multiple' })));
    await act(async () => tag('One').click());
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); tag('One').focus(); });
    await pressKey('ArrowRight', { shiftKey: true });
    await pressKey('ArrowRight', { shiftKey: true });
    assert.deepEqual(selected(), ['One', 'Two', 'Three'], 'Shift+Right extends from the anchor');
    await pressKey('ArrowLeft', { shiftKey: true });
    assert.deepEqual(selected(), ['One', 'Two'], 'Shift+Left shrinks back toward the anchor');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup keeps select-all in an uncontrolled multiple group', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  const reports = [];
  const render = (items) => act(async () => root.render(React.createElement(TagGroup, {
    label: 'Tags', items, selectionMode: 'multiple', onSelectionChange: (keys) => reports.push([...keys]),
  })));
  try {
    await render(['One', 'Two', 'Three']);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); tag('One').focus(); });
    await pressKey('a', { ctrlKey: true });
    assert.deepEqual([selected(), reports.at(-1)], [['One', 'Two', 'Three'], ['One', 'Two', 'Three']], 'the application gets the ids');

    // A tag added after select-all is selected too, and no report is made for it.
    await render(['One', 'Two', 'Three', 'Four']);
    assert.deepEqual([selected(), reports.length], [['One', 'Two', 'Three', 'Four'], 1]);

    // Shift+Right from select-all selects only the tag it lands on.
    await pressKey('ArrowRight', { shiftKey: true });
    assert.deepEqual(selected(), ['Two']);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup hands the application a copy of the selection', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  const reports = [];
  try {
    await act(async () => root.render(React.createElement(TagGroup, {
      label: 'Tags', items: ['One', 'Two'], selectionMode: 'multiple',
      // A callback that empties the Set it is given must not empty the group.
      onSelectionChange: (keys) => { reports.push([...keys]); keys.clear(); },
    })));
    await act(async () => tag('One').click());
    assert.deepEqual(selected(), ['One']);
    await act(async () => tag('Two').click());
    assert.deepEqual([selected(), reports], [['One', 'Two'], [['One'], ['One', 'Two']]]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup applies defaultSelectedKeys to items that arrive after mount', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  const render = (items) => act(async () => root.render(React.createElement(TagGroup, {
    label: 'Tags', items, selectionMode: 'multiple', defaultSelectedKeys: new Set(['One']),
  })));
  try {
    await render([]);
    await render(['One', 'Two']);
    assert.deepEqual(selected(), ['One'], 'a default waits for its item; it is not a removal');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TagGroup forgets a removed tag that was only a range anchor', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const tag = (name) => [...container.querySelectorAll('.muxui-tag-group__tag')].find((node) => node.textContent === name);
  const selected = () => [...container.querySelectorAll('.muxui-tag-group__tag[data-muxui-state-selected]')].map((node) => node.textContent);
  const render = (items) => act(async () => root.render(React.createElement(TagGroup, { label: 'Tags', items, selectionMode: 'multiple' })));
  try {
    await render(['One', 'Two', 'Three', 'Four']);
    await act(async () => tag('One').click());
    await act(async () => tag('Two').click());
    await act(async () => tag('Two').click());
    assert.deepEqual(selected(), ['One']);

    // Two is deselected but may still anchor the range. Removing it must not leave a stale anchor behind.
    await render(['One', 'Three', 'Four']);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); tag('One').focus(); });
    await pressKey('ArrowRight', { shiftKey: true });
    await pressKey('ArrowRight', { shiftKey: true });
    assert.deepEqual(selected(), ['One', 'Three', 'Four'], 'Shift+Right extends from One across the remaining tags');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 collections keep disabled items inert and preserve composite anatomy', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const actions = [];
  try {
    await act(async () => root.render(React.createElement(ListBox, {
      'aria-label': 'Files',
      items: [{ id: 'active', label: React.createElement('strong', null, 'Active') }, { id: 'blocked', label: 'Blocked', disabled: true }],
      onAction: (item) => actions.push(item?.id),
    })));
    assert.equal(container.querySelectorAll('[role="option"]').length, 2);
    assert.equal(container.querySelector('[role="option"]').textContent, 'Active');
    assert.equal(container.querySelector('[role="option"][data-muxui-state-disabled]')?.getAttribute('aria-disabled'), 'true');
    await act(async () => container.querySelector('[role="option"][data-muxui-state-disabled]').click());
    assert.deepEqual(actions, []);

    await act(async () => root.render(React.createElement(Tabs, {
      'aria-label': 'Sections',
      items: [{ id: 'one', label: React.createElement('span', null, 'One'), panel: React.createElement('p', null, 'Panel one') }, { id: 'two', label: 'Two', panel: 'Panel two' }],
    })));
    assert.equal(container.querySelectorAll('[role="tab"]').length, 2);
    assert.equal(container.querySelectorAll('[role="tabpanel"]').length, 1);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 collection items expose keyboard focus-visible state when unselected', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = [{ id: 'first', label: 'First' }, { id: 'second', label: 'Second' }];
  const cases = [
    {
      component: React.createElement(ListBox, { 'aria-label': 'List', selectionMode: 'none', items }),
      selector: '[role="listbox"] [role="option"]',
    },
    {
      component: React.createElement(GridList, { 'aria-label': 'Grid', selectionMode: 'none', items }),
      selector: '[role="grid"] [role="row"]',
    },
    {
      component: React.createElement(ColorSwatchPicker, { 'aria-label': 'Palette', items: [{ id: 'red', color: '#ff0000' }, { id: 'blue', color: '#0000ff' }] }),
      selector: '.muxui-color-swatch-picker__item',
    },
    {
      component: React.createElement(Table, { 'aria-label': 'People', selectionMode: 'none', columns: [{ id: 'name', label: 'Name', isRowHeader: true }], rows: [{ id: 'ada', name: 'Ada' }, { id: 'grace', name: 'Grace' }] }),
      selector: '.muxui-table__row',
    },
  ];
  try {
    for (const { component, selector } of cases) {
      await act(async () => root.render(component));
      const target = container.querySelector(selector);
      assert.ok(target);
      assert.notEqual(target.getAttribute('aria-selected'), 'true');
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        target.focus();
      });
      assert.equal(document.activeElement, target);
      assert.equal(target.getAttribute('data-muxui-state-focus-visible'), 'true');
    }
  } finally {
    await act(async () => document.activeElement?.blur());
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 Select renders normalized options and submits the selected MuxUI value', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(Select, {
      label: 'Color',
      items: [{ id: 'red', label: React.createElement('strong', null, 'Red') }, { id: 'blue', label: 'Blue' }],
      defaultValue: 'blue',
      name: 'color',
      onChange: (value) => changes.push(value),
    })));
    assert.match(container.querySelector('.muxui-select__value').textContent, /Blue/u);
    await act(async () => container.querySelector('.muxui-select__trigger').click());
    const options = [...document.querySelectorAll('.muxui-select__option')];
    assert.deepEqual(options.map((option) => option.textContent), ['Red', 'Blue']);
    assert.equal(options.find((option) => option.textContent === 'Blue')?.getAttribute('aria-selected'), 'true');
    await act(async () => options[0].click());
    assert.deepEqual(changes, ['red']);
    assert.deepEqual([...new FormData(document.querySelector('#form')).getAll('color')], ['red']);

    await act(async () => root.render(React.createElement(Select, {
      key: 'read-only',
      label: 'Read-only color',
      items: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }],
      defaultValue: 'blue',
      readOnly: true,
      onChange: (value) => changes.push(value),
    })));
    const readOnlyTrigger = container.querySelector('.muxui-select__trigger');
    assert.equal(container.querySelector('.muxui-select')?.getAttribute('data-muxui-state-read-only'), 'true');
    await act(async () => readOnlyTrigger.click());
    await act(async () => document.querySelector('.muxui-select__option')?.click());
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Blue');
    assert.deepEqual(changes, ['red']);

    await act(async () => root.render(React.createElement(Select, {
      key: 'empty-read-only',
      label: 'Empty read-only color',
      items: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }],
      readOnly: true,
      placeholder: 'Choose a color',
      onChange: (value) => changes.push(value),
    })));
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Choose a color');
    const emptyReadOnlyTrigger = container.querySelector('.muxui-select__trigger');
    await act(async () => emptyReadOnlyTrigger.click());
    await act(async () => document.querySelector('.muxui-select__option')?.click());
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Choose a color');

    await act(async () => root.render(React.createElement(Select, {
      key: 'toggle-read-only',
      label: 'Toggle read-only color',
      items: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }],
      defaultValue: 'blue',
      onChange: (value) => changes.push(value),
    })));
    const editableTrigger = container.querySelector('.muxui-select__trigger');
    await act(async () => editableTrigger.click());
    await act(async () => [...document.querySelectorAll('.muxui-select__option')].find((option) => option.textContent === 'Red')?.click());
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Red');
    await act(async () => root.render(React.createElement(Select, {
      key: 'toggle-read-only',
      label: 'Toggle read-only color',
      items: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }],
      readOnly: true,
      placeholder: 'Choose a color',
      onChange: (value) => changes.push(value),
    })));
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Red');
    const toggledReadOnlyTrigger = container.querySelector('.muxui-select__trigger');
    toggledReadOnlyTrigger.focus();
    await act(async () => toggledReadOnlyTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
    await act(async () => toggledReadOnlyTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Red');
    await act(async () => toggledReadOnlyTrigger.click());
    await act(async () => [...document.querySelectorAll('.muxui-select__option')].find((option) => option.textContent === 'Blue')?.click());
    assert.equal(container.querySelector('.muxui-select__value')?.textContent, 'Red');
    assert.deepEqual(changes, ['red', 'red']);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 TokenField owns uncontrolled reset and repeated form entries', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(TokenField, { label: 'Tags', defaultValue: ['alpha', 'beta'], name: 'tags' })));
    const form = document.querySelector('#form');
    const values = () => [...new FormData(form).getAll('tags')];
    assert.deepEqual(values(), ['alpha', 'beta']);
    assert.equal(container.querySelector('[role="textbox"]').getAttribute('aria-readonly'), 'false');
    await act(async () => deleteBeforeInput(container.querySelector('[role="textbox"]')));
    assert.deepEqual(values(), ['alpha']);
    assert.deepEqual(changes, []);
    await act(async () => form.reset());
    assert.deepEqual(values(), ['alpha', 'beta']);
    await act(async () => deleteBeforeInput(container.querySelector('[role="textbox"]')));
    assert.deepEqual(values(), ['alpha']);
    const cancelReset = (event) => event.preventDefault();
    form.addEventListener('reset', cancelReset);
    await act(async () => form.reset());
    form.removeEventListener('reset', cancelReset);
    assert.deepEqual(values(), ['alpha']);
    await act(async () => form.reset());
    assert.deepEqual(values(), ['alpha', 'beta']);

    // An uncontrolled field keeps its mount-time default when its prop changes.
    await act(async () => root.render(React.createElement(TokenField, { label: 'Tags', defaultValue: ['changed'], name: 'tags' })));
    assert.deepEqual(values(), ['alpha', 'beta']);
    await act(async () => deleteBeforeInput(container.querySelector('[role="textbox"]')));
    assert.deepEqual(values(), ['alpha']);
    await act(async () => form.reset());
    assert.deepEqual(values(), ['alpha', 'beta']);

    await act(async () => root.render(React.createElement(TokenField, { key: 'readonly', label: 'Tags', defaultValue: ['readonly'], name: 'tags', readOnly: true, onChange: (value) => changes.push(value) })));
    await act(async () => deleteBeforeInput(container.querySelector('[role="textbox"]')));
    assert.deepEqual(values(), ['readonly']);
    assert.deepEqual(changes, []);
    assert.equal(container.querySelector('[role="textbox"]').getAttribute('aria-readonly'), 'true');

    await act(async () => root.render(React.createElement(TokenField, { key: 'disabled', label: 'Tags', value: ['controlled'], name: 'tags', disabled: true })));
    assert.deepEqual(values(), []);
    assert.equal(container.querySelector('[role="textbox"]').getAttribute('aria-disabled'), 'true');
    await act(async () => deleteBeforeInput(container.querySelector('[role="textbox"]')));
    assert.deepEqual(values(), []);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

function insertTextBeforeInput(node, data) {
  collapseSelection(node);
  return node.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true }));
}

test('R1.3 TokenField keeps typed text beside tokens and reports only token changes', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const values = () => [...new FormData(form).getAll('tags')];
  const textbox = () => container.querySelector('[role="textbox"]');
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(TokenField, { label: 'Tags', defaultValue: ['alpha'], name: 'tags', placeholder: 'Add tag', onChange: (value) => changes.push(value) })));
    assert.equal(textbox().hasAttribute('aria-placeholder'), false);
    assert.equal(container.querySelector('.muxui-token-field__placeholder'), null);
    for (const character of 'beta') await act(async () => insertTextBeforeInput(textbox(), character));
    assert.match(textbox().textContent, /alpha.*beta$/u);
    assert.deepEqual(changes, [], 'text edits do not change the token array');
    assert.deepEqual(values(), ['alpha']);
    for (let index = 0; index < 4; index += 1) await act(async () => deleteBeforeInput(textbox()));
    await act(async () => deleteBeforeInput(textbox()));
    assert.deepEqual(changes, [[]]);
    assert.deepEqual(values(), []);
    assert.equal(textbox().getAttribute('aria-placeholder'), 'Add tag');
    assert.equal(container.querySelector('.muxui-token-field__placeholder')?.textContent, 'Add tag');
    await act(async () => insertTextBeforeInput(textbox(), 'x'));
    assert.equal(textbox().hasAttribute('aria-placeholder'), false);
    assert.equal(container.querySelector('.muxui-token-field__placeholder'), null);

    // A controlled re-render with an equal token array keeps the field value and
    // its draft text. Outside token changes and rejected edits are proven in the
    // browser, because react-stately binds its ref-reset effect at import time,
    // before this jsdom window exists.
    const renderControlled = (value) => root.render(React.createElement(TokenField, { key: 'controlled', label: 'Tags', value, name: 'tags' }));
    await act(async () => renderControlled(['alpha']));
    await act(async () => insertTextBeforeInput(textbox(), 'draft'));
    await act(async () => renderControlled(['alpha']));
    assert.match(textbox().textContent, /alpha.*draft$/u);
    assert.deepEqual(values(), ['alpha']);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

function insertParagraphBeforeInput(node) {
  collapseSelection(node);
  return node.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true }));
}

// Committing a draft is proven in test/browser/token-field-text.test.mjs: in this
// jsdom setup react-stately's value ref never resets, so caret updates after a
// commit replay a stale value.
test('R1.3 TokenField Enter ignores empty drafts and read-only fields', async () => {
  const env = createDom('<form id="form"><div id="root"></div></form>');
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const form = document.querySelector('#form');
  const values = () => [...new FormData(form).getAll('tags')];
  const textbox = () => container.querySelector('[role="textbox"]');
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(TokenField, { label: 'Tags', defaultValue: ['alpha'], name: 'tags', onChange: (value) => changes.push(value) })));
    await act(async () => insertParagraphBeforeInput(textbox()));
    for (const character of '  ') await act(async () => insertTextBeforeInput(textbox(), character));
    await act(async () => insertParagraphBeforeInput(textbox()));
    assert.deepEqual(changes, [], 'Enter with an empty or blank draft does nothing');
    assert.deepEqual(values(), ['alpha']);

    await act(async () => root.render(React.createElement(TokenField, { key: 'read-only', label: 'Tags', defaultValue: ['fixed'], name: 'tags', readOnly: true, onChange: (value) => changes.push(value) })));
    await act(async () => insertParagraphBeforeInput(textbox()));
    assert.deepEqual(values(), ['fixed']);
    assert.deepEqual(changes, []);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// A parameter default of [] on options would be published as an empty-list default, which the Storybook default
// story takes as its args and renders empty. The component turns an omitted options into an empty list itself
// and leaves every other value to fail where it always has.
test('R1.3 RadioGroup options claims no empty-list default, and an omitted options is empty', async () => {
  const { api } = JSON.parse(await readFile(resolve(import.meta.dirname, '../api/radio-group.json'), 'utf8'));
  assert.equal(Object.hasOwn(api.defaults, 'options'), false);
  assert.doesNotMatch(renderToString(React.createElement(RadioGroup, { 'aria-label': 'Plan' })), /type="radio"/u);
  assert.match(renderToString(React.createElement(RadioGroup, { 'aria-label': 'Plan', options: [{ value: 'a' }] })), /type="radio"/u);
  // The message names the local that holds the options, so it stays `options.map`.
  assert.throws(() => renderToString(React.createElement(RadioGroup, { 'aria-label': 'Plan', options: { length: 1 } })), /options\.map is not a function/u);
  assert.throws(() => renderToString(React.createElement(RadioGroup, { 'aria-label': 'Plan', options: null })), /Cannot read properties of null/u);
});

// Likewise defaultValue: a parameter default of [] would be published as an empty-list default. The field copies a
// supplied list once and treats an omitted one as empty, and null still fails in the copy.
test('R1.3 TokenField defaultValue claims no empty-list default, and an omitted defaultValue is empty', async () => {
  const { api } = JSON.parse(await readFile(resolve(import.meta.dirname, '../api/token-field.json'), 'utf8'));
  assert.equal(Object.hasOwn(api.defaults, 'defaultValue'), false);
  const named = (props) => renderToString(React.createElement(TokenField, { 'aria-label': 'Tags', name: 'tags', ...props }));
  assert.doesNotMatch(named({}), /name="tags"/u);
  assert.match(named({ defaultValue: ['one'] }), /name="tags" value="one"/u);
  // null is not an omitted list: spreading it fails, as it did when the default was a parameter default.
  assert.throws(() => named({ defaultValue: null }), TypeError);
});

test('R1.3 Virtualizer uses fixed row-count overscan to render and scroll a bounded window', async () => {
  const invalidVirtualizerInputs = [
    [{ itemHeight: 0 }, /Virtualizer itemHeight must be a finite number greater than 0/u],
    [{ itemHeight: -1 }, /Virtualizer itemHeight must be a finite number greater than 0/u],
    [{ itemHeight: Number.NaN }, /Virtualizer itemHeight must be a finite number greater than 0/u],
    [{ itemHeight: Number.POSITIVE_INFINITY }, /Virtualizer itemHeight must be a finite number greater than 0/u],
    [{ height: 0 }, /Virtualizer height must be a finite number greater than 0/u],
    [{ height: -1 }, /Virtualizer height must be a finite number greater than 0/u],
    [{ height: Number.NaN }, /Virtualizer height must be a finite number greater than 0/u],
    [{ height: Number.POSITIVE_INFINITY }, /Virtualizer height must be a finite number greater than 0/u],
    [{ overscan: -1 }, /Virtualizer overscan must be a finite number greater than or equal to 0/u],
    [{ overscan: 0.5 }, /Virtualizer overscan must be a finite number greater than or equal to 0/u],
    [{ overscan: Number.NaN }, /Virtualizer overscan must be a finite number greater than or equal to 0/u],
    [{ overscan: Number.POSITIVE_INFINITY }, /Virtualizer overscan must be a finite number greater than or equal to 0/u],
  ];
  for (const [input, message] of invalidVirtualizerInputs) {
    assert.throws(() => renderToString(React.createElement(Virtualizer, { 'aria-label': 'Results', ...input })), message);
  }
  assert.doesNotThrow(() => renderToString(React.createElement(Virtualizer, { 'aria-label': 'Results', height: 1, itemHeight: 1, overscan: 0 })));

  const env = installVirtualizerDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = Array.from({ length: 100 }, (_, index) => index === 0
    ? { id: 'item-0', label: React.createElement('strong', null, 'Item 0') }
    : `Item ${index}`);
  const scrolls = [];
  try {
    await act(async () => root.render(React.createElement(Virtualizer, {
      'aria-label': 'Results', items, height: 120, itemHeight: 40,
      onScroll: (event) => scrolls.push(event.currentTarget.scrollTop),
    })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    const viewport = container.querySelector('.muxui-virtualizer');
    assert.equal(viewport.getAttribute('data-muxui-state-layout'), 'stack');
    assert.equal(viewport.querySelector('[role="presentation"]').style.height, '4000px');
    assert.equal(container.querySelector('[role="option"]').textContent, 'Item 0');
    assert.deepEqual([...container.querySelectorAll('[role="option"]')].map((node) => node.textContent), ['Item 0', 'Item 1', 'Item 2', 'Item 3', 'Item 4']);
    viewport.scrollTop = 800;
    await act(async () => viewport.dispatchEvent(new Event('scroll', { bubbles: true })));
    assert.deepEqual([...container.querySelectorAll('[role="option"]')].map((node) => node.textContent), ['Item 18', 'Item 19', 'Item 20', 'Item 21', 'Item 22', 'Item 23', 'Item 24']);
    assert.deepEqual(scrolls, [800]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 GridList, Tree, and Table select on press and Enter while nothing is selected', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
  const families = [
    ['grid', (props) => React.createElement(GridList, { 'aria-label': 'Grid', items, ...props }), '[role="grid"] [role="row"]'],
    ['tree', (props) => React.createElement(Tree, { 'aria-label': 'Tree', items, ...props }), '[role="treegrid"] [role="row"]'],
    ['table', (props) => React.createElement(Table, { 'aria-label': 'Table', columns: [{ id: 'name', label: 'Name', isRowHeader: true }], rows: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], ...props }), '.muxui-table__row'],
  ];
  const pressEnter = (row) => {
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    row.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true }));
  };
  try {
    for (const [family, render, selector] of families) {
      for (const selectionMode of ['single', 'multiple']) {
        for (const input of ['click', 'Enter']) {
          const changes = [];
          await act(async () => root.render(React.createElement('div', { key: `${family}-${selectionMode}-${input}` }, render({ selectionMode, onSelectionChange: (ids) => changes.push(ids) }))));
          const [first, second] = container.querySelectorAll(selector);
          await act(async () => {
            if (input === 'click') first.click();
            else { first.focus(); pressEnter(first); }
          });
          assert.deepEqual(changes, [['a']], `${family} ${selectionMode} ${input} selects from an empty selection`);
          assert.equal(first.getAttribute('aria-selected'), 'true');
          await act(async () => {
            if (input === 'click') second.click();
            else { second.focus(); pressEnter(second); }
          });
          assert.deepEqual(changes.at(-1), selectionMode === 'single' ? ['b'] : ['a', 'b'], `${family} ${selectionMode} ${input} extends or replaces the selection`);
        }
      }
      const actions = [];
      const changes = [];
      const actionProp = family === 'table' ? 'onRowAction' : 'onAction';
      await act(async () => root.render(React.createElement('div', { key: `${family}-action` }, render({ selectionMode: 'single', onSelectionChange: (ids) => changes.push(ids), [actionProp]: (item) => actions.push(item.id) }))));
      const first = container.querySelector(selector);
      await act(async () => first.click());
      await act(async () => { first.focus(); pressEnter(first); });
      assert.deepEqual(actions, ['a', 'a'], `${family} consumer actions still run on press and Enter`);
      assert.deepEqual(changes, []);
    }
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 Tree flattens nested items for keyboard collection semantics', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const actions = [];
  try {
    await act(async () => root.render(React.createElement(Tree, {
      'aria-label': 'Navigation',
      items: [{ id: 'parent', label: React.createElement('strong', null, 'Parent'), children: [{ id: 'child', label: 'Child', disabled: true }] }],
      expandedIds: ['parent'],
      onAction: (item) => actions.push(item?.id),
    })));
    assert.equal(container.querySelectorAll('[role="row"]').length, 2);
    assert.equal(container.querySelector('[role="row"] .muxui-tree__item-label').textContent, 'Parent');
    const child = [...container.querySelectorAll('[role="row"]')].find((row) => row.getAttribute('aria-label') === 'Child');
    assert.equal(child?.getAttribute('data-muxui-state-disabled'), 'true');
    const parent = [...container.querySelectorAll('[role="row"]')].find((row) => row.getAttribute('aria-label') === 'Parent');
    const toggle = parent?.querySelector('.muxui-tree__toggle');
    const content = parent?.querySelector('.muxui-tree__item-content');
    assert.equal(parent?.querySelectorAll('.muxui-tree__toggle').length, 1);
    assert.ok(content);
    assert.equal(content?.querySelector('.muxui-tree__toggle'), toggle);
    assert.equal(content?.querySelector('.muxui-tree__item-label')?.textContent, 'Parent');
    assert.equal(toggle?.getAttribute('slot'), 'chevron');
    assert.equal(toggle?.getAttribute('aria-label'), 'Toggle');
    assert.equal(toggle?.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
    assert.equal(toggle?.querySelector('svg')?.getAttribute('focusable'), 'false');
    assert.equal(toggle?.querySelector('svg')?.classList.contains('lucide-chevron-right'), true);
    const styles = await readFile(resolve(import.meta.dirname, '../generated/styles.css'), 'utf8');
    assert.doesNotMatch(styles, /\.muxui-tree__item-content::before/u);
    assert.match(styles, /\.muxui-tree__item\[data-muxui-state-expanded\] \.muxui-tree__toggle-icon\s*\{[\s\S]*?transform:\s*rotate\(90deg\);/u);
    assert.match(styles, /\.muxui-tree__toggle\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset-inline-start:\s*var\(--muxui-semantic-layout-inset-small\);[\s\S]*?inset-block-start:\s*0;[\s\S]*?width:\s*1\.25rem;[\s\S]*?height:\s*100%;/u);
    await act(async () => child.click());
    assert.deepEqual(actions, []);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 unavailable calendar dates stay focusable but never select', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const unavailable = [];
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(Calendar, {
      label: 'Date', defaultValue: '2025-01-01',
      unavailableDateMatcher: (date) => { unavailable.push(date); return date === '2025-01-02'; },
      onChange: (date) => changes.push(date),
    })));
    const cell = container.querySelector('[aria-label="Thursday, January 2, 2025"]');
    assert.ok(cell);
    assert.equal(cell.getAttribute('data-muxui-state-unavailable'), 'true');
    assert.equal(cell.getAttribute('aria-disabled'), 'true');
    assert.equal(cell.tabIndex, -1);
    await act(async () => cell.focus());
    assert.equal(document.activeElement, cell);
    await act(async () => cell.click());
    assert.deepEqual(changes, []);
    assert.ok(unavailable.includes('2025-01-02'));

    const rangeChanges = [];
    const rangeFocus = [];
    await act(async () => root.render(React.createElement(RangeCalendar, {
      label: 'Range', focusedValue: '2025-01-15', defaultValue: { start: '2025-01-01', end: '2025-01-03' },
      unavailableDateMatcher: (date) => date === '2025-01-02',
      onChange: (range) => rangeChanges.push(range),
      onFocusChange: (date) => rangeFocus.push(date),
    })));
    const rangeCell = container.querySelector('[aria-label="Thursday, January 2, 2025"]');
    assert.equal(rangeCell.getAttribute('data-muxui-state-unavailable'), 'true');
    await act(async () => rangeCell.click());
    await act(async () => container.querySelector('.muxui-calendar__next').click());
    assert.deepEqual(rangeChanges, []);
    assert.ok(rangeFocus.every((date) => /^\d{4}-\d{2}-\d{2}$/u.test(date)));
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

const calendarDay = (container, text) => [...container.querySelectorAll('.muxui-calendar__cell, .muxui-range-calendar__cell')].find((cell) => cell.textContent === text && !cell.hasAttribute('data-muxui-state-outside-month'));
const selectedDays = (container) => [...container.querySelectorAll('[data-muxui-state-selected="true"]')].map((cell) => cell.textContent);

// React Aria merges a context's props under the component's own, and an explicit false overrides an inherited
// isDisabled or isReadOnly. Calendar sends disabled and readOnly as given, so a parameter default of false would
// make a click select inside a disabled or read-only CalendarContext.
test('R1.3 a CalendarContext that disables or locks a Calendar keeps its dates from being selected', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    for (const [context, selects] of [[undefined, true], [{ isDisabled: true }, false], [{ isReadOnly: true }, false]]) {
      const changes = [];
      const calendar = React.createElement(Calendar, { label: 'Date', defaultValue: '2025-01-15', onChange: (date) => changes.push(date) });
      await act(async () => root.render(context ? React.createElement(CalendarContext.Provider, { value: context }, calendar) : calendar));
      const before = selectedDays(container);
      await act(async () => calendarDay(container, '20').click());
      const name = JSON.stringify(context ?? 'no context');
      assert.deepEqual(changes, selects ? ['2025-01-20'] : [], name);
      assert.deepEqual(selectedDays(container), selects ? ['20'] : before, name);
    }
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// RangeCalendar already sent disabled, readOnly, and required as false before the move, so a RangeCalendarContext
// does not reach it and only its own props lock it. This pins that, so adding or dropping a default is deliberate.
test('R1.3 a RangeCalendar is locked by its own disabled and readOnly, not by a RangeCalendarContext', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    for (const [name, context, props, selects] of [
      ['no lock', undefined, {}, true],
      ['context isDisabled', { isDisabled: true }, {}, true],
      ['context isReadOnly', { isReadOnly: true }, {}, true],
      ['disabled', undefined, { disabled: true }, false],
      ['readOnly', undefined, { readOnly: true }, false],
    ]) {
      const changes = [];
      const calendar = React.createElement(RangeCalendar, { label: 'Range', defaultValue: { start: '2025-01-10', end: '2025-01-12' }, onChange: (range) => changes.push(range), ...props });
      await act(async () => root.render(context ? React.createElement(RangeCalendarContext.Provider, { value: context }, calendar) : calendar));
      await act(async () => calendarDay(container, '20').click());
      await act(async () => calendarDay(container, '22').click());
      assert.deepEqual(changes, selects ? [{ start: '2025-01-20', end: '2025-01-22' }] : [], name);
    }
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// MuxUIDateValue is any string, and an empty one counts as no date: it leaves a Calendar uncontrolled, where null
// keeps it controlled and empty, and it does not throw.
test('R1.3 an empty string is no date for a Calendar', async () => {
  const markup = (props) => renderToString(React.createElement(Calendar, { label: 'Date', ...props }));
  assert.equal(markup({ value: '' }), markup({}));
  assert.equal(markup({ defaultValue: '' }), markup({}));
  assert.equal(markup({ focusedValue: '' }), markup({}));
  assert.throws(() => markup({ value: '2025-02-30' }), /Calendar values must use YYYY-MM-DD ISO format/u);
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  try {
    for (const [value, selects] of [['', true], [null, false]]) {
      await act(async () => root.render(React.createElement(Calendar, { key: String(value), label: 'Date', value, focusedValue: '2025-01-15' })));
      await act(async () => calendarDay(container, '20').click());
      assert.deepEqual(selectedDays(container), selects ? ['20'] : [], JSON.stringify(value));
    }
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 Select, Table, and Tabs expose bounded state controls', async () => {
  assert.throws(() => renderToString(React.createElement(Table, {
    'aria-label': 'People', columns: [{ id: 'name', label: 'Name', sortable: true }],
    sortDescriptor: { column: 'name', direction: 'sideways' },
  })), /sortDescriptor must be/u);
  assert.throws(() => renderToString(React.createElement(Table, {
    'aria-label': 'People', columns: [{ id: 'name', label: 'Name', sortable: true }],
    sortDescriptor: { column: 'name', direction: 'ascending', upstreamKey: 'private' },
  })), /sortDescriptor must be/u);
  assert.throws(() => renderToString(React.createElement(Table, {
    'aria-label': 'People', columns: [{ id: 'name', label: 'Name' }],
    sortDescriptor: { column: 'name', direction: 'ascending' },
  })), /column must be sortable/u);

  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const opens = [];
  const selections = [];
  try {
    const selectProps = {
      label: 'Color', items: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }],
      value: 'red', onOpenChange: (open) => opens.push(open), onChange: (value) => selections.push(value),
    };
    await act(async () => root.render(React.createElement(Select, { ...selectProps, open: false })));
    assert.equal(container.querySelector('.muxui-select__trigger').getAttribute('aria-expanded'), 'false');
    await act(async () => container.querySelector('.muxui-select__trigger').click());
    assert.deepEqual(opens, [true]);
    assert.equal(container.querySelector('.muxui-select__option'), null);
    await act(async () => root.render(React.createElement(Select, { ...selectProps, open: true })));
    assert.ok(document.querySelector('.muxui-select__option'));
    await act(async () => document.querySelectorAll('.muxui-select__option')[1].click());
    assert.deepEqual(selections, ['blue']);

    const sortCalls = [];
    await act(async () => root.render(React.createElement(Table, {
      'aria-label': 'People', columns: [
        { id: 'name', label: 'Name', sortable: true }, { id: 'age', label: 'Age' },
      ], rows: [{ id: 'ada', name: 'Ada', age: 10 }, { id: 'bob', name: 'Bob', age: 2 }],
      onSortChange: (next) => sortCalls.push(next),
    })));
    await act(async () => container.querySelector('[role="columnheader"][data-muxui-state-allows-sorting="true"]').click());
    await act(async () => container.querySelector('[role="columnheader"]:nth-child(2)').click());
    assert.deepEqual(sortCalls, [{ column: 'name', direction: 'ascending' }]);
    assert.deepEqual([...container.querySelectorAll('.muxui-table__row')].map((row) => row.textContent), ['Ada10', 'Bob2']);
    assert.deepEqual(Object.keys(sortCalls[0]).sort(), ['column', 'direction']);

    const reservedColumns = [{ id: 'name', label: 'Name', isRowHeader: true }, { id: 'value', label: 'Value' }, { id: 'label', label: 'Label' }, { id: 'id', label: 'ID' }, { id: 'key', label: 'Key' }];
    await act(async () => root.render(React.createElement(Table, {
      'aria-label': 'Reserved columns', columns: reservedColumns,
      rows: [{ id: 'r1', values: { name: 'Ada', value: '42', label: 'Primary', id: 'A-1', key: 'k1' } }, { id: 'r2', name: 'Bob', value: '7' }],
    })));
    assert.deepEqual([...container.querySelectorAll('.muxui-table__row')].map((row) => [...row.querySelectorAll('.muxui-table__cell')].map((cell) => cell.textContent)), [
      ['Ada', '42', 'Primary', 'A-1', 'k1'],
      ['Bob', '7', '', 'r2', ''],
    ]);

    const tabItems = [{ id: 'one', label: 'One', panel: 'One panel' }, { id: 'two', label: 'Two', panel: 'Two panel' }];
    const automatic = [];
    await act(async () => root.render(React.createElement(Tabs, { 'aria-label': 'Sections', items: tabItems, onChange: (id) => automatic.push(id) })));
    const firstTab = container.querySelectorAll('[role="tab"]')[0];
    await act(async () => firstTab.focus());
    await act(async () => firstTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    assert.deepEqual(automatic, ['two']);

    const manual = [];
    await act(async () => root.render(React.createElement(Tabs, { 'aria-label': 'Sections', items: tabItems, keyboardActivation: 'manual', onChange: (id) => manual.push(id) })));
    const manualFirst = container.querySelectorAll('[role="tab"]')[0];
    await act(async () => manualFirst.focus());
    await act(async () => manualFirst.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    assert.deepEqual(manual, []);
    const manualSecond = container.querySelectorAll('[role="tab"]')[1];
    await act(async () => manualSecond.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    assert.deepEqual(manual, ['two']);

    await act(async () => root.render(React.createElement(Tabs, { key: 'disabled-first', 'aria-label': 'Sections', items: [{ ...tabItems[0], disabled: true }, tabItems[1]] })));
    const [disabledFirst, enabledSecond] = container.querySelectorAll('[role="tab"]');
    assert.equal(disabledFirst.getAttribute('aria-selected'), 'false');
    assert.equal(enabledSecond.getAttribute('aria-selected'), 'true');
    assert.equal(container.querySelector('[role="tabpanel"]').textContent, 'Two panel');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 Table sortable headers carry aria-sort and a decorative sort chevron', () => {
  const columns = [{ id: 'name', label: 'Name', sortable: true, isRowHeader: true }, { id: 'role', label: 'Role', sortable: true }, { id: 'age', label: 'Age' }];
  const rows = [{ id: 'ada', name: 'Ada', role: 'Engineer', age: 36 }];
  const render = (props) => new JSDOM(`<!doctype html>${renderToString(React.createElement(Table, { 'aria-label': 'People', columns, rows, ...props }))}`).window.document;
  const headers = (document) => Object.fromEntries([...document.querySelectorAll('[role="columnheader"]')].map((header) => [header.textContent, header]));

  for (const direction of ['ascending', 'descending']) {
    const { Name, Role, Age } = headers(render({ sortDescriptor: { column: 'name', direction } }));
    assert.equal(Name.getAttribute('aria-sort'), direction);
    assert.equal(Name.getAttribute('data-muxui-state-sort-direction'), direction);
    assert.equal(Role.getAttribute('aria-sort'), 'none');
    assert.equal(Role.getAttribute('data-muxui-state-sort-direction'), null);
    assert.equal(Age.getAttribute('aria-sort'), null);
    for (const header of [Name, Role]) {
      const chevron = header.querySelector('svg.muxui-table__sort-icon');
      assert.ok(chevron, `${header.textContent} renders the chevron`);
      assert.equal(chevron.getAttribute('aria-hidden'), 'true');
      assert.equal(chevron.getAttribute('focusable'), 'false');
      assert.equal(chevron.getAttribute('stroke'), 'currentColor');
      assert.equal(chevron.classList.contains('lucide-chevron-down'), true);
    }
    // The label stays the header's whole accessible text; non-sortable headers get no wrapper or chevron.
    assert.equal(Age.querySelector('svg, .muxui-table__column-content'), null);
  }
  assert.equal(render({}).querySelector('.muxui-table').hasAttribute('data-muxui-state-disabled'), false);
  assert.equal(render({ disabled: true }).querySelector('.muxui-table').hasAttribute('data-muxui-state-disabled'), true);
});

// React Aria keys a table's columns and rows in one collection, so a row id equal to a column id is valid input that
// must still render, sort and select by the ids the application wrote.
test('R1.3 Table keeps a row whose id equals a column id, and reports both ids as written', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const sorts = [];
  const selections = [];
  const actions = [];
  const columns = [{ id: 'name', label: 'Field', sortable: true, isRowHeader: true }, { id: 'value', label: 'Value' }];
  const rows = [{ id: 'name', values: { name: 'Name', value: 'Ada' } }, { id: 'email', values: { name: 'Email', value: 'ada@example.com' } }];
  const render = (props) => act(async () => root.render(React.createElement(Table, {
    'aria-label': 'Properties', columns, rows, selectionMode: 'single',
    onSortChange: (next) => sorts.push(next), onSelectionChange: (ids) => selections.push(ids), ...props,
  })));
  try {
    await render({ sortDescriptor: { column: 'name', direction: 'ascending' } });
    const headers = [...container.querySelectorAll('[role="columnheader"]')];
    assert.deepEqual(headers.map((header) => header.textContent), ['Field', 'Value']);
    assert.equal(headers[0].getAttribute('aria-sort'), 'ascending', 'the sort descriptor names the column by its public id');
    assert.deepEqual([...container.querySelectorAll('.muxui-table__row')].map((row) => [...row.querySelectorAll('.muxui-table__cell')].map((cell) => cell.textContent)), [
      ['Name', 'Ada'],
      ['Email', 'ada@example.com'],
    ]);
    await act(async () => headers[0].click());
    assert.deepEqual(sorts, [{ column: 'name', direction: 'descending' }], 'onSortChange reports the public column id');
    await act(async () => container.querySelector('.muxui-table__row').click());
    assert.deepEqual(selections, [['name']], 'onSelectionChange reports the public row id');
    await render({ selectedIds: ['name'], onRowAction: (row) => actions.push(row?.id) });
    assert.equal(container.querySelector('.muxui-table__row').getAttribute('aria-selected'), 'true', 'selectedIds takes the public row id');
    await render({ selectionMode: 'none', onRowAction: (row) => actions.push(row?.id) });
    await act(async () => container.querySelector('.muxui-table__row').click());
    assert.deepEqual(actions, ['name'], 'onRowAction reports the row the application wrote');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 ToggleButtonGroup bounds IDs and Toolbar keeps child-owned state', async () => {
  assert.throws(() => renderToString(React.createElement(ToggleButtonGroup, {
    'aria-label': 'Styles', selectedIds: ['bold', 'italic'],
  }, React.createElement(ToggleButton, { id: 'bold' }, 'Bold'))), /at most one ID/u);
  assert.throws(() => renderToString(React.createElement(ToggleButtonGroup, {
    'aria-label': 'Styles', selectedIds: 'all',
  }, React.createElement(ToggleButton, { id: 'bold' }, 'Bold'))), /readonly string array/u);
  assert.throws(() => renderToString(React.createElement(ToggleButtonGroup, {
    'aria-label': 'Styles', selectionMode: 'invalid',
  }, React.createElement(ToggleButton, { id: 'bold' }, 'Bold'))), /selectionMode must be/u);

  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    const selected = ['bold'];
    await act(async () => root.render(React.createElement(ToggleButtonGroup, {
      'aria-label': 'Styles', selectedIds: selected, selectionMode: 'multiple',
      onSelectionChange: (ids) => changes.push(ids),
    }, React.createElement(ToggleButton, { id: 'bold' }, 'Bold'), React.createElement(ToggleButton, { id: 'italic' }, 'Italic'))));
    const buttons = [...container.querySelectorAll('button')];
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
    await act(async () => buttons[1].click());
    assert.deepEqual(changes, [['bold', 'italic']]);
    assert.notEqual(changes[0], selected);

    await act(async () => root.render(React.createElement(Toolbar, {
      'aria-label': 'Actions', disabled: true,
    }, React.createElement('button', null, 'Save'))));
    const toolbar = container.querySelector('.muxui-toolbar');
    assert.ok(toolbar);
    assert.equal(toolbar.hasAttribute('aria-disabled'), false);
    assert.equal(toolbar.hasAttribute('data-muxui-state-disabled'), false);
    assert.equal(toolbar.querySelector('button').disabled, false);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 direct readOnly controls retain focus while blocking mutation', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(ColorArea, { 'aria-label': 'Area', defaultValue: '#ff0000', readOnly: true, onChange: (value) => changes.push(['area', value]) }),
      React.createElement(ColorSlider, { 'aria-label': 'Channel', defaultValue: '#ff0000', readOnly: true, onChange: (value) => changes.push(['slider', value]) }),
      React.createElement(ColorWheel, { 'aria-label': 'Wheel', defaultValue: '#ff0000', readOnly: true, onChange: (value) => changes.push(['wheel', value]) }),
      React.createElement(ColorSwatchPicker, { 'aria-label': 'Swatches', readOnly: true, items: [{ id: 'red', color: '#ff0000' }], onChange: (value) => changes.push(['swatches', value]) }),
      React.createElement(Slider, { 'aria-label': 'Volume', defaultValue: 1, readOnly: true, onChange: (value) => changes.push(['numeric', value]) }),
    )));
    const targets = [
      ...container.querySelectorAll('.muxui-color-area input[type="range"]'),
      ...container.querySelectorAll('.muxui-color-slider input[type="range"]'),
      ...container.querySelectorAll('.muxui-color-wheel input[type="range"]'),
      ...container.querySelectorAll('.muxui-slider input[type="range"]'),
    ];
    const readOnlyListbox = container.querySelector('.muxui-color-swatch-picker[role="listbox"]');
    assert.ok(targets.length >= 5);
    assert.equal(container.querySelectorAll('[data-muxui-state-read-only="true"]').length > 0, true);
    await act(async () => {
      for (const target of targets) {
        target.focus();
        assert.equal(document.activeElement, target);
        target.blur();
        target.click();
      }
    });
    assert.deepEqual(changes, []);
    assert.equal(readOnlyListbox.tabIndex >= 0, true);
    assert.equal(container.querySelector('.muxui-slider input[type="range"]').tabIndex, 0);
  } finally {
    await act(async () => {
      document.activeElement?.blur();
      root.unmount();
    });
    env.restore();
  }
});

test('R1.3 readOnly mutation guards block RAC-handled range and swatch changes', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(ColorPicker, { 'aria-label': 'Read-only picker', readOnly: true, defaultValue: '#ff0000' },
        React.createElement(React.Fragment, null,
          React.createElement(ColorArea, { 'aria-label': 'Inherited area', defaultValue: '#ff0000', onChange: (value) => changes.push(['area', value]) }),
          React.createElement(ColorSlider, { 'aria-label': 'Inherited channel', defaultValue: '#ff0000', onChange: (value) => changes.push(['color-slider', value]) }),
          React.createElement(ColorWheel, { 'aria-label': 'Inherited wheel', defaultValue: '#ff0000', onChange: (value) => changes.push(['wheel', value]) }),
          React.createElement(ColorSwatchPicker, { 'aria-label': 'Inherited swatches', items: [{ id: 'red', color: '#ff0000' }, { id: 'blue', color: '#0000ff' }], onChange: (value) => changes.push(['swatches', value]) }),
        )),
      React.createElement(Slider, { 'aria-label': 'Read-only scalar', defaultValue: 1, min: 0, max: 2, onChange: (value) => changes.push(['scalar', value]), onChangeEnd: (value) => changes.push(['scalar-end', value]), readOnly: true }),
    )));
    const rangeSelectors = [
      '.muxui-color-area input[type="range"]',
      '.muxui-color-slider input[type="range"]',
      '.muxui-color-wheel input[type="range"]',
      '.muxui-slider input[type="range"]',
    ];
    for (const selector of rangeSelectors) {
      const initialTarget = container.querySelector(selector);
      const initialValue = initialTarget.value;
      await act(async () => initialTarget.focus());
      assert.equal(document.activeElement, initialTarget);
      await act(async () => container.querySelector(selector).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
      const currentTarget = container.querySelector(selector);
      assert.equal(currentTarget.value, initialValue, selector);
      assert.equal(document.activeElement, currentTarget);
    }
    const swatch = container.querySelectorAll('.muxui-color-swatch-picker__item')[1];
    const selectedBefore = swatch.getAttribute('aria-selected');
    await act(async () => swatch.click());
    assert.equal(swatch.getAttribute('aria-selected'), selectedBefore);
    assert.deepEqual(changes, []);
  } finally {
    await act(async () => {
      document.activeElement?.blur();
      root.unmount();
    });
    env.restore();
  }
});

test('R1.3 Slider onChangeEnd follows RAC interaction lifecycle', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const ends = [];
  try {
    await act(async () => root.render(React.createElement(Slider, {
      'aria-label': 'Volume', defaultValue: 1, min: 0, max: 2, onChangeEnd: (value) => ends.push(value),
    })));
    const input = container.querySelector('.muxui-slider input[type="range"]');
    await act(async () => input.focus());
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight']) {
      await act(async () => container.querySelector('.muxui-slider input[type="range"]').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    }
    assert.deepEqual(ends, [2, 2, 2]);
    const thumb = container.querySelector('.muxui-slider__thumb');
    await act(async () => thumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 6 })));
    await act(async () => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 6 })));
    assert.deepEqual(ends, [2, 2, 2, 2]);
    await act(async () => thumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 7 })));
    const move = new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 7 });
    Object.defineProperty(move, 'pageX', { value: 1 });
    await act(async () => window.dispatchEvent(move));
    await act(async () => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true, pointerId: 7 })));
    assert.deepEqual(ends, [2, 2, 2, 2, 2]);
    await act(async () => container.querySelector('.muxui-slider input[type="range"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })));
    assert.deepEqual(ends, [2, 2, 2, 2, 2]);

    const noTransition = [];
    await act(async () => root.render(React.createElement(Slider, { key: 'no-transition', 'aria-label': 'No transition', defaultValue: 1, onChangeEnd: (value) => noTransition.push(value) })));
    const noTransitionThumb = container.querySelector('.muxui-slider__thumb');
    await act(async () => noTransitionThumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 8 })));
    await act(async () => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true, pointerId: 8 })));
    assert.deepEqual(noTransition, []);

    const controlledChanges = [];
    const controlledEnds = [];
    const controlledProps = {
      key: 'controlled', 'aria-label': 'Controlled', value: 1,
      onChange: (value) => controlledChanges.push(value),
      onChangeEnd: (value) => controlledEnds.push(value),
    };
    await act(async () => root.render(React.createElement(Slider, controlledProps)));
    await act(async () => root.render(React.createElement(Slider, { ...controlledProps, value: 2 })));
    assert.deepEqual(controlledChanges, []);
    assert.deepEqual(controlledEnds, []);

    const silent = [];
    await act(async () => root.render(React.createElement(Slider, { key: 'silent', 'aria-label': 'Silent', defaultValue: 1, disabled: true, onChangeEnd: (value) => silent.push(value) })));
    const silentInput = container.querySelector('.muxui-slider input[type="range"]');
    await act(async () => silentInput.focus());
    await act(async () => container.querySelector('.muxui-slider input[type="range"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    assert.deepEqual(silent, []);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// The disabled guard on onScroll is Mux UI's own: React Aria's ListBox would call the handler either way.
test('R1.3 Virtualizer onScroll fires while enabled, is suppressed while disabled, and fires again once re-enabled', async () => {
  const env = installVirtualizerDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = Array.from({ length: 100 }, (_, index) => `Item ${index}`);
  const scrolls = [];
  const render = (disabled) => root.render(React.createElement(Virtualizer, {
    'aria-label': 'Results', items, height: 120, itemHeight: 40, disabled, onScroll: (event) => scrolls.push(event.currentTarget.scrollTop),
  }));
  const scrollTo = async (top) => {
    const viewport = container.querySelector('.muxui-virtualizer');
    viewport.scrollTop = top;
    await act(async () => viewport.dispatchEvent(new Event('scroll', { bubbles: true })));
  };
  try {
    await act(async () => render(false));
    await scrollTo(80);
    assert.deepEqual(scrolls, [80], 'an enabled Virtualizer reports a scroll');
    await act(async () => render(true));
    await scrollTo(160);
    assert.deepEqual(scrolls, [80], 'a disabled Virtualizer reports none');
    await act(async () => render(false));
    await scrollTo(240);
    assert.deepEqual(scrolls, [80, 240], 'a re-enabled Virtualizer reports again');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

// The grid-mode checks ask which props were supplied, and the defaults apply to the same props. A prop bound twice in the
// parameter would be read twice, and an accessor prop that answers differently the second time would render differently.
// The render function runs directly here, since React copies the props of an element and so hides an accessor from it.
test('R1.3 Virtualizer reads a supplied prop no more often than it checks it', () => {
  const read = (values, answers = {}) => {
    const reads = {};
    const props = {};
    for (const [name, value] of Object.entries(values)) {
      Object.defineProperty(props, name, { enumerable: true, get() { reads[name] = (reads[name] ?? 0) + 1; return answers[name] ? answers[name](reads[name]) : value; } });
    }
    const outcome = () => {
      try { return { markup: renderToString(Virtualizer.render(props, null)) }; } catch (error) { return { error: error.message }; }
    };
    return { reads, ...outcome() };
  };
  // Every stack prop an accessor: each is read once, and a height that answers 120 and then 300 renders 120.
  const stack = read(
    { layout: 'stack', items: ['One'], renderItem: () => null, itemHeight: 40, height: 0, overscan: 2, disabled: false, 'aria-label': 'Results', 'aria-labelledby': 'x', className: 'c', style: {}, onScroll: () => {}, 'data-extra': 'e' },
    { height: (count) => (count === 1 ? 120 : 300) },
  );
  assert.match(stack.markup, /block-size:120px/u);
  assert.deepEqual(Object.values(stack.reads), Array(13).fill(1));
  // The grid check reads the prop it finds a second time, and the stack check does the same for a grid-only prop.
  const grid = read({ layout: 'grid', children: React.createElement(GridList, { 'aria-label': 'Posters', layout: 'grid' }), height: 10 });
  assert.match(grid.error, /layout="grid" takes no height/u);
  assert.deepEqual(grid.reads, { layout: 1, children: 1, height: 2 });
  const gridOnly = read({ 'aria-label': 'Results', minItemWidth: 100 });
  assert.match(gridOnly.error, /minItemWidth applies to layout="grid" only/u);
  assert.deepEqual(gridOnly.reads, { 'aria-label': 1, minItemWidth: 2 });
  // Supplied sizing props are read once each, and a grid without any is read for its layout and child alone.
  assert.deepEqual(read({ layout: 'grid', children: React.createElement(GridList, { 'aria-label': 'Posters', layout: 'grid' }), minItemWidth: 150, maxItemWidth: 400, estimatedItemHeight: 250, maxColumns: 3, overscan: 1 }).reads,
    { layout: 1, children: 1, minItemWidth: 1, maxItemWidth: 1, estimatedItemHeight: 1, maxColumns: 1, overscan: 1 });
});

test('R1.3 Virtualizer mounts exact fixed-row windows and preserves focused identity', async () => {
  const env = installVirtualizerDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = Array.from({ length: 100 }, (_, index) => ({ id: `item-${index}`, label: `Item ${index}` }));
  const mounted = () => [...container.querySelectorAll('.muxui-virtualizer__item')].map((item) => Number(item.getAttribute('aria-posinset')) - 1);
  const presentation = () => container.querySelector('[role="presentation"]');
  const viewport = () => container.querySelector('.muxui-virtualizer');
  try {
    let firstViewport;
    for (const [overscan, expectedStart, expectedMiddle, expectedEnd] of [
      [0, [0, 1, 2], [50, 51, 52], [97, 98, 99]],
      [1, [0, 1, 2, 3], [49, 50, 51, 52, 53], [96, 97, 98, 99]],
      [2, [0, 1, 2, 3, 4], [48, 49, 50, 51, 52, 53, 54], [95, 96, 97, 98, 99]],
    ]) {
      await act(async () => root.render(React.createElement(Virtualizer, { 'aria-label': 'Results', items, height: 120, itemHeight: 40, overscan })));
      const currentViewport = viewport();
      if (firstViewport) assert.equal(currentViewport, firstViewport);
      else firstViewport = currentViewport;
      currentViewport.scrollTop = 0;
      await act(async () => currentViewport.dispatchEvent(new Event('scroll', { bubbles: true })));
      assert.deepEqual(mounted(), expectedStart);
      currentViewport.scrollTop = 2000;
      await act(async () => currentViewport.dispatchEvent(new Event('scroll', { bubbles: true })));
      assert.deepEqual(mounted(), expectedMiddle);
      currentViewport.scrollTop = 3880;
      await act(async () => currentViewport.dispatchEvent(new Event('scroll', { bubbles: true })));
      assert.deepEqual(mounted(), expectedEnd);
      assert.equal(presentation().style.height, '4000px');
    }
    await act(async () => root.render(React.createElement(Virtualizer, { 'aria-label': 'Results', items: items.slice(0, 50), height: 160, itemHeight: 32, overscan: 0 })));
    const resizedViewport = viewport();
    resizedViewport.scrollTop = 0;
    await act(async () => env.resize(resizedViewport));
    await act(async () => resizedViewport.dispatchEvent(new Event('scroll', { bubbles: true })));
    assert.equal(resizedViewport.clientHeight, 160);
    assert.equal(resizedViewport.style.blockSize, '160px');
    assert.equal(presentation().style.height, '1600px');
    assert.deepEqual(mounted(), [0, 1, 2, 3, 4]);

    await act(async () => root.render(React.createElement(Virtualizer, { 'aria-label': 'Results', items, height: 120, itemHeight: 40, overscan: 2 })));
    const currentViewport = viewport();
    currentViewport.scrollTop = 2000;
    await act(async () => currentViewport.dispatchEvent(new Event('scroll', { bubbles: true })));
    const focused = container.querySelector('[aria-posinset="51"]');
    await act(async () => focused.focus());
    assert.equal(document.activeElement, focused);
    const focusedIdentity = focused.getAttribute('aria-posinset');
    currentViewport.scrollTop = 3880;
    await act(async () => currentViewport.dispatchEvent(new Event('scroll', { bubbles: true })));
    assert.equal(document.activeElement, focused);
    assert.equal(focused.getAttribute('aria-posinset'), focusedIdentity);
    assert.equal(focused.textContent, 'Item 50');
    assert.equal(mounted().includes(50), true);
    assert.deepEqual(mounted().filter((index) => index >= 95), [95, 96, 97, 98, 99]);
    assert.equal(presentation().style.height, '4000px');
  } finally {
    await act(async () => document.activeElement?.blur());
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 Menu ordering and GridList disabled hooks stay canonical', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const eventsSeen = [];
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(Menu, {
        'aria-label': 'Actions', items: [{ id: 'enabled', label: 'Enabled' }, { id: 'disabled', label: 'Disabled', disabled: true }],
        onAction: (item) => eventsSeen.push(['action', item.id]), onSelect: (item) => eventsSeen.push(['select', item.id]),
      }),
      React.createElement(GridList, {
        'aria-label': 'Files', items: [{ id: 'active', label: 'Active' }, { id: 'blocked', label: 'Blocked', disabled: true }],
      }),
    )));
    const menuItems = [...container.querySelectorAll('[role="menuitem"]')];
    await act(async () => menuItems[0].click());
    await act(async () => menuItems[1].click());
    assert.deepEqual(eventsSeen, [['action', 'enabled'], ['select', 'enabled']]);
    const blocked = container.querySelector('[role="row"][data-muxui-state-disabled="true"]');
    assert.equal(blocked?.getAttribute('aria-disabled'), 'true');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 GridList layout and orientation reach the root and reject unsupported values', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const items = ['One'];
  const dataset = () => ({ ...container.querySelector('[role="grid"]').dataset });
  try {
    await act(async () => root.render(React.createElement(GridList, { 'aria-label': 'Files', items })));
    assert.deepEqual([dataset().muxuiStateLayout, dataset().muxuiStateOrientation], ['stack', 'vertical']);
    await act(async () => root.render(React.createElement(GridList, { 'aria-label': 'Files', items, layout: 'grid', orientation: 'horizontal' })));
    assert.deepEqual([dataset().muxuiStateLayout, dataset().muxuiStateOrientation], ['grid', 'horizontal']);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
  assert.throws(() => renderToString(React.createElement(GridList, { 'aria-label': 'Files', layout: 'masonry' })), /GridList layout/u);
  assert.throws(() => renderToString(React.createElement(GridList, { 'aria-label': 'Files', orientation: 'diagonal' })), /GridList orientation/u);
});

// Several inputs can be invalid at once, and the caller sees the first one the component checks.
test('R1.3 GridList reports the first invalid input in the order it checks: items, name, selection, className, layout, orientation', () => {
  const failure = (props) => {
    try {
      renderToString(React.createElement(GridList, props));
      return 'rendered';
    } catch (error) {
      return error.message;
    }
  };
  const named = { 'aria-label': 'Files' };
  const name = /requires label, aria-label, or aria-labelledby/u;
  const shape = /GridList (?:layout|orientation) must be/u;
  // Items first: neither the missing name nor a bad layout is reported over them.
  assert.doesNotMatch(failure({ items: 5, layout: 'masonry' }), name);
  assert.doesNotMatch(failure({ ...named, items: 5, layout: 'masonry' }), shape);
  // Then the name, ahead of the selection and the layout.
  assert.match(failure({ selectedIds: 5, layout: 'masonry' }), name);
  assert.match(failure({ layout: 'masonry' }), name);
  // Then the selection, controlled and then uncontrolled, ahead of the layout.
  assert.doesNotMatch(failure({ ...named, selectedIds: 5, layout: 'masonry' }), shape);
  assert.doesNotMatch(failure({ ...named, defaultSelectedIds: 5, layout: 'masonry' }), shape);
  assert.notEqual(failure({ ...named, selectedIds: 5 }), 'rendered');
  // Then the className, which cannot be turned into text when it is a symbol, ahead of the layout and the orientation.
  const symbol = /Cannot convert a Symbol value to a string/u;
  const className = Symbol('invalid');
  assert.match(failure({ ...named, className, layout: 'masonry' }), symbol);
  assert.match(failure({ ...named, className, orientation: 'diagonal' }), symbol);
  assert.match(failure({ ...named, className, layout: 'masonry', orientation: 'diagonal' }), symbol);
  assert.doesNotMatch(failure({ ...named, className, selectedIds: 5 }), symbol);
  assert.doesNotMatch(failure({ className, layout: 'masonry' }), symbol);
  assert.doesNotMatch(failure({ ...named, className, items: 5 }), symbol);
  // Then the layout, ahead of the orientation.
  assert.match(failure({ ...named, layout: 'masonry', orientation: 'diagonal' }), /GridList layout must be stack or grid/u);
  assert.match(failure({ ...named, orientation: 'diagonal' }), /GridList orientation must be vertical or horizontal/u);
});

test('R1.3 GridList.Item composes items, ignores items, and selects when controlled or uncontrolled', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const h = React.createElement;
  const itemRef = React.createRef();
  const changes = [];
  const fixture = (props) => h(GridList, { 'aria-label': 'Cards', items: [{ id: 'ignored', label: 'Ignored' }], onSelectionChange: (ids) => changes.push(ids), ...props },
    h(GridList.Item, { id: 'a', ref: itemRef, className: 'poster', style: { color: 'red' } }, 'Alpha'),
    h(GridList.Item, { id: 'b', textValue: 'Beta card' }, h('strong', null, 'Beta')));
  const rows = () => [...container.querySelectorAll('[role="row"]')];
  const selected = () => rows().filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.getAttribute('aria-label'));
  try {
    await act(async () => root.render(fixture({})));
    assert.deepEqual(rows().map((row) => row.getAttribute('aria-label')), ['Alpha', 'Beta card'], 'children replace items; textValue falls back to the text content');
    assert.equal(itemRef.current, rows()[0], 'the item ref targets the row');
    assert.ok(rows()[0].classList.contains('muxui-grid-list__item') && rows()[0].classList.contains('poster'));
    assert.equal(rows()[0].style.color, 'red');
    await act(async () => rows()[1].click());
    assert.deepEqual([changes, selected()], [[['b']], ['Beta card']], 'uncontrolled press selects');

    changes.length = 0;
    await act(async () => root.render(fixture({ key: 'controlled', selectedIds: ['a'] })));
    await act(async () => rows()[1].click());
    assert.deepEqual([changes, selected()], [[['b']], ['Alpha']], 'a controlled list reports the change and keeps its selection');
    await act(async () => root.render(fixture({ key: 'controlled', selectedIds: ['b'] })));
    assert.deepEqual(selected(), ['Beta card']);

    changes.length = 0;
    await act(async () => root.render(fixture({ key: 'multiple', selectionMode: 'multiple' })));
    await act(async () => rows()[0].click());
    await act(async () => rows()[1].click());
    assert.deepEqual(changes, [['a'], ['a', 'b']]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 GridList.Item disabled items and a disabled GridList stay inert and onAction returns identity fields', async () => {
  const env = createDom();
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const h = React.createElement;
  const seen = [];
  const fixture = ({ blocked = true, ...props } = {}) => h(GridList, { 'aria-label': 'Cards', onSelectionChange: (ids) => seen.push(['selection', ids]), onAction: (item) => seen.push(['action', item]), ...props },
    h(GridList.Item, { id: 'open', textValue: 'Open' }, 'Open'),
    h(GridList.Item, { id: 'blocked', textValue: 'Blocked', disabled: blocked }, 'Blocked'));
  const rows = () => [...container.querySelectorAll('[role="row"]')];
  try {
    await act(async () => root.render(fixture()));
    const [open, blocked] = rows();
    assert.deepEqual([blocked.getAttribute('data-muxui-state-disabled'), blocked.getAttribute('aria-disabled')], ['true', 'true']);
    await act(async () => blocked.click());
    assert.deepEqual(seen, [], 'a disabled item takes no press');
    await act(async () => open.click());
    assert.deepEqual(seen, [['action', { id: 'open', key: 'open', value: 'open' }]], 'compound onAction returns identity fields');

    seen.length = 0;
    await act(async () => root.render(fixture({ key: 'disabled-root', blocked: false, disabled: true })));
    for (const row of rows()) {
      assert.equal(row.getAttribute('aria-disabled'), 'true', 'a child disabled=false cannot re-enable an item under a disabled root');
      await act(async () => row.click());
    }
    assert.deepEqual(seen, []);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 Virtualizer grid layout validates its options, child, and ref', () => {
  const h = React.createElement;
  const poster = h(GridList, { 'aria-label': 'Posters', layout: 'grid' });
  const render = (props, ...children) => renderToString(h(Virtualizer, { layout: 'grid', ...props }, ...children));
  const positive = (property) => new RegExp(`Virtualizer ${property} must be a finite number greater than 0`, 'u');
  const invalidOptions = [
    ...[0, -1, Number.NaN, Number.POSITIVE_INFINITY].flatMap((value) => [
      [{ minItemWidth: value }, positive('minItemWidth')],
      [{ estimatedItemHeight: value }, positive('estimatedItemHeight')],
    ]),
    ...[0, -1, Number.NaN, 199, '300'].map((value) => [{ maxItemWidth: value }, /Virtualizer maxItemWidth must be Infinity or a finite number no smaller than minItemWidth/u]),
    ...[0, -1, 1.5, Number.NaN, '4'].map((value) => [{ maxColumns: value }, /Virtualizer maxColumns must be Infinity or an integer greater than 0/u]),
    ...[-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY].map((value) => [{ overscan: value }, /Virtualizer overscan must be a finite number greater than or equal to 0/u]),
  ];
  for (const [props, message] of invalidOptions) assert.throws(() => render(props, poster), message, JSON.stringify(props));
  assert.doesNotThrow(() => render({ minItemWidth: 120, maxItemWidth: 120, estimatedItemHeight: 1, maxColumns: Number.POSITIVE_INFINITY, overscan: 0 }, poster));
  assert.doesNotThrow(() => render({ maxItemWidth: Number.POSITIVE_INFINITY, maxColumns: 3 }, poster));

  const child = /Virtualizer grid layout requires a single GridList element as its child/u;
  assert.throws(() => render({}), child);
  assert.throws(() => render({}, 'Posters'), child);
  assert.throws(() => render({}, poster, poster), child);
  assert.throws(() => renderToString(h(Virtualizer, { layout: 'masonry', 'aria-label': 'Results' })), /Virtualizer layout must be stack or grid/u);
  assert.throws(() => render({ ref: React.createRef() }, poster), /renders no element of its own, so it takes no ref/u);
});

test('R1.3 Virtualizer fails loudly on props that belong to the other layout', () => {
  const h = React.createElement;
  const poster = h(GridList, { 'aria-label': 'Posters', layout: 'grid' });
  const gridListOwned = { 'aria-label': 'Films', 'aria-labelledby': 'heading', items: [], height: 200, itemHeight: 40, disabled: false, onScroll() {}, className: 'films', style: {} };
  for (const [name, value] of Object.entries(gridListOwned)) {
    assert.throws(() => renderToString(h(Virtualizer, { layout: 'grid', [name]: value }, poster)), new RegExp(`Virtualizer layout="grid" takes no ${name}; set it on the GridList`, 'u'), name);
  }
  for (const [name, value] of Object.entries({ minItemWidth: 96, maxItemWidth: 200, estimatedItemHeight: 300, maxColumns: 4 })) {
    assert.throws(() => renderToString(h(Virtualizer, { 'aria-label': 'Results', layout: 'stack', [name]: value })), new RegExp(`Virtualizer ${name} applies to layout="grid" only`, 'u'), name);
  }
  // An undefined prop is absent, and stack mode has always ignored children.
  assert.doesNotThrow(() => renderToString(h(Virtualizer, { layout: 'grid', 'aria-label': undefined, items: undefined, className: undefined }, poster)));
  assert.doesNotThrow(() => renderToString(h(Virtualizer, { 'aria-label': 'Results', items: ['One'], minItemWidth: undefined, maxColumns: undefined }, 'ignored')));
});

// Several inputs can be invalid at once, and the caller sees the first one the component checks. Each step below is invalid together
// with every later step, so it is the message only while nothing before it is wrong.
test('R1.3 Virtualizer reports the first invalid input in the order it checks, in stack and in grid layout', () => {
  const h = React.createElement;
  const poster = h(GridList, { 'aria-label': 'Posters', layout: 'grid' });
  const failure = (props, ...children) => {
    try {
      renderToString(h(Virtualizer, props, ...children));
      return 'rendered';
    } catch (error) {
      return error.message;
    }
  };
  const inOrder = (steps, render) => steps.forEach(([props, message], index) => {
    const together = Object.assign({}, ...steps.slice(index).reverse().map(([later]) => later));
    assert.match(render(together, index), message, `step ${index}: ${JSON.stringify(props)}`);
  });
  const symbol = /Cannot convert a Symbol value to a string/u;
  inOrder([
    [{ layout: 'masonry' }, /Virtualizer layout must be stack or grid/u],
    [{ layout: 'stack', minItemWidth: 100 }, /minItemWidth applies to layout="grid" only/u],
    [{ 'aria-label': undefined }, /Virtualizer requires label, aria-label, or aria-labelledby/u],
    [{ 'aria-label': 'Results', itemHeight: 0 }, /Virtualizer itemHeight must be a finite number greater than 0/u],
    [{ 'aria-label': 'Results', height: 0 }, /Virtualizer height must be a finite number greater than 0/u],
    [{ 'aria-label': 'Results', overscan: -1 }, /Virtualizer overscan must be a finite number greater than or equal to 0/u],
    // An items list that is not a list fails ahead of the className, whose symbol cannot be turned into text.
    [{ 'aria-label': 'Results', items: 5 }, /items\.map is not a function/u],
    [{ 'aria-label': 'Results', className: Symbol('invalid') }, symbol],
  ], (props) => failure(props));
  inOrder([
    [{ layout: 'masonry' }, /Virtualizer layout must be stack or grid/u],
    [{ layout: 'grid', height: 10 }, /layout="grid" takes no height; set it on the GridList/u],
    [{ layout: 'grid', minItemWidth: 0 }, /Virtualizer minItemWidth must be a finite number greater than 0/u],
    [{ layout: 'grid', estimatedItemHeight: 0 }, /Virtualizer estimatedItemHeight must be a finite number greater than 0/u],
    [{ layout: 'grid', maxItemWidth: 50 }, /Virtualizer maxItemWidth must be Infinity or a finite number no smaller than minItemWidth/u],
    [{ layout: 'grid', maxColumns: 0 }, /Virtualizer maxColumns must be Infinity or an integer greater than 0/u],
    [{ layout: 'grid', overscan: -1 }, /Virtualizer overscan must be a finite number greater than or equal to 0/u],
    [{ layout: 'grid' }, /Virtualizer grid layout requires a single GridList element as its child/u],
    [{ layout: 'grid', ref: React.createRef() }, /renders no element of its own, so it takes no ref/u],
  ], (props, index) => failure(props, ...(index < 8 ? [] : [poster])));
});

/**
 * Asserts the order a component checks its inputs in. `steps` lists them in that order, each a patch that makes one input
 * invalid and the message it is reported with; `base` makes every input valid. Step n is rendered invalid together with every
 * later step, so its message appears only while nothing before it is wrong, and rendering `base` alone is clean.
 */
function reportsInOrder(Component, base, steps) {
  const failure = (props) => {
    try {
      renderToString(React.createElement(Component, props));
      return 'rendered';
    } catch (error) {
      return error.message;
    }
  };
  assert.equal(failure(base), 'rendered');
  steps.forEach(([patch, message], index) => {
    const together = Object.assign({}, base, ...steps.slice(index).reverse().map(([later]) => later));
    assert.match(failure(together), message, `step ${index}: ${Object.keys(patch).join(', ')}`);
    // The step on its own is the same failure, so nothing else stands in for it.
    assert.match(failure({ ...base, ...patch }), message, `step ${index} alone`);
  });
}

test('R1.3 ColorSwatchPicker reports the first invalid input in the order it checks: items, name, value, defaultValue', () => {
  reportsInOrder(ColorSwatchPicker, { 'aria-label': 'Colors', items: ['#ff0000', '#00ff00'] }, [
    [{ items: 5 }, /items\.map is not a function/u],
    // An item that is not a color fails ahead of a later duplicate, in item order.
    [{ items: ['nope'] }, /ColorSwatchPicker values must be valid CSS color strings/u],
    [{ items: ['#ff0000', '#f00'] }, /ColorSwatchPicker items must have distinct colors: /u],
    [{ 'aria-label': undefined }, /ColorSwatchPicker requires label, aria-label, or aria-labelledby/u],
    [{ value: 5 }, /ColorSwatchPicker values must be Mux UI color strings/u],
    [{ defaultValue: 'nope' }, /ColorSwatchPicker values must be valid CSS color strings/u],
  ]);
});

test('R1.3 Tabs reports the first invalid input in the order it checks: items, name, size, variant', () => {
  reportsInOrder(Tabs, { 'aria-label': 'Sections', items: [{ id: 'one', label: 'One', panel: 'One' }, { id: 'two', label: 'Two', panel: 'Two' }] }, [
    [{ items: 5 }, /items\.map is not a function/u],
    [{ items: [{ id: 'one', label: 'One', panel: 'One', panelId: 'one-panel' }] }, /Tabs item one takes panel or panelId, not both/u],
    [{ 'aria-label': undefined }, /Tabs requires label, aria-label, or aria-labelledby/u],
    [{ size: 'xl' }, /Tabs size must be one of: sm, md, lg/u],
    [{ variant: 'rail' }, /Tabs variant must be one of: underline, pill, overflow, segment/u],
  ]);
});

test('R1.3 TagGroup reports the first invalid input in the order it checks: items, name, variant, color, item color', () => {
  reportsInOrder(TagGroup, { label: 'Tags', items: [{ id: 'one', label: 'One' }, 'Two'] }, [
    [{ items: 5 }, /items\.map is not a function/u],
    [{ label: undefined }, /TagGroup requires label, aria-label, or aria-labelledby/u],
    [{ variant: 'filled' }, /TagGroup variant must be one of: soft, outline, dot, strong/u],
    [{ color: 'crimson' }, /TagGroup color must be one of: neutral, brand/u],
    [{ items: [{ id: 'one', label: 'One', color: 'crimson' }] }, /TagGroup item color must be one of: neutral, brand/u],
  ]);
});

test('R1.3 Table reports the first invalid input in the order it checks: rows, columns, sortDescriptor, name, selection, className', () => {
  const failing = (message) => ({ get id() { throw new Error(message); } });
  reportsInOrder(Table, { 'aria-label': 'People', columns: [{ id: 'a', label: 'A', sortable: true }], rows: [{ id: '1', a: 'x' }] }, [
    // The rows and the columns each throw their own error from a getter, so the order they are read in shows.
    [{ rows: [failing('rows boom')] }, /rows boom/u],
    [{ columns: [failing('columns boom')] }, /columns boom/u],
    [{ sortDescriptor: { column: 'zzz', direction: 'ascending' } }, /Table sortDescriptor column must be sortable: zzz/u],
    [{ 'aria-label': undefined }, /Table requires label, aria-label, or aria-labelledby/u],
    [{ selectedIds: { map() { throw new Error('selected boom'); } } }, /selected boom/u],
    [{ defaultSelectedIds: { map() { throw new Error('default boom'); } } }, /default boom/u],
    [{ className: Symbol('invalid') }, /Cannot convert a Symbol value to a string/u],
  ]);
});

// A sort descriptor is read as the checks reach it: its keys first, then its column, then its direction, and the checks that
// fail first stop the reads. These are the reads a recording proxy and recording getters see, which the move must not change.
test('R1.3 Table reads a sort descriptor\'s keys first and its properties only as the checks reach them', () => {
  const columns = [{ id: 'a', label: 'A', sortable: true }];
  const render = (sortDescriptor) => {
    try {
      renderToString(React.createElement(Table, { 'aria-label': 'People', columns, rows: [{ id: '1', a: 'x' }], sortDescriptor }));
      return 'rendered';
    } catch (error) {
      return error.message;
    }
  };
  const recorded = (descriptor) => {
    const log = [];
    const proxy = new Proxy(descriptor, {
      get(target, key, receiver) { log.push(`get ${String(key)}`); return Reflect.get(target, key, receiver); },
      ownKeys(target) { log.push('ownKeys'); return Reflect.ownKeys(target); },
      getOwnPropertyDescriptor(target, key) { log.push(`descriptor ${String(key)}`); return Reflect.getOwnPropertyDescriptor(target, key); },
    });
    return [render(proxy), log];
  };
  const invalid = /Table sortDescriptor must be \{column: string; direction: ascending\|descending\}/u;
  const keysThenColumnDirection = ['ownKeys', 'descriptor column', 'descriptor direction'];
  const checks = {
    valid: [{ column: 'a', direction: 'ascending' }, 'rendered', [...keysThenColumnDirection, 'get column', 'get direction', 'get column', 'get column', 'get direction']],
    'valid descending': [{ column: 'a', direction: 'descending' }, 'rendered', [...keysThenColumnDirection, 'get column', 'get direction', 'get direction', 'get column', 'get column', 'get direction']],
    // A wrong number of keys stops before any property is read.
    'three keys': [{ column: 'a', direction: 'ascending', extra: 1 }, invalid, [...keysThenColumnDirection, 'descriptor extra']],
    'one key': [{ column: 'a' }, invalid, ['ownKeys', 'descriptor column']],
    'a column that is not text stops before the direction': [{ column: 5, direction: 'ascending' }, invalid, [...keysThenColumnDirection, 'get column']],
    'a direction that is neither': [{ column: 'a', direction: 'up' }, invalid, [...keysThenColumnDirection, 'get column', 'get direction', 'get direction']],
    'a column that is not sortable': [{ column: 'zzz', direction: 'ascending' }, /Table sortDescriptor column must be sortable: zzz/u, [...keysThenColumnDirection, 'get column', 'get direction', 'get column', 'get column']],
    'an array': [[], invalid, []],
  };
  for (const [label, [descriptor, message, reads]] of Object.entries(checks)) {
    const [outcome, log] = recorded(descriptor);
    if (message === 'rendered') assert.equal(outcome, 'rendered', label);
    else assert.match(outcome, message, label);
    assert.deepEqual(log, reads, label);
  }
  // Getters stop where they throw: a column that throws is reached before the direction, a direction after the column, and neither
  // is reached when the keys already fail.
  const getters = (column, direction, extra = {}) => {
    const log = [];
    const descriptor = Object.defineProperties({ ...extra }, {
      column: { enumerable: true, get() { log.push('column'); return column(); } },
      direction: { enumerable: true, get() { log.push('direction'); return direction(); } },
    });
    return [render(descriptor), log];
  };
  const throws = (message) => () => { throw new Error(message); };
  assert.deepEqual(getters(throws('column getter'), () => 'ascending'), ['column getter', ['column']]);
  assert.deepEqual(getters(() => 'a', throws('direction getter')), ['direction getter', ['column', 'direction']]);
  assert.deepEqual(getters(throws('column getter'), () => 'ascending', { extra: 1 }).map((result) => (typeof result === 'string' ? result.replace(/\{.*$/u, '') : result)), ['Table sortDescriptor must be ', []]);
  assert.deepEqual(getters(() => 'a', () => 'ascending'), ['rendered', ['column', 'direction', 'column', 'column', 'direction']]);
  assert.deepEqual(getters(() => 'a', () => 'descending'), ['rendered', ['column', 'direction', 'direction', 'column', 'column', 'direction']]);
  assert.deepEqual(getters(() => 'zzz', () => 'ascending'), ['Table sortDescriptor column must be sortable: zzz', ['column', 'direction', 'column', 'column']]);
});

test('R1.3 Tree reports the first invalid input in the order it checks: name, expansionTrigger, items, expandedIds, defaultExpandedIds, selectedIds, defaultSelectedIds, className', () => {
  const throwing = (message) => ({ map() { throw new Error(message); } });
  reportsInOrder(Tree, { 'aria-label': 'Files', items: [{ id: 'a', label: 'A', children: [{ id: 'a1', label: 'A1' }] }] }, [
    [{ 'aria-label': undefined }, /Tree requires label, aria-label, or aria-labelledby/u],
    [{ expansionTrigger: 'tap' }, /Tree expansionTrigger must be one of: chevron, row/u],
    [{ items: 5 }, /items\.map is not a function/u],
    [{ expandedIds: throwing('expanded boom') }, /expanded boom/u],
    [{ defaultExpandedIds: throwing('initial expansion boom') }, /initial expansion boom/u],
    [{ selectedIds: throwing('selected boom') }, /selected boom/u],
    [{ defaultSelectedIds: throwing('initial selection boom') }, /initial selection boom/u],
    [{ className: Symbol('invalid') }, /Cannot convert a Symbol value to a string/u],
  ]);
  // The nested items are read before the sets: an item list that fails below the first level is reported first too.
  assert.throws(() => renderToString(React.createElement(Tree, { 'aria-label': 'Files', items: [{ id: 'a', children: 5 }], selectedIds: throwing('selected boom') })), /items\.map is not a function/u);
});

// React warns once per owner about the children of an element when an array of them has no keys. Tree passes an item's content and its
// nested items as arguments, which is why the warning never fires, so a fresh process renders a nested tree and reports what React logged.
test('R1.3 Tree hands React no unkeyed children to warn about', () => {
  const script = `
    import React from 'react';
    import { renderToString } from 'react-dom/server';
    import { Tree } from ${JSON.stringify(new URL('../src/tree.ts', import.meta.url).href)};
    const logged = [];
    console.error = (...args) => logged.push(String(args[0]));
    renderToString(React.createElement(Tree, {
      'aria-label': 'Files',
      defaultExpandedIds: 'all',
      items: [{ id: 'a', label: 'A', children: [{ id: 'a1', label: 'A1', children: [{ id: 'a2', label: 'A2' }] }, 'A3'] }, 'B'],
    }));
    console.log(JSON.stringify(logged));
  `;
  const run = runChild(process.execPath, ['--input-type=module', '-e', script], { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), []);
});

test('R1.3 Virtualizer grid layout needs a vertical grid GridList and renders on the server', () => {
  const h = React.createElement;
  const grid = (props) => renderToString(h(Virtualizer, { layout: 'grid' }, h(GridList, { 'aria-label': 'Posters', ...props }, h(GridList.Item, { id: 'a' }, 'Alpha'))));
  for (const props of [{}, { layout: 'stack' }, { layout: 'grid', orientation: 'horizontal' }]) {
    assert.throws(() => grid(props), /GridList inside a grid Virtualizer must use layout="grid" and the vertical orientation/u, JSON.stringify(props));
  }
  const html = grid({ layout: 'grid' });
  assert.match(html, /data-muxui-virtualized="true"/u, 'the GridList marks itself for virtualized CSS');
  assert.doesNotMatch(html, /muxui-virtualizer/u, 'grid mode renders no Virtualizer element');
  assert.doesNotMatch(renderToString(h(GridList, { 'aria-label': 'Posters', layout: 'grid' })), /data-muxui-virtualized/u, 'a GridList outside a Virtualizer is not virtualized');
  assert.match(renderToString(h(Virtualizer, { 'aria-label': 'Results', items: ['One'] })), /class="muxui-virtualizer"/u, 'stack mode keeps its own viewport');
});

test('R1.3 Virtualizer grid mounts partial last rows without throwing', async () => {
  const env = installVirtualizerDom({ measuredItemHeight: 100 });
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const h = React.createElement;
  // DOM order waits for scrolling to end, so compare the mounted set in item order.
  const mounted = () => [...container.querySelectorAll('[role="row"]')].map((row) => Number(row.getAttribute('aria-rowindex')) - 1).sort((left, right) => left - right);
  const grid = () => container.querySelector('[role="grid"]');
  const render = (count, overscan, maxColumns = 3) => act(async () => root.render(h(Virtualizer, { layout: 'grid', minItemWidth: 100, estimatedItemHeight: 100, maxColumns, overscan },
    h(GridList, { 'aria-label': 'Cards', layout: 'grid' }, Array.from({ length: count }, (_, index) => h(GridList.Item, { key: index, id: String(index), textValue: `Card ${index}` }, `Card ${index}`))))));
  const scrollTo = async (top) => {
    grid().scrollTop = top;
    await act(async () => grid().dispatchEvent(new Event('scroll', { bubbles: true })));
  };
  try {
    // The 40px viewport shows one 100px row at a time; at 3 columns row 0 holds items 0 to 2.
    for (const [count, overscan, atStart, atEnd] of [
      [1, 0, [0], [0]],
      [1, 2, [0], [0]],
      [2, 0, [0, 1], [0, 1]],
      [7, 0, [0, 1, 2], [6]],
      [7, 1, [0, 1, 2, 3, 4, 5], [3, 4, 5, 6]],
      [7, 2, [0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6]],
    ]) {
      await render(count, overscan);
      await scrollTo(0);
      assert.deepEqual(mounted(), atStart, `${count} items, overscan ${overscan}: top`);
      await scrollTo(10_000);
      assert.deepEqual(mounted(), atEnd, `${count} items, overscan ${overscan}: end`);
    }

    // The collection changing size, and the column count changing, while scrolled to the end.
    await render(7, 0);
    await scrollTo(10_000);
    assert.deepEqual(mounted(), [6]);
    await render(7, 0, 2);
    assert.deepEqual(mounted(), [4, 5], 'two columns re-flow the partial last row; the view keeps its offset');
    await render(2, 0);
    assert.deepEqual(mounted(), [0, 1], 'a shrunk collection re-clamps the scroll position');
    await render(0, 0);
    assert.deepEqual(mounted(), [], 'an empty collection mounts nothing');
    await render(7, 0);
    await scrollTo(0);
    assert.deepEqual(mounted(), [0, 1, 2], 'a collection that grows again mounts its first row');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.3 a GridList nested in a virtualized grid item is not itself virtualized', async () => {
  const env = installVirtualizerDom({ measuredItemHeight: 100 });
  const container = document.querySelector('#root');
  const root = createRoot(container);
  const h = React.createElement;
  const errors = [];
  const onError = (event) => errors.push(event.message);
  window.addEventListener('error', onError);
  try {
    const tags = (id) => h(GridList, { 'aria-label': `Tags of ${id}`, selectionMode: 'single' },
      ['x', 'y'].map((tag) => h(GridList.Item, { key: tag, id: tag, textValue: `Tag ${tag}` }, `Tag ${tag}`)));
    const cards = ['a', 'b'].map((id) => h(GridList.Item, { key: id, id, textValue: `Card ${id}` }, h('strong', null, `Card ${id}`), tags(id)));
    await act(async () => root.render(h(Virtualizer, { layout: 'grid', minItemWidth: 100, estimatedItemHeight: 100, maxColumns: 2 },
      h(GridList, { 'aria-label': 'Cards', layout: 'grid', selectionMode: 'single' }, cards))));
    const grids = [...container.querySelectorAll('[role="grid"]')];
    const [outer, ...nested] = grids;
    assert.equal(outer.hasAttribute('data-muxui-virtualized'), true, 'the outer list is virtualized');
    assert.equal(nested.length, 2, 'each card holds a nested list');
    for (const grid of nested) {
      assert.equal(grid.hasAttribute('data-muxui-virtualized'), false, 'a nested list is not virtualized');
      assert.equal(grid.dataset.muxuiStateLayout, 'stack');
      assert.deepEqual([...grid.querySelectorAll('[role="row"]')].map((row) => row.textContent), ['Tag x', 'Tag y'], 'a nested list mounts all of its own rows');
    }
    assert.deepEqual(errors, []);
  } finally {
    window.removeEventListener('error', onError);
    await act(async () => root.unmount());
    env.restore();
  }
});
