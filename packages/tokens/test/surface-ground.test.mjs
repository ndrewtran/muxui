import assert from 'node:assert/strict';
import test from 'node:test';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
// Every theme's solid surface colours on origin/main before surfaces were composed.
import solids from '../../../tests/fixtures/g1.0/surface-solids.json' with { type: 'json' };
import { compilePureTokenGraph } from '../src/core.mjs';
import { compileScalePresetTheme, compileThemeAuthoringDocument, composedChannels, fitScaleSurface } from '../src/authoring.mjs';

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

test('the default theme declares the mixes the fit gives for its own ramp', () => {
  const { ground, tints, solids: steps } = source.theme.scale.surfaces;
  for (const colorScheme of ['light', 'dark']) {
    const tokens = compilePureTokenGraph(source, { modes: { colorScheme } }).tokens;
    for (const [id, step] of Object.entries(steps)) {
      if (step[colorScheme] === undefined) continue;
      const fit = fitScaleSurface({ ground: composedChannels(tokens, ground), solid: tokens[step[colorScheme]].value, tints: Object.fromEntries(tints.map((tint) => [tint, composedChannels(tokens, tint)])) });
      assert.deepEqual(tokens[id].mix, { space: 'srgb', token: fit.tint, color: ground, weight: fit.weight }, `${colorScheme} ${id}`);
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
  const document = {
    schema: 'muxui-theme-authoring-v1',
    id: 'muxui:theme:cool-canvas',
    source: source.id,
    tokenContractVersion: source.tokenContractVersion,
    modes: structuredClone(source.theme.modeAxes),
    overrides: { 'semantic.color.neutral-10': { type: 'color', unit: 'hex', value: '#e8ecf0' } },
  };
  const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme: 'light' } });
  assert.ok(drift(tokens['semantic.surface.canvas'].value, '#e8ecf0') <= 2, tokens['semantic.surface.canvas'].value);
  // Untouched surfaces compile from the source as before.
  assert.equal(tokens['semantic.surface.subtle'].source, 'mix');
});

test('a translucent page colour keeps every fitted surface on its opaque solid step', () => {
  const document = {
    schema: 'muxui-theme-authoring-v1',
    id: 'muxui:theme:glass-page',
    source: source.id,
    tokenContractVersion: source.tokenContractVersion,
    modes: structuredClone(source.theme.modeAxes),
    overrides: { 'semantic.surface.background': { type: 'color', unit: 'hex', value: '#f2f1f080' } },
  };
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
