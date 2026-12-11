import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { catalogPageFamilies, reduceLibraryExport, setKey } from '../src/library-snapshot.mjs';

const readJson = async (name) => JSON.parse(await readFile(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const sample = await readJson('library-export-sample.json');
const pages = { Button: 'button', Tabs: 'tabs' };

/**
 * What the public snapshot must not carry: a TEXT layer path not named
 * `text[n]`, and anything shaped like a node id (property name suffixes
 * included), component key, variable id, URL or address.
 */
function privacyProblems(snapshot) {
  const problems = [];
  const visit = (value, at) => {
    if (Array.isArray(value)) return value.forEach((item, index) => visit(item, `${at}[${index}]`));
    if (value && typeof value === 'object') {
      if (value.node === 'TEXT' && !/^text\[\d+\]$/u.test(value.path?.at(-1))) problems.push(`${at}: TEXT layer path ${JSON.stringify(value.path)}`);
      return Object.entries(value).forEach(([field, item]) => {
        visit(field, `${at} key`);
        visit(item, `${at}.${field}`);
      });
    }
    if (typeof value !== 'string') return;
    for (const [pattern, what] of [[/\d+:\d+/u, 'node id'], [/[0-9a-f]{40}/u, 'component key'], [/VariableID/u, 'variable id'], [/https?:|www\./u, 'URL'], [/@/u, 'address']]) {
      if (pattern.test(value)) problems.push(`${at}: ${what} in ${value}`);
    }
  };
  visit(snapshot, 'snapshot');
  return problems;
}

test('the library export reduces to names and structure', () => {
  const snapshot = reduceLibraryExport(sample, pages);
  const [button] = snapshot.families.button;
  assert.deepEqual(button.componentProperties, [
    { name: 'Label', type: 'TEXT' },
    { name: 'Show leading icon', type: 'BOOLEAN', default: false },
    { name: 'Leading content', type: 'SLOT', preferred: ['lucide/plus'] },
    { name: 'Icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / muxui-button__icon [2]', preferred: ['lucide/plus', 'lucide/x'] },
    { name: 'Busy icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / muxui-button__icon [?]' },
    { name: 'Primary action', type: 'TEXT' },
    { name: 'Secondary action', type: 'TEXT' },
  ]);
  // Foundations helpers and Lucide icons are referenced by page and name, never by id. Helpers sharing a
  // name are numbered by content (identical ones share a number); a swap default without a bound instance
  // to name the helper is `[?]`. Paths are arrays, since layer names may contain `/`.
  assert.deepEqual(button.instances, [
    { path: ['Icon / muxui-button__icon'], of: 'foundations/Icon / muxui-button__icon [2]' },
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
  // Per-page export files reduce to the same snapshot as one file.
  const [first, ...rest] = sample.components;
  assert.deepEqual(reduceLibraryExport([{ components: [first] }, { components: rest.toReversed() }], pages), snapshot);
  assert.throws(() => reduceLibraryExport(sample, { Button: 'button' }), /Tabs: no catalog family/u);
});

test('the snapshot keeps no sample text, ids, keys or file key', () => {
  const snapshot = reduceLibraryExport(sample, pages);
  assert.deepEqual(privacyProblems(snapshot), []);
  const text = JSON.stringify(snapshot);
  const textLayerNames = sample.components.flatMap((entry) => [...entry.propertyReferences, ...(entry.boundVariables.layers ?? [])].filter(({ node }) => node === 'TEXT').map(({ path }) => path.at(-1)));
  assert.deepEqual([...new Set(textLayerNames)].sort(), ['Card 4242 4242 4242 4242', 'Sample Person', 'Sample action']);
  for (const leak of [...textLayerNames, sample.fileKey, sample.fileName, 'Sample description']) assert.ok(!text.includes(leak), leak);
  // The check itself catches a leaked text layer name and an id.
  assert.deepEqual(privacyProblems({ layers: [{ path: ['Body', 'Sample Person'], node: 'TEXT' }, { path: ['I10:2;3:4'], node: 'FRAME' }], 'Label#1:50': {} }), [
    'snapshot.layers[0]: TEXT layer path ["Body","Sample Person"]',
    'snapshot.layers[1].path[0]: node id in I10:2;3:4',
    'snapshot key: node id in Label#1:50',
  ]);
});

const snapshot = await readJson('library-structure.json').catch((error) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
});

test('the checked-in library snapshot is public-safe and names catalog families', { skip: snapshot ? false : 'no library snapshot yet' }, async () => {
  assert.deepEqual(privacyProblems(snapshot), []);
  const families = new Set(Object.values(await catalogPageFamilies()));
  assert.deepEqual(Object.keys(snapshot.families).filter((family) => !families.has(family)), []);
});

test('library pages map to catalog families by record name', async () => {
  const pageFamilies = await catalogPageFamilies();
  assert.deepEqual([pageFamilies.TagGroup, pageFamilies.TextField, pageFamilies.Button], ['tag-group', 'text-field', 'button']);
});
