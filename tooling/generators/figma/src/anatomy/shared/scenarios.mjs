/*
 * Helpers the scenarios group's records share. The library draws an
 * IconButton inside a scenario component as frames, not as an instance:
 * `muxui-button > muxui-button__label > muxui-icon-button__icon`, with the
 * glyph (a Foundations helper the generator does not plan) inside.
 */
import { framedText } from './common.mjs';

const BUTTON_BIND = ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'];

/**
 * An IconButton drawn as the library draws it: the button frame `id`, its
 * label frame `<id>-label` and its icon frame `<id>-icon`, all on the element
 * `selector` names (the IconButton's own class or a class the record adds).
 * `label: false` leaves out the label frame, for buttons the library draws
 * with the icon frame straight inside.
 */
export function iconButtonFrames(id, parent, selector, { when, label = true } = {}) {
  const gate = when ? { when } : {};
  const iconParent = label ? `${id}-label` : id;
  return [
    { id, parent, name: 'muxui-button', node: 'FRAME', selector, bind: BUTTON_BIND, layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true }, ...gate },
    ...(label ? [{ id: `${id}-label`, parent: id, name: 'muxui-button__label', node: 'FRAME', selector: `${selector} .muxui-button__label`, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate }] : []),
    { id: `${id}-icon`, parent: iconParent, name: 'muxui-icon-button__icon', node: 'FRAME', selector: `${selector} .muxui-icon-button__icon`, bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate },
  ];
}

/** The class a selector ends with: `muxui-x__part` for `.muxui-x .muxui-x__part:nth-child(2)`. */
export const lastClass = (selector) => selector.replace(/^.*\./u, '').replace(/[^\w-].*$/u, '');

/** A frame named after its class, holding other parts. */
export function classFrame(id, parent, selector, { bind = [], direction = 'HORIZONTAL', align, when, name } = {}) {
  return {
    id, parent, name: name ?? lastClass(selector), node: 'FRAME', selector, bind,
    layout: { direction, ...(align ? { align } : {}) }, ...(when ? { when } : {}),
  };
}

/** `framedText` for a selector that is not one class: the frame is named after the class the selector ends with. */
export function classText(id, parent, selector, { when } = {}) {
  const [frame, text] = framedText(id, parent, selector, { when });
  return [{ ...frame, name: lastClass(selector) }, text];
}

/** A small inline svg to pass where React takes any icon node, so the part that holds it renders. */
export const ICON = Object.freeze({ $h: 'svg', width: 16, height: 16, viewBox: '0 0 16 16', children: { $h: 'circle', cx: 8, cy: 8, r: 6 } });
