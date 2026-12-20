// Mux-owned deterministic Scale palette generation.
// Keep this module dependency-light so authoring and runtime checks share the algorithm.
import { converter, formatHex, clampChroma } from 'culori';

const toOklch = converter('oklch');
const toRgb = converter('rgb');

export const NAMED_SHADES = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
export const NEUTRAL_SHADES = [
  5, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 40, 50, 60, 70, 80, 82, 84, 86, 88, 90, 92, 94, 96,
  98, 100,
];
const MONOCHROME_DARK_L_RATIO = 0.08;
const MONOCHROME_DARK_C_RATIO = 0.25;
const MONOCHROME_FALLBACK_COLOR = '#008661';

// Convert OKLCH values to a clamped 6-digit hex string
const oklchToHex = (l, c, h) => {
  const clamped = clampChroma({ mode: 'oklch', l, c, h: h ?? 0 }, 'oklch');
  return formatHex({ mode: 'oklch', ...clamped });
};

const getLinearRgbChannel = (value) => {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
};

const getLinearRgbUnitChannel = (channel) =>
  channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);

const getHexRelativeLuminance = (hex) => {
  const h = hex.replace('#', '');
  const r = getLinearRgbChannel(parseInt(h.slice(0, 2), 16));
  const g = getLinearRgbChannel(parseInt(h.slice(2, 4), 16));
  const b = getLinearRgbChannel(parseInt(h.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const getOklchRelativeLuminance = (l, c, h) => {
  const rgb = toRgb(clampChroma({ mode: 'oklch', l, c, h: h ?? 0 }, 'oklch'));
  return (
    0.2126 * getLinearRgbUnitChannel(rgb.r) +
    0.7152 * getLinearRgbUnitChannel(rgb.g) +
    0.0722 * getLinearRgbUnitChannel(rgb.b)
  );
};

const findLightnessForLuminance = ({ targetLuminance, c, h, minL, maxL }) => {
  let low = minL;
  let high = maxL;

  for (let i = 0; i < 20; i += 1) {
    const mid = (low + high) / 2;
    const luminance = getOklchRelativeLuminance(mid, c, h);

    if (luminance < targetLuminance) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return (low + high) / 2;
};

const NEUTRAL_LIGHT_ANCHOR_SHADE = 12;
const getNeutralTintProgress = (shade) =>
  ((60 - shade) / 50) * ((60 - NEUTRAL_LIGHT_ANCHOR_SHADE) / 50);
const NEUTRAL_DARK_END_SHADE = 96;
const getNeutralShadeProgress = (shade) =>
  ((shade - 60) / 40) * ((NEUTRAL_DARK_END_SHADE - 60) / 40);

// The raw ladder, before tuning. See `generatePalette` for the options.
const buildLadder = (
  baseHex,
  mode,
  {
    shades: customShades,
    darkLRatio: customDarkLRatio,
    darkCRatio: customDarkCRatio,
    useTypeB = true,
    useNeutralTintSteps = false,
  } = {},
) => {
  const base = toOklch(baseHex);
  if (!base) {
    return [];
  }

  const { l: L60, c: C60, h: H60 } = base;
  const shades = customShades ?? (mode === 'neutral' ? NEUTRAL_SHADES : NAMED_SHADES);
  const isNeutral = mode === 'neutral';
  const usesNeutralTintSteps = isNeutral || useNeutralTintSteps;

  // Light end target (shade 5): near-white with a hint of hue
  const L_MAX = 0.977;

  // Dark end (shade 100): calibrated from spec reference palettes.
  // Shade-100 retains ~55% of the base L and ~62% of the base C —
  // it is dark but visibly tinted, not near-black.
  const DARK_L_RATIO = customDarkLRatio ?? (isNeutral ? 0.45 : 0.55); // fraction of L60 kept at shade-100
  const DARK_C_RATIO = customDarkCRatio ?? (isNeutral ? 0.5 : 0.62); // fraction of C60 kept at shade-100

  // Absolute chroma target at shade-5 — ensures visible hue tinting even for
  // very low-chroma bases (e.g. dark neutralised teals).
  const LIGHT_C_TARGET = isNeutral ? 0.004 : 0.008;

  // Type B: light base (L > 0.70) uses a steep linear interpolation to near-black
  // so shade-100 is always near-black regardless of shade-60's lightness.
  const isTypeB = useTypeB && !isNeutral && L60 > 0.7;
  const neutralLightAnchorChroma = Math.min(Math.max(LIGHT_C_TARGET, 0.002), 0.05);
  const neutralLightAnchorLuminance = usesNeutralTintSteps
    ? getOklchRelativeLuminance(L_MAX, neutralLightAnchorChroma, H60)
    : null;
  const neutralBaseLuminance = usesNeutralTintSteps
    ? getOklchRelativeLuminance(L60, C60, H60)
    : null;

  return shades.map((shade) => {
    if (shade === 60) {
      return { shade, hex: baseHex.toLowerCase() };
    }

    let l, c;

    if (shade < 60) {
      if (usesNeutralTintSteps && shade >= 10) {
        // Neutral tint stops are spaced by output luminance so 10→20→...→60
        // reads as even, and 12/14/16/18 split the 10→20 interval evenly.
        const t = getNeutralTintProgress(shade);
        c = C60 + t * (LIGHT_C_TARGET - C60);
        const targetLuminance =
          neutralBaseLuminance + t * (neutralLightAnchorLuminance - neutralBaseLuminance);
        l = findLightnessForLuminance({
          targetLuminance,
          c,
          h: H60,
          minL: L60,
          maxL: L_MAX,
        });
      } else {
        // Tint — interpolate toward near-white
        const t = (60 - shade) / 55;
        l = L60 + t * (L_MAX - L60);
        // Linearly interpolate from C60 down to a fixed near-white target chroma,
        // ensuring visible hue tinting regardless of how low the base chroma is.
        c = C60 + t * (LIGHT_C_TARGET - C60);
      }
    } else {
      // Shade — darken from base toward target dark end
      // t = 0 at shade 60, t = 1 at shade 100
      const t = usesNeutralTintSteps ? getNeutralShadeProgress(shade) : (shade - 60) / 40;
      if (isTypeB) {
        // Steep linear interpolation to dark.
        // L_MIN scales with L60 so very light bases (e.g. L60≈0.95) don't produce
        // a disproportionately dark shade-100 relative to shade-90. The absolute
        // floor 0.26 guards warm hues (orange, yellow) whose sRGB gamut collapses
        // below L≈0.20, clamping chroma to near-zero and producing near-black.
        // Chroma retention raised to 30% (vs typical 10%) so the tint stays
        // perceptible at dark lightness.
        const L_MIN = Math.max(0.26, L60 * 0.33);
        l = L60 + t * (L_MIN - L60);
        c = C60 * (1 - t * 0.7);
      } else {
        l = L60 * (DARK_L_RATIO + (1 - DARK_L_RATIO) * (1 - t));
        c = C60 * (DARK_C_RATIO + (1 - DARK_C_RATIO) * (1 - t));
      }
    }

    // Neutrals: enforce very low chroma so they always read as gray
    if (isNeutral) {
      c = Math.min(c, 0.05);
      c = Math.max(c, 0.002);
    }

    const hex = oklchToHex(l, c, H60);
    return { shade, hex };
  });
};

// The tuned light end: shade 5 at OKLCH L 0.985, keeping 0.6x of its chroma.
const tunedLightHex = (hex) => {
  const { c, h } = toOklch(hex);
  return oklchToHex(TUNED_LIGHT_L, c * TUNED_LIGHT_C_RATIO, h);
};

// White anchor on a raw neutral ladder: shade 5 becomes white and shade 10 takes the tuned shade 5 it replaces.
// Shades 12 to 50 keep the tint steps' luminance spacing about shade 60 (Y = Y60 + t * (Y10 - Y60)), so each
// one's distance from Y60 scales with shade 10's; 60 and darker stay here, though tuning can then move 70 to 98 on a
// light base, since shade 10 is the dark scheme's text.
const anchorWhite = (palette) => {
  const whiteOnly = palette.map((entry) => (entry.shade === 5 ? { ...entry, hex: '#ffffff' } : entry));
  const [hex5, hex10, hex60] = [5, 10, 60].map((shade) => shadeHex(palette, shade));
  if (!hex5 || !hex10 || !hex60) return whiteOnly;
  const lifted10 = tunedLightHex(hex5);
  const y60 = getHexRelativeLuminance(hex60);
  const [lift, span] = [lifted10, hex10].map((hex) => getHexRelativeLuminance(hex) - y60);
  // A near-white base leaves no light end to stretch.
  if (!(lift > 0 && span > 0)) return whiteOnly;
  const k = lift / span;
  const lifted = palette.map(({ shade, hex }) => {
    if (shade === 5) return { shade, hex: '#ffffff' };
    if (shade === 10) return { shade, hex: lifted10 };
    if (shade < 10 || shade >= 60) return { shade, hex };
    const { c = 0, h } = toOklch(hex);
    const targetLuminance = y60 + (getHexRelativeLuminance(hex) - y60) * k;
    return { shade, hex: oklchToHex(findLightnessForLuminance({ targetLuminance, c, h, minL: 0, maxL: 1 }), c, h) };
  });
  // On a very light base (OKLCH L about 0.9 or more) hex rounding can tie or swap the light steps; it keeps only
  // the white shade 5.
  const ordered = lifted.every(({ shade, hex }, index) => shade <= 5 || shade > 60 || toOklch(hex).l < toOklch(lifted[index - 1].hex).l);
  return ordered ? lifted : whiteOnly;
};

/**
 * Generate a tonal palette from a base hex (treated as the -60 shade), tuned so
 * every shade has endpoint text that passes WCAG 2 and APCA (`tuneScalePalette`).
 *
 * @param {string} baseHex  - hex string including '#'
 * @param {'named'|'neutral'} mode
 * @param {object} [options]
 * @param {boolean} [options.whiteAnchor=false] - Neutral only: shade 5 becomes pure
 *   white, shade 10 the tuned shade 5 it replaces, and shades 12 to 50 lift with it.
 * @param {number[]} [options.shades] - Optional shade list override.
 * @param {number} [options.darkLRatio] - Optional shade-100 lightness ratio override.
 * @param {number} [options.darkCRatio] - Optional shade-100 chroma ratio override.
 * @param {boolean} [options.useTypeB=true] - Named only: use the light-base Type B curve.
 * @param {boolean} [options.useNeutralTintSteps=false] - Use neutral tint lightness
 *   spacing without neutral chroma clamping.
 * @param {boolean} [options.tune=true] - false returns the raw ladder.
 * @returns {Array<{shade: number, hex: string}>}
 */
export const generatePalette = (baseHex, mode, { whiteAnchor = false, tune = true, ...ladder } = {}) => {
  const anchored = mode === 'neutral' && whiteAnchor;
  const raw = buildLadder(baseHex, mode, ladder);
  const palette = anchored ? anchorWhite(raw) : raw;
  return tune ? tuneScalePalette(palette, mode, { whiteAnchor: anchored }) : palette;
};

/**
 * Monochrome palette: neutral tone with the base colour's chroma and hue. One
 * palette serves both the named and neutral stops, so it is tuned as a neutral.
 *
 * @param {string} baseHex
 * @param {object} [options]
 * @param {boolean} [options.whiteAnchor=false] - Shade 5 becomes pure white, shade 10
 *   the tuned shade 5 it replaces, and shades 12 to 50 lift with it.
 * @param {boolean} [options.tune=true] - false returns the raw ladder.
 */
export const generateMonochromePalette = (baseHex, { whiteAnchor = false, tune = true } = {}) => {
  const tonePalette = buildLadder(baseHex, 'neutral', { shades: NEUTRAL_SHADES });
  const chromaPalette = buildLadder(baseHex, 'named', {
    shades: NEUTRAL_SHADES,
    darkLRatio: MONOCHROME_DARK_L_RATIO,
    darkCRatio: MONOCHROME_DARK_C_RATIO,
    useTypeB: false,
    useNeutralTintSteps: true,
  });
  const getTone = (shade) => tonePalette.find((p) => p.shade === shade)?.hex;

  const matched = chromaPalette.map(({ shade, hex }) => {
    const tone = toOklch(getTone(shade));
    const chroma = toOklch(hex);
    if (!tone || !chroma) {
      return { shade, hex };
    }

    const matchedHex = oklchToHex(tone.l, chroma.c, chroma.h);
    if (shade === 60) {
      return { shade, hex: baseHex.toLowerCase() };
    }

    return { shade, hex: matchedHex };
  });
  const palette = whiteAnchor ? anchorWhite(matched) : matched;
  return tune ? tuneScalePalette(palette, 'neutral', { whiteAnchor }) : palette;
};

/**
 * WCAG relative luminance for a hex colour.
 */
const getRelativeLuminance = (hex) => {
  return getHexRelativeLuminance(hex);
};

/**
 * WCAG contrast ratio between two hex colours (always ≥ 1).
 */
export const getContrastRatio = (hex1, hex2) => {
  const L1 = getRelativeLuminance(hex1);
  const L2 = getRelativeLuminance(hex2);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
};

// APCA 0.0.98G-4g (sRGB), written inline so authoring stays dependency-light.
// Luminance uses a plain 2.4 power per channel, not the WCAG piecewise curve.
const OPAQUE_HEX = /^#[0-9a-f]{6}$/iu;
const getApcaLuminance = (hex, name) => {
  // APCA scores opaque pairs only; an alpha channel would be silently dropped.
  if (typeof hex !== 'string' || !OPAQUE_HEX.test(hex)) throw new TypeError(`MUXUI_THEME_COLOR_INVALID: ${name}`);
  const h = hex.replace('#', '');
  const channel = (offset) => Math.pow(parseInt(h.slice(offset, offset + 2), 16) / 255, 2.4);
  const y = 0.2126729 * channel(0) + 0.7151522 * channel(2) + 0.072175 * channel(4);
  // Soft clamp keeps near-black luminance from over-reporting contrast.
  return y <= 0.022 ? y + Math.pow(0.022 - y, 1.414) : y;
};

/**
 * Signed APCA lightness contrast (Lc) of text on a background. Positive means
 * dark text on a lighter background, negative means light text on a darker one;
 * use the absolute value to compare against a threshold. Both colours must be
 * opaque #rrggbb; anything else throws MUXUI_THEME_COLOR_INVALID.
 */
export const getApcaContrast = (textHex, backgroundHex) => {
  const text = getApcaLuminance(textHex, 'textHex');
  const background = getApcaLuminance(backgroundHex, 'backgroundHex');
  if (Math.abs(background - text) < 0.0005) return 0;
  if (background > text) {
    const s = (Math.pow(background, 0.56) - Math.pow(text, 0.57)) * 1.14;
    return (s < 0.1 ? 0 : s - 0.027) * 100;
  }
  const s = (Math.pow(background, 0.65) - Math.pow(text, 0.62)) * 1.14;
  return (s > -0.1 ? 0 : s + 0.027) * 100;
};

// Palette tuning. The raw ladder leaves shades whose best endpoint text misses WCAG 2
// 4.5:1 or APCA |Lc| 60. Tuning first strengthens the two ends, then moves each failing
// shade along OKLCH lightness until Auto text passes both methods in every scheme it shows in.
const TUNED_LIGHT_L = 0.985; // shade 5 lightness
const TUNED_LIGHT_C_RATIO = 0.6; // share of shade 5's chroma kept
const TUNED_DARK_L_RATIO = 0.9; // share of shade 100's lightness kept
const MIN_WCAG_RATIO = 4.5;
const MIN_APCA_LC = 60;
const SEARCH_STEP = 0.001;
const SEARCH_STEPS = 400; // up to 0.4 away
const NEIGHBOUR_MARGIN = 0.004; // a moved shade stays this far from each neighbour's lightness
const FIXED_SHADES = [5, 10, 60, 100]; // the endpoint texts (5, 100), the neutral dark text (10) and the base (60)

/** Weight of shade 100 in the dark neutral canvas; the rest is black. */
export const BLACKEN_WEIGHT = 0.85;

/**
 * The dark neutral canvas: shade 100 with each RGB channel scaled by
 * `BLACKEN_WEIGHT`. Dark neutral palettes use it as shade 5 and the tuner uses it
 * as that scheme's dark text, so both call this one function.
 */
export const blackenHex = (hex) =>
  `#${[1, 3, 5]
    .map((offset) =>
      Math.round(Number.parseInt(hex.slice(offset, offset + 2), 16) * BLACKEN_WEIGHT)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

const shadeHex = (palette, shade) => palette.find((entry) => entry.shade === shade)?.hex;

// Auto text on `hex` passes when the better endpoint reaches both thresholds.
const isReadable = (hex, endpoints) =>
  Math.max(...endpoints.map((text) => getContrastRatio(hex, text))) >= MIN_WCAG_RATIO &&
  Math.max(...endpoints.map((text) => Math.abs(getApcaContrast(text, hex)))) >= MIN_APCA_LC;

// The endpoint texts a shade is judged against, one pair per scheme. A named palette's
// dark scheme is its reverse, so both schemes use (5, 100). A neutral dark scheme swaps in
// the blackened shade 100 and shade 10.
const endpointPairs = (palette, kind) => {
  const light = [shadeHex(palette, 5), shadeHex(palette, 100)];
  return kind === 'neutral' ? [light, [blackenHex(light[1]), shadeHex(palette, 10)]] : [light];
};

// The nearest lightness to `hex` (original chroma and hue) that passes, between the neighbours.
// Gamut clamping and hex rounding shift the emitted lightness, so the bounds and the pass
// criteria are checked on the emitted hex, not only on the candidate.
const findReadableHex = (hex, pairs, lowerL, upperL) => {
  const { l, c, h } = toOklch(hex);
  for (let step = 1; step <= SEARCH_STEPS; step += 1) {
    const distance = step * SEARCH_STEP;
    if (l - distance <= lowerL && l + distance >= upperL) break;
    for (const candidate of [l - distance, l + distance]) {
      if (candidate <= lowerL || candidate >= upperL) continue;
      const next = oklchToHex(candidate, c, h);
      const emitted = toOklch(next).l;
      if (emitted <= lowerL || emitted >= upperL) continue;
      if (pairs.every((pair) => isReadable(next, pair))) return next;
    }
  }
  return hex;
};

/**
 * Tune a light-scheme palette so every shade has endpoint text that passes WCAG 2
 * (4.5:1) and APCA (|Lc| 60) under Auto.
 *
 * 1. Shade 5 becomes OKLCH L 0.985 at 0.6x chroma, and shade 100 becomes 0.9x its
 *    lightness. With `whiteAnchor`, shade 5 stays white and shade 10, which already holds
 *    that tuned value (see `anchorWhite`), never moves.
 * 2. Walking light to dark, a shade that fails in any scheme moves to the nearest
 *    lightness (up to 0.4 away, lighter after darker at equal distance) that passes,
 *    staying strictly between its neighbours. A shade with no passing position stays.
 *    Shades 5, 10, 60 and 100 never move.
 *
 * @param {Array<{shade: number, hex: string}>} palette - needs shades 5 and 100, and 10 for a neutral
 * @param {'named'|'neutral'} kind - neutral palettes also serve the dark scheme
 * @param {{ whiteAnchor?: boolean }} [options]
 * @returns {Array<{shade: number, hex: string}>}
 */
export const tuneScalePalette = (palette, kind, { whiteAnchor = false } = {}) => {
  if (palette.length === 0) return [];
  if (![5, 100, ...(kind === 'neutral' ? [10] : [])].every((shade) => shadeHex(palette, shade))) {
    throw new TypeError('MUXUI_THEME_SCALE_PALETTE_INVALID');
  }
  const tuned = palette.map((entry) => {
    const { shade, hex } = entry;
    if (shade === 5 && !whiteAnchor) {
      return { shade, hex: tunedLightHex(hex) };
    }
    if (shade === 100) {
      const { l, c, h } = toOklch(hex);
      return { shade, hex: oklchToHex(l * TUNED_DARK_L_RATIO, c, h) };
    }
    return { ...entry };
  });
  const pairs = endpointPairs(tuned, kind);
  for (let index = 1; index < tuned.length - 1; index += 1) {
    const { shade, hex } = tuned[index];
    if (FIXED_SHADES.includes(shade) || pairs.every((pair) => isReadable(hex, pair))) continue;
    const upperL = toOklch(tuned[index - 1].hex).l - NEIGHBOUR_MARGIN;
    const lowerL = toOklch(tuned[index + 1].hex).l + NEIGHBOUR_MARGIN;
    tuned[index].hex = findReadableHex(hex, pairs, lowerL, upperL);
  }
  return tuned;
};

/**
 * Generate a random BASE hex colour suitable for the given mode.
 * Validates contrast thresholds against the actual generated palette to
 * eliminate rounding/gamut-clamping discrepancies.
 *
 * Named: moderate-to-high chroma, medium-dark lightness.
 * Monochrome: named chroma expanded to neutral steps, with shade-60 AA vs shade-5
 * and shade-100.
 * Neutral: very low chroma (reads as gray), mid lightness.
 */
export const randomScaleBaseColor = (mode, { whiteAnchor = false, random = Math.random } = {}) => {
  if (!['named', 'neutral', 'monochrome'].includes(mode)) throw new TypeError('MUXUI_SCALE_RANDOM_MODE_INVALID');
  const sample = () => {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new TypeError('MUXUI_SCALE_RANDOM_VALUE_INVALID');
    return value;
  };
  const isNeutral = mode === 'neutral';
  const isMonochrome = mode === 'monochrome';
  const maxAttempts = isMonochrome ? 2000 : 200;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const h = sample() * 360;
    const c = isNeutral
      ? 0.01 + sample() * 0.03 // 0.01–0.04
      : 0.1 + sample() * 0.15; // 0.10–0.25

    if (isNeutral) {
      const l = 0.35 + sample() * 0.2; // 0.35–0.55
      const candidateHex = oklchToHex(l, c, h);
      const palette = generatePalette(candidateHex, mode, { whiteAnchor });
      if (!palette.length) {
        continue;
      }
      const get = (shade) => palette.find((p) => p.shade === shade)?.hex;
      const s5 = get(5);
      const s50 = get(50);
      const s100 = get(100);
      if (
        s5 &&
        s50 &&
        s100 &&
        getContrastRatio(candidateHex, s5) >= 4.5 &&
        getContrastRatio(s50, s100) >= 4.5
      ) {
        return candidateHex;
      }
    } else if (isMonochrome) {
      const l = 0.52 + sample() * 0.08; // 0.52–0.60
      const candidateHex = oklchToHex(l, c, h);
      const palette = generateMonochromePalette(candidateHex, { whiteAnchor });
      if (!palette.length) {
        continue;
      }
      const get = (shade) => palette.find((p) => p.shade === shade)?.hex;
      const s5 = get(5);
      const s50 = get(50);
      const s60 = get(60);
      const s100 = get(100);
      if (
        s5 &&
        s50 &&
        s60 &&
        s100 &&
        getContrastRatio(s60, s5) >= 4.5 &&
        getContrastRatio(s50, s100) >= 3.0
      ) {
        return candidateHex;
      }
    } else {
      // Decide type first, then sample L from the matching zone so the
      // validation type always matches generatePalette's isTypeB = L60 > 0.70.
      const isTypeB = sample() < 0.5;
      const l = isTypeB
        ? 0.71 + sample() * 0.17 // Type B zone: L 0.71–0.88
        : 0.38 + sample() * 0.32; // Type A zone: L 0.38–0.70
      const candidateHex = oklchToHex(l, c, h);
      const palette = generatePalette(candidateHex, mode);
      if (!palette.length) {
        continue;
      }
      const get = (shade) => palette.find((p) => p.shade === shade)?.hex;

      if (isTypeB) {
        // Type B: light shade-60 — shade-70 AA-LG vs shade-5, shade-80 AA vs shade-5
        const s5 = get(5);
        const s70 = get(70);
        const s80 = get(80);
        if (
          s5 &&
          s70 &&
          s80 &&
          getContrastRatio(s70, s5) >= 3.0 &&
          getContrastRatio(s80, s5) >= 4.5
        ) {
          return candidateHex;
        }
      } else {
        // Type A: dark shade-60 — shade-60 AA vs shade-5, shade-50 AA-LG vs shade-100
        const s5 = get(5);
        const s50 = get(50);
        const s100 = get(100);
        if (
          s5 &&
          s50 &&
          s100 &&
          getContrastRatio(candidateHex, s5) >= 4.5 &&
          getContrastRatio(s50, s100) >= 3.0
        ) {
          return candidateHex;
        }
      }
    }
  }

  // Fallback to known-good colours (should never be reached in practice)
  if (isNeutral) {
    return '#79716b';
  }

  if (isMonochrome) {
    return MONOCHROME_FALLBACK_COLOR;
  }

  return '#dc2626';
};
