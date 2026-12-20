import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { catalogPageFamilies, reduceLibraryExport, setKey, unidentifiedReferences } from '../src/library-snapshot.mjs';

const readJson = async (name) => JSON.parse(await readFile(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const sample = await readJson('library-export-sample.json');
// The checked-in library snapshot, undefined before the first export.
const snapshot = await readFile(new URL('../src/library-structure.json', import.meta.url), 'utf8').then(JSON.parse).catch((error) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
});

const pages = { Button: 'button', Tabs: 'tabs' };

// The keys each position in the snapshot may hold, listed apart from the reducer's lists so a new field
// needs both edits. `families`, `nestedModeOverrides` and `modeCollections` are keyed by family slug or
// collection name instead; those keys are checked like values.
const bindingFields = [
  'itemSpacing', 'counterAxisSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius',
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'fontSize', 'fontFamily', 'fontWeight', 'textRangeFills', 'effects', 'fills', 'strokes', 'textStyle',
];
const KEYS = {
  snapshot: ['format', 'families'],
  set: ['name', 'occurrence', 'private', 'kind', 'variantCount', 'defaultVariant', 'variantProperties', 'componentProperties', 'instances', 'modes', 'propertyReferences', 'nestedModes', 'nestedModeOverrides', 'modeCollections', 'controls', 'layout', 'bindings'],
  variantProperties: ['name', 'values'],
  componentProperties: ['name', 'type', 'default', 'preferred'],
  instances: ['path', 'of', 'exposed'],
  modes: ['path', 'collection', 'mode'],
  nestedModes: ['path', 'collection', 'mode', 'override'],
  propertyReferences: ['path', 'node', 'references'],
  references: ['characters', 'visible', 'mainComponent', 'slotContentId'],
  nestedModeOverride: ['modes', 'count'],
  modeCollection: ['nodeTypes', 'modes'],
  layout: ['type', 'direction', 'width', 'height', 'sizing', 'cornerRadius', 'clipsContent', 'wrap', 'gap', 'padding', 'primarySizing', 'counterSizing', 'align', 'strokeWeight', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'counterGap'],
  bindings: [...bindingFields, 'layers'],
  layers: [...bindingFields, 'path', 'node', 'visible'],
  paint: ['type', 'visible', 'opacity', 'bound', 'literal'],
};
const MAPS = { families: 'set', nestedModeOverrides: 'nestedModeOverride', modeCollections: 'modeCollection' };
const childPosition = (position, field) => (['fills', 'strokes'].includes(field) ? 'paint' : field === 'path' ? 'path' : (MAPS[field] || KEYS[field]) && position !== 'references' ? field : 'value');
// What no string may hold: anything shaped like a node id (property name suffixes included), component or
// file key, variable id, URL or address, or a card number.
const STRING_LEAKS = [
  [/\d+:\d+/u, 'node id'], [/[0-9a-f]{40}/iu, 'component key'], [/[A-Za-z0-9]{20,}/u, 'file key'], [/VariableID/u, 'variable id'],
  [/https?:|www\.|figma\.com/iu, 'URL'], [/@(?!\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)?(?: \[\d+\])?$)/u, 'address'], [/\d{4}[ -]?\d{4}/u, 'card number'],
];
// What a layer name may not look like: TEXT layers are renamed, so a name reading as a sentence or a person's
// name is sample text that reached a path.
const PATH_LEAKS = [[/[.!?…]$|[.!?] \S/u, 'sentence'], [/^[A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+)+$/u, 'person name']];

/**
 * What the public snapshot must not carry: a key its position does not
 * allow, a TEXT layer path not named `text[n]`, a string shaped like an id,
 * key, URL, address or card number, and a layer name shaped like sample text
 * (unless it names a set, as an instance's layer does).
 */
function privacyProblems(snapshot) {
  const problems = [];
  const setNames = new Set(Object.values(snapshot.families ?? {}).flat().map(({ name }) => name));
  const checkString = (value, at, position) => {
    if (typeof value !== 'string') return;
    for (const [pattern, what] of STRING_LEAKS) if (pattern.test(value)) problems.push(`${at}: ${what} in ${value}`);
    if (position === 'path' && !setNames.has(value)) for (const [pattern, what] of PATH_LEAKS) if (pattern.test(value)) problems.push(`${at}: ${what} in layer name ${value}`);
  };
  const visit = (value, position, at) => {
    if (Array.isArray(value)) return value.forEach((item, index) => visit(item, position, `${at}[${index}]`));
    if (!value || typeof value !== 'object') return checkString(value, at, position);
    if (value.node === 'TEXT' && !/^text\[\d+\]$/u.test(value.path?.at(-1))) problems.push(`${at}: TEXT layer path ${JSON.stringify(value.path)}`);
    for (const [field, item] of Object.entries(value)) {
      if (MAPS[position]) {
        if (position === 'families' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(field)) problems.push(`${at}: family key ${field}`);
        checkString(field, `${at} key`, 'value');
        visit(item, MAPS[position], `${at}.${field}`);
      } else if (!KEYS[position]?.includes(field)) problems.push(`${at}: unknown key ${field}`);
      else visit(item, childPosition(position, field), `${at}.${field}`);
    }
  };
  visit(snapshot, 'snapshot', 'snapshot');
  return problems;
}

test('the library export reduces to names and structure', () => {
  const snapshot = reduceLibraryExport(sample, pages);
  const [button] = snapshot.families.button;
  assert.deepEqual(button.componentProperties, [
    { name: 'Label', type: 'TEXT' },
    { name: 'Show leading icon', type: 'BOOLEAN', default: false },
    { name: 'Leading content', type: 'SLOT', preferred: ['lucide/plus'] },
    { name: 'Icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / muxui-button__icon@24', preferred: ['lucide/plus', 'lucide/x'] },
    { name: 'Busy icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / muxui-button__icon [?]' },
    { name: 'Primary action', type: 'TEXT' },
    { name: 'Secondary action', type: 'TEXT' },
  ]);
  // Foundations helpers and Lucide icons are referenced by page and name, never by id. Helpers sharing a
  // name add their size and their position among namesakes; a swap default without an id or a bound
  // instance to name the helper is `[?]`, and listed. Paths are arrays, since layer names may contain `/`.
  assert.deepEqual(unidentifiedReferences(snapshot), ['button/Button componentProperty:Busy icon foundations/Icon / muxui-button__icon [?]']);
  assert.deepEqual(button.instances, [
    { path: ['Icon / muxui-button__icon'], of: 'foundations/Icon / muxui-button__icon@24' },
    { path: ['Leading content', 'plus'], of: 'lucide/plus' },
  ]);
  // Same-named TEXT siblings are numbered apart, by document order under their parent's path.
  assert.deepEqual(button.propertyReferences, [
    { path: ['Icon / muxui-button__icon'], node: 'INSTANCE', references: { mainComponent: 'Icon' } },
    { path: ['Leading content'], node: 'SLOT', references: { slotContentId: 'Leading content', visible: 'Show leading icon' } },
    { path: ['Margin / Actions', 'text[0]'], node: 'TEXT', references: { characters: 'Primary action' } },
    { path: ['Margin / Actions', 'text[1]'], node: 'TEXT', references: { characters: 'Secondary action' } },
    { path: ['text[0]'], node: 'TEXT', references: { characters: 'Label' } },
  ]);
  assert.equal(button.variantCount, 3);
  assert.deepEqual(button.modes, [{ path: ['Leading content'], collection: 'Icon colour', mode: 'Primary' }]);
  assert.deepEqual(button.nestedModes, [{ path: ['Leading content', 'plus', 'Vector'], collection: 'Icon size', mode: 'Small', override: true }]);
  assert.deepEqual(button.nestedModeOverrides, { 'Icon size': { modes: ['Small'], count: 2 } });
  assert.deepEqual(button.controls, ['Icon colour', 'Icon size']);
  assert.deepEqual(button.layout, { type: 'COMPONENT', direction: 'HORIZONTAL', gap: 8, padding: [0, 12, 0, 12], width: 80, height: 32 });
  assert.deepEqual(button.bindings, {
    fills: [{ type: 'SOLID', bound: 'Colour/action/background' }],
    itemSpacing: 'Size/layout/group-gap',
    layers: [
      { path: ['text[0]'], node: 'TEXT', fills: [{ type: 'SOLID', bound: 'Colour/content/default' }], textStyle: 'Strong/S' },
      { path: ['text[1]'], node: 'TEXT', fills: [{ type: 'SOLID', literal: '#000000' }] },
      { path: ['Margin / Actions'], node: 'FRAME', itemSpacing: 'Size/layout/group-gap' },
      { path: ['Margin / Actions', 'text[0]'], node: 'TEXT', textStyle: 'Label/S' },
      { path: ['Margin / Actions', 'text[1]'], node: 'TEXT', textStyle: 'Strong/S' },
    ],
  });
  assert.equal('privateReason' in button || 'description' in button, false);
  assert.deepEqual(snapshot.families.tabs.map((set) => [setKey(set), set.private, set.kind]), [
    ['.Tabs overflow arrow', true, 'set'],
    ['Structural icon / close', false, 'component'],
    ['Structural icon / close [2]', false, 'component'],
    ['Tabs', true, 'component'],
  ]);
  assert.deepEqual(snapshot.families.tabs[3].instances, [{ path: ['Tabs', 'Tab'], of: 'tabs/Tab', exposed: true }]);
  // Per-page export files, in any order, reduce to the same snapshot as one file.
  const [first, ...rest] = sample.components;
  assert.deepEqual(reduceLibraryExport([{ components: rest }, { components: [first] }], pages), snapshot);
  assert.throws(() => reduceLibraryExport(sample, { Button: 'button' }), /Tabs: no catalog family/u);
});

test('repeated names are numbered by page order, so editing one renames only it', () => {
  const edited = structuredClone(sample);
  const component = (id) => edited.components.find((entry) => entry.id === id);
  // A swap default's own id (`defaultId`, from the extractor in export/) names the helper.
  edited.components[0].componentProperties.find(({ name }) => name.startsWith('Busy icon')).defaultId = '5:3';
  const before = reduceLibraryExport(edited, pages);
  assert.equal(before.families.button[0].componentProperties.find(({ name }) => name === 'Busy icon').default, 'foundations/Icon / muxui-button__icon@16 [2]');
  assert.deepEqual(unidentifiedReferences(before), []);
  // Resizing the first helper renames only references to it; its namesakes keep their positions.
  component('5:2').layout = { type: 'COMPONENT', width: 20, height: 20 };
  component('5:3').boundVariables = { layers: [{ path: ['Vector'], node: 'VECTOR', strokes: [{ type: 'SOLID', literal: '#000000' }] }] };
  const after = reduceLibraryExport(edited, pages);
  const references = (snapshot) => snapshot.families.button[0].componentProperties.map((property) => property.default ?? null);
  assert.deepEqual(references(after), references(before).map((of) => (of === 'foundations/Icon / muxui-button__icon@24' ? 'foundations/Icon / muxui-button__icon@20' : of)));
  // Same-named sets keep their page order numbers when the first one changes.
  component('20:20').layout.width = 24;
  assert.deepEqual(reduceLibraryExport(edited, pages).families.tabs.map((set) => [setKey(set), set.layout.width]), [
    ['.Tabs overflow arrow', 16], ['Structural icon / close', 24], ['Structural icon / close [2]', 16], ['Tabs', 320],
  ]);
});

test('an export field outside the snapshot\'s lists throws instead of reaching the snapshot', () => {
  const planted = [
    ['layout id', (button) => { button.layout.id = '10:2'; }, /layout: unknown export field id/u],
    ['characters on a binding layer', (button) => { button.boundVariables.layers[0].characters = 'Sample Person'; }, /layers\[0\]: unknown export field characters/u],
    ['description in the bindings', (button) => { button.boundVariables.description = 'Sample description'; }, /boundVariables: unknown export field description/u],
    ['name in a mode summary', (button) => { button.nestedModeOverrides['Icon size'].name = 'Sample Person'; }, /unknown export field name/u],
    ['an unresolved variable', (button) => { button.boundVariables.itemSpacing = { unresolved: 'VariableID:1:2' }; }, /unexpected bound variable/u],
    ['text in an enum field', (button) => { button.layout.direction = 'Sample Person'; }, /layout.direction: unexpected value/u],
    ['text in a colour', (button) => { button.boundVariables.layers[1].fills[0].literal = 'Sample'; }, /unexpected value/u],
    ['a mode without a node type', (button) => { button.explicitModes.push({ path: ['Sample action'], collection: 'Icon size', mode: 'Small' }); }, /has no node type/u],
    ['a binding layer without a node type', (button) => { delete button.boundVariables.layers[0].node; }, /has no node type/u],
  ];
  for (const [what, plant, error] of planted) {
    const edited = structuredClone(sample);
    plant(edited.components[0]);
    assert.throws(() => reduceLibraryExport(edited, pages), error, what);
  }
});

test('the snapshot keeps no sample text, ids, keys or file key', () => {
  const snapshot = reduceLibraryExport(sample, pages);
  assert.deepEqual(privacyProblems(snapshot), []);
  const text = JSON.stringify(snapshot);
  const textLayerNames = sample.components.flatMap((entry) => [...entry.propertyReferences, ...(entry.boundVariables.layers ?? [])].filter(({ node }) => node === 'TEXT').map(({ path }) => path.at(-1)));
  assert.deepEqual([...new Set(textLayerNames)].sort(), ['Card 4242 4242 4242 4242', 'Sample Person', 'Sample action']);
  for (const leak of [...textLayerNames, sample.fileKey, sample.fileName, 'Sample description']) assert.ok(!text.includes(leak), leak);
});

test('the checked-in library snapshot is public-safe and names catalog families', { skip: snapshot ? false : 'no library snapshot yet' }, async () => {
  assert.deepEqual(privacyProblems(snapshot), []);
  const families = new Set(Object.values(await catalogPageFamilies()));
  assert.deepEqual(Object.keys(snapshot.families).filter((family) => !families.has(family)), []);
});

test('the privacy check catches each kind of leak planted in a copy of the checked-in snapshot', { skip: snapshot ? false : 'no library snapshot yet' }, () => {
  // Synthetic values only: never a real file key, file name or person.
  const plants = {
    'file key': ['file key in', (copy, set) => { set.instances.push({ path: ['Icon'], of: 'button/AbCdEfGhIjKlMnOpQrStUv' }); }],
    'file name': ['unknown key fileName', (copy) => { copy.fileName = 'Sample library'; }],
    'Figma link without a scheme': ['URL in', (copy, set) => { set.instances.push({ path: ['figma.com/design/Sample'], of: 'lucide/plus' }); }],
    'upper case component key': ['component key in', (copy, set) => { set.componentProperties.push({ name: 'Icon', type: 'INSTANCE_SWAP', default: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01' }); }],
    'characters field': ['unknown key characters', (copy, set) => { (set.bindings.layers ??= []).push({ path: ['text[0]'], node: 'TEXT', characters: 'Sample action' }); }],
    'sample text in a modes path': ['sentence in layer name', (copy, set) => { set.modes.push({ path: ['Body', 'Thanks for your order!'], collection: 'Icon size', mode: 'Small' }); }],
    'person name in a FRAME path': ['person name in layer name', (copy, set) => { (set.bindings.layers ??= []).push({ path: ['Sample Person'], node: 'FRAME' }); }],
    'card number': ['card number in', (copy, set) => { set.instances.push({ path: ['Card 4242 4242 4242 4242'], of: 'lucide/plus' }); }],
    'node id in a key': ['unknown key Label#1:50', (copy, set) => { set.layout['Label#1:50'] = 1; }],
    'address': ['address in', (copy, set) => { set.instances.push({ path: ['Icon'], of: 'foundations/sample@example.org' }); }],
    'TEXT layer keeping its name': ['TEXT layer path', (copy, set) => { set.propertyReferences.push({ path: ['Body', 'Sample action'], node: 'TEXT', references: { characters: 'Label' } }); }],
    'node id in a value': ['node id in', (copy, set) => { set.instances.push({ path: ['I10:2;3:4'], of: 'lucide/plus' }); }],
  };
  for (const [what, [problem, plant]] of Object.entries(plants)) {
    const copy = structuredClone(snapshot);
    plant(copy, copy.families.button[0]);
    assert.ok(privacyProblems(copy).some((found) => found.includes(problem)), `${what} is not caught`);
  }
});

test('library pages map to catalog families by record name', async () => {
  const pageFamilies = await catalogPageFamilies();
  assert.deepEqual([pageFamilies.TagGroup, pageFamilies.TextField, pageFamilies.Button], ['tag-group', 'text-field', 'button']);
});

test('the export scripts only read the Figma document', async () => {
  // Every method they call is a read, and they assign only to their own result objects, so a write needs a reviewed edit here.
  const reads = new Set(['add', 'all', 'entries', 'filter', 'find', 'findAllWithCriteria', 'get', 'getLocalVariableCollectionsAsync', 'getLocalVariablesAsync', 'getMainComponentAsync', 'getNodeByIdAsync', 'getPublishStatusAsync', 'getStyleByIdAsync', 'getStyledTextSegments', 'getVariableByIdAsync', 'has', 'includes', 'indexOf', 'isArray', 'join', 'keys', 'loadAllPagesAsync', 'map', 'now', 'padStart', 'pop', 'push', 'reduce', 'replace', 'round', 'set', 'slice', 'split', 'stringify', 'test', 'toString', 'unshift', 'values']);
  const ownObjects = new Set(['L', 'anyModes', 'e', 'globalThis', 'o', 'out', 'p', 'properties']);
  for (const script of ['extract.js', 'nested-modes.js']) {
    const source = (await readFile(new URL(`../export/${script}`, import.meta.url), 'utf8')).replace(/\/\/.*$/gmu, '');
    assert.match(source, /if \(!fileKey \|\| figma\.fileKey !== fileKey\) throw/u, `${script} checks the library's key first`);
    const calls = [...source.matchAll(/\.([A-Za-z_$][\w$]*)\s*\(/gu)].map(([, method]) => method);
    assert.deepEqual([...new Set(calls.filter((method) => !reads.has(method) && method !== 'compInfo' && method !== 'assign'))], [], `${script} calls only reads`);
    const assignedObjects = [...source.matchAll(/\bObject\.assign\(\s*([A-Za-z_$][\w$]*)/gu)].map(([, target]) => target);
    assert.equal(assignedObjects.length, [...source.matchAll(/\.assign\(/gu)].length, `${script} assigns only to named objects`);
    assert.deepEqual(assignedObjects.filter((target) => !ownObjects.has(target)), [], `${script} assigns only to its own objects`);
    const assigned = [...source.matchAll(/\b([A-Za-z_$][\w$]*)(?:\.[\w$]+|\[[^\]]+\])+\s*(?:(?:\|\||&&|\?\?|[-+*/])?=(?!=)|\+\+|--)/gu)].map(([, target]) => target);
    assert.deepEqual([...new Set(assigned.filter((target) => !ownObjects.has(target)))], [], `${script} assigns only to its own objects`);
  }
});
