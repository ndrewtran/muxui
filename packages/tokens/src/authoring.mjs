import { compilePureTokenGraph, cssDeclaration, cssName, cssValue, mixColor, validatePureLiteral } from './core.mjs';
import { BLACKEN_WEIGHT, NAMED_SHADES, NEUTRAL_SHADES, blackenHex, generatePalette, generateMonochromePalette, getApcaContrast, getContrastRatio as contrastRatio } from './scale-palette.mjs';
export { NAMED_SHADES, NEUTRAL_SHADES, randomScaleBaseColor } from './scale-palette.mjs';
export { getApcaContrast as getScaleApcaContrast, getContrastRatio as getScaleContrastRatio } from './scale-palette.mjs';

/*
 * Browser-safe theme authoring. This module intentionally has no filesystem,
 * crypto, schema-loader, or package-runtime imports. Node tooling supplies the
 * canonical source when it needs provenance and digest evidence; browser
 * consumers can compile a validated document's typed overrides directly.
 */

// The token contract version this module accepts. The package must not import the
// canonical theme (it is not packed), so authoring.test.mjs asserts this equals
// catalog/tokens/default-theme.json's tokenContractVersion.
const TOKEN_CONTRACT_VERSION = '9.0.0';
const DOCUMENT_KEYS = ['schema', 'id', 'source', 'tokenContractVersion', 'modes', 'overrides', 'scale'];
const MODE_AXES = ['colorScheme', 'contrast', 'motion', 'density', 'direction'];
const SCALE_KEYS = ['mode', 'presetId', 'namedColor', 'neutralColor', 'whiteAnchor', 'contrastPivot', 'contrastAlgorithm', 'curvature'];
const HEX = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;
const OPAQUE_HEX = /^#[0-9a-f]{6}$/iu;
const SCALE_OVERRIDE_ID = /^(?:reference\.color\.(?:brand|neutral)-\d+|reference\.dimension\.radius-(?:xs|s|m|l|xl|2xl)|semantic\.color\.(?:color|neutral)-\d+-fg)$/u;
const RADIUS_FACTORS = Object.freeze({ xs: 4, s: 6, m: 8, l: 12, xl: 16, '2xl': 24 });
const CONTRAST_PIVOTS = Object.freeze([5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
const CONTRAST_ALGORITHMS = Object.freeze(['wcag2-endpoint-v1', 'apca-endpoint-v1']);
// A foreground is safe at WCAG 4.5:1 or APCA |Lc| 60.
const SAFE_CONTRAST_SCORE = Object.freeze({ 'wcag2-endpoint-v1': 4.5, 'apca-endpoint-v1': 60 });
// A composed surface may differ from its solid step by this much per channel (0 to 255).
const SURFACE_DRIFT_LIMIT = 2;
// A translucent surface layer keeps at least this much of what is under it showing through.
const SURFACE_LAYER_MAX_WEIGHT = 0.9;
// A layer stays a tint only within this many 0..255 steps of its solid colour per channel, else it is the solid step.
// 12 keeps every shipped layer whose nearest tint is recognisably its own colour (the widest, Monochrome Mauve's dark
// track, is 10.7 off); a saturated monochrome dark track keeps its contrast only in a grey tint 32 to 61 off, and a page
// colour no neutral tint can reach leaves raised and subtle far off and out of order, so those stay solid instead.
const SURFACE_LAYER_MATCH_LIMIT = 12;
const TRANSPARENT = '#00000000';

function isRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function assertRecord(value, path) { if (!isRecord(value)) throw new TypeError(`MUXUI_THEME_OBJECT_INVALID: ${path}`); }
function assertKeys(value, allowed, path) {
  assertRecord(value, path);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new TypeError(`MUXUI_THEME_UNKNOWN_FIELD: ${path}.${key}`);
}
function assertHex(value, path) { if (typeof value !== 'string' || !HEX.test(value)) throw new TypeError(`MUXUI_THEME_COLOR_INVALID: ${path}`); }
function assertContrastAlgorithm(value) { if (!CONTRAST_ALGORITHMS.includes(value)) throw new TypeError('MUXUI_THEME_SCALE_ALGORITHM_INVALID'); }
// A contract mismatch names the version found and the one required, so a caller can say what to change.
function contractError(subject, found, required, hint = '') {
  return new TypeError(`MUXUI_THEME_CONTRACT_INVALID: ${subject} declares tokenContractVersion ${typeof found === 'string' ? found.slice(0, 32) : typeof found}, required ${required}${hint}`);
}
function assertFinite(value, path) { if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`MUXUI_THEME_NUMBER_INVALID: ${path}`); }

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}

function validateEffect(value, path) {
  assertRecord(value, path);
  if (Object.keys(value).some((key) => !['kind', 'layers'].includes(key)) || value.kind !== 'shadow' || !Array.isArray(value.layers) || value.layers.length < 1) throw new TypeError(`MUXUI_THEME_EFFECT_INVALID: ${path}`);
  value.layers.forEach((layer, index) => {
    const layerPath = `${path}.layers[${index}]`;
    assertRecord(layer, layerPath);
    if (Object.keys(layer).some((key) => !['offsetX', 'offsetY', 'blur', 'spread', 'color', 'inset'].includes(key))) throw new TypeError(`MUXUI_THEME_EFFECT_INVALID: ${layerPath}`);
    for (const key of ['offsetX', 'offsetY', 'blur', 'spread']) {
      assertRecord(layer[key], `${layerPath}.${key}`);
      if (Object.keys(layer[key]).some((field) => !['value', 'unit'].includes(field))) throw new TypeError(`MUXUI_THEME_LENGTH_INVALID: ${layerPath}.${key}`);
      assertFinite(layer[key].value, `${layerPath}.${key}.value`);
      if (!['px', 'rem'].includes(layer[key].unit) || (key === 'blur' && layer[key].value < 0)) throw new TypeError(`MUXUI_THEME_LENGTH_INVALID: ${layerPath}.${key}`);
    }
    if (layer.inset !== undefined && typeof layer.inset !== 'boolean') throw new TypeError(`MUXUI_THEME_EFFECT_INVALID: ${layerPath}.inset`);
    assertRecord(layer.color, `${layerPath}.color`);
    if (Object.keys(layer.color).some((key) => !['value', 'alpha'].includes(key))) throw new TypeError(`MUXUI_THEME_EFFECT_INVALID: ${layerPath}.color`);
    assertHex(layer.color.value, `${layerPath}.color.value`);
    if (layer.color.alpha !== undefined && (typeof layer.color.alpha !== 'number' || !Number.isFinite(layer.color.alpha) || layer.color.alpha < 0 || layer.color.alpha > 1)) throw new TypeError(`MUXUI_THEME_ALPHA_INVALID: ${layerPath}.color.alpha`);
    if (layer.color.value.length === 9 && layer.color.alpha !== undefined) throw new TypeError(`MUXUI_THEME_ALPHA_INVALID: ${layerPath}.color`);
  });
}

function validateTypedValue(value, token, path) {
  if (!isRecord(value)) throw new TypeError(`MUXUI_THEME_OVERRIDE_INVALID: ${path}`);
  if (value.type !== token.type || value.unit !== token.unit) throw new TypeError(`MUXUI_THEME_OVERRIDE_TYPE_INVALID: ${path}`);
  if (token.type === 'color') assertHex(value.value, `${path}.value`);
  else if (['dimension', 'duration', 'number'].includes(token.type)) assertFinite(value.value, `${path}.value`);
  else if (token.type === 'string' && (typeof value.value !== 'string' || !/^[a-zA-Z0-9 .,+#%()/_-]+$/u.test(value.value))) throw new TypeError(`MUXUI_THEME_STRING_INVALID: ${path}.value`);
  else if (token.type === 'effect') validateEffect(value.value, `${path}.value`);
  else if (['easing', 'transition'].includes(token.type)) validatePureLiteral(token.type, token.unit, value.value, `${path}.value`);
}

function assertSource(source, document) {
  if (!isRecord(source) || !isRecord(source.tokens) || !isRecord(source.theme) || !isRecord(source.theme.modeAxes) || !isRecord(source.theme.defaultModes)) throw new TypeError('MUXUI_THEME_SOURCE_REQUIRED');
  if (source.id !== document.source) throw new TypeError('MUXUI_THEME_SOURCE_INVALID');
  if (source.tokenContractVersion !== document.tokenContractVersion) throw contractError('source', source.tokenContractVersion, document.tokenContractVersion);
  assertSourceMetadata(source);
}

// The browser receives the same source as Node. Missing source-owned metadata
// is an error, so an editor cannot silently construct a different default theme.
function assertSourceMetadata(source) {
  const invalid = (path) => { throw new TypeError(`MUXUI_THEME_SOURCE_METADATA_INVALID: ${path}`); };
  const { scale, fonts, typography } = source.theme;
  if (!isRecord(scale) || !isRecord(fonts) || !isRecord(typography?.roles)) invalid('theme');
  assertKeys(scale, ['algorithm', 'namedShades', 'neutralShades', 'defaults', 'standardPresets', 'monochromePresets', 'radius', 'contrast', 'surfaces'], 'theme.scale');
  if (scale.algorithm !== 'muxui-oklch-v2'
    || !sameValue(scale.namedShades, NAMED_SHADES)
    || !sameValue(scale.neutralShades, NEUTRAL_SHADES)) invalid('theme.scale.shades');
  const radius = scale.radius;
  if (!isRecord(radius) || radius.unit !== 'rem' || radius.base !== 0.125
    || !sameValue(radius.multipliers, RADIUS_FACTORS)
    || !sameValue(radius.curvature, { default: 0.5, minimum: 0, maximum: 2, step: 0.01 })) invalid('theme.scale.radius');
  const contrast = scale.contrast;
  if (!isRecord(contrast) || !sameValue(contrast.algorithms, CONTRAST_ALGORITHMS)
    || !CONTRAST_ALGORITHMS.includes(contrast.defaultAlgorithm)
    || contrast.defaultPivot !== 'auto' || contrast.foregrounds !== 'per-shade'
    || !sameValue(contrast.pivots, CONTRAST_PIVOTS)) invalid('theme.scale.contrast');
  assertKeys(contrast, ['algorithms', 'defaultAlgorithm', 'defaultPivot', 'pivots', 'foregrounds'], 'theme.scale.contrast');
  assertScaleSurfaces(source);
  if (!isRecord(scale.defaults)) invalid('theme.scale.defaults');
  assertKeys(scale.defaults, ['standard', 'monochrome'], 'theme.scale.defaults');
  for (const [key, mode, references] of [
    ['standardPresets', 'standard', ['namedColor', 'neutralColor']],
    ['monochromePresets', 'monochrome', ['color']],
  ]) {
    const presets = scale[key];
    if (!Array.isArray(presets) || presets.length === 0) invalid(`theme.scale.${key}`);
    const ids = new Set();
    for (const preset of presets) {
      if (!isRecord(preset) || typeof preset.id !== 'string' || !/^[a-z][a-z0-9-]*$/u.test(preset.id) || ids.has(preset.id)
        || typeof preset.name !== 'string' || !preset.name
        || typeof preset.description !== 'string' || !preset.description
        || references.some((reference) => source.tokens[preset[reference]]?.type !== 'color')) invalid(`theme.scale.${key}`);
      assertKeys(preset, ['id', 'name', 'description', ...references], `theme.scale.${key}`);
      ids.add(preset.id);
    }
    if (!ids.has(scale.defaults[mode])) invalid(`theme.scale.defaults.${mode}`);
  }
  const fontRoles = ['display', 'body', 'expressive', 'mono'];
  assertKeys(fonts, fontRoles, 'theme.fonts');
  for (const role of fontRoles) {
    const font = fonts[role];
    if (!isRecord(font) || source.tokens[font.token]?.type !== 'string'
      || !isRecord(font.assets?.normal) || !isRecord(font.assets?.italic)
      || typeof font.license !== 'string' || !font.license || !isRecord(font.provenance)) invalid(`theme.fonts.${role}`);
    assertKeys(font, ['token', 'assets', 'license', 'provenance'], `theme.fonts.${role}`);
    assertKeys(font.assets, ['normal', 'italic'], `theme.fonts.${role}.assets`);
    for (const style of ['normal', 'italic']) {
      const asset = font.assets[style];
      assertKeys(asset, ['path', 'sha256'], `theme.fonts.${role}.assets.${style}`);
      if (typeof asset.path !== 'string' || !asset.path || typeof asset.sha256 !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(asset.sha256)) invalid(`theme.fonts.${role}.assets.${style}`);
    }
    assertKeys(font.provenance, ['repository', 'revision'], `theme.fonts.${role}.provenance`);
    if (typeof font.provenance.repository !== 'string' || !font.provenance.repository
      || typeof font.provenance.revision !== 'string' || !/^[a-f0-9]{40}$/u.test(font.provenance.revision)) invalid(`theme.fonts.${role}.provenance`);
  }
  const typographyRoles = ['display', 'heading', 'title', 'label', 'strong', 'body', 'mono', 'expressive'];
  const variantTypes = { fontSize: ['dimension', 'px'], fontWeight: ['number', 'unitless'], lineHeight: ['number', 'unitless'], letterSpacing: ['string', 'string'] };
  assertKeys(typography, ['roles'], 'theme.typography');
  assertKeys(typography.roles, typographyRoles, 'theme.typography.roles');
  for (const role of typographyRoles) {
    const definition = typography.roles[role];
    if (!isRecord(definition) || source.tokens[definition.fontFamily]?.type !== 'string'
      || source.tokens[definition.color]?.type !== 'color' || !isRecord(definition.variants)
      || Object.keys(definition.variants).length === 0) invalid(`theme.typography.roles.${role}`);
    assertKeys(definition, ['fontFamily', 'color', 'variants'], `theme.typography.roles.${role}`);
    for (const [name, variant] of Object.entries(definition.variants)) {
      if (!/^[a-z][a-z0-9-]*$/u.test(name) || !isRecord(variant)) invalid(`theme.typography.roles.${role}.variants`);
      assertKeys(variant, Object.keys(variantTypes), `theme.typography.roles.${role}.variants.${name}`);
      for (const [key, [type, unit]] of Object.entries(variantTypes)) {
        const token = source.tokens[variant[key]];
        if (token?.type !== type || token.unit !== unit) invalid(`theme.typography.roles.${role}.variants.${name}.${key}`);
      }
    }
  }
}

/**
 * Check a source's Scale surface table against its tokens: the page colour, tints, solids and layers name colour tokens,
 * each layer is a tint over transparent in each scheme, and each layer's opaque token is that tint at the same weight over
 * the page colour in every branch. Every compiler that reads a source with a Scale block runs it.
 *
 * @param {object} source a token source whose `theme.scale` is present
 */
export function assertScaleSurfaces(source) {
  const invalid = (path) => { throw new TypeError(`MUXUI_THEME_SOURCE_METADATA_INVALID: ${path}`); };
  const { scale } = source.theme;
  const surfaces = scale?.surfaces;
  const colorToken = (id) => source.tokens[id]?.type === 'color';
  if (!isRecord(surfaces) || !colorToken(surfaces.ground) || !Array.isArray(surfaces.tints) || surfaces.tints.length === 0
    || !surfaces.tints.every(colorToken) || !isRecord(surfaces.solids) || !isRecord(surfaces.layers)) invalid('theme.scale.surfaces');
  assertKeys(surfaces, ['ground', 'tints', 'solids', 'layers'], 'theme.scale.surfaces');
  for (const [id, steps] of Object.entries(surfaces.solids)) {
    if (!colorToken(id) || !isRecord(steps) || Object.keys(steps).length === 0) invalid('theme.scale.surfaces.solids');
    assertKeys(steps, ['light', 'dark'], `theme.scale.surfaces.solids.${id}`);
    if (!Object.values(steps).every(colorToken)) invalid(`theme.scale.surfaces.solids.${id}`);
  }
  // Each layer's opaque token is a token of its own that no other surface table, the ground or another layer names.
  const opaques = Object.values(surfaces.layers).flatMap((steps) => (isRecord(steps) && steps.opaque !== undefined ? [steps.opaque] : []));
  const claimed = [surfaces.ground, ...Object.keys(surfaces.solids), ...Object.keys(surfaces.layers)];
  if (new Set(opaques).size !== opaques.length || opaques.some((id) => !colorToken(id) || claimed.includes(id))) invalid('theme.scale.surfaces.layers');
  for (const [id, steps] of Object.entries(surfaces.layers)) {
    if (!colorToken(id) || Object.hasOwn(surfaces.solids, id) || !isRecord(steps)) invalid('theme.scale.surfaces.layers');
    assertKeys(steps, ['light', 'dark', 'contrastFloor', 'opaque'], `theme.scale.surfaces.layers.${id}`);
    if (steps.contrastFloor !== undefined && steps.contrastFloor !== true) invalid(`theme.scale.surfaces.layers.${id}`);
    for (const colorScheme of ['light', 'dark']) {
      // The token's own recipe in each scheme is a tint over transparent, so a palette fit can only change its tint and weight.
      const { mix } = source.tokens[id].modes?.[`colorScheme.${colorScheme}`] ?? source.tokens[id];
      if (!colorToken(steps[colorScheme]) || mix?.color !== TRANSPARENT || !colorToken(mix.token)) invalid(`theme.scale.surfaces.layers.${id}`);
    }
    if (steps.opaque === undefined) continue;
    // The opaque token has the layer's mode branches, in any order, and its base and every branch are the layer's tint
    // at the same weight over the ground, never a recipe of its own.
    const layer = source.tokens[id];
    const opaque = source.tokens[steps.opaque];
    const modeKeys = Object.keys(layer.modes ?? {});
    if (!sameValue(Object.keys(opaque.modes ?? {}).sort(), [...modeKeys].sort())) invalid(`theme.scale.surfaces.layers.${id}.opaque`);
    for (const [branch, opaqueBranch] of [[layer, opaque], ...modeKeys.map((key) => [layer.modes[key], opaque.modes[key]])]) {
      if (branch.mix?.color !== TRANSPARENT || opaqueBranch.alias !== undefined || opaqueBranch.value !== undefined
        || !sameValue(opaqueBranch.mix, { ...branch.mix, color: surfaces.ground })) invalid(`theme.scale.surfaces.layers.${id}.opaque`);
    }
  }
}

function scaleAssignments(document, source) {
  if (document.scale === undefined) return null;
  return generateScaleTheme({ source, ...document.scale }).assignments;
}

function sameValue(left, right) {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right));
}

export function validateThemeAuthoringDocument(document, { source } = {}) {
  assertKeys(document, DOCUMENT_KEYS, 'document');
  if (document.schema !== 'muxui-theme-authoring-v1') throw new TypeError('MUXUI_THEME_SCHEMA_INVALID');
  if (typeof document.id !== 'string' || !/^muxui:theme:[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(document.id)) throw new TypeError('MUXUI_THEME_ID_INVALID');
  if (document.source !== 'muxui:token:default-theme') throw new TypeError('MUXUI_THEME_SOURCE_INVALID');
  if (document.tokenContractVersion !== TOKEN_CONTRACT_VERSION) throw contractError('document', document.tokenContractVersion, TOKEN_CONTRACT_VERSION, '. See the token contract migration guide.');
  assertSource(source, document);
  assertKeys(document.modes, MODE_AXES, 'document.modes');
  for (const axis of MODE_AXES) {
    if (!Array.isArray(document.modes[axis]) || document.modes[axis].length < 1 || new Set(document.modes[axis]).size !== document.modes[axis].length || document.modes[axis].some((value) => typeof value !== 'string')) throw new TypeError(`MUXUI_THEME_MODES_INVALID: ${axis}`);
    const declared = source.theme.modeAxes[axis];
    if (!Array.isArray(declared) || document.modes[axis].some((value) => !declared.includes(value))) throw new TypeError(`MUXUI_THEME_MODE_UNKNOWN: ${axis}`);
  }
  assertRecord(document.overrides, 'document.overrides');
  const tokens = source.tokens;
  for (const [id, value] of Object.entries(document.overrides)) {
    if (!/^(reference|semantic|component)\.[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/u.test(id)) throw new TypeError(`MUXUI_THEME_TOKEN_ID_INVALID: ${id}`);
    const token = tokens[id];
    if (!token) throw new TypeError(`MUXUI_THEME_OVERRIDE_UNKNOWN: ${id}`);
    assertKeys(value, ['type', 'unit', 'value', 'fluid', 'formula', 'effect', 'relative', 'mix'], `document.overrides.${id}`);
    validateTypedValue(value, token, `document.overrides.${id}`);
  }
  if (document.scale !== undefined) {
    assertKeys(document.scale, SCALE_KEYS, 'document.scale');
    if (!['standard', 'mono'].includes(document.scale.mode)) throw new TypeError('MUXUI_THEME_SCALE_MODE_INVALID');
    if (typeof document.scale.presetId !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(document.scale.presetId)) throw new TypeError('MUXUI_THEME_SCALE_PRESET_INVALID');
    if (typeof document.scale.namedColor !== 'string' || !OPAQUE_HEX.test(document.scale.namedColor)) throw new TypeError('MUXUI_THEME_COLOR_INVALID: document.scale.namedColor');
    if (typeof document.scale.neutralColor !== 'string' || !OPAQUE_HEX.test(document.scale.neutralColor)) throw new TypeError('MUXUI_THEME_COLOR_INVALID: document.scale.neutralColor');
    if (typeof document.scale.whiteAnchor !== 'boolean') throw new TypeError('MUXUI_THEME_SCALE_WHITE_ANCHOR_INVALID');
    if (!(document.scale.contrastPivot === 'auto' || CONTRAST_PIVOTS.includes(document.scale.contrastPivot))) throw new TypeError('MUXUI_THEME_SCALE_PIVOT_INVALID');
    if (document.scale.contrastAlgorithm !== undefined) assertContrastAlgorithm(document.scale.contrastAlgorithm);
    if (typeof document.scale.curvature !== 'number' || !Number.isFinite(document.scale.curvature) || document.scale.curvature < 0 || document.scale.curvature > 2) throw new TypeError('MUXUI_THEME_SCALE_CURVATURE_INVALID');
  }
  const generated = scaleAssignments(document, source);
  if (generated) {
    for (const [id, expected] of Object.entries(generated)) {
      if (!sameValue(document.overrides[id], expected)) throw new TypeError(`MUXUI_THEME_SCALE_ASSIGNMENT_INVALID: ${id}`);
    }
    for (const [id, value] of Object.entries(document.overrides)) {
      if (SCALE_OVERRIDE_ID.test(id) && !sameValue(value, generated[id])) throw new TypeError(`MUXUI_THEME_SCALE_ASSIGNMENT_INVALID: ${id}`);
    }
  }
  for (const [id, token] of Object.entries(tokens)) {
    if (token.overridePolicy === 'fixed' && Object.hasOwn(document.overrides, id) && !generated?.[id]) throw new TypeError(`MUXUI_THEME_FIXED_TOKEN: ${id}`);
  }
  // A layer's opaque token is always derived from the layer, so a document overrides the layer instead.
  for (const { opaque } of Object.values(source.theme.scale.surfaces.layers)) {
    if (opaque !== undefined && Object.hasOwn(document.overrides, opaque)) throw new TypeError(`MUXUI_THEME_DERIVED_TOKEN: ${opaque}`);
  }
  compilePureTokenGraph(source, {
    overrides: document.overrides,
    allowReferenceOverrides: (id) => generated !== null && Object.hasOwn(generated, id),
    fail: (code, message) => { throw new TypeError(`${code}: ${message}`); },
  });
  assertGroundAcyclic(source, document.overrides);
  return document;
}

/*
 * The composed surfaces are fitted over the page colour, so a page colour that reads one, through any reference in any
 * mode, is circular. The token graph cannot see it, since the surfaces read the page colour only once they are fitted,
 * so it is refused here with the graph's own cycle code, naming the path back to the page colour.
 */
function assertGroundAcyclic(source, overrides) {
  const { ground, solids, layers } = source.theme.scale.surfaces;
  const composed = new Set([...Object.keys(solids), ...Object.entries(layers).flatMap(([id, { opaque }]) => (opaque === undefined ? [id] : [id, opaque]))]);
  const references = (branch) => [branch.alias, branch.mix?.token, branch.mix?.color, branch.formula?.token].filter((id) => typeof id === 'string' && TOKEN_REFERENCE.test(id));
  const visited = new Set();
  const walk = (id, path) => {
    if (composed.has(id)) throw new TypeError(`MUXUI_TOKEN_ALIAS_CYCLE: token alias cycle: ${[...path, id, ground].join(' -> ')}`);
    if (visited.has(id)) return;
    visited.add(id);
    const definition = source.tokens[id];
    const branches = Object.hasOwn(overrides, id) ? [overrides[id]] : [definition, ...Object.values(definition.modes ?? {})];
    for (const next of branches.flatMap(references)) walk(next, [...path, id]);
  };
  walk(ground, []);
}

export function serializeThemeAuthoringDocument(document, options) {
  return `${JSON.stringify(canonicalize(validateThemeAuthoringDocument(document, options)), null, 2)}\n`;
}

function typedColor(value) { return { type: 'color', unit: 'hex', value }; }
function typedRadius(rem) { return { type: 'dimension', unit: 'px', value: rem * 16, relative: { value: rem, unit: 'rem' } }; }
function contrastScore(algorithm, backgroundHex, textHex) {
  return algorithm === 'apca-endpoint-v1' ? Math.abs(getApcaContrast(textHex, backgroundHex)) : contrastRatio(backgroundHex, textHex);
}

/**
 * Choose the shade-5 or shade-100 text for every shade of one palette.
 * `score` is the WCAG ratio or the absolute APCA Lc of the chosen text, and
 * `alternative` is the other endpoint. Auto picks the higher score under the
 * algorithm; a manual pivot gives shade-100 text to shades below it. Named and
 * neutral palettes follow the same rules.
 *
 * @param {Array<{shade: number, hex: string}>} palette
 * @param {{ pivot: 'auto'|number, algorithm: string }} options
 */
export function scaleForegrounds(palette, { pivot, algorithm }) {
  assertContrastAlgorithm(algorithm);
  if (!(pivot === 'auto' || CONTRAST_PIVOTS.includes(pivot))) throw new TypeError('MUXUI_THEME_SCALE_PIVOT_INVALID');
  const light = palette.find(({ shade }) => shade === 5)?.hex;
  const dark = palette.find(({ shade }) => shade === 100)?.hex;
  if (!light || !dark) throw new TypeError('MUXUI_THEME_SCALE_PALETTE_INVALID');
  return palette.map(({ shade, hex }) => {
    const lightScore = contrastScore(algorithm, hex, light);
    const darkScore = contrastScore(algorithm, hex, dark);
    const useLight = pivot === 'auto' ? lightScore >= darkScore : shade >= pivot;
    const score = useLight ? lightScore : darkScore;
    return {
      shade,
      text: useLight ? light : dark,
      alternative: useLight ? dark : light,
      score,
      alternativeScore: useLight ? darkScore : lightScore,
      safe: score >= SAFE_CONTRAST_SCORE[algorithm],
    };
  });
}

// WCAG diagnostics keep ratio/alternativeRatio; APCA reports absolute Lc.
function unsafeForeground(token, shade, choice, { algorithm, pivot, colorScheme }) {
  const scores = algorithm === 'apca-endpoint-v1'
    ? { lc: Number(choice.score.toFixed(1)), alternativeLc: Number(choice.alternativeScore.toFixed(1)) }
    : { ratio: Number(choice.score.toFixed(3)), alternativeRatio: Number(choice.alternativeScore.toFixed(3)) };
  return { code: 'MUXUI_SCALE_CONTRAST_UNSAFE', ...(colorScheme ? { colorScheme } : {}), token, shade, algorithm, ...scores, pivot };
}

// Dark neutral stops have an extra blackened canvas at 5, then map 10..100
// to the reversed 100..10 base stops. This is not a simple 27-stop reversal.
function modePalettes(named, neutral) {
  const blackened = blackenHex(neutral.at(-1).hex);
  return {
    named: named.map(({ shade }, index) => ({ shade, hex: named[named.length - 1 - index].hex })),
    neutral: neutral.map(({ shade }, index) => ({ shade, hex: index === 0 ? blackened : neutral[neutral.length - index].hex })),
  };
}

function channels(hex) { return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16)); }
function hexChannels(hex) { return [...channels(hex), hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1]; }
const TOKEN_REFERENCE = /^(?:reference|semantic|component)\./u;

/**
 * A compiled colour token as the browser composes it: nested srgb mixes are
 * followed without rounding between them, as color-mix keeps fractional
 * channels. Returns [red, green, blue] on 0..255 and alpha on 0..1.
 *
 * @param {Record<string, { value: string, mix?: { token: string, color: string, weight: number } }>} tokens compiled tokens
 * @param {string} id
 */
export function composedChannels(tokens, id) {
  const { value, mix } = tokens[id];
  if (!mix) return hexChannels(value);
  const left = composedChannels(tokens, mix.token);
  const right = TOKEN_REFERENCE.test(mix.color) ? composedChannels(tokens, mix.color) : hexChannels(mix.color);
  const { weight } = mix;
  // Premultiplied, as mixColor and color-mix do; two opaque colours stay exactly opaque.
  const alpha = left[3] === 1 && right[3] === 1 ? 1 : left[3] * weight + right[3] * (1 - weight);
  const mixed = [0, 1, 2].map((index) => alpha === 0 ? 0 : (left[index] * left[3] * weight + right[index] * right[3] * (1 - weight)) / alpha);
  return [...mixed, alpha];
}

// WCAG 2 contrast between two opaque colours given as unrounded 0..255 channels.
function channelContrast(left, right) {
  const luminance = (color) => [0.2126, 0.7152, 0.0722].reduce((sum, factor, index) => {
    const channel = color[index] / 255;
    return sum + factor * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
  const [lighter, darker] = [luminance(left), luminance(right)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Fit one composed surface: the tint and weight (in thousandths, at most
 * `maxWeight`, a number from 0 to 1 floored to thousandths) whose srgb mix over the ground lands nearest the solid colour, by
 * the largest channel difference, measured unrounded. Ties keep the smaller
 * total difference, then the earlier tint, then the lower weight. Only an opaque
 * tint over an opaque ground is a candidate, so the mix is always opaque; the
 * same tint at the same weight over transparent composites to the same colour
 * on the ground. With `minContrast`, only a mix with at least that WCAG contrast
 * against the ground is a candidate. Returns null when no tint qualifies.
 *
 * @param {{ ground: number[], solid: string, tints: Record<string, number[]>, maxWeight?: number, minContrast?: number }} colors ground and tints as `composedChannels` gives them; the solid an opaque hex; tints keyed by token id
 */
export function fitScaleSurface({ ground, solid, tints, maxWeight = 1, minContrast }) {
  if (typeof maxWeight !== 'number' || !Number.isFinite(maxWeight) || maxWeight < 0 || maxWeight > 1) throw new TypeError('MUXUI_THEME_NUMBER_INVALID: maxWeight');
  // Weights are searched in thousandths, so the cap is the last thousandth at or under it. A product can round up to the
  // next thousandth (0.11699999999999999 * 1000 is 117), so a step past the cap steps back.
  const scaled = Math.floor(maxWeight * 1000);
  const cap = scaled / 1000 > maxWeight ? scaled - 1 : scaled;
  if (ground[3] !== 1) return null;
  const solidChannels = channels(solid);
  let best = null;
  for (const [tint, tintChannels] of Object.entries(tints)) {
    if (tintChannels[3] !== 1) continue;
    // The best weight lies between the channels' exact weights; search that window only.
    const exact = [0, 1, 2].flatMap((index) => tintChannels[index] === ground[index] ? [] : [(solidChannels[index] - ground[index]) / (tintChannels[index] - ground[index])]);
    if (exact.length === 0) continue;
    // A contrast floor can push the weight anywhere up to the cap, so it searches the whole range.
    const high = minContrast === undefined ? Math.min(cap, Math.ceil((Math.max(...exact) + 0.01) * 1000)) : cap;
    // A tint on the far side of the ground from the solid only reaches it at a negative weight, which is no mix.
    if (high < 0) continue;
    const from = minContrast === undefined ? Math.max(0, Math.floor((Math.min(...exact) - 0.01) * 1000)) : 0;
    // A window wholly past a cap below 1 searches the cap alone; uncapped, a tint that only reaches past 1 is no candidate.
    const low = cap < 1000 ? Math.min(high, from) : from;
    for (let step = low; step <= high; step += 1) {
      const weight = step / 1000;
      const mixed = [0, 1, 2].map((index) => tintChannels[index] * weight + ground[index] * (1 - weight));
      if (minContrast !== undefined && channelContrast(mixed, ground) < minContrast) continue;
      const differences = mixed.map((value, index) => Math.abs(value - solidChannels[index]));
      const drift = Math.max(...differences);
      const total = differences[0] + differences[1] + differences[2];
      if (!best || drift < best.drift || (drift === best.drift && total < best.total)) best = { tint, weight, mixed, drift, total };
    }
  }
  if (!best) return null;
  const hex = `#${best.mixed.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  return { tint: best.tint, weight: best.weight, hex, drift: best.drift };
}

/*
 * Each surface in `theme.scale.surfaces.solids` is the page colour with a
 * neutral tint over it, fitted to the solid step it stands for in this
 * palette. A surface no opaque tint can reach within SURFACE_DRIFT_LIMIT, any
 * surface over a translucent page colour or on a translucent step, and a scheme
 * a surface does not list keep the source's own alias, which is that step.
 *
 * Each surface in `theme.scale.surfaces.layers` is one tint over transparent,
 * so it tints whatever it sits on. Its tint is one of the scale tints or the
 * source recipe's own, at the weight (at most SURFACE_LAYER_MAX_WEIGHT) whose
 * composite on the page colour lands nearest its step. A layer marked
 * `contrastFloor` (the track) also keeps at least its step's contrast against
 * the page colour: where the nearest fit falls short, it takes the nearest fit
 * that reaches it. A layer is a tint only within SURFACE_LAYER_MATCH_LIMIT of its
 * colour; where no tint qualifies, or the page colour or the step is translucent,
 * it is the step itself.
 *
 * Only fitted surfaces are returned. A palette whose page colour, tints, steps
 * and layer tints all equal the source's returns nothing, so it keeps the
 * source's own definitions exactly. Surfaces neither table lists, such as hover
 * and pressed, always keep the source's own definition.
 */
function composedSurfaces(source, overrides, colorScheme) {
  const { ground, tints, solids, layers } = source.theme.scale.surfaces;
  const layerTint = (id) => (source.tokens[id].modes?.[`colorScheme.${colorScheme}`] ?? source.tokens[id]).mix.token;
  const steps = [...Object.values(solids), ...Object.values(layers)].flatMap((step) => step[colorScheme] ?? []);
  const { tokens } = compilePureTokenGraph(source, { modes: { colorScheme }, overrides, allowReferenceOverrides: true });
  const { tokens: sourceTokens } = compilePureTokenGraph(source, { modes: { colorScheme } });
  if ([ground, ...tints, ...steps, ...Object.keys(layers).map(layerTint)].every((id) => sameValue(composedChannels(tokens, id), composedChannels(sourceTokens, id)))) return {};
  const groundChannels = composedChannels(tokens, ground);
  const channelsOf = (ids) => Object.fromEntries([...new Set(ids)].map((id) => [id, composedChannels(tokens, id)]));
  const tintChannels = channelsOf(tints);
  const output = {};
  // A fit matches colour only, so a translucent step keeps its own definition: the solid its alias, the layer the step.
  const translucent = (stepId) => composedChannels(tokens, stepId)[3] !== 1;
  for (const [id, step] of Object.entries(solids)) {
    if (step[colorScheme] === undefined || translucent(step[colorScheme])) continue;
    const fit = fitScaleSurface({ ground: groundChannels, solid: tokens[step[colorScheme]].value, tints: tintChannels });
    if (fit && fit.drift <= SURFACE_DRIFT_LIMIT && fit.weight < 1) output[id] = { ...typedColor(fit.hex), mix: { space: 'srgb', token: fit.tint, color: ground, weight: fit.weight } };
  }
  for (const [id, step] of Object.entries(layers)) {
    const request = { ground: groundChannels, solid: tokens[step[colorScheme]].value, tints: channelsOf([...tints, layerTint(id)]), maxWeight: SURFACE_LAYER_MAX_WEIGHT };
    let fit = translucent(step[colorScheme]) ? null : fitScaleSurface(request);
    if (fit && step.contrastFloor) {
      const floor = channelContrast(channels(request.solid), groundChannels);
      const mixed = [0, 1, 2].map((index) => request.tints[fit.tint][index] * fit.weight + groundChannels[index] * (1 - fit.weight));
      if (channelContrast(mixed, groundChannels) < floor) fit = fitScaleSurface({ ...request, minContrast: floor });
    }
    // A weight of 0 is no tint at all, so it counts as none.
    output[id] = fit && fit.weight > 0 && fit.drift <= SURFACE_LAYER_MATCH_LIMIT
      ? { ...typedColor(mixColor(tokens[fit.tint].value, TRANSPARENT, fit.weight)), mix: { space: 'srgb', token: fit.tint, color: TRANSPARENT, weight: fit.weight } }
      // The solid step itself, as an opaque composed surface paints it: at weight 1 the ground does not show.
      : { ...typedColor(request.solid), mix: { space: 'srgb', token: step[colorScheme], color: ground, weight: 1 } };
    if (step.opaque !== undefined) output[step.opaque] = opaqueLayer({ ...tokens, [id]: output[id] }, id, ground);
  }
  return output;
}

/*
 * A layer's opaque token: what the layer paints over the page colour, as one colour. An opaque tint over transparent is
 * the same tint at the same weight over the page colour; an opaque layer (its solid step, or a document's opaque colour)
 * keeps its own recipe; any other colour a document gives the layer is composited onto the page colour. `tokens` holds the
 * layer as `id`, as composedChannels reads it.
 */
function opaqueLayer(tokens, id, ground) {
  const { value, mix } = tokens[id];
  if (mix?.color === TRANSPARENT && composedChannels(tokens, mix.token)[3] === 1) {
    return { ...typedColor(mixColor(tokens[mix.token].value, tokens[ground].value, mix.weight)), mix: { ...mix, color: ground } };
  }
  const layer = composedChannels(tokens, id);
  if (layer[3] === 1) return { ...typedColor(value), ...(mix ? { mix: structuredClone(mix) } : {}) };
  // Source over: the layer at its alpha on the page colour, rounded once.
  const page = composedChannels(tokens, ground);
  const alpha = layer[3] + page[3] * (1 - layer[3]);
  const composite = [0, 1, 2].map((index) => (alpha === 0 ? 0 : (layer[index] * layer[3] + page[index] * page[3] * (1 - layer[3])) / alpha));
  const encoded = [...composite, alpha * 255].map((channel) => Math.round(channel).toString(16).padStart(2, '0'));
  return typedColor(`#${encoded.slice(0, alpha === 1 ? 3 : 4).join('')}`);
}

// Where a document sets a layer itself, its opaque token follows that value rather than the fitted one.
function documentOpaqueLayers(source, overrides, assigned, options) {
  const { ground, layers } = source.theme.scale.surfaces;
  const set = Object.entries(layers).filter(([id, { opaque }]) => opaque !== undefined && Object.hasOwn(assigned, id));
  if (set.length === 0) return {};
  const { tokens } = compilePureTokenGraph(source, { ...options, overrides });
  return Object.fromEntries(set.map(([id, { opaque }]) => [opaque, opaqueLayer(tokens, id, ground)]));
}

export function generateScaleTheme(inputs) {
  assertRecord(inputs, 'scale');
  if (!['standard', 'named', 'mono', 'monochrome'].includes(inputs.mode)) throw new TypeError('MUXUI_THEME_SCALE_MODE_INVALID');
  if (inputs.whiteAnchor !== undefined && typeof inputs.whiteAnchor !== 'boolean') throw new TypeError('MUXUI_THEME_SCALE_WHITE_ANCHOR_INVALID');
  const source = inputs.source;
  assertSource(source, { source: 'muxui:token:default-theme', tokenContractVersion: TOKEN_CONTRACT_VERSION });
  const sourceScale = source.theme.scale;
  const namedShades = sourceScale.namedShades;
  const neutralShades = sourceScale.neutralShades;
  const radiusBase = sourceScale.radius.base;
  const radiusMultipliers = sourceScale.radius.multipliers;
  const mode = inputs.mode === 'mono' || inputs.mode === 'monochrome' ? 'monochrome' : 'named';
  assertHex(inputs.namedColor, 'scale.namedColor'); assertHex(inputs.neutralColor, 'scale.neutralColor');
  const pivot = inputs.contrastPivot ?? sourceScale.contrast.defaultPivot;
  if (!(pivot === 'auto' || sourceScale.contrast.pivots.includes(pivot))) throw new TypeError('MUXUI_THEME_SCALE_PIVOT_INVALID');
  const algorithm = inputs.contrastAlgorithm === undefined ? sourceScale.contrast.defaultAlgorithm : inputs.contrastAlgorithm;
  assertContrastAlgorithm(algorithm);
  const curvature = inputs.curvature ?? sourceScale.radius.curvature.default;
  if (typeof curvature !== 'number' || !Number.isFinite(curvature) || curvature < sourceScale.radius.curvature.minimum || curvature > sourceScale.radius.curvature.maximum) throw new TypeError('MUXUI_THEME_SCALE_CURVATURE_INVALID');
  // Both palettes come out tuned: every shade passes WCAG 2 and APCA against its endpoint texts.
  const mono = mode === 'monochrome' ? generateMonochromePalette(inputs.namedColor, { whiteAnchor: Boolean(inputs.whiteAnchor) }).filter(({ shade }) => neutralShades.includes(shade)) : null;
  const named = mono ? mono.filter(({ shade }) => namedShades.includes(shade)) : generatePalette(inputs.namedColor, 'named', { shades: namedShades });
  const activeNeutral = mono ?? generatePalette(inputs.neutralColor, 'neutral', { whiteAnchor: Boolean(inputs.whiteAnchor), shades: neutralShades });
  const assignments = {};
  for (const entry of named) assignments[`reference.color.brand-${entry.shade}`] = typedColor(entry.hex);
  for (const entry of activeNeutral) assignments[`reference.color.neutral-${entry.shade}`] = typedColor(entry.hex);

  const radiusAssignments = {};
  for (const [name, multiplier] of Object.entries(radiusMultipliers)) {
    radiusAssignments[`reference.dimension.radius-${name}`] = typedRadius(multiplier * radiusBase * curvature);
  }
  Object.assign(assignments, radiusAssignments);

  const foregrounds = { light: {}, dark: {} };
  const diagnostics = [];
  const darkPalettes = modePalettes(named, activeNeutral);
  const darkAssignments = { ...assignments };
  const options = { pivot, algorithm };
  const namedLight = scaleForegrounds(named, options);
  const namedDark = scaleForegrounds(darkPalettes.named, options);
  namedLight.forEach((light, index) => {
    const dark = namedDark[index];
    const { shade } = light;
    const token = `semantic.color.color-${shade}-fg`;
    foregrounds.light[shade] = light.text;
    foregrounds.dark[shade] = dark.text;
    assignments[token] = typedColor(light.text);
    darkAssignments[token] = typedColor(dark.text);
    if (!light.safe) diagnostics.push(unsafeForeground(token, shade, light, options));
    if (!dark.safe) diagnostics.push(unsafeForeground(token, shade, dark, { ...options, colorScheme: 'dark' }));
  });
  const neutralLight = scaleForegrounds(activeNeutral, options);
  const neutralDark = scaleForegrounds(darkPalettes.neutral, options);
  neutralLight.forEach((light, index) => {
    const dark = neutralDark[index];
    const { shade } = light;
    const token = `semantic.color.neutral-${shade}-fg`;
    foregrounds.light[`neutral-${shade}`] = light.text;
    foregrounds.dark[`neutral-${shade}`] = dark.text;
    assignments[token] = typedColor(light.text);
    darkAssignments[token] = {
      ...typedColor(dark.text),
      ...(dark.text === darkPalettes.neutral[0].hex ? { mix: { space: 'srgb', token: 'semantic.color.neutral-10', color: '#000000', weight: BLACKEN_WEIGHT } } : {}),
    };
    if (!light.safe) diagnostics.push(unsafeForeground(token, shade, light, options));
    if (!dark.safe) diagnostics.push(unsafeForeground(token, shade, dark, { ...options, colorScheme: 'dark' }));
  });
  // Surfaces stay out of `assignments`: a document need not record them, and its own value wins.
  const surfacesByMode = { light: composedSurfaces(source, assignments, 'light'), dark: composedSurfaces(source, darkAssignments, 'dark') };
  return {
    mode,
    presetId: inputs.presetId,
    palettes: { named, neutral: activeNeutral },
    assignments,
    overrides: assignments,
    assignmentsByMode: { light: assignments, dark: darkAssignments },
    surfacesByMode,
    radius: { curvature, unit: 'rem', base: radiusBase, multipliers: radiusMultipliers },
    contrast: { algorithm, pivot, foregrounds },
    diagnostics,
  };
}

function selectModes(document, source, modes) {
  if (modes !== undefined && (!isRecord(modes) || Object.keys(modes).some((axis) => !Object.hasOwn(document.modes, axis)))) throw new TypeError('MUXUI_THEME_MODES_INVALID');
  const selected = {};
  for (const axis of ['colorScheme', 'contrast', 'motion', 'density', 'direction']) {
    const value = modes?.[axis] ?? (document.modes[axis].includes(source.theme.defaultModes[axis]) ? source.theme.defaultModes[axis] : document.modes[axis][0]);
    if (!document.modes[axis].includes(value) || !source.theme.modeAxes[axis].includes(value)) throw new TypeError(`MUXUI_THEME_MODE_UNKNOWN: ${axis}.${value}`);
    selected[axis] = value;
  }
  return selected;
}

function nativeTheme(tokens, target, rootFontSizePx) {
  if (rootFontSizePx !== undefined && (!Number.isFinite(rootFontSizePx) || rootFontSizePx <= 0)) throw new TypeError('MUXUI_THEME_ROOT_METRIC_INVALID');
  const diagnostics = [];
  const output = {};
  for (const [id, token] of Object.entries(tokens)) {
    const code = token.fluid ? 'MUXUI_THEME_FLUID_RECIPE_DEFERRED'
      : token.formula ? 'MUXUI_THEME_FORMULA_DEFERRED'
        : token.relative && rootFontSizePx === undefined ? 'MUXUI_THEME_RELATIVE_ROOT_METRIC_REQUIRED' : null;
    if (code) { diagnostics.push({ code, id, target }); continue; }
    output[id] = Object.freeze({ ...token, ...(token.relative ? { value: token.relative.value * rootFontSizePx } : {}) });
  }
  return { tokens: Object.freeze(output), diagnostics: Object.freeze(diagnostics) };
}

export function compileThemeAuthoringDocument(document, { source, target = 'web.css', selector = ':root', modes, responsive = false, rootFontSizePx } = {}) {
  validateThemeAuthoringDocument(document, { source });
  if (!['web.css', 'native.ios', 'native.android'].includes(target)) throw new TypeError(`MUXUI_THEME_TARGET_UNSUPPORTED: ${target}`);
  if (typeof selector !== 'string' || !/^:root$|^(?:\.[a-z][a-z0-9_-]*)+$/u.test(selector)) throw new TypeError('MUXUI_THEME_SELECTOR_INVALID');
  if (!isRecord(source) || !isRecord(source.tokens)) throw new TypeError('MUXUI_THEME_SOURCE_REQUIRED');
  const generated = document.scale === undefined ? null : generateScaleTheme({ source, ...document.scale });
  const selectedModes = selectModes(document, source, modes);
  const diagnostics = generated?.diagnostics.filter(({ colorScheme = 'light' }) => colorScheme === selectedModes.colorScheme) ?? [];
  const scaleOverrides = generated?.assignmentsByMode?.[selectedModes.colorScheme] ?? generated?.assignments ?? {};
  const assigned = generated === null ? document.overrides : {
    ...document.overrides,
    ...Object.fromEntries(Object.keys(generated.assignments).map((id) => [id, scaleOverrides[id] ?? document.overrides[id]])),
  };
  // Surfaces are fitted to the theme's own steps, Scale or not, and sit under the document's overrides;
  // every other generated value sits over them.
  const fitted = { ...composedSurfaces(source, assigned, selectedModes.colorScheme), ...assigned };
  const options = {
    modes: selectedModes,
    responsive,
    allowReferenceOverrides: (id) => generated !== null && Object.hasOwn(generated.assignments, id),
    fail: (code, message) => { throw new TypeError(`${code}: ${message}`); },
  };
  const overrides = { ...fitted, ...documentOpaqueLayers(source, fitted, assigned, options) };
  const graph = compilePureTokenGraph(source, { ...options, overrides });
  const tokens = graph.tokens;
  if (target === 'web.css') return { css: `${selector} {\n${Object.values(tokens).sort((left, right) => left.id.localeCompare(right.id)).map((token) => cssDeclaration(token, graph.dependencies)).join('\n')}\n}`, tokens, modes: graph.modes, diagnostics };
  const native = nativeTheme(tokens, target, rootFontSizePx);
  return { tokens: native.tokens, modes: graph.modes, diagnostics: [...diagnostics, ...native.diagnostics] };
}

/**
 * Compile one of the canonical Scale presets through the same authoring path
 * used by Scale. The preset definitions and seed token references stay in the
 * canonical source; this helper only resolves them into a validated document
 * and target-specific compilation result.
 */
export function compileScalePresetTheme({ source, collection = 'standard', presetId, target = 'web.css', selector = ':root', modes, whiteAnchor = false, contrastPivot, contrastAlgorithm, curvature } = {}) {
  assertSource(source, { source: 'muxui:token:default-theme', tokenContractVersion: TOKEN_CONTRACT_VERSION });
  if (!['standard', 'monochrome'].includes(collection)) throw new TypeError('MUXUI_THEME_SCALE_COLLECTION_INVALID');
  if (typeof presetId !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(presetId)) throw new TypeError('MUXUI_THEME_SCALE_PRESET_INVALID');
  const scale = source.theme.scale;
  const presets = collection === 'standard' ? scale.standardPresets : scale.monochromePresets;
  const preset = presets.find(({ id }) => id === presetId);
  if (!preset) throw new TypeError('MUXUI_THEME_SCALE_PRESET_INVALID');
  const sourceTokens = compilePureTokenGraph(source).tokens;
  const namedColorToken = preset.namedColor ?? preset.color;
  const neutralColorToken = preset.neutralColor ?? preset.color;
  const namedColor = sourceTokens[namedColorToken]?.value;
  const neutralColor = sourceTokens[neutralColorToken]?.value;
  if (typeof namedColor !== 'string' || typeof neutralColor !== 'string') throw new TypeError('MUXUI_THEME_SCALE_PRESET_INVALID');
  const inputs = {
    mode: collection === 'monochrome' ? 'mono' : 'standard',
    presetId,
    namedColor,
    neutralColor,
    whiteAnchor,
    contrastPivot: contrastPivot ?? scale.contrast.defaultPivot,
    // Only an omitted method takes the default; null or anything else is validated and rejected.
    contrastAlgorithm: contrastAlgorithm === undefined ? scale.contrast.defaultAlgorithm : contrastAlgorithm,
    curvature: curvature ?? scale.radius.curvature.default,
  };
  const generated = generateScaleTheme({ source, ...inputs });
  const document = {
    schema: 'muxui-theme-authoring-v1',
    id: `muxui:theme:${collection}-${presetId}`,
    source: source.id,
    tokenContractVersion: source.tokenContractVersion,
    modes: structuredClone(source.theme.modeAxes),
    overrides: generated.assignments,
    scale: inputs,
  };
  const compiled = compileThemeAuthoringDocument(document, { source, target, selector, modes });
  const primary = generated.palettes.named.find(({ shade }) => shade === 60)?.hex;
  const secondary = generated.palettes.neutral.find(({ shade }) => shade === 20)?.hex;
  if (!primary || !secondary) throw new TypeError('MUXUI_THEME_SCALE_PRESET_INVALID');
  return Object.freeze({
    collection,
    preset: Object.freeze({
      id: `${collection}-${preset.id}`,
      presetId: preset.id,
      name: preset.name,
      description: preset.description,
      collection,
      swatch: Object.freeze({ primary, secondary }),
    }),
    inputs: Object.freeze(inputs),
    document: Object.freeze(document),
    generated,
    compiled,
  });
}

// The four blocks of a theme stylesheet: colour scheme by contrast. A scope without a scheme of its own follows the scheme
// around it. The light blocks match a scope that is not dark; the dark blocks sit in one dark @scope, up to the next nested
// scheme, and match the dark scope itself and every scope in it without a scheme, where they win over the light blocks by
// scope proximity at equal specificity. The scheme conditions are in :where(), so a consumer's later rule that names the
// scope with any further condition outranks both.
const STYLESHEET_STATES = Object.freeze([
  ['light', 'standard', ":where(:not([data-muxui-color-scheme='dark'])):not([data-muxui-contrast='more'])"],
  ['light', 'more', ":where(:not([data-muxui-color-scheme='dark']))[data-muxui-contrast='more']"],
  ['dark', 'standard', ":where(:scope, :not([data-muxui-color-scheme])):not([data-muxui-contrast='more'])"],
  ['dark', 'more', ":where(:scope, :not([data-muxui-color-scheme]))[data-muxui-contrast='more']"],
]);
const STYLESHEET_DARK_SCOPE = "@scope ([data-muxui-color-scheme='dark']) to ([data-muxui-color-scheme])";
const STYLESHEET_SCOPE = /^(?::root|\[data-muxui-theme='[a-z0-9]+(?:-[a-z0-9]+)*'\]|(?:\.[a-z][a-z0-9_-]*)+)$/u;
const STYLESHEET_LAYER_ORDER = '@layer muxui.tokens, muxui.components, muxui.utilities;';

// Every token that reads a seed, directly or through others, in any of the graphs.
function dependentClosure(seeds, graphs) {
  const dependents = new Map();
  for (const graph of graphs) {
    for (const [id, dependencies] of Object.entries(graph.dependencies)) {
      for (const dependency of dependencies) dependents.set(dependency, [...(dependents.get(dependency) ?? []), id]);
    }
  }
  const closure = new Set(seeds);
  const pending = [...closure];
  while (pending.length > 0) {
    for (const dependent of dependents.get(pending.pop()) ?? []) {
      if (!closure.has(dependent)) { closure.add(dependent); pending.push(dependent); }
    }
  }
  return closure;
}

/**
 * Compile one theme document into the stylesheet Mux ships for a preset: four
 * blocks in `@layer muxui.tokens` under `scope`, light and dark by standard
 * and more contrast, with values resolved, so the scope paints the theme on
 * its own. The two dark blocks sit in a dark `@scope`, so a scope without a
 * scheme of its own follows the scheme around it. The blocks declare every token that differs from the default theme
 * in any of the four (a colour, a radius, a weight), every colour the
 * document's Scale inputs assign, and every token that reads one of those.
 * A token that a motion, density, direction or responsive block changes is
 * refused rather than frozen at one value.
 * `scope` defaults to `[data-muxui-theme='<slug>']` from the document id.
 * Returns the layered `css`, the bare `body` of four blocks, the declared
 * `tokenIds` and the compiler's `diagnostics` for every state.
 *
 * @param {object} document a `muxui-theme-authoring-v1` document
 * @param {{ source: object, scope?: string }} options the canonical token source; the selector the blocks scope to
 */
export function compileThemeStylesheet(document, { source, scope } = {}) {
  validateThemeAuthoringDocument(document, { source });
  const selector = scope ?? `[data-muxui-theme='${document.id.slice('muxui:theme:'.length)}']`;
  if (typeof selector !== 'string' || !STYLESHEET_SCOPE.test(selector)) throw new TypeError('MUXUI_THEME_STYLESHEET_SCOPE_INVALID');
  const fluid = Object.keys(document.overrides).filter((id) => document.overrides[id].fluid !== undefined);
  if (fluid.length > 0) throw new TypeError(`MUXUI_THEME_STYLESHEET_MODE_HIDDEN: ${fluid.join(',')}`);
  const states = STYLESHEET_STATES.map(([colorScheme, contrast, suffix]) => ({
    suffix,
    defaults: compilePureTokenGraph(source, { modes: { colorScheme, contrast } }),
    ...compileThemeAuthoringDocument(document, { source, modes: { colorScheme, contrast } }),
  }));
  // The default theme in every other mode value and responsive: what styles.css's mode blocks declare.
  const { modeAxes, defaultModes } = source.theme;
  const modeGraphs = [
    ...['motion', 'density', 'direction'].flatMap((axis) => modeAxes[axis].filter((value) => value !== defaultModes[axis])
      .map((value) => compilePureTokenGraph(source, { modes: { [axis]: value } }))),
    compilePureTokenGraph(source, { responsive: true }),
  ];
  const base = states[0].defaults.tokens;
  const modeBound = new Set(Object.keys(base).filter((id) => modeGraphs.some(({ tokens }) => cssValue(tokens[id]) !== cssValue(base[id]))));
  const generated = document.scale === undefined ? null : generateScaleTheme({ source, ...document.scale });
  const seeds = [
    ...Object.keys(generated?.assignments ?? {}).filter((id) => source.tokens[id]?.type === 'color'),
    ...Object.keys(base).filter((id) => states.some(({ tokens, defaults }) => cssValue(tokens[id]) !== cssValue(defaults.tokens[id]))),
  ];
  const tokenIds = [...dependentClosure(seeds, [...states.map(({ defaults }) => defaults), ...modeGraphs])].sort((left, right) => left.localeCompare(right));
  // A token the document sets is hidden in a mode block even where it equals the default, which the seeds leave out.
  const hidden = [...new Set([...Object.keys(document.overrides), ...tokenIds])].filter((id) => modeBound.has(id)).sort((left, right) => left.localeCompare(right));
  if (hidden.length > 0) throw new TypeError(`MUXUI_THEME_STYLESHEET_MODE_HIDDEN: ${hidden.join(',')}`);
  // A transition is several declarations, which this one-declaration-per-token form cannot carry.
  const unsupported = tokenIds.filter((id) => source.tokens[id].type === 'transition');
  if (unsupported.length > 0) throw new TypeError(`MUXUI_THEME_STYLESHEET_TOKEN_UNSUPPORTED: ${unsupported.join(',')}`);
  const blocks = states.map(({ suffix, tokens }) => `${selector}${suffix} {\n${tokenIds.map((id) => `  ${cssName(id)}: ${cssValue(tokens[id])};`).join('\n')}\n}`);
  const dark = blocks.slice(2).join('\n\n').replace(/^(?=.)/gmu, '  ');
  const body = `${blocks.slice(0, 2).join('\n\n')}\n\n${STYLESHEET_DARK_SCOPE} {\n${dark}\n}`;
  const diagnostics = [...new Map(states.flatMap(({ diagnostics: found }) => found).map((entry) => [JSON.stringify(entry), entry])).values()];
  return Object.freeze({
    css: `${STYLESHEET_LAYER_ORDER}\n\n@layer muxui.tokens {\n${body}\n}\n`,
    body,
    tokenIds: Object.freeze(tokenIds),
    diagnostics: Object.freeze(diagnostics),
  });
}
