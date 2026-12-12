import { awaitFontsAndFrames } from './harness.mjs';

// Shared by the Popover and PreviewTrigger Tab stop tests: a focused surface whose text scrolls keeps its block padding
// clear, so the text scrolls under a band in the surface colour and never crosses the inset ring.

/**
 * Scrolls the surface `selector` to `scrollTop` and reads each pixel row of its top and bottom padding as painted, from
 * the border to the content box, across the columns clear of the rounded corners and any scrollbar: `surface` or
 * `ring` when every pixel in the row is within 4 of that colour on each channel, otherwise `mixed`. `colors` names the
 * surface and ring as CSS colours, each a list of layers painted over white in order; omitted, they are the page's
 * background under the surface's background, and the outline over both.
 */
export async function readPaddingRows(page, selector, scrollTop, colors) {
  const locator = page.locator(selector);
  const box = await locator.evaluate((node, top) => {
    node.scrollTop = top;
    const style = getComputedStyle(node);
    const ground = [getComputedStyle(document.body).backgroundColor, style.backgroundColor];
    return {
      border: parseFloat(style.borderTopWidth),
      padding: parseFloat(style.paddingTop),
      radius: parseFloat(style.borderTopLeftRadius),
      clientWidth: node.clientWidth,
      scrolled: node.scrollTop,
      colors: { surface: ground, ring: [...ground, style.outlineColor] },
    };
  }, scrollTop);
  await awaitFontsAndFrames(page);
  const png = (await locator.screenshot({ animations: 'disabled', scale: 'css' })).toString('base64');
  const rows = await page.evaluate(async ({ data, box, layers }) => {
    const swatch = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const paint = (list) => {
      for (const color of ['white', ...list]) {
        swatch.fillStyle = color;
        swatch.fillRect(0, 0, 1, 1);
      }
      return [...swatch.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const references = { surface: paint(layers.surface), ring: paint(layers.ring) };
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    const start = Math.ceil(box.radius + 4);
    const end = Math.floor(box.border + box.clientWidth - box.radius - 4);
    const readRow = (y) => {
      const pixels = context.getImageData(start, y, end - start, 1).data;
      for (const [name, reference] of Object.entries(references)) {
        let all = true;
        for (let index = 0; index < pixels.length && all; index += 4) {
          all = reference.every((channel, offset) => Math.abs(pixels[index + offset] - channel) <= 4);
        }
        if (all) return name;
      }
      return 'mixed';
    };
    const top = Array.from({ length: box.padding }, (_, row) => readRow(box.border + row));
    const bottom = Array.from({ length: box.padding }, (_, row) => readRow(bitmap.height - box.border - 1 - row));
    return { top, bottom };
  }, { data: png, box, layers: colors ?? box.colors });
  return { scrolled: box.scrolled, ...rows };
}

/**
 * The rows readPaddingRows reads from a surface `padding` deep, from the border inwards, when the band keeps them clear:
 * a row of surface, the two rows of the ring 2px in from the border box, then surface to the content box.
 */
export const clearPadding = (padding) => Array.from({ length: padding }, (_, row) => (row === 1 || row === 2 ? 'ring' : 'surface'));

/** A probe's computed colour for each of `names` (system colours), which forced colours leave alone. */
export function systemColors(page, names) {
  return page.evaluate((list) => Object.fromEntries(list.map((name) => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.forcedColorAdjust = 'none';
    probe.style.color = name;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return [name, color];
  })), names);
}

/** The surface's scroll height and its first paragraph's top from the surface's top, at scroll position 0. */
export function readLayout(page, selector) {
  return page.locator(selector).evaluate((node) => {
    node.scrollTop = 0;
    return { scrollHeight: node.scrollHeight, firstLine: node.querySelector('p').getBoundingClientRect().top - node.getBoundingClientRect().top };
  });
}
