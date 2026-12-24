import { actionSlot } from './shared/composites.mjs';

const colors = ['#4967d8', '#8b5cf6', '#e11d48', '#f59e0b', '#16a34a'];
const item = (index) => `.muxui-color-swatch-picker > .muxui-color-swatch-picker__item:nth-child(${index})`;
const swatches = colors.map((_, index) => actionSlot({
  id: `swatch-${index + 1}`,
  parent: 'root',
  name: `Swatch ${index + 1}`,
  selector: item(index + 1),
  of: 'color-swatch/ColorSwatch',
  bind: ['radius'],
}));
// The swatch instance is the item's ColorSwatch, inside the item that the slot measures.
for (const [index, swatch] of swatches.entries()) Object.assign(swatch.parts[1], { name: 'muxui-color-swatch', selector: `${item(index + 1)} > .muxui-color-swatch` });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-swatch-picker',
  components: [{
    name: 'ColorSwatchPicker',
    component: 'ColorSwatchPicker',
    axes: [],
    // The library's default variant has no selection.
    rest: 'empty',
    states: ['selected', 'empty', 'hovered', 'focus-visible', 'disabled'],
    semantics: { selected: { defaultValue: colors[0] }, disabled: { disabled: true } },
    stateTarget: item(1),
    fixture: { 'aria-label': 'Colour', items: colors.map((color, index) => ({ id: `swatch-${index + 1}`, color })) },
    properties: swatches.map(({ property }) => property),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-color-swatch-picker', bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', previewWidth: 200 } },
      ...swatches.flatMap(({ parts }) => parts),
    ],
    preview: ['state=empty', 'state=selected', 'state=hovered', 'state=focus-visible', 'state=disabled'],
    notes: [
      'Each swatch item is a Swatch slot holding a ColorSwatch instance, as the library draws it; the slot takes the item\'s corners.',
      'The first swatch carries the selection and the interaction state.',
      'React leads: each swatch is 24 px square with its border, while the ColorSwatch instance here stays 22 px until the library sync (#627).',
      'The picker wraps its swatches in CSS; the record draws one row at the library\'s 200px preview width.',
    ],
  }],
};
