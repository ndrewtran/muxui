import assert from 'node:assert/strict';
import test from 'node:test';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
// Every theme's solid surface colours on origin/main before surfaces were composed.
import solids from '../../../tests/fixtures/g1.0/surface-solids.json' with { type: 'json' };
import { compilePureTokenGraph } from '../src/core.mjs';
import { compileScalePresetTheme, compileThemeAuthoringDocument, compileThemeStylesheet, composedChannels, fitScaleSurface, getScaleContrastRatio } from '../src/authoring.mjs';

const channels = (hex) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
const drift = (left, right) => Math.max(...channels(left).map((value, index) => Math.abs(value - channels(right)[index])));
const presets = [
  ...source.theme.scale.standardPresets.map(({ id }) => ['standard', id]),
  ...source.theme.scale.monochromePresets.map(({ id }) => ['monochrome', id]),
];
// Each theme compiles once per scheme for the whole file; compiled tokens are frozen, so tests share them.
const once = (compile) => { const compiled = new Map(); return (colorScheme) => { if (!compiled.has(colorScheme)) compiled.set(colorScheme, compile(colorScheme)); return compiled.get(colorScheme); }; };
const themes = [
  ['default', once((colorScheme) => compilePureTokenGraph(source, { modes: { colorScheme } }).tokens)],
  ...presets.map(([collection, presetId]) => [`${collection}-${presetId}`, once((colorScheme) => compileScalePresetTheme({ source, collection, presetId, modes: { colorScheme } }).compiled.tokens)]),
];

// A colour composited over an opaque one, both as composedChannels gives them.
const over = (top, under) => [0, 1, 2].map((index) => top[index] * top[3] + under[index] * (1 - top[3])).concat(1);
// A surface as the browser paints it on the page colour, unrounded.
const onPage = (tokens, id) => over(composedChannels(tokens, id), composedChannels(tokens, 'semantic.surface.background'));
// The largest channel difference between a surface painted on the page colour and a solid hex.
const composedDrift = (tokens, id, solid) => Math.max(...channels(solid).map((value, index) => Math.abs(onPage(tokens, id)[index] - value)));
// Hover and pressed are not fitted: every theme keeps the source's own recipe for them.
const unfitted = ['hover', 'pressed'];
const layers = Object.keys(source.theme.scale.surfaces.layers).map((id) => id.slice('semantic.surface.'.length));
// A layer lands as near its former colour as a tint at up to 90% reaches. Where none reaches within 2 of 255, these are
// the residuals: a few steps on dark subtle and on tracks, and 10.7 on Monochrome Mauve's dark track, the widest a track
// may be and stay a tint.
const layerDrift = (id, colorScheme, name) => (id === 'monochrome-mauve' && colorScheme === 'dark' && name === 'track' ? 11
  : { 'light track': 3, 'dark subtle': 4, 'dark track': 4 }[`${colorScheme} ${name}`] ?? 2);
// A track stays a tint only within this many steps of its former colour, as authoring.mjs sets it, and these monochrome
// dark tracks, saturated beyond what a neutral tint reaches at their former contrast, stay their solid colour.
const TRACK_MATCH_LIMIT = 12;
const solidDarkTracks = ['antique', 'forest', 'mountain-meadow', 'teal', 'rosewater', 'sienna'].map((id) => `monochrome-${id}`);
const isSolidTrack = (id, colorScheme, name) => name === 'track' && colorScheme === 'dark' && solidDarkTracks.includes(id);
// WCAG 2 contrast between two opaque colours given as unrounded channels.
const contrastOf = (left, right) => {
  const luminance = (color) => [0.2126, 0.7152, 0.0722].reduce((sum, factor, index) => {
    const channel = color[index] / 255;
    return sum + factor * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
  const [lighter, darker] = [luminance(left), luminance(right)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

test('every shipped theme paints its surfaces on the page colour near its former solid colours', () => {
  assert.deepEqual(Object.keys(solids).sort(), themes.map(([id]) => id).sort());
  assert.deepEqual(layers.sort(), ['raised', 'subtle', 'track']);
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      for (const [name, solid] of Object.entries(solids[id][colorScheme])) {
        if (unfitted.includes(name)) continue;
        const surface = `semantic.surface.${name}`;
        const [alpha] = composedChannels(tokens, surface).slice(3);
        const bound = layers.includes(name) ? layerDrift(id, colorScheme, name) : 2;
        if (isSolidTrack(id, colorScheme, name)) {
          assert.equal(alpha, 1, `${id} ${colorScheme} track is solid`);
        } else if (layers.includes(name)) {
          assert.equal(tokens[surface].mix.color, '#00000000', `${id} ${colorScheme} ${name} is a tint over transparent`);
          assert.ok(alpha > 0 && alpha <= 0.9, `${id} ${colorScheme} ${name} is translucent: alpha ${alpha}`);
        } else {
          assert.equal(alpha, 1, `${id} ${colorScheme} ${name} is opaque`);
        }
        assert.ok(composedDrift(tokens, surface, solid) <= bound, `${id} ${colorScheme} ${name}: ${onPage(tokens, surface).join(', ')} against ${solid}`);
      }
    }
  }
});

test('every track is a tint at or above its former contrast and near its colour, or exactly its former solid colour', () => {
  const failures = [];
  const solidTracks = [];
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      const page = composedChannels(tokens, 'semantic.surface.background');
      const former = solids[id][colorScheme].track;
      const track = composedChannels(tokens, 'semantic.surface.track');
      const drift = composedDrift(tokens, 'semantic.surface.track', former);
      if (track[3] === 1) {
        solidTracks.push(`${id} ${colorScheme}`);
        if (drift !== 0) failures.push(`${id} ${colorScheme}: a solid track ${drift} off its former colour`);
        continue;
      }
      // The floor holds for the exact composite and as the track is painted: that composite rounded to bytes, and the
      // native hex, whose alpha is a byte too, composited and rounded.
      const floor = contrastOf(channels(former), page);
      const nativeAlpha = Number.parseInt(tokens['semantic.surface.track'].value.slice(7, 9), 16) / 255;
      const painted = {
        exact: onPage(tokens, 'semantic.surface.track'),
        web: onPage(tokens, 'semantic.surface.track').map(Math.round),
        native: over([...track.slice(0, 3), nativeAlpha], page).map(Math.round),
      };
      for (const [target, color] of Object.entries(painted)) {
        const ratio = contrastOf(color, page);
        if (ratio < floor) failures.push(`${id} ${colorScheme}: ${target} contrast ${ratio.toFixed(5)} below its former track's ${floor.toFixed(5)}`);
      }
      if (drift > TRACK_MATCH_LIMIT) failures.push(`${id} ${colorScheme}: a tint ${drift.toFixed(1)} off its former colour`);
    }
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(solidTracks.sort(), solidDarkTracks.map((id) => `${id} dark`).sort());
});

test('a layer keeps the tint and weight of the surface it replaced wherever that fit reached its colour', () => {
  // Monochrome Mountain Meadow's dark subtle was a solid step, out of reach of every tint; its canvas was fitted.
  const tokens = compileScalePresetTheme({ source, collection: 'monochrome', presetId: 'mountain-meadow', modes: { colorScheme: 'dark' } }).compiled.tokens;
  const { mix: canvas } = tokens['semantic.surface.canvas'];
  assert.deepEqual(tokens['semantic.surface.raised'].mix, { ...canvas, color: '#00000000' });
  assert.equal(tokens['semantic.surface.subtle'].mix.token, canvas.token);
});

// Text on each layer as it stacks: on the page colour and on canvas, inside a subtle or raised layer, and over an inverted
// strong surface. More contrast changes no surface or text colour, so it is checked as well as standard. Field and indicator
// borders are not held to 3:1 here: they stay under it on the opaque surfaces too.
// Known limit: in dark, strong is a light surface that a raised or subtle tint darkens, so on-strong text there reaches
// about 3:1, for large text and UI only. It was lower on the former solid surfaces; this floor keeps it from slipping.
const DARK_ON_STRONG_FLOOR = 3;

test('content keeps 4.5:1 on every raised, faint and subtle layer as it stacks, in every theme, scheme and contrast', () => {
  const failures = [];
  const ratio = (text, ground) => getScaleContrastRatio(toHex(over(text, ground)), toHex(ground));
  for (const [id] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      for (const contrast of ['standard', 'more']) {
        const modes = { colorScheme, contrast };
        const tokens = id === 'default' ? compilePureTokenGraph(source, { modes }).tokens
          : compileScalePresetTheme({ source, collection: id.split('-')[0], presetId: id.slice(id.indexOf('-') + 1), modes }).compiled.tokens;
        const color = (name) => composedChannels(tokens, `semantic.${name}`);
        const page = color('surface.background');
        const grounds = {
          page,
          canvas: over(color('surface.canvas'), page),
          'subtle panel': over(color('surface.subtle'), page),
          'raised panel': over(color('surface.raised'), page),
        };
        for (const layer of ['raised', 'faint', 'subtle']) {
          for (const [under, ground] of Object.entries(grounds)) {
            const surface = over(color(`surface.${layer}`), ground);
            for (const text of ['content.default', 'content.muted']) {
              if (ratio(color(text), surface) < 4.5) failures.push(`${id} ${colorScheme} ${contrast}: ${text} on ${layer} over ${under} is ${ratio(color(text), surface).toFixed(2)}`);
            }
          }
          const onStrong = over(color(`surface.${layer}`), over(color('surface.strong'), page));
          const floor = colorScheme === 'light' ? 4.5 : DARK_ON_STRONG_FLOOR;
          if (ratio(color('content.on-strong'), onStrong) < floor) failures.push(`${id} ${colorScheme} ${contrast}: content.on-strong on ${layer} over strong is ${ratio(color('content.on-strong'), onStrong).toFixed(2)}`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the fit bounds nested mixes as the browser composes them, without rounding between them', () => {
  // Mountain Meadow's dark page colour is itself a mix, so a rounded fit landed 3 of 255 off on green.
  const tokens = compileScalePresetTheme({ source, collection: 'monochrome', presetId: 'mountain-meadow', modes: { colorScheme: 'dark' } }).compiled.tokens;
  assert.ok(tokens['semantic.surface.background'].mix, 'the page colour is a nested mix');
  assert.ok(composedDrift(tokens, 'semantic.surface.canvas', solids['monochrome-mountain-meadow'].dark.canvas) <= 2);
});

test('a tinted light ramp fits its lighter surfaces to the neutral-30 tint', () => {
  // Harbour's cool neutrals: neutral-50 over the page colour drifts towards grey, neutral-30 keeps the cast.
  const tokens = compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour', modes: { colorScheme: 'light' } }).compiled.tokens;
  for (const name of ['canvas', 'raised', 'subtle']) {
    assert.equal(tokens[`semantic.surface.${name}`].mix?.token, 'semantic.color.neutral-30', name);
  }
});

test('every preset leaves hover and pressed to the source definition', () => {
  for (const [collection, presetId] of presets) {
    for (const colorScheme of ['light', 'dark']) {
      const { compiled, generated } = compileScalePresetTheme({ source, collection, presetId, modes: { colorScheme } });
      const sourceTokens = compilePureTokenGraph(source, { modes: { colorScheme } }).tokens;
      for (const name of unfitted) {
        const id = `semantic.surface.${name}`;
        assert.equal(Object.hasOwn(generated.surfacesByMode[colorScheme], id), false, `${presetId} ${colorScheme} ${name} is not fitted`);
        assert.deepEqual(compiled.tokens[id].mix, sourceTokens[id].mix, `${presetId} ${colorScheme} ${name}`);
      }
    }
  }
});

// The default theme's opaque surfaces: plain aliases of neutral steps, so neutral colours swapped in raw CSS flow through.
const plainSurfaces = {
  light: {
    background: 'semantic.color.neutral-5', canvas: 'semantic.color.neutral-10', disabled: 'semantic.color.neutral-40',
    muted: 'semantic.color.neutral-50', emphasis: 'semantic.color.neutral-80', strong: 'semantic.color.neutral-90',
    contrast: 'semantic.color.neutral-100',
  },
};
plainSurfaces.dark = plainSurfaces.light;
// The translucent surfaces: a neutral step over transparency, so each follows its swapped step. Hover and pressed are
// the mid neutral; raised, subtle and track are neutral-30 (neutral-60 for the dark track) at the weight that lands on
// their former step over the page colour.
const n30 = 'semantic.color.neutral-30';
const n50 = 'semantic.color.neutral-50';
const translucentSurfaces = {
  light: { hover: [n50, 0.16], pressed: [n50, 0.3], raised: [n30, 0.126], subtle: [n30, 0.211], track: [n30, 0.652] },
  dark: { hover: [n50, 0.12], pressed: [n50, 0.76], raised: [n30, 0.047], subtle: [n30, 0.144], track: ['semantic.color.neutral-60', 0.799] },
};
// Faint is raised itself at 50% over transparency in every scheme, so it follows whatever raised is.
const faintMix = { space: 'srgb', token: 'semantic.surface.raised', color: '#00000000', weight: 0.5 };
// Raised's opaque token: raised's own tint and weight over the page colour.
const opaqueSurfaces = { light: { 'raised-opaque': translucentSurfaces.light.raised }, dark: { 'raised-opaque': translucentSurfaces.dark.raised } };
const neutralMix = ([token, weight], color = '#00000000') => ({ space: 'srgb', token, color, weight });
const toHex = (color) => `#${color.slice(0, 3).map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
const cssVar = (id) => `var(--muxui-${id.replaceAll('.', '-')})`;
const emptyDocument = (id) => ({
  schema: 'muxui-theme-authoring-v1',
  id: `muxui:theme:${id}`,
  source: source.id,
  tokenContractVersion: source.tokenContractVersion,
  modes: structuredClone(source.theme.modeAxes),
  overrides: {},
});

test('the default theme declares every opaque surface as a plain neutral-step alias, and every translucent one over transparency', () => {
  const surfaces = Object.keys(source.tokens).filter((id) => id.startsWith('semantic.surface.')).map((id) => id.slice('semantic.surface.'.length));
  assert.deepEqual(surfaces.sort(), [...Object.keys(plainSurfaces.light), ...Object.keys(translucentSurfaces.light), ...Object.keys(opaqueSurfaces.light), 'faint'].sort());
  assert.deepEqual({ mix: source.tokens['semantic.surface.faint'].mix, modes: source.tokens['semantic.surface.faint'].modes }, { mix: faintMix, modes: undefined });
  for (const colorScheme of ['light', 'dark']) {
    const branchOf = (name) => {
      const definition = source.tokens[`semantic.surface.${name}`];
      const { mix, alias } = definition.modes?.[`colorScheme.${colorScheme}`] ?? definition;
      return { mix, alias };
    };
    for (const [name, alias] of Object.entries(plainSurfaces[colorScheme])) {
      assert.deepEqual(branchOf(name), { mix: undefined, alias }, `${colorScheme} ${name}`);
    }
    for (const [name, recipe] of Object.entries(translucentSurfaces[colorScheme])) {
      assert.deepEqual(branchOf(name), { mix: neutralMix(recipe), alias: undefined }, `${colorScheme} ${name}`);
    }
    for (const [name, recipe] of Object.entries(opaqueSurfaces[colorScheme])) {
      assert.deepEqual(branchOf(name), { mix: neutralMix(recipe, 'semantic.surface.background'), alias: undefined }, `${colorScheme} ${name}`);
    }
  }
});

test('a document that changes no neutral colour compiles to the plain aliases and the source layers', () => {
  for (const colorScheme of ['light', 'dark']) {
    const { css } = compileThemeAuthoringDocument(emptyDocument('unchanged'), { source, modes: { colorScheme } });
    for (const [name, alias] of Object.entries(plainSurfaces[colorScheme])) {
      assert.ok(css.includes(`--muxui-semantic-surface-${name}: ${cssVar(alias)};`), `${colorScheme} ${name}`);
    }
    for (const [name, [token, weight]] of Object.entries(translucentSurfaces[colorScheme])) {
      const recipe = `color-mix(in srgb, ${cssVar(token)} ${Math.round(weight * 1000) / 10}%, #00000000)`;
      assert.ok(css.includes(`--muxui-semantic-surface-${name}: ${recipe};`), `${colorScheme} ${name}`);
    }
    for (const [name, [token, weight]] of Object.entries(opaqueSurfaces[colorScheme])) {
      const recipe = `color-mix(in srgb, ${cssVar(token)} ${Math.round(weight * 1000) / 10}%, ${cssVar('semantic.surface.background')})`;
      assert.ok(css.includes(`--muxui-semantic-surface-${name}: ${recipe};`), `${colorScheme} ${name}`);
    }
    assert.ok(css.includes(`--muxui-semantic-surface-faint: color-mix(in srgb, ${cssVar('semantic.surface.raised')} 50%, #00000000);`), `${colorScheme} faint`);
  }
});

test("a Scale document's own surface value wins over the generated one", () => {
  const { document, generated } = compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour' });
  const authored = {
    ...document,
    overrides: {
      ...document.overrides,
      'semantic.surface.canvas': { type: 'color', unit: 'hex', value: '#ffffff', mix: { space: 'srgb', token: 'semantic.color.neutral-100', color: 'semantic.surface.background', weight: 0.1 } },
      'semantic.surface.raised': { type: 'color', unit: 'hex', value: '#123456' },
    },
  };
  for (const colorScheme of ['light', 'dark']) {
    const { tokens, css } = compileThemeAuthoringDocument(authored, { source, modes: { colorScheme } });
    assert.equal(tokens['semantic.surface.canvas'].mix.token, 'semantic.color.neutral-100');
    assert.equal(tokens['semantic.surface.canvas'].mix.weight, 0.1);
    assert.match(css, /--muxui-semantic-surface-canvas: color-mix\(in srgb, var\(--muxui-semantic-color-neutral-100\) 10%, var\(--muxui-semantic-surface-background\)\);/u);
    assert.equal(tokens['semantic.surface.raised'].value, '#123456');
    // An opaque raised is its own opaque colour.
    assert.equal(tokens['semantic.surface.raised-opaque'].value, '#123456');
    // Surfaces the document leaves alone keep the generated fit.
    assert.deepEqual(tokens['semantic.surface.subtle'].mix, generated.surfacesByMode[colorScheme]['semantic.surface.subtle'].mix);
  }
});

test('a document without Scale inputs fits surfaces to its own neutral steps', () => {
  // A cool ramp: the default tints cannot reach it, so a fit to the default greys would fail.
  const ramp = { 5: '#f7f9fa', 10: '#f1f4f6', 12: '#edf0f3', 14: '#e9edf0', 50: '#7f8a96', 90: '#232a31', 100: '#0f1317' };
  const overrides = Object.fromEntries(Object.entries(ramp).map(([step, value]) => [`semantic.color.neutral-${step}`, { type: 'color', unit: 'hex', value }]));
  const { tokens } = compileThemeAuthoringDocument({ ...emptyDocument('cool-canvas'), overrides }, { source, modes: { colorScheme: 'light' } });
  for (const [name, step] of [['canvas', 10], ['subtle', 12]]) {
    const surface = `semantic.surface.${name}`;
    assert.ok(tokens[surface].mix, `${name} is composed`);
    assert.ok(composedDrift(tokens, surface, ramp[step]) <= 2, `${name}: ${onPage(tokens, surface).join(', ')} against ${ramp[step]}`);
  }
});

test('a translucent page colour keeps every fitted surface on its opaque solid step', () => {
  const document = { ...emptyDocument('glass-page'), overrides: { 'semantic.surface.background': { type: 'color', unit: 'hex', value: '#f2f1f080' } } };
  for (const colorScheme of ['light', 'dark']) {
    const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme } });
    for (const [id, steps] of Object.entries(source.theme.scale.surfaces.solids)) {
      if (steps[colorScheme] === undefined) continue;
      assert.equal(tokens[id].mix, undefined, `${colorScheme} ${id} falls back to solid`);
      assert.equal(tokens[id].value, tokens[steps[colorScheme]].value, `${colorScheme} ${id}`);
      assert.equal(composedChannels(tokens, id)[3], 1, `${colorScheme} ${id} is opaque`);
    }
    // No tint fits over a translucent page colour, so each layer is its solid step too.
    for (const [id, steps] of Object.entries(source.theme.scale.surfaces.layers)) {
      assert.equal(tokens[id].mix.weight, 1, `${colorScheme} ${id} is solid`);
      assert.equal(tokens[id].value, tokens[steps[colorScheme]].value, `${colorScheme} ${id}`);
    }
  }
});

test('a tint on the far side of the page colour from the step is no candidate', () => {
  // Only a negative weight of the darker tint reaches the lighter step, which is no mix.
  assert.equal(fitScaleSurface({ ground: [128, 128, 128, 1], solid: '#f0f0f0', tints: { darker: [40, 40, 40, 1] }, maxWeight: 0.9 }), null);
});

test('the weight cap is a number from 0 to 1, floored to the thousandths the fit searches', () => {
  // Black over white reaches black only at full weight, so the fit stops at the cap.
  const fit = (maxWeight) => fitScaleSurface({ ground: [255, 255, 255, 1], solid: '#000000', tints: { black: [0, 0, 0, 1] }, maxWeight });
  assert.equal(fit(0.1255).weight, 0.125);
  // 0.3 * 0.39 is 0.11699999999999999, which times 1000 rounds up to 117: the fit still stays under it.
  assert.equal(fit(0.3 * 0.39).weight, 0.116);
  assert.equal(fit(0.9).weight, 0.9);
  assert.equal(fit(1).weight, 1);
  for (const maxWeight of [2, -0.1, Number.NaN, Number.POSITIVE_INFINITY, '0.5', null]) {
    assert.throws(() => fit(maxWeight), { message: 'MUXUI_THEME_NUMBER_INVALID: maxWeight' }, String(maxWeight));
  }
});

test('a page colour no neutral tint reaches compiles, with each layer a near tint or its solid step', () => {
  for (const page of ['#eeeeee', '#1a1a1a']) {
    const document = { ...emptyDocument('far-page'), overrides: { 'semantic.surface.background': { type: 'color', unit: 'hex', value: page } } };
    const { css } = compileThemeStylesheet(document, { source });
    assert.doesNotMatch(css, /NaN| -\d/u, `${page}: no invalid colour or negative weight`);
    for (const colorScheme of ['light', 'dark']) {
      const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme } });
      for (const [id, steps] of Object.entries(source.theme.scale.surfaces.layers)) {
        const { mix, value } = tokens[id];
        assert.match(value, /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/u, `${page} ${colorScheme} ${id}`);
        assert.ok(mix.weight > 0 && mix.weight <= 1, `${page} ${colorScheme} ${id}: weight ${mix.weight}`);
        if (mix.weight === 1) assert.equal(value, tokens[steps[colorScheme]].value, `${page} ${colorScheme} ${id} is its solid step`);
        else assert.ok(composedDrift(tokens, id, tokens[steps[colorScheme]].value) <= TRACK_MATCH_LIMIT, `${page} ${colorScheme} ${id} is a near tint`);
      }
    }
  }
});

test('raised and subtle stay solid where no tint comes near them, and are tints in every shipped theme', () => {
  // A black page in light: neutral-30 at the 90% cap would land about 60 off, with raised and subtle out of order.
  const document = { ...emptyDocument('black-page'), overrides: { 'semantic.surface.background': { type: 'color', unit: 'hex', value: '#000000' } } };
  const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme: 'light' } });
  for (const [name, step] of [['raised', 'semantic.color.neutral-10'], ['subtle', 'semantic.color.neutral-12']]) {
    assert.equal(tokens[`semantic.surface.${name}`].mix.weight, 1, `${name} is solid`);
    assert.equal(tokens[`semantic.surface.${name}`].value, tokens[step].value, name);
  }
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      for (const name of ['raised', 'subtle']) assert.ok(composedChannels(tokens, `semantic.surface.${name}`)[3] < 1, `${id} ${colorScheme} ${name} is a tint`);
    }
  }
});

// Every layer that names an opaque token, as the source lists it.
const opaqueLayers = Object.entries(source.theme.scale.surfaces.layers).flatMap(([id, { opaque }]) => (opaque === undefined ? [] : [[id, opaque]]));
// An opaque token is its layer composited on the page colour: opaque, and per channel within rounding of the composite.
const opaqueFailures = (tokens, label) => opaqueLayers.flatMap(([layer, opaque]) => {
  const expected = onPage(tokens, layer);
  const actual = composedChannels(tokens, opaque);
  const off = [0, 1, 2].map((index) => Math.abs(actual[index] - expected[index]));
  return [
    ...(actual[3] === 1 ? [] : [`${label} ${opaque}: alpha ${actual[3]}`]),
    ...(Math.max(...off) <= 0.5 ? [] : [`${label} ${opaque}: ${actual.join(', ')} against ${expected.join(', ')}`]),
    ...(drift(tokens[opaque].value, toHex(expected)) <= 1 ? [] : [`${label} ${opaque}: value ${tokens[opaque].value} against ${toHex(expected)}`]),
  ];
});
const page = (id, value) => ({ ...emptyDocument(id), overrides: { 'semantic.surface.background': { type: 'color', unit: 'hex', value } } });

test('raised-opaque is raised composited on the page colour in every shipped theme and scheme', () => {
  assert.deepEqual(opaqueLayers, [['semantic.surface.raised', 'semantic.surface.raised-opaque']]);
  const failures = [];
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      failures.push(...opaqueFailures(tokens, `${id} ${colorScheme}`));
      // Over an opaque page colour it is raised's own tint at raised's weight, never a recipe of its own.
      assert.deepEqual(tokens['semantic.surface.raised-opaque'].mix, { ...tokens['semantic.surface.raised'].mix, color: 'semantic.surface.background' }, `${id} ${colorScheme}`);
    }
  }
  for (const [collection, presetId] of presets) {
    const { generated } = compileScalePresetTheme({ source, collection, presetId });
    for (const colorScheme of ['light', 'dark']) {
      const fitted = generated.surfacesByMode[colorScheme];
      assert.deepEqual(fitted['semantic.surface.raised-opaque'].mix, { ...fitted['semantic.surface.raised'].mix, color: 'semantic.surface.background' }, `${collection}-${presetId} ${colorScheme} surfacesByMode`);
    }
  }
  assert.deepEqual(failures, []);
});

const cool = { 5: '#f7f9fa', 10: '#f1f4f6', 12: '#edf0f3', 14: '#e9edf0', 50: '#7f8a96', 90: '#232a31', 100: '#0f1317' };
// Consumer themes that move raised's fit, each compiled in both schemes.
const consumerDocuments = [
  // Solid raised: a black page in light, a translucent page, and pages no neutral tint reaches.
  page('black-page', '#000000'), page('glass-page', '#f2f1f080'), page('far-light', '#eeeeee'), page('far-dark', '#1a1a1a'),
  // Unusual opaque page colours a consumer might choose.
  page('plum-page', '#2b1d3a'), page('cream-page', '#fff4d6'), page('mint-page', '#d9f2e6'),
  // A theme of its own neutral steps.
  { ...emptyDocument('cool-neutrals'), overrides: Object.fromEntries(Object.entries(cool).map(([step, value]) => [`semantic.color.neutral-${step}`, { type: 'color', unit: 'hex', value }])) },
];

test('raised-opaque follows raised where it is solid, and over any page colour a consumer theme compiles', () => {
  const documents = consumerDocuments;
  const failures = [];
  let solid = 0;
  for (const document of documents) {
    for (const colorScheme of ['light', 'dark']) {
      const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme } });
      failures.push(...opaqueFailures(tokens, `${document.id} ${colorScheme}`));
      if (tokens['semantic.surface.raised'].mix.weight === 1) {
        solid += 1;
        // Where raised is its solid step, raised-opaque is that step, with the same recipe.
        assert.deepEqual(tokens['semantic.surface.raised-opaque'].mix, tokens['semantic.surface.raised'].mix, `${document.id} ${colorScheme}`);
        assert.equal(tokens['semantic.surface.raised-opaque'].value, tokens[source.theme.scale.surfaces.layers['semantic.surface.raised'][colorScheme]].value, `${document.id} ${colorScheme}`);
      }
    }
    // The stylesheet declares it in each of its four blocks, as the compiled token.
    const { css, tokenIds } = compileThemeStylesheet(document, { source });
    assert.ok(tokenIds.includes('semantic.surface.raised-opaque'), `${document.id} declares raised-opaque`);
    assert.equal(css.match(/--muxui-semantic-surface-raised-opaque: /gu)?.length, 4, document.id);
  }
  assert.ok(solid >= 3, `the documents cover solid raised (${solid} cases)`);
  assert.deepEqual(failures, []);
});

test("a document's own raised moves raised-opaque, and raised-opaque cannot be overridden on its own", () => {
  const raised = (override, extra = {}) => ({ ...emptyDocument('own-raised'), overrides: { 'semantic.surface.raised': { type: 'color', unit: 'hex', ...override }, ...extra } });
  const tint = { value: '#232a311a', mix: { space: 'srgb', token: 'semantic.color.neutral-90', color: '#00000000', weight: 0.1 } };
  const cases = {
    'an opaque colour': raised({ value: '#123456' }),
    'a translucent colour': raised({ value: '#12345680' }),
    'a tint over transparent': raised(tint),
    'a tint over transparent on an unusual page': raised(tint, { 'semantic.surface.background': { type: 'color', unit: 'hex', value: '#2b1d3a' } }),
    // A translucent tint at a weight is no tint over the page colour, so it is composited instead.
    'a translucent tint over transparent': raised({ value: '#79716b0a', mix: { space: 'srgb', token: 'semantic.surface.hover', color: '#00000000', weight: 0.4 } }),
  };
  const failures = [];
  for (const [name, document] of Object.entries(cases)) {
    for (const colorScheme of ['light', 'dark']) {
      const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme } });
      failures.push(...opaqueFailures(tokens, `${name} ${colorScheme}`));
    }
  }
  assert.deepEqual(failures, []);
  const tinted = compileThemeAuthoringDocument(cases['a tint over transparent'], { source, modes: { colorScheme: 'light' } }).tokens;
  assert.deepEqual(tinted['semantic.surface.raised-opaque'].mix, { space: 'srgb', token: 'semantic.color.neutral-90', color: 'semantic.surface.background', weight: 0.1 });
  const own = { ...emptyDocument('own-opaque'), overrides: { 'semantic.surface.raised-opaque': { type: 'color', unit: 'hex', value: '#ffffff' } } };
  assert.throws(() => compileThemeAuthoringDocument(own, { source }), /MUXUI_THEME_DERIVED_TOKEN: semantic\.surface\.raised-opaque/u);
  assert.throws(() => compileThemeStylesheet(own, { source }), /MUXUI_THEME_DERIVED_TOKEN/u);
});


// Faint is raised at half strength: raised's colour and half its alpha, unrounded, and its hex value within a step of
// that, with float slack on the rounding bound.
const hexChannelsWithAlpha = (hex) => [...channels(hex), hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) : 255];
const faintFailures = (tokens, label) => {
  const raised = composedChannels(tokens, 'semantic.surface.raised');
  const faint = composedChannels(tokens, 'semantic.surface.faint');
  const value = hexChannelsWithAlpha(tokens['semantic.surface.faint'].value);
  const offColour = Math.max(...[0, 1, 2].map((index) => Math.abs(faint[index] - raised[index])));
  const offValue = Math.max(...[0, 1, 2].map((index) => Math.abs(value[index] - raised[index])), Math.abs(value[3] - (raised[3] / 2) * 255));
  return [
    ...(offColour <= 1e-9 && Math.abs(faint[3] - raised[3] / 2) <= 1e-9 ? [] : [`${label} faint: ${faint.join(', ')} against raised ${raised.join(', ')} at half alpha`]),
    ...(offValue <= 1 + 1e-9 ? [] : [`${label} faint: value ${tokens['semantic.surface.faint'].value} against raised ${raised.join(', ')} at half alpha`]),
  ];
};

test('faint is raised at half alpha in every shipped theme and scheme', () => {
  const failures = [];
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      assert.deepEqual(tokens['semantic.surface.faint'].mix, faintMix, `${id} ${colorScheme}`);
      failures.push(...faintFailures(tokens, `${id} ${colorScheme}`));
    }
  }
  assert.deepEqual(failures, []);
});

test('faint follows raised wherever a consumer theme moves it, and a document may override faint on its own', () => {
  const raised = (override) => ({ ...emptyDocument('own-raised'), overrides: { 'semantic.surface.raised': { type: 'color', unit: 'hex', ...override } } });
  const documents = {
    ...Object.fromEntries(consumerDocuments.map((document) => [document.id, document])),
    'a tint over transparent': raised({ value: '#c1bebb38', mix: { space: 'srgb', token: n30, color: '#00000000', weight: 0.219 } }),
    'an opaque hex': raised({ value: '#123456' }),
    'a translucent hex': raised({ value: '#12345680' }),
    'a translucent tint over transparent': raised({ value: '#79716b0a', mix: { space: 'srgb', token: 'semantic.surface.hover', color: '#00000000', weight: 0.4 } }),
  };
  const failures = [];
  let solid = 0;
  for (const [name, document] of Object.entries(documents)) {
    for (const colorScheme of ['light', 'dark']) {
      const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme } });
      if (tokens['semantic.surface.raised'].mix?.weight === 1) solid += 1;
      failures.push(...faintFailures(tokens, `${name} ${colorScheme}`));
    }
    // Every block of the stylesheet declares faint as raised at 50%, so it resolves against that block's raised.
    const { css } = compileThemeStylesheet(document, { source });
    assert.equal(css.match(/--muxui-semantic-surface-faint: color-mix\(in srgb, var\(--muxui-semantic-surface-raised\) 50%, #00000000\);/gu)?.length, 4, name);
  }
  assert.ok(solid >= 3, `the documents cover solid raised (${solid} cases)`);
  assert.deepEqual(failures, []);
  // Raised as neutral-30 at 21.9% gives faint at 10.95%.
  const tinted = compileThemeAuthoringDocument(documents['a tint over transparent'], { source, modes: { colorScheme: 'light' } }).tokens;
  assert.ok(Math.abs(composedChannels(tinted, 'semantic.surface.faint')[3] - 0.1095) < 1e-9);
  assert.equal(compileThemeAuthoringDocument(documents['an opaque hex'], { source }).tokens['semantic.surface.faint'].value, '#12345680');
  assert.equal(compileThemeAuthoringDocument(documents['a translucent hex'], { source }).tokens['semantic.surface.faint'].value, '#12345640');
  // Faint is an ordinary theme token: a document's own value for it wins.
  const own = { ...emptyDocument('own-faint'), overrides: { 'semantic.surface.faint': { type: 'color', unit: 'hex', value: '#abcdef20' } } };
  for (const colorScheme of ['light', 'dark']) {
    const { tokens } = compileThemeAuthoringDocument(own, { source, modes: { colorScheme } });
    assert.equal(tokens['semantic.surface.faint'].value, '#abcdef20', colorScheme);
    assert.equal(tokens['semantic.surface.faint'].mix, undefined, colorScheme);
  }
  assert.match(compileThemeStylesheet(own, { source }).css, /--muxui-semantic-surface-faint: #abcdef20;/u);
});

test('a translucent neutral step stays as it is in the fit, and raised-opaque composites it on the page colour', () => {
  // canvas is a solid and raised a layer on neutral-10, so both would otherwise be fitted to its colour without its alpha.
  const document = { ...emptyDocument('clear-step'), overrides: { 'semantic.color.neutral-10': { type: 'color', unit: 'hex', value: '#c5c2bf00' } } };
  for (const colorScheme of ['light', 'dark']) {
    const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme } });
    const page = tokens['semantic.surface.background'].value;
    assert.equal(tokens['semantic.surface.canvas'].value, '#c5c2bf00', `${colorScheme} canvas`);
    assert.equal(composedChannels(tokens, 'semantic.surface.canvas')[3], 0, `${colorScheme} canvas is transparent`);
    assert.deepEqual(tokens['semantic.surface.raised'].mix, { space: 'srgb', token: 'semantic.color.neutral-10', color: 'semantic.surface.background', weight: 1 }, `${colorScheme} raised`);
    assert.equal(composedChannels(tokens, 'semantic.surface.raised')[3], 0, `${colorScheme} raised is transparent`);
    // Nothing is painted over the page colour, so the opaque surface is the page colour.
    assert.equal(tokens['semantic.surface.raised-opaque'].value, page, `${colorScheme} raised-opaque`);
  }
});

// A colour as one hex, rounded once: six digits when opaque, eight otherwise.
const hexOf = (color) => `#${[...color.slice(0, 3), color[3] * 255].map((value) => Math.round(value).toString(16).padStart(2, '0')).slice(0, Math.round(color[3] * 255) === 255 ? 3 : 4).join('')}`;

test("nested mixes round once, so a colour's hex is what the browser composes", () => {
  // The review's cases: Chrome paints Harbour dark raised-opaque #25211e and Harbour light faint at alpha 0x11.
  const native = (colorScheme) => compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour', target: 'native.ios', modes: { colorScheme } }).compiled.tokens;
  assert.equal(native('dark')['semantic.surface.raised-opaque'].value, '#25211e');
  assert.equal(native('light')['semantic.surface.faint'].value, '#d1ccc811');
  const failures = [];
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      for (const [tokenId, token] of Object.entries(tokens)) {
        if (token.type !== 'color') continue;
        const exact = hexOf(composedChannels(tokens, tokenId));
        if (token.value !== exact) failures.push(`${id} ${colorScheme} ${tokenId}: ${token.value}, composed ${exact}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});
