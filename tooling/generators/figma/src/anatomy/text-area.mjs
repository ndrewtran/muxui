import { framedText } from './shared/common.mjs';
import { contentAxis, controlParts, FIELD_STATES, fieldProperties, isInvalid } from './shared/fields.mjs';

const children = (error) => [
  { $h: 'TextArea.Label', children: 'Label' },
  { $h: 'TextArea.TextArea', rows: 4, placeholder: 'Placeholder' },
  { $h: 'TextArea.Description', children: 'Description' },
  ...(error ? [{ $h: 'TextArea.Error', children: 'Error' }] : []),
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'text-area',
  components: [{
    name: 'TextArea',
    component: 'TextArea.Root',
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }, contentAxis({ defaultValue: 'Value' })],
    rest: 'idle',
    states: FIELD_STATES,
    // The error text renders only while the field is invalid.
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, children: children(true) } },
    stateTarget: '.muxui-text-area__textarea',
    fixture: { children: children(false) },
    properties: fieldProperties(),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-text-area', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...framedText('label', 'root', '.muxui-text-area__label'),
      ...controlParts('textarea', 'root', '.muxui-text-area__textarea'),
      ...framedText('description', 'root', '.muxui-text-area__description'),
      ...framedText('error', 'root', '.muxui-text-area__error', { when: isInvalid }),
    ],
    preview: ['size=md,content=empty,state=idle', 'size=md,content=filled,state=focused', 'size=md,content=filled,state=invalid', 'size=md,content=empty,state=disabled'],
    notes: [
      'TextArea is a compound: the fixture renders TextArea.Root with its label, textarea, description and, while invalid, error parts.',
      'The textarea draws its border with an inset outline; the library draws it as a Focus outline frame over it, and so does the record.',
      'The root fills its container in CSS; the component takes the library\'s 320px preview width.',
      'The textarea shows four rows, as the catalog examples do.',
    ],
  }],
};
