import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { LIBRARY_EXCEPTIONS, exceptionProblems } from '../src/library-exceptions.mjs';
import { applyExceptions, compareStructure, reduceLibraryExport, structureFromSets } from '../src/library-snapshot.mjs';
import { catalogRecord, reactTypes, syntheticAnatomy } from './support.mjs';

// Flip to true once the records describe the library: a family with a record then fails on any difference.
const PARITY_ENFORCED = false;

const readJson = async (name) => JSON.parse(await readFile(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const sample = await readJson('library-export-sample.json');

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
  assert.deepEqual(plan.families.button[0].instances, [{ path: 'plus', of: 'lucide/plus' }]);
  const differences = compareStructure(plan, snapshot);
  assert.deepEqual(differences.map(({ family, set, field }) => `${family} ${set} ${field}`), [
    'button Button variantCount',
    'button Button instances',
    'button Button modes',
    'button Button propertyReferences',
    'button Button componentProperty:Show leading icon',
    'button Button componentProperty:Leading content',
    'button Button componentProperty:Icon',
  ]);
  assert.deepEqual([differences[0].library, differences[0].generator], [3, 4]);
  // TEXT layers are named by index on both sides, so only the slot and swap references differ.
  assert.deepEqual(differences[3].generator, [
    { path: 'plus', node: 'INSTANCE', references: { visible: 'Show leading icon' } },
    { path: 'text[0]', node: 'TEXT', references: { characters: 'Label' } },
  ]);
  assert.deepEqual(differences[4], { family: 'button', set: 'Button', field: 'componentProperty:Show leading icon', library: { name: 'Show leading icon', type: 'BOOLEAN', default: false }, generator: { name: 'Show leading icon', type: 'BOOLEAN', default: true } });
  // Families without a record are compared only when asked: every library set is then missing, a repeated name once per occurrence.
  assert.deepEqual(compareStructure(plan, snapshot, { families: ['tabs'] }).map(({ set, field, library, generator }) => [set, field, library, generator]), [
    ['.Tabs overflow arrow', 'set', '.Tabs overflow arrow', null],
    ['Structural icon / close', 'set', 'Structural icon / close', null],
    ['Structural icon / close [2]', 'set', 'Structural icon / close [2]', null],
    ['Tabs', 'set', 'Tabs', null],
  ]);
  const exceptions = [
    { family: 'button', field: 'modes', reason: 'Icon colour modes wait for the icon slot work.', issue: 534 },
    { family: 'button', set: 'Other', field: 'instances', reason: 'Names a set the comparison never reports.', issue: 534 },
  ];
  const { remaining, unused } = applyExceptions(differences, exceptions);
  assert.equal(remaining.length, 6);
  assert.deepEqual(unused, [exceptions[1]]);
  assert.deepEqual(exceptionProblems([...exceptions, { family: 'Button', field: 'colour', reason: 'short', issue: 0 }]), [
    'exception 2 (Button colour): family must be a catalog slug',
    'exception 2 (Button colour): field colour is not a compared field',
    'exception 2 (Button colour): reason must say why the difference stands',
    'exception 2 (Button colour): issue must be the follow-up GitHub issue number',
  ]);
});

const snapshot = await readJson('library-structure.json').catch((error) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
});

test('the generator plans the library structure snapshot', { skip: snapshot ? false : 'no library snapshot yet (test/fixtures/library-structure.json)' }, async (t) => {
  assert.deepEqual(exceptionProblems(LIBRARY_EXCEPTIONS), []);
  const resolvedSets = [];
  for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const plan = structureFromSets(resolvedSets);
  const families = [...new Set([...Object.keys(snapshot.families), ...Object.keys(plan.families)])].sort();
  const { remaining, unused } = applyExceptions(compareStructure(plan, snapshot, { families }), LIBRARY_EXCEPTIONS);
  assert.deepEqual(unused, []);
  for (const family of families) {
    const gaps = remaining.filter((difference) => difference.family === family);
    const pending = !PARITY_ENFORCED || !plan.families[family];
    await t.test(`${family}: ${gaps.length} differences`, { todo: pending && gaps.length > 0 }, () => assert.deepEqual(gaps, []));
  }
});
