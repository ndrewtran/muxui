import { framedText } from './shared/common.mjs';
import { actionSlot, choiceGroupParts, isInvalid, labelProperties } from './shared/composites.mjs';

// framedText names the frame after its whole selector; the library names it after the class.
const named = ([frame, text], name) => [{ ...frame, name }, text];
const choice = (index) => `.muxui-checkbox-group > .muxui-checkbox:nth-child(${index})`;
const first = actionSlot({ id: 'first', parent: 'group', name: 'First choice', selector: choice(1), of: 'checkbox/Checkbox', bind: ['size'] });
const second = actionSlot({ id: 'second', parent: 'group', name: 'Second choice', selector: choice(2), of: 'checkbox/Checkbox', bind: ['size'] });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'checkbox-group',
  components: [{
    name: 'CheckboxGroup',
    component: 'CheckboxGroup',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'] },
      { prop: 'orientation', values: ['vertical', 'horizontal'] },
      { name: 'Value', values: { none: {}, one: { defaultValue: ['first'] }, multiple: { defaultValue: ['first', 'second'] } } },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'hovered']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    // The first checkbox carries the interaction state.
    stateTarget: choice(1),
    fixture: {
      label: 'Label',
      description: 'Description',
      errorMessage: 'Error',
      children: [{ $h: 'Checkbox', value: 'first', children: 'First' }, { $h: 'Checkbox', value: 'second', children: 'Second' }],
    },
    properties: [
      ...labelProperties(),
      first.property,
      second.property,
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      ...choiceGroupParts({ field: '.muxui-checkbox-group__field', group: '.muxui-checkbox-group' }),
      ...first.parts,
      ...second.parts,
      ...named(framedText('description', 'group', '.muxui-checkbox-group > .muxui-field-description'), 'muxui-field-description'),
      ...named(framedText('error', 'group', '.muxui-checkbox-group > .muxui-field-error', { when: isInvalid }), 'muxui-field-error'),
    ],
    preview: ['size=md,orientation=vertical,value=none,state=idle', 'size=md,orientation=vertical,value=one,state=idle', 'size=md,orientation=vertical,value=none,state=invalid', 'size=md,orientation=horizontal,value=multiple,state=idle'],
    notes: [
      'Each choice is a slot holding a Checkbox instance, as the library draws it; the slot takes the checkbox\'s height.',
      'The first checkbox carries the interaction state.',
      'The description sits inside the group, after the choices, as React renders it; the error text renders only while the group is invalid.',
    ],
  }],
};
