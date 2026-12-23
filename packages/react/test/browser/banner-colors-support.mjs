import assert from 'node:assert/strict';
import { over } from '../support/contrast.mjs';

// The colours that banner.test.mjs and banner-dismiss.test.mjs draw a Banner in, and the readers they measure it with.

// Custom colours across the range: violet and sky blue, a light yellow, the grey where white and black text meet, and the extremes.
export const customColors = ['#6d28d9', '#0ea5e9', '#fde047', '#767676', '#000000', '#ffffff'];

/**
 * Runs in the page: the colours a Banner and one of its controls show, as computed strings. A striped Banner's mixes and relative
 * colours compute to oklab() and oklch(), which the page's own canvas turns into the sRGB pixels the engine paints.
 */
export function readColors({ id, control }) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const painted = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
  };
  const srgb = (value) => value.replace(/okl(?:ab|ch)\([^)]*\)/gu, painted);
  const root = document.getElementById(id);
  const style = getComputedStyle(root);
  const out = { background: style.backgroundColor, tint: style.backgroundImage, text: style.color, icon: getComputedStyle(root.querySelector('.muxui-banner__icon')).color };
  if (control) {
    const node = root.querySelector(control);
    const own = getComputedStyle(node);
    Object.assign(out, { fill: own.backgroundColor, label: own.color, shadow: own.boxShadow, line: `${own.textDecorationLine} ${own.textDecorationThickness}`, outline: `${own.outlineWidth} ${own.outlineColor}` });
  }
  return Object.fromEntries(Object.entries(out).map(([name, value]) => [name, srgb(value)]));
}

/** A computed colour as channels: rgb(), rgba(), or color(srgb ...). */
export function parseColor(value) {
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/u.exec(value);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  const srgb = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+))?\s*\)/u.exec(value);
  if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
  throw new Error(`unread colour: ${value}`);
}

/** Every colour in a computed value, in order: the colour stops of a gradient, the layers of a box shadow. */
export const colorsIn = (value) => (value.match(/rgba?\([^)]*\)|color\([^)]*\)/gu) ?? []).map(parseColor);

/** What the Banner shows: its tint laid over its opaque ground. */
export const groundOf = ({ background, tint }) => {
  const [layer] = colorsIn(tint);
  const base = parseColor(background);
  assert.equal(base.a, 1, 'the ground is opaque');
  return layer ? over(layer, base) : base;
};

/** Every colour behind a Banner's text: a striped Banner's ground and its stripe, or any other's one ground. */
export const groundsOf = (read, striped) => {
  if (!striped) return [groundOf(read)];
  const ground = parseColor(read.background);
  const stripe = colorsIn(read.tint)[0];
  assert.deepEqual([ground.a, stripe.a], [1, 1], 'the ground and the stripe are opaque');
  return [ground, stripe];
};

export const round = (value) => Math.round(value * 100) / 100;
