import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'switch',
  components: [{
    name: 'Switch',
    component: 'Switch',
    axes: ['size', { name: 'Selected', values: { off: {}, on: { defaultSelected: true } } }],
    rest: 'rest',
    states: ['rest', 'hovered', 'pressed', 'focus-visible', 'disabled', 'invalid'],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    stateTarget: '.muxui-switch',
    fixture: { label: 'Label' },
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
          justify: (variant) => (variant.axes.selected === 'on' ? 'MAX' : 'MIN'),
          paddingFrom: { part: 'thumb', longhand: 'left' },
        },
      },
      { id: 'thumb', parent: 'track', node: 'FRAME', selector: partSelector('switch', 'indicator'), bind: ['fill', 'radius', 'size', 'shadow', 'inset'] },
      { id: 'label', parent: 'root', node: 'TEXT', selector: partSelector('switch', 'label'), bind: ['text'] },
    ],
    preview: [
      'size=md,selected=off,state=rest',
      'size=md,selected=off,state=hovered',
      'size=md,selected=on,state=rest',
      'size=md,selected=on,state=hovered',
      'size=md,selected=off,state=focus-visible',
      'size=md,selected=off,state=disabled',
      'size=md,selected=on,state=disabled',
      'size=md,selected=off,state=invalid',
    ],
    notes: [
      'The track is the ::before pseudo-element; it becomes a real frame holding the thumb.',
      'The thumb travels by transform in CSS; Figma aligns it to the start (off) or end (on) of the track.',
      'Track and thumb sizes are component-local CSS literals, not tokens.',
    ],
  }],
};
