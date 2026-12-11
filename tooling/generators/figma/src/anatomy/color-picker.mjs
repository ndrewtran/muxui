import { COLOR_STATES, colorAreaParts, namedText, SAMPLE_COLOR } from './shared/overlays.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-picker',
  components: [{
    name: 'ColorPicker',
    component: 'ColorPicker',
    axes: [],
    rest: 'default',
    states: [...COLOR_STATES],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-color-area__thumb',
    // ColorPicker draws nothing of its own: the library's sample composes an area beside a hex field.
    fixture: { 'aria-label': 'Color', defaultValue: SAMPLE_COLOR, children: [{ $h: 'ColorArea', 'aria-label': 'Saturation and brightness' }, { $h: 'ColorField', label: 'Hex' }] },
    properties: [
      { name: 'Show color field', type: 'BOOLEAN', part: 'field', default: true },
      { name: 'Color area', type: 'SLOT', part: 'area-slot' },
      { name: 'Color field', type: 'SLOT', part: 'field' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-color-picker', bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL' } },
      { id: 'area-slot', parent: 'root', name: 'Color area', node: 'FRAME', selector: '.muxui-color-area__field', bind: [], layout: { direction: 'VERTICAL' } },
      ...colorAreaParts('area', 'area-slot', 'muxui-color-area'),
      { id: 'field', parent: 'root', name: 'Color field', node: 'FRAME', selector: '.muxui-color-field', bind: ['gap'], layout: { direction: 'VERTICAL' } },
      ...namedText('field-label', 'field', '.muxui-color-field .muxui-field-label', 'muxui-field-label'),
      {
        id: 'input', parent: 'field', name: 'muxui-field-input', node: 'FRAME', selector: '.muxui-field-input',
        bind: ['fill', 'overlay', 'radius', 'padding', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true },
      },
      { id: 'value', parent: 'input', node: 'TEXT', selector: '.muxui-field-input', bind: ['text'] },
      { id: 'focus-outline', parent: 'input', name: 'Focus outline', node: 'FRAME', selector: '.muxui-field-input', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
    ],
    preview: ['state=default', 'state=focus-visible', 'state=disabled'],
    notes: [
      'ColorPicker renders no surface of its own; the fixture composes the library\'s sample, a ColorArea beside a hex ColorField, each in its slot.',
      'The field\'s input draws its border with an inset outline; the record draws it as a Focus outline frame over the input, as the library does.',
    ],
  }],
};
