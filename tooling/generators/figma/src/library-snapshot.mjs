/*
 * Library structure parity. `reduceLibraryExport` turns the Figma library's
 * structure export into a public-safe snapshot: no node ids, no file key, no
 * sample text, only names and structure. `structureFromSets` describes the
 * generator's plan in the same shape from resolved records alone (no browser),
 * and `compareStructure` lists every difference that the exceptions list does
 * not excuse.
 *
 * Run as a script to reduce an export (one file, or one file per page):
 *   node src/library-snapshot.mjs <export.json>... > test/fixtures/library-structure.json
 *
 * The export (`muxui-figma-library-structure-v1`, the Figma sync job's) is a
 * document, or a list of per-page documents, whose `components` list one entry
 * per component set and standalone component: `name`, `page`, `type`
 * (COMPONENT_SET or COMPONENT), `private`, `variantCount`, `variantProperties`
 * and `componentProperties` as lists, and for the default variant its nested
 * `instances`, `explicitModes`, `nestedExplicitModes`, `propertyReferences`,
 * `layout` and `boundVariables`, with layer paths as arrays of layer names.
 * Other components are referenced by `{ name, page }` (plus `componentSet`
 * for a variant), never by id.
 */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseJsonStrict } from '@muxui/schema';
import { instanceOf, partModes, partPresent, repositoryRoot } from './anatomy.mjs';

export const SNAPSHOT_FORMAT = 'muxui-figma-library-snapshot-v1';
const LUCIDE_PAGE = 'Lucide Icons';
const FOUNDATIONS_PAGE = 'Foundations';
// Pages without families: their components are only referenced.
const SHARED_PAGES = new Set(['Library', FOUNDATIONS_PAGE, LUCIDE_PAGE]);
const PROPERTY_TYPES = new Set(['TEXT', 'BOOLEAN', 'INSTANCE_SWAP', 'SLOT']);
/** The layer field each component property type references. */
const REFERENCE_FIELDS = Object.freeze({ TEXT: 'characters', BOOLEAN: 'visible', INSTANCE_SWAP: 'mainComponent', SLOT: 'slotContentId' });

/** Catalog record name to family slug: the library has one page per family, named like the record. */
export async function catalogPageFamilies() {
  const directory = resolve(repositoryRoot, 'catalog/components');
  const families = (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  const records = await Promise.all(families.map(async (family) => parseJsonStrict(await readFile(resolve(directory, family, 'artifact.json'), 'utf8'))));
  return Object.fromEntries(records.map((record, index) => [record.name, families[index]]));
}

// Figma suffixes component property names with `#<node id>`.
const propertyName = (name) => String(name).replace(/#[^#]*$/u, '');
// Layout, bindings and mode summaries are copied field by field from the
// names the export uses today, and any other field throws, so a later export
// field (`characters`, `name`, `description`, an id) cannot reach the public
// snapshot. Values are checked too: enums are upper case, colours `#rrggbb`,
// and a bound variable `{ collection, variable }` becomes
// `<collection>/<variable>` (collection names have no slash), which keeps the
// snapshot under 1 MB.
const fail = (where, problem) => {
  throw new Error(`${where}: ${problem}; add a field to the snapshot's lists only if it carries no text, id or key`);
};
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const listOf = (copy) => (value, where) => (Array.isArray(value) ? value.map((item, index) => copy(item, `${where}[${index}]`)) : fail(where, 'expected a list'));
const typed = (type, test = () => true) => (value, where) => (typeof value === type && test(value) ? value : fail(where, `unexpected value ${JSON.stringify(value)}`));
const number = typed('number', Number.isFinite);
const boolean = typed('boolean');
const enumName = typed('string', (value) => /^[A-Z][A-Z_]*$/u.test(value));
const name = typed('string');
const names = listOf(name);
/** Copy an object whose fields are all in `fields` (field name to copier). */
const fieldsOf = (fields) => (value, where) => {
  if (!isObject(value)) fail(where, 'expected an object');
  return Object.fromEntries(Object.entries(value).map(([field, item]) => (Object.hasOwn(fields, field) ? [field, fields[field](item, `${where}.${field}`)] : fail(where, `unknown export field ${field}`))));
};
/** Copy a map keyed by collection name. */
const collectionsOf = (copy) => (value, where) => (isObject(value) ? Object.fromEntries(Object.entries(value).map(([collection, item]) => [name(collection, where), copy(item, `${where}.${collection}`)])) : fail(where, 'expected an object'));
const layoutValue = (value, where) => (Array.isArray(value) ? listOf(layoutValue)(value, where) : typeof value === 'string' ? enumName(value, where) : typeof value === 'number' ? number(value, where) : boolean(value, where));
const LAYOUT_FIELDS = Object.fromEntries(['type', 'direction', 'width', 'height', 'sizing', 'cornerRadius', 'clipsContent', 'wrap', 'gap', 'padding', 'primarySizing', 'counterSizing', 'align', 'strokeWeight', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'counterGap'].map((field) => [field, layoutValue]));
const bound = (value, where) => {
  const fields = isObject(value) ? Object.keys(value).sort().join() : '';
  return fields === 'collection,variable' ? `${name(value.collection, where)}/${name(value.variable, where)}` : fail(where, `unexpected bound variable ${JSON.stringify(value)}`);
};
const paints = listOf(fieldsOf({ type: enumName, visible: boolean, opacity: number, bound, literal: typed('string', (value) => /^#[0-9a-f]{6}$/u.test(value)) }));
const BOUND_FIELDS = Object.fromEntries([
  ...['itemSpacing', 'counterAxisSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius', 'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight'].map((field) => [field, bound]),
  ...['fontSize', 'fontFamily', 'fontWeight', 'textRangeFills', 'effects'].map((field) => [field, listOf(bound)]),
]);
const BINDING_FIELDS = { ...BOUND_FIELDS, fills: paints, strokes: paints, textStyle: name };
const layout = fieldsOf(LAYOUT_FIELDS);
const bindings = fieldsOf({ ...BINDING_FIELDS, layers: listOf(fieldsOf({ ...BINDING_FIELDS, path: names, node: enumName, visible: boolean })) });
const nestedModeOverrides = collectionsOf(fieldsOf({ modes: names, count: number }));
const modeCollections = collectionsOf(fieldsOf({ nodeTypes: listOf(enumName), modes: names }));

/**
 * Layer paths are arrays of layer names (names may contain `/`). Text layers
 * are named after their sample text, so a TEXT layer's own segment becomes
 * `text[n]`: its position among the TEXT layers whose parent has the same
 * path, in document order. The binding layers give that order: the export
 * lists every TEXT layer outside nested instances there (each has a text
 * style), in document order. Another list's TEXT layer is matched by path and
 * occurrence: its k-th listing of a path is the k-th bound layer with that
 * path, so a list that names only a later one of several same-named siblings
 * numbers it as the first.
 * @param {{ path: string[], node?: string }[]} bindingLayers
 */
function textLayerPaths(bindingLayers) {
  const indexes = new Map();
  const counts = new Map();
  for (const { path, node } of bindingLayers) {
    if (node !== 'TEXT') continue;
    const parent = JSON.stringify(path.slice(0, -1));
    const index = counts.get(parent) ?? 0;
    counts.set(parent, index + 1);
    const key = JSON.stringify(path);
    (indexes.get(key) ?? indexes.set(key, []).get(key)).push(index);
  }
  /** One list's layer paths, TEXT segments numbered. */
  return (layers) => {
    const seen = new Map();
    return layers.map(({ path, node }) => {
      if (node !== 'TEXT') return [...path];
      const key = JSON.stringify(path);
      const occurrence = seen.get(key) ?? 0;
      seen.set(key, occurrence + 1);
      const index = indexes.get(key)?.[occurrence];
      if (index === undefined) throw new Error(`TEXT layer ${occurrence + 1} at this path has no binding layer, so its position is unknown`);
      return [...path.slice(0, -1), `text[${index}]`];
    });
  };
}

/**
 * Foundations helpers by name. Several share a full name, so a repeated name
 * whose helpers differ numbers them by content (`<name> [2]`, as `setKey`
 * numbers repeated sets); helpers with identical content share one name.
 * Returns a component id's name and a name's helpers.
 */
function foundationsNames(entries) {
  const byName = new Map();
  for (const entry of entries.filter(({ page }) => page === FOUNDATIONS_PAGE)) (byName.get(entry.name) ?? byName.set(entry.name, []).get(entry.name)).push(entry);
  const ids = new Map();
  for (const [name, helpers] of byName) {
    const content = (helper) => JSON.stringify(({
      layout: layout(helper.layout, helper.name),
      bindings: bindings(helper.boundVariables ?? {}, helper.name),
      modes: helper.explicitModes ?? [],
      instances: (helper.instances ?? []).map((instance) => [instance.path, instance.component]),
    }));
    const distinct = [...new Set(helpers.map(content))].sort();
    for (const helper of helpers) {
      const occurrence = distinct.indexOf(content(helper)) + 1;
      ids.set(helper.id, occurrence > 1 ? `${name} [${occurrence}]` : name);
    }
  }
  return { ids, distinct: (name) => new Set(byName.get(name)?.map(({ id }) => ids.get(id))).size };
}

/**
 * Reduce a library structure export to the snapshot. `pageFamilies` maps a
 * family page's name to its catalog slug. Components on the Library,
 * Foundations and Lucide Icons pages are left out and referenced as
 * `foundations/<helper name>` (numbered when helpers share a name) and
 * `lucide/<icon>`; any other page throws.
 */
export function reduceLibraryExport(exports, pageFamilies) {
  const entries = (Array.isArray(exports) ? exports : [exports]).flatMap((document) => (Array.isArray(document) ? document : document.components));
  const foundations = foundationsNames(entries);
  /**
   * A component reference as `<family>/<set or component name>`,
   * `foundations/<helper name>` or `lucide/<icon>`. A Foundations reference
   * needs the component id (`id`, from an instance) when helpers sharing its
   * name differ; without one it is `foundations/<name> [?]`.
   */
  const of = (reference, id) => {
    if (!reference) return null;
    const name = reference.componentSet ?? reference.name;
    if (reference.page === LUCIDE_PAGE) return `lucide/${name.split('/').pop().trim()}`;
    if (reference.page === FOUNDATIONS_PAGE) {
      if (foundations.ids.has(id)) return `foundations/${foundations.ids.get(id)}`;
      return `foundations/${foundations.distinct(name) > 1 ? `${name} [?]` : name}`;
    }
    return pageFamilies[reference.page] ? `${pageFamilies[reference.page]}/${name}` : null;
  };
  const families = {};
  for (const entry of entries) {
    if (SHARED_PAGES.has(entry.page)) continue;
    const family = pageFamilies[entry.page];
    if (!family) throw new Error(`${entry.page}: no catalog family has this page's name`);
    const bindingLayers = entry.boundVariables?.layers ?? [];
    const layerPaths = textLayerPaths(bindingLayers);
    // A swap's default is listed without an id: take it from the default variant's instance bound to the property, when that instance shows the default.
    const swapped = (property) => entry.instances.find(({ boundTo, component }) => boundTo?.mainComponent === property.name && component?.name === property.default?.name)?.componentId;
    const componentProperties = entry.componentProperties.map((property) => {
      if (!PROPERTY_TYPES.has(property.type)) throw new Error(`${entry.name}: unknown component property type ${property.type}`);
      const preferred = (property.preferred ?? []).map(of).filter(Boolean);
      return {
        name: propertyName(property.name),
        type: property.type,
        // TEXT defaults are sample text, and slot defaults are listed as instances.
        ...(property.type === 'BOOLEAN' ? { default: property.default } : {}),
        ...(property.type === 'INSTANCE_SWAP' ? { default: of(property.default, swapped(property)) } : {}),
        ...(preferred.length ? { preferred: preferred.sort() } : {}),
      };
    });
    const set = {
      name: entry.name,
      private: entry.private,
      kind: entry.type === 'COMPONENT' ? 'component' : 'set',
      ...(entry.type === 'COMPONENT_SET' ? { variantCount: entry.variantCount } : {}),
      variantProperties: entry.variantProperties.map(({ name, values }) => ({ name, values: [...values] })),
      componentProperties,
      instances: numberRepeatedPaths(entry.instances.map((instance) => ({ path: [...instance.path], of: of(instance.component, instance.componentId), ...(instance.exposed ? { exposed: true } : {}) }))).sort(byJson),
      modes: numberRepeatedPaths(zip(entry.explicitModes, layerPaths).map(([mode, path]) => ({ path, collection: mode.collection, mode: mode.mode })), byCollection).sort(byJson),
      propertyReferences: numberRepeatedPaths(zip(entry.propertyReferences, layerPaths).map(([layer, path]) => ({
        path,
        node: layer.node,
        references: Object.fromEntries(Object.entries(layer.references).map(([field, name]) => [field, propertyName(name)]).sort(byJson)),
      }))).sort(byJson),
      // Modes set inside nested instances (`override` when they differ from the instanced component), and per collection the modes overridden there across every variant.
      ...(entry.nestedExplicitModes?.length ? { nestedModes: numberRepeatedPaths(zip(entry.nestedExplicitModes, layerPaths).map(([mode, path]) => ({ path, collection: mode.collection, mode: mode.mode, override: mode.override })), byCollection).sort(byJson) } : {}),
      ...(entry.nestedModeOverrides ? { nestedModeOverrides: nestedModeOverrides(entry.nestedModeOverrides, `${entry.name} nestedModeOverrides`) } : {}),
      ...(entry.explicitModeCollections ? { modeCollections: modeCollections(entry.explicitModeCollections, `${entry.name} explicitModeCollections`) } : {}),
      ...(entry.controlCollections?.length ? { controls: names(entry.controlCollections, `${entry.name} controlCollections`).sort() } : {}),
      layout: layout(entry.layout, `${entry.name} layout`),
      bindings: bindings({ ...entry.boundVariables, ...(bindingLayers.length ? { layers: numberRepeatedPaths(zip(bindingLayers, layerPaths).map(([layer, path]) => ({ ...layer, path }))) } : {}) }, `${entry.name} boundVariables`),
    };
    (families[family] ??= []).push(set);
  }
  for (const sets of Object.values(families)) numberRepeatedNames(sets);
  return { format: SNAPSHOT_FORMAT, families: Object.fromEntries(Object.entries(families).sort(([left], [right]) => compareText(left, right))) };
}

/**
 * Sort sets by name, then content, and number repeated names from 2 in
 * `occurrence`, so the comparison keys them apart (`<name> [2]`).
 */
function numberRepeatedNames(sets) {
  sets.sort((left, right) => compareText(left.name, right.name) || byJson(left, right));
  sets.forEach((set, index) => {
    let occurrence = 1;
    while (sets[index - occurrence]?.name === set.name) occurrence += 1;
    if (occurrence > 1) sets[index] = { name: set.name, occurrence, ...set };
  });
}

/** The name the comparison keys a set by. */
export const setKey = ({ name, occurrence }) => (occurrence ? `${name} [${occurrence}]` : name);

/**
 * Same-named layers under one parent share a name path. Within one list, in
 * document order, the k-th item at a path (per collection, for mode lists)
 * gets ` [k]` on its last segment from the second on, as `setKey` numbers
 * repeated sets. The export has no layer ids, so the count is relative to the
 * list, and the generator numbers its lists the same way: a list that names
 * only a later one of several siblings numbers it as the first, and when an
 * ancestor repeats, the descendants' paths are numbered rather than the
 * ancestor. Items keep their other fields.
 */
export function numberRepeatedPaths(items, keyOf = () => '') {
  const seen = new Map();
  return items.map((item) => {
    const key = JSON.stringify([item.path, keyOf(item)]);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    return occurrence > 1 ? { ...item, path: [...item.path.slice(0, -1), `${item.path.at(-1)} [${occurrence}]`] } : item;
  });
}
const byCollection = ({ collection }) => collection;

/** A list's items paired with their numbered layer paths. */
const zip = (layers, layerPaths) => layerPaths(layers).map((path, index) => [layers[index], path]);

const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

function byJson(left, right) {
  const [a, b] = [JSON.stringify(left), JSON.stringify(right)];
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The generator's plan in snapshot shape, from resolved sets: names and
 * privacy, variant count and properties, component properties, and the
 * default variant's nested instances (slot default content included),
 * explicit modes and property references, with paths as arrays of layer
 * names. TEXT layers are named `text[n]` as the snapshot names them: by
 * position, in document order, among the present TEXT parts whose parent has
 * the same path, and each list numbers repeated paths in document order with
 * `numberRepeatedPaths`, as the snapshot does.
 * @param {ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>} resolvedSets
 */
export function structureFromSets(resolvedSets) {
  const families = {};
  for (const { family, name, private: isPrivate, anatomy, axes, states, variants } of resolvedSets) {
    const variant = variants[0];
    const parts = new Map(anatomy.parts.map((part) => [part.id, part]));
    const present = anatomy.parts.filter((part) => partPresent(part, variant));
    // Document order: depth first, siblings in record order, as the applier appends them.
    const documentOrder = [];
    const visit = (part) => {
      if (present.includes(part)) documentOrder.push(part);
      for (const child of anatomy.parts) if (child.parent === part.id) visit(child);
    };
    visit(anatomy.parts[0]);
    const parentPath = (part) => JSON.stringify(pathOf(parts.get(part.parent)));
    const layerName = (part) => {
      if (part.node !== 'TEXT') return part.name ?? part.id;
      return `text[${documentOrder.filter((other) => other.node === 'TEXT' && parentPath(other) === parentPath(part)).indexOf(part)}]`;
    };
    // Layer path below the component root, by layer names.
    function pathOf(part) {
      const names = [];
      for (let current = part; current?.parent !== undefined; current = parts.get(current.parent)) names.unshift(layerName(current));
      return names;
    }
    const instances = documentOrder.filter((part) => part.node === 'INSTANCE').map((part) => ({ path: pathOf(part), of: instanceOf(part, variant), ...(part.expose ? { exposed: true } : {}) }));
    const componentProperties = (anatomy.properties ?? []).map((property) => {
      if (property.type === 'SLOT' && property.default) {
        const slotPath = pathOf(parts.get(property.part));
        const instanceName = property.default.instanceOf.slice(property.default.instanceOf.indexOf('/') + 1);
        for (let index = 0; index < property.default.count; index += 1) instances.push({ path: [...slotPath, instanceName], of: property.default.instanceOf });
      }
      return {
        name: property.name,
        type: property.type,
        ...(['BOOLEAN', 'INSTANCE_SWAP'].includes(property.type) ? { default: property.default } : {}),
        ...(property.preferred?.length ? { preferred: [...property.preferred].sort() } : {}),
      };
    });
    const references = new Map();
    for (const property of anatomy.properties ?? []) {
      const part = parts.get(property.part);
      if (present.includes(part)) references.set(part, { ...references.get(part), [REFERENCE_FIELDS[property.type]]: property.name });
    }
    const referenced = documentOrder.filter((part) => references.has(part));
    const variantProperties = [...axes.map((axis) => ({ name: axis.name, values: [...axis.values] })), ...(states.length ? [{ name: 'State', values: [...states] }] : [])];
    const kind = variantProperties.length ? 'set' : 'component';
    (families[family] ??= []).push({
      name,
      private: isPrivate,
      kind,
      ...(kind === 'set' ? { variantCount: variants.length } : {}),
      variantProperties,
      componentProperties,
      instances: numberRepeatedPaths(instances).sort(byJson),
      modes: numberRepeatedPaths(documentOrder.flatMap((part) => partModes(part, variant).map(({ collection, mode }) => ({ path: pathOf(part), collection, mode }))), byCollection).sort(byJson),
      propertyReferences: numberRepeatedPaths(referenced.map((part) => {
        const fields = references.get(part);
        return {
          path: pathOf(part),
          // The applier makes a slot's container a SLOT node.
          node: fields.slotContentId ? 'SLOT' : part.node,
          references: Object.fromEntries(Object.entries(fields).sort(byJson)),
        };
      })).sort(byJson),
    });
  }
  for (const sets of Object.values(families)) sets.sort((left, right) => compareText(left.name, right.name));
  return { format: SNAPSHOT_FORMAT, families };
}

/**
 * Structure differences between the generator's plan and the library
 * snapshot, per family: a set on one side only (`set`), and per set
 * `private`, `kind`, `variantCount`, `variantProperty:<name>`,
 * `variantProperties.order`, `componentProperty:<name>`, `instances`, `modes`
 * and `propertyReferences`. Sets are keyed by `setKey`, so repeated names stay
 * apart. `library` and
 * `generator` hold each side's value (null when absent). Families the plan
 * has no record for are left out; `families` limits the comparison further.
 */
export function compareStructure(plan, snapshot, { families = Object.keys(plan.families) } = {}) {
  const differences = [];
  const differ = (left, right) => JSON.stringify(left ?? null) !== JSON.stringify(right ?? null);
  const add = (family, set, field, library, generator) => differences.push({ family, set, field, library: library ?? null, generator: generator ?? null });
  for (const family of families) {
    const generated = new Map((plan.families[family] ?? []).map((set) => [setKey(set), set]));
    const library = new Map((snapshot.families[family] ?? []).map((set) => [setKey(set), set]));
    for (const name of [...new Set([...library.keys(), ...generated.keys()])].sort()) {
      const [want, have] = [library.get(name), generated.get(name)];
      if (!want || !have) {
        add(family, name, 'set', want && name, have && name);
        continue;
      }
      for (const field of ['private', 'kind', 'variantCount', 'instances', 'modes', 'propertyReferences']) if (differ(want[field], have[field])) add(family, name, field, want[field], have[field]);
      const byName = (list) => new Map(list.map((item) => [item.name, item]));
      const [wantVariants, haveVariants] = [byName(want.variantProperties), byName(have.variantProperties)];
      for (const property of new Set([...wantVariants.keys(), ...haveVariants.keys()])) {
        if (differ(wantVariants.get(property)?.values, haveVariants.get(property)?.values)) add(family, name, `variantProperty:${property}`, wantVariants.get(property)?.values, haveVariants.get(property)?.values);
      }
      const order = (list) => list.map(({ name: property }) => property);
      if (!differ([...wantVariants.keys()].sort(), [...haveVariants.keys()].sort()) && differ(order(want.variantProperties), order(have.variantProperties))) {
        add(family, name, 'variantProperties.order', order(want.variantProperties), order(have.variantProperties));
      }
      const [wantProperties, haveProperties] = [byName(want.componentProperties), byName(have.componentProperties)];
      for (const property of new Set([...wantProperties.keys(), ...haveProperties.keys()])) {
        if (differ(wantProperties.get(property), haveProperties.get(property))) add(family, name, `componentProperty:${property}`, wantProperties.get(property), haveProperties.get(property));
      }
    }
  }
  return differences;
}

/**
 * Split differences into those an exception excuses and those it does not,
 * and list exceptions that excuse nothing. An exception matches a
 * difference's family and field, and its set when it names one.
 */
export function applyExceptions(differences, exceptions) {
  const used = new Set();
  const remaining = differences.filter((difference) => {
    const index = exceptions.findIndex(({ family, set, field }) => family === difference.family && field === difference.field && (set === undefined || set === difference.set));
    if (index >= 0) used.add(index);
    return index < 0;
  });
  return { remaining, unused: exceptions.filter((_, index) => !used.has(index)) };
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node src/library-snapshot.mjs <export.json>...');
    process.exit(2);
  }
  const exports = await Promise.all(files.map(async (file) => parseJsonStrict(await readFile(file, 'utf8'))));
  process.stdout.write(`${JSON.stringify(reduceLibraryExport(exports, await catalogPageFamilies()), null, 2)}\n`);
}
