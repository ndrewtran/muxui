import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';
import { framedText } from './shared/common.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'checkbox',
  components: [{
    name: 'Checkbox',
    component: 'Checkbox',
    axes: [
      // Checkbox inherits its size from a group, so the catalog states no default; React renders md.
      { prop: 'size', values: ['sm', 'md', 'lg'], default: 'md' },
      { name: 'Value', values: { unchecked: {}, checked: { defaultChecked: true }, indeterminate: { indeterminate: true } } },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'hovered']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    stateTarget: '.muxui-checkbox',
    fixture: { children: 'Label' },
    properties: [{ name: 'Label', type: 'TEXT', part: 'label-text' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: partSelector('checkbox', 'root'), bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      {
        id: 'indicator',
        parent: 'root',
        name: 'muxui-checkbox__indicator',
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
      ...framedText('label', 'root', partSelector('checkbox', 'label')),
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
