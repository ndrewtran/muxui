const STANDARD = ['harbour', 'lagoon', 'blueprint', 'violet-dusk', 'wildflower', 'terracotta', 'amber-grove', 'fern'].map((name) => `standard-${name}`);
const MONOCHROME = ['antique', 'forest', 'mauve', 'mountain-meadow', 'rosewater', 'teal', 'sienna'].map((name) => `monochrome-${name}`);
const PRESETS = [...STANDARD, ...MONOCHROME];
// The library's order of Selected theme values.
const THEMES = [STANDARD[0], 'none', 'random', ...PRESETS.slice(1)];
const presets = '.muxui-theme-picker > .muxui-theme-picker__presets';
const random = '.muxui-theme-picker > .muxui-theme-picker__random';
const option = (index) => `${presets} > .muxui-theme-picker__option:nth-child(${index})`;
const SWATCH_BIND = ['fill', 'stroke', 'radius', 'size'];
const OPTION_BIND = ['fill', 'radius', 'padding', 'gap'];

/** One option: its frame, its round swatch and its name. */
function optionParts(id, parent, at, { swatchChildren = [] } = {}) {
  return [
    { id, parent, name: at === random ? 'muxui-theme-picker__random' : 'muxui-theme-picker__option', node: 'FRAME', selector: at, bind: OPTION_BIND, layout: { direction: 'VERTICAL', align: 'CENTER' } },
    { id: `${id}-swatch`, parent: id, name: 'muxui-theme-picker__swatch', node: 'FRAME', selector: `${at} .muxui-theme-picker__swatch`, bind: SWATCH_BIND, layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
    ...swatchChildren.map((part) => ({ ...part, parent: `${id}-swatch` })),
    { id: `${id}-name`, parent: id, name: 'muxui-theme-picker__name', node: 'FRAME', selector: `${at} .muxui-theme-picker__name`, bind: [], layout: { direction: 'HORIZONTAL' } },
    { id: `${id}-name-text`, parent: `${id}-name`, node: 'TEXT', selector: `${at} .muxui-theme-picker__name`, bind: ['text'] },
  ];
}

/** A group of presets: the library's slot and grid around options `from` to `from + count - 1`; React renders them in one radio group. */
function presetGroup(id, name, from, count) {
  return [
    { id, parent: 'root', name, node: 'FRAME', selector: presets, bind: [], layout: { direction: 'VERTICAL' } },
    { id: `${id}-grid`, parent: id, name: 'muxui-theme-picker__grid', node: 'FRAME', selector: presets, bind: ['gap'], layout: { direction: 'HORIZONTAL' } },
    ...Array.from({ length: count }, (_, offset) => optionParts(`${id}-${offset + 1}`, `${id}-grid`, option(from + offset))).flat(),
  ];
}

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'theme-picker',
  components: [{
    name: 'ThemePicker',
    component: 'ThemePicker',
    axes: [
      // No theme is React's default.
      { name: 'Selected theme', values: Object.fromEntries(THEMES.map((theme) => [theme, PRESETS.includes(theme) ? { defaultValue: theme } : {}])), default: 'none' },
      // Random starts off in React.
      { name: 'Random', values: { true: { defaultRandom: true }, false: {} }, default: 'false' },
    ],
    // The library's default variant has no selection.
    rest: 'empty',
    states: ['selected', 'empty', 'random', 'hovered', 'focus-visible', 'disabled'],
    // The library lists State first.
    statePosition: 0,
    semantics: { selected: {}, disabled: { disabled: true } },
    scenarios: { random: {} },
    // A selected state shows a preset, the random state the random theme, and the others no theme; only those without a theme vary Random.
    exclude: (variant) => {
      const theme = variant.axes['selected-theme'];
      if (variant.state === 'selected') return !PRESETS.includes(theme) || variant.axes.random === 'true';
      if (variant.state === 'random') return theme !== 'random' || variant.axes.random !== 'true';
      return theme !== 'none';
    },
    // The first preset carries the interaction state.
    stateTarget: option(1),
    fixture: { onChange: '$noop', onRandomChange: '$noop' },
    properties: [
      { name: 'Show random theme', type: 'BOOLEAN', part: 'random', default: true },
      { name: 'Random icon', type: 'INSTANCE_SWAP', part: 'random-icon', default: 'lucide/shuffle' },
      { name: 'Random label', type: 'TEXT', part: 'random-name-text' },
      { name: 'Standard themes', type: 'SLOT', part: 'standard' },
      { name: 'Monochrome themes', type: 'SLOT', part: 'monochrome' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-theme-picker', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      // React renders the Random toggle after the presets; the library draws it first.
      ...optionParts('random', 'root', random, {
        swatchChildren: [{ id: 'random-icon', name: 'muxui-theme-picker__random-icon', node: 'INSTANCE', of: 'lucide/shuffle', selector: `${random} svg`, bind: ['size', 'text'] }],
      }),
      ...presetGroup('standard', 'Standard themes', 1, STANDARD.length),
      ...presetGroup('monochrome', 'Monochrome themes', STANDARD.length + 1, MONOCHROME.length),
    ],
    preview: ['state=empty,selected-theme=none,random=false', 'state=selected,selected-theme=standard-harbour,random=false', 'state=random,selected-theme=random,random=true', 'state=disabled,selected-theme=none,random=false'],
    notes: [
      'The fixture shows the Random toggle (onRandomChange); the library draws it first and the presets in Standard and Monochrome slots, which React renders as one radio group.',
      'Selected theme picks a preset through defaultValue; Random turns the toggle on through defaultRandom.',
      'Each preset swatch paints the preset\'s action colour from inline custom properties.',
      'The picker fills its container; the component takes the library\'s 320px preview width.',
    ],
  }],
};
