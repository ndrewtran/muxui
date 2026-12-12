// ci-shards: 8
import assert from 'node:assert/strict';
import test from 'node:test';
import { anatomies } from '../src/anatomy/index.mjs';
import { instanceOf, loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { APPLIER_JOBS, applierCode } from '../src/applier.mjs';
import { COMPONENT_BATCH_BUDGET_BYTES, planComponentBatches } from '../src/batches.mjs';
import { shardItems } from '../src/library-values.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { applyAll, createFakeFigma, SANDBOX_FILE_KEY, seededSpec, tokenExport } from './fake-figma.mjs';

const { source } = await loadTokenSource();
const allSets = [];
for (const anatomy of anatomies) allSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));

// A shard (MUXUI_TEST_SHARD) applies its families' sets and every set they instance, which the plan needs first.
const byOf = new Map(allSets.map((resolved) => [`${resolved.family}/${resolved.name}`, resolved]));
const targets = (resolved) => [
  ...resolved.anatomy.parts.filter(({ node }) => node === 'INSTANCE').flatMap((part) => resolved.variants.map((variant) => instanceOf(part, variant))),
  ...(resolved.anatomy.properties ?? []).flatMap(({ default: fallback, preferred = [] }) => [typeof fallback === 'string' ? fallback : fallback?.instanceOf, ...preferred]),
].filter((of) => byOf.has(of)).map((of) => byOf.get(of));
const chosen = new Set(shardItems([...new Set(anatomies.map(({ family }) => family))], process.env.MUXUI_TEST_SHARD));
const included = new Set();
const include = (resolved) => {
  if (included.has(resolved)) return;
  included.add(resolved);
  targets(resolved).forEach(include);
};
allSets.filter(({ family }) => chosen.has(family)).forEach(include);
const resolvedSets = allSets.filter((resolved) => included.has(resolved));
const spec = seededSpec(resolvedSets, source);
const plan = planComponentBatches(spec, { exported: tokenExport(source), fileKey: SANDBOX_FILE_KEY });

test('every script for the records fits the budget and uses only syntax the plugin sandbox runs', () => {
  assert.deepEqual(spec.families.map(({ family }) => family), resolvedSets.map(({ key }) => key));
  const oversized = plan.filter(({ bytes }) => bytes > COMPONENT_BATCH_BUDGET_BYTES).map(({ batch, bytes }) => `${batch}: ${bytes}`);
  assert.deepEqual(oversized, []);
  assert.deepEqual([...new Set(plan.map(({ job }) => job))].filter((job) => !['glyphs', 'variants+properties', 'variants', 'layout', 'preview'].includes(job)), []);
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
  assert.deepEqual(standalone.sort(), spec.families.filter(({ properties }) => !properties.length).map(({ name }) => `.Generated/${name}`).sort());
  const position = new Map(sets.map((set, index) => [set, index]));
  const dependencies = sets.flatMap((set, index) => set.findAll(({ type }) => type === 'INSTANCE')
    .map((instance) => instance.mainComponent.parent)
    .filter((target) => position.has(target) && target !== set)
    .map((target) => [set.name, target.name, position.get(target) < index]));
  // Not vacuous: a shard whose sets instance other sets has instances to check.
  assert.equal(dependencies.length > 0, resolvedSets.some((resolved) => targets(resolved).some((target) => target !== resolved)));
  assert.deepEqual(dependencies.filter(([, , before]) => !before), []);
  const writes = state.writes;
  const second = await applyAll(figma, plan);
  assert.deepEqual([second.created, second.updated, second.updatedIds, second.errors, second.orphans, state.writes], [0, 0, [], [], [], writes]);
});
