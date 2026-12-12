import { controlParts, FIELD_STATES, fieldProperties, fieldTexts, SIZE_AXIS } from './shared/fields.mjs';

const isPassword = (variant) => variant.axes.content === 'password';
const texts = fieldTexts('root');

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'text-field',
  components: [{
    name: 'TextField',
    component: 'TextField',
    axes: [
      SIZE_AXIS,
      // A password field masks its value; the sample value is the mask, so the measured text is what the field shows.
      { name: 'Content', values: { empty: {}, filled: { defaultValue: 'Value' }, password: { type: 'password', defaultValue: '••••••••' } } },
    ],
    rest: 'idle',
    states: FIELD_STATES,
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    stateTarget: '.muxui-field-input',
    // The error text renders only while the field is invalid.
    fixture: { label: 'Label', description: 'Description', placeholder: 'Placeholder', errorMessage: 'Error' },
    properties: [...fieldProperties(), { name: 'Masked value', type: 'TEXT', part: 'masked' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-text-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...texts.label,
      ...controlParts('input', 'root', '.muxui-field-input'),
      { id: 'masked', parent: 'input', node: 'TEXT', selector: '.muxui-field-input', bind: ['text'], when: isPassword },
      ...texts.description,
      ...texts.error,
    ],
    preview: [
      'size=md,content=empty,state=idle',
      'size=md,content=empty,state=hovered',
      'size=md,content=filled,state=focused',
      'size=md,content=password,state=idle',
      'size=md,content=filled,state=invalid',
      'size=md,content=empty,state=disabled',
    ],
    notes: [
      'Content shows the placeholder (empty), the value (filled) or the masked value (password).',
      'The input draws its border with an inset outline; the library draws it as a Focus outline frame over the input, and so does the record.',
      'The field is 100% wide in CSS; the component takes the library\'s 320px preview width.',
      'Pressed does not apply to a text input.',
    ],
  }],
};
