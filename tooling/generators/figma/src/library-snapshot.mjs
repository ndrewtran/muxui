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
 * The export format is the Figma sync job's ("Job B"): a document, or a list
 * of per-page documents, whose `components` (or `entries`) list one entry per
 * component set and standalone component: `name`, `page`, `type`
 * (COMPONENT_SET or COMPONENT), `private` or `published`, `variantProperties`,
 * `componentProperties`, the default variant's nested `instances` and
 * `explicitModes`, `controlCollections`, `layout` and `boundVariables`.
 * Property lists may be arrays or objects keyed by name.
 */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseJsonStrict } from '@muxui/schema';
import { instanceOf, partModes, partPresent, repositoryRoot } from './anatomy.mjs';

export const SNAPSHOT_FORMAT = 'muxui-figma-library-snapshot-v1';
const LUCIDE_PAGE = 'Lucide Icons';
const PROPERTY_TYPES = Object.freeze({ text: 'TEXT', boolean: 'BOOLEAN', 'instance swap': 'INSTANCE_SWAP', instance_swap: 'INSTANCE_SWAP', slot: 'SLOT', variant: 'VARIANT' });
const NODE_ID = /^I?\d+:\d+(?:;\d+:\d+)*$/u;

/** Catalog record name to family slug: the library has one page per family, named like the record. */
export async function catalogPageFamilies() {
  const directory = resolve(repositoryRoot, 'catalog/components');
  const families = (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  const records = await Promise.all(families.map(async (family) => parseJsonStrict(await readFile(resolve(directory, family, 'artifact.json'), 'utf8'))));
  return Object.fromEntries(records.map((record, index) => [record.name, families[index]]));
}

// Figma suffixes component property names with `#<node id>`.
const propertyName = (name) => String(name).replace(/#[^#]*$/u, '');
const listOf = (value, field) => (Array.isArray(value) ? value : Object.entries(value ?? {}).map(([name, item]) => ({ name, ...(Array.isArray(item) ? { [field]: item } : item) })));
const propertyType = (type) => PROPERTY_TYPES[String(type).toLowerCase()] ?? String(type).toUpperCase();
// Layout and bindings keep names and numbers only: no id or key fields, no node or variable ids.
const IDENTIFIER_FIELDS = new Set(['id', 'key', 'nodeId', 'fileKey', 'variableId']);
function publicSafe(value) {
  if (Array.isArray(value)) return value.map(publicSafe).filter((item) => item !== undefined);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([field]) => !IDENTIFIER_FIELDS.has(field)).map(([field, item]) => [field, publicSafe(item)]).filter(([, item]) => item !== undefined));
  }
  if (typeof value === 'string' && (NODE_ID.test(value) || /^VariableID:/u.test(value))) return undefined;
  return value;
}

/**
 * Reduce a library structure export to the snapshot. `pageFamilies` maps a
 * family page's name to its catalog slug; entries on other pages are left
 * out, except Lucide icons, which instances reference as `lucide/<name>`.
 */
export function reduceLibraryExport(exports, pageFamilies) {
  const entries = (Array.isArray(exports) ? exports : [exports]).flatMap((document) => (Array.isArray(document) ? document : document.components ?? document.entries ?? []));
  const byId = new Map(entries.filter(({ id }) => id).map((entry) => [entry.id, entry]));
  // A component reference as `<family>/<set or component name>` or `lucide/<icon>`; undefined when unknown.
  const of = (reference) => {
    const target = typeof reference === 'string' ? byId.get(reference) : reference;
    if (!target || typeof target !== 'object') return undefined;
    const page = target.page;
    const name = target.componentSet ?? target.set ?? target.name;
    // Icons are named `Lucide/<icon>` on their page.
    if (page === LUCIDE_PAGE) return `lucide/${String(name).split('/').pop()}`;
    return pageFamilies[page] && name ? `${pageFamilies[page]}/${name}` : undefined;
  };
  const families = {};
  for (const entry of entries) {
    const family = pageFamilies[entry.page];
    if (!family) continue;
    const componentProperties = listOf(entry.componentProperties, 'default').map((property) => {
      const type = propertyType(property.type);
      const fallback = property.default ?? property.defaultValue;
      const preferred = (property.preferred ?? property.preferredValues)?.map(of).filter(Boolean);
      return {
        name: propertyName(property.name),
        type,
        // TEXT defaults are sample text, and slot defaults are listed as instances.
        ...(type === 'BOOLEAN' && typeof fallback === 'boolean' ? { default: fallback } : {}),
        ...(type === 'INSTANCE_SWAP' && of(fallback) ? { default: of(fallback) } : {}),
        ...(preferred?.length ? { preferred: preferred.sort() } : {}),
      };
    }).filter(({ type }) => type !== 'VARIANT');
    const path = (value) => (Array.isArray(value) ? value : String(value ?? '').split('/')).filter((segment) => segment && !NODE_ID.test(segment)).join('/');
    const set = {
      name: entry.name,
      private: entry.private ?? (/^[._]/u.test(entry.name) || entry.published === false),
      kind: entry.type === 'COMPONENT' ? 'component' : 'set',
      variantProperties: listOf(entry.variantProperties, 'values').map(({ name, values }) => ({ name, values: [...values] })),
      componentProperties,
      instances: (entry.instances ?? []).map((instance) => ({
        path: path(instance.path),
        of: of(instance.mainComponent ?? instance.component ?? instance) ?? null,
        ...(instance.exposed ?? instance.isExposedInstance ? { exposed: true } : {}),
      })).sort(byJson),
      modes: (entry.explicitModes ?? entry.modes ?? []).map(({ path: at, collection, mode }) => ({ path: path(at), collection, mode })).sort(byJson),
      ...(entry.controlCollections?.length ? { controls: [...entry.controlCollections].sort() } : {}),
      ...(entry.layout ? { layout: publicSafe(entry.layout) } : {}),
      ...(entry.boundVariables ? { bindings: publicSafe(entry.boundVariables) } : {}),
    };
    (families[family] ??= []).push(set);
  }
  for (const sets of Object.values(families)) sets.sort((left, right) => (left.name < right.name ? -1 : 1));
  return { format: SNAPSHOT_FORMAT, families: Object.fromEntries(Object.entries(families).sort(([left], [right]) => (left < right ? -1 : 1))) };
}

function byJson(left, right) {
  const [a, b] = [JSON.stringify(left), JSON.stringify(right)];
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The generator's plan in snapshot shape, from resolved sets: names and
 * privacy, variant properties, component properties, and the default
 * variant's nested instances (slot default content included) and explicit modes.
 * @param {ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>} resolvedSets
 */
export function structureFromSets(resolvedSets) {
  const families = {};
  for (const { family, name, private: isPrivate, anatomy, axes, states, variants } of resolvedSets) {
    const variant = variants[0];
    const parts = new Map(anatomy.parts.map((part) => [part.id, part]));
    // Layer path below the component root, by layer names.
    const pathOf = (part) => {
      const names = [];
      for (let current = part; current?.parent !== undefined; current = parts.get(current.parent)) names.unshift(current.name ?? current.id);
      return names.join('/');
    };
    const present = anatomy.parts.filter((part) => partPresent(part, variant));
    const instances = present.filter((part) => part.node === 'INSTANCE').map((part) => ({ path: pathOf(part), of: instanceOf(part, variant), ...(part.expose ? { exposed: true } : {}) }));
    const componentProperties = (anatomy.properties ?? []).map((property) => {
      if (property.type === 'SLOT' && property.default) {
        const slotPath = pathOf(parts.get(property.part));
        const instanceName = property.default.instanceOf.slice(property.default.instanceOf.indexOf('/') + 1);
        for (let index = 0; index < property.default.count; index += 1) instances.push({ path: slotPath ? `${slotPath}/${instanceName}` : instanceName, of: property.default.instanceOf });
      }
      return {
        name: property.name,
        type: property.type,
        ...(['BOOLEAN', 'INSTANCE_SWAP'].includes(property.type) ? { default: property.default } : {}),
        ...(property.preferred?.length ? { preferred: [...property.preferred].sort() } : {}),
      };
    });
    const variantProperties = [...axes.map((axis) => ({ name: axis.name, values: [...axis.values] })), ...(states.length ? [{ name: 'State', values: [...states] }] : [])];
    (families[family] ??= []).push({
      name,
      private: isPrivate,
      kind: variantProperties.length ? 'set' : 'component',
      variantProperties,
      componentProperties,
      instances: instances.sort(byJson),
      modes: present.flatMap((part) => partModes(part, variant).map(({ collection, mode }) => ({ path: pathOf(part), collection, mode }))).sort(byJson),
    });
  }
  for (const sets of Object.values(families)) sets.sort((left, right) => (left.name < right.name ? -1 : 1));
  return { format: SNAPSHOT_FORMAT, families };
}

/**
 * Structure differences between the generator's plan and the library
 * snapshot, per family: a set on one side only (`set`), and per set
 * `private`, `kind`, `variantProperty:<name>`, `variantProperties.order`,
 * `componentProperty:<name>`, `instances` and `modes`. `library` and
 * `generator` hold each side's value (null when absent). Families the plan
 * has no record for are left out; `families` limits the comparison further.
 */
export function compareStructure(plan, snapshot, { families = Object.keys(plan.families) } = {}) {
  const differences = [];
  const differ = (left, right) => JSON.stringify(left ?? null) !== JSON.stringify(right ?? null);
  const add = (family, set, field, library, generator) => differences.push({ family, set, field, library: library ?? null, generator: generator ?? null });
  for (const family of families) {
    const generated = new Map((plan.families[family] ?? []).map((set) => [set.name, set]));
    const library = new Map((snapshot.families[family] ?? []).map((set) => [set.name, set]));
    for (const name of [...new Set([...library.keys(), ...generated.keys()])].sort()) {
      const [want, have] = [library.get(name), generated.get(name)];
      if (!want || !have) {
        add(family, name, 'set', want && name, have && name);
        continue;
      }
      for (const field of ['private', 'kind', 'instances', 'modes']) if (differ(want[field], have[field])) add(family, name, field, want[field], have[field]);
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
