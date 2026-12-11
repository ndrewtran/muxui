import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'switch',
  components: [{
    name: 'Switch',
    component: 'Switch',
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }, { name: 'Selected', values: { false: {}, true: { defaultSelected: true } } }],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'hovered'], 'pressed'],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    partEffects: { pressed: [{ part: 'thumb', attributes: ['data-muxui-motion-pressed'] }] },
    stateTarget: '.muxui-switch',
    fixture: { label: 'Label' },
    properties: [{ name: 'Label', type: 'TEXT', part: 'label' }],
    parts: [
      {
        id: 'root',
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
        parent: 'root',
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
      { id: 'thumb', parent: 'track', node: 'FRAME', selector: partSelector('switch', 'indicator'), bind: ['fill', 'radius', 'size', 'shadow', 'inset', 'transform'] },
      { id: 'label', parent: 'root', node: 'TEXT', selector: partSelector('switch', 'label'), bind: ['text'] },
    ],
    preview: [
      'size=md,selected=false,state=idle',
      'size=md,selected=false,state=hovered',
      'size=md,selected=true,state=idle',
      'size=md,selected=true,state=hovered',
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
      'The library also has Description and Error texts and a Show description boolean; they wait for those parts.',
    ],
  }],
};
