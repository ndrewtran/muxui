import { actionSlot } from './shared/composites.mjs';

const OPTIONS = [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'monitor']];
const picker = '.muxui-color-mode-picker';
const foreground = `${picker} > .muxui-toggle-button-group__motion-foreground`;
// Motion layers come before the buttons, so buttons are counted by type.
const button = (index) => `${picker} > .muxui-toggle-button:nth-of-type(${index})`;
const ICON_SIZE = [{ collection: 'Icon size', mode: 'Medium and large' }];

// Each option is a slot holding its ToggleButton and its Lucide icon, as the library draws it.
const options = OPTIONS.flatMap(([id, label, icon], offset) => {
  const slot = actionSlot({ id, parent: 'root', name: `${label} option`, selector: button(offset + 1), of: 'toggle-button/ToggleButton', bind: ['size'] });
  return [
    ...slot.parts,
    { id: `${id}-icon`, parent: id, name: 'muxui-color-mode-picker__icon', node: 'INSTANCE', of: `lucide/${icon}`, selector: `${button(offset + 1)} svg`, bind: ['size', 'text'], modes: ICON_SIZE },
  ];
});

// The single-selection motion layers: the sliding indicator and the foreground copy of each label. A disabled group has none.
const animated = (variant) => variant.state !== 'disabled';
const fontFrom = (selector) => Object.fromEntries(['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing'].map((longhand) => [longhand, selector]));
const labels = OPTIONS.flatMap(([id, , icon], offset) => {
  const copy = `${foreground} > .muxui-toggle-button:nth-of-type(${offset + 1})`;
  return [
    { id: `${id}-copy`, parent: 'foreground', name: 'muxui-toggle-button', node: 'FRAME', selector: copy, bind: ['gap', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, when: animated },
    { id: `${id}-copy-icon`, parent: `${id}-copy`, name: 'muxui-color-mode-picker__icon', node: 'INSTANCE', of: `lucide/${icon}`, selector: `${copy} svg`, bind: ['size', 'text'], modes: ICON_SIZE, when: animated },
    // The copy's colour is its own; its font is measured on the button it copies.
    { id: `${id}-label`, parent: `${id}-copy`, node: 'TEXT', selector: copy, bind: ['text'], measureFrom: () => fontFrom(button(offset + 1)), when: animated },
  ];
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-mode-picker',
  components: [{
    name: 'ColorModePicker',
    component: 'ColorModePicker',
    // System is React's default mode.
    axes: [{ name: 'Mode', values: Object.fromEntries(OPTIONS.map(([mode]) => [mode, { mode }])), default: 'system' }],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    // The first option carries the interaction state.
    stateTarget: button(1),
    // Not persisted: a persisted picker writes its mode to the document root, which measurement sets per mode.
    fixture: { persist: false, onModeChange: '$noop' },
    properties: [
      ...OPTIONS.map(([id, label]) => ({ name: `${label} option`, type: 'SLOT', part: id })),
      ...OPTIONS.map(([id, label]) => ({ name: `${label} label`, type: 'TEXT', part: `${id}-label` })),
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: picker, bind: ['stroke', 'radius', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      ...options,
      { id: 'indicator', parent: 'root', name: 'muxui-toggle-button-group__motion-indicator', node: 'FRAME', selector: `${picker} > .muxui-toggle-button-group__motion-indicator`, bind: ['fill', 'radius'], layout: { placement: 'fill' }, when: animated },
      { id: 'foreground', parent: 'root', name: 'muxui-toggle-button-group__motion-foreground', node: 'FRAME', selector: foreground, bind: [], layout: { direction: 'HORIZONTAL' }, when: animated },
      ...labels,
    ],
    preview: ['mode=system,state=default', 'mode=light,state=default', 'mode=dark,state=default', 'mode=system,state=hovered'],
    notes: [
      'A ToggleButtonGroup of three options: each is a slot holding its ToggleButton and its Lucide icon, as the library draws it.',
      'The selected option is painted by the motion layers: the indicator and a foreground copy of the labels, which carry the label texts.',
      'The fixture is not persisted, so the picker never writes the document\'s colour mode.',
    ],
  }],
};
