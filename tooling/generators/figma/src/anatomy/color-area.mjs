import { framedText } from './shared/common.mjs';
import { COLOR_STATES, colorAreaParts, SAMPLE_COLOR } from './shared/overlays.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-area',
  components: [{
    name: 'ColorArea',
    component: 'ColorArea',
    axes: [],
    rest: 'default',
    states: [...COLOR_STATES],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-color-area__thumb',
    fixture: { label: 'Label', defaultValue: SAMPLE_COLOR },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Color area', type: 'SLOT', part: 'area' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-color-area__field', bind: ['size'], layout: { direction: 'VERTICAL' } },
      ...framedText('label', 'root', '.muxui-field-label'),
      ...colorAreaParts('area', 'root', 'Color area'),
    ],
    preview: ['state=default', 'state=focus-visible', 'state=disabled'],
    notes: [
      'The area is the Color area slot, as the library draws it; its hue fill and the gradients over it come from the value.',
      'The fixture takes the library\'s sample colour, so the area and thumb paint the same literal colours.',
      'The thumb\'s two native inputs are visually hidden and not drawn.',
      'CSS places the thumb at the value; the spec cannot place a child absolutely, so the area centres it.',
    ],
  }],
};
