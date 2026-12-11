import { framedText } from './shared/common.mjs';
import { controlParts, SIZE_AXIS, stateIs } from './shared/fields.mjs';

const isInvalid = stateIs('invalid');
const isFilled = (variant) => variant.state === 'filled';
const children = (error) => [
  { $h: 'PaymentInput.Label', children: 'Label' },
  { $h: 'PaymentInput.Group', children: [{ $h: 'PaymentInput.Input', placeholder: 'Card number' }, { $h: 'PaymentInput.CardIcon' }] },
  { $h: 'PaymentInput.Description', children: 'Description' },
  ...(error ? [{ $h: 'PaymentInput.Error', children: 'Error' }] : []),
];
// The control's texts: the placeholder while empty, the number when filled, an incomplete number while invalid.
const [input, placeholder, value, outline] = controlParts('input', 'group', '.muxui-payment-input__input', {
  empty: (variant) => !isFilled(variant) && !isInvalid(variant),
  filled: isFilled,
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'payment-input',
  components: [{
    name: 'PaymentInput',
    component: 'PaymentInput.Root',
    axes: [SIZE_AXIS],
    rest: 'empty',
    states: ['empty', 'filled', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'focus-visible']],
    // The error text renders only while the field is invalid.
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, defaultValue: '4111 1111', children: children(true) } },
    scenarios: { filled: { defaultValue: '4111111111111111' } },
    stateTarget: '.muxui-payment-input__input',
    fixture: { children: children(false) },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Card number', type: 'TEXT', part: 'placeholder' },
      { name: 'Invalid card number', type: 'TEXT', part: 'invalid-value' },
      { name: 'Show card icon', type: 'BOOLEAN', part: 'card-icon', default: true },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Show error', type: 'BOOLEAN', part: 'error', default: true },
      { name: 'Error', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-payment-input', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...framedText('label', 'root', '.muxui-payment-input__label'),
      { id: 'group', parent: 'root', name: 'muxui-payment-input__group', node: 'FRAME', selector: '.muxui-payment-input__group', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      input,
      placeholder,
      value,
      { ...value, id: 'invalid-value', when: isInvalid },
      outline,
      // The card glyph inside is a Foundations helper, which the generator does not plan.
      { id: 'card-icon', parent: 'group', name: 'muxui-payment-input__card-icon', node: 'FRAME', selector: '.muxui-payment-input__card-icon', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
      ...framedText('description', 'root', '.muxui-payment-input__description'),
      ...framedText('error', 'root', '.muxui-payment-input__error', { when: isInvalid }),
    ],
    preview: ['size=md,state=empty', 'size=md,state=filled', 'size=md,state=focus-visible', 'size=md,state=invalid', 'size=md,state=disabled'],
    notes: [
      'PaymentInput is a compound: the fixture renders its label, the group with the input and card icon, the description and, while invalid, the error.',
      'The card icon sits over the input\'s end in CSS (absolutely placed); the record draws it after the input in the group\'s row. Its glyph is a Foundations helper, left out.',
      'The field fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
