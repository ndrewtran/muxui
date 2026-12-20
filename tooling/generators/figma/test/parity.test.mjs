import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, repositoryRoot, resolveAnatomy } from '../src/anatomy.mjs';
import { RECORD_GROUPS } from '../src/library-exceptions/groups.mjs';
import { LIBRARY_EXCEPTIONS, exceptionFileProblems, exceptionProblems, isValueField } from '../src/library-exceptions/index.mjs';
import { applyExceptions, compareStructure, reduceLibraryExport, structureFromSets, unidentifiedReferences } from '../src/library-snapshot.mjs';
import { compareValues, valuesFromSpec } from '../src/library-values.mjs';
import { DEFAULT_MODE, loadTokenSource } from '../src/measure.mjs';
import { catalogRecord, reactTypes, syntheticAnatomy } from './support.mjs';

// Flip to true once the records describe the library: a family with a record then fails on any difference.
const PARITY_ENFORCED = true;

const readJson = async (name) => JSON.parse(await readFile(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const sample = await readJson('library-export-sample.json');

// The checked-in library snapshot, undefined before the first export.
const snapshot = await readFile(new URL('../src/library-structure.json', import.meta.url), 'utf8').then(JSON.parse).catch((error) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
});

test('the comparison lists each structural difference, and exceptions excuse only what they name', () => {
  const snapshot = reduceLibraryExport(sample, { Button: 'button', Tabs: 'tabs' });
  const anatomy = syntheticAnatomy();
  Object.assign(anatomy.components[0], {
    axes: [{ prop: 'variant', name: 'Kind' }],
    rest: 'idle',
    states: ['idle', 'hovered'],
    preview: [],
    properties: [{ name: 'Label', type: 'TEXT', part: 'label' }, { name: 'Show leading icon', type: 'BOOLEAN', part: 'icon', default: true }],
  });
  anatomy.components[0].parts[1] = { ...anatomy.components[0].parts[1], name: 'plus', of: 'lucide/plus' };
  const plan = structureFromSets(resolveAnatomy(anatomy, { catalogRecord, reactTypes }));
  assert.deepEqual(plan.families.button[0].instances, [{ path: ['plus'], of: 'lucide/plus' }]);
  const differences = compareStructure(plan, snapshot);
  assert.deepEqual(differences.map(({ family, set, field }) => `${family} ${set} ${field}`), [
    'button Button variantCount',
    'button Button instances',
    'button Button modes',
    'button Button propertyReferences',
    'button Button componentProperty:Show leading icon',
    'button Button componentProperty:Leading content',
    'button Button componentProperty:Icon',
    'button Button componentProperty:Busy icon',
    'button Button componentProperty:Primary action',
    'button Button componentProperty:Secondary action',
  ]);
  assert.deepEqual([differences[0].library, differences[0].generator], [3, 4]);
  // TEXT layers are named by index on both sides, so only the slot and swap references differ.
  assert.deepEqual(differences[3].generator, [
    { path: ['plus'], node: 'INSTANCE', references: { visible: 'Show leading icon' } },
    { path: ['text[0]'], node: 'TEXT', references: { characters: 'Label' } },
  ]);
  assert.deepEqual(differences[4], { family: 'button', set: 'Button', field: 'componentProperty:Show leading icon', library: { name: 'Show leading icon', type: 'BOOLEAN', default: false }, generator: { name: 'Show leading icon', type: 'BOOLEAN', default: true } });
  // Families without a record are compared only when asked: every library set is then missing, a repeated name once per occurrence.
  assert.deepEqual(compareStructure(plan, snapshot, { families: ['tabs'] }).map(({ set, field, library, generator }) => [set, field, library, generator]), [
    ['.Tabs overflow arrow', 'set', '.Tabs overflow arrow', null],
    ['Structural icon / close', 'set', 'Structural icon / close', null],
    ['Structural icon / close [2]', 'set', 'Structural icon / close [2]', null],
    ['Tabs', 'set', 'Tabs', null],
  ]);
  // An exception pins both values, so it stops matching once the difference changes; list fields need a set.
  const modes = differences.find(({ field }) => field === 'modes');
  const exceptions = [
    { family: 'button', set: 'Button', field: 'modes', library: modes.library, generator: modes.generator, reason: 'Icon colour modes wait for the icon slot work.', issue: 534 },
    { family: 'button', set: 'Button', field: 'variantCount', library: 3, generator: 5, reason: 'Pinned before the plan dropped a variant.', issue: 534 },
    { family: 'button', set: 'Other', field: 'instances', library: null, generator: null, reason: 'Names a set the comparison never reports.', issue: 534 },
  ];
  const { remaining, unused } = applyExceptions(differences, exceptions);
  assert.equal(remaining.length, 9);
  assert.ok(remaining.some(({ field }) => field === 'variantCount'));
  assert.deepEqual(unused, [exceptions[1], exceptions[2]]);
  assert.deepEqual(exceptionProblems(exceptions), []);
  assert.deepEqual(exceptionProblems([{ family: 'Button', field: 'colour', reason: 'short', issue: 0 }, { family: 'button', field: 'modes', library: null, reason: 'Modes wait for the icon slot work.', issue: 534 }]), [
    'exception 0 (Button colour): family must be a catalog slug',
    'exception 0 (Button colour): field colour is not a compared field',
    'exception 0 (Button colour): library must pin the accepted value (null when absent)',
    'exception 0 (Button colour): generator must pin the accepted value (null when absent)',
    'exception 0 (Button colour): reason must say why the difference stands',
    'exception 0 (Button colour): issue must be the follow-up GitHub issue number',
    'exception 1 (button modes): modes needs a set',
    'exception 1 (button modes): generator must pin the accepted value (null when absent)',
  ]);
});

test('every catalog family is in one record group, and each group file holds only its families', async () => {
  const families = (await readdir(new URL('catalog/components/', `file://${repositoryRoot}/`), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
  const grouped = Object.values(RECORD_GROUPS).flat();
  assert.deepEqual([...grouped].sort(), families);
  assert.equal(new Set(grouped).size, grouped.length);
  assert.deepEqual(exceptionFileProblems(), []);
  const exception = { family: 'card', field: 'set', library: 'Card', generator: null, reason: 'An example difference.', issue: 534 };
  assert.deepEqual(exceptionFileProblems([
    { group: 'scenarios', exceptions: Object.freeze([exception]) },
    { group: 'fields', exceptions: Object.freeze([exception]) },
    { group: 'widgets', exceptions: Object.freeze([]) },
    { group: 'overlays', exceptions: [] },
  ]), [
    'fields.mjs: card set belongs to scenarios',
    'widgets.mjs: not a record group (simple-controls, fields, composites, overlays, scenarios)',
    'overlays.mjs: must default-export a frozen list',
  ]);
});

test('a plan with two sets of one name in a family throws, since the library numbers repeats by page order', () => {
  const resolved = resolveAnatomy(syntheticAnatomy(), { catalogRecord, reactTypes });
  assert.throws(() => structureFromSets([...resolved, ...resolved]), /button: the plan has more than one set named Button/u);
});

test('the plan numbers TEXT layers by document order under parents with the same path', () => {
  const anatomy = syntheticAnatomy();
  const [root, icon, label] = anatomy.components[0].parts;
  const text = (id, parent) => ({ id, parent, node: 'TEXT', selector: `.${id}`, bind: ['text'] });
  // Two frames share a name with a slash; the second frame's text is listed before the first frame's.
  anatomy.components[0].parts = [
    root, icon, label,
    { id: 'first', parent: 'root', name: 'Margin / Actions', node: 'FRAME', selector: '.first', bind: [] },
    { id: 'second', parent: 'root', name: 'Margin / Actions', node: 'FRAME', selector: '.second', bind: [] },
    text('third-action', 'second'), text('first-action', 'first'), text('second-action', 'first'),
  ];
  anatomy.components[0].properties = [['First', 'first-action'], ['Second', 'second-action'], ['Third', 'third-action'], ['Label', 'label']].map(([name, part]) => ({ name, type: 'TEXT', part }));
  const [button] = structureFromSets(resolveAnatomy(anatomy, { catalogRecord, reactTypes })).families.button;
  assert.deepEqual(button.propertyReferences.map(({ path, references }) => [path, references.characters]), [
    [['Margin / Actions', 'text[0]'], 'First'],
    [['Margin / Actions', 'text[1]'], 'Second'],
    [['Margin / Actions', 'text[2]'], 'Third'],
    [['text[0]'], 'Label'],
  ]);
  // A present TEXT part under an absent parent keeps its place in document order.
  anatomy.components[0].parts[3] = { ...anatomy.components[0].parts[3], when: () => false };
  const [gated] = structureFromSets(resolveAnatomy(anatomy, { catalogRecord, reactTypes })).families.button;
  assert.deepEqual(gated.propertyReferences.map(({ path }) => path.at(-1)), ['text[0]', 'text[1]', 'text[2]', 'text[0]']);
});

test('repeated layer paths are numbered by document order the same way in the plan and the snapshot', () => {
  const anatomy = syntheticAnatomy();
  const [root, , label] = anatomy.components[0].parts;
  const icon = (id) => ({ id, parent: 'actions', name: 'plus', node: 'INSTANCE', of: 'lucide/plus', selector: `.${id}`, bind: ['size'] });
  anatomy.components[0].parts = [root, label, { id: 'actions', parent: 'root', name: 'Actions', node: 'FRAME', selector: '.actions', bind: [] }, icon('previous'), icon('next')];
  // Properties listed against document order: numbering follows the layers, not the properties.
  anatomy.components[0].properties = [['Next icon', 'next'], ['Previous icon', 'previous']].map(([name, part]) => ({ name, type: 'INSTANCE_SWAP', part, default: 'lucide/plus' }));
  const [button] = structureFromSets(resolveAnatomy(anatomy, { catalogRecord, reactTypes })).families.button;
  // Lists are sorted by content, which puts `plus [2]` first.
  const instances = [{ path: ['Actions', 'plus [2]'], of: 'lucide/plus' }, { path: ['Actions', 'plus'], of: 'lucide/plus' }];
  const references = [
    { path: ['Actions', 'plus [2]'], node: 'INSTANCE', references: { mainComponent: 'Next icon' } },
    { path: ['Actions', 'plus'], node: 'INSTANCE', references: { mainComponent: 'Previous icon' } },
  ];
  assert.deepEqual(button.instances, instances);
  assert.deepEqual(button.propertyReferences.filter(({ node }) => node === 'INSTANCE'), references);
  // The export lists the same layers in document order; a mode list counts per collection.
  const [entry] = sample.components;
  const layer = { path: ['Actions', 'plus'], name: 'plus', componentId: '90:1', component: { name: 'Lucide/plus', page: 'Lucide Icons', type: 'COMPONENT' }, exposed: false };
  const reduced = reduceLibraryExport({ components: [{
    ...entry,
    instances: [layer, layer],
    propertyReferences: [{ path: layer.path, node: 'INSTANCE', references: { mainComponent: 'Previous icon#1:2' } }, { path: layer.path, node: 'INSTANCE', references: { mainComponent: 'Next icon#1:3' } }],
    explicitModes: [{ path: ['Actions'], collection: 'Icon colour', mode: 'Primary', node: 'FRAME' }, { path: ['Actions'], collection: 'Icon size', mode: 'Small', node: 'FRAME' }, { path: layer.path, collection: 'Icon size', mode: 'Small', node: 'INSTANCE' }, { path: layer.path, collection: 'Icon size', mode: 'Large', node: 'INSTANCE' }],
    nestedExplicitModes: [],
  }] }, { Button: 'button' }).families.button[0];
  assert.deepEqual(reduced.instances, instances);
  assert.deepEqual(reduced.propertyReferences, references);
  assert.deepEqual(reduced.modes.map(({ path, collection }) => [path.join(' > '), collection]), [
    ['Actions > plus [2]', 'Icon size'], ['Actions > plus', 'Icon size'], ['Actions', 'Icon colour'], ['Actions', 'Icon size'],
  ]);
});

test('the generator plans the library structure snapshot', { skip: snapshot ? false : 'no library snapshot yet (src/library-structure.json)' }, async (t) => {
  assert.deepEqual(exceptionProblems(LIBRARY_EXCEPTIONS), []);
  // Value exceptions belong to the value-parity-<group>.test.mjs files.
  const exceptions = LIBRARY_EXCEPTIONS.filter(({ field }) => !isValueField(field));
  const resolvedSets = [];
  for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const plan = structureFromSets(resolvedSets);
  const families = [...new Set([...Object.keys(snapshot.families), ...Object.keys(plan.families)])].sort();
  const { remaining, unused } = applyExceptions(compareStructure(plan, snapshot, { families }), exceptions);
  assert.deepEqual(unused, []);
  // Swap defaults the export could not tie to one Foundations helper: a later export's `defaultId` resolves them.
  const unidentified = unidentifiedReferences(snapshot);
  await t.test(`${unidentified.length} library references name no single Foundations helper`, { todo: unidentified.length > 0 }, () => assert.deepEqual(unidentified, []));
  for (const family of families) {
    const gaps = remaining.filter((difference) => difference.family === family);
    const pending = !PARITY_ENFORCED || !plan.families[family];
    await t.test(`${family}: ${gaps.length} differences`, { todo: pending && gaps.length > 0 }, () => assert.deepEqual(gaps, []));
  }
});

test('every modeConsistency pin names a variant of its set', async () => {
  const resolvedSets = [];
  for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const variants = new Map(resolvedSets.map(({ family, name, variants: list }) => [JSON.stringify([family, name]), new Set(list.map(({ key }) => key))]));
  const missing = LIBRARY_EXCEPTIONS.filter(({ field, family, set, variant }) => field.startsWith('modeConsistency:') && !variants.get(JSON.stringify([family, set]))?.has(variant));
  assert.deepEqual(missing.map(({ family, set, field, variant }) => `${family} ${set} ${field} ${variant}`), []);
});

test('value parity compares the default variant\'s root layout and each own layer\'s bindings by Figma name', async () => {
  const { source } = await loadTokenSource();
  const exported = compileFigmaExport({ source });
  const key = 'state=idle';
  const text = (fills) => ({ type: 'TEXT', name: 'label', text: { style: 'text-style:text-s', fills } });
  // Two frames share a name: their texts number across both (`item > text[1]`), as the snapshot's do; only the frame itself would be `item [2]`.
  const node = {
    type: 'FRAME', name: 'root', layout: { mode: 'VERTICAL' }, gap: { token: 'semantic.layout.control-gap' }, padding: { top: { value: 4 } }, width: { value: 320 },
    fills: [{ token: 'component.button.background' }],
    children: [
      { type: 'FRAME', name: 'item', layout: { mode: 'NONE' }, fills: [], children: [text([{ token: 'component.button.background' }])] },
      { type: 'FRAME', name: 'item', layout: { mode: 'NONE' }, fills: [], children: [text([])] },
      { type: 'INSTANCE', name: 'icon', of: 'button/Button' },
    ],
  };
  const resolved = { key: 'button', family: 'button', name: 'Button', defaultVariant: { key }, anatomy: { parts: [{ id: 'root' }] } };
  const plan = valuesFromSpec({
    resolvedSets: [resolved],
    spec: { families: [{ family: 'button', variants: [{ key, node }] }] },
    measurements: [{ family: 'button', variants: [{ key, parts: { root: { rect: { [DEFAULT_MODE]: { width: 300, height: 40.4 } } } } }] }],
    exported,
  });
  assert.deepEqual(plan.families.button[0].layout, { direction: 'VERTICAL', gap: 4, padding: [4, 0, 0, 0], sizing: ['FIXED', 'HUG'], width: 320, height: 40.4, rendered: { width: false } });
  assert.deepEqual(Object.keys(plan.families.button[0].bindings), ['', 'item > text[0]', 'item > text[1]']);
  const paint = (bound) => ({ type: 'SOLID', bound });
  const snapshot = { families: { button: [{
    name: 'Button',
    layout: { direction: 'VERTICAL', gap: 4, padding: [4, 0, 0, 0], sizing: ['FIXED', 'HUG'], width: 320.4, height: 42 },
    bindings: {
      fills: [paint('Colour/component/button/background')], itemSpacing: 'Size/layout/control-gap',
      layers: [
        { path: ['item', 'text[0]'], node: 'TEXT', fills: [paint('Colour/content/default')], fontSize: ['Typography/typography/text-s-font-size'], textStyle: 'Text/S' },
        { path: ['icon'], node: 'INSTANCE', fills: [paint('Colour/content/default')] },
      ],
    },
  }] } };
  // A rendered width is compared with a hugging library width, never with a fixed one; a height always is.
  const fixed = structuredClone(snapshot);
  Object.assign(fixed.families.button[0].layout, { sizing: ['FIXED', 'FIXED'], width: 100 });
  plan.families.button[0].layout.rendered.width = true;
  assert.deepEqual(compareValues(plan, fixed).filter(({ field }) => field.startsWith('layout.')).map(({ field }) => field), ['layout.sizing', 'layout.height']);
  plan.families.button[0].layout.rendered.width = false;
  assert.deepEqual(compareValues(plan, snapshot).map(({ field, library, generator }) => [field, library, generator]), [
    ['layout.height', 42, 40],
    ['bindings:item > text[0]', { fills: ['Colour/content/default'], textStyle: 'Text/S' }, { fills: ['Colour/component/button/background'], textStyle: 'Text/S' }],
    ['bindings:item > text[1]', null, { textStyle: 'Text/S' }],
  ]);
});
