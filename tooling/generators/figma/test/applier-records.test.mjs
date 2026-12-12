import assert from 'node:assert/strict';
import test from 'node:test';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { APPLIER_JOBS, applierCode } from '../src/applier.mjs';
import { planComponentBatches } from '../src/batches.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { applyAll, createFakeFigma, SANDBOX_FILE_KEY, seededSpec, tokenExport } from './fake-figma.mjs';

const BUDGET_BYTES = 40_000;
const { source } = await loadTokenSource();
const resolvedSets = [];
for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
const spec = seededSpec(resolvedSets, source);
const plan = planComponentBatches(spec, { exported: tokenExport(source), fileKey: SANDBOX_FILE_KEY });

test('every script for the records fits the budget and uses only syntax the plugin sandbox runs', () => {
  assert.deepEqual(spec.families.map(({ family }) => family), resolvedSets.map(({ key }) => key));
  const oversized = plan.filter(({ bytes }) => bytes > BUDGET_BYTES).map(({ batch, bytes }) => `${batch}: ${bytes}`);
  assert.deepEqual(oversized, []);
  assert.deepEqual([...new Set(plan.map(({ job }) => job))], ['glyphs', 'variants+properties', 'variants', 'layout', 'preview']);
  for (const job of Object.keys(APPLIER_JOBS)) assert.doesNotMatch(applierCode(job), /\?\.|\?\?|\.\.\.|=>/u, job);
});

test('the records apply in the fake Figma without errors and rerun unchanged', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const first = await applyAll(figma, plan);
  assert.deepEqual([first.errors, first.orphans], [[], []]);
  const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
  assert.deepEqual(page.children.filter(({ name }) => !name.startsWith('.Generated/')).map(({ name }) => name), []);
  const sets = page.children.filter(({ type }) => type === 'COMPONENT_SET');
  // Every set is built once; the applier builds the sets a set instances first (Button before Banner), so not in spec order.
  // A set without variant properties is a standalone component (PreviewTrigger).
  const byName = (rows) => [...rows].sort(([left], [right]) => (left < right ? -1 : 1));
  assert.deepEqual(byName(sets.map(({ name, children }) => [name, children.length])), byName(spec.families.filter(({ properties }) => properties.length).map(({ name, variants }) => [`.Generated/${name}`, variants.length])));
  const standalone = page.children.filter(({ type, name }) => type === 'COMPONENT' && !name.startsWith('.Generated/Lucide/')).map(({ name }) => name);
  assert.deepEqual(standalone, spec.families.filter(({ properties }) => !properties.length).map(({ name }) => `.Generated/${name}`));
  const position = new Map(sets.map((set, index) => [set, index]));
  const dependencies = sets.flatMap((set, index) => set.findAll(({ type }) => type === 'INSTANCE')
    .map((instance) => instance.mainComponent.parent)
    .filter((target) => position.has(target) && target !== set)
    .map((target) => [set.name, target.name, position.get(target) < index]));
  assert.ok(dependencies.length > 0);
  assert.deepEqual(dependencies.filter(([, , before]) => !before), []);
  const writes = state.writes;
  const second = await applyAll(figma, plan);
  assert.deepEqual([second.created, second.updated, second.updatedIds, second.errors, second.orphans, state.writes], [0, 0, [], [], [], writes]);
});
