import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'checkbox',
  components: [{
    name: 'Checkbox',
    component: 'Checkbox',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'] },
      { name: 'Value', values: { unchecked: {}, checked: { defaultChecked: true }, indeterminate: { indeterminate: true } } },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'hovered']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    stateTarget: '.muxui-checkbox',
    fixture: { children: 'Label' },
    properties: [{ name: 'Label', type: 'TEXT', part: 'label' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: partSelector('checkbox', 'root'), bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      {
        id: 'indicator',
        parent: 'root',
        node: 'FRAME',
        selector: partSelector('checkbox', 'indicator'),
        bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
      },
      {
        id: 'glyph',
        parent: 'indicator',
        node: 'INSTANCE',
        selector: '.muxui-checkbox__indicator svg',
        bind: ['size', 'text'],
        of: (variant) => (variant.axes.value === 'indeterminate' ? 'lucide/minus' : 'lucide/check'),
        when: (variant) => variant.axes.value !== 'unchecked',
      },
      { id: 'label', parent: 'root', node: 'TEXT', selector: partSelector('checkbox', 'label'), bind: ['text'] },
    ],
    preview: [
      'size=md,value=unchecked,state=idle',
      'size=md,value=unchecked,state=hovered',
      'size=md,value=unchecked,state=focus-visible',
      'size=md,value=checked,state=idle',
      'size=md,value=checked,state=hovered',
      'size=md,value=indeterminate,state=idle',
      'size=md,value=unchecked,state=disabled',
      'size=md,value=checked,state=disabled',
      'size=md,value=unchecked,state=invalid',
    ],
    notes: [
      'The unchecked glyph is CSS-hidden, so unchecked variants omit the icon instance.',
      'Invalid is a state at rest and, compounded, under hover.',
    ],
  }],
};
