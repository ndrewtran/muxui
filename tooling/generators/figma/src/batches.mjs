/*
 * Split a component spec into ordered, self-contained applier scripts for one
 * sandbox file. Everything Figma-specific is resolved here, not in Figma:
 * token IDs become variable and style names from the token export, instance
 * targets become component tags, slot default content becomes instance
 * parts, and sets that others instance come first. Glyph components lead,
 * then each set's components in that order; the next-to-last script reports
 * orphans and lays out every set, and the last builds the Light/Dark/Compact
 * previews. Every script stays within the byte budget and refuses to run
 * unless `figma.fileKey` is the sandbox file's key and the file carries the
 * sandbox marker (`muxui` / `sandbox` = `1` on `figma.root`).
 */
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { figmaTokenMap } from '@muxui/tokens/figma';
import { applierCode } from './applier.mjs';

/** Default per-script budget, matching the `use_figma` script limit. */
export const COMPONENT_BATCH_BUDGET_BYTES = 40_000;
const GENERATED_PAGE = 'Generated';
const GENERATED = '.Generated/';
const FILE_KEY = /^[A-Za-z0-9]{8,64}$/u;

/**
 * Preview rows: explicit modes by collection and mode name. Each row paints
 * the canvas variable so Dark reads as the app does.
 */
const PREVIEW = Object.freeze({
  canvas: 'semantic.surface.canvas',
  rows: [
    { name: 'Light', modes: [{ collection: 'Colour', mode: 'Light' }, { collection: 'Size', mode: 'Comfortable' }] },
    { name: 'Dark', modes: [{ collection: 'Colour', mode: 'Dark' }, { collection: 'Size', mode: 'Comfortable' }] },
    { name: 'Compact', modes: [{ collection: 'Colour', mode: 'Light' }, { collection: 'Size', mode: 'Compact' }] },
  ],
});

const encoder = new TextEncoder();
const byteLength = (text) => encoder.encode(text).length;

/**
 * A set or variant key as a tag segment: `/` separates an owner from its
 * parts in tags, so it and `%` are escaped. The empty key of a standalone
 * component is `_`.
 */
export const tagKey = (key) => key.replaceAll('%', '%25').replaceAll('/', '%2F') || '_';

/**
 * Replace every object or array subtree that occurs more than once with a
 * `{ $: index }` reference into `defs`, assigned in first-seen order.
 */
export function internSubtrees(value) {
  const counts = new Map();
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    const key = JSON.stringify(node);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    Object.values(node).forEach(visit);
  };
  visit(value);
  const defs = [];
  const indexes = new Map();
  const rewrite = (node, top) => {
    if (!node || typeof node !== 'object') return node;
    const key = JSON.stringify(node);
    const rewritten = Array.isArray(node) ? node.map((item) => rewrite(item, false)) : Object.fromEntries(Object.entries(node).map(([field, item]) => [field, rewrite(item, false)]));
    if (top || counts.get(key) < 2 || key.length < 24) return rewritten;
    if (!indexes.has(key)) {
      indexes.set(key, defs.length);
      defs.push(rewritten);
    }
    return { $: indexes.get(key) };
  };
  return { defs, value: rewrite(value, true) };
}

const fail = (code, message) => {
  throw new Error(`MUXUI_FIGMA_COMPONENTS_${code}: ${message}`);
};

/** Token id to Figma variable name, `<collection>/<variable>`, as the library and its snapshot name bindings. */
export const variableNames = (exported) => Object.fromEntries(Object.entries(figmaTokenMap(exported)).map(([token, { collection, name }]) => [token, `${collection}/${name}`]));

/**
 * A set's component tag keys (`axis=value` segments, the same axes in every
 * key) as `[[axis, values]...]` and one string of base-36 value indexes; a
 * lone key without axes (`_`) as no axes and the key itself.
 */
function expectedKeys(setKey, keys) {
  if (keys.length === 1 && !keys[0].includes('=')) return [[], keys[0]];
  const axes = keys[0].split(',').map((segment) => [segment.slice(0, segment.indexOf('=')), []]);
  const codes = keys.map((key) => {
    const segments = key.split(',');
    if (segments.length !== axes.length) fail('EXPECTED_KEYS', `${setKey} has keys with different axes`);
    return segments.map((segment, index) => {
      const [axis, values] = axes[index];
      const split = segment.indexOf('=');
      if (segment.slice(0, split) !== axis) fail('EXPECTED_KEYS', `${setKey} has keys with different axes`);
      const value = segment.slice(split + 1);
      if (!values.includes(value)) values.push(value);
      if (values.length > 36) fail('EXPECTED_KEYS', `${setKey} axis ${axis} has more than 36 values`);
      return values.indexOf(value).toString(36);
    }).join('');
  });
  return [axes, codes.join('')];
}

/**
 * The spec in the applier's terms: tags from escaped keys, Figma names for
 * tokens and styles, resolved instance targets and slot content, sets in
 * dependency order, plus the orphan check's expected tags and the preview.
 * @param {ReturnType<typeof import('./spec.mjs').compileComponentSpec>} spec
 * @param {ReturnType<typeof import('@muxui/tokens/figma').compileFigmaExport>} exported
 */
export function figmaPlan(spec, exported) {
  if (exported.provenance.exportDigest !== spec.provenance.tokenExportDigest) {
    fail('TOKEN_EXPORT', 'the token export is not the one the spec was compiled against');
  }
  const variables = variableNames(exported);
  const textStyles = new Map(exported.textStyles.map(({ id, name }) => [id, name]));
  const effectStyles = new Map(exported.effectStyles.map(({ tokenId, name }) => [tokenId, name]));
  const collections = new Map(exported.collections.map(({ name, modes }) => [name, modes]));
  const glyphs = new Set(spec.glyphs.map(({ id }) => id));
  const sets = spec.families.map((set) => {
    const key = tagKey(set.family);
    const standalone = set.properties.length === 0;
    const ids = new Map(set.variants.map((variant) => [variant.id, { id: `component:${key}/${tagKey(variant.key)}`, key: tagKey(variant.key) }]));
    return { spec: set, key, standalone, ids, of: set.family.includes('/') ? set.family : `${set.family}/${set.name}`, dependencies: new Set() };
  });
  const byOf = new Map(sets.map((set) => [set.of, set]));

  const modesOf = (where, modes) => {
    for (const { collection, mode } of modes) {
      if (!collections.has(collection)) fail('MODE', `${where} pins the ${collection} collection, which the token export does not have`);
      if (!collections.get(collection).includes(mode)) fail('MODE', `${where} pins ${collection} mode ${mode}; the modes are ${collections.get(collection).join(', ')}`);
    }
    return modes;
  };
  const targetSet = (where, of, from) => {
    const set = byOf.get(of);
    if (!set) fail('INSTANCE_TARGET', `${where} instances ${of}, which is not a set in this spec`);
    if (from) from.dependencies.add(set);
    return set;
  };
  const glyphId = (where, of) => {
    const id = `glyph:lucide-${of.slice('lucide/'.length)}`;
    if (!glyphs.has(id)) fail('INSTANCE_TARGET', `${where} names ${of}, which no part draws, so the spec has no SVG for it`);
    return id;
  };
  // The component `values` pick in a set, every unnamed property at its first value.
  const componentFor = (where, of, values = {}, from) => {
    if (of.startsWith('lucide/')) return glyphId(where, of);
    const set = targetSet(where, of, from);
    for (const [name, value] of Object.entries(values)) {
      const property = set.spec.properties.find((candidate) => candidate.name === name);
      if (!property) fail('INSTANCE_TARGET', `${where} sets ${name} on ${of}, which has no such variant property`);
      if (!property.values.includes(value)) fail('INSTANCE_TARGET', `${where} sets ${name}=${value} on ${of}; the values are ${property.values.join(', ')}`);
    }
    const name = set.spec.properties.map(({ name: property, values: options }) => `${property}=${values[property] ?? options[0]}`).join(', ');
    const variant = set.spec.variants.find((candidate) => candidate.name === name);
    if (!variant) fail('INSTANCE_TARGET', `${where} instances ${of} ${name}, which the set excludes`);
    return set.ids.get(variant.id).id;
  };
  const preferredIds = (where, list, from) => list.map((of) => {
    if (of.startsWith('lucide/')) return glyphId(where, of);
    const set = targetSet(where, of, from);
    return set.standalone ? componentFor(where, of) : `component-set:${set.key}`;
  });

  const rewriteNode = (where, node, set) => {
    const at = `${where} ${node.part}`;
    const out = {};
    for (const [field, value] of Object.entries(node)) {
      if (field === 'of' || field === 'values' || field === 'children') continue;
      out[field] = rewriteTokens(at, field, value);
    }
    if (node.type === 'INSTANCE') out.target = componentFor(at, node.of, node.values, set);
    if (node.modes) modesOf(at, node.modes);
    const children = (node.children ?? []).map((child) => rewriteNode(where, child, set));
    const slot = node.componentPropertyReferences?.slotContentId;
    const content = slot && set.spec.componentProperties.find(({ name, type }) => name === slot && type === 'SLOT')?.default;
    if (content) {
      const targetName = content.instanceOf.startsWith('lucide/') ? content.instanceOf.slice('lucide/'.length) : targetSet(at, content.instanceOf).spec.name;
      for (let index = 0; index < content.count; index += 1) {
        children.push({ part: `${node.part}-content-${index + 1}`, type: 'INSTANCE', name: targetName, target: componentFor(at, content.instanceOf, content.values?.[index], set) });
      }
    }
    if (children.length) out.children = children;
    return out;
  };
  // Token IDs become `Collection/variable` names; a node's `effects.style` and `text.style` become style names.
  const rewriteTokens = (where, field, value, top = true) => {
    if (Array.isArray(value)) return value.map((item) => rewriteTokens(where, field, item, false));
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'token') {
        if (!variables[item]) fail('TOKEN_UNMAPPED', `${where} ${field} binds ${item}, which is not a variable in the token export`);
        out.token = variables[item];
      } else if (top && key === 'style' && field === 'effects') {
        if (!effectStyles.has(item)) fail('TOKEN_UNMAPPED', `${where} uses effect ${item}, which is not an effect style in the token export`);
        out.style = effectStyles.get(item);
      } else if (top && key === 'style' && field === 'text') {
        if (!textStyles.has(item)) fail('TOKEN_UNMAPPED', `${where} uses ${item}, which is not a text style in the token export`);
        out.style = textStyles.get(item);
      } else out[key] = rewriteTokens(where, field, item, false);
    }
    return out;
  };

  for (const set of sets) {
    const where = set.spec.family;
    set.properties = set.spec.componentProperties?.map(({ name, type, default: fallback, preferred }) => ({
      name,
      type,
      ...(type === 'INSTANCE_SWAP' ? { default: componentFor(`${where} ${name}`, fallback, {}, set) } : type === 'SLOT' ? {} : { default: fallback }),
      ...(preferred ? { preferred: preferredIds(`${where} ${name}`, preferred, set) } : {}),
    }));
    set.variants = set.spec.variants.map((variant) => ({ id: set.ids.get(variant.id).id, name: variant.name, grid: variant.grid, node: rewriteNode(`${where} ${variant.key}`, variant.node, set) }));
  }

  // Sets other sets instance come first.
  const ordered = [];
  const state = new Map();
  const visit = (set, path) => {
    if (state.get(set) === 'done') return;
    if (state.get(set) === 'open') fail('INSTANCE_CYCLE', [...path, set.of].join(' -> '));
    state.set(set, 'open');
    for (const dependency of set.dependencies) if (dependency !== set) visit(dependency, [...path, set.of]);
    state.set(set, 'done');
    ordered.push(set);
  };
  sets.forEach((set) => visit(set, []));

  return {
    glyphs: spec.glyphs.map(({ id, svg }) => ({ id, name: `${GENERATED}Lucide/${id.slice('glyph:lucide-'.length)}`, svg })),
    sets: ordered.map((set) => ({
      id: `component-set:${set.key}`,
      name: set.spec.name,
      ...(set.standalone ? { standalone: true } : {}),
      ...(set.properties ? { componentProperties: set.properties } : {}),
      variants: set.variants,
    })),
    // Each set's axes with their values, then every component key as one base-36 value index per axis, concatenated.
    expected: {
      glyphs: spec.glyphs.map(({ id }) => id.slice('glyph:'.length)),
      sets: ordered.map((set) => [set.key, set.standalone ? 1 : 0]),
      variants: Object.fromEntries(ordered.map((set) => [set.key, expectedKeys(set.key, [...set.ids.values()].map(({ key }) => key))])),
    },
    preview: {
      canvas: rewriteTokens('preview', 'fills', { token: PREVIEW.canvas }).token,
      rows: PREVIEW.rows.map((row) => ({ ...row, modes: modesOf(`preview ${row.name}`, row.modes) })),
      families: ordered.filter((set) => set.spec.preview?.length).map((set) => ({
        family: set.key,
        name: set.spec.name,
        anchor: set.standalone ? set.variants[0].id : `component-set:${set.key}`,
        variants: set.spec.preview.map((id) => set.ids.get(id).key),
      })),
    },
  };
}

/**
 * A variant whose script would pass the budget, as several copies of it that
 * each build part of its tree: every copy holds the path from the root down
 * to the parts it builds, and stands in for the rest with stubs (`{ part,
 * stub: true }`, with the layout of an absolute part), which the applier
 * keeps in order and places but does not build. A variant that fits, or a
 * part with no children to split off, is returned whole.
 */
export function variantPieces(variant, fits) {
  if (fits(variant)) return [variant];
  const stub = (node) => ({ part: node.part, stub: true, ...(node.layout?.positioning === 'ABSOLUTE' ? { layout: node.layout } : {}) });
  const split = (node, wrap) => {
    const kids = node.children ?? [];
    const piece = (built) => wrap({ ...node, children: kids.map((kid, index) => (built.has(index) ? kid : stub(kid))) });
    if (!kids.length) return [wrap(node)];
    const pieces = [];
    let built = new Set();
    kids.forEach((kid, index) => {
      const more = new Set([...built, index]);
      if (fits(piece(more))) {
        built = more;
        return;
      }
      if (built.size) pieces.push(piece(built));
      built = new Set([index]);
      if (fits(piece(built))) return;
      // Too large alone: its own children are split off, beside stubs of its siblings.
      built = new Set();
      pieces.push(...split(kid, (part) => wrap({ ...node, children: kids.map((other, at) => (at === index ? part : stub(other))) })));
    });
    if (built.size) pieces.push(piece(built));
    return pieces;
  };
  return split(variant.node, (node) => ({ ...variant, node }));
}

function batchScript(payload, job, fileKey) {
  const { defs, value: sets } = internSubtrees(payload.sets);
  return [
    `// Mux UI Figma components batch ${payload.batch}/${payload.total} (${payload.specDigest.slice(0, 19)}), ${job}. Generated from measured components; do not edit.`,
    // First: nothing below may run in any file but the sandbox this script was built for.
    `if (figma.fileKey !== ${JSON.stringify(fileKey)}) throw new Error('MUXUI_FIGMA_WRONG_FILE: this script writes only to the sandbox file it was built for, and figma.fileKey does not match it');`,
    // Second: the marker an operator sets by hand once in the sandbox (see AGENTS.md).
    `if (figma.root.getSharedPluginData('muxui', 'sandbox') !== '1') throw new Error('MUXUI_FIGMA_NOT_SANDBOX: this file has no muxui sandbox marker; set it by hand only in the sandbox');`,
    `const payload = ${JSON.stringify({ ...payload, defs, sets })};`,
    applierCode(job),
    'return await apply(figma, payload);',
    '',
  ].join('\n');
}

const emptySlice = () => ({ glyphs: [], sets: [] });
const jobOf = (slice) => {
  if (slice.expected) return 'layout';
  if (slice.preview) return 'preview';
  if (slice.glyphs.length) return 'glyphs';
  return slice.sets.some((set) => set.componentProperties) ? 'variants+properties' : 'variants';
};
/** A slice's script size, with three-digit batch numbers. */
const sliceBytes = (slice, specDigest, fileKey) => byteLength(batchScript({ specDigest, batch: 999, total: 999, page: GENERATED_PAGE, ...slice }, jobOf(slice), fileKey));
/** The last two slices, the orphan check with the layout and the previews: each covers the whole spec and never splits. */
const closingSlices = (plan) => [{ ...emptySlice(), expected: plan.expected }, { ...emptySlice(), preview: plan.preview }];

/**
 * The byte sizes of a spec's layout and preview scripts, without planning its variants' scripts: a cheap check that
 * the full spec still fits the budget.
 * @param {ReturnType<typeof import('./spec.mjs').compileComponentSpec>} spec
 * @param {{ exported: ReturnType<typeof import('@muxui/tokens/figma').compileFigmaExport>, fileKey: string }} options
 */
export function closingScriptBytes(spec, { exported, fileKey }) {
  const [layout, preview] = closingSlices(figmaPlan(spec, exported)).map((slice) => sliceBytes(slice, spec.provenance.specDigest, fileKey));
  return { layout, preview };
}

/**
 * Plan the applier scripts for a spec. `exported` is the token export the
 * spec was compiled against; `fileKey` is the sandbox file's key, which only
 * the CLI reads (from the environment), never the repository.
 * @param {ReturnType<typeof import('./spec.mjs').compileComponentSpec>} spec
 * @param {{ exported: ReturnType<typeof import('@muxui/tokens/figma').compileFigmaExport>, fileKey: string, budgetBytes?: number }} options
 */
export function planComponentBatches(spec, { exported, fileKey, budgetBytes = COMPONENT_BATCH_BUDGET_BYTES }) {
  if (typeof fileKey !== 'string' || !FILE_KEY.test(fileKey)) fail('SANDBOX_KEY', 'scripts are built only for a sandbox file; give its key, letters and digits');
  const plan = figmaPlan(spec, exported);
  const specDigest = spec.provenance.specDigest;
  const size = (slice) => sliceBytes(slice, specDigest, fileKey);
  const fits = (set, variant) => {
    const slice = emptySlice();
    add(slice, ['variant', variant, set]);
    return size(slice) <= budgetBytes;
  };
  const items = [
    ...plan.glyphs.map((glyph) => ['glyph', glyph]),
    ...plan.sets.flatMap((set) => set.variants.flatMap((variant) => variantPieces(variant, (piece) => fits(set, piece)).map((piece) => ['variant', piece, set]))),
  ];
  function add(slice, [kind, item, set]) {
    if (kind === 'glyph') {
      slice.glyphs.push(item);
      return;
    }
    let current = slice.sets.at(-1);
    if (current?.id !== set.id) {
      const { variants, ...fields } = set;
      current = { ...fields, variants: [] };
      slice.sets.push(current);
    }
    current.variants.push(item);
  }
  const tooLarge = (what) => fail('BATCH_ITEM_TOO_LARGE', `${what} exceeds the ${budgetBytes}-byte batch budget`);
  const slices = [];
  let current = emptySlice();
  let count = 0;
  for (const item of items) {
    const candidate = structuredClone(current);
    add(candidate, item);
    // Glyphs stay in their own leading batches so every later batch can instance them.
    const startsVariants = item[0] === 'variant' && current.glyphs.length > 0;
    if (!startsVariants && size(candidate) <= budgetBytes) {
      current = candidate;
      count += 1;
      continue;
    }
    if (count === 0) tooLarge(item[1].id);
    slices.push(current);
    current = emptySlice();
    add(current, item);
    count = 1;
    if (size(current) > budgetBytes) tooLarge(item[1].id);
  }
  if (count) slices.push(current);
  const [orphanSlice, previewSlice] = closingSlices(plan);
  if (size(orphanSlice) > budgetBytes) tooLarge('the orphan check');
  if (size(previewSlice) > budgetBytes) tooLarge('the preview');
  slices.push(orphanSlice, previewSlice);
  return slices.map((slice, index) => {
    const job = jobOf(slice);
    const script = batchScript({ specDigest, batch: index + 1, total: slices.length, page: GENERATED_PAGE, ...slice }, job, fileKey);
    return {
      batch: index + 1,
      job,
      bytes: byteLength(script),
      glyphs: slice.glyphs.length,
      variants: Object.fromEntries(slice.sets.map(({ id, variants }) => [id.slice('component-set:'.length), variants.length])),
      script,
    };
  });
}

const REPOSITORY = fileURLToPath(new URL('../../../../', import.meta.url));

// The real path of `path`, resolving links in the part of it that exists.
async function realPathOf(path) {
  try {
    return await realpath(path);
  } catch {
    return join(await realPathOf(dirname(path)), basename(path));
  }
}

/**
 * Write each batch's script as `muxui-figma-batch-<n>.js` into `out`, or into
 * a new temporary folder, and return the folder. Scripts carry the sandbox
 * key, so a folder inside the repository is refused before anything is made.
 * @param {ReturnType<typeof planComponentBatches>} batches
 * @param {{ out?: string, repository?: string }} [options]
 */
export async function writeBatchScripts(batches, { out, repository = REPOSITORY } = {}) {
  if (out) {
    const inside = relative(await realPathOf(resolve(repository)), await realPathOf(resolve(out)));
    if (inside === '' || !(inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))) fail('SCRIPT_FOLDER', `${out} is inside the repository; name a folder outside it`);
  }
  const folder = out ? resolve(out) : await mkdtemp(join(tmpdir(), 'muxui-figma-batches-'));
  await mkdir(folder, { recursive: true });
  for (const { batch, script } of batches) await writeFile(join(folder, `muxui-figma-batch-${batch}.js`), script);
  return folder;
}
