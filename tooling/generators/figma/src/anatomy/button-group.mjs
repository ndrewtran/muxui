import { actionSlot } from './shared/composites.mjs';

const group = '.muxui-button-group';
const primary = actionSlot({ id: 'primary', parent: 'root', name: 'Primary action', selector: `${group} > .muxui-button:nth-child(1)`, of: 'button/Button', iconColour: 'Primary' });
const secondary = actionSlot({ id: 'secondary', parent: 'root', name: 'Secondary action', selector: `${group} > .muxui-button:nth-child(2)`, of: 'button/Button', iconColour: 'Neutral' });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'button-group',
  components: [{
    name: 'ButtonGroup',
    component: 'ButtonGroup',
    axes: [
      { prop: 'orientation', values: ['horizontal', 'vertical'] },
      { name: 'Attached', values: { false: {}, true: { attached: true } } },
    ],
    rest: 'idle',
    states: ['idle', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: group,
    fixture: {
      'aria-label': 'Actions',
      children: [{ $h: 'Button', variant: 'primary', children: 'Primary' }, { $h: 'Button', variant: 'neutral', children: 'Secondary' }],
    },
    properties: [primary.property, secondary.property],
    parts: [
      { id: 'root', node: 'FRAME', selector: group, bind: ['gap'], layout: { direction: (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL') } },
      ...primary.parts,
      ...secondary.parts,
    ],
    preview: ['orientation=horizontal,attached=false,state=idle', 'orientation=horizontal,attached=true,state=idle', 'orientation=vertical,attached=false,state=idle'],
    notes: [
      'Each button sits in a slot named after its role, as the library draws it; the slot takes the button\'s corners and height.',
      'The primary action is a Button in the Primary icon colour mode, the secondary one in Neutral, as in the library.',
      'Disabled marks the group; its buttons keep their own disabled state, as the component prop does.',
    ],
  }],
};
