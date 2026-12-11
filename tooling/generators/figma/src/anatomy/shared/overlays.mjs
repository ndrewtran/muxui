/*
 * Helpers the overlays group's records share: texts in frames the library
 * names after a class other than their selector, and the colour thumb.
 */

/** A text in a frame named `name`, for a part whose selector needs more than its class. */
export function namedText(id, parent, selector, name, { when } = {}) {
  const gate = when ? { when } : {};
  return [
    { id, parent, name, node: 'FRAME', selector, bind: [], layout: { direction: 'HORIZONTAL' }, ...gate },
    { id: `${id}-text`, parent: id, node: 'TEXT', selector, bind: ['text'], ...gate },
  ];
}

/** The colour states the library draws on ColorArea, ColorWheel and ColorPicker: rest `default`. */
export const COLOR_STATES = Object.freeze(['default', 'focus-visible', 'disabled']);

/**
 * The library's sample colour: its hue at full saturation and brightness
 * (#0036ff) paints the area and the wheel's thumb.
 */
export const SAMPLE_COLOR = '#4967d8';

/** ColorArea's area and thumb, the thumb drawn as a frame named after its class. */
export function colorAreaParts(id, parent, name) {
  return [
    { id, parent, name, node: 'FRAME', selector: '.muxui-color-area', bind: ['fill', 'overlay', 'radius', 'size'] },
    { id: `${id}-thumb`, parent: id, name: 'muxui-color-area__thumb', node: 'FRAME', selector: '.muxui-color-area__thumb', bind: ['fill', 'stroke', 'radius', 'size', 'shadow'] },
  ];
}
