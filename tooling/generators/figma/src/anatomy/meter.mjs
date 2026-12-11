import { valueHeader, valueTrack } from './shared/simple-controls.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'meter',
  components: [{
    name: 'Meter',
    component: 'Meter',
    axes: [{ name: 'Reading', values: { 0: { value: 0 }, 24: { value: 24 }, 72: { value: 72 }, 100: { value: 100 } } }],
    fixture: { label: 'Label' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show value', type: 'BOOLEAN', part: 'value', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-meter', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...valueHeader('meter'),
      ...valueTrack('meter', (variant) => variant.axes.reading === '0'),
    ],
    preview: ['reading=0', 'reading=24', 'reading=72', 'reading=100'],
    notes: [
      'The header\'s bottom margin is drawn as a Margin frame, as the library draws it.',
      'At a reading of 0 the fill has no width, so it is not drawn.',
      'The meter is 100% wide in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
