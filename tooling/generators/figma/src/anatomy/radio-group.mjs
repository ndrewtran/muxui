import { framedText } from './shared/common.mjs';
import { choiceGroupParts, isInvalid, labelProperties } from './shared/composites.mjs';

const radio = (index) => `.muxui-radio-group > .muxui-radio-group__radio:nth-child(${index})`;
// The library draws each radio as a slot holding its indicator and text, not as a nested instance.
const radioParts = (id, index) => [
  { id, parent: 'group', name: index === 1 ? 'First radio' : 'Second radio', node: 'FRAME', selector: radio(index), bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
  { id: `${id}-indicator`, parent: id, name: 'muxui-radio-group__indicator', node: 'FRAME', selector: `${radio(index)} .muxui-radio-group__indicator`, bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
  { id: `${id}-text`, parent: id, node: 'TEXT', selector: radio(index), bind: ['text'] },
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'radio-group',
  components: [{
    name: 'RadioGroup',
    component: 'RadioGroup',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'] },
      { prop: 'orientation', values: ['vertical', 'horizontal'] },
      { name: 'Value', values: { none: {}, selected: { defaultValue: 'first' } } },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'hovered']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    // The first radio carries the interaction state.
    stateTarget: radio(1),
    fixture: { label: 'Label', errorMessage: 'Error', options: [{ value: 'first', label: 'First' }, { value: 'second', label: 'Second' }] },
    properties: [
      ...labelProperties(),
      { name: 'First radio', type: 'SLOT', part: 'first' },
      { name: 'Second radio', type: 'SLOT', part: 'second' },
      { name: 'Error', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      ...choiceGroupParts({ field: '.muxui-radio-group__field', group: '.muxui-radio-group' }),
      ...radioParts('first', 1),
      ...radioParts('second', 2),
      ...framedText('error', 'group', '.muxui-radio-group__error', { when: isInvalid }),
    ],
    preview: ['size=md,orientation=vertical,value=none,state=idle', 'size=md,orientation=vertical,value=selected,state=idle', 'size=md,orientation=vertical,value=none,state=invalid', 'size=md,orientation=horizontal,value=selected,state=idle'],
    notes: [
      'Each radio is a slot holding its indicator and label text, as the library draws it.',
      'The first radio carries the interaction state; Selected selects it.',
      'The error text renders only while the group is invalid.',
    ],
  }],
};
