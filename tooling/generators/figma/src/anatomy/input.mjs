import { framedText } from './shared/common.mjs';
import { contentAxis, controlParts, FIELD_STATES, fieldProperties, isInvalid } from './shared/fields.mjs';

const children = (error) => [
  { $h: 'Input.Label', children: 'Label' },
  { $h: 'Input.Input', placeholder: 'Placeholder' },
  { $h: 'Input.Description', children: 'Description' },
  ...(error ? [{ $h: 'Input.Error', children: 'Error' }] : []),
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'input',
  components: [{
    name: 'Input',
    component: 'Input.Root',
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }, contentAxis({ defaultValue: 'Value' })],
    rest: 'idle',
    states: FIELD_STATES,
    // The error text renders only while the field is invalid.
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, children: children(true) } },
    stateTarget: '.muxui-input',
    fixture: { children: children(false) },
    properties: fieldProperties(),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-input__root', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...framedText('label', 'root', '.muxui-input__label'),
      ...controlParts('input', 'root', '.muxui-input'),
      ...framedText('description', 'root', '.muxui-input__description'),
      ...framedText('error', 'root', '.muxui-input__error', { when: isInvalid }),
    ],
    preview: ['size=md,content=empty,state=idle', 'size=md,content=filled,state=focused', 'size=md,content=filled,state=invalid', 'size=md,content=empty,state=disabled'],
    notes: [
      'Input is a compound: the fixture renders Input.Root with its label, input, description and, while invalid, error parts.',
      'The input draws its border with an inset outline; the library draws it as a Focus outline frame over the input, and so does the record.',
      'The root fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
