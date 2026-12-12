import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';
import { framedText } from './shared/common.mjs';
import { CHOICE_FIELD_STATES, isInvalid } from './shared/simple-controls.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'switch',
  components: [{
    name: 'Switch',
    component: 'Switch',
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }, { name: 'Selected', values: { false: {}, true: { defaultSelected: true } } }],
    rest: 'idle',
    states: [...CHOICE_FIELD_STATES, 'pressed'],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    partEffects: { pressed: [{ part: 'thumb', attributes: ['data-muxui-motion-pressed'] }] },
    stateTarget: '.muxui-switch',
    // The error text renders only while the switch is invalid.
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error' },
    properties: [
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-switch-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      {
        id: 'button',
        parent: 'root',
        name: 'muxui-switch',
        node: 'FRAME',
        selector: partSelector('switch', 'root'),
        bind: ['padding', 'gap', 'size'],
        layout: {
          direction: 'HORIZONTAL',
          align: 'CENTER',
          expressionTokens: { itemSpacing: 'semantic.layout.inset-tiny', from: 'padding-left' },
          ignore: { paddingLeft: 'CSS reserves the absolutely positioned track in the start padding; Figma lays the track out as a child.' },
        },
      },
      {
        id: 'track',
        parent: 'button',
        name: '::before',
        node: 'FRAME',
        selector: partSelector('switch', 'root'),
        pseudo: 'before',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'],
        layout: {
          direction: 'HORIZONTAL',
          align: 'CENTER',
          justify: (variant) => (variant.axes.selected === 'true' ? 'MAX' : 'MIN'),
          paddingFrom: { part: 'thumb', longhand: 'left' },
        },
      },
      { id: 'thumb', parent: 'track', name: 'muxui-switch__indicator', node: 'FRAME', selector: partSelector('switch', 'indicator'), bind: ['fill', 'radius', 'size', 'shadow', 'inset', 'transform'] },
      ...framedText('label', 'button', partSelector('switch', 'label')),
      ...framedText('description', 'root', '.muxui-field-description'),
      ...framedText('error', 'root', '.muxui-field-error', { when: isInvalid }),
    ],
    preview: [
      'size=md,selected=false,state=idle',
      'size=md,selected=false,state=hovered',
      'size=md,selected=true,state=idle',
      'size=md,selected=true,state=hovered',
      'size=md,selected=false,state=pressed',
      'size=md,selected=false,state=focus-visible',
      'size=md,selected=false,state=disabled',
      'size=md,selected=true,state=disabled',
      'size=md,selected=false,state=invalid',
    ],
    notes: [
      'The track is the ::before pseudo-element; it becomes a real frame holding the thumb.',
      'The thumb travels by transform in CSS; Figma aligns it to the start (false) or end (true) of the track.',
      'Pressed squashes the thumb by scale around its centre; Figma draws the scaled size.',
      'Track and thumb sizes are component-local CSS literals, not tokens.',
      'The field fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
