// A colour a person picks, and the colours a component draws beside it. Banner's customColor and Sidebar.NavTile's color share it.

export type Rgb = readonly [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** An opaque #rgb, #rrggbb, rgb() or rgba() colour as 0 to 255 channels; anything else, or any transparency, is null. */
export function parseCustomColor(value: string): Rgb | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/u.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;
    return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as unknown as Rgb;
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/u.exec(text);
  if (!rgb) return null;
  const channels = rgb.slice(1, 4).map(Number);
  const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number.parseFloat(rgb[4]) / 100 : Number(rgb[4]);
  return channels.every((channel) => channel <= 255) && alpha === 1 ? channels as unknown as Rgb : null;
}

/** WCAG 2 relative luminance. */
function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG 2 contrast ratio of two opaque colours. */
export function contrastRatio(one: Rgb, other: Rgb) {
  const [first, second] = [luminance(one), luminance(other)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const readable = (fill: Rgb) => (contrastRatio(fill, WHITE) >= contrastRatio(fill, BLACK) ? WHITE : BLACK);

/**
 * The text colour on a custom fill: white or black, whichever has the higher WCAG 2 contrast ratio. One of them always
 * reaches at least 4.58:1 on an opaque fill, so a solid custom colour never needs a third colour.
 */
export function customForeground(fill: Rgb): '#ffffff' | '#000000' {
  return readable(fill) === WHITE ? '#ffffff' : '#000000';
}

/** `part` of `over` laid on `under`, channel by channel in sRGB, as the browser composites a translucent colour. */
const mix = (under: Rgb, over: Rgb, part: number) => under.map((channel, index) => channel * (1 - part) + over[index]! * part) as unknown as Rgb;

// A fill's own text can hold as little as 4.58:1, so a colour derived from it is held to 4.6:1, with room for whole channels.
const DERIVED_CONTRAST = 4.63;

/** The colours a filled surface draws beside its fill, each readable with the text colour it goes with. */
export type CustomSurface = {
  /** Black or white, as `customForeground` picks it. */
  foreground: Rgb;
  /** A fainter text colour: up to 30% of the fill in the foreground, less where that would fall under 4.6:1. */
  faint: Rgb;
  /** The fill under the pointer, 16% away from the foreground, so the text only gains contrast. */
  hover: Rgb;
  /** The fill while pressed, 28% away from the foreground. */
  pressed: Rgb;
  /** How solid the fill must be, from 0.56 to 1, for the foreground to keep 4.6:1 on it over any picture. */
  cover: number;
};

export function customSurface(fill: Rgb): CustomSurface {
  const foreground = readable(fill);
  const away = foreground === WHITE ? BLACK : WHITE;
  const whole = (rgb: Rgb) => rgb.map(Math.round) as unknown as Rgb;
  // Whole percents, so the loops end where their conditions say.
  let faint = 30;
  while (faint > 0 && contrastRatio(mix(foreground, fill, faint / 100), fill) < DERIVED_CONTRAST) faint -= 2;
  // The hardest picture behind white text is white, and behind black text black.
  let cover = 56;
  while (cover < 100 && contrastRatio(foreground, mix(foreground, fill, cover / 100)) < DERIVED_CONTRAST) cover += 1;
  return {
    foreground,
    faint: whole(mix(foreground, fill, faint / 100)),
    hover: whole(mix(fill, away, 0.16)),
    pressed: whole(mix(fill, away, 0.28)),
    cover: cover / 100,
  };
}

export const cssColor = (rgb: Rgb) => `rgb(${rgb.join(' ')})`;
