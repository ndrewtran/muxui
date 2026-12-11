const isIndeterminate = (variant) => variant.axes.state === 'indeterminate';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'progress-circle',
  components: [{
    name: 'ProgressCircle',
    component: 'ProgressCircle.Root',
    axes: [
      { prop: 'size', values: ['sm', 'md', 'lg'] },
      // The library's State is the value, not an interaction: no value is indeterminate.
      { name: 'State', values: { indeterminate: {}, zero: { value: 0 }, partial: { value: 40 }, complete: { value: 100 } } },
    ],
    fixture: { children: [{ $h: 'ProgressCircle.Track' }, { $h: 'ProgressCircle.Label', children: 'Label' }, { $h: 'ProgressCircle.Value' }] },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show value', type: 'BOOLEAN', part: 'value', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-progress-circle', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', align: 'CENTER' } },
      { id: 'label', parent: 'root', name: 'muxui-progress-circle__label', node: 'FRAME', selector: '.muxui-progress-circle__label', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'label-text', parent: 'label', node: 'TEXT', selector: '.muxui-progress-circle__label', bind: ['text'] },
      // The value text renders only once there is a value.
      { id: 'value', parent: 'root', name: 'muxui-progress-circle__value', node: 'FRAME', selector: '.muxui-progress-circle__value', bind: [], layout: { direction: 'HORIZONTAL' }, when: (variant) => !isIndeterminate(variant) },
      { id: 'value-text', parent: 'value', node: 'TEXT', selector: '.muxui-progress-circle__value', bind: ['text'], when: (variant) => !isIndeterminate(variant) },
    ],
    preview: ['size=md,state=indeterminate', 'size=md,state=zero', 'size=md,state=partial', 'size=md,state=complete'],
    notes: ['The circle is a Foundations helper in the library, which the generator does not plan yet; the record draws the label and value only.'],
  }],
};
