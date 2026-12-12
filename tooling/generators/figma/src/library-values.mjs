/*
 * Value parity: the default variant of each set, as the generator would draw
 * it, against the library snapshot's `layout` and `bindings` for that
 * variant. `valuesFromSpec` describes the generator's default variants in the
 * snapshot's terms from a compiled spec and its measurements, and
 * `compareValues` lists the differences per set and field, which the
 * exceptions list may excuse (`applyExceptions`); `valueParity` does both per
 * family, and `groupValueParity` for one record group.
 *
 * Compared: the root's auto-layout direction, gap and padding (in Figma's
 * default modes), sizing, and width and height within 1 px; per layer, the
 * variables and styles bound to fills, strokes, spacing, padding, radii,
 * sizes and text; every part property the mode audit finds inconsistent
 * across the four measured modes in the default variant or the set's capped
 * sample (`auditVariants`); and every painted field the default variant
 * leaves unbound. Layers inside instances, the instances themselves and effects are
 * not compared.
 */
import { compileFigmaExport } from '@muxui/tokens/figma';
import { loadAnatomySources, partPresent, resolveAnatomy } from './anatomy.mjs';
import { anatomies } from './anatomy/index.mjs';
import { modeInconsistencies, pinnedValue } from './audit.mjs';
import { variableNames } from './batches.mjs';
import { groupOf } from './library-exceptions/groups.mjs';
import { LIBRARY_EXCEPTIONS, isValueField } from './library-exceptions/index.mjs';
import { applyExceptions } from './library-snapshot.mjs';
import { DEFAULT_MODE, libraryPreferences, librarySnapshot, loadTokenSource, measureFamilies, sampleVariants, unifyModes } from './measure.mjs';
import { RENDERED_SIZE, bindingCoverageErrors, compileComponentSpec } from './spec.mjs';

// Flip to true once the records draw the library: a family with a record then fails on any value difference.
export const VALUE_PARITY_ENFORCED = true;

const SIDES = ['top', 'right', 'bottom', 'left'];
const CORNERS = [['topLeft', 'topLeftRadius'], ['topRight', 'topRightRadius'], ['bottomRight', 'bottomRightRadius'], ['bottomLeft', 'bottomLeftRadius']];
/** Binding fields compared per layer; a layer's text style stands for its font variables. */
const BOUND = ['itemSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius', 'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight'];
const FONT = ['fontSize', 'fontFamily', 'fontWeight'];
const round = (value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : undefined);

/** A token's value in Figma's first mode of its collection, following aliases. */
function variableValue(exported, token) {
  const byKey = new Map(exported.variables.map((variable) => [variable.key, variable]));
  const firstMode = new Map(exported.collections.map(({ key, modes }) => [key, modes[0]]));
  let variable = exported.variables.find(({ tokenId }) => tokenId === token);
  for (let depth = 0; variable && depth < 10; depth += 1) {
    const value = variable.values[firstMode.get(variable.collection)];
    if (value?.alias === undefined) return typeof value?.raw === 'number' ? value.raw : undefined;
    variable = byKey.get(value.alias);
  }
  throw new Error(`MUXUI_FIGMA_VALUES_TOKEN: ${token} has no numeric value in the token export`);
}

/** Sorted object without undefined fields, or undefined when empty. */
function compact(object) {
  const entries = Object.entries(object).filter(([, value]) => value !== undefined).sort(([left], [right]) => (left < right ? -1 : 1));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** A layer's compared bindings from the snapshot: paints as variable names (or literal colours), bound fields, the text style. */
export function libraryLayerBindings(layer) {
  const paints = (list) => list?.filter(({ visible }) => visible !== false).map(({ bound, literal }) => bound ?? literal);
  const fields = Object.fromEntries(BOUND.map((field) => [field, layer[field]]));
  const fonts = layer.textStyle ? {} : Object.fromEntries(FONT.map((field) => [field, layer[field]?.[0]]));
  return compact({ fills: paints(layer.fills)?.length ? paints(layer.fills) : undefined, strokes: paints(layer.strokes)?.length ? paints(layer.strokes) : undefined, ...fields, ...fonts, textStyle: layer.textStyle ?? undefined });
}

/** A spec node's compared bindings, named like the snapshot's. */
function nodeBindings(node, { names, textStyles }) {
  const name = (field) => (field?.token ? names[field.token] ?? `?${field.token}` : undefined);
  const paints = (list) => {
    const named = (list ?? []).map((paint) => (paint.token ? names[paint.token] : paint.color ? `#${['r', 'g', 'b'].map((channel) => Math.round(paint.color[channel] * 255).toString(16).padStart(2, '0')).join('')}` : undefined)).filter(Boolean);
    return named.length ? named : undefined;
  };
  if (node.type === 'TEXT') {
    const style = node.text.style ? textStyles.get(node.text.style) : undefined;
    return compact({ fills: paints(node.text.fills), textStyle: style, ...(style ? {} : { fontSize: name(node.text.fontSize), fontWeight: name(node.text.fontWeight) }) });
  }
  const radius = Object.fromEntries(CORNERS.map(([corner, field]) => [field, name(node.radius ?? node.radii?.[corner])]));
  const padding = Object.fromEntries(SIDES.map((side) => [`padding${side[0].toUpperCase()}${side.slice(1)}`, name(node.padding?.[side])]));
  return compact({
    fills: paints(node.fills), strokes: paints(node.strokes), itemSpacing: name(node.gap), ...padding, ...radius,
    width: name(node.width), height: name(node.height), minWidth: name(node.minWidth), minHeight: name(node.minHeight),
  });
}

/**
 * A default variant's layers with bindings in document order, with their
 * snapshot paths: TEXT layers are `text[n]` by position among the TEXT layers
 * whose parent has the same path, and repeated paths among the layers with
 * bindings are numbered from ` [2]`, as the snapshot names them. Instances
 * are left out with everything inside them.
 */
function layerBindings(root, context) {
  const layers = [];
  const texts = new Map();
  const visit = (node, path) => {
    if (node.type === 'INSTANCE' || node.type === 'GLYPH') return;
    const bindings = nodeBindings(node, context);
    // The export lists only layers with bindings, and numbers repeated paths among those.
    if (bindings) layers.push({ path, bindings });
    for (const child of node.children ?? []) {
      let name = child.name;
      if (child.type === 'TEXT') {
        const parent = JSON.stringify(path);
        name = `text[${texts.get(parent) ?? 0}]`;
        texts.set(parent, (texts.get(parent) ?? 0) + 1);
      }
      visit(child, [...path, name]);
    }
  };
  visit(root, []);
  return numberPaths(layers);
}

/** Number repeated paths in document order (` [2]` from the second), as `numberRepeatedPaths` does. */
function numberPaths(layers) {
  const seen = new Map();
  return layers.map((layer) => {
    const key = JSON.stringify(layer.path);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    return occurrence > 1 ? { ...layer, path: [...layer.path.slice(0, -1), `${layer.path.at(-1)} [${occurrence}]`] } : layer;
  });
}

/**
 * The generator's default variants in snapshot terms, per family and set:
 * root `layout` and per-layer `bindings` (keyed by path, joined with ` > `;
 * the root's key is empty). Bound numbers take the variable's value in
 * Figma's first mode; an auto-layout root without a fixed size takes the
 * rendered size, and a root without auto layout has the size the spec gives
 * it (its rendered size, unless bound).
 * @param {{ resolvedSets: ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>, spec: any, measurements: any[], exported: any }} input
 */
export function valuesFromSpec({ resolvedSets, spec, measurements, exported }) {
  const context = { names: variableNames(exported), textStyles: new Map(exported.textStyles.map(({ id, name }) => [id, name])) };
  const families = {};
  for (const resolved of resolvedSets) {
    const set = spec.families.find(({ family }) => family === resolved.key);
    const variant = set?.variants.find(({ key }) => key === resolved.defaultVariant.key);
    const measured = measurements.find(({ family }) => family === resolved.key)?.variants.find(({ key }) => key === resolved.defaultVariant.key);
    if (!variant || !measured) throw new Error(`MUXUI_FIGMA_VALUES_MISSING: ${resolved.key} ${resolved.defaultVariant.key} is not in the spec and its measurements`);
    const { node } = variant;
    const rect = measured.parts[resolved.anatomy.parts[0].id]?.rect?.[DEFAULT_MODE];
    const number = (field) => (field?.token ? variableValue(exported, field.token) : field?.value);
    const direction = node.layout.mode;
    // A frame without auto layout has the spec's size, which it may take from the rendered fixture.
    const none = direction === 'NONE';
    const fixed = (field) => none || node[field] !== undefined;
    const renderedRoot = (field) => (spec.coverage?.[resolved.key]?.exceptions ?? []).some((entry) => entry.part === resolved.anatomy.parts[0].id && entry.field === field && entry.reason === RENDERED_SIZE);
    const layout = {
      direction,
      ...(none ? {} : { gap: round(number(node.gap) ?? 0), padding: SIDES.map((side) => round(number(node.padding?.[side]) ?? 0)) }),
      sizing: [fixed('width') ? 'FIXED' : 'HUG', fixed('height') ? 'FIXED' : 'HUG'],
      width: round(number(node.width) ?? (none ? undefined : rect?.width)),
      height: round(number(node.height) ?? (none ? undefined : rect?.height)),
      // A width taken from the rendered fixture depends on the length of its sample text.
      rendered: { width: none ? renderedRoot('width') : node.width === undefined },
    };
    const bindings = Object.fromEntries(layerBindings(node, context).map(({ path, bindings }) => [path.join(' > '), bindings]));
    (families[resolved.family] ??= []).push({ name: resolved.name, layout, bindings });
  }
  return { families };
}

/** The snapshot's default variant of a set in the same terms. */
function librarySet(set) {
  const { layers = [], ...root } = set.bindings;
  const bindings = Object.fromEntries([[[], libraryLayerBindings(root)], ...layers.filter(({ node }) => node !== 'INSTANCE').map((layer) => [layer.path, libraryLayerBindings(layer)])]
    .filter(([, value]) => value).map(([path, value]) => [path.join(' > '), value]));
  const { direction, gap, padding, sizing, width, height } = set.layout;
  return { layout: { direction, gap, padding, sizing, width, height }, bindings };
}

/**
 * Value differences per generator set the library has (a set it lacks is a
 * structure difference, `set`): `layout.direction`, `layout.gap`,
 * `layout.padding`, `layout.sizing`, `layout.width` and `layout.height`
 * (sizes within 1 px, reported to the whole pixel; a width the generator
 * takes from the rendered sample text is compared only with a library width
 * that hugs too), then `bindings` for the root layer and `bindings:<path>`
 * for each other layer, with each side's value (null when absent). A set's
 * `audit` entries (`modeConsistency:<part>.<property>` with the variant it
 * was first found in, `unbound:<part>.<field>`) are reported whether or not
 * the library has it.
 * Sets only the library has are structure differences, left out here.
 */
export function compareValues(plan, snapshot, { families = Object.keys(plan.families) } = {}) {
  const differences = [];
  const key = ({ name, occurrence }) => (occurrence ? `${name} [${occurrence}]` : name);
  for (const family of families) {
    const library = new Map((snapshot.families[family] ?? []).map((set) => [key(set), set]));
    for (const generated of plan.families[family] ?? []) {
      const add = (field, left, right, variant) => differences.push({ family, set: generated.name, field, ...(variant ? { variant } : {}), library: left ?? null, generator: right ?? null });
      for (const { field, variant, generator } of generated.audit ?? []) add(field, null, generator, variant);
      const set = library.get(generated.name);
      if (!set) continue;
      const want = librarySet(set);
      const [wantLayout, haveLayout] = [want.layout, generated.layout];
      const near = (left, right, tolerance) => (left ?? null) === (right ?? null) || (typeof left === 'number' && typeof right === 'number' && Math.abs(left - right) <= tolerance);
      if (wantLayout.direction !== haveLayout.direction) add('layout.direction', wantLayout.direction, haveLayout.direction);
      if (!near(wantLayout.gap, haveLayout.gap, 0.01)) add('layout.gap', wantLayout.gap, haveLayout.gap);
      const padding = [wantLayout.padding ?? [], haveLayout.padding ?? []];
      if (padding[0].length !== padding[1].length || padding[0].some((value, index) => !near(value, padding[1][index], 0.01))) add('layout.padding', wantLayout.padding, haveLayout.padding);
      if (JSON.stringify(wantLayout.sizing ?? null) !== JSON.stringify(haveLayout.sizing ?? null)) add('layout.sizing', wantLayout.sizing, haveLayout.sizing);
      for (const [axis, field] of ['width', 'height'].entries()) {
        // A width the library fixes by hand and the generator renders from sample text is not compared: sizing differs, or the frame has no auto layout.
        if (haveLayout.rendered?.[field] && wantLayout.sizing?.[axis] === 'FIXED') continue;
        if (!near(wantLayout[field], haveLayout[field], 1)) add(`layout.${field}`, wantLayout[field] === undefined ? null : Math.round(wantLayout[field]), haveLayout[field] === undefined ? null : Math.round(haveLayout[field]));
      }
      for (const path of [...new Set([...Object.keys(want.bindings), ...Object.keys(generated.bindings)])].sort()) {
        const [left, right] = [want.bindings[path], generated.bindings[path]];
        if (JSON.stringify(left ?? null) !== JSON.stringify(right ?? null)) add(path ? `bindings:${path}` : 'bindings', left, right);
      }
    }
  }
  return differences;
}

/**
 * The mode audit of one set's four-mode measurement: the part properties
 * that still resolve differently across modes once `unifyModes` has bound
 * one variable wherever one carries every mode's token. It returns the
 * rewritten measurement, which the default-mode compile then reads.
 */
export function auditModes(measurement, { source, exported, preferred }) {
  const { measurements: [unified] } = unifyModes([measurement], { source, exported, preferred });
  return { measurement: unified, inconsistencies: modeInconsistencies([unified]) };
}

/** A measurement with every part property in the default mode only, which compiles even where the modes disagree. */
function defaultModeOnly(measurement) {
  const only = (byMode) => ({ [DEFAULT_MODE]: byMode[DEFAULT_MODE] });
  return {
    ...measurement,
    modes: [DEFAULT_MODE],
    variants: measurement.variants.map((variant) => ({
      ...variant,
      parts: Object.fromEntries(Object.entries(variant.parts).map(([id, part]) => [id, { ...part, properties: Object.fromEntries(Object.entries(part.properties).map(([property, byMode]) => [property, only(byMode)])) }])),
    })),
  };
}

/**
 * A set's audit entries for `compareValues`: each inconsistent part property
 * with its value per mode, once, with the first measured variant that has it
 * (`variant`, which `parity` prints as a pin's witness) and every one
 * (`variants`, which value parity checks a pin's witness against), and each
 * painted field the compiled default variant leaves unbound, with the reason.
 */
export function auditEntries({ measurement, inconsistencies, spec }) {
  const byVariant = new Map(measurement.variants.map((variant) => [variant.key, variant.parts]));
  const entries = new Map();
  for (const { variant, part, property, modes } of inconsistencies) {
    const field = `modeConsistency:${part}.${property}`;
    const generator = Object.fromEntries(Object.keys(modes).map((mode) => [mode, pinnedValue(byVariant.get(variant)[part].properties[property][mode])]));
    const key = JSON.stringify([field, generator]);
    if (entries.has(key)) entries.get(key).variants.push(variant);
    else entries.set(key, { field, variant, variants: [variant], generator });
  }
  for (const { part, field, reason } of bindingCoverageErrors(spec)) {
    const key = JSON.stringify([`unbound:${part}.${field}`, reason]);
    if (!entries.has(key)) entries.set(key, { field: `unbound:${part}.${field}`, generator: reason });
  }
  return [...entries.values()];
}

/** Sampled variants the mode audit measures beside each set's default variant. */
export const AUDIT_SAMPLE_LIMIT = 8;
/**
 * Parts the mode audit measures per set, summed over its variants: each
 * takes about 0.1 to 0.2 s in four modes, so a set of many parts (Calendar's
 * 42 cells) samples fewer variants and its value parity shard stays near 30 s.
 */
export const AUDIT_PART_BUDGET = 160;

/**
 * The variants the mode audit measures for a set: its default variant, then
 * at most `limit` of its sample (`sampleVariants`), taken in turn from each
 * group of sampled variants that share a state and the axes they change from
 * the sample's base, so the cap spreads over states and axes, and only while
 * the parts they draw fit `partBudget`. The CLI's `report` audits every
 * variant.
 */
export function auditVariants(resolved, limit = AUDIT_SAMPLE_LIMIT, partBudget = AUDIT_PART_BUDGET) {
  const sample = sampleVariants(resolved).variants.filter(({ key }) => key !== resolved.defaultVariant.key);
  const base = resolved.defaultVariant.axes;
  const groups = new Map();
  for (const variant of sample) {
    const changed = Object.keys(base).filter((axis) => variant.axes[axis] !== base[axis]).join();
    const group = JSON.stringify([variant.state ?? null, changed]);
    groups.set(group, [...(groups.get(group) ?? []), variant]);
  }
  const order = [];
  for (let round = 0; order.length < sample.length; round += 1) {
    for (const members of groups.values()) if (round < members.length) order.push(members[round]);
  }
  const parts = (variant) => resolved.anatomy.parts.filter((part) => partPresent(part, variant)).length;
  let measured = parts(resolved.defaultVariant);
  const picked = [];
  for (const variant of order) {
    if (picked.length === limit || measured + parts(variant) > partBudget) break;
    measured += parts(variant);
    picked.push(variant);
  }
  // Measured in the sample's order.
  const keys = new Set(picked.map(({ key }) => key));
  return [resolved.defaultVariant, ...sample.filter(({ key }) => keys.has(key))];
}

/**
 * Measure each resolved set's default variant and its capped sample
 * (`auditVariants`) in every mode, describe the default variant as
 * `valuesFromSpec` does (layout and bindings in Figma's default modes), and
 * add the set's `audit` entries: each part property the mode audit finds
 * inconsistent in any measured variant, with its value per mode, and each
 * painted field the default mode leaves unbound, with the reason. A set that
 * cannot be measured or compiled is listed under its family in `failures`
 * instead.
 * @param {ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>} resolvedSets
 */
export async function defaultVariantValues(resolvedSets) {
  const sets = resolvedSets.map((resolved) => {
    const variant = resolved.defaultVariant;
    // A TEXT property whose part the default variant does not draw has no measured default text here.
    const properties = (resolved.anatomy.properties ?? []).filter(({ type, part }) => type !== 'TEXT' || partPresent(resolved.anatomy.parts.find(({ id }) => id === part), variant));
    return { ...resolved, anatomy: { ...resolved.anatomy, properties, preview: [] }, variants: [variant] };
  });
  // The mode audit also reads a capped sample, so a pin on a state other than the default one is checked.
  const audited = resolvedSets.map((resolved, index) => ({ ...sets[index], variants: auditVariants(resolved) }));
  const measurements = await measureFamilies(audited, { isolate: true });
  const { source } = await loadTokenSource();
  const exported = compileFigmaExport({ source });
  const preferred = libraryPreferences(resolvedSets, { exported });
  const failures = {};
  const plan = { families: {} };
  for (const [index, set] of sets.entries()) {
    try {
      if (measurements[index].error) throw new Error(measurements[index].error);
      const { measurement, inconsistencies } = auditModes(measurements[index], { source, exported, preferred });
      const measured = defaultModeOnly(measurement);
      const spec = compileComponentSpec({ resolvedSets: [set], measurements: [measured], source, exported });
      const audit = auditEntries({ measurement, inconsistencies, spec });
      const variants = audited[index].variants.map(({ key }) => key);
      for (const [family, values] of Object.entries(valuesFromSpec({ resolvedSets: [set], spec, measurements: [measured], exported }).families)) {
        (plan.families[family] ??= []).push(...values.map((value) => ({ ...value, audit, audited: variants })));
      }
    } catch (error) {
      (failures[set.family] ??= []).push(`${set.key}: ${error.message}`);
    }
  }
  return { plan, failures };
}

/**
 * Value parity per family of `resolvedSets`: `failures` (sets that could not
 * be measured or compiled),
 * `remaining` (differences no exception excuses) and `unused` (the family's
 * value exceptions that excuse nothing; checked only when the family
 * measured, so a measuring failure is not hidden behind its pins). A
 * `modeConsistency` pin's variant is its witness: where the audit measured
 * that variant, the pin is unused unless that variant has a difference the
 * pin matches; any other variant is the full compile's to judge
 * (`unusedModePins`).
 */
export async function valueParity(resolvedSets, snapshot, exceptions = LIBRARY_EXCEPTIONS) {
  const families = [...new Set(resolvedSets.map(({ family }) => family))].sort();
  return familyParity({ ...await defaultVariantValues(resolvedSets), families, snapshot, exceptions });
}

/** `valueParity` for measured values: `plan` and `failures` as `defaultVariantValues` gives them. */
export function familyParity({ plan, failures, families, snapshot, exceptions = LIBRARY_EXCEPTIONS }) {
  const differences = compareValues(plan, snapshot, { families });
  return Object.fromEntries(families.map((family) => {
    const own = differences.filter((difference) => difference.family === family);
    const { remaining, unused } = applyExceptions(own, exceptions.filter((exception) => exception.family === family && isValueField(exception.field)));
    const failed = [...failures[family] ?? []];
    const sets = plan.families[family] ?? [];
    const audited = new Set(sets.flatMap(({ name, audited: keys = [] }) => keys.map((key) => JSON.stringify([name, key]))));
    const witnessed = new Set(sets.flatMap(({ name, audit = [] }) => audit.flatMap(({ field, generator, variants = [] }) => variants.map((variant) => JSON.stringify([name, field, variant, generator])))));
    const modePin = ({ field }) => field.startsWith('modeConsistency:');
    // A mode pin whose witness was measured stands only if the witness has the refusal; one used elsewhere but not there is unused too.
    const unwitnessed = exceptions.filter((exception) => exception.family === family && modePin(exception) && audited.has(JSON.stringify([exception.set, exception.variant]))
      && !witnessed.has(JSON.stringify([exception.set, exception.field, exception.variant, exception.generator])));
    const reported = [...unused.filter((exception) => !modePin(exception) || audited.has(JSON.stringify([exception.set, exception.variant]))), ...unwitnessed.filter((exception) => !unused.includes(exception))];
    return [family, { failures: failed, remaining, unused: failed.length ? [] : reported }];
  }));
}

/** The library snapshot the parity tests and the CLI compare with. */
export async function loadLibrarySnapshot() {
  return librarySnapshot();
}

/**
 * Shard `i/n` of sorted items: every n-th from the i-th, as a file with
 * `// ci-shards: n` runs with MUXUI_TEST_SHARD=i/n. All of them when unset.
 */
export function shardItems(items, value) {
  const sorted = [...items].sort();
  if (!value) return sorted;
  const match = /^(\d+)\/(\d+)$/u.exec(value);
  const [index, count] = [Number(match?.[1]), Number(match?.[2])];
  if (!match || count < 1 || index < 1 || index > count) throw new Error(`MUXUI_TEST_SHARD must be i/n with 1 <= i <= n, not ${value}`);
  return sorted.filter((_, position) => position % count === index - 1);
}

/**
 * Value parity for every recorded family of one record group (or of one
 * `shard` of its families), plus the group's value exceptions for families
 * without a record, which nothing would check (`orphaned`).
 * @param {string} group A key of `RECORD_GROUPS`.
 */
export async function groupValueParity(group, { shard, snapshot, exceptions = LIBRARY_EXCEPTIONS } = {}) {
  const recorded = anatomies.filter(({ family }) => groupOf(family) === group).map(({ family }) => family);
  const selected = new Set(shardItems(recorded, shard));
  const resolvedSets = [];
  for (const anatomy of anatomies.filter(({ family }) => selected.has(family))) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const orphaned = exceptions.filter(({ family, field }) => groupOf(family) === group && isValueField(field) && !recorded.includes(family));
  const families = resolvedSets.length ? await valueParity(resolvedSets, snapshot ?? await loadLibrarySnapshot(), exceptions) : {};
  return { families, orphaned };
}
