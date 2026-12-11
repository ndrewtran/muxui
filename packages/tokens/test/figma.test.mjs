import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { canonicalJson, parseJsonStrict } from '@muxui/schema';
import { TokenContractError, compileTokenGraph, compileWebTheme } from '../src/index.mjs';
import { FIGMA_NAME_SEGMENT, compileFigmaExport } from '../src/figma.mjs';

const source = parseJsonStrict(await readFile(
  new URL('../../../catalog/tokens/default-theme.json', import.meta.url),
  'utf8',
));
const document = compileFigmaExport({ source });
const variableById = new Map(document.variables.map((variable) => [variable.tokenId, variable]));

function withToken(id, patch) {
  const copy = structuredClone(source);
  copy.tokens[id] = { ...copy.tokens[id], ...patch };
  return copy;
}

test('export is deterministic and independent of source key order', () => {
  const reordered = { ...source, tokens: Object.fromEntries(Object.entries(source.tokens).reverse()) };
  assert.equal(canonicalJson(compileFigmaExport({ source: reordered })), canonicalJson(document));
  assert.equal(document.provenance.tokenContractVersion, source.tokenContractVersion);
  assert.equal(document.provenance.sourceDigest, compileTokenGraph(source).sourceRevision);
});

test('every token is exported or reported, and lossy notes only describe exported tokens', () => {
  const exported = [...document.variables.map(({ tokenId }) => tokenId), ...document.effectStyles.map(({ tokenId }) => tokenId)];
  const reported = document.report.unsupported.map(({ tokenId }) => tokenId);
  assert.equal(new Set([...exported, ...reported]).size, exported.length + reported.length);
  assert.deepEqual([...exported, ...reported].sort(), Object.keys(source.tokens).sort());
  for (const { tokenId, reason } of document.report.unsupported) {
    assert.ok(['duration', 'easing', 'transition'].includes(source.tokens[tokenId].type));
    assert.ok(reason.length > 0);
  }
  const exportedSet = new Set(exported);
  for (const { tokenId } of document.report.lossy) assert.ok(exportedSet.has(tokenId), tokenId);
});

test('aliases stay Figma aliases, including across collections', () => {
  assert.deepEqual(variableById.get('semantic.color.color-5').values, {
    'colorScheme.light': { alias: 'reference.color.brand-5' },
    'colorScheme.dark': { alias: 'reference.color.brand-100' },
  });
  const graphs = new Map();
  for (const variable of document.variables) {
    const collection = document.collections.find(({ key }) => key === variable.collection);
    for (const mode of collection.modes) {
      const graphKey = JSON.stringify(mode.modes);
      if (!graphs.has(graphKey)) graphs.set(graphKey, compileTokenGraph(source, { modes: mode.modes }));
      const graph = graphs.get(graphKey);
      const token = graph.tokens[variable.tokenId];
      const value = variable.values[mode.key];
      if (token.source === 'alias') assert.deepEqual(value, { alias: graph.dependencies[variable.tokenId][0] });
      else assert.equal(value.alias, undefined);
    }
  }
});

test('code syntax names the exact CSS custom properties from the web compiler', () => {
  const properties = new Set([...compileWebTheme(source).css.matchAll(/^\s+(--[a-z0-9-]+):/gmu)].map(([, name]) => name));
  for (const variable of document.variables) {
    const [, property] = /^var\((--[a-z0-9-]+)\)$/u.exec(variable.codeSyntax.WEB);
    assert.ok(properties.has(property), property);
  }
});

test('collections follow the axes tokens vary on and reject more than four modes', () => {
  assert.deepEqual(document.collections.map(({ key, modes }) => [key, modes.map(({ name }) => name)]), [
    ['reference', ['Default']],
    ['semantic-color', ['Light', 'Dark']],
    ['semantic-dimension', ['Comfortable', 'Compact']],
    ['semantic-number-string', ['Default']],
  ]);
  assert.ok(document.variables.filter(({ tokenId }) => tokenId.startsWith('reference.')).every(({ scopes }) => scopes.length === 0));

  const contrast = compileFigmaExport({ source: withToken('semantic.content.default', {
    modes: { 'contrast.more': { alias: 'semantic.color.neutral-100' } },
  }) });
  assert.deepEqual(contrast.collections.find(({ key }) => key === 'semantic-color').modes.map(({ name }) => name),
    ['Light', 'Light more contrast', 'Dark', 'Dark more contrast']);

  const tooMany = withToken('semantic.content.default', {
    modes: {
      'colorScheme.dark': { alias: 'semantic.color.neutral-80' },
      'contrast.more': { alias: 'semantic.color.neutral-100' },
      'density.compact': { alias: 'semantic.color.neutral-70' },
    },
  });
  assert.throws(() => compileFigmaExport({ source: tooMany }),
    (error) => error instanceof TokenContractError && error.code === 'MUXUI_FIGMA_MODE_LIMIT');

  const darkFirst = structuredClone(source);
  darkFirst.theme.defaultModes.colorScheme = 'dark';
  assert.deepEqual(compileFigmaExport({ source: darkFirst }).collections.find(({ key }) => key === 'semantic-color').modes.map(({ name }) => name),
    ['Dark', 'Light']);

  const motionOnly = compileFigmaExport({ source: withToken('semantic.layout.dense-gap', { modes: { 'motion.reduced': { value: 3 } } }) });
  assert.deepEqual(Object.values(motionOnly.variables.find(({ tokenId }) => tokenId === 'semantic.layout.dense-gap').values), [{ value: 2 }, { value: 2 }]);
  assert.ok(motionOnly.report.lossy.some(({ tokenId, code }) => tokenId === 'semantic.layout.dense-gap' && code === 'axis-not-exported'));
});

test('literal conversions keep Figma units and effect layers', () => {
  const textStyle = (name) => document.textStyles.find((style) => style.name === name);
  assert.equal(textStyle('Text/M').fontSize, 16);
  assert.deepEqual(variableById.get('reference.dimension.text-m').values, { default: { value: 16 } });
  assert.equal(textStyle('Title/L').fontSize, 24.09);
  assert.deepEqual(Object.values(variableById.get('semantic.typography.title-l-font-size').values), [{ value: 24.09 }, { value: 24.09 }]);
  assert.deepEqual(textStyle('Text/M').lineHeight, { unit: 'PERCENT', value: 150 });
  // The strong role: the label sizes at semibold, on the same 150% line.
  assert.deepEqual(
    ['Strong/XS', 'Strong/S', 'Strong/M'].map((name) => [textStyle(name).fontSize, textStyle(name).fontName.style, textStyle(name).lineHeight.value]),
    [[12.3, 'Semi Bold', 150], [13.3, 'Semi Bold', 150], [16, 'Semi Bold', 150]],
  );
  assert.deepEqual(textStyle('Strong/S').bindings, { fontSize: 'semantic.typography.strong-s-font-size', fontWeight: 'semantic.typography.strong-font-weight' });

  const { effects } = document.effectStyles.find(({ tokenId }) => tokenId === 'semantic.elevation.control');
  const layers = source.tokens['semantic.elevation.control'].value.layers;
  assert.deepEqual(effects.map(({ type }) => type), layers.map(({ inset }) => (inset ? 'INNER_SHADOW' : 'DROP_SHADOW')));
  const index = layers.findIndex(({ inset, color }) => inset && color.alpha === 0.18);
  assert.ok(index >= 0);
  assert.equal(effects[index].color.a, 0.18);
  assert.equal(effects[index].showShadowBehindNode, undefined);
});

test('fluid recipes without a static default report their fallback value', () => {
  const recipe = structuredClone(source.tokens['reference.dimension.section-space-l']);
  delete recipe.fluid.default;
  const fallback = compileFigmaExport({ source: withToken('reference.dimension.section-space-l', recipe) });
  assert.deepEqual(fallback.variables.find(({ tokenId }) => tokenId === 'reference.dimension.section-space-l').values, { default: { value: 158.3 } });
  assert.ok(fallback.report.lossy.some(({ tokenId, code }) => tokenId === 'reference.dimension.section-space-l' && code === 'fluid-value-fallback'));
});

test('variable and style names are valid, grouped, and unique', () => {
  const seen = new Set();
  for (const { collection, name } of document.variables) {
    assert.ok(name.split('/').every((segment) => FIGMA_NAME_SEGMENT.test(segment)), name);
    assert.ok(!seen.has(`${collection}|${name}`), name);
    seen.add(`${collection}|${name}`);
  }
  assert.equal(variableById.get('component.button.background').name, 'component/button/background');
  assert.equal(new Set(document.textStyles.map(({ name }) => name)).size, document.textStyles.length);
  assert.equal(new Set(document.effectStyles.map(({ name }) => name)).size, document.effectStyles.length);
});
