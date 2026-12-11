import { framedText } from './shared/common.mjs';
import { SIZE_AXIS, stateIs } from './shared/fields.mjs';

const isInvalid = stateIs('invalid');
const SELECTED = ['one', 'two'];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'multi-select',
  components: [{
    name: 'MultiSelect',
    component: 'MultiSelect.Root',
    // showSearch and showFooter are booleans, so these are record axes; they change only the open popup.
    axes: [SIZE_AXIS, { name: 'Search', values: { true: {}, false: { showSearch: false } } }, { name: 'Footer', values: { true: {}, false: { showFooter: false } } }],
    rest: 'default',
    // The library lists State after Size.
    statePosition: 1,
    states: ['default', 'hovered', 'focus-visible', 'selected', 'disabled', 'invalid', 'open', ['open', 'selected'], ['open', 'empty'], 'open-minimal', ['invalid', 'focus-visible']],
    // No prop opens the popup (the trigger opens it), so the open states render the closed field.
    semantics: { selected: { defaultSelectedKeys: SELECTED }, disabled: { disabled: true }, invalid: { invalid: true }, open: {}, empty: { items: [] } },
    scenarios: { 'open-minimal': { showSearch: false, showFooter: false } },
    stateTarget: '.muxui-multi-select__trigger',
    // The library turns search or the footer off only in the open state, one at a time.
    exclude: (variant) => {
      const off = [variant.axes.search, variant.axes.footer].filter((value) => value === 'false').length;
      return off === 2 || (off === 1 && variant.state !== 'open');
    },
    fixture: {
      label: 'Label',
      description: 'Description',
      errorMessage: 'Error',
      placeholder: 'Placeholder',
      items: [{ id: 'one', label: 'Option 1' }, { id: 'two', label: 'Option 2' }, { id: 'three', label: 'Option 3' }],
    },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Placeholder', type: 'TEXT', part: 'value-text' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-multi-select', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      ...framedText('label', 'root', '.muxui-multi-select__label'),
      { id: 'trigger', parent: 'root', name: 'muxui-multi-select__trigger', node: 'FRAME', selector: '.muxui-multi-select__trigger', bind: ['fill', 'overlay', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'trigger-inner', parent: 'trigger', name: 'muxui-multi-select__trigger-inner', node: 'FRAME', selector: '.muxui-multi-select__trigger-inner', bind: ['padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true } },
      ...framedText('value', 'trigger-inner', '.muxui-multi-select__value'),
      // The chevron inside is a Foundations helper, which the generator does not plan.
      { id: 'icon', parent: 'trigger-inner', name: 'muxui-multi-select__icon', node: 'FRAME', selector: '.muxui-multi-select__icon', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
      { id: 'focus-outline', parent: 'trigger', name: 'Focus outline', node: 'FRAME', selector: '.muxui-multi-select__trigger', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      // The error replaces the description while invalid.
      ...framedText('description', 'root', '.muxui-multi-select__description', { when: (variant) => !isInvalid(variant) }),
      ...framedText('error', 'root', '.muxui-multi-select__error', { when: isInvalid }),
    ],
    preview: ['size=md,state=default,search=true,footer=true', 'size=md,state=selected,search=true,footer=true', 'size=md,state=invalid,search=true,footer=true', 'size=md,state=disabled,search=true,footer=true'],
    notes: [
      'The trigger shows the placeholder, or the selected count once options are selected; its chevron is a Foundations helper, left out.',
      'The open popup (search, options, footer) is not drawn: no prop opens it for a fixture, so the open states render the closed field.',
      'The error replaces the description while the field is invalid, as React renders one supporting text.',
      'The field fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
