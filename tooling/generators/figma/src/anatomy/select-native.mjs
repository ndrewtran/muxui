import { framedText } from './shared/common.mjs';
import { controlParts, stateIs } from './shared/fields.mjs';

const isInvalid = stateIs('invalid');
// NativeSize 3 or Multiple renders a list box, which the library shows at md in four states.
const isList = (variant) => variant.axes.nativesize === '3' || variant.axes.multiple === 'true';
const LIST_STATES = new Set(['idle', 'focus-visible', 'disabled', 'invalid']);
const isSelected = (variant) => variant.state === 'selected';
const [select, , value, outline] = controlParts('select', 'root', '.muxui-select-native', { filled: isSelected });
// A select has no placeholder pseudo-element: the empty option's text is the select's own.
const placeholder = { ...value, id: 'placeholder', when: (variant) => !isSelected(variant) };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'select-native',
  components: [{
    name: 'SelectNative',
    component: 'SelectNative',
    // `size` takes a visual size or a native list size, so the axes are record axes.
    axes: [
      { name: 'Size', values: { sm: { size: 'sm' }, md: { size: 'md' }, lg: { size: 'lg' } }, default: 'md' },
      // An integer-like key sorts first in a JavaScript object, so 3 leads the values.
      { name: 'NativeSize', values: { 'browser-default': {}, 3: { size: 3 } }, order: ['browser-default', '3'], default: 'browser-default' },
      { name: 'Multiple', values: { false: {}, true: { multiple: true } } },
    ],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'selected', 'disabled', 'invalid', 'idle'],
    // The error message renders, and makes the field invalid, only while invalid.
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, errorMessage: 'Error' } },
    scenarios: { selected: { defaultValue: 'value' }, idle: {} },
    stateTarget: '.muxui-select-native',
    exclude: (variant) => (isList(variant) ? variant.axes.size !== 'md' || !LIST_STATES.has(variant.state) : variant.state === 'idle'),
    fixture: {
      label: 'Label',
      description: 'Description',
      children: [{ $h: 'option', value: '', children: 'Placeholder' }, { $h: 'option', value: 'value', children: 'Value' }],
    },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
      { name: 'Value', type: 'TEXT', part: 'value' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-select-native__field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      ...framedText('label', 'root', '.muxui-select-native__label'),
      // The native select shows its selected option's text.
      select,
      placeholder,
      value,
      outline,
      ...framedText('description', 'root', '.muxui-select-native__description'),
      ...framedText('error', 'root', '.muxui-select-native__error', { when: isInvalid }),
    ],
    preview: ['size=md,nativesize=browser-default,multiple=false,state=default', 'size=md,nativesize=browser-default,multiple=false,state=selected', 'size=md,nativesize=browser-default,multiple=false,state=invalid', 'size=md,nativesize=3,multiple=true,state=idle'],
    notes: [
      'SelectNative renders a native select: its text is the selected option, Placeholder while the empty option is selected.',
      'The browser draws the dropdown indicator; the library draws it as a Foundations helper, which the generator does not plan.',
      'NativeSize 3 and Multiple render a list box, which the library shows only at md, in the idle, focus-visible, disabled and invalid states.',
      'The field fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
