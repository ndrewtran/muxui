import { channelsHex, compilePureTokenGraph, composedChannels, cssDeclaration, cssName, cssValue, hexChannels, mixChannels, validatePureLiteral } from './core.mjs';
import { BLACKEN_WEIGHT, NAMED_SHADES, NEUTRAL_SHADES, blackenHex, generatePalette, generateMonochromePalette, getApcaContrast, getContrastRatio as contrastRatio } from './scale-palette.mjs';
export { NAMED_SHADES, NEUTRAL_SHADES, randomScaleBaseColor } from './scale-palette.mjs';
export { composedChannels } from './core.mjs';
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
const TOKEN_CONTRACT_VERSION = '10.0.0';
const DOCUMENT_KEYS = ['schema', 'id', 'source', 'tokenContractVersion', 'modes', 'overrides', 'scale'];
const MODE_AXES = ['colorScheme', 'contrast', 'motion', 'density', 'direction'];
const SCALE_KEYS = ['mode', 'presetId', 'namedColor', 'neutralColor', 'whiteAnchor', 'contrastPivot', 'contrastAlgorithm', 'curvature'];
const HEX = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;
const OPAQUE_HEX = /^#[0-9a-f]{6}$/iu;
const SCALE_OVERRIDE_ID = /^(?:reference\.color\.(?:brand|neutral)-\d+|reference\.dimension\.radius-(?:xs|m|l|xl|2xl)|semantic\.color\.(?:color|neutral)-\d+-fg)$/u;
const RADIUS_FACTORS = Object.freeze({ xs: 4, m: 8, l: 12, xl: 16, '2xl': 24 });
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
  const variantTypes = { fontSize: ['dimension', 'px'], fontWeight: ['number', 'unitless'], lineHeight: ['dimension', 'px'], letterSpacing: ['string', 'string'] };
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

function sameValue(left, right) {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right));
}

// A document's own fields and its source, checked on every call, cached or not.
function checkHeader(document, source) {
  assertKeys(document, DOCUMENT_KEYS, 'document');
  if (document.schema !== 'muxui-theme-authoring-v1') throw new TypeError('MUXUI_THEME_SCHEMA_INVALID');
  if (typeof document.id !== 'string' || !/^muxui:theme:[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(document.id)) throw new TypeError('MUXUI_THEME_ID_INVALID');
  if (document.source !== 'muxui:token:default-theme') throw new TypeError('MUXUI_THEME_SOURCE_INVALID');
  if (document.tokenContractVersion !== TOKEN_CONTRACT_VERSION) throw contractError('document', document.tokenContractVersion, TOKEN_CONTRACT_VERSION, '. See the token contract migration guide.');
  assertSource(source, document);
}

// The checks past the header a document must pass before it is compiled; returns its Scale generation, or null without Scale inputs.
function checkDocument(document, source, scale) {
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
  const generated = document.scale === undefined ? null : scale ?? generateScaleTheme({ source, ...document.scale });
  if (generated) {
    for (const [id, expected] of Object.entries(generated.assignments)) {
      if (!sameValue(document.overrides[id], expected)) throw new TypeError(`MUXUI_THEME_SCALE_ASSIGNMENT_INVALID: ${id}`);
    }
    for (const [id, value] of Object.entries(document.overrides)) {
      if (SCALE_OVERRIDE_ID.test(id) && !sameValue(value, generated.assignments[id])) throw new TypeError(`MUXUI_THEME_SCALE_ASSIGNMENT_INVALID: ${id}`);
    }
  }
  for (const [id, token] of Object.entries(tokens)) {
    if (token.overridePolicy === 'fixed' && Object.hasOwn(document.overrides, id) && !generated?.assignments[id]) throw new TypeError(`MUXUI_THEME_FIXED_TOKEN: ${id}`);
  }
  // A layer's opaque token is always derived from the layer, so a document overrides the layer instead.
  for (const { opaque } of Object.values(source.theme.scale.surfaces.layers)) {
    if (opaque !== undefined && Object.hasOwn(document.overrides, opaque)) throw new TypeError(`MUXUI_THEME_DERIVED_TOKEN: ${opaque}`);
  }
  return generated;
}

// Every combination of the given mode values, in their order.
function modeCombinations(modes) {
  return MODE_AXES.reduce((combinations, axis) => combinations.flatMap((prior) => modes[axis].map((value) => ({ ...prior, [axis]: value }))), [{}]);
}

// The branch every source token takes in a combination: two combinations with one signature compile to one graph.
function branchSignatures(source) {
  const branched = Object.values(source.tokens).filter((definition) => isRecord(definition.modes) && Object.keys(definition.modes).length > 0);
  return (modes) => branched.map((definition) => MODE_AXES.map((axis) => `${axis}.${modes[axis]}`).find((key) => Object.hasOwn(definition.modes, key)) ?? '').join('|');
}

// The mode values of a combination that differ from the source's defaults.
function changedModes(source, modes) {
  return MODE_AXES.filter((axis) => modes[axis] !== source.theme.defaultModes[axis]).map((axis) => `${axis}.${modes[axis]}`);
}
// Where a failure was found, or nothing in the default modes.
function inModes(source, modes) {
  const named = changedModes(source, modes);
  return named.length === 0 ? '' : ` in ${named.join(', ')}`;
}

// The compiler's failure, naming the combination it was found in. A cycle is reported as its loop alone, starting at the
// page colour where the loop passes through it, and says which token in it is derived from the page colour.
function graphFail(source, modes) {
  const { ground } = source.theme.scale.surfaces;
  return (code, message, details) => {
    let text = message;
    if (code === 'MUXUI_TOKEN_ALIAS_CYCLE' && Array.isArray(details?.cycle)) {
      const loop = details.cycle.slice(details.cycle.indexOf(details.cycle.at(-1)), -1);
      const start = Math.max(0, loop.indexOf(ground));
      const path = [...loop.slice(start), ...loop.slice(0, start)];
      text = `token alias cycle: ${[...path, path[0]].join(' -> ')}`;
      if (details.derived) text += ` (${details.derived} is fitted over the page colour)`;
    }
    throw new TypeError(`${code}: ${text}${inModes(source, modes)}`);
  };
}

/*
 * Preparing compiles every combination, and an editor validates, serializes and previews one document per change, often
 * as copies that differ only in id. So the last few documents prepared against each source are kept, matched by value
 * apart from the id (which nothing prepared reads), and only a document that prepared without error is kept. The header,
 * id included, is checked on every call. A source is matched by identity, so a caller edits a copy of a source, never the
 * source it has already compiled against. A hit returns the same prepared object, so callers treat results as read-only.
 * A document that cannot be copied (a Proxy, for one) is prepared every time.
 */
const preparedDocuments = new WeakMap();
const PREPARED_LIMIT = 4;
function prepareDocument(document, source, scale) {
  checkHeader(document, source);
  const recent = preparedDocuments.get(source) ?? [];
  const hit = recent.find((entry) => sameDocument(entry.document, document));
  if (hit) return hit.prepared;
  const prepared = prepareCombinations(document, source, scale);
  // A copy, so a caller that edits its document in place afterwards misses rather than reading a stale result.
  let kept;
  try { kept = structuredClone(document); } catch { return prepared; }
  preparedDocuments.set(source, [{ document: kept, prepared }, ...recent].slice(0, PREPARED_LIMIT));
  return prepared;
}
function sameDocument(kept, document) {
  const keys = Object.keys(document);
  return keys.length === Object.keys(kept).length && keys.every((key) => key === 'id' || (Object.hasOwn(kept, key) && identical(kept[key], document[key])));
}
// Deep equality of plain JSON-like values, with every own key counted, so a key whose value is undefined still differs.
function identical(left, right) {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && identical(left[key], right[key]));
}

/*
 * The one pipeline that compiles a document: Scale generation once, the surface fit once per colour scheme, then the
 * token graph for every combination of the document's modes, one compile per distinct branch choice. Validation is
 * this pipeline, so a document validates exactly when every combination it declares compiles.
 *
 * A fitted surface reads the page colour by value even where its recipe does not (a layer is a tint over transparent),
 * so a page colour that reads one, in a combination's compiled graph, is a cycle too.
 */
function prepareCombinations(document, source, scale) {
  const generated = checkDocument(document, source, scale);
  const documentOverrides = typographyInRem(document.overrides);
  const signature = branchSignatures(source);
  const { ground } = source.theme.scale.surfaces;
  const allowReferenceOverrides = (id) => generated !== null && Object.hasOwn(generated.assignments, id);
  const schemes = new Map();
  const compiled = new Map();
  const combinations = new Map();
  for (const modes of modeCombinations(document.modes)) {
    let scheme = schemes.get(modes.colorScheme);
    if (!scheme) {
      const scaleOverrides = generated?.assignmentsByMode[modes.colorScheme] ?? {};
      const assigned = generated === null ? documentOverrides : {
        ...documentOverrides,
        ...Object.fromEntries(Object.keys(generated.assignments).map((id) => [id, scaleOverrides[id] ?? documentOverrides[id]])),
      };
      // Surfaces are fitted to the theme's own steps, Scale or not, and sit under the document's overrides; every other
      // generated value sits over them. The fit reads the scheme in its default other modes, as it ships.
      const fitFail = graphFail(source, { ...source.theme.defaultModes, colorScheme: modes.colorScheme });
      // A document that sets nothing beyond its Scale assignments has the surfaces Scale generation already fitted.
      const surfaces = generated !== null && Object.keys(document.overrides).every((id) => Object.hasOwn(generated.assignments, id))
        ? generated.surfacesByMode[modes.colorScheme] : composedSurfaces(source, assigned, modes.colorScheme, fitFail);
      scheme = { assigned, fitted: { ...surfaces, ...assigned } };
      schemes.set(modes.colorScheme, scheme);
    }
    const key = `${modes.colorScheme} ${signature(modes)}`;
    if (!compiled.has(key)) {
      const fail = graphFail(source, modes);
      const options = { modes, allowReferenceOverrides, fail };
      const overrides = { ...scheme.fitted, ...documentOpaqueLayers(source, scheme.fitted, scheme.assigned, options) };
      const graph = compilePureTokenGraph(source, { ...options, overrides });
      assertPageReadsNoDerived(graph, ground, Object.keys(overrides).filter((id) => !Object.hasOwn(scheme.assigned, id)), fail);
      compiled.set(key, { overrides, graph });
    }
    combinations.set(modeKey(modes), { modes, ...compiled.get(key) });
  }
  // The px lengths typographyInRem wrote in rem, as the document gives them, for native targets.
  const written = Object.fromEntries(Object.keys(document.overrides).filter((id) => documentOverrides[id] !== document.overrides[id]).map((id) => [id, document.overrides[id]]));
  return { generated, combinations, signature, own: Object.keys(document.overrides), written };
}

/*
 * A theme's typography lengths (every `semantic.typography.*` dimension is a line height or a font size) in rem: a plain
 * px length is also given in rem (px / 16), as the default's are, so it follows the root font size on the web. A native
 * compile keeps the px as written (compiledDocument). A length with its own rem or recipe is kept, and overrides with none
 * to convert are returned as they are.
 */
function typographyInRem(overrides) {
  const plain = Object.entries(overrides).filter(([id, override]) => id.startsWith('semantic.typography.') && override.type === 'dimension'
    && override.unit === 'px' && !['relative', 'fluid', 'formula', 'mix'].some((key) => Object.hasOwn(override, key)));
  if (plain.length === 0) return overrides;
  return { ...overrides, ...Object.fromEntries(plain.map(([id, override]) => [id, { ...override, relative: { value: override.value / 16, unit: 'rem' } }])) };
}

function modeKey(modes) { return MODE_AXES.map((axis) => modes[axis]).join('.'); }

function assertPageReadsNoDerived(graph, ground, derived, fail) {
  const visited = new Set();
  const walk = (id, path) => {
    if (derived.includes(id)) fail('MUXUI_TOKEN_ALIAS_CYCLE', '', { cycle: [...path, id, ground], derived: id });
    if (visited.has(id)) return;
    visited.add(id);
    for (const next of graph.dependencies[id] ?? []) walk(next, [...path, id]);
  };
  walk(ground, []);
}

export function validateThemeAuthoringDocument(document, { source } = {}) {
  prepareDocument(document, source);
  return document;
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

// WCAG 2 contrast between two opaque colours given as unrounded 0..255 channels.
function channelContrast(left, right) {
  const luminance = (color) => [0.2126, 0.7152, 0.0722].reduce((sum, factor, index) => {
    const channel = color[index] / 255;
    return sum + factor * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
  const [lighter, darker] = [luminance(left), luminance(right)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

// The lowest contrast against the ground of a tint at `weight` over it: the exact composite, that composite rounded to
// bytes as it is painted, and the composite of a hex that carries the weight as its alpha byte (a layer's native value).
// These three paint models are what the track's contrast floor guarantees. A 2D canvas in Chromium, Firefox and WebKit
// composites in premultiplied bytes, a fourth model that can land a byte nearer the page colour, under the floor.
function paintedContrast(tint, ground, weight) {
  const composite = (alpha) => [0, 1, 2].map((index) => tint[index] * alpha + ground[index] * (1 - alpha));
  return Math.min(...[composite(weight), composite(weight).map(Math.round), composite(Math.round(weight * 255) / 255).map(Math.round)].map((color) => channelContrast(color, ground)));
}

/**
 * Fit one composed surface: the tint and weight (in thousandths, at most
 * `maxWeight`, a number from 0 to 1 floored to thousandths) whose srgb mix over the ground lands nearest the solid colour, by
 * the largest channel difference, measured unrounded. Ties keep the smaller
 * total difference, then the earlier tint, then the lower weight. Only an opaque
 * tint over an opaque ground is a candidate, so the mix is always opaque; the
 * same tint at the same weight over transparent composites to the same colour
 * on the ground. With `minContrast`, only a mix with at least that WCAG contrast
 * against the ground, exactly and as it is painted (rounded to bytes, and with
 * the weight as an alpha byte), is a candidate. Returns null when no tint qualifies.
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
      if (minContrast !== undefined && paintedContrast(tintChannels, ground, weight) < minContrast) continue;
      const differences = mixed.map((value, index) => Math.abs(value - solidChannels[index]));
      const drift = Math.max(...differences);
      const total = differences[0] + differences[1] + differences[2];
      if (!best || drift < best.drift || (drift === best.drift && total < best.total)) best = { tint, weight, mixed, drift, total };
    }
  }
  if (!best) return null;
  return { tint: best.tint, weight: best.weight, hex: channelsHex([...best.mixed, 1]), drift: best.drift };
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
function composedSurfaces(source, overrides, colorScheme, fail) {
  const { ground, tints, solids, layers } = source.theme.scale.surfaces;
  const layerTint = (id) => (source.tokens[id].modes?.[`colorScheme.${colorScheme}`] ?? source.tokens[id]).mix.token;
  const steps = [...Object.values(solids), ...Object.values(layers)].flatMap((step) => step[colorScheme] ?? []);
  const graph = compilePureTokenGraph(source, { modes: { colorScheme }, overrides, allowReferenceOverrides: true, fail });
  const { tokens } = graph;
  const { tokens: sourceTokens } = compilePureTokenGraph(source, { modes: { colorScheme } });
  if ([ground, ...tints, ...steps, ...Object.keys(layers).map(layerTint)].every((id) => sameValue(composedChannels(tokens, id), composedChannels(sourceTokens, id)))) return {};
  // A layer the document sets keeps its own value, and its opaque token follows it (documentOpaqueLayers). Every other
  // layer and every opaque token is replaced below and composed on the page colour, so a page colour that reads one
  // cannot be fitted under.
  const fitted = Object.entries(layers).filter(([id]) => !Object.hasOwn(overrides, id));
  assertPageReadsNoDerived(graph, ground, Object.entries(layers).flatMap(([id, { opaque }]) => [...(Object.hasOwn(overrides, id) ? [] : [id]), ...(opaque === undefined ? [] : [opaque])]), fail);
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
  for (const [id, step] of fitted) {
    const request = { ground: groundChannels, solid: tokens[step[colorScheme]].value, tints: channelsOf([...tints, layerTint(id)]), maxWeight: SURFACE_LAYER_MAX_WEIGHT };
    let fit = translucent(step[colorScheme]) ? null : fitScaleSurface(request);
    if (fit && step.contrastFloor) {
      const floor = channelContrast(channels(request.solid), groundChannels);
      if (paintedContrast(request.tints[fit.tint], groundChannels, fit.weight) < floor) fit = fitScaleSurface({ ...request, minContrast: floor });
    }
    // A weight of 0 is no tint at all, so it counts as none.
    output[id] = fit && fit.weight > 0 && fit.drift <= SURFACE_LAYER_MATCH_LIMIT
      ? { ...typedColor(channelsHex(mixChannels(composedChannels(tokens, fit.tint), hexChannels(TRANSPARENT), fit.weight))), mix: { space: 'srgb', token: fit.tint, color: TRANSPARENT, weight: fit.weight } }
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
    return { ...typedColor(channelsHex(mixChannels(composedChannels(tokens, mix.token), composedChannels(tokens, ground), mix.weight))), mix: { ...mix, color: ground } };
  }
  const layer = composedChannels(tokens, id);
  if (layer[3] === 1) return { ...typedColor(value), ...(mix ? { mix: structuredClone(mix) } : {}) };
  // Source over: the layer at its alpha on the page colour, rounded once.
  const page = composedChannels(tokens, ground);
  const alpha = layer[3] + page[3] * (1 - layer[3]);
  const composite = [0, 1, 2].map((index) => (alpha === 0 ? 0 : (layer[index] * layer[3] + page[index] * page[3] * (1 - layer[3])) / alpha));
  return typedColor(channelsHex([...composite, alpha]));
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
  const fitFail = (colorScheme) => graphFail(source, { ...source.theme.defaultModes, colorScheme });
  const surfacesByMode = { light: composedSurfaces(source, assignments, 'light', fitFail('light')), dark: composedSurfaces(source, darkAssignments, 'dark', fitFail('dark')) };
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

export function compileThemeAuthoringDocument(document, options = {}) {
  return compileDocument(document, options);
}

// `scale` is the document's own Scale generation where the caller already has it.
function compileDocument(document, { source, target = 'web.css', selector = ':root', modes, responsive = false, rootFontSizePx } = {}, scale) {
  const prepared = prepareDocument(document, source, scale);
  if (!['web.css', 'native.ios', 'native.android'].includes(target)) throw new TypeError(`MUXUI_THEME_TARGET_UNSUPPORTED: ${target}`);
  if (typeof selector !== 'string' || !/^:root$|^(?:\.[a-z][a-z0-9_-]*)+$/u.test(selector)) throw new TypeError('MUXUI_THEME_SELECTOR_INVALID');
  return compiledDocument(prepared, source, selectModes(document, source, modes), { target, selector, responsive, rootFontSizePx });
}

// One combination of a prepared document, as compileThemeAuthoringDocument returns it.
function compiledDocument({ generated, combinations, own, written }, source, modes, { target = 'web.css', selector = ':root', responsive = false, rootFontSizePx } = {}) {
  const { overrides: web, graph: fixed } = combinations.get(modeKey(modes));
  // Native targets read the typography lengths in px, as the document writes them; only the web follows the root font size.
  const px = target !== 'web.css' && Object.keys(written).length > 0;
  const overrides = px ? { ...web, ...written } : web;
  const compile = (choice) => compilePureTokenGraph(source, { modes, responsive, overrides: choice, allowReferenceOverrides: true, fail: graphFail(source, modes) });
  // Responsive, the document's own typography lengths scale as the defaults they replace do, as its stylesheet ships them.
  const graph = responsive ? compile(responsiveOverrides(source, modes, overrides, own).overrides) : px ? compile(overrides) : fixed;
  const diagnostics = generated?.diagnostics.filter(({ colorScheme = 'light' }) => colorScheme === modes.colorScheme) ?? [];
  const tokens = graph.tokens;
  // Combinations that take the same branches share one graph, so the modes are the selection's own.
  const selected = Object.freeze({ ...modes });
  if (target === 'web.css') return { css: `${selector} {\n${Object.values(tokens).sort((left, right) => left.id.localeCompare(right.id)).map((token) => cssDeclaration(token, graph.dependencies)).join('\n')}\n}`, tokens, modes: selected, diagnostics };
  const native = nativeTheme(tokens, target, rootFontSizePx);
  return { tokens: native.tokens, modes: selected, diagnostics: [...diagnostics, ...native.diagnostics] };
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
  const compiled = compileDocument(document, { source, target, selector, modes }, generated);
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
// The responsive block: on the scope where it or an ancestor is responsive, and on every responsive element inside it,
// nested themes included, so typography inherits into them as the fixed blocks' does; a nested theme's own responsive block
// is closer and wins. On the scope its specificity is the scope's plus one, as the fixed blocks' is for every allowed scope,
// and it wins by scope proximity, as the dark blocks do over the light ones, and by coming after them. Inside, it wins over
// `styles.css`'s own responsive block the same way.
const STYLESHEET_RESPONSIVE = (selector) => [
  `@scope (${selector}) {`,
  `  :where(:scope)${selector}:is([data-muxui-responsive], [data-muxui-responsive] *), [data-muxui-responsive] {`,
];

// Per source: the default theme's graphs, one per distinct branch choice, and the tokens its motion and density blocks
// declare. A source is not edited after it is compiled, as prepareDocument's cache already assumes.
const sourceDefaults = new WeakMap();
function defaultsOf(source) {
  let defaults = sourceDefaults.get(source);
  if (!defaults) {
    const signature = branchSignatures(source);
    const graphs = new Map();
    const graphOf = (modes, responsive) => {
      const key = `${responsive} ${signature(modes)}`;
      if (!graphs.has(key)) graphs.set(key, compilePureTokenGraph(source, { modes, responsive }));
      return graphs.get(key);
    };
    const modeBlocks = modeBlockTokens(source, graphOf);
    const modeDeclared = new Set([...modeBlocks].filter(([key]) => key !== 'responsive').flatMap(([, ids]) => [...ids]));
    defaults = { graphOf, modeBlocks, modeDeclared };
    sourceDefaults.set(source, defaults);
  }
  return defaults;
}

/**
 * A combination's overrides as they compile under responsive sizes, with every one of `ids` (the document's own) that
 * scaledTypography scales replaced, and the ids it scaled. The one owner of the recipe, for the stylesheet and the preview.
 */
function responsiveOverrides(source, modes, overrides, ids) {
  const { graphOf, modeDeclared } = defaultsOf(source);
  const defaults = graphOf(modes, true).tokens;
  const scaled = ids.map((id) => [id, scaledTypography(id, overrides[id], defaults[id], modeDeclared)]).filter(([, override]) => override !== null);
  return { overrides: scaled.length > 0 ? { ...overrides, ...Object.fromEntries(scaled) } : overrides, scaled: scaled.map(([id]) => id) };
}

/*
 * A theme's own line height or font size scales under responsive sizes as the default it replaces does: a line height
 * follows the same text step at its own full-size ratio, rounded the same way, and a font size takes the default's clamp
 * with every length scaled by the theme's size over the default's. Only a plain length on a typography token that no
 * motion or density block declares is scaled; anything else is returned as null and checked as before.
 */
function scaledTypography(id, override, fallback, modeDeclared) {
  if (!id.startsWith('semantic.typography.') || modeDeclared.has(id) || override?.type !== 'dimension' || !fallback?.fluid
    || ['fluid', 'formula', 'mix'].some((key) => Object.hasOwn(override, key))) return null;
  const { relative, ...length } = override;
  const { fluid } = fallback;
  if (fluid.token) return { ...length, fluid: { token: fluid.token, round: fluid.round, lengthUnit: fluid.lengthUnit } };
  // Rounded to the source's own precision, so binary noise stays out of the CSS.
  const scale = (value) => Math.round((value * override.value) / fallback.value * 1e6) / 1e6;
  return { ...length, fluid: { min: scale(fluid.min), max: scale(fluid.max), coefficient: scale(fluid.coefficient), offset: scale(fluid.offset), lengthUnit: fluid.lengthUnit, viewportUnit: fluid.viewportUnit } };
}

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

// Whether two compiled tokens declare different CSS: the declaration, or an unrounded part of it such as a spring bounce.
function differs(left, right) { return cssValue(left) !== cssValue(right) || !sameValue(left.value, right.value); }

// Every token a graph reads for `id`, directly or through others.
function readsOf(graph, id, found = new Set()) {
  for (const next of graph.dependencies[id] ?? []) if (!found.has(next)) { found.add(next); readsOf(graph, next, found); }
  return found;
}

/**
 * The tokens each mode block of the default stylesheet (`styles.css`) declares, keyed `axis.value` and `responsive`. Per
 * value of each axis: the tokens whose declaration that value changes from the default modes (the first value takes every
 * other value's changes, so switching back resets them), and every token that reads one in any of the axis's graphs. The
 * responsive block: the tokens responsive sizing changes, and what reads them. A block declares them from the default
 * theme's recipes on any element carrying its attribute. packages/react/src/generate.mjs writes the blocks from this, and
 * compileThemeStylesheet reads it to find the tokens those blocks would override.
 *
 * @param {object} source the canonical token source
 * @param {(modes: object, responsive: boolean) => { tokens: object, dependencies: object }} graphOf the source compiled in a full set of modes
 * @param {string[]} [axes] the axes that have blocks
 * @returns {Map<string, Set<string>>}
 */
export function modeBlockTokens(source, graphOf, axes = ['motion', 'density']) {
  const { modeAxes, defaultModes } = source.theme;
  const base = graphOf(defaultModes, false);
  const declarations = (graph, id) => cssDeclaration(graph.tokens[id], graph.dependencies);
  const changes = (graph) => Object.keys(base.tokens).filter((id) => declarations(graph, id) !== declarations(base, id));
  const blocks = new Map();
  for (const axis of axes) {
    const variants = modeAxes[axis].map((value) => [value, graphOf({ ...defaultModes, [axis]: value }, false)]);
    const rest = variants.slice(1).flatMap(([, graph]) => changes(graph));
    const graphs = [base, ...variants.map(([, graph]) => graph)];
    for (const [index, [value, graph]] of variants.entries()) blocks.set(`${axis}.${value}`, dependentClosure(index === 0 ? rest : changes(graph), graphs));
  }
  const responsive = graphOf(defaultModes, true);
  blocks.set('responsive', dependentClosure(changes(responsive), [base, responsive]));
  return blocks;
}

/**
 * Compile one theme document into the stylesheet Mux ships for a preset: four
 * blocks in `@layer muxui.tokens` under `scope`, light and dark by standard
 * and more contrast, with values resolved, so the scope paints the theme on
 * its own. The two dark blocks sit in a dark `@scope`, so a scope without a
 * scheme of its own follows the scheme around it.
 *
 * Every decision comes from the document compiled in each combination of its
 * modes, responsive or not, against the default theme in the same
 * combination. The blocks declare every token that differs from the default in
 * any combination, every colour the document's Scale inputs assign, and every
 * token that reads one of those in that combination. A declared token is
 * refused as hidden where its block's value is not the document's in some
 * combination of the other modes, or where a mode block of the default
 * stylesheet would declare it with another value. A refused token is named with
 * the first combination it was found hidden in and, where the document does not
 * set it, the tokens the document set that it reads. The document's px
 * typography lengths are written in rem (typographyInRem), and one that scales
 * under responsive sizes (scaledTypography) goes, with what reads it, in a
 * responsive block after the four.
 * `scope` defaults to `[data-muxui-theme='<slug>']` from the document id.
 * Returns the layered `css`, the bare `body` of four blocks, the bare
 * `responsive` block (empty when there is none), the declared `tokenIds` and
 * the compiler's `diagnostics` for every state.
 *
 * @param {object} document a `muxui-theme-authoring-v1` document
 * @param {{ source: object, scope?: string }} options the canonical token source; the selector the blocks scope to
 */
export function compileThemeStylesheet(document, { source, scope } = {}) {
  const prepared = prepareDocument(document, source);
  const selector = scope ?? `[data-muxui-theme='${document.id.slice('muxui:theme:'.length)}']`;
  if (typeof selector !== 'string' || !STYLESHEET_SCOPE.test(selector)) throw new TypeError('MUXUI_THEME_STYLESHEET_SCOPE_INVALID');
  const states = STYLESHEET_STATES.map(([colorScheme, contrast, suffix]) => ({
    colorScheme, contrast, suffix,
    ...compiledDocument(prepared, source, selectModes(document, source, { colorScheme, contrast })),
  }));
  // Graphs are compiled once per distinct branch choice: the default theme's, and the document's responsive ones.
  const cache = new Map();
  const cached = (key, compile) => { if (!cache.has(key)) cache.set(key, compile()); return cache.get(key); };
  const { graphOf: defaultGraph, modeBlocks } = defaultsOf(source);
  const activeBlocks = (modes, responsive) => new Set([
    ...modeBlocks.get(`motion.${modes.motion}`), ...modeBlocks.get(`density.${modes.density}`), ...(responsive ? modeBlocks.get('responsive') : []),
  ]);
  // Responsive, the document's own typography lengths scale as the defaults they replace do (scaledTypography).
  const scaledIds = new Set();
  const scaledOverrides = (combination) => {
    const { overrides, scaled } = responsiveOverrides(source, combination.modes, combination.overrides, prepared.own);
    for (const id of scaled) scaledIds.add(id);
    return overrides;
  };
  const documentGraph = (combination, responsive) => (responsive
    ? cached(`document ${combination.modes.colorScheme} ${prepared.signature(combination.modes)}`, () => compilePureTokenGraph(source, { modes: combination.modes, responsive, overrides: scaledOverrides(combination), allowReferenceOverrides: true }))
    : combination.graph);
  const cases = [...prepared.combinations.values()].flatMap((combination) => [false, true].map((responsive) => ({
    ...combination, responsive, defaults: defaultGraph(combination.modes, responsive), document: documentGraph(combination, responsive),
    ...(responsive ? { overrides: scaledOverrides(combination) } : {}),
    state: states.find(({ colorScheme, contrast }) => colorScheme === combination.modes.colorScheme && contrast === combination.modes.contrast),
  })));
  // Declared: per combination, what the document changes and the Scale colours, with what reads them in that combination.
  const scaleColors = Object.keys(prepared.generated?.assignments ?? {}).filter((id) => source.tokens[id]?.type === 'color');
  const declared = new Set();
  for (const { defaults, document: compiled } of cases) {
    const changed = Object.keys(defaults.tokens).filter((id) => differs(compiled.tokens[id], defaults.tokens[id]));
    for (const id of dependentClosure([...scaleColors, ...changed], [defaults])) declared.add(id);
  }
  const tokenIds = [...declared].sort((left, right) => left.localeCompare(right));
  // The responsive block: the declared tokens that read a scaled length, with their values in the default modes. The
  // check below holds every other combination to these values, since one block serves them all.
  const responsiveIds = scaledIds.size === 0 ? [] : [...dependentClosure(scaledIds, cases.filter(({ responsive }) => responsive).map(({ document: graph }) => graph))]
    .filter((id) => declared.has(id)).sort((left, right) => left.localeCompare(right));
  const responsiveState = responsiveIds.length === 0 ? null : documentGraph(prepared.combinations.get(modeKey(selectModes(document, source))), true);
  // Hidden: a declared token whose frozen block value, or a default mode block's own value, is not the document's.
  const hidden = new Map();
  for (const item of cases) {
    const active = activeBlocks(item.modes, item.responsive);
    // Where responsive sizes apply, the responsive block declares its tokens over the fixed blocks and `styles.css`'s.
    const own = new Set(item.responsive ? responsiveIds : []);
    const blockSet = tokenIds.filter((id) => active.has(id) && !own.has(id));
    const reset = Object.keys(item.overrides).filter((id) => active.has(id) && !own.has(id));
    const inBlock = blockSet.length > 0 && reset.length > 0 ? compilePureTokenGraph(source, {
      modes: item.modes, responsive: item.responsive, allowReferenceOverrides: true,
      overrides: Object.fromEntries(Object.entries(item.overrides).filter(([id]) => !active.has(id) || own.has(id))),
    }) : item.document;
    for (const id of tokenIds) {
      if (hidden.has(id)) continue;
      const expected = item.document.tokens[id];
      if (own.has(id) ? differs(expected, responsiveState.tokens[id])
        : differs(expected, item.state.tokens[id]) || (active.has(id) && differs(expected, inBlock.tokens[id]))) hidden.set(id, item);
    }
  }
  if (hidden.size > 0) {
    // Name a hidden token only where it does not read another hidden one, with the tokens the document set that it reads
    // and the first combination it was found hidden in.
    const named = [...hidden].filter(([id, { document: graph }]) => ![...readsOf(graph, id)].some((read) => hidden.has(read)))
      .map(([id, { document: graph, modes, responsive }]) => {
        const set = Object.hasOwn(document.overrides, id) ? [] : [...readsOf(graph, id)].filter((read) => Object.hasOwn(document.overrides, read)).sort();
        const where = [...changedModes(source, modes), ...(responsive ? ['responsive'] : [])];
        return `${id}${set.length > 0 ? ` (reads ${set.join(', ')})` : ''} in ${where.length > 0 ? where.join(', ') : 'the default modes'}`;
      }).sort((left, right) => left.localeCompare(right));
    throw new TypeError(`MUXUI_THEME_STYLESHEET_MODE_HIDDEN: ${named.join('; ')}`);
  }
  // A transition is several declarations, which this one-declaration-per-token form cannot carry.
  const unsupported = tokenIds.filter((id) => source.tokens[id].type === 'transition');
  if (unsupported.length > 0) throw new TypeError(`MUXUI_THEME_STYLESHEET_TOKEN_UNSUPPORTED: ${unsupported.join(',')}`);
  const blocks = states.map(({ suffix, tokens }) => `${selector}${suffix} {\n${tokenIds.map((id) => `  ${cssName(id)}: ${cssValue(tokens[id])};`).join('\n')}\n}`);
  const dark = blocks.slice(2).join('\n\n').replace(/^(?=.)/gmu, '  ');
  const body = `${blocks.slice(0, 2).join('\n\n')}\n\n${STYLESHEET_DARK_SCOPE} {\n${dark}\n}`;
  // Only a document that scales a length has the responsive block, after the four, so every other stylesheet is unchanged.
  const responsive = responsiveIds.length === 0 ? '' : [
    ...STYLESHEET_RESPONSIVE(selector),
    ...responsiveIds.map((id) => `    ${cssName(id)}: ${cssValue(responsiveState.tokens[id])};`),
    '  }',
    '}',
  ].join('\n');
  const diagnostics = [...new Map(states.flatMap(({ diagnostics: found }) => found).map((entry) => [JSON.stringify(entry), entry])).values()];
  return Object.freeze({
    css: `${STYLESHEET_LAYER_ORDER}\n\n@layer muxui.tokens {\n${body}${responsive && `\n\n${responsive}`}\n}\n`,
    body,
    responsive,
    tokenIds: Object.freeze(tokenIds),
    diagnostics: Object.freeze(diagnostics),
  });
}
