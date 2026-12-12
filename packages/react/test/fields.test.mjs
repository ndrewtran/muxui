import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { DatePickerContext, DateRangePickerContext } from 'react-aria-components';
import { Checkbox } from '../src/components.ts';
import {
  Autocomplete,
  CheckboxGroup,
  DateField,
  DatePicker,
  DateRangePicker,
  Form,
  NumberField,
  SearchField,
  Switch,
  TextField,
  TimeField,
} from '../src/fields.ts';
import { installDom } from './support/dom.mjs';

function OptionsWrapper() {
  return React.createElement(React.Fragment, null,
    React.createElement(Checkbox, { value: 'sms' }, 'SMS'));
}

function contrastRatio(foreground, background) {
  const luminance = (hex) => {
    const channels = [0, 1, 2].map((index) => Number.parseInt(hex.slice(index * 2 + 1, index * 2 + 3), 16) / 255);
    return channels.reduce((total, channel, index) => {
      const linear = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      return total + linear * [0.2126, 0.7152, 0.0722][index];
    }, 0);
  };
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test('single-line field families expose the shared sm/md/lg size axis', () => {
  const controls = [TextField, SearchField, NumberField, Switch, DateField, DatePicker, DateRangePicker, TimeField];
  for (const size of ['sm', 'md', 'lg']) {
    for (const Control of controls) {
      const props = { label: 'Value', size };
      if (Control === DateRangePicker) props['aria-label'] = 'Range';
      const markup = renderToString(React.createElement(Control, props));
      assert.match(markup, new RegExp(`data-muxui-size="${size}"`, 'u'));
    }
  }
  assert.throws(() => renderToString(React.createElement(TextField, { label: 'Value', size: 'xl' })), /TextField size must be one of/u);
});

function fields({ onText, onNumber, onSearch, onDate, onTime, onRange, onSwitch, onGroup, onSubmit, onReset } = {}) {
  return React.createElement(React.Fragment, null,
    React.createElement(TextField, { label: 'Name', description: 'Display name', errorMessage: 'Name is required', invalid: true, defaultValue: 'Andrew', onChange: onText }),
    React.createElement(NumberField, { label: 'Quantity', defaultValue: 2, minValue: 0, onChange: onNumber }),
    React.createElement(SearchField, { label: 'Search', onChange: onSearch }),
    React.createElement(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'] }),
    React.createElement(CheckboxGroup, { label: 'Alerts', name: 'alerts', defaultValue: ['email'], onChange: onGroup },
      React.createElement(Checkbox, { value: 'email' }, 'Email'), React.createElement(Checkbox, { value: 'sms' }, 'SMS')),
    React.createElement(Switch, { label: 'Enabled', description: 'Apply changes', errorMessage: 'Choose a setting', invalid: true, defaultSelected: false, onChange: onSwitch }),
    React.createElement(DateField, { label: 'Birthday', defaultValue: '2026-08-26', onChange: onDate }),
    React.createElement(DatePicker, { label: 'Due date', defaultValue: '2026-08-26', onChange: onDate }),
    React.createElement(DateRangePicker, { label: 'Trip', startName: 'tripStart', endName: 'tripEnd', defaultValue: { start: '2026-08-26', end: '2026-09-01' }, onChange: onRange }),
    React.createElement(Form, { onSubmit, onReset },
      React.createElement(TimeField, { label: 'Start', name: 'startTime', defaultValue: '09:30', onChange: onTime }),
      React.createElement('button', { type: 'submit' }, 'Submit'), React.createElement('button', { type: 'reset' }, 'Reset')),
  );
}

test('R1.2 fields preserve MuxUI labels, errors, SSR, hydration, and state callbacks', async () => {
  const server = renderToString(fields());
  for (const marker of ['muxui-text-field', 'muxui-number-field', 'muxui-search-field', 'muxui-autocomplete', 'muxui-checkbox-group', 'muxui-switch', 'muxui-date-field', 'muxui-date-picker', 'muxui-date-range-picker', 'muxui-time-field', 'muxui-form']) assert.match(server, new RegExp(marker));
  assert.match(server, /Display name/u);
  assert.match(server, /Name is required/u);
  const dom = new JSDOM(`<!doctype html><div id="root">${server}</div>`);
  const restore = installDom(dom);
  let root;
  try {
    await act(async () => { root = hydrateRoot(document.querySelector('#root'), fields()); });
    assert.equal(document.querySelectorAll('label').length >= 7, true);
    assert.equal(document.querySelector('[data-muxui-state-invalid]') !== null, true);
    assert.equal(document.querySelector('.muxui-switch input')?.checked, false);
    assert.equal(document.querySelector('.muxui-switch-field')?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.match(document.querySelector('.muxui-switch-field')?.textContent ?? '', /Apply changes.*Choose a setting/u);
    assert.equal(document.querySelector('.muxui-search-field__clear svg')?.getAttribute('aria-hidden'), 'true');
    assert.equal(document.querySelector('.muxui-search-field__clear svg')?.getAttribute('focusable'), 'false');
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('Form renders name-keyed external validation errors through field error parts', () => {
  const validationErrors = {
    username: 'Username is already taken',
    quantity: ['Quantity is required', 'Quantity must be positive'],
  };
  const markup = renderToString(React.createElement(Form, {
    validationBehavior: 'aria',
    validationErrors,
  },
  React.createElement(TextField, { name: 'username', label: 'Username' }),
  React.createElement(NumberField, { name: 'quantity', label: 'Quantity' }),
  React.createElement(TextField, { name: 'valid', label: 'Valid field' })));
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`);
  const root = dom.window.document.querySelector('form');
  const errors = [...root.querySelectorAll('.muxui-field-error')];
  assert.equal(errors.length, 2);
  assert.match(errors[0].textContent, /Username is already taken/u);
  assert.match(errors[1].textContent, /Quantity is required Quantity must be positive/u);
  const usernameInput = root.querySelector('input[name="username"]');
  const quantityInput = root.querySelector('.muxui-number-field input:not([type="hidden"])');
  const validInput = root.querySelector('input[name="valid"]');
  assert.ok(usernameInput);
  assert.ok(quantityInput);
  assert.ok(validInput);
  assert.equal(usernameInput.getAttribute('aria-invalid'), 'true');
  assert.equal(quantityInput.closest('.muxui-number-field')?.getAttribute('data-muxui-state-invalid'), 'true');
  assert.equal(quantityInput.getAttribute('aria-invalid'), 'true');
  const usernameDescriptions = usernameInput.getAttribute('aria-describedby')?.split(' ') ?? [];
  assert.equal(usernameDescriptions.some((id) => root.ownerDocument.getElementById(id)?.textContent.includes('Username is already taken')), true);
  const validField = validInput.closest('.muxui-text-field');
  assert.ok(validField);
  assert.equal(validField.querySelector('.muxui-field-error'), null);
  const invalidFields = [...root.querySelectorAll('[data-muxui-state-invalid]')];
  assert.equal(invalidFields.length >= 2, true);
  dom.window.close();
});

test('Form validation errors cover Mux-owned temporal names without duplicate FormData', async () => {
  const validationErrors = {
    startTime: ['Start time is required', 'Start time must be in business hours'],
    tripStart: 'Trip must start on an available date',
    tripEnd: 'Trip must end after it starts',
    localTime: 'Server error is hidden by the local message',
  };
  const renderFields = (errors) => React.createElement(Form, {
    validationBehavior: 'aria',
    validationErrors: errors,
  },
  React.createElement(TimeField, { label: 'Start time', name: 'startTime', defaultValue: '09:30' }),
  React.createElement(TimeField, { label: 'Local time', name: 'localTime', defaultValue: '10:00', errorMessage: 'Local error' }),
  React.createElement(DateRangePicker, {
    label: 'Trip',
    startName: 'tripStart',
    endName: 'tripEnd',
    defaultValue: { start: '2026-08-26', end: '2026-09-01' },
  }));
  const server = renderToString(renderFields(validationErrors));
  assert.match(server, /Start time is required Start time must be in business hours/u);
  assert.match(server, /Trip must start on an available date Trip must end after it starts/u);
  assert.match(server, /Local error/u);
  assert.doesNotMatch(server, /Server error is hidden by the local message/u);

  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(renderFields(validationErrors)));
    const form = host.querySelector('form');
    const time = host.querySelector('.muxui-time-field');
    const localTime = host.querySelectorAll('.muxui-time-field')[1];
    const range = host.querySelector('.muxui-date-range-picker');
    assert.equal(form?.noValidate, true);
    assert.equal(time?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.equal(time?.querySelector('[data-muxui-state-type="hour"]')?.getAttribute('aria-invalid'), 'true');
    assert.match(time?.querySelector('.muxui-field-error')?.textContent ?? '', /Start time is required Start time must be in business hours/u);
    assert.equal(localTime?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.match(localTime?.querySelector('.muxui-field-error')?.textContent ?? '', /Local error/u);
    assert.doesNotMatch(localTime?.textContent ?? '', /Server error is hidden by the local message/u);
    assert.equal(range?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.equal(range?.querySelector('[data-muxui-state-type="day"]')?.getAttribute('aria-invalid'), 'true');
    assert.match(range?.querySelector('.muxui-field-error')?.textContent ?? '', /Trip must start on an available date Trip must end after it starts/u);

    const formData = new dom.window.FormData(form);
    assert.deepEqual(formData.getAll('startTime'), ['09:30']);
    assert.deepEqual(formData.getAll('localTime'), ['10:00']);
    assert.deepEqual(formData.getAll('tripStart'), ['2026-08-26']);
    assert.deepEqual(formData.getAll('tripEnd'), ['2026-09-01']);

    await act(async () => root.render(renderFields({})));
    assert.equal(time?.getAttribute('data-muxui-state-invalid'), null);
    assert.equal(time?.querySelector('.muxui-field-error'), null);
    assert.equal(time?.querySelector('[data-muxui-state-type="hour"]')?.getAttribute('aria-invalid'), null);
    assert.equal(range?.getAttribute('data-muxui-state-invalid'), null);
    assert.equal(range?.querySelector('.muxui-field-error'), null);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('SearchField keeps its clear action in the input control grid with supporting text', async () => {
  const markup = renderToString(React.createElement(SearchField, {
    label: 'Search',
    description: 'Find a result',
    errorMessage: 'No result found',
    defaultValue: 'MuxUI',
    invalid: true,
  }));
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`);
  const control = dom.window.document.querySelector('.muxui-search-field__control');
  assert.ok(control);
  assert.equal(control.querySelector('input')?.parentElement, control);
  const clear = control.querySelector('.muxui-search-field__clear');
  assert.equal(clear?.parentElement, control);
  assert.equal(clear?.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
  assert.equal(clear?.querySelector('svg')?.getAttribute('focusable'), 'false');
  assert.equal(clear?.getAttribute('aria-label'), 'Clear search');
  assert.match(dom.window.document.querySelector('.muxui-search-field')?.textContent ?? '', /Find a result.*No result found/u);
  const css = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.muxui-search-field__control\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/u);
  assert.match(css, /\.muxui-search-field__control \.muxui-field-input\s*\{[^}]*padding-inline-end:/u);
  dom.window.close();
});

test('SearchField clear control keeps RAC clearing and the MuxUI callback', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const env = installDom(dom);
  const host = document.querySelector('#root');
  const root = createRoot(host);
  let clears = 0;
  try {
    await act(async () => root.render(React.createElement(SearchField, {
      label: 'Search',
      defaultValue: 'MuxUI',
      onClear: () => { clears += 1; },
    })));
    const input = host.querySelector('.muxui-search-field input');
    const clear = host.querySelector('.muxui-search-field__clear');
    assert.equal(host.querySelector('.muxui-search-field').hasAttribute('data-muxui-state-empty'), false);
    assert.equal(input.value, 'MuxUI');
    await act(async () => clear.click());
    assert.equal(input.value, '');
    assert.equal(clears, 1);
    assert.equal(host.querySelector('.muxui-search-field').getAttribute('data-muxui-state-empty'), 'true');
  } finally {
    await act(async () => root.unmount());
    env();
    dom.window.close();
  }
});

test('SearchField Escape clears through onClear and Enter calls onSubmit', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const env = installDom(dom);
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const events = [];
  try {
    await act(async () => root.render(React.createElement(SearchField, {
      label: 'Search',
      defaultValue: 'MuxUI',
      onChange: (value) => events.push(['change', value]),
      onClear: () => events.push(['clear']),
      onSubmit: (value) => events.push(['submit', value]),
    })));
    const input = host.querySelector('.muxui-search-field input');
    const key = (keyName) => act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true })));
    await key('Enter');
    await key('Escape');
    assert.equal(input.value, '');
    await key('Escape');
    assert.deepEqual(events, [['submit', 'MuxUI'], ['change', ''], ['clear']]);
  } finally {
    await act(async () => root.unmount());
    env();
    dom.window.close();
  }
});

test('TextField keeps standard native input attributes on the input part', () => {
  const markup = renderToString(React.createElement(TextField, {
    label: 'Name',
    autoComplete: 'name',
    autoFocus: true,
    inputMode: 'email',
    maxLength: 80,
    minLength: 2,
    pattern: '[A-Za-z]+',
    spellCheck: false,
  }));
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`);
  const root = dom.window.document.querySelector('.muxui-text-field');
  const input = root?.querySelector('input');
  assert.ok(root);
  assert.ok(input);
  assert.equal(input.getAttribute('autocomplete'), 'name');
  assert.equal(input.autofocus, true);
  assert.equal(input.inputMode, 'email');
  assert.equal(input.maxLength, 80);
  assert.equal(input.minLength, 2);
  assert.equal(input.pattern, '[A-Za-z]+');
  assert.equal(input.getAttribute('spellcheck'), 'false');
  assert.equal(root.hasAttribute('autocomplete'), false);
  assert.equal(root.hasAttribute('maxlength'), false);
  dom.window.close();
});

test('Switch exposes required and invalid states alongside its description and error parts', () => {
  const markup = renderToString(React.createElement(Switch, {
    label: 'Enabled',
    description: 'Apply changes',
    errorMessage: 'Choose a setting',
    required: true,
    invalid: true,
  }));
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`);
  const root = dom.window.document.querySelector('.muxui-switch-field');
  assert.equal(root?.getAttribute('data-muxui-state-required'), 'true');
  assert.equal(root?.getAttribute('data-muxui-state-invalid'), 'true');
  assert.match(root?.textContent ?? '', /Apply changes.*Choose a setting/u);
  dom.window.close();
});

test('ComboBox keeps its inner input neutral while the shell owns field states', async () => {
  const css = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  const comboStart = css.indexOf('/* MuxUI component source: combobox.css */');
  const comboEnd = css.indexOf('/* MuxUI component source: grid-list.css */', comboStart);
  const textStart = css.indexOf('/* MuxUI component source: text-field.css */');
  const textEnd = css.indexOf('/* MuxUI component source: time-field.css */', textStart);
  assert.ok(comboStart >= 0 && comboEnd > comboStart);
  assert.ok(textStart >= 0 && textEnd > textStart);
  const comboCss = css.slice(comboStart, comboEnd);
  const textCss = css.slice(textStart, textEnd);
  assert.match(comboCss, /\.muxui-combo-box \.muxui-field-input\s*\{[\s\S]*transition:/u);
  assert.doesNotMatch(comboCss, /\.muxui-combo-box \.muxui-field-input:hover\s*\{/u);
  assert.doesNotMatch(comboCss, /^\.muxui-field-input\s*\{/mu);
  assert.match(css, /\.muxui-combo-box__control:focus-within\s*\{[\s\S]*var\(--muxui-field-focus-glow\)/u);
  assert.match(textCss, /\.muxui-field-input\s*\{[\s\S]*background-color var\(--muxui-semantic-motion-interaction-transition-duration\) var\(--muxui-semantic-motion-interaction-transition-easing\)/u);
});

test('NumberField steppers expose stable direction hooks and edge geometry', async () => {
  const markup = renderToString(React.createElement(NumberField, { label: 'Quantity', defaultValue: 2 }));
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`);
  const decrement = dom.window.document.querySelector('.muxui-number-field__decrement');
  const increment = dom.window.document.querySelector('.muxui-number-field__increment');
  assert.ok(decrement);
  assert.ok(increment);
  assert.equal(decrement.getAttribute('slot'), 'decrement');
  assert.equal(increment.getAttribute('slot'), 'increment');
  const css = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  assert.match(css, /:where\([\s\S]*\.muxui-number-field__stepper[\s\S]*border:\s*0;[\s\S]*outline:\s*1px solid transparent;[\s\S]*appearance:\s*none;/u);
  assert.match(css, /\.muxui-number-field__decrement\s*\{[^}]*border-right:\s*1px solid var\(--muxui-semantic-border-divider\);[^}]*border-radius:\s*var\(--muxui-semantic-control-radius\) 0 0 var\(--muxui-semantic-control-radius\)/u);
  assert.match(css, /\.muxui-number-field__increment\s*\{[^}]*border-left:\s*1px solid var\(--muxui-semantic-border-divider\);[^}]*border-radius:\s*0 var\(--muxui-semantic-control-radius\) var\(--muxui-semantic-control-radius\) 0/u);
  // The divider role resolves to neutral step 22 (#d5d2d1) in light and neutral step 88 (#302d2b) in dark.
  assert.match(css, /--muxui-semantic-border-divider:\s*var\(--muxui-semantic-border-default\);/u);
  assert.match(css, /--muxui-semantic-border-default:\s*var\(--muxui-reference-color-neutral-22\);/u);
  assert.match(css, /--muxui-reference-color-neutral-22:\s*#d5d2d1;/u);
  assert.match(css, /--muxui-semantic-border-divider:\s*var\(--muxui-semantic-color-neutral-default-88\);/u);
  assert.match(css, /--muxui-semantic-color-neutral-default-88:\s*var\(--muxui-reference-color-neutral-88\);/u);
  assert.match(css, /--muxui-reference-color-neutral-88:\s*#302d2b;/u);
  dom.window.close();
});

test('NumberField steps by keyboard, clamps to bounds, preserves empty input, and applies formatOptions', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(NumberField, { label: 'Quantity', defaultValue: 2, minValue: 1, maxValue: 3, step: 1 }),
      React.createElement(NumberField, { label: 'Empty quantity', minValue: 1, maxValue: 3, step: 1 }),
      React.createElement(NumberField, { label: 'Formatted amount', defaultValue: 1234.5, step: 0.1, formatOptions: { style: 'decimal', useGrouping: false } }))));
    const fields = [...host.querySelectorAll('.muxui-number-field')];
    const input = fields[0].querySelector('input');
    const increment = fields[0].querySelector('.muxui-number-field__increment');
    const decrement = fields[0].querySelector('.muxui-number-field__decrement');
    assert.equal(input.value, '2');
    await act(async () => {
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    assert.equal(input.value, '3');
    await act(async () => {
      increment.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    assert.equal(input.value, '3');
    await act(async () => {
      decrement.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    assert.equal(input.value, '2');
    await act(async () => {
      decrement.click();
      decrement.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    assert.equal(input.value, '1');

    const emptyInput = fields[1].querySelector('input');
    assert.equal(emptyInput.value, '');
    await act(async () => emptyInput.focus());
    emptyInput.value = '';
    await act(async () => {
      emptyInput.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(emptyInput.value, '');

    const formattedInput = fields[2].querySelector('input');
    assert.equal(formattedInput.value, '1234.5');
    assert.equal(formattedInput.getAttribute('aria-valuetext'), null);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('R1.2 form controls follow controlled values and submit/reset through FormData', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const changes = [];
  const submits = [];
  const resets = [];
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    // Typing is proven in the browser; React DOM loaded before jsdom ignores
    // synthetic input events, so this proves controlled props and toggles.
    function ControlledForm({ text, quantity, search }) {
      const [selected, setSelected] = React.useState(false);
      return React.createElement(Form, {
        onSubmit: (event) => { event.preventDefault(); submits.push(Object.fromEntries(new dom.window.FormData(event.currentTarget))); },
        onReset: (event) => { event.preventDefault(); resets.push(event.type); },
      },
      React.createElement(TextField, { label: 'Name', name: 'name', value: text, onChange: (value) => changes.push(['text', value]) }),
      React.createElement(NumberField, { label: 'Quantity', name: 'quantity', value: quantity, onChange: (value) => changes.push(['number', value]) }),
      React.createElement(SearchField, { label: 'Search', name: 'search', value: search, onChange: (value) => changes.push(['search', value]) }),
      React.createElement(Switch, { label: 'Enabled', name: 'enabled', selected, onChange: (value) => { changes.push(['switch', value]); setSelected(value); } }),
      React.createElement('button', { type: 'submit' }, 'Submit'));
    }
    await act(async () => root.render(React.createElement(ControlledForm, { text: 'Andrew', quantity: 2, search: 'Mux' })));
    await act(async () => root.render(React.createElement(ControlledForm, { text: 'Andy', quantity: 3, search: 'UI' })));
    assert.equal(host.querySelector('.muxui-text-field input').value, 'Andy');
    assert.equal(host.querySelector('.muxui-number-field input:not([type="hidden"])').value, '3');
    assert.equal(host.querySelector('.muxui-search-field input').value, 'UI');
    const switchInput = host.querySelector('.muxui-switch input');
    await act(async () => switchInput.click());
    assert.equal(switchInput.checked, true);
    await act(async () => switchInput.click());
    assert.equal(switchInput.checked, false);
    await act(async () => switchInput.click());
    assert.deepEqual(changes, [['switch', true], ['switch', false], ['switch', true]]);
    await act(async () => host.querySelector('form').requestSubmit());
    await act(async () => host.querySelector('form').dispatchEvent(new Event('reset', { bubbles: true, cancelable: true })));
    assert.deepEqual(submits, [{ name: 'Andy', quantity: '3', search: 'UI', enabled: 'on' }]);
    assert.deepEqual(resets, ['reset']);
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('R1.2 public date contracts are ISO strings and do not expose upstream date types', async () => {
  // The date types are declared by fields.ts, and the barrel names them.
  const source = (await Promise.all(['fields.d.ts', 'index.d.ts'].map((name) => readFile(new URL(`../generated/${name}`, import.meta.url), 'utf8')))).join('\n');
  assert.match(source, /MuxUIDateValue = string/u);
  assert.match(source, /MuxUIDateRange/u);
  assert.doesNotMatch(source, /react-stately|@internationalized\/date|export type DateValue|export type TimeValue/u);
});

test('DateRangePicker popover uses range calendar cells for contiguous selection paint', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  const restore = installDom(dom);
  let root;
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(DateRangePicker, {
      label: 'Trip',
      defaultValue: { start: '2026-08-26', end: '2026-09-01' },
    })));
    const trigger = document.querySelector('.muxui-date-range-picker .muxui-date-trigger');
    assert.ok(trigger);
    await act(async () => trigger.click());
    const popup = document.body.querySelector('.muxui-date-popover');
    assert.ok(popup);
    assert.ok(popup.querySelector('.muxui-range-calendar__cell'));
    assert.equal(popup.querySelector('.muxui-calendar__cell'), null);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('date picker calendar triggers retain icon wrapper sizing and scoped popover border tokens', async () => {
  const markup = renderToString(React.createElement(React.Fragment, null,
    React.createElement(DatePicker, { label: 'Due date', defaultValue: '2026-08-26' }),
    React.createElement(DateRangePicker, { label: 'Trip', defaultValue: { start: '2026-08-26', end: '2026-09-01' } }),
  ));
  const dom = new JSDOM(`<!doctype html>${markup}`);
  for (const selector of ['.muxui-date-picker .muxui-date-trigger', '.muxui-date-range-picker .muxui-date-trigger']) {
    const trigger = dom.window.document.querySelector(selector);
    assert.ok(trigger);
    assert.equal(trigger.getAttribute('aria-label'), 'Open calendar');
    const icon = trigger.querySelector('svg');
    assert.ok(icon);
    assert.equal(icon.classList.contains('muxui-icon'), true);
    assert.equal(icon.classList.contains('muxui-icon--sm'), true);
    assert.equal(icon.getAttribute('width'), '24');
    assert.equal(icon.getAttribute('height'), '24');
    assert.equal(icon.getAttribute('aria-hidden'), 'true');
    assert.equal(icon.getAttribute('focusable'), 'false');
    assert.equal(icon.classList.contains('lucide-calendar'), false);
    assert.deepEqual([...icon.children].map((child) => [
      child.tagName.toLowerCase(),
      child.getAttribute('d'),
      child.getAttribute('width'),
      child.getAttribute('height'),
      child.getAttribute('x'),
      child.getAttribute('y'),
      child.getAttribute('rx'),
    ]), [
      ['path', 'M8 2v4', null, null, null, null, null],
      ['path', 'M16 2v4', null, null, null, null, null],
      ['rect', null, '18', '18', '3', '4', '2'],
      ['path', 'M3 10h18', null, null, null, null, null],
    ]);
  }
  dom.window.close();

  const styles = await readFile(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(styles, /\.muxui-icon\s*\{[^}]*width:\s*1\.5rem;[^}]*height:\s*1\.5rem;/u);
  assert.match(styles, /\.muxui-icon--sm\s*\{[^}]*width:\s*1rem;[^}]*height:\s*1rem;/u);
  assert.match(styles, /\.muxui-date-popover\s*\{[^}]*border:\s*1px solid var\(--muxui-semantic-border-faint\)/u);
  assert.match(styles, /\.muxui-date-picker__popover,\s*\.muxui-date-range-picker__popover\s*\{[^}]*box-shadow:\s*0 4px 16px var\(--muxui-component-datepicker-popover-shadow-color\)/u);
  assert.doesNotMatch(styles, /\[data-muxui-color-scheme='dark'\]\s+:where\(\.muxui-date-picker__popover,\s*\.muxui-date-range-picker__popover\)/u);
});

test('DateRangePicker renders its visual separator without exposing it to assistive technology', async () => {
  const markup = renderToString(React.createElement(DateRangePicker, {
    label: 'Trip',
    defaultValue: { start: '2026-08-26', end: '2026-09-01' },
  }));
  const dom = new JSDOM(`<!doctype html>${markup}`);
  const separator = dom.window.document.querySelector('.muxui-date-range-picker__separator');
  assert.ok(separator);
  assert.equal(separator.textContent, '–');
  assert.equal(separator.getAttribute('aria-hidden'), 'true');
  const styles = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /\.muxui-date-range-picker__separator\s*\{[^}]*inline-size:\s*auto;[^}]*font-size:\s*var\(--muxui-field-font-size\);[^}]*line-height:\s*var\(--muxui-field-line-height\);/u);
  assert.doesNotMatch(styles, /\.muxui-date-range-picker__separator\s*\{[^}]*font-size:\s*0/u);
  assert.doesNotMatch(styles, /\.muxui-date-range-picker__separator\s*\{[^}]*inline-size:\s*0/u);
  dom.window.close();
});

test('DatePicker and DateRangePicker expose controlled open-change callbacks', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const openChanges = [];
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(DatePicker, {
        label: 'Due date',
        value: '2026-08-26',
        onOpenChange: (open) => openChanges.push(['date', open]),
      }),
      React.createElement(DateRangePicker, {
        label: 'Trip',
        value: { start: '2026-08-26', end: '2026-09-01' },
        onOpenChange: (open) => openChanges.push(['range', open]),
      }))));
    await act(async () => host.querySelector('.muxui-date-picker .muxui-date-trigger').click());
    await act(async () => host.querySelector('.muxui-date-range-picker .muxui-date-trigger').click());
    assert.equal(openChanges.some(([kind, open]) => kind === 'date' && open), true);
    assert.equal(openChanges.some(([kind, open]) => kind === 'range' && open), true);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('temporal enrichment parses strict values, preserves invalid bounds, and serializes unavailable callbacks', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  const restore = installDom(dom);
  let root;
  try {
    const seenDateValues = [];
    const seenRangeValues = [];
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(DateField, {
        label: 'Date',
        defaultValue: '2026-01-01',
        minValue: '2026-02-01',
        maxValue: '2026-03-01',
        unavailableDateMatcher: (date) => { seenDateValues.push(date); return date === '2026-02-15'; },
      }),
      React.createElement(TimeField, {
        label: 'Time',
        defaultValue: '09:00',
        minValue: '10:00',
        maxValue: '11:00',
      }),
      React.createElement(DatePicker, {
        label: 'Picker',
        defaultValue: '2026-01-01',
        minValue: '2026-02-01',
        maxValue: '2026-03-01',
        unavailableDateMatcher: (date) => { seenDateValues.push(date); return false; },
      }),
      React.createElement(DateRangePicker, {
        label: 'Range',
        defaultValue: { start: '2026-01-01', end: '2026-04-01' },
        minValue: '2026-02-01',
        maxValue: '2026-03-01',
        unavailableDateMatcher: (date, anchorDate) => { seenRangeValues.push([date, anchorDate]); return false; },
      }))));
    assert.equal(host.querySelector('.muxui-date-field input[type="text"]')?.value, '2026-01-01');
    assert.equal(host.querySelector('.muxui-time-field input[type="text"]')?.value, '09:00:00');
    assert.equal(host.querySelector('.muxui-date-picker input[type="text"]')?.value, '2026-01-01');
    assert.equal(host.querySelector('.muxui-date-range-picker input[type="text"]')?.value, '2026-01-01');
    await act(async () => host.querySelector('.muxui-date-range-picker .muxui-date-trigger').click());
    const firstRangeCell = document.body.querySelector('.muxui-range-calendar__cell');
    assert.ok(firstRangeCell);
    await act(async () => firstRangeCell.click());
    assert.equal(seenDateValues.length > 0, true);
    assert.equal(seenDateValues.every((value) => typeof value === 'string'), true);
    assert.equal(seenRangeValues.length > 0, true);
    assert.equal(seenRangeValues.every(([date, anchorDate]) => typeof date === 'string' && (anchorDate === null || typeof anchorDate === 'string')), true);
    assert.equal(seenRangeValues.some(([, anchorDate]) => anchorDate === null), true);
    assert.equal(seenRangeValues.some(([, anchorDate]) => typeof anchorDate === 'string'), true);
    assert.throws(() => renderToString(React.createElement(DateField, { label: 'Date', value: 20260101 })), /Mux UI date values must use YYYY-MM-DD ISO format/u);
    assert.throws(() => renderToString(React.createElement(TimeField, { label: 'Time', value: '25:00' })), /Mux UI time values must use HH:mm\[:ss\[\.fraction\]\] ISO format/u);
    assert.throws(() => renderToString(React.createElement(DateRangePicker, { label: 'Range', value: { start: '', end: '2026-03-01' } })), /Mux UI date ranges must include start and end ISO dates/u);
    assert.throws(() => renderToString(React.createElement(DateRangePicker, { label: 'Range', defaultValue: { start: '2026-02-01', end: null } })), /Mux UI date ranges must include start and end ISO dates/u);
    assert.throws(() => renderToString(React.createElement(DatePicker, { label: 'Picker', minValue: '2026-03-01', maxValue: '2026-02-01' })), /Mux UI date minValue must be less than or equal to maxValue/u);
    assert.throws(() => renderToString(React.createElement(TimeField, { label: 'Time', minValue: '11:00', maxValue: '10:00' })), /Mux UI time minValue must be less than or equal to maxValue/u);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('temporal bounds and reversed ranges stay visible and use built-in Form validation', async () => {
  const renderFields = () => React.createElement(Form, { validationBehavior: 'aria' },
    React.createElement(DateField, { label: 'Underflow date', defaultValue: '2026-01-01', minValue: '2026-02-01', maxValue: '2026-03-01' }),
    React.createElement(DatePicker, { label: 'Overflow date', defaultValue: '2026-04-01', minValue: '2026-02-01', maxValue: '2026-03-01' }),
    React.createElement(TimeField, { label: 'Underflow time', defaultValue: '09:00', minValue: '10:00', maxValue: '11:00' }),
    React.createElement(DateRangePicker, { label: 'Reversed controlled range', value: { start: '2026-09-01', end: '2026-08-26' } }),
    React.createElement(DateRangePicker, { label: 'Reversed default range', defaultValue: { start: '2026-09-01', end: '2026-08-26' } }),
    React.createElement(DateRangePicker, { label: 'Equal range', value: { start: '2026-08-26', end: '2026-08-26' } }));
  const server = renderToString(renderFields());
  assert.match(server, /2026-01-01/u);
  assert.match(server, /2026-04-01/u);
  assert.match(server, /2026-09-01/u);

  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(renderFields()));
    const dateField = host.querySelector('.muxui-date-field');
    const datePicker = host.querySelector('.muxui-date-picker');
    const timeField = host.querySelector('.muxui-time-field');
    const ranges = host.querySelectorAll('.muxui-date-range-picker');
    const serializedInput = (field) => field?.querySelector('input[type="hidden"]:not(.muxui-form__reset-anchor)');
    assert.equal(host.querySelector('form')?.noValidate, true);
    assert.equal(serializedInput(dateField)?.value, '2026-01-01');
    assert.equal(serializedInput(datePicker)?.value, '2026-04-01');
    assert.equal(serializedInput(timeField)?.value, '09:00:00');
    assert.equal(dateField?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.equal(datePicker?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.equal(timeField?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.equal(dateField?.querySelector('[data-muxui-state-type="day"]')?.getAttribute('aria-invalid'), 'true');
    assert.equal(datePicker?.querySelector('[data-muxui-state-type="day"]')?.getAttribute('aria-invalid'), 'true');
    assert.equal(timeField?.querySelector('[data-muxui-state-type="hour"]')?.getAttribute('aria-invalid'), 'true');
    for (const field of [dateField, datePicker, timeField, ranges[0], ranges[1]]) {
      assert.ok(field?.querySelector('.muxui-field-error')?.textContent.trim());
    }
    for (const range of [ranges[0], ranges[1]]) {
      assert.equal(range?.getAttribute('data-muxui-state-invalid'), 'true');
      assert.equal(range?.querySelector('[data-muxui-state-type="day"]')?.getAttribute('aria-invalid'), 'true');
    }
    assert.deepEqual([...ranges[0].querySelectorAll('input[type="hidden"]')].filter((input) => !input.classList.contains('muxui-form__reset-anchor')).map((input) => input.value), ['2026-09-01', '2026-08-26']);
    assert.deepEqual([...ranges[1].querySelectorAll('input[type="hidden"]')].filter((input) => !input.classList.contains('muxui-form__reset-anchor')).map((input) => input.value), ['2026-09-01', '2026-08-26']);
    assert.equal(ranges[2]?.getAttribute('data-muxui-state-invalid'), null);
    assert.equal(ranges[2]?.querySelector('.muxui-field-error'), null);
    assert.equal(ranges[2]?.querySelector('[data-muxui-state-type="day"]')?.getAttribute('aria-invalid'), null);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('temporal picker open ownership is independent and honors disabled/read-only state', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  const restore = installDom(dom);
  let root;
  try {
    const openChanges = [];
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(DatePicker, { label: 'Controlled', value: '2026-08-26', open: false, onOpenChange: (open) => openChanges.push(['controlled', open]) }),
      React.createElement(DateRangePicker, { label: 'Default', defaultValue: { start: '2026-08-26', end: '2026-09-01' }, defaultOpen: true }),
      React.createElement(DatePicker, { label: 'Disabled', disabled: true }),
      React.createElement(DatePicker, { label: 'Read only', readOnly: true }),
      React.createElement(DateField, { label: 'Read only field', readOnly: true }))));
    const controlled = host.querySelector('.muxui-date-picker');
    const defaultOpen = host.querySelector('.muxui-date-range-picker');
    const pickers = host.querySelectorAll('.muxui-date-picker');
    assert.equal(controlled?.getAttribute('data-muxui-state-open'), null);
    assert.equal(defaultOpen?.getAttribute('data-muxui-state-open'), 'true');
    await act(async () => controlled.querySelector('.muxui-date-trigger').click());
    assert.deepEqual(openChanges, [['controlled', true]]);
    assert.equal(controlled.getAttribute('data-muxui-state-open'), null);
    assert.equal(pickers[1]?.querySelector('.muxui-date-trigger')?.disabled, true);
    assert.equal(pickers[2]?.querySelector('.muxui-date-trigger')?.disabled, true);
    assert.equal(host.querySelector('.muxui-date-field .muxui-date-segment')?.getAttribute('data-muxui-state-read-only'), 'true');
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

// A full pointer sequence: React Aria ignores a bare click() on a picker that is already open.
function pressElement(element) {
  const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', detail: 1 };
  return act(async () => {
    element.dispatchEvent(new PointerEvent('pointerdown', init));
    element.dispatchEvent(new MouseEvent('mousedown', init));
    element.dispatchEvent(new PointerEvent('pointerup', init));
    element.dispatchEvent(new MouseEvent('mouseup', init));
    element.dispatchEvent(new MouseEvent('click', init));
  });
}

// An omitted defaultOpen must reach React Aria as undefined: its useContextProps
// merge lets DatePickerContext or DateRangePickerContext supply it, but an explicit
// false from a parameter default would override that context.
async function assertPickerDefaultOpen({ Picker, Context, selector, props }) {
  for (const { scenario, context, extraProps, openAtMount } of [
    { scenario: 'without a context', context: undefined, extraProps: {}, openAtMount: false },
    { scenario: 'with a context that sets defaultOpen', context: { defaultOpen: true }, extraProps: {}, openAtMount: true },
    { scenario: 'with a context that sets defaultOpen and a defaultOpen={false} prop', context: { defaultOpen: true }, extraProps: { defaultOpen: false }, openAtMount: false },
  ]) {
    const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
    const restore = installDom(dom);
    let root;
    try {
      const host = document.querySelector('#root');
      root = createRoot(host);
      const picker = React.createElement(Picker, { ...props, ...extraProps });
      await act(async () => root.render(context ? React.createElement(Context.Provider, { value: context }, picker) : picker));
      const trigger = host.querySelector(`${selector} .muxui-date-trigger`);
      const isOpen = () => host.querySelector(selector).getAttribute('data-muxui-state-open') === 'true';
      assert.equal(isOpen(), openAtMount, `${scenario}: open at mount`);
      assert.equal(trigger.getAttribute('aria-expanded'), String(openAtMount), `${scenario}: aria-expanded at mount`);
      await pressElement(trigger);
      assert.equal(isOpen(), !openAtMount, `${scenario}: open after a trigger press`);
      assert.equal(trigger.getAttribute('aria-expanded'), String(!openAtMount), `${scenario}: aria-expanded after a trigger press`);
    } finally {
      await act(async () => root?.unmount());
      restore();
    }
  }
}

test('DatePicker takes defaultOpen from DatePickerContext', () => assertPickerDefaultOpen({
  Picker: DatePicker,
  Context: DatePickerContext,
  selector: '.muxui-date-picker',
  props: { label: 'Due date' },
}));

test('DateRangePicker takes defaultOpen from DateRangePickerContext', () => assertPickerDefaultOpen({
  Picker: DateRangePicker,
  Context: DateRangePickerContext,
  selector: '.muxui-date-range-picker',
  props: { label: 'Trip' },
}));

test('read-only date segments retain accessible semantic contrast', async () => {
  const styles = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /\.muxui-date-segment\[data-muxui-state-read-only\]\s*\{[^}]*color:\s*var\(--muxui-semantic-content-faint\);/u);
  assert.match(styles, /@scope \(\[data-muxui-color-scheme='dark'\]\) to \(\[data-muxui-color-scheme\]\) \{\s*:scope \.muxui-date-segment\[data-muxui-state-read-only\]\s*\{[^}]*color:\s*var\(--muxui-semantic-content-faint\);/u);
  assert.match(styles, /--muxui-semantic-content-faint:\s*var\(--muxui-semantic-color-neutral-60\);/u);
  assert.match(styles, /--muxui-reference-color-neutral-60:\s*#79716b;/u);
  assert.match(styles, /--muxui-reference-color-neutral-50:\s*#918b86;/u);
  assert.match(styles, /--muxui-semantic-content-default:\s*var\(--muxui-semantic-color-neutral-90\);/u);
  assert.match(styles, /--muxui-semantic-surface-canvas:\s*var\(--muxui-semantic-color-neutral-10\);/u);
  const rootBody = styles.match(/:root \{([\s\S]*?)\n\}/u)?.[1] ?? '';
  const rootDeclarations = new Map([...rootBody.matchAll(/^\s+(--[^:]+):\s*(.+);$/gmu)].map(([, name, value]) => [name, value]));
  const resolveRoot = (name, seen = new Set()) => {
    if (seen.has(name)) return undefined;
    const value = rootDeclarations.get(name);
    if (!value) return undefined;
    const target = value.match(/^var\((--[^)]+)\)$/u)?.[1];
    return target ? resolveRoot(target, new Set([...seen, name])) : value;
  };
  const foreground = resolveRoot('--muxui-semantic-content-default');
  const background = resolveRoot('--muxui-semantic-surface-canvas');
  assert.match(foreground ?? '', /^#[0-9a-f]{6}$/iu);
  assert.match(background ?? '', /^#[0-9a-f]{6}$/iu);
  assert.ok(contrastRatio(foreground, background) >= 4.5, `${foreground} on ${background} lacks 4.5:1 contrast`);
});

test('R1.2 date ranges own paired FormData names and reset to their default', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(Form, null,
        React.createElement(DateRangePicker, { label: 'Trip', startName: 'tripStart', endName: 'tripEnd', defaultValue: { start: '2026-08-26', end: '2026-09-01' } }),
        React.createElement(TimeField, { label: 'Start time', name: 'startTime', defaultValue: '09:30' }),
        React.createElement('button', { type: 'reset' }, 'Reset')),
      React.createElement(Form, null,
        React.createElement(DateRangePicker, { label: 'Other trip', startName: 'otherStart', endName: 'otherEnd', defaultValue: { start: '2026-11-01', end: '2026-11-05' } })),
      React.createElement(Form, null,
        React.createElement(DateRangePicker, { label: 'Unnamed trip', defaultValue: { start: '2026-12-01', end: '2026-12-05' } }),
        React.createElement(TimeField, { label: 'Unnamed time', defaultValue: '11:30' }),
        React.createElement('button', { type: 'reset' }, 'Reset')),
      React.createElement(Form, null,
        React.createElement(DateRangePicker, { label: 'Disabled trip', startName: 'disabledStart', endName: 'disabledEnd', disabled: true, defaultValue: { start: '2026-12-10', end: '2026-12-15' } }),
        React.createElement(TimeField, { label: 'Disabled time', name: 'disabledTime', disabled: true, defaultValue: '13:30' }))
    )));
    const forms = host.querySelectorAll('form');
    const form = forms[0];
    const secondForm = forms[1];
    const unnamedForm = forms[2];
    const disabledForm = forms[3];
    const initial = new dom.window.FormData(form);
    assert.equal(initial.get('tripStart'), '2026-08-26');
    assert.equal(initial.get('tripEnd'), '2026-09-01');
    assert.equal(initial.get('startTime'), '09:30');
    const disabledData = new dom.window.FormData(disabledForm);
    assert.equal(disabledData.has('disabledStart'), false);
    assert.equal(disabledData.has('disabledEnd'), false);
    assert.equal(disabledData.has('disabledTime'), false);
    assert.equal(disabledForm.querySelector('input[name="disabledStart"]')?.disabled, true);
    assert.equal(disabledForm.querySelector('input[name="disabledEnd"]')?.disabled, true);
    assert.equal(disabledForm.querySelector('input[name="disabledTime"]')?.disabled, true);
    const editSegment = async (segment, nextValue) => {
      await act(async () => {
        segment.focus();
        segment.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: nextValue }));
        segment.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: nextValue }));
      });
    };
    const firstRangeDay = form.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]');
    const firstTimeHour = form.querySelector('.muxui-time-field [data-muxui-state-type="hour"]');
    const secondRangeDay = secondForm.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]');
    const unnamedRangeDay = unnamedForm.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]');
    const unnamedTimeHour = unnamedForm.querySelector('.muxui-time-field [data-muxui-state-type="hour"]');
    await editSegment(firstRangeDay, '27');
    await editSegment(firstTimeHour, '10');
    await editSegment(secondRangeDay, '2');
    await editSegment(unnamedRangeDay, '2');
    await editSegment(unnamedTimeHour, '12');
    assert.equal(firstRangeDay.textContent, '27');
    assert.equal(firstTimeHour.textContent, '10');
    assert.equal(new dom.window.FormData(form).get('tripStart'), '2026-08-27');
    assert.equal(new dom.window.FormData(form).get('startTime'), '10:30');
    assert.equal(secondRangeDay.textContent, '2');
    assert.equal(unnamedRangeDay.textContent, '2');
    assert.equal(unnamedTimeHour.textContent, '12');
    await act(async () => form.reset());
    const afterReset = new dom.window.FormData(form);
    assert.equal(afterReset.get('tripStart'), '2026-08-26');
    assert.equal(afterReset.get('tripEnd'), '2026-09-01');
    assert.equal(afterReset.get('startTime'), '09:30');
    assert.equal(firstRangeDay.textContent, '26');
    assert.equal(firstTimeHour.textContent, '9');
    assert.equal(secondRangeDay.textContent, '2');
    await act(async () => unnamedForm.reset());
    assert.equal(new dom.window.FormData(unnamedForm).entries().next().done, true);
    assert.equal(unnamedRangeDay.textContent, '1');
    assert.equal(unnamedTimeHour.textContent, '11');
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Form, null,
      React.createElement(DateRangePicker, { label: 'Trip', startName: 'tripStart', endName: 'tripEnd', value: { start: '2026-10-01', end: '2026-10-05' } }))));
    const controlledForm = host.querySelector('form');
    const controlledStartDay = controlledForm.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]');
    await editSegment(controlledStartDay, '2');
    await act(async () => controlledForm.reset());
    const controlled = new dom.window.FormData(controlledForm);
    assert.equal(controlled.get('tripStart'), '2026-10-01');
    assert.equal(controlled.get('tripEnd'), '2026-10-05');
    assert.equal(controlledStartDay.textContent, '1');
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('R1.2 temporal fields honor cancelled form resets and reset normally', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const temporalForm = (onReset, prefix) => React.createElement(Form, { onReset },
      React.createElement(DateRangePicker, {
        label: `${prefix} trip`,
        startName: `${prefix}Start`,
        endName: `${prefix}End`,
        defaultValue: { start: '2026-08-26', end: '2026-09-01' },
      }),
      React.createElement(TimeField, { label: `${prefix} time`, name: `${prefix}Time`, defaultValue: '09:30' }),
      React.createElement('button', { type: 'reset' }, 'Reset'));
    await act(async () => root.render(React.createElement(React.Fragment, null,
      temporalForm((event) => event.preventDefault(), 'cancel'),
      temporalForm(undefined, 'normal'))));
    const forms = host.querySelectorAll('form');
    const cancelledForm = forms[0];
    const normalForm = forms[1];
    const editSegment = async (segment, nextValue) => {
      await act(async () => {
        segment.focus();
        segment.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: nextValue }));
        segment.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: nextValue }));
      });
    };
    const cancelledRangeDay = cancelledForm.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]');
    const cancelledTimeHour = cancelledForm.querySelector('.muxui-time-field [data-muxui-state-type="hour"]');
    await editSegment(cancelledRangeDay, '27');
    await editSegment(cancelledTimeHour, '10');
    assert.equal(new dom.window.FormData(cancelledForm).get('cancelStart'), '2026-08-27');
    assert.equal(new dom.window.FormData(cancelledForm).get('cancelTime'), '10:30');
    const cancelledReset = new Event('reset', { bubbles: true, cancelable: true });
    await act(async () => cancelledForm.dispatchEvent(cancelledReset));
    assert.equal(cancelledReset.defaultPrevented, true);
    assert.equal(new dom.window.FormData(cancelledForm).get('cancelStart'), '2026-08-27');
    assert.equal(new dom.window.FormData(cancelledForm).get('cancelTime'), '10:30');
    assert.equal(cancelledRangeDay.textContent, '27');
    assert.equal(cancelledTimeHour.textContent, '10');

    const normalRangeDay = normalForm.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]');
    const normalTimeHour = normalForm.querySelector('.muxui-time-field [data-muxui-state-type="hour"]');
    await editSegment(normalRangeDay, '27');
    await editSegment(normalTimeHour, '10');
    await act(async () => normalForm.reset());
    assert.equal(normalRangeDay.textContent, '26');
    assert.equal(normalTimeHour.textContent, '9');
    assert.equal(new dom.window.FormData(normalForm).get('normalStart'), '2026-08-26');
    assert.equal(new dom.window.FormData(normalForm).get('normalTime'), '09:30');
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('R1.2 autocomplete is closed on SSR, filters while focused, and selects MuxUI items', async () => {
  const server = renderToString(React.createElement(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'] }));
  assert.match(server, /type="search"/u);
  assert.match(server, /role="combobox"/u);
  assert.match(server, /aria-expanded="false"/u);
  assert.doesNotMatch(server, /aria-controls/u);
  assert.doesNotMatch(server, /muxui-autocomplete__popover|muxui-autocomplete__list/u);
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  const selected = [];
  const selectedItems = [];
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'], onSelect: (item) => { selected.push(item?.value); selectedItems.push(item); } })));
    const input = host.querySelector('.muxui-autocomplete input');
    await act(async () => input.focus());
    const list = document.querySelector('.muxui-autocomplete__list');
    assert.ok(list);
    assert.equal(list.parentElement?.classList.contains('muxui-autocomplete__popover'), true);
    assert.equal(host.contains(list), false);
    await act(async () => root.render(React.createElement(Autocomplete, { label: 'City', value: 'Mel', items: ['Melbourne', 'Sydney'], onSelect: (item) => { selected.push(item?.value); selectedItems.push(item); } })));
    assert.equal(document.querySelectorAll('.muxui-autocomplete__option').length, 1);
    await act(async () => document.querySelector('.muxui-autocomplete__option').click());
    assert.deepEqual(selected, ['Melbourne']);
    assert.deepEqual(selectedItems, [{ id: 'Melbourne', label: 'Melbourne', value: 'Melbourne' }]);
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('Autocomplete keeps outside dismissal closed through trigger focus restoration', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div><button id="outside">Outside</button><div id="nonfocusable">Other content</div>');
  const restore = installDom(dom);
  let root;
  const assertClosed = () => {
    assert.equal(document.querySelector('.muxui-autocomplete__popover:not([data-muxui-state-exiting="true"])'), null);
  };
  try {
    const host = document.querySelector('#root');
    const outside = document.querySelector('#outside');
    const nonfocusable = document.querySelector('#nonfocusable');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'] })));
    const input = host.querySelector('.muxui-autocomplete input');

    await act(async () => input.focus());
    assert.ok(document.querySelector('.muxui-autocomplete__popover'));

    await act(async () => {
      nonfocusable.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      input.blur();
      input.focus();
    });
    assertClosed();
    assert.equal(document.activeElement, input);

    await act(async () => input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    assert.ok(document.querySelector('.muxui-autocomplete__popover'));

    await act(async () => {
      nonfocusable.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      input.blur();
      outside.focus();
    });
    assertClosed();
    await act(async () => input.focus());
    assert.ok(document.querySelector('.muxui-autocomplete__popover'));

    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assertClosed();
    await act(async () => {
      nonfocusable.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      input.blur();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      input.focus();
    });
    assert.ok(document.querySelector('.muxui-autocomplete__popover'));
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('Autocomplete portals into the nearest scoped runtime profile', async () => {
  const dom = new JSDOM('<!doctype html><section id="scope" data-muxui-color-scheme="dark"><div id="root"></div></section>');
  const restore = installDom(dom);
  let root;
  try {
    const scope = document.querySelector('#scope');
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'] })));
    const input = host.querySelector('.muxui-autocomplete input');
    await act(async () => input.focus());
    const popover = document.querySelector('.muxui-autocomplete__popover');
    assert.ok(popover);
    assert.equal(scope.contains(popover), true);
    assert.equal(host.contains(popover), false);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('R1.2 autocomplete preserves rich labels for SSR and text filtering', async () => {
  const items = [{ id: 'mel', label: React.createElement('strong', null, 'Melbourne'), value: 'Melbourne' }];
  const server = renderToString(React.createElement(Autocomplete, { label: 'City', items }));
  assert.doesNotMatch(server, /muxui-autocomplete__list/u);
  assert.doesNotMatch(server, /\[object Object\]/u);
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Autocomplete, { label: 'City', value: 'Mel', items })));
    const input = host.querySelector('.muxui-autocomplete input');
    await act(async () => input.focus());
    const option = document.querySelector('.muxui-autocomplete__option');
    assert.ok(option);
    assert.match(option.innerHTML, /<strong>Melbourne<\/strong>/u);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('Autocomplete disabled items map to inert options and suppress callbacks', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const changes = [];
  const selected = [];
  let root;
  try {
    const host = document.querySelector('#root');
    const items = [
      { id: 'disabled', label: 'Disabled', value: 'disabled', disabled: true },
      { id: 'enabled', label: 'Enabled', value: 'enabled' },
      { id: 'also-disabled', label: 'Also disabled', value: 'also-disabled', disabled: true },
    ];
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Autocomplete, {
      label: 'City',
      items,
      onChange: (value) => changes.push(value),
      onSelect: (item) => selected.push(item?.id),
    })));
    const input = host.querySelector('.muxui-autocomplete input');
    await act(async () => input.focus());
    const options = [...document.querySelectorAll('.muxui-autocomplete__option')];
    assert.equal(options.length, 3);
    assert.deepEqual(options.map((option) => option.getAttribute('data-muxui-state-disabled')), ['true', null, 'true']);
    assert.deepEqual(options.map((option) => option.getAttribute('aria-disabled')), ['true', null, 'true']);

    await act(async () => options[0].click());
    assert.deepEqual(changes, []);
    assert.deepEqual(selected, []);

  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('R1.2 readonly autocomplete only permits viewing suggestions', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const changes = [];
  const selected = [];
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const renderAutocomplete = () => React.createElement(Autocomplete, {
      label: 'City',
      defaultValue: 'Melbourne',
      items: ['Melbourne', 'Sydney'],
      readOnly: true,
      onChange: (value) => changes.push(value),
      onSelect: (item) => selected.push(item),
    });
    await act(async () => root.render(renderAutocomplete()));
    const input = host.querySelector('.muxui-autocomplete input');
    await act(async () => input.focus());
    assert.equal(input.readOnly, true);
    assert.equal(document.querySelector('.muxui-autocomplete__list')?.hidden, false);
    input.value = 'Sydney';
    await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })));
    await act(async () => document.querySelector('.muxui-autocomplete__option').click());
    assert.deepEqual(changes, []);
    assert.deepEqual(selected, []);
    assert.equal(document.querySelector('.muxui-autocomplete__list')?.hidden, false);
    await act(async () => root.render(renderAutocomplete()));
    assert.equal(input.value, 'Melbourne');
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

// React DOM loads before jsdom here, so it detects text edits through its keyup value-polling fallback.
function typeInto(input, text) {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
  input.dispatchEvent(new KeyboardEvent('keyup', { key: text.at(-1), bubbles: true }));
}

// handleSelect and handleInputChange each return early for a disabled field, a read-only field, and (typing only) the
// reset of the form it sits in. A disabled input cannot be typed into, so the disabled typing guard is defence in
// depth that no event reaches and this test does not simulate it; the other guards each fail it when removed. An
// error thrown inside an event listener does not fail a jsdom test by itself, so the run records window errors
// and console errors and asserts there were none.
test('Autocomplete ignores choosing and typing once disabled or read-only, and the echo of its own form reset', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const changes = [];
  const selected = [];
  const reported = [];
  const consoleError = console.error;
  dom.window.addEventListener('error', (event) => reported.push(`window error: ${event.error?.stack ?? event.message}`));
  console.error = (...args) => reported.push(`console.error: ${args.map(String).join(' ')}`);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const renderField = (extra) => React.createElement(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'], onChange: (value) => changes.push(value), onSelect: (item) => selected.push(item), ...extra });
    await act(async () => root.render(renderField()));
    const input = host.querySelector('.muxui-autocomplete input');
    await act(async () => input.focus());
    assert.equal(document.querySelector('.muxui-autocomplete__list')?.hidden, false);
    await act(async () => root.render(renderField({ readOnly: true })));
    await act(async () => typeInto(input, 'Syd'));
    assert.deepEqual(changes, [], 'a read-only field reports no typing');
    await act(async () => root.render(renderField({ disabled: true })));
    await act(async () => document.querySelector('.muxui-autocomplete__option').click());
    assert.deepEqual(changes, [], 'a disabled field reports no choice');
    assert.deepEqual(selected, [], 'a disabled field selects nothing');

    // Typing in a form reports the text; the form's reset restores the default without reporting its own changes.
    await act(async () => root.render(React.createElement(Form, null, renderField({ name: 'city', defaultValue: 'Sydney' }))));
    const formInput = host.querySelector('form input[role="combobox"]');
    await act(async () => typeInto(formInput, 'Mel'));
    assert.deepEqual(changes, ['Mel']);
    assert.equal(formInput.value, 'Mel');
    await act(async () => host.querySelector('form').reset());
    assert.equal(formInput.value, 'Sydney');
    assert.deepEqual(changes, ['Mel'], 'the reset reports nothing');
    assert.deepEqual(selected, []);
    assert.deepEqual(reported, [], 'no interaction throws or logs an error');
  } finally {
    console.error = consoleError;
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('R1.2 autocomplete placeholder stays aligned across its derived API, types, and runtime', async () => {
  const [derivedSource, typesSource] = await Promise.all([
    readFile(new URL('../api/autocomplete.json', import.meta.url), 'utf8'),
    readFile(new URL('../generated/fields.d.ts', import.meta.url), 'utf8'),
  ]);
  assert.equal(JSON.parse(derivedSource).api.props.includes('placeholder'), true);
  assert.match(typesSource, /export type AutocompleteOwnProps = \{[^}]*?placeholder\?: string;/u);
  const server = renderToString(React.createElement(Autocomplete, { label: 'City', placeholder: 'Search city' }));
  assert.match(server, /placeholder="Search city"/u);
});

test('Autocomplete preserves the compact size axis and part hooks', async () => {
  const server = renderToString(React.createElement(Autocomplete, {
    label: 'City',
    size: 'sm',
    items: ['Melbourne'],
  }));
  assert.match(server, /data-muxui-size="sm"/u);
  assert.match(server, /data-muxui-part="root"/u);
  assert.throws(
    () => renderToString(React.createElement(Autocomplete, { label: 'City', size: 'xl' })),
    /Autocomplete size must be one of: sm, md, lg/u,
  );

  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Autocomplete, {
      label: 'City',
      size: 'sm',
      items: ['Melbourne'],
    })));
    await act(async () => host.querySelector('.muxui-autocomplete input').focus());
    const list = document.querySelector('.muxui-autocomplete__list');
    assert.ok(list);
    assert.match(list.className, /muxui-autocomplete__list--sm/u);
    assert.equal(list.getAttribute('data-muxui-size'), 'sm');
    assert.equal(list.getAttribute('data-muxui-part'), 'list');
    assert.equal(document.querySelector('.muxui-autocomplete__option')?.getAttribute('data-muxui-part'), 'option');
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('R1.2 name-required fields reject dangling unnamed runtime instances', () => {
  assert.throws(() => renderToString(React.createElement(TextField)), /requires label, aria-label, or aria-labelledby/u);
  assert.throws(() => renderToString(React.createElement(Switch, null, 'Enabled')), /requires label, aria-label, or aria-labelledby/u);
  assert.doesNotThrow(() => renderToString(React.createElement(TextField, { 'aria-label': 'Name' })));
});

test('R1.2 fields do not forward unsupported validation props', () => {
  const fieldsWithUnsupportedValidation = [
    React.createElement(TextField, { label: 'Name' }),
    React.createElement(SearchField, { label: 'Search' }),
    React.createElement(NumberField, { label: 'Quantity' }),
    React.createElement(CheckboxGroup, { label: 'Alerts' }),
    React.createElement(DateField, { label: 'Birthday' }),
    React.createElement(DatePicker, { label: 'Due' }),
    React.createElement(DateRangePicker, { label: 'Trip' }),
    React.createElement(TimeField, { label: 'Start' }),
    React.createElement(Autocomplete, { label: 'City' }),
  ];
  for (const field of fieldsWithUnsupportedValidation) {
    const markup = renderToString(React.cloneElement(field, { validationBehavior: 'native' }));
    assert.doesNotMatch(markup, /data-muxui-state-required|data-muxui-state-invalid|validationBehavior/u);
  }
});

test('R1.2 CheckboxGroup owns option names and enforces required FormData submission', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Form, null,
      React.createElement(CheckboxGroup, { label: 'Alerts', name: 'alerts', required: true, defaultValue: ['email'] },
        React.createElement(Checkbox, { value: 'email' }, 'Email'),
        React.createElement(Checkbox, { value: 'sms' }, 'SMS')),
      React.createElement(CheckboxGroup, { label: 'Nested alerts', name: 'nestedAlerts', defaultValue: ['push', 'sms'] },
        React.createElement(React.Fragment, null,
          React.createElement(Checkbox, { value: 'push' }, 'Push'),
          React.createElement(OptionsWrapper, null))))));
    const form = host.querySelector('form');
    const formData = new dom.window.FormData(form);
    assert.deepEqual(formData.getAll('alerts'), ['email']);
    assert.deepEqual(formData.getAll('nestedAlerts'), ['push', 'sms']);
    assert.equal(host.querySelector('[role="group"]').getAttribute('data-muxui-state-required'), 'true');
    assert.equal(form.checkValidity(), true);
    const email = host.querySelector('input[value="email"]');
    await act(async () => email.click());
    assert.equal(email.checked, false);
    assert.equal(email.required, true, 'options inherit the group required state');
    assert.equal(form.checkValidity(), false, 'an empty required group blocks submission');
    await act(async () => root.unmount());
  } finally {
    restore();
    dom.window.close();
  }
});

test('CheckboxGroup keeps invalid error content inside its validation context', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    const renderGroup = (props) => React.createElement(CheckboxGroup, {
      label: 'Alerts',
      ...props,
    }, React.createElement(Checkbox, { value: 'email' }, 'Email'));
    root = createRoot(host);
    await act(async () => root.render(renderGroup({ invalid: true, errorMessage: 'A value is required' })));
    const group = host.querySelector('.muxui-checkbox-group');
    const input = host.querySelector('input[type="checkbox"]');
    assert.equal(group?.getAttribute('data-muxui-state-invalid'), 'true');
    assert.match(host.querySelector('.muxui-field-error')?.textContent ?? '', /A value is required/u);
    const describedBy = input?.getAttribute('aria-describedby')?.split(' ') ?? [];
    assert.equal(describedBy.some((id) => host.ownerDocument.getElementById(id)?.textContent.includes('A value is required')), true);

    await act(async () => root.render(renderGroup({ invalid: false })));
    assert.equal(host.querySelector('.muxui-field-error'), null);
    assert.equal(group?.getAttribute('data-muxui-state-invalid'), null);
    const remainingDescriptions = input?.getAttribute('aria-describedby')?.split(' ') ?? [];
    assert.equal(remainingDescriptions.some((id) => host.ownerDocument.getElementById(id)?.textContent.includes('A value is required')), false);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

function captureConsoleProblems() {
  const problems = [];
  const original = { error: console.error, warn: console.warn };
  console.error = (...args) => problems.push(args.map(String).join(' '));
  console.warn = (...args) => problems.push(args.map(String).join(' '));
  return { problems, restore: () => Object.assign(console, original) };
}

async function editDateSegment(segment, nextValue) {
  await act(async () => {
    segment.focus();
    segment.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: nextValue }));
    segment.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: nextValue }));
  });
}

// Empties every editable segment; RAC emits null once the whole field is clear.
async function clearDateSegments(field) {
  for (const segment of field.querySelectorAll('.muxui-date-segment:not([data-muxui-state-type="literal"])')) {
    for (let attempt = 0; attempt < 5 && !segment.hasAttribute('data-muxui-state-placeholder'); attempt += 1) {
      await act(async () => {
        segment.focus();
        segment.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
      });
    }
  }
}

test('controlled temporal fields update, clear to null, and submit the controlled value', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const consoleProblems = captureConsoleProblems();
  const changes = [];
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const renderControlled = ({ date, time, range }) => root.render(React.createElement(Form, null,
      React.createElement(DateField, { label: 'Date', name: 'date', value: date, onChange: (value) => changes.push(['date', value]) }),
      React.createElement(DatePicker, { label: 'Due', name: 'due', value: date, onChange: (value) => changes.push(['due', value]) }),
      React.createElement(TimeField, { label: 'Time', name: 'time', value: time, onChange: (value) => changes.push(['time', value]) }),
      React.createElement(DateRangePicker, { label: 'Trip', startName: 'tripStart', endName: 'tripEnd', value: range, onChange: (value) => changes.push(['range', value]) })));
    const segments = (selector, type) => [...host.querySelectorAll(`${selector} [data-muxui-state-type="${type}"]`)];
    const formData = () => Object.fromEntries(new dom.window.FormData(host.querySelector('form')));

    await act(async () => renderControlled({ date: '2026-01-02', time: '10:15', range: { start: '2026-01-02', end: '2026-01-05' } }));
    await act(async () => renderControlled({ date: '2026-03-04', time: '11:45', range: { start: '2026-03-04', end: '2026-03-08' } }));
    assert.deepEqual(segments('.muxui-date-field', 'day').map((node) => node.textContent), ['4']);
    assert.deepEqual(segments('.muxui-date-picker', 'day').map((node) => node.textContent), ['4']);
    assert.deepEqual(segments('.muxui-time-field', 'minute').map((node) => node.textContent), ['45']);
    assert.deepEqual(segments('.muxui-date-range-picker', 'day').map((node) => node.textContent), ['4', '8']);
    assert.deepEqual(formData(), { date: '2026-03-04', due: '2026-03-04', time: '11:45', tripStart: '2026-03-04', tripEnd: '2026-03-08' });

    for (const cleared of [{ date: null, time: null, range: null }, { date: '', time: '', range: null }]) {
      await act(async () => renderControlled({ date: '2026-03-04', time: '11:45', range: { start: '2026-03-04', end: '2026-03-08' } }));
      await act(async () => renderControlled(cleared));
      for (const selector of ['.muxui-date-field', '.muxui-date-picker', '.muxui-time-field', '.muxui-date-range-picker']) {
        for (const segment of host.querySelectorAll(`${selector} .muxui-date-segment:not([data-muxui-state-type="literal"])`)) {
          assert.equal(segment.hasAttribute('data-muxui-state-placeholder'), true, `${selector} kept a stale ${segment.dataset.muxuiStateType} segment`);
        }
      }
      assert.deepEqual(formData(), { date: '', due: '', time: '', tripStart: '', tripEnd: '' });
    }

    function StatefulFields() {
      const [date, setDate] = React.useState('2026-03-04');
      const [due, setDue] = React.useState('2026-03-04');
      const [time, setTime] = React.useState('11:45');
      const [range, setRange] = React.useState({ start: '2026-03-04', end: '2026-03-08' });
      const track = (kind, set) => (value) => { changes.push([kind, value]); set(value); };
      return React.createElement(Form, null,
        React.createElement(DateField, { label: 'Date', name: 'date', value: date, onChange: track('date', setDate) }),
        React.createElement(DatePicker, { label: 'Due', name: 'due', value: due, onChange: track('due', setDue) }),
        React.createElement(TimeField, { label: 'Time', name: 'time', value: time, onChange: track('time', setTime) }),
        React.createElement(DateRangePicker, { label: 'Trip', startName: 'tripStart', endName: 'tripEnd', value: range, onChange: track('range', setRange) }));
    }
    await act(async () => root.render(React.createElement(StatefulFields)));
    changes.length = 0;
    for (const selector of ['.muxui-date-field', '.muxui-date-picker', '.muxui-time-field', '.muxui-date-range-picker']) {
      await clearDateSegments(host.querySelector(selector));
    }
    assert.deepEqual(changes.filter(([, value]) => value === null).map(([kind]) => kind), ['date', 'due', 'time', 'range']);
    assert.equal(changes.some(([, value]) => value === undefined), false);
    assert.deepEqual(formData(), { date: '', due: '', time: '', tripStart: '', tripEnd: '' });
    await editDateSegment(segments('.muxui-time-field', 'hour')[0], '9');
    await editDateSegment(segments('.muxui-time-field', 'minute')[0], '05');
    assert.equal(formData().time, '09:05');
    assert.deepEqual(consoleProblems.problems, []);
  } finally {
    await act(async () => root?.unmount());
    consoleProblems.restore();
    restore();
    dom.window.close();
  }
});

test('Form server errors clear after an edit until new validationErrors arrive', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const renderForm = (validationErrors) => root.render(React.createElement(Form, { validationBehavior: 'aria', validationErrors },
      React.createElement(TextField, { label: 'Name', name: 'name', defaultValue: 'Andrew' }),
      React.createElement(DateField, { label: 'Date', name: 'date', defaultValue: '2026-03-04' }),
      React.createElement(TimeField, { label: 'Time', name: 'time', defaultValue: '09:30' }),
      React.createElement(DateRangePicker, { label: 'Trip', startName: 'tripStart', endName: 'tripEnd', defaultValue: { start: '2026-03-04', end: '2026-03-08' } })));
    const serverErrors = { name: 'Name taken', date: 'Date taken', time: 'Time taken', tripStart: 'Trip taken' };
    await act(async () => renderForm(serverErrors));
    const selectors = ['.muxui-text-field', '.muxui-date-field', '.muxui-time-field', '.muxui-date-range-picker'];
    for (const selector of selectors) assert.equal(host.querySelector(selector).getAttribute('data-muxui-state-invalid'), 'true', `${selector} shows its server error`);

    const text = host.querySelector('.muxui-text-field input');
    // RAC clears server errors from the native change event that commits an edit.
    await act(async () => {
      text.value = 'Andy';
      text.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await editDateSegment(host.querySelector('.muxui-date-field [data-muxui-state-type="day"]'), '5');
    await editDateSegment(host.querySelector('.muxui-time-field [data-muxui-state-type="hour"]'), '10');
    await editDateSegment(host.querySelector('.muxui-date-range-picker [data-muxui-state-type="day"]'), '5');
    await act(async () => document.activeElement?.blur());
    for (const selector of selectors) {
      assert.equal(host.querySelector(selector).getAttribute('data-muxui-state-invalid'), null, `${selector} kept a dismissed server error`);
      assert.equal(host.querySelector(`${selector} .muxui-field-error`), null);
    }

    await act(async () => renderForm({ ...serverErrors }));
    for (const selector of selectors) assert.equal(host.querySelector(selector).getAttribute('data-muxui-state-invalid'), 'true', `${selector} shows new server errors`);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('CheckboxGroup names its group from a visible label of any node type', async () => {
  const markup = renderToString(React.createElement(React.Fragment, null,
    React.createElement(CheckboxGroup, { label: React.createElement('span', null, 'Toppings'), size: 'sm' },
      React.createElement(Checkbox, { value: 'cheese' }, 'Cheese')),
    React.createElement(CheckboxGroup, { label: 'Alerts' },
      React.createElement(Checkbox, { value: 'email' }, 'Email')),
    React.createElement(CheckboxGroup, { 'aria-label': 'Hidden alerts' },
      React.createElement(Checkbox, { value: 'sms' }, 'SMS'))));
  const dom = new JSDOM(`<!doctype html><div id="root">${markup}</div>`);
  const [rich, plain, unlabelled] = dom.window.document.querySelectorAll('[role="group"]');
  const nameOf = (group) => group.getAttribute('aria-label')
    ?? group.getAttribute('aria-labelledby').split(' ').map((id) => dom.window.document.getElementById(id)?.textContent).join(' ');
  assert.equal(nameOf(rich), 'Toppings');
  assert.equal(nameOf(plain), 'Alerts');
  assert.equal(nameOf(unlabelled), 'Hidden alerts');
  assert.equal(rich.getAttribute('data-muxui-size'), 'sm');
  assert.equal(plain.getAttribute('data-muxui-size'), 'md');
  dom.window.close();
});

test('Autocomplete exposes combobox popup state and submits label-only items as text', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Form, null,
      React.createElement(Autocomplete, { label: 'City', name: 'city', items: [{ label: 'Perth' }, { label: React.createElement('strong', null, 'Hobart') }, {}] }))));
    const input = host.querySelector('input[role="combobox"]');
    assert.equal(input.getAttribute('aria-expanded'), 'false');
    assert.equal(input.hasAttribute('aria-controls'), false);
    await act(async () => input.focus());
    assert.equal(input.getAttribute('aria-expanded'), 'true');
    assert.equal(input.getAttribute('aria-controls'), document.querySelector('.muxui-autocomplete__list').id);
    const hobart = [...document.querySelectorAll('.muxui-autocomplete__option')].find((option) => option.textContent === 'Hobart');
    await act(async () => hobart.click());
    assert.equal(input.getAttribute('aria-expanded'), 'false');
    assert.equal(new dom.window.FormData(host.querySelector('form')).get('city'), 'Hobart', 'label-only items submit their text, not an index');
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('NumberField leaves the device keyboard mode to React Aria', () => {
  const markup = renderToString(React.createElement(NumberField, { label: 'Seats', minValue: 0, formatOptions: { maximumFractionDigits: 0 } }));
  assert.match(markup, /inputMode="numeric"/u);
  assert.doesNotMatch(markup, /inputMode="decimal"/u);
});

test('errorMessage alone leaves fields valid and only replaces the shown validation message', () => {
  const controls = [
    [TextField, { label: 'Email', name: 'email', defaultValue: 'a@b.co' }],
    [SearchField, { label: 'Search', name: 'search', defaultValue: 'Mux' }],
    [NumberField, { label: 'Quantity', name: 'quantity', defaultValue: 2 }],
    [Switch, { label: 'Enabled', name: 'enabled', defaultSelected: true }],
    [DateField, { label: 'Date', name: 'date', defaultValue: '2026-03-04' }],
    [TimeField, { label: 'Time', name: 'time', defaultValue: '09:30' }],
    [Autocomplete, { label: 'City', name: 'city', defaultValue: 'Melbourne', items: ['Melbourne'] }],
  ];
  for (const [Control, props] of controls) {
    const valid = renderToString(React.createElement(Control, { ...props, errorMessage: 'Custom error' }));
    assert.doesNotMatch(valid, /data-muxui-state-invalid|Custom error/u, `${Control.displayName} became invalid from errorMessage alone`);
    const invalid = renderToString(React.createElement(Control, { ...props, errorMessage: 'Custom error', invalid: true }));
    assert.match(invalid, /data-muxui-state-invalid="true"/u);
    assert.match(invalid, /Custom error/u);
  }
});

test('Autocomplete shows the selected label while FormData, onChange, and reset carry the value', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const changes = [];
  const countries = [{ label: 'Australia', value: 'AU' }, { label: 'Austria', value: 'AT' }];
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const renderForm = (controlledValue) => root.render(React.createElement(Form, null,
      React.createElement(Autocomplete, { label: 'Country', name: 'country', items: countries, defaultValue: 'AT', onChange: (value) => changes.push(value) }),
      React.createElement(Autocomplete, { label: 'Controlled', name: 'controlled', items: countries, value: controlledValue })));
    await act(async () => renderForm('AU'));
    const [input, controlledInput] = host.querySelectorAll('input[role="combobox"]');
    const form = host.querySelector('form');
    assert.equal(input.value, 'Austria');
    assert.equal(controlledInput.value, 'Australia');
    assert.deepEqual(new dom.window.FormData(form).getAll('country'), ['AT'], 'only the hidden input carries the name');

    await act(async () => input.focus());
    await act(async () => root.render(React.createElement(Form, null,
      React.createElement(Autocomplete, { label: 'Country', name: 'country', items: countries, defaultValue: 'AT', onChange: (value) => changes.push(value) }),
      React.createElement(Autocomplete, { label: 'Controlled', name: 'controlled', items: countries, value: 'Mel' }))));
    assert.equal(controlledInput.value, 'Mel', 'an unmatched controlled value shows as typed text');
    // The default label filters the list to Austria; reopen it from an empty query.
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
    const australia = [...document.querySelectorAll('.muxui-autocomplete__option')].find((option) => option.textContent === 'Australia');
    await act(async () => australia.click());
    assert.equal(input.value, 'Australia');
    assert.equal(changes.at(-1), 'AU');
    assert.equal(new dom.window.FormData(form).get('country'), 'AU');

    await act(async () => form.reset());
    assert.equal(input.value, 'Austria');
    assert.equal(new dom.window.FormData(form).get('country'), 'AT');
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('Autocomplete shows name-keyed server errors until a selection', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Form, { validationBehavior: 'aria', validationErrors: { city: 'City is unavailable' } },
      React.createElement(Autocomplete, { label: 'City', name: 'city', items: ['Melbourne', 'Sydney'] }))));
    const field = host.querySelector('.muxui-autocomplete__search');
    assert.equal(field.getAttribute('data-muxui-state-invalid'), 'true');
    assert.match(field.querySelector('.muxui-field-error')?.textContent ?? '', /City is unavailable/u);
    await act(async () => host.querySelector('input[role="combobox"]').focus());
    await act(async () => document.querySelector('.muxui-autocomplete__option').click());
    assert.equal(field.getAttribute('data-muxui-state-invalid'), null);
    assert.deepEqual(new dom.window.FormData(host.querySelector('form')).getAll('city'), ['Melbourne']);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('TimeField compares, displays, and submits HH:mm:ss values and bounds at minute precision', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    // aria validation shows built-in range errors immediately.
    await act(async () => root.render(React.createElement(Form, { validationBehavior: 'aria' },
      React.createElement(TimeField, { label: 'Closing', name: 'closing', defaultValue: '17:00:30', maxValue: '17:00' }),
      React.createElement(TimeField, { label: 'Opening', name: 'opening', defaultValue: '09:30:15', minValue: '09:30:10' }),
      React.createElement(TimeField, { label: 'Controlled', name: 'controlled', value: '09:30:15' }),
      React.createElement(TimeField, { label: 'Late', name: 'late', defaultValue: '17:01', maxValue: '17:00:59' }))));
    const form = host.querySelector('form');
    const [closing, opening, controlled, late] = host.querySelectorAll('.muxui-time-field');
    assert.equal(late.getAttribute('data-muxui-state-invalid'), 'true', 'bounds still apply at minute precision');
    for (const field of [closing, opening, controlled]) assert.equal(field.getAttribute('data-muxui-state-invalid'), null, `${field.textContent} is out of range`);
    assert.equal(controlled.querySelector('[data-muxui-state-type="minute"]').textContent, '30');
    assert.equal(controlled.querySelector('[data-muxui-state-type="second"]'), null);
    assert.deepEqual(Object.fromEntries(new dom.window.FormData(form)), { closing: '17:00', opening: '09:30', controlled: '09:30', late: '17:01' });
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('Autocomplete resolves a value label when items load after the value', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const countries = [{ label: 'Australia', value: 'AU' }, { label: 'Austria', value: 'AT' }];
  let root;
  try {
    const host = document.querySelector('#root');
    root = createRoot(host);
    const renderForm = (items) => root.render(React.createElement(Form, null,
      React.createElement(Autocomplete, { label: 'Uncontrolled', name: 'uncontrolled', defaultValue: 'AU', items }),
      React.createElement(Autocomplete, { label: 'Controlled', name: 'controlled', value: 'AU', items })));
    await act(async () => renderForm([]));
    const inputs = [...host.querySelectorAll('input[role="combobox"]')];
    const formData = () => Object.fromEntries(new dom.window.FormData(host.querySelector('form')));
    assert.deepEqual(inputs.map((input) => input.value), ['AU', 'AU']);
    await act(async () => renderForm(countries));
    assert.deepEqual(inputs.map((input) => input.value), ['Australia', 'Australia']);
    assert.deepEqual(formData(), { uncontrolled: 'AU', controlled: 'AU' });
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});
