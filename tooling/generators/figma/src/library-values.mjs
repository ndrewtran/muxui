/*
 * Value parity: the default variant of each set, as the generator would draw
 * it, against the library snapshot's `layout` and `bindings` for that
 * variant. `valuesFromSpec` describes the generator's default variants in the
 * snapshot's terms from a compiled spec and its measurements, and
 * `compareValues` lists the differences per set and field, which the
 * exceptions list may excuse (`applyExceptions`).
 *
 * Compared: the root's auto-layout direction, gap and padding (in Figma's
 * default modes), sizing, and width and height within 1 px; and per layer,
 * the variables and styles bound to fills, strokes, spacing, padding, radii,
 * sizes and text. Layers inside instances, the instances themselves and
 * effects are not compared.
 */
import { compileFigmaExport } from '@muxui/tokens/figma';
import { partPresent } from './anatomy.mjs';
import { variableNames } from './batches.mjs';
import { DEFAULT_MODE, loadTokenSource, measureFamilies } from './measure.mjs';
import { compileComponentSpec } from './spec.mjs';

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
 * A default variant's layers in document order with their snapshot paths:
 * TEXT layers are `text[n]` by position among the TEXT layers whose parent
 * has the same path, and repeated paths are numbered from ` [2]`, as the
 * snapshot names them. Instances are left out with everything inside them.
 */
function layerBindings(root, context) {
  const layers = [];
  const texts = new Map();
  const visit = (node, path) => {
    if (node.type === 'INSTANCE' || node.type === 'GLYPH') return;
    layers.push({ path, bindings: nodeBindings(node, context) });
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
 * Figma's first mode; a root without a fixed size takes the rendered size.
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
    const fixed = (field) => direction === 'NONE' || node[field] !== undefined;
    const layout = {
      direction,
      ...(direction === 'NONE' ? {} : { gap: round(number(node.gap) ?? 0), padding: SIDES.map((side) => round(number(node.padding?.[side]) ?? 0)) }),
      sizing: [fixed('width') ? 'FIXED' : 'HUG', fixed('height') ? 'FIXED' : 'HUG'],
      width: round(number(node.width) ?? rect?.width),
      height: round(number(node.height) ?? rect?.height),
      // A width taken from the rendered fixture depends on the length of its sample text.
      rendered: { width: node.width === undefined },
    };
    const bindings = Object.fromEntries(layerBindings(node, context).filter(({ bindings }) => bindings).map(({ path, bindings }) => [path.join(' > '), bindings]));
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
 * Value differences per set present on both sides: `layout.direction`,
 * `layout.gap`, `layout.padding`, `layout.sizing`, `layout.width` and
 * `layout.height` (sizes within 1 px, reported to the whole pixel; a width
 * the generator takes from the rendered sample text is compared only with a
 * library width that hugs too), then
 * `bindings` for the root layer and `bindings:<path>` for each other layer,
 * with each side's value (null when absent). Sets only one side has are
 * structure differences, left out here.
 */
export function compareValues(plan, snapshot, { families = Object.keys(plan.families) } = {}) {
  const differences = [];
  const key = ({ name, occurrence }) => (occurrence ? `${name} [${occurrence}]` : name);
  for (const family of families) {
    const library = new Map((snapshot.families[family] ?? []).map((set) => [key(set), set]));
    for (const generated of plan.families[family] ?? []) {
      const set = library.get(generated.name);
      if (!set) continue;
      const want = librarySet(set);
      const add = (field, left, right) => differences.push({ family, set: generated.name, field, library: left ?? null, generator: right ?? null });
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
 * Measure each resolved set's default variant alone, in Figma's default
 * modes (whether other modes agree is the mode audit's question), and
 * describe it as `valuesFromSpec` does. A set that cannot be measured or
 * compiled is listed under its family in `failures` instead.
 * @param {ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>} resolvedSets
 */
export async function defaultVariantValues(resolvedSets) {
  const sets = resolvedSets.map((resolved) => {
    const variant = resolved.defaultVariant;
    // A TEXT property whose part the default variant does not draw has no measured default text here.
    const properties = (resolved.anatomy.properties ?? []).filter(({ type, part }) => type !== 'TEXT' || partPresent(resolved.anatomy.parts.find(({ id }) => id === part), variant));
    return { ...resolved, anatomy: { ...resolved.anatomy, properties, preview: [] }, variants: [variant] };
  });
  const measurements = await measureFamilies(sets, { isolate: true, modes: [DEFAULT_MODE] });
  const { source } = await loadTokenSource();
  const exported = compileFigmaExport({ source });
  const failures = {};
  const plan = { families: {} };
  for (const [index, set] of sets.entries()) {
    try {
      if (measurements[index].error) throw new Error(measurements[index].error);
      const spec = compileComponentSpec({ resolvedSets: [set], measurements: [measurements[index]], source, exported });
      for (const [family, values] of Object.entries(valuesFromSpec({ resolvedSets: [set], spec, measurements: [measurements[index]], exported }).families)) (plan.families[family] ??= []).push(...values);
    } catch (error) {
      (failures[set.family] ??= []).push(`${set.key}: ${error.message}`);
    }
  }
  return { plan, failures };
}
