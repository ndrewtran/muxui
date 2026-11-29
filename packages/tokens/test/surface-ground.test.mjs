import assert from 'node:assert/strict';
import test from 'node:test';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
// Every theme's solid surface colours on origin/main before surfaces were composed.
import solids from '../../../tests/fixtures/g1.0/surface-solids.json' with { type: 'json' };
import { compilePureTokenGraph } from '../src/core.mjs';
import { compileScalePresetTheme, compileThemeAuthoringDocument, composedChannels } from '../src/authoring.mjs';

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

// The largest channel difference between a surface as the browser composes it, unrounded, and a solid hex.
const composedDrift = (tokens, id, solid) => Math.max(...channels(solid).map((value, index) => Math.abs(composedChannels(tokens, id)[index] - value)));

test('every shipped theme composes opaque surfaces within 2 of 255 of its former solid colours', () => {
  assert.deepEqual(Object.keys(solids).sort(), themes.map(([id]) => id).sort());
  for (const [id, compile] of themes) {
    for (const colorScheme of ['light', 'dark']) {
      const tokens = compile(colorScheme);
      for (const [name, solid] of Object.entries(solids[id][colorScheme])) {
        const surface = `semantic.surface.${name}`;
        assert.equal(composedChannels(tokens, surface)[3], 1, `${id} ${colorScheme} ${name} is opaque`);
        assert.ok(composedDrift(tokens, surface, solid) <= 2, `${id} ${colorScheme} ${name}: ${composedChannels(tokens, surface).join(', ')} against ${solid}`);
      }
    }
  }
});

test('the fit bounds nested mixes as the browser composes them, without rounding between them', () => {
  // Mountain Meadow's dark page colour is itself a mix, so a rounded fit landed 3 of 255 off on green.
  const tokens = compileScalePresetTheme({ source, collection: 'monochrome', presetId: 'mountain-meadow', modes: { colorScheme: 'dark' } }).compiled.tokens;
  assert.ok(tokens['semantic.surface.background'].mix, 'the page colour is a nested mix');
  assert.ok(composedDrift(tokens, 'semantic.surface.subtle', solids['monochrome-mountain-meadow'].dark.subtle) <= 2);
});

test('a tinted light ramp fits its lighter surfaces to the neutral-30 tint', () => {
  // Harbour's cool neutrals: neutral-50 over the page colour drifts towards grey, neutral-30 keeps the cast.
  const tokens = compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour', modes: { colorScheme: 'light' } }).compiled.tokens;
  for (const name of ['canvas', 'raised', 'subtle', 'hover']) {
    assert.equal(tokens[`semantic.surface.${name}`].mix?.token, 'semantic.color.neutral-30', name);
  }
});

// The default theme's surfaces on origin/main: plain aliases of neutral steps, so neutral colours swapped in raw CSS flow through.
const plainSurfaces = {
  light: {
    background: 'semantic.color.neutral-5', canvas: 'semantic.color.neutral-10', raised: 'semantic.color.neutral-10',
    subtle: 'semantic.color.neutral-12', hover: 'semantic.color.neutral-14', pressed: 'reference.color.neutral-20',
    track: 'reference.color.neutral-22', disabled: 'semantic.color.neutral-40', muted: 'semantic.color.neutral-50',
    emphasis: 'semantic.color.neutral-80', strong: 'semantic.color.neutral-90', contrast: 'semantic.color.neutral-100',
  },
};
plainSurfaces.dark = { ...plainSurfaces.light, pressed: 'reference.color.neutral-70', track: 'reference.color.neutral-60' };
const cssVar = (id) => `var(--muxui-${id.replaceAll('.', '-')})`;
const emptyDocument = (id) => ({
  schema: 'muxui-theme-authoring-v1',
  id: `muxui:theme:${id}`,
  source: source.id,
  tokenContractVersion: source.tokenContractVersion,
  modes: structuredClone(source.theme.modeAxes),
  overrides: {},
});

test('the default theme declares every surface as the plain neutral-step alias it had before', () => {
  const surfaces = Object.keys(source.tokens).filter((id) => id.startsWith('semantic.surface.')).map((id) => id.slice('semantic.surface.'.length));
  assert.deepEqual(surfaces.sort(), Object.keys(plainSurfaces.light).sort());
  for (const colorScheme of ['light', 'dark']) {
    for (const [name, alias] of Object.entries(plainSurfaces[colorScheme])) {
      const definition = source.tokens[`semantic.surface.${name}`];
      const branch = { ...definition, ...definition.modes?.[`colorScheme.${colorScheme}`] };
      assert.equal(branch.alias, alias, `${colorScheme} ${name}`);
      assert.equal(branch.mix, undefined, `${colorScheme} ${name}`);
    }
  }
});

test('a document that changes no neutral colour compiles to the plain aliases', () => {
  for (const colorScheme of ['light', 'dark']) {
    const { css } = compileThemeAuthoringDocument(emptyDocument('unchanged'), { source, modes: { colorScheme } });
    for (const [name, alias] of Object.entries(plainSurfaces[colorScheme])) {
      assert.ok(css.includes(`--muxui-semantic-surface-${name}: ${cssVar(alias)};`), `${colorScheme} ${name}`);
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
  for (const [name, step] of [['canvas', 10], ['subtle', 12], ['hover', 14]]) {
    const surface = `semantic.surface.${name}`;
    assert.ok(tokens[surface].mix, `${name} is composed`);
    assert.ok(composedDrift(tokens, surface, ramp[step]) <= 2, `${name}: ${composedChannels(tokens, surface).join(', ')} against ${ramp[step]}`);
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
  }
});
