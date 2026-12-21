import assert from 'node:assert/strict';
import test from 'node:test';
import { converter } from 'culori';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { generateScaleTheme } from '../src/authoring.mjs';
import {
  BLACKEN_WEIGHT,
  blackenHex,
  generateMonochromePalette,
  generatePalette,
  tuneScalePalette,
} from '../src/scale-palette.mjs';

const toOklch = converter('oklch');
const lightness = (hex) => toOklch(hex).l;
const shade = (palette, number) => palette.find((entry) => entry.shade === number).hex;
const WCAG = 'wcag2-endpoint-v1';
const APCA = 'apca-endpoint-v1';

const value = (token) => source.tokens[token].value;
const presets = [
  ...source.theme.scale.standardPresets.map(({ id, namedColor, neutralColor }) => ({ id, mode: 'standard', namedColor: value(namedColor), neutralColor: value(neutralColor) })),
  ...source.theme.scale.monochromePresets.map(({ id, color }) => ({ id: `mono-${id}`, mode: 'mono', namedColor: value(color), neutralColor: value(color) })),
];
const themeFor = (preset, extra = {}) => generateScaleTheme({ source, presetId: preset.id.replace(/^mono-/u, ''), ...preset, ...extra });
const harbour = presets.find(({ id }) => id === 'harbour');

test('every preset shade passes WCAG 2 and APCA against its endpoint texts in both schemes, except three dark neutral base colours', () => {
  assert.equal(presets.length, 15);
  // Foreground diagnostics cover all 11 named and 27 neutral shades, light and dark, with Auto text.
  const unsafe = (algorithm) => presets.flatMap((preset) => themeFor(preset, { contrastAlgorithm: algorithm }).diagnostics.map(({ token, colorScheme = 'light' }) => `${preset.id} ${colorScheme} ${token}`));
  assert.deepEqual(unsafe(APCA), []);
  // Dark neutral-50 is the base colour (the light neutral-60 hex), which tuning never moves.
  assert.deepEqual(unsafe(WCAG), ['harbour', 'lagoon', 'blueprint'].map((id) => `${id} dark semantic.color.neutral-50-fg`));
});

test('Harbour tunes to the approved ladder: lighter shade 5, darker shade 100, and one moved mid shade per palette', () => {
  const { palettes } = themeFor(harbour);
  const changes = (palette, kind, base) => generatePalette(base, kind, { tune: false }).flatMap(({ shade: number, hex }) => (shade(palette, number) === hex ? [] : [`${number}:${hex}>${shade(palette, number)}`])).join(' ');
  assert.equal(palettes.named.map(({ shade: number, hex }) => `${number}:${hex}`).join(' '), '5:#f7fbfc 10:#dde9ed 20:#b4cad1 30:#96b7c1 40:#648f9b 50:#3b7381 60:#025768 70:#004958 80:#003b48 90:#002e39 100:#001c23');
  assert.equal(changes(palettes.named, 'named', harbour.namedColor), '5:#f2f9fb>#f7fbfc 30:#8cacb6>#96b7c1 100:#00222a>#001c23');
  assert.equal(changes(palettes.neutral, 'neutral', harbour.neutralColor), '5:#faf7f5>#fbfaf8 50:#9e9792>#8f8884 100:#2c2825>#25211e');
});

test('shade 5 and shade 100 are strengthened and the other fixed shades never move', () => {
  for (const preset of presets) {
    for (const [kind, base] of [['named', preset.namedColor], ['neutral', preset.neutralColor]]) {
      const raw = generatePalette(base, kind, { tune: false });
      const tuned = generatePalette(base, kind);
      assert.equal(shade(tuned, 10), shade(raw, 10), `${preset.id} ${kind} 10`);
      assert.equal(shade(tuned, 60), base.toLowerCase(), `${preset.id} ${kind} 60 is the base input`);
      assert.ok(Math.abs(lightness(shade(tuned, 5)) - 0.985) < 0.004, `${preset.id} ${kind} 5 sits at L 0.985`);
      assert.ok(Math.abs(lightness(shade(tuned, 100)) - 0.9 * lightness(shade(raw, 100))) < 0.004, `${preset.id} ${kind} 100 keeps 0.9x of its lightness`);
    }
  }
});

test('tuned lightness stays strictly monotonic from shade 5 to shade 100', () => {
  const decreasing = (palette, label) => palette.forEach(({ hex }, index) => {
    if (index > 0) assert.ok(lightness(hex) < lightness(palette[index - 1].hex), `${label} ${palette[index].shade}`);
  });
  for (const preset of presets) {
    for (const whiteAnchor of [false, true]) {
      const { palettes } = themeFor(preset, { whiteAnchor });
      decreasing(palettes.named, `${preset.id} named ${whiteAnchor}`);
      decreasing(palettes.neutral, `${preset.id} neutral ${whiteAnchor}`);
    }
  }
  // Bases outside the presets, from a fixed sequence.
  let seed = 7;
  const channel = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor(40 + (seed / 4294967296) * 160).toString(16); };
  for (let index = 0; index < 40; index += 1) {
    const base = `#${channel()}${channel()}${channel()}`;
    for (const kind of ['named', 'neutral']) decreasing(generatePalette(base, kind), `${base} ${kind}`);
    decreasing(generateMonochromePalette(base), `${base} monochrome`);
    decreasing(generatePalette(base, 'neutral', { whiteAnchor: true }), `${base} neutral anchored`);
    decreasing(generateMonochromePalette(base, { whiteAnchor: true }), `${base} monochrome anchored`);
  }
  // Very light bases, where hex rounding once tied or swapped the lifted steps.
  for (const base of ['#e1e1e1', '#eaf7cd']) decreasing(generatePalette(base, 'neutral', { whiteAnchor: true }), `${base} neutral anchored`);
  for (const base of ['#fdc9f5', '#e7f8d6', '#cffe78', '#b8ff60']) decreasing(generateMonochromePalette(base, { whiteAnchor: true }), `${base} monochrome anchored`);
});

test('a moved shade keeps the neighbour lightness margin in its emitted hex', () => {
  const margin = (palette, raw, label) => palette.forEach(({ shade: number, hex }, index) => {
    if (index === 0 || index === palette.length - 1 || hex === raw[index].hex) return;
    assert.ok(lightness(palette[index - 1].hex) - lightness(hex) > 0.004, `${label} ${number} above`);
    assert.ok(lightness(hex) - lightness(palette[index + 1].hex) > 0.004, `${label} ${number} below`);
  });
  // On neutral #05f598 the search once took #577863 for shade 88, 0.0034 below shade 90: it checked the margin
  // on the candidate lightness before gamut clamping and hex rounding moved it.
  const raw = generatePalette('#05f598', 'neutral', { tune: false });
  const tuned = generatePalette('#05f598', 'neutral');
  assert.notEqual(shade(tuned, 88), '#577863');
  assert.equal(shade(tuned, 88), shade(raw, 88), 'with no emitted hex inside the margin that passes, the shade stays');
  margin(tuned, raw, '#05f598 neutral');
  let seed = 11;
  const channel = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor(5 + (seed / 4294967296) * 245).toString(16).padStart(2, '0'); };
  for (let index = 0; index < 150; index += 1) {
    const base = `#${channel()}${channel()}${channel()}`;
    for (const kind of ['named', 'neutral']) margin(generatePalette(base, kind), generatePalette(base, kind, { tune: false }), `${base} ${kind}`);
    margin(generateMonochromePalette(base), generateMonochromePalette(base, { tune: false }), `${base} monochrome`);
  }
});

const LIGHT_HALF = [5, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 40, 50, 60];
const lightHalf = (palette) => LIGHT_HALF.map((number) => shade(palette, number)).join(' ');
const darkHalf = (palette) => palette.filter(({ shade: number }) => number > 60);
// The approved ramps, unanchored and anchored, for a warm and a cool neutral and the Antique monochrome.
const anchorCases = [
  { label: 'warm', palette: (options) => generatePalette('#79716b', 'neutral', options),
    off: '#fbfaf8 #f6f3f1 #f3f0ed #efece9 #ece8e5 #e8e4e2 #e5e1dd #e1ddd9 #ddd9d5 #d9d4d1 #d5d0cc #d1ccc8 #bab4af #8f8884 #79716b',
    on: '#ffffff #fbfaf8 #f9f6f3 #f5f2ef #f2eeeb #eeeae8 #ebe7e3 #e7e3df #e3dfda #ded9d6 #dad5d1 #d6d1cd #beb8b3 #98918c #79716b' },
  { label: 'cool', palette: (options) => generatePalette('#5b6770', 'neutral', options),
    off: '#f9fafc #f1f4f6 #edf0f3 #e9edf0 #e5e9ec #e0e5e9 #dce1e5 #d7dde1 #d3d9dd #ced4d9 #c9d0d5 #c4cbd1 #abb4bb #818b93 #5b6770',
    on: '#ffffff #f9fafc #f3f6f9 #eff3f6 #ebeff2 #e6ebef #e2e7eb #dde3e7 #d8dee2 #d3d9de #ced5da #c9d0d6 #adb6bd #88939b #5b6770' },
  { label: 'Antique monochrome', palette: (options) => generateMonochromePalette('#936400', options),
    off: '#fcfaf7 #f9f3eb #f7efe5 #f5ebde #f2e7d7 #f0e3d1 #eedfca #ebdbc3 #ead7bd #e6d2b5 #e3cdae #e1c8a7 #cfae80 #ab8346 #936400',
    on: '#ffffff #fcfaf7 #fdf5eb #fbf1e4 #f8eddd #f6e9d7 #f4e5d0 #f1e1c9 #f0dcc2 #ebd7ba #e8d2b3 #e6cdac #d3b284 #b48b4f #936400' },
];

test('the white anchor makes shade 5 white and lifts the light end to the tuned shade 5, in neutral and monochrome palettes', () => {
  for (const { label, palette, off, on } of anchorCases) {
    const unanchored = palette();
    const anchored = palette({ whiteAnchor: true });
    assert.equal(lightHalf(unanchored), off, `${label} unanchored`);
    assert.equal(lightHalf(anchored), on, `${label} anchored`);
    assert.equal(shade(anchored, 10), shade(unanchored, 5), `${label} 10 is the unanchored tuned shade 5`);
    assert.deepEqual(darkHalf(anchored), darkHalf(unanchored), `${label} 70 and darker`);
  }
  // In monochrome, one palette serves brand and neutral, so the brand's light steps lift too.
  const antique = presets.find(({ id }) => id === 'mono-antique');
  assert.equal(shade(themeFor(antique, { whiteAnchor: true }).palettes.named, 10), '#fcfaf7');
  assert.equal(shade(themeFor(harbour, { whiteAnchor: true }).palettes.named, 5), '#f7fbfc', 'a standard named palette has no anchor');
});

test('on the raw ladder the anchor lifts shades 10 to 50 in order and leaves 60 and darker alone', () => {
  let seed = 5;
  const channel = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor(40 + (seed / 4294967296) * 160).toString(16); };
  const bases = [...presets.map(({ neutralColor }) => neutralColor), ...Array.from({ length: 40 }, () => `#${channel()}${channel()}${channel()}`)];
  for (const base of bases) {
    for (const [kind, palette] of [['neutral', (options) => generatePalette(base, 'neutral', options)], ['monochrome', (options) => generateMonochromePalette(base, options)]]) {
      const raw = palette({ tune: false });
      const lifted = palette({ whiteAnchor: true, tune: false });
      assert.equal(shade(lifted, 5), '#ffffff');
      assert.equal(shade(lifted, 10), shade(palette(), 5), `${base} ${kind} 10`);
      lifted.forEach(({ shade: number, hex }, index) => {
        if (number >= 60) return assert.equal(hex, raw[index].hex, `${base} ${kind} ${number} unchanged`);
        if (number < 10) return;
        assert.ok(lightness(hex) > lightness(raw[index].hex), `${base} ${kind} ${number} lighter`);
        assert.ok(lightness(hex) > lightness(lifted[index + 1].hex), `${base} ${kind} ${number} above ${lifted[index + 1].shade}`);
      });
    }
  }
  // A near-white base leaves no light end to stretch: only shade 5 changes, where the lift would turn steps black
  // (#ffffff) or mid grey (#fdfdfd).
  for (const base of ['#ffffff', '#fdfdfd']) {
    for (const palette of [(options) => generatePalette(base, 'neutral', options), (options) => generateMonochromePalette(base, options)]) {
      assert.deepEqual(palette({ whiteAnchor: true, tune: false }).slice(1), palette({ tune: false }).slice(1), base);
    }
  }
});

test('anchored presets keep endpoint contrast in both schemes and shade 100 is still darkened', () => {
  for (const algorithm of [WCAG, APCA]) {
    assert.deepEqual(presets.flatMap((preset) => themeFor(preset, { whiteAnchor: true, contrastAlgorithm: algorithm }).diagnostics.map(({ token, colorScheme = 'light' }) => `${preset.id} ${colorScheme} ${token}`)), [], algorithm);
  }
  assert.equal(shade(themeFor(harbour, { whiteAnchor: true }).palettes.neutral, 100), shade(themeFor(harbour).palettes.neutral, 100));
});

test('tuneScalePalette leaves a shade unchanged when no lightness between its neighbours passes', () => {
  // Shade 20 is boxed between the fixed shades 10 and 60, inside the grey band where neither end reaches APCA Lc 60.
  const boxed = [
    { shade: 5, hex: '#ffffff' },
    { shade: 10, hex: '#a2a2a2' },
    { shade: 20, hex: '#9c9c9c' },
    { shade: 60, hex: '#969696' },
    { shade: 100, hex: '#000000' },
  ];
  const tuned = tuneScalePalette(boxed, 'named');
  assert.deepEqual(tuned.slice(1).map(({ hex }) => hex), ['#a2a2a2', '#9c9c9c', '#969696', '#000000']);
  assert.deepEqual(tuned.map(({ shade: number }) => number), [5, 10, 20, 60, 100]);
  // With room above, the same shade moves to the nearest passing lightness between its neighbours.
  const roomy = tuneScalePalette(boxed.map((entry) => (entry.shade === 10 ? { ...entry, hex: '#f0f0f0' } : entry)), 'named');
  assert.equal(shade(roomy, 20), '#aeaeae');
  assert.ok(lightness(shade(roomy, 20)) < lightness(shade(roomy, 10)) - 0.004);
  assert.ok(lightness(shade(roomy, 20)) > lightness(shade(roomy, 60)) + 0.004, 'a darker pass below shade 60 is out of range');
  assert.throws(() => tuneScalePalette(boxed.filter((entry) => entry.shade !== 100), 'named'), /MUXUI_THEME_SCALE_PALETTE_INVALID/u);
  assert.throws(() => tuneScalePalette(boxed.filter((entry) => entry.shade !== 10), 'neutral'), /MUXUI_THEME_SCALE_PALETTE_INVALID/u);
  assert.deepEqual(tuneScalePalette([], 'named'), []);
});

test('the dark neutral canvas comes from one blackening helper that the tuner and the dark palettes share', () => {
  assert.equal(BLACKEN_WEIGHT, 0.85);
  assert.equal(blackenHex('#25211e'), '#1f1c1a');
  assert.equal(blackenHex('#ffffff'), '#d9d9d9');
  const generated = themeFor(harbour);
  const canvas = blackenHex(shade(generated.palettes.neutral, 100));
  // Dark shades that take the blackened canvas as text carry it as the same value and the mix weight.
  const dark = generated.assignmentsByMode.dark['semantic.color.neutral-60-fg'];
  assert.equal(dark.value, canvas);
  assert.equal(dark.mix.weight, BLACKEN_WEIGHT);
});
