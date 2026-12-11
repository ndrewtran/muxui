import { COLOR_STATES, SAMPLE_COLOR } from './shared/overlays.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-wheel',
  components: [{
    name: 'ColorWheel',
    component: 'ColorWheel',
    axes: [],
    rest: 'default',
    states: [...COLOR_STATES],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-color-wheel__thumb',
    fixture: { 'aria-label': 'Hue', defaultValue: SAMPLE_COLOR },
    properties: [
      { name: 'Hue track', type: 'SLOT', part: 'track' },
      { name: 'Thumb', type: 'SLOT', part: 'thumb' },
    ],
    parts: [
      // CSS places the thumb on the ring; the spec cannot place a child absolutely, so it follows the track.
      { id: 'root', node: 'FRAME', selector: '.muxui-color-wheel', bind: ['size'], layout: { direction: 'VERTICAL' } },
      { id: 'track', parent: 'root', name: 'Hue track', node: 'FRAME', selector: '.muxui-color-wheel__track', bind: ['size'] },
      { id: 'thumb', parent: 'root', name: 'Thumb', node: 'FRAME', selector: '.muxui-color-wheel__thumb', bind: ['stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL' } },
      // The visual and its face are absolutely inset over the thumb in CSS.
      { id: 'visual', parent: 'thumb', name: 'muxui-color-wheel__thumb-visual', node: 'FRAME', selector: '.muxui-color-wheel__thumb-visual', bind: ['radius'], layout: { placement: 'fill' } },
      { id: 'face', parent: 'visual', name: 'muxui-color-wheel__thumb-face', node: 'FRAME', selector: '.muxui-color-wheel__thumb-face', bind: ['fill', 'stroke', 'radius', 'shadow'], layout: { placement: 'fill' } },
    ],
    preview: ['state=default', 'state=focus-visible', 'state=disabled'],
    notes: [
      'The hue ring is a conic gradient React Aria sets inline; the record draws the Hue track slot without it, and the library draws it as a hand-made angular gradient.',
      'The thumb paints through its visual and face; the halo is transparent at rest and only shows while dragging, so it is not drawn.',
      'The fixture takes the library\'s sample colour, so the thumb face paints the same literal hue.',
      'CSS places the thumb on the ring; the spec cannot place a child absolutely, so the record stacks it after the track until it can.',
    ],
  }],
};
