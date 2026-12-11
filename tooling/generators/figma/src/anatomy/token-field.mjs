import { framedText } from './shared/common.mjs';
import { fieldTexts } from './shared/fields.mjs';

const TOKENS = ['Token 1', 'Token 2'];
// The states that set tokens show two; the interactions on their own show the empty field.
const isEmpty = (variant) => !(variant.props.defaultValue?.length > 0);
// React Aria wraps each token in a classless span.
const token = (index) => `.muxui-token-field__input > span:nth-child(${index}) > .muxui-token-field__token`;
const tokenParts = (index) => [
  { id: `token-${index}`, parent: 'input', name: 'muxui-token-field__token', node: 'FRAME', selector: token(index), bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'margin', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: (variant) => !isEmpty(variant) },
  { id: `token-${index}-text`, parent: `token-${index}`, node: 'TEXT', selector: token(index), bind: ['text'], when: (variant) => !isEmpty(variant) },
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'token-field',
  components: [{
    name: 'TokenField',
    component: 'TokenField',
    axes: [],
    rest: 'empty',
    states: ['empty', 'idle', 'hovered', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true, defaultValue: TOKENS } },
    scenarios: { idle: { defaultValue: TOKENS } },
    stateTarget: '.muxui-token-field',
    fixture: { label: 'Label', placeholder: 'Placeholder' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Token content', type: 'SLOT', part: 'input' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder-text' },
    ],
    parts: [
      // The field is one wrapping row: the label, the token input and, while empty, the placeholder.
      { id: 'root', node: 'FRAME', selector: '.muxui-token-field', bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', previewWidth: 400 } },
      ...fieldTexts('root').label,
      // The token input is empty while the field is, and the library draws it only with tokens.
      { id: 'input', parent: 'root', name: 'Token content', node: 'FRAME', selector: '.muxui-token-field__input', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: (variant) => !isEmpty(variant) },
      ...tokenParts(1),
      ...tokenParts(2),
      ...framedText('placeholder', 'root', '.muxui-token-field__placeholder', { when: isEmpty }),
      { id: 'focus-outline', parent: 'root', name: 'Focus outline', node: 'FRAME', selector: '.muxui-token-field', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
    ],
    preview: ['state=empty', 'state=idle', 'state=focus-visible', 'state=disabled'],
    notes: [
      'TokenField is one wrapping row: the label, the token input (the Token content slot) and, while empty, the placeholder. Hovered and focus-visible add no props, so they show the empty field.',
      'The field draws its box with an inset outline; the record draws it as a Focus outline frame over the field, as the library does.',
      'The field fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
