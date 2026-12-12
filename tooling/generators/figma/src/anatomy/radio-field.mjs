import { framedText } from './shared/common.mjs';
import { CHOICE_FIELD_STATES, choiceFieldProperties, isInvalid } from './shared/simple-controls.mjs';

const field = (error) => ({
  $h: 'RadioField.Root',
  value: 'option',
  children: [
    { $h: 'RadioField.Button', children: [{ $h: 'RadioField.Indicator', children: { $h: 'RadioField.Dot' } }, 'Label'] },
    { $h: 'RadioField.Description', children: 'Description' },
    ...(error ? [{ $h: 'RadioField.Error', children: 'Error' }] : []),
  ],
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'radio-field',
  components: [{
    name: 'RadioField',
    // A RadioField lives in a RadioGroup, which owns its selection, size, disabled and invalid state.
    component: 'RadioGroup',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'], default: 'md' },
      { name: 'Selected', values: { true: { defaultValue: 'option' }, false: {} }, default: 'false' },
    ],
    rest: 'idle',
    states: CHOICE_FIELD_STATES,
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, children: field(true) } },
    stateTarget: '.muxui-radio-field__button',
    fixture: { 'aria-label': 'Options', children: field(false) },
    properties: choiceFieldProperties(),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-radio-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
      { id: 'button', parent: 'root', name: 'muxui-radio-field__button', node: 'FRAME', selector: '.muxui-radio-field__button', bind: ['padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      {
        id: 'indicator', parent: 'button', name: 'muxui-radio-field__indicator', node: 'FRAME', selector: '.muxui-radio-field__indicator',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
      },
      { id: 'dot', parent: 'indicator', name: 'muxui-radio-field__dot', node: 'FRAME', selector: '.muxui-radio-field__dot', bind: ['fill', 'radius', 'size', 'transform'], when: (variant) => variant.axes.selected === 'true' },
      { id: 'label', parent: 'button', node: 'TEXT', selector: '.muxui-radio-field__button', bind: ['text'] },
      ...framedText('description', 'root', '.muxui-radio-field__description'),
      ...framedText('error', 'root', '.muxui-radio-field__error', { when: isInvalid }),
    ],
    preview: ['size=md,selected=false,state=idle', 'size=md,selected=true,state=idle', 'size=md,selected=false,state=hovered', 'size=md,selected=false,state=focus-visible', 'size=md,selected=false,state=disabled', 'size=md,selected=false,state=invalid'],
    notes: [
      'The fixture renders the RadioField inside a RadioGroup, which owns its selection; the group itself is not part of the component.',
      'The dot shows only when the field is selected.',
    ],
  }],
};
