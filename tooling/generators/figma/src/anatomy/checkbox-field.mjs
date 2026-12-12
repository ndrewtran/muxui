import { framedText } from './shared/common.mjs';
import { CHOICE_FIELD_STATES, choiceFieldProperties, isInvalid } from './shared/simple-controls.mjs';

const children = (error) => [
  { $h: 'CheckboxField.Button', children: [{ $h: 'CheckboxField.Indicator' }, 'Label'] },
  { $h: 'CheckboxField.Description', children: 'Description' },
  ...(error ? [{ $h: 'CheckboxField.Error', children: 'Error' }] : []),
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'checkbox-field',
  components: [{
    name: 'CheckboxField',
    component: 'CheckboxField.Root',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'] },
      { name: 'Value', values: { unchecked: {}, checked: { defaultChecked: true }, indeterminate: { indeterminate: true } } },
    ],
    rest: 'idle',
    states: CHOICE_FIELD_STATES,
    // The error text renders only while the field is invalid.
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, children: children(true) } },
    stateTarget: '.muxui-checkbox-field__button',
    fixture: { children: children(false) },
    properties: choiceFieldProperties(),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-checkbox-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      { id: 'button', parent: 'root', name: 'muxui-checkbox-field__button', node: 'FRAME', selector: '.muxui-checkbox-field__button', bind: ['padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      {
        id: 'indicator', parent: 'button', name: 'muxui-checkbox-field__indicator', node: 'FRAME', selector: '.muxui-checkbox-field__indicator',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
      },
      {
        id: 'glyph', parent: 'indicator', node: 'INSTANCE', selector: '.muxui-checkbox-field__indicator svg', bind: ['size', 'text'],
        of: (variant) => (variant.axes.value === 'indeterminate' ? 'lucide/minus' : 'lucide/check'),
        when: (variant) => variant.axes.value !== 'unchecked',
      },
      { id: 'label', parent: 'button', node: 'TEXT', selector: '.muxui-checkbox-field__button', bind: ['text'] },
      ...framedText('description', 'root', '.muxui-checkbox-field__description'),
      ...framedText('error', 'root', '.muxui-checkbox-field__error', { when: isInvalid }),
    ],
    preview: ['size=md,value=unchecked,state=idle', 'size=md,value=checked,state=idle', 'size=md,value=indeterminate,state=idle', 'size=md,value=unchecked,state=focus-visible', 'size=md,value=unchecked,state=disabled', 'size=md,value=unchecked,state=invalid'],
    notes: [
      'CheckboxField is a compound: the fixture renders the root with its button (indicator and label), description and, while invalid, error parts.',
      'The unchecked glyph is not rendered, so unchecked variants omit the icon instance.',
      'The root fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
