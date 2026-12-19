import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { canonicalJson, parseJsonStrict } from '@muxui/schema';
import { compileScalePresetTheme, composedChannels } from '../src/authoring.mjs';
import { cssValue } from '../src/core.mjs';
import { compileTokenGraph, compileWebTheme } from '../src/index.mjs';
import { FIGMA_NAME_SEGMENT, FIGMA_STAND_INS, compileFigmaExport, figmaTokenMap } from '../src/figma.mjs';

const source = parseJsonStrict(await readFile(
  new URL('../../../catalog/tokens/default-theme.json', import.meta.url),
  'utf8',
));
const document = compileFigmaExport({ source });
const map = figmaTokenMap(document);
const byKey = new Map(document.variables.map((variable) => [variable.key, variable]));
const byToken = new Map(document.variables.filter(({ tokenId }) => tokenId).map((variable) => [variable.tokenId, variable]));
const modesOf = new Map(document.collections.map(({ key, modes }) => [key, modes]));

// Follow a variable through aliases under `assignment` ({ collection key: mode
// name }, first mode when unnamed). A composed colour takes its base's colour
// at its opacity, and its base must be reached through plain aliases and be opaque.
function resolve(key, assignment, plainOnly = false) {
  const variable = byKey.get(key);
  assert.ok(variable, `missing alias target ${key}`);
  const value = variable.values[assignment[variable.collection] ?? modesOf.get(variable.collection)[0]];
  if (value.alias === undefined) return value.raw;
  if (value.opacity === undefined) return resolve(value.alias, assignment, plainOnly);
  assert.ok(!plainOnly, `${key} is composed inside a composed colour`);
  const base = resolve(value.alias, assignment, true);
  assert.equal(base.a, 1, `${key} composes over a translucent colour`);
  return { ...base, a: value.opacity / 100 };
}

function sameColour(actual, expected, subject) {
  for (const channel of ['r', 'g', 'b', 'a']) {
    if (channel !== 'a' && expected.a === 0) continue;
    assert.ok(Math.abs(actual[channel] - expected[channel]) * 255 <= 0.51, `${subject} ${channel}: ${actual[channel]} != ${expected[channel]}`);
  }
}

test('export is deterministic and independent of source key order', () => {
  const reordered = { ...source, tokens: Object.fromEntries(Object.entries(source.tokens).reverse()) };
  assert.equal(canonicalJson(compileFigmaExport({ source: reordered })), canonicalJson(document));
  assert.equal(document.provenance.tokenContractVersion, source.tokenContractVersion);
  assert.equal(document.provenance.sourceDigest, compileTokenGraph(source).sourceRevision);
});

test('the nine library collections keep their names, modes and variable counts', () => {
  assert.deepEqual(document.collections.map(({ name, modes }) => [name, modes]), [
    ['Primitives', ['Value']],
    ['Theme monochrome', ['Antique', 'Forest', 'Mauve', 'Mountain Meadow', 'Rosewater', 'Teal', 'Sienna']],
    ['Theme', ['Base', 'Harbour', 'Lagoon', 'Blueprint', 'Violet Dusk', 'Wildflower', 'Terracotta', 'Amber Grove', 'Fern', 'Monochrome']],
    ['Colour', ['Light', 'Dark']],
    ['Size', ['Comfortable', 'Compact']],
    ['Typography', ['Value']],
    ['Motion', ['Full', 'Reduced']],
    ['Icon colour', ['Default', 'Primary', 'Neutral', 'Ghost', 'Danger', 'Danger neutral', 'Danger ghost', 'Inverse']],
    ['Icon size', ['Default', 'Small', 'Medium and large']],
  ]);
  // Counts per collection in the Figma library as last synced (1,343 variables),
  // plus the five Banner edge colours (#614, +5 in Color) and the 4 px grid (#531):
  // Primitives gains twelve pixel line heights and loses radius-s and the relaxed
  // multiplier (+10); Typography swaps nine unitless role line heights for 27
  // per-size pixel ones (+18). Color gains the underline Tabs selected colour (+1).
  assert.deepEqual(document.report.summary.variablesByCollection, {
    primitives: 548, 'theme-monochrome': 59, theme: 59, color: 508, size: 56, typography: 83, motion: 61, 'icon-colour': 1, 'icon-size': 2,
  }, 'The library variable counts changed. If you added or removed a token, update these counts; '
    + 'the Figma library then needs a sync (packages/tokens/README.md, "Export to Figma").');
  for (const variable of document.variables) {
    assert.deepEqual(Object.keys(variable.values), modesOf.get(variable.collection), variable.key);
  }
});

test('every token is a variable or an effect style', () => {
  const exported = new Set([...byToken.keys(), ...document.effectStyles.map(({ tokenId }) => tokenId)]);
  for (const id of Object.keys(source.tokens)) assert.ok(exported.has(id), id);
  for (const { subject } of document.report.lossy) assert.ok(byKey.has(subject) || source.tokens[subject], subject);
});

test('Colour variables resolve to the compiled colour in every scheme and Scale preset', () => {
  const contexts = [];
  for (const colorScheme of ['light', 'dark']) {
    const color = colorScheme === 'light' ? 'Light' : 'Dark';
    contexts.push({ assignment: { color, theme: 'Base' }, tokens: compileTokenGraph(source, { modes: { colorScheme } }).tokens });
    const { standardPresets, monochromePresets } = source.theme.scale;
    for (const [collection, preset] of [...standardPresets.map((preset) => ['standard', preset]), ...monochromePresets.map((preset) => ['monochrome', preset])]) {
      const { tokens } = compileScalePresetTheme({ source, collection, presetId: preset.id, modes: { colorScheme, contrast: 'standard' } }).compiled;
      const assignment = collection === 'standard'
        ? { color, theme: preset.name }
        : { color, theme: 'Monochrome', 'theme-monochrome': preset.name };
      contexts.push({ assignment, tokens });
    }
  }
  for (const variable of document.variables.filter(({ type, tokenId }) => type === 'COLOR' && tokenId)) {
    for (const { assignment, tokens } of contexts) {
      // As the browser composes it: nested mixes are not rounded between steps.
      const [r, g, b, a] = composedChannels(tokens, variable.tokenId);
      sameColour(resolve(variable.key, assignment), { r: r / 255, g: g / 255, b: b / 255, a }, `${variable.key} ${JSON.stringify(assignment)}`);
    }
  }
});

test('Size and Motion variables resolve to the compiled value in every density and motion mode', () => {
  const curves = { ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] };
  const easing = (value) => {
    if (value.kind === 'keyword' && value.value === 'linear') return { type: 'LINEAR', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 1, y2: 1 } };
    const [x1, y1, x2, y2] = value.kind === 'cubic-bezier' ? [value.x1, value.y1, value.x2, value.y2] : curves[value.value];
    return { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1, y1, x2, y2 } };
  };
  // The value CSS gives a token, or one CSS part of a transition, in Figma units.
  const expected = (tokens, id) => {
    const token = tokens[id];
    if (token?.type === 'dimension') return token.relative ? token.relative.value * 16 : token.value;
    if (token?.type === 'duration') return token.value / 1000;
    if (token?.type === 'easing') return easing(token.value);
    if (token?.type === 'transition') return cssValue(token);
    const [, transitionId, part] = /^(.+?)-(spring-visual-duration|spring-bounce|duration|easing)$/u.exec(id);
    const { value } = tokens[transitionId];
    if (!value.spring) return part === 'duration' ? value.duration / 1000 : easing(value.easing);
    const [settle, curve] = cssValue(tokens[transitionId]).split(/ (.*)/u);
    return { duration: Number.parseFloat(settle) / 1000, easing: curve, 'spring-bounce': value.spring.bounce, 'spring-visual-duration': value.spring.visualDuration / 1000 }[part];
  };
  for (const [collection, axis, values] of [['size', 'density', ['comfortable', 'compact']], ['motion', 'motion', ['full', 'reduced']]]) {
    values.forEach((mode, index) => {
      const { tokens } = compileTokenGraph(source, { modes: { [axis]: mode } });
      for (const variable of document.variables.filter((candidate) => candidate.collection === collection && candidate.tokenId)) {
        const actual = resolve(variable.key, { [collection]: modesOf.get(collection)[index] });
        const want = expected(tokens, variable.tokenId);
        const subject = `${variable.key} ${mode}`;
        if (typeof want === 'number') assert.ok(Math.abs(actual - want) < 1e-6, `${subject}: ${actual} != ${want}`);
        else assert.deepEqual(actual, want, subject);
      }
    });
  }
});

test('derived helper names do not depend on the order tokens are visited', () => {
  // A token visited before semantic.content.muted that reaches the helper it
  // shares with semantic.field.label through field.label first.
  const extended = structuredClone(source);
  const label = { ...extended.tokens['semantic.field.label'], layer: 'component', meaning: 'Test label.', alias: 'semantic.field.label' };
  delete label.modes;
  extended.tokens['component.button.aaa-label'] = label;
  const derivedKeys = ({ variables }) => variables.filter(({ key }) => key.includes(':derived/')).map(({ key }) => key);
  assert.deepEqual(derivedKeys(compileFigmaExport({ source: extended })), derivedKeys(document));
  assert.ok(byKey.has('theme:derived/dark-content-muted'));
});

test('composed colours are an alias plus opacity over a plain opaque colour', () => {
  assert.deepEqual(byKey.get('color:action/neutral-background').values, {
    Light: { alias: 'color:surface/strong', opacity: 8 },
    Dark: { alias: 'color:surface/strong', opacity: 8 },
  });
  // Raised is translucent with a weight each preset fits, so Colour reads a derived Theme variable.
  assert.deepEqual(byKey.get('color:surface/raised').values, {
    Light: { alias: 'theme:derived/surface-raised' },
    Dark: { alias: 'theme:derived/dark-surface-raised' },
  });
  assert.deepEqual(byKey.get('theme:derived/surface-raised').values.Base, { alias: 'theme:color/neutral-30', opacity: 12.6 });
  // Faint is raised at 50%: composed colours do not nest, so it composes the same base at half the weight.
  assert.deepEqual(byKey.get('theme:derived/surface-faint').values.Base, { alias: 'theme:color/neutral-30', opacity: 6.3 });
  assert.deepEqual(byKey.get('color:component/button/danger-ghost-background-hover').values.Light,
    { alias: 'primitives:color/error-60', opacity: 10 });
  const assignments = modesOf.get('theme').flatMap((theme) => ['Light', 'Dark'].map((color) => ({ color, theme })));
  for (const variable of document.variables.filter(({ values }) => Object.values(values).some(({ opacity }) => opacity !== undefined))) {
    for (const assignment of assignments) resolve(variable.key, assignment);
  }
});

test('a mixed colour held per preset keeps its unrounded channels, as CSS composes them', () => {
  const { r } = byKey.get('theme-monochrome:derived/dark-color-neutral-5').values.Antique.raw;
  // One byte of red would be 32 / 255 = 0.12549.
  assert.equal(r, 0.126667);
});

test('Theme holds the ramp per preset and the other collections keep source aliases', () => {
  const brand = byKey.get('theme:color/brand-50');
  assert.deepEqual(brand.values.Base, { alias: 'primitives:color/bluegreen-50' });
  assert.deepEqual(brand.values.Monochrome, { alias: 'theme-monochrome:color/brand-50' });
  assert.equal(byKey.get('theme-monochrome:color/brand-50').hidden, true);
  assert.deepEqual(byKey.get('typography:typography/label-font-family').values, { Value: { alias: 'primitives:typography/body-font' } });
  assert.deepEqual(byKey.get('primitives:typography/body-font').values, { Value: { raw: 'Inter' } });
  assert.deepEqual(byKey.get('size:control/size-md').values, { Comfortable: { raw: 36 }, Compact: { raw: 36 } });
  assert.deepEqual(byKey.get('motion:motion/state-duration').values, {
    Full: { alias: 'primitives:motion/duration-fast' }, Reduced: { alias: 'primitives:motion/duration-instant' },
  });
  assert.deepEqual(byKey.get('primitives:motion/easing-standard').values.Value.raw,
    { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.2, y1: 0, x2: 0, y2: 1 } });
  // A transition exports its CSS parts: a spring's settle duration and curve, or its duration and easing tokens.
  assert.deepEqual(byKey.get('motion:motion/state-transition-duration').values, { Full: { raw: 0.25 }, Reduced: { raw: 0 } });
  assert.deepEqual(byKey.get('motion:motion/state-transition-spring-visual-duration').values.Full, { alias: 'motion:motion/state-duration' });
  assert.deepEqual(byKey.get('motion:motion/progress-transition-easing').values.Full, { alias: 'motion:motion/progress-easing' });
  assert.equal(byKey.get('motion:motion/progress-transition-easing').type, 'EASING');
});

test('code syntax names the exact CSS custom properties from the web compiler', () => {
  const properties = new Set([...compileWebTheme(source).css.matchAll(/^\s+(--[a-z0-9-]+):/gmu)].map(([, name]) => name));
  for (const variable of document.variables.filter(({ tokenId }) => tokenId)) {
    const [, property] = /^var\((--[a-z0-9-]+)\)$/u.exec(variable.codeSyntax.WEB);
    assert.ok(properties.has(property), property);
  }
});

test('stand-ins name existing tokens and are hidden', () => {
  for (const [collection, name, , , values] of FIGMA_STAND_INS) {
    for (const value of Object.values(values)) {
      const [ref] = Array.isArray(value) ? value : [value];
      if (typeof ref === 'string' && !ref.startsWith('#')) assert.ok(source.tokens[ref], `${name} names ${ref}`);
    }
    const variable = byKey.get(`${collection}:${name}`);
    assert.equal(variable.hidden, true);
    assert.equal(variable.tokenId, null);
  }
});

test('the token map resolves every bindable token to a library variable by name', () => {
  const names = new Map(document.collections.map(({ key, name }) => [name, key]));
  for (const [id, { collection, name }] of Object.entries(map)) {
    const variable = byKey.get(`${names.get(collection)}:${name}`);
    assert.equal(variable.tokenId ?? variable.key, id);
  }
  // Stand-ins bind by key.
  assert.deepEqual(map['color:component/listbox/item-1-foreground'], { collection: 'Colour', name: 'component/listbox/item-1-foreground' });
  // The real guarantee: every source token that becomes a variable is in the map.
  for (const [id, token] of Object.entries(source.tokens)) {
    if (token.type !== 'effect') assert.ok(map[id], id);
  }
  // A sample the six generator records bind (React CSS for Button, Checkbox, Switch, Tabs, TagGroup and TextField).
  for (const id of [
    'component.button.background', 'component.button.min-height', 'component.button.padding-inline', 'component.button.icon-size',
    'component.checkbox.selected-background', 'component.switch.selected-track', 'component.tabs.selected-foreground',
    'component.taggroup.amber-tint-weak', 'component.textfield.label', 'semantic.surface.raised', 'semantic.surface.strong',
    'semantic.selection.track', 'semantic.content.strong', 'semantic.focus.ring', 'semantic.focus.inner', 'semantic.control.size-md',
    'semantic.control.radius', 'semantic.layout.inset-tiny', 'semantic.typography.label-font-family', 'semantic.typography.label-m-font-size',
    'semantic.typography.control-weight',
  ]) assert.ok(map[id], id);
  assert.deepEqual(map['semantic.surface.raised'], { collection: 'Colour', name: 'surface/raised' });
  assert.deepEqual(map['reference.color.brand-50'], { collection: 'Theme', name: 'color/brand-50' });
  // Shadows bind as effect styles, not variables.
  assert.equal(map['semantic.elevation.control'], undefined);
  assert.ok(document.effectStyles.some(({ tokenId }) => tokenId === 'semantic.elevation.control'));
});

test('literal conversions keep Figma units, and styles bind their variables', () => {
  const textStyle = (name) => document.textStyles.find((style) => style.name === name);
  assert.equal(textStyle('Text/M').fontSize, 16);
  assert.deepEqual(byKey.get('primitives:dimension/text-m').values, { Value: { raw: 16 } });
  assert.equal(textStyle('Title/L').fontSize, 24);
  assert.deepEqual(textStyle('Title/L').lineHeight, { unit: 'PIXELS', value: 32 });
  assert.deepEqual(textStyle('Text/M').lineHeight, { unit: 'PIXELS', value: 24 });
  // The strong role: the label sizes at semibold, each on its own fixed line.
  assert.deepEqual(
    ['Strong/XS', 'Strong/S', 'Strong/M'].map((name) => [textStyle(name).fontSize, textStyle(name).fontName.style, textStyle(name).lineHeight.value]),
    [[12, 'Semi Bold', 16], [14, 'Semi Bold', 20], [16, 'Semi Bold', 24]],
  );
  // Line-height variables only offer themselves for line height.
  const lineHeights = document.variables.filter(({ tokenId }) => tokenId?.startsWith('semantic.typography.') && tokenId.endsWith('-line-height'));
  assert.equal(lineHeights.length, 29);
  for (const variable of lineHeights) {
    assert.equal(variable.collection, 'typography', variable.key);
    assert.deepEqual(variable.scopes, ['LINE_HEIGHT'], variable.key);
  }
  assert.deepEqual(textStyle('Strong/S').bindings, {
    fontFamily: 'semantic.typography.strong-font-family',
    fontSize: 'semantic.typography.strong-s-font-size',
    fontWeight: 'semantic.typography.strong-font-weight',
  });

  const control = document.effectStyles.find(({ tokenId }) => tokenId === 'semantic.elevation.control');
  const layers = source.tokens['semantic.elevation.control'].value.layers;
  assert.deepEqual(control.effects.map(({ type }) => type), layers.map(({ inset }) => (inset ? 'INNER_SHADOW' : 'DROP_SHADOW')));
  const index = layers.findIndex(({ inset, color }) => inset && color.alpha === 0.18);
  assert.equal(control.effects[index].color.a, 0.18);
  assert.equal(control.bindings[index].color, `primitives:shadow/control/${index + 1}/color`);
  // Transparent and zero fields stay literal.
  assert.deepEqual(control.bindings[0], {});
  const medium = document.effectStyles.find(({ tokenId }) => tokenId === 'reference.effect.shadow-m');
  assert.deepEqual(Object.keys(medium.bindings[0]), ['y', 'blur', 'spread', 'color']);
  assert.deepEqual(byKey.get('primitives:shadow/m/1/blur').values, { Value: { raw: medium.effects[0].radius } });
});

test('values the library cannot select are reported', () => {
  const changed = structuredClone(source);
  changed.tokens['semantic.layout.dense-gap'].modes = { 'motion.reduced': { value: 3 } };
  delete changed.tokens['reference.dimension.section-space-l'].fluid.default;
  changed.tokens['reference.color.brand-50'].modes = { 'colorScheme.dark': { value: '#123456' } };
  const { variables, report } = compileFigmaExport({ source: changed });
  const variable = (id) => variables.find(({ tokenId }) => tokenId === id);
  assert.deepEqual(variable('semantic.layout.dense-gap').values, { Comfortable: { raw: 2 }, Compact: { raw: 2 } });
  assert.ok(report.lossy.some(({ subject, code }) => subject === 'semantic.layout.dense-gap' && code === 'axis-not-exported'));
  assert.deepEqual(variable('reference.dimension.section-space-l').values, { Value: { raw: 160 } });
  assert.ok(report.lossy.some(({ subject, code }) => subject === 'reference.dimension.section-space-l' && code === 'fluid-value-fallback'));
  // Theme has no scheme axis: Base keeps the light value and reports the dark one.
  assert.deepEqual(variable('reference.color.brand-50').values.Base, { alias: 'primitives:color/bluegreen-50' });
  const baseScheme = ({ subject, code, detail }) => subject === 'reference.color.brand-50' && code === 'theme-scheme-differs' && detail.startsWith('Base ');
  assert.ok(report.lossy.some(baseScheme));
  assert.ok(!document.report.lossy.some(baseScheme));
});

test('variable and style names are valid, grouped, and unique', () => {
  for (const { name } of document.variables) assert.ok(name.split('/').every((segment) => FIGMA_NAME_SEGMENT.test(segment)), name);
  assert.equal(byKey.size, document.variables.length);
  assert.equal(byToken.get('component.button.background').name, 'component/button/background');
  assert.equal(new Set(document.textStyles.map(({ name }) => name)).size, document.textStyles.length);
  assert.equal(new Set(document.effectStyles.map(({ name }) => name)).size, document.effectStyles.length);
});
