import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import {
  Breadcrumbs,
  Checkbox,
  Disclosure,
  DisclosureGroup,
  Group,
  Link,
  Meter,
  ProgressBar,
  Separator,
  ToggleButton,
} from '../src/components.ts';
import { ToggleButtonGroup, RadioGroup } from '../src/collections.mjs';
import { CheckboxGroup, Form } from '../src/fields.ts';
import { RadioField } from '../src/supplemental/radio-field.ts';
import { hasClassToken } from './support/class-tokens.mjs';
import { installDom } from './support/dom.mjs';

function allComponents({ onCheck, onDisclosure, onToggle, onLink } = {}) {
  return React.createElement(React.Fragment, null,
    React.createElement(Breadcrumbs, {
      'aria-label': 'Breadcrumb',
      items: [{ id: 'home', label: 'Home', href: '/' }, { id: 'docs', label: 'Docs' }],
    }),
    React.createElement(Checkbox, { defaultChecked: true, onChange: onCheck }, 'Accept'),
    React.createElement(Disclosure, { id: 'details', title: 'Details', defaultExpanded: true, onExpandedChange: onDisclosure }, 'More information'),
    React.createElement(DisclosureGroup, { defaultExpandedIds: ['one'], multiple: false },
      React.createElement(Disclosure, { id: 'one', title: 'One' }, 'First'),
      React.createElement(Disclosure, { id: 'two', title: 'Two' }, 'Second')),
    React.createElement(Group, { 'aria-label': 'Actions', disabled: true }, React.createElement('button', { type: 'button' }, 'Save')),
    React.createElement(Link, { href: '/next', onActivate: onLink }, 'Next'),
    React.createElement(Meter, { label: 'Storage', value: 50 }),
    React.createElement(ProgressBar, { label: 'Upload', value: 50 }),
    React.createElement(ProgressBar, { label: 'Loading' }),
    React.createElement(Separator, { orientation: 'vertical' }),
    React.createElement(ToggleButton, { defaultSelected: false, onChange: onToggle }, 'Bold'));
}

test('R1.1 RAC-backed component slice preserves SSR, hydration, semantics, and interactions', async () => {
  const server = renderToString(allComponents());
  assert.match(server, /<nav[^>]*aria-label="Breadcrumb"/u);
  assert.match(server, /role="group"/u);
  assert.match(server, /<div[^>]*role="meter"/u);
  assert.match(server, /role="progressbar"/u);
  assert.match(server, /aria-orientation="vertical"/u);
  assert.match(server, /aria-pressed="false"/u);
  const dom = new JSDOM(`<!doctype html><div id="root">${server}</div>`);
  const restore = installDom(dom);
  let hydrated;
  try {
    const root = document.querySelector('#root');
    await act(async () => { hydrated = hydrateRoot(root, allComponents()); });
    assert.equal(root.querySelector('nav[aria-label="Breadcrumb"]') !== null, true);
    assert.equal(root.querySelector('input[type="checkbox"]').checked, true);
    assert.equal(root.querySelector('.muxui-checkbox__indicator[data-muxui-state-selected]') !== null, true);
    assert.equal(root.querySelector('.muxui-disclosure > button').getAttribute('aria-expanded'), 'true');
    assert.equal(root.querySelector('.muxui-disclosure__panel-host[role="region"]') !== null, true);
    assert.equal(root.querySelector('.muxui-disclosure__panel-host .muxui-disclosure__panel') !== null, true);
    assert.equal(root.querySelector('.muxui-group').getAttribute('aria-disabled'), 'true');
    assert.equal(root.querySelector('.muxui-link[href="/next"]') !== null, true);
    assert.equal(root.querySelector('[role~="meter"]') !== null, true);
    assert.equal(root.querySelectorAll('.muxui-progress-bar[role~="progressbar"]').length, 2);
    assert.equal(root.querySelector('.muxui-separator--vertical').tagName, 'DIV');
    assert.equal(root.querySelector('.muxui-toggle-button').getAttribute('aria-pressed'), 'false');
    await act(async () => hydrated.unmount());
    hydrated = undefined;

    const interactionRoot = document.createElement('div');
    document.body.append(interactionRoot);
    const changes = [];
    const rootHandle = createRoot(interactionRoot);
    await act(async () => rootHandle.render(React.createElement('div', null,
      React.createElement(Checkbox, { onChange: (value) => changes.push(['checkbox', value]) }, 'Accept'),
      React.createElement(Disclosure, { title: 'Details' }, 'Content'),
      React.createElement(ToggleButton, { onChange: (value) => changes.push(['toggle', value]) }, 'Bold'),
      React.createElement(Link, { href: '/next', onActivate: (event) => changes.push(['link', event]) }, 'Next'))));
    await act(async () => interactionRoot.querySelector('input[type="checkbox"]').click());
    await act(async () => interactionRoot.querySelector('.muxui-disclosure > button').click());
    await act(async () => interactionRoot.querySelector('.muxui-toggle-button').click());
    await act(async () => interactionRoot.querySelector('.muxui-link').click());
    assert.deepEqual(changes.slice(0, 3), [['checkbox', true], ['toggle', true], ['link', changes[2]?.[1]]]);
    assert.equal(interactionRoot.querySelector('.muxui-disclosure > button').getAttribute('aria-expanded'), 'true');
    assert.equal(changes[2][1].type, 'activate');
    assert.equal(changes[2][1].target instanceof dom.window.HTMLAnchorElement, true);
    await act(async () => rootHandle.unmount());
    interactionRoot.remove();
  } finally {
    if (hydrated) await act(async () => hydrated.unmount());
    restore();
    dom.window.close();
  }
});

test('ToggleButton reflects its variant, refuses an unknown one and quiet in a group, and keeps preventFocusOnPress off the element', () => {
  assert.match(renderToString(React.createElement(ToggleButton, null, 'Bold')), /data-muxui-variant="default"/u);
  const quiet = renderToString(React.createElement(ToggleButton, { variant: 'quiet', preventFocusOnPress: true, 'aria-label': 'Pin' }, 'P'));
  assert.match(quiet, /data-muxui-variant="quiet"/u);
  assert.match(quiet, /aria-pressed="false"/u);
  assert.doesNotMatch(quiet, /prevent/iu);
  // An untyped caller can pass anything.
  assert.throws(() => renderToString(React.createElement(ToggleButton, { variant: 'ghost' }, 'Bold')), /ToggleButton variant must be one of: default, quiet/u);
  assert.throws(() => renderToString(React.createElement(ToggleButtonGroup, { 'aria-label': 'Formatting' },
    React.createElement(ToggleButton, { id: 'bold', variant: 'quiet' }, 'Bold'))), /quiet is not available inside a ToggleButtonGroup/u);
  assert.doesNotThrow(() => renderToString(React.createElement(ToggleButtonGroup, { 'aria-label': 'Formatting' },
    React.createElement(ToggleButton, { id: 'bold', variant: 'default' }, 'Bold'))));
});

test('ToggleButton exposes size variants and groups can keep an active selection', async () => {
  for (const size of ['sm', 'md', 'lg']) {
    const markup = renderToString(React.createElement(ToggleButton, { size }, 'Bold'));
    assert.match(markup, new RegExp(`muxui-toggle-button--${size}`, 'u'));
    assert.match(markup, new RegExp(`data-muxui-size="${size}"`, 'u'));
  }
  assert.match(renderToString(React.createElement(ToggleButton, null, 'Bold')), /muxui-toggle-button--md/u);
  assert.throws(() => renderToString(React.createElement(ToggleButton, { size: 'xl' }, 'Bold')), /ToggleButton size must be one of/u);

  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const changes = [];
  try {
    const root = document.querySelector('#root');
    await act(async () => createRoot(root).render(React.createElement(ToggleButtonGroup, {
      'aria-label': 'Formatting',
      size: 'sm',
      selectedIds: ['bold'],
      disallowEmptySelection: true,
      onSelectionChange: (ids) => changes.push(ids),
    },
    React.createElement(ToggleButton, { id: 'bold' }, 'Bold'),
    React.createElement(ToggleButton, { id: 'italic' }, 'Italic'))));
    assert.equal(root.querySelector('.muxui-toggle-button-group').getAttribute('data-muxui-size'), 'sm');
    const bold = root.querySelector('.muxui-toggle-button');
    assert.ok(bold);
    assert.equal(bold.classList.contains('muxui-toggle-button--sm'), true);
    await act(async () => bold.click());
    assert.ok(changes.length > 0);
    assert.ok(changes.every((ids) => ids.length > 0));
  } finally {
    restore();
    dom.window.close();
  }
});

// A plain jsdom window has no animation frames, so the group's motion layers wait on a timer there instead.
test('a single-select ToggleButtonGroup mounts and takes focus in a window without animation frames', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  delete dom.window.requestAnimationFrame;
  delete dom.window.cancelAnimationFrame;
  const errors = [];
  dom.window.addEventListener('error', (event) => errors.push(String(event.error ?? event.message)));
  try {
    const root = document.querySelector('#root');
    await act(async () => createRoot(root).render(React.createElement(ToggleButtonGroup, { 'aria-label': 'Alignment', selectedIds: ['left'] },
      React.createElement(ToggleButton, { id: 'left' }, 'Left'),
      React.createElement(ToggleButton, { id: 'right' }, 'Right'))));
    await act(async () => root.querySelector('.muxui-toggle-button').focus());
    await act(() => new Promise((resolve) => dom.window.setTimeout(resolve, 20)));
    assert.deepEqual(errors, []);
  } finally {
    restore();
    dom.window.close();
  }
});

test('choice controls expose compact size variants through direct and group APIs', () => {
  const checkbox = renderToString(React.createElement(Checkbox, { size: 'sm' }, 'Compact'));
  assert.match(checkbox, /muxui-checkbox--sm/u);
  assert.match(checkbox, /data-muxui-size="sm"/u);
  const largeCheckbox = renderToString(React.createElement(Checkbox, { size: 'lg' }, 'Large'));
  assert.match(largeCheckbox, /muxui-checkbox--lg/u);
  assert.throws(() => renderToString(React.createElement(Checkbox, { size: 'xl' }, 'Invalid')), /Checkbox size must be one of/u);

  const checkboxGroup = renderToString(React.createElement(CheckboxGroup, {
    'aria-label': 'Choices',
    orientation: 'horizontal',
    size: 'sm',
  }, React.createElement(Checkbox, null, 'Compact')));
  assert.match(checkboxGroup, /data-muxui-state-orientation="horizontal"/u);
  assert.match(checkboxGroup, /muxui-checkbox--sm/u);

  const radioGroup = renderToString(React.createElement(RadioGroup, {
    'aria-label': 'Choice',
    size: 'sm',
    options: [{ value: 'one', label: 'One' }],
  }));
  assert.match(radioGroup, /muxui-radio-group__radio--sm/u);
  const largeRadioGroup = renderToString(React.createElement(RadioGroup, { 'aria-label': 'Choice', size: 'lg', options: [{ value: 'one', label: 'One' }] }));
  assert.match(largeRadioGroup, /data-muxui-size="lg"/u);
  assert.throws(() => renderToString(React.createElement(RadioGroup, { 'aria-label': 'Choice', size: 'xl' })), /RadioGroup size must be one of/u);

  const radioField = renderToString(React.createElement(RadioGroup, { label: 'Plan' },
    React.createElement(RadioField.Root, { value: 'monthly' },
      React.createElement(RadioField.Button, null,
        React.createElement(RadioField.Indicator, null, React.createElement(RadioField.Dot)),
        'Monthly'))));
  assert.ok(hasClassToken(radioField, 'muxui-radio-group'));
  assert.match(radioField, /muxui-radio-field__button/u);
  assert.throws(() => renderToString(React.createElement(RadioGroup, {
    'aria-label': 'Choice',
    options: [{ value: 'one', label: 'One' }],
  }, React.createElement(RadioField.Root, null))), /mutually exclusive/u);
});

test('RadioGroup labels reference the visible primitive or ReactNode label', async () => {
  const primitiveMarkup = renderToString(React.createElement(RadioGroup, {
    label: 'Plan', options: [{ value: 'basic', label: 'Basic' }],
  }));
  const primitiveDom = new JSDOM(`<!doctype html><div id="root">${primitiveMarkup}</div>`);
  const primitiveGroup = primitiveDom.window.document.querySelector('[role="radiogroup"]');
  const primitiveLabel = primitiveDom.window.document.querySelector('.muxui-field-label');
  assert.equal(primitiveGroup?.hasAttribute('aria-label'), false);
  assert.ok(primitiveGroup?.getAttribute('aria-labelledby'));
  assert.equal(primitiveLabel?.id, primitiveGroup?.getAttribute('aria-labelledby'));
  assert.equal(primitiveLabel?.textContent, 'Plan');
  primitiveDom.window.close();

  const visualLabel = React.createElement(React.Fragment, null,
    React.createElement('strong', null, 'Plan'),
    React.createElement('span', null, ' selection'));
  const nodeMarkup = renderToString(React.createElement(RadioGroup, {
    label: visualLabel, options: [{ value: 'basic', label: 'Basic' }],
  }));
  assert.doesNotMatch(nodeMarkup, /\[object Object\]/u);
  const nodeDom = new JSDOM(`<!doctype html><div id="root">${nodeMarkup}</div>`);
  const nodeGroup = nodeDom.window.document.querySelector('[role="radiogroup"]');
  const nodeLabel = nodeDom.window.document.querySelector('.muxui-field-label');
  const generatedLabelId = nodeGroup?.getAttribute('aria-labelledby');
  assert.equal(nodeGroup?.getAttribute('aria-label'), null);
  assert.ok(generatedLabelId);
  assert.equal(nodeLabel?.id, generatedLabelId);
  assert.equal(nodeLabel?.textContent, 'Plan selection');
  nodeDom.window.close();

  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const rootElement = document.querySelector('#root');
  const root = createRoot(rootElement);
  try {
    await act(async () => root.render(React.createElement(RadioGroup, {
      label: React.createElement('span', null, 'Visual plan'),
      'aria-label': 'Caller name',
      options: [{ value: 'basic', label: 'Basic' }],
    })));
    const explicitLabelGroup = rootElement.querySelector('[role="radiogroup"]');
    assert.equal(explicitLabelGroup?.getAttribute('aria-label'), 'Caller name');
    assert.equal(explicitLabelGroup?.hasAttribute('aria-labelledby'), false);

    await act(async () => root.render(React.createElement('div', null,
      React.createElement('span', { id: 'external-radio-label' }, 'External plan'),
      React.createElement(RadioGroup, {
        label: React.createElement('span', null, 'Visual plan'),
        'aria-labelledby': 'external-radio-label',
        options: [{ value: 'basic', label: 'Basic' }],
      }))));
    const labelledByGroup = rootElement.querySelector('[role="radiogroup"]');
    assert.equal(labelledByGroup?.getAttribute('aria-labelledby'), 'external-radio-label');
    assert.equal(labelledByGroup?.hasAttribute('aria-label'), false);
  } finally {
    await act(async () => root.unmount());
    restore();
    dom.window.close();
  }
});

test('RadioField inherits group size and selection context through Mux RadioGroup', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  try {
    const root = document.querySelector('#root');
    await act(async () => createRoot(root).render(React.createElement(RadioGroup, {
      'aria-label': 'Plan',
      size: 'sm',
      defaultValue: 'monthly',
    },
    React.createElement(RadioField.Root, { value: 'monthly' }, React.createElement(RadioField.Button, null,
      React.createElement(RadioField.Indicator, null, React.createElement(RadioField.Dot)), 'Monthly')),
    React.createElement(RadioField.Root, { value: 'yearly' }, React.createElement(RadioField.Button, null,
      React.createElement(RadioField.Indicator, null, React.createElement(RadioField.Dot)), 'Yearly')))));
    const fields = [...root.querySelectorAll('.muxui-radio-field')];
    assert.equal(fields.length, 2);
    assert.ok(fields.every((field) => field.classList.contains('muxui-radio-field--sm')));
    const radios = [...root.querySelectorAll('input[type="radio"]')];
    assert.equal(radios.length, 2);
    assert.equal(radios[0].checked, true);
    await act(async () => radios[1].click());
    assert.equal(radios[0].checked, false);
    assert.equal(radios[1].checked, true);
  } finally {
    restore();
    dom.window.close();
  }
});

test('RadioGroup shows its group error once, only while invalid, and links it to the group', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    const host = document.querySelector('#root');
    const field = (value, label) => React.createElement(RadioField.Root, { value }, React.createElement(RadioField.Button, null,
      React.createElement(RadioField.Indicator, null, React.createElement(RadioField.Dot)), label));
    const renderGroup = (props) => React.createElement(RadioGroup, { label: 'Plan', errorMessage: 'Choose a plan', ...props },
      field('monthly', 'Monthly'), field('yearly', 'Yearly'));
    root = createRoot(host);
    await act(async () => root.render(renderGroup({})));
    assert.equal(host.querySelector('.muxui-field-error'), null, 'a valid group shows no error');

    await act(async () => root.render(renderGroup({ invalid: true })));
    const group = host.querySelector('[role="radiogroup"]');
    const errors = [...host.querySelectorAll('.muxui-field-error')];
    assert.equal(errors.length, 1, 'the message shows once, not once per option');
    assert.equal(errors[0].textContent, 'Choose a plan');
    assert.ok(group.contains(errors[0]), 'the error sits inside the group');
    assert.ok(group.getAttribute('aria-describedby')?.split(' ').includes(errors[0].id), 'the group is described by its error');
    assert.equal(group.getAttribute('data-muxui-state-invalid'), 'true');

    await act(async () => root.render(renderGroup({ invalid: false })));
    assert.equal(host.querySelector('.muxui-field-error'), null, 'the error leaves with the invalid state');
    assert.equal(group.getAttribute('aria-describedby')?.split(' ').some((id) => host.ownerDocument.getElementById(id)?.textContent === 'Choose a plan') ?? false, false, 'and nothing describes the group with it');

    // An options list shows the same single error after the options.
    await act(async () => root.render(React.createElement(RadioGroup, { label: 'Plan', invalid: true, errorMessage: 'Choose a plan', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] })));
    assert.equal(host.querySelectorAll('.muxui-field-error').length, 1);
    assert.equal(host.querySelector('[role="radiogroup"]').lastElementChild.className.includes('muxui-radio-group__error'), true);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('RadioGroup shows a server validation message when it has no errorMessage, as CheckboxGroup does', () => {
  const field = (value, label) => React.createElement(RadioField.Root, { value }, React.createElement(RadioField.Button, null,
    React.createElement(RadioField.Indicator, null, React.createElement(RadioField.Dot)), label));
  const render = (...children) => renderToString(React.createElement(Form, { validationBehavior: 'aria', validationErrors: { plan: 'Plan is unavailable', alerts: 'Pick an alert' } }, ...children));
  const dom = new JSDOM(`<!doctype html><div id="root">${render(
    React.createElement(RadioGroup, { label: 'Plan', name: 'plan' }, field('monthly', 'Monthly'), field('yearly', 'Yearly')),
    React.createElement(RadioGroup, { label: 'Options', name: 'plan', options: [{ value: 'a', label: 'A' }] }),
    React.createElement(CheckboxGroup, { label: 'Alerts', name: 'alerts' }, React.createElement(Checkbox, { value: 'email' }, 'Email')),
    React.createElement(RadioGroup, { label: 'Own message', name: 'plan', errorMessage: 'Choose a plan', options: [{ value: 'a', label: 'A' }] }),
  )}</div>`);
  const [children, options, checkbox, own] = [...dom.window.document.querySelectorAll('.muxui-radio-group, .muxui-checkbox-group')];
  assert.equal(children.querySelector('.muxui-field-error')?.textContent, 'Plan is unavailable', 'a children group shows the server message');
  assert.equal(options.querySelector('.muxui-field-error')?.textContent, 'Plan is unavailable', 'an options group shows it too');
  assert.equal(checkbox.querySelector('.muxui-field-error')?.textContent, 'Pick an alert', 'CheckboxGroup shows its server message');
  assert.equal(own.querySelector('.muxui-field-error')?.textContent, 'Choose a plan', 'an errorMessage replaces the server message');
  assert.equal(children.querySelectorAll('.muxui-field-error').length, 1, 'once, not once per option');
  assert.ok(children.getAttribute('aria-describedby')?.split(' ').includes(children.querySelector('.muxui-field-error').id), 'the group is described by the message');
  // A valid group still renders no error part.
  const clean = new JSDOM(`<!doctype html><div id="root">${renderToString(React.createElement(RadioGroup, { label: 'Plan', name: 'plan', options: [{ value: 'a', label: 'A' }] }))}</div>`);
  assert.equal(clean.window.document.querySelector('.muxui-field-error'), null);
});

test('R1.1 MuxUI labels, checkbox indicator states, and breadcrumb current normalization are accessible', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  try {
    const root = document.querySelector('#root');
    await act(async () => createRoot(root).render(React.createElement(React.Fragment, null,
      React.createElement(Breadcrumbs, {
        items: [
          { id: 'home', label: 'Home', href: '/', current: true },
          { id: 'docs', label: React.createElement('strong', null, 'Docs'), href: '/docs' },
        ],
      }),
      React.createElement(Checkbox, { indeterminate: true, invalid: true, disabled: true }, 'Accept'),
      React.createElement(Meter, { label: 'String storage', value: 50 }),
      React.createElement(Meter, { label: React.createElement('span', null, 'Storage'), value: 50 }),
      React.createElement(ProgressBar, { label: 'String upload', value: 50 }),
      React.createElement(ProgressBar, { label: React.createElement('span', null, 'Upload'), value: 50 }),
    )));
    assert.equal(root.querySelector('nav[aria-label="Breadcrumbs"]') !== null, true);
    assert.equal(root.querySelectorAll('[aria-current="page"]').length, 1);
    assert.equal(root.querySelector('[aria-current="page"]').textContent, 'Docs');
    assert.equal(root.querySelector('.muxui-checkbox__indicator[data-muxui-state-indeterminate]') !== null, true);
    assert.equal(root.querySelector('.muxui-checkbox[data-muxui-state-invalid]') !== null, true);
    assert.equal(root.querySelector('.muxui-checkbox[data-muxui-state-disabled]') !== null, true);
    const labelledComponents = [...root.querySelectorAll('.muxui-meter, .muxui-progress-bar')];
    assert.deepEqual(labelledComponents.map((component) => component.getAttribute('aria-label')), [null, null, null, null]);
    assert.deepEqual(labelledComponents.map((component) => {
      const id = component.getAttribute('aria-labelledby');
      return root.querySelector(`[id="${id}"]`)?.textContent;
    }), ['String storage', 'Storage', 'String upload', 'Upload']);
  } finally {
    restore();
    dom.window.close();
}
});

// React Aria refuses a collection with a repeated key. Every explicit id is reserved first, so an item keeps the id the
// application wrote and a repeated id, or a position another item's id already holds, takes the numeric suffix. Ids are
// strings, and an empty id counts as none.
test('Breadcrumbs keeps every item when ids repeat or match another item position', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const cases = {
    'a repeated id and an id equal to a later position': [[
      { id: 'docs', label: 'Docs', href: '/docs' },
      { id: 'docs', label: 'Guides', href: '/guides' },
      { id: '3', label: 'Topics', href: '/topics' },
      { label: 'Section', href: '/section' },
      { label: 'Page' },
    ], [['docs', 'Docs'], ['docs-1', 'Guides'], ['3', 'Topics'], ['3-1', 'Section']]],
    'an id equal to an earlier position': [[
      { label: 'Home', href: '/' },
      { label: 'Docs', href: '/docs' },
      { id: '1', label: 'Guides', href: '/guides' },
      { label: 'Page' },
    ], [['0', 'Home'], ['1-1', 'Docs'], ['1', 'Guides']]],
    'an id equal to a suffix': [[
      { id: 'docs', label: 'Docs', href: '/docs' },
      { id: 'docs', label: 'Guides', href: '/guides' },
      { id: 'docs-1', label: 'Topics', href: '/topics' },
      { label: 'Page' },
    ], [['docs', 'Docs'], ['docs-2', 'Guides'], ['docs-1', 'Topics']]],
    'a number id and an empty id': [[
      { label: 'Home', href: '/' },
      { id: 0, label: 'Docs', href: '/docs' },
      { id: '', label: 'Guides', href: '/guides' },
      { label: 'Page' },
    ], [['0-1', 'Home'], ['0', 'Docs'], ['2', 'Guides']]],
  };
  try {
    for (const [name, [items, expected]] of Object.entries(cases)) {
      const root = document.createElement('div');
      document.body.append(root);
      const navigated = [];
      const reactRoot = createRoot(root);
      await act(async () => reactRoot.render(React.createElement(Breadcrumbs, {
        'aria-label': 'Trail', items, onNavigate: (item) => navigated.push([item.id, item.label]),
      })));
      assert.deepEqual([...root.querySelectorAll('.muxui-breadcrumbs__item')].map((item) => item.textContent), items.map((item) => item.label), name);
      assert.deepEqual([...root.querySelectorAll('[aria-current="page"]')].map((item) => item.textContent), ['Page'], name);
      for (const link of root.querySelectorAll('.muxui-breadcrumbs__link')) await act(async () => link.click());
      assert.deepEqual(navigated, expected, name);
      await act(async () => reactRoot.unmount());
    }
  } finally {
    restore();
    dom.window.close();
  }
});

test('R1.1 Breadcrumbs disabled items and ProgressBar completion stay within the Mux contract', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const navigated = [];
  try {
    const root = document.querySelector('#root');
    await act(async () => createRoot(root).render(React.createElement(React.Fragment, null,
      React.createElement(Breadcrumbs, {
        'aria-label': 'Breadcrumb',
        items: [
          { id: 'home', label: 'Home', href: '/', disabled: true },
          { id: 'no-link', label: 'No link', disabled: true },
          { id: 'docs', label: 'Docs', href: '/docs' },
          { id: 'current', label: 'Current', disabled: true },
        ],
        onNavigate: (item) => navigated.push(item.id),
      }),
      React.createElement(ProgressBar, { label: 'Default complete', value: 100 }),
      React.createElement(ProgressBar, { label: 'Over max', value: 125, minValue: 10, maxValue: 100 }),
      React.createElement(ProgressBar, { label: 'Infinity complete', value: Infinity }),
      React.createElement(ProgressBar, { label: 'NaN incomplete', value: NaN }),
      React.createElement(ProgressBar, { label: 'Below max', value: 99, minValue: 10, maxValue: 100 }),
      React.createElement(ProgressBar, { label: 'Indeterminate' }),
      React.createElement(ProgressBar, { label: 'Zero width', value: 20, minValue: 20, maxValue: 20 }),
    )));
    const disabledLink = root.querySelector('.muxui-breadcrumbs__link[data-muxui-state-disabled]');
    assert.ok(disabledLink);
    assert.equal(disabledLink.getAttribute('aria-disabled'), 'true');
    await act(async () => disabledLink.click());
    const disabledSpans = [...root.querySelectorAll('.muxui-breadcrumbs__current[data-muxui-state-disabled]')];
    assert.equal(disabledSpans.length, 2);
    assert.deepEqual(disabledSpans.map((item) => item.getAttribute('aria-disabled')), ['true', 'true']);
    const currentItem = root.querySelector('.muxui-breadcrumbs__current[aria-current="page"]');
    assert.ok(currentItem);
    assert.equal(currentItem.getAttribute('aria-disabled'), 'true');
    await act(async () => disabledSpans.forEach((item) => item.click()));
    assert.deepEqual(navigated, []);

    const progressBars = [...root.querySelectorAll('.muxui-progress-bar')];
    assert.equal(progressBars.length, 7);
    assert.equal(progressBars[0].getAttribute('data-muxui-complete'), 'true');
    assert.equal(progressBars[1].getAttribute('data-muxui-complete'), 'true');
    assert.equal(progressBars[2].getAttribute('data-muxui-complete'), 'true');
    assert.equal(progressBars[3].hasAttribute('data-muxui-complete'), false);
    assert.equal(progressBars[4].hasAttribute('data-muxui-complete'), false);
    assert.equal(progressBars[5].hasAttribute('data-muxui-complete'), false);
    assert.equal(progressBars[6].hasAttribute('data-muxui-complete'), false);
  } finally {
    restore();
    dom.window.close();
  }
});

test('Checkbox and Radio focus rings stay on indicators with shared keyline geometry', async () => {
  const [components, collections, generated] = await Promise.all([
    readFile(new URL('../src/styles/components.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/collections.css', import.meta.url), 'utf8'),
    readFile(new URL('../generated/styles.css', import.meta.url), 'utf8'),
  ]);
  const rootFocusOutline = /\.muxui-(?:checkbox|radio)(?::focus-within|\[data-muxui-state-focus-visible\])\s*\{[^}]*outline:/u;
  const focusRules = [
    ['Checkbox and CheckboxField focus-visible indicators', /\.muxui-checkbox\[data-muxui-state-focus-visible\] \.muxui-checkbox__indicator,\s*\.muxui-checkbox-field__button\[data-muxui-state-focus-visible\] \.muxui-checkbox-field__indicator\s*\{[^}]*0 0 0 2px var\(--muxui-semantic-focus-inner\),\s*0 0 0 4px var\(--muxui-focus-ring-color\)[^}]*\}/u],
    ['Radio semantic focus-visible indicator', /\.muxui-radio-group__radio\[data-muxui-state-focus-visible\] \.muxui-radio-group__indicator\s*\{[^}]*0 0 0 2px var\(--muxui-semantic-focus-inner\),\s*0 0 0 4px var\(--muxui-semantic-focus-ring\)[^}]*\}/u],
    ['Radio mode-aware focus-visible indicator', /\.muxui-radio-group__radio\[data-muxui-state-focus-visible\] \.muxui-radio-group__indicator\s*\{[^}]*0 0 0 2px var\(--muxui-focus-ring-inner\),\s*0 0 0 4px var\(--muxui-focus-ring-outer\)[^}]*\}/u],
  ];
  const forcedColorsFocusRules = [
    ['Checkbox and CheckboxField forced-colors indicators', components, /\.muxui-checkbox\[data-muxui-state-focus-visible\] \.muxui-checkbox__indicator,\s*\.muxui-checkbox-field__button\[data-muxui-state-focus-visible\] \.muxui-checkbox-field__indicator\s*\{[^}]*outline:\s*2px solid Highlight;[^}]*outline-offset:\s*1px;/u],
    ['Radio forced-colors indicator', collections, /\.muxui-radio-group__radio\[data-muxui-state-focus-visible\] \.muxui-radio-group__indicator\s*\{[^}]*outline:\s*2px solid Highlight;[^}]*outline-offset:\s*1px;/u],
  ];

  assert.doesNotMatch(components, /\.muxui-checkbox:focus-within/u);
  assert.doesNotMatch(generated, /\.muxui-checkbox:focus-within/u);
  assert.doesNotMatch(components, rootFocusOutline);
  assert.doesNotMatch(generated, rootFocusOutline);
  for (const [label, rule] of focusRules) {
    const source = label.startsWith('Radio') ? collections : components;
    assert.match(source, rule, `${label} source declaration is missing`);
    assert.match(generated, rule, `${label} generated declaration is missing`);
  }
  for (const [label, source, rule] of forcedColorsFocusRules) {
    assert.match(source, rule, `${label} source declaration is missing`);
    assert.match(generated, rule, `${label} generated declaration is missing`);
  }
});

test('RadioGroup has a visible selected indicator, and collection focus has forced-colors and high-contrast treatment', async () => {
  const styles = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /\.muxui-radio-group__indicator\b/u, 'RadioGroup needs a Mux UI-owned visible indicator');
  assert.match(styles, /\.muxui-radio-group__radio\[data-muxui-state-selected\] \.muxui-radio-group__indicator/u, 'RadioGroup needs selected indicator styling');
  assert.match(styles, /\.muxui-radio-group__radio\[data-muxui-state-focus-visible\]/u, 'RadioGroup needs a focus-visible affordance');
  assert.match(styles, /@media \(forced-colors: active\)[\s\S]*\.muxui-list-box__item\[data-muxui-state-focus-visible\][\s\S]*outline-color: Highlight/u, 'collection focus needs forced-colors treatment');
  assert.match(styles, /@media \(prefers-contrast: more\)[\s\S]*\.muxui-list-box__item\[data-muxui-state-focus-visible\][\s\S]*outline-width: 3px/u, 'collection focus needs high-contrast treatment');
});

test('Checkbox and Radio generated CSS suppresses native input outlines', async () => {
  const [components, collections, generated] = await Promise.all([
    readFile(new URL('../src/styles/components.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/collections.css', import.meta.url), 'utf8'),
    readFile(new URL('../generated/styles.css', import.meta.url), 'utf8'),
  ]);
  const inputOutlineRules = [
    ['Checkbox', components, /\.muxui-checkbox input\[type='checkbox'\]\s*\{[^}]*outline:\s*none;/u],
    ['Radio', collections, /\.muxui-radio-group__radio input\[type='radio'\]\s*\{[^}]*outline:\s*none;/u],
  ];

  for (const [label, source, rule] of inputOutlineRules) {
    assert.match(source, rule, `${label} source input reset is missing`);
    assert.match(generated, rule, `${label} generated input reset is missing`);
  }
});

test('DisclosureGroup uses soft accordion geometry without changing standalone Disclosure sizing', async () => {
  const server = renderToString(React.createElement(React.Fragment, null,
    React.createElement(Disclosure, { title: 'Standalone' }, 'Content'),
    React.createElement(DisclosureGroup, null,
      React.createElement(Disclosure, { id: 'grouped', title: 'Grouped' }, 'Content'))));
  const dom = new JSDOM(`<!doctype html><div id="root">${server}</div>`);
  const standalone = dom.window.document.querySelector('.muxui-disclosure:not(.muxui-disclosure-group) .muxui-disclosure__trigger')
    ?? dom.window.document.querySelector('.muxui-disclosure__trigger');
  const grouped = dom.window.document.querySelector('.muxui-disclosure-group .muxui-disclosure__trigger');
  assert.ok(standalone);
  assert.ok(grouped);
  assert.equal(grouped.closest('.muxui-disclosure-group')?.classList.contains('muxui-disclosure-group'), true);
  const styles = await readFile(new URL('../generated/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /\.muxui-disclosure-group > \.muxui-disclosure > \.muxui-disclosure__header > \.muxui-disclosure__trigger\s*\{[^}]*width:\s*100%[\s\S]*min-block-size:\s*var\(--muxui-disclosure-group-row-size\)[\s\S]*font-size:\s*var\(--muxui-semantic-typography-label-m-font-size\)/u);
  assert.match(styles, /--muxui-disclosure-group-row-size:\s*max\(\s*var\(--muxui-semantic-control-size-md\),/u, 'the grouped row is at least a medium control');
  assert.match(styles, /\.muxui-disclosure-group > \.muxui-disclosure > \.muxui-disclosure__panel-host > \.muxui-disclosure__motion-panel > \.muxui-disclosure__panel\s*\{[^}]*padding-inline:\s*calc\(var\(--muxui-semantic-control-padding-inline\) \+ var\(--muxui-semantic-layout-utility-inset\)\)/u);
  assert.match(styles, /\.muxui-disclosure-group > \.muxui-disclosure\s*\{[^}]*background-color:\s*var\(--muxui-component-disclosuregroup-background\)/u);
  assert.match(styles, /\.muxui-disclosure-group > \.muxui-disclosure\s*\{[^}]*transition:[^}]*margin-block-start var\(--muxui-component-disclosuregroup-transition-duration\) var\(--muxui-component-disclosuregroup-transition-easing\)[^}]*border-radius var\(--muxui-component-disclosuregroup-transition-duration\) var\(--muxui-component-disclosuregroup-transition-easing\)/u);
  assert.match(styles, /\.muxui-disclosure-group > \.muxui-disclosure\[data-muxui-state-expanded\]:not\(:first-child\)[\s\S]*margin-block-start:\s*var\(--muxui-semantic-layout-group-gap\)/u);
  assert.doesNotMatch(styles, /\.muxui-disclosure-group\s+\.muxui-disclosure__trigger\s*\{/u, 'grouped trigger styles stay scoped to direct children');
  assert.match(styles, /\.muxui-disclosure__trigger\s*\{[\s\S]*width:\s*fit-content/u);
  dom.window.close();
});

test('Group read-only state stays data-only for its supported roles', () => {
  for (const role of ['group', 'region', 'presentation']) {
    const markup = renderToString(React.createElement(Group, {
      role,
      readOnly: true,
      'aria-label': `${role} actions`,
    }, React.createElement('button', { type: 'button' }, 'Save')));
    assert.match(markup, /data-muxui-state-read-only="true"/u, role);
    assert.doesNotMatch(markup, /aria-readonly=/u, role);
  }
});
