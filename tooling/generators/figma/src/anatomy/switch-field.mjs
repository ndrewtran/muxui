import { framedText } from './shared/common.mjs';
import { CHOICE_FIELD_STATES, choiceFieldProperties, isInvalid } from './shared/simple-controls.mjs';

const children = (error) => [
  { $h: 'SwitchField.Button', children: [{ $h: 'SwitchField.Thumb' }, 'Label'] },
  { $h: 'SwitchField.Description', children: 'Description' },
  ...(error ? [{ $h: 'SwitchField.Error', children: 'Error' }] : []),
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'switch-field',
  components: [{
    name: 'SwitchField',
    component: 'SwitchField.Root',
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }, { name: 'Checked', values: { false: {}, true: { defaultChecked: true } } }],
    rest: 'idle',
    states: [...CHOICE_FIELD_STATES, 'pressed'],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true, children: children(true) } },
    partEffects: { pressed: [{ part: 'thumb', attributes: ['data-muxui-motion-pressed'] }] },
    stateTarget: '.muxui-switch-field__button',
    fixture: { children: children(false) },
    properties: choiceFieldProperties(),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-switch-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      {
        id: 'button', parent: 'root', name: 'muxui-switch', node: 'FRAME', selector: '.muxui-switch-field__button', bind: ['padding', 'gap', 'size'],
        layout: {
          direction: 'HORIZONTAL',
          align: 'CENTER',
          expressionTokens: { itemSpacing: 'semantic.layout.inset-tiny', from: 'padding-left' },
          ignore: { paddingLeft: 'CSS reserves the absolutely positioned track in the start padding; Figma lays the track out as a child.' },
        },
      },
      {
        id: 'track', parent: 'button', name: '::before', node: 'FRAME', selector: '.muxui-switch-field__button', pseudo: 'before',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: (variant) => (variant.axes.checked === 'true' ? 'MAX' : 'MIN'), paddingFrom: { part: 'thumb', longhand: 'left' } },
      },
      { id: 'thumb', parent: 'track', name: 'muxui-switch__indicator', node: 'FRAME', selector: '.muxui-switch-field__thumb', bind: ['fill', 'radius', 'size', 'shadow', 'inset', 'transform'] },
      { id: 'label', parent: 'button', node: 'TEXT', selector: '.muxui-switch-field__button', bind: ['text'] },
      ...framedText('description', 'root', '.muxui-switch-field__description'),
      ...framedText('error', 'root', '.muxui-switch-field__error', { when: isInvalid }),
    ],
    preview: ['size=md,checked=false,state=idle', 'size=md,checked=true,state=idle', 'size=md,checked=false,state=hovered', 'size=md,checked=false,state=focus-visible', 'size=md,checked=false,state=disabled', 'size=md,checked=false,state=invalid'],
    notes: [
      'The button is a Switch: the track is its ::before pseudo-element, drawn as a frame holding the thumb, as the Switch record draws it.',
      'The root fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
