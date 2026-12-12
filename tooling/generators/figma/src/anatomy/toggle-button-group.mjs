import { actionSlot } from './shared/composites.mjs';

const group = '.muxui-toggle-button-group';
// Motion layers come before the buttons, so buttons are counted by type.
const toggle = (index) => `${group} > .muxui-toggle-button:nth-of-type(${index})`;
const first = actionSlot({ id: 'first', parent: 'root', name: 'First toggle', selector: toggle(1), of: 'toggle-button/ToggleButton', bind: ['size'] });
const second = actionSlot({ id: 'second', parent: 'root', name: 'Second toggle', selector: toggle(2), of: 'toggle-button/ToggleButton', bind: ['size'] });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'toggle-button-group',
  components: [{
    name: 'ToggleButtonGroup',
    component: 'ToggleButtonGroup',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'] },
      { prop: 'orientation', values: ['horizontal', 'vertical'] },
      {
        name: 'Selection',
        values: {
          'single-empty': {},
          'single-selected': { defaultSelectedIds: ['first'] },
          'multiple-selected': { selectionMode: 'multiple', defaultSelectedIds: ['first', 'second'] },
        },
      },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'disabled', 'pressed'],
    semantics: { disabled: { disabled: true } },
    // The first toggle carries the interaction state.
    stateTarget: toggle(1),
    fixture: {
      'aria-label': 'Options',
      children: [{ $h: 'ToggleButton', id: 'first', children: 'First' }, { $h: 'ToggleButton', id: 'second', children: 'Second' }],
    },
    properties: [first.property, second.property],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: group,
        bind: ['stroke', 'radius', 'gap'],
        layout: { direction: (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL'), align: 'CENTER' },
      },
      ...first.parts,
      ...second.parts,
    ],
    preview: ['size=md,orientation=horizontal,selection=single-empty,state=idle', 'size=md,orientation=horizontal,selection=single-selected,state=idle', 'size=md,orientation=vertical,selection=multiple-selected,state=idle'],
    notes: [
      'Each toggle sits in a slot named after its position, as the library draws it; the slot takes the toggle\'s height.',
      'The first toggle carries the interaction state; Disabled disables the whole group, as the component prop does.',
      'Single selection animates a shared indicator in React; Figma draws each toggle\'s own selected fill instead.',
    ],
  }],
};
