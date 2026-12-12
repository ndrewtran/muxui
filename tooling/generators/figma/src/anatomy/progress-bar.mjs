import { valueHeader, valueTrack } from './shared/simple-controls.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'progress-bar',
  components: [{
    name: 'ProgressBar',
    component: 'ProgressBar',
    // The library's State is the value, not an interaction: an omitted value is indeterminate.
    axes: [{ name: 'State', values: { zero: { value: 0 }, progress: { value: 40 }, indeterminate: {}, complete: { value: 100 } }, default: 'indeterminate' }],
    fixture: { label: 'Label' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show value', type: 'BOOLEAN', part: 'value', default: true },
      { name: 'Loading label', type: 'TEXT', part: 'value-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-progress-bar', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...valueHeader('progress-bar'),
      ...valueTrack('progress-bar', (variant) => variant.axes.state === 'zero'),
    ],
    preview: ['state=indeterminate', 'state=zero', 'state=progress', 'state=complete'],
    notes: [
      'The header\'s bottom margin is drawn as a Margin frame, as the library draws it.',
      'At zero the fill has no width, so it is not drawn.',
      'The indeterminate fill travels by animation in CSS; Figma draws it at rest.',
      'The bar fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
