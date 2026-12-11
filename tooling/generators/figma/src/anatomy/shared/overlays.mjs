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

/**
 * An icon button drawn as frames, as the library draws a close or dismiss
 * button: `muxui-button` > `muxui-button__label` > `muxui-icon-button__icon`.
 * Its glyph is a Foundations helper in the library, which records do not plan.
 */
export function iconButtonFrames(id, parent, selector, { when } = {}) {
  const gate = when ? { when } : {};
  return [
    {
      id, parent, name: 'muxui-button', node: 'FRAME', selector,
      bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
      layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate,
    },
    { id: `${id}-label`, parent: id, name: 'muxui-button__label', node: 'FRAME', selector: `${selector} .muxui-button__label`, bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate },
    { id: `${id}-icon`, parent: `${id}-label`, name: 'muxui-icon-button__icon', node: 'FRAME', selector: `${selector} .muxui-icon-button__icon`, bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate },
  ];
}

/** A Button instance in an action row, in the Icon colour mode the library sets on it. */
export function actionButton(id, parent, selector, iconColour) {
  return { id, parent, name: 'muxui-button', node: 'INSTANCE', of: 'button/Button', selector, bind: [], modes: [{ collection: 'Icon colour', mode: iconColour }] };
}
