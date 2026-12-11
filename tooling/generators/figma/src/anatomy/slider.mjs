import { marginFrame } from './shared/common.mjs';
import { fieldTexts } from './shared/fields.mjs';

const isVertical = (variant) => variant.axes.orientation === 'vertical';
const direction = (variant) => (isVertical(variant) ? 'VERTICAL' : 'HORIZONTAL');

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'slider',
  components: [{
    name: 'Slider',
    component: 'Slider',
    axes: [{ prop: 'orientation', values: ['horizontal', 'vertical'] }, { name: 'Value', values: { 0: { defaultValue: 0 }, 60: { defaultValue: 60 }, 100: { defaultValue: 100 } } }],
    rest: 'idle',
    states: ['idle', 'focus-visible', 'dragging', 'disabled'],
    semantics: { disabled: { disabled: true } },
    // Dragging is a pointer gesture; the record sets the thumb's dragging attribute instead.
    scenarios: { dragging: {} },
    partEffects: { dragging: [{ part: 'thumb', attributes: ['data-muxui-state-dragging'] }] },
    stateTarget: '.muxui-slider__thumb',
    fixture: { label: 'Label' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show value', type: 'BOOLEAN', part: 'output', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-slider', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      marginFrame('header-margin', 'root', 'muxui-slider__header', '.muxui-slider__header'),
      { id: 'header', parent: 'header-margin', name: 'muxui-slider__header', node: 'FRAME', selector: '.muxui-slider__header', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'SPACE_BETWEEN' } },
      ...fieldTexts('header').label,
      { id: 'output', parent: 'header', name: 'muxui-slider__output', node: 'FRAME', selector: '.muxui-slider__output', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'output-text', parent: 'output', node: 'TEXT', selector: '.muxui-slider__output', bind: ['text'] },
      { id: 'control', parent: 'root', name: 'muxui-slider__control', node: 'FRAME', selector: '.muxui-slider__control', bind: ['size'], layout: { direction, align: 'CENTER' } },
      { id: 'track', parent: 'control', name: 'muxui-slider__track', node: 'FRAME', selector: '.muxui-slider__track', bind: ['fill', 'radius', 'size'], layout: { direction, align: 'CENTER' } },
      // At value 0 the fill has no length; the library leaves it out there.
      { id: 'fill', parent: 'track', name: 'muxui-slider__fill', node: 'FRAME', selector: '.muxui-slider__fill', bind: ['fill', 'radius', 'size'], when: (variant) => variant.axes.value !== '0' },
      { id: 'thumb', parent: 'track', name: 'muxui-slider__thumb', node: 'FRAME', selector: '.muxui-slider__thumb', bind: ['fill', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL' } },
      { id: 'thumb-visual', parent: 'thumb', name: 'muxui-slider__thumb-visual', node: 'FRAME', selector: '.muxui-slider__thumb-visual', bind: ['radius', 'size', 'transform'], layout: { direction: 'HORIZONTAL' } },
      { id: 'thumb-face', parent: 'thumb-visual', name: 'muxui-slider__thumb-face', node: 'FRAME', selector: '.muxui-slider__thumb-face', bind: ['fill', 'stroke', 'radius', 'shadow', 'transform'], layout: { placement: 'fill' } },
    ],
    preview: ['orientation=horizontal,value=60,state=idle', 'orientation=horizontal,value=60,state=focus-visible', 'orientation=horizontal,value=60,state=dragging', 'orientation=vertical,value=60,state=idle', 'orientation=horizontal,value=60,state=disabled'],
    notes: [
      'The header holds the label and the value output; the library wraps it in a Margin / muxui-slider__header frame.',
      'The fill and thumb sit absolutely in the track in CSS; the record draws them in the track\'s row, the fill only above value 0.',
      'Dragging sets the thumb\'s dragging attribute, as a pointer drag would.',
      'The slider fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
