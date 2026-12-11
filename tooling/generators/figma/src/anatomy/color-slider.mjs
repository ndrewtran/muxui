import { fieldTexts } from './shared/fields.mjs';

// The channels each colour space has, as React Aria accepts them.
const CHANNELS = { rgb: ['red', 'green', 'blue', 'alpha'], hsl: ['hue', 'saturation', 'lightness', 'alpha'], hsb: ['hue', 'saturation', 'brightness', 'alpha'] };
const direction = (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL');

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-slider',
  components: [{
    name: 'ColorSlider',
    component: 'ColorSlider',
    axes: [
      { prop: 'channel', values: ['red', 'green', 'blue', 'alpha', 'hue', 'saturation', 'lightness', 'brightness'] },
      { prop: 'colorSpace', name: 'ColorSpace', values: ['rgb', 'hsl', 'hsb'] },
      { prop: 'orientation', values: ['horizontal', 'vertical'] },
    ],
    rest: 'default',
    states: ['default', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-color-slider__thumb',
    exclude: (variant) => !CHANNELS[variant.axes.colorSpace].includes(variant.axes.channel),
    fixture: { label: 'Label', defaultValue: '#4967D8' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Track', type: 'SLOT', part: 'track' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-color-slider__field', bind: ['size'], layout: { direction: 'VERTICAL' } },
      // A grid of the label over the track; the record draws its row gap as the frame's gap.
      { id: 'slider', parent: 'root', name: 'muxui-color-slider', node: 'FRAME', selector: '.muxui-color-slider', bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
      ...fieldTexts('slider').label,
      { id: 'track', parent: 'slider', name: 'Track', node: 'FRAME', selector: '.muxui-color-slider__track', bind: ['fill', 'overlay', 'radius', 'size'], layout: { direction, align: 'CENTER' } },
      { id: 'thumb', parent: 'track', name: 'muxui-color-slider__thumb', node: 'FRAME', selector: '.muxui-color-slider__thumb', bind: ['stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL' } },
      { id: 'thumb-visual', parent: 'thumb', name: 'muxui-color-slider__thumb-visual', node: 'FRAME', selector: '.muxui-color-slider__thumb-visual', bind: ['radius', 'size'], layout: { direction: 'HORIZONTAL' } },
      { id: 'thumb-face', parent: 'thumb-visual', name: 'muxui-color-slider__thumb-face', node: 'FRAME', selector: '.muxui-color-slider__thumb-face', bind: ['fill', 'stroke', 'radius', 'shadow'], layout: { placement: 'fill' } },
    ],
    preview: ['channel=red,colorSpace=rgb,orientation=horizontal,state=default', 'channel=hue,colorSpace=hsl,orientation=horizontal,state=default', 'channel=alpha,colorSpace=rgb,orientation=horizontal,state=focus-visible', 'channel=red,colorSpace=rgb,orientation=vertical,state=default', 'channel=red,colorSpace=rgb,orientation=horizontal,state=disabled'],
    notes: [
      'Only the channels a colour space has are variants: red, green, blue and alpha in rgb; hue, saturation, lightness or brightness, and alpha in hsl and hsb.',
      'The slider is a grid of the label over the track; the record draws its row gap as the frame\'s gap, where the library draws a Grid row gap frame.',
      'The track is the Track slot; its gradient is an inline style the colour sets.',
      'The slider is 7.5rem wide in CSS, so the component hugs it.',
    ],
  }],
};
