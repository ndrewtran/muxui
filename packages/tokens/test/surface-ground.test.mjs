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
const themes = [
  ['default', (colorScheme) => compilePureTokenGraph(source, { modes: { colorScheme } }).tokens],
  ...presets.map(([collection, presetId]) => [`${collection}-${presetId}`, (colorScheme) => compileScalePresetTheme({ source, collection, presetId, modes: { colorScheme } }).compiled.tokens]),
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
      const ratio = contrastOf(onPage(tokens, 'semantic.surface.track'), page);
      if (ratio < contrastOf(channels(former), page)) failures.push(`${id} ${colorScheme}: contrast ${ratio.toFixed(3)} below its former track's`);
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

test('content keeps 4.5:1 on every raised and subtle layer as it stacks, in every theme, scheme and contrast', () => {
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
        for (const layer of ['raised', 'subtle']) {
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
  dark: { hover: [n50, 0.12], pressed: [n50, 0.76], raised: [n30, 0.047], subtle: [n30, 0.144], track: ['semantic.color.neutral-60', 0.798] },
};
const neutralMix = ([token, weight]) => ({ space: 'srgb', token, color: '#00000000', weight });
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
  assert.deepEqual(surfaces.sort(), [...Object.keys(plainSurfaces.light), ...Object.keys(translucentSurfaces.light)].sort());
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
