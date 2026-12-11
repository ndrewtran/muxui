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

test('every script for the six records fits the budget and uses only syntax the plugin sandbox runs', () => {
  assert.deepEqual(spec.families.map(({ family }) => family), ['button', 'checkbox', 'switch', 'tabs', 'tag-group', 'text-field']);
  const oversized = plan.filter(({ bytes }) => bytes > BUDGET_BYTES).map(({ batch, bytes }) => `${batch}: ${bytes}`);
  assert.deepEqual(oversized, []);
  assert.deepEqual([...new Set(plan.map(({ job }) => job))], ['glyphs', 'variants+properties', 'variants', 'layout', 'preview']);
  for (const job of Object.keys(APPLIER_JOBS)) assert.doesNotMatch(applierCode(job), /\?\.|\?\?|\.\.\.|=>/u, job);
});

test('the six records apply in the fake Figma without errors and rerun unchanged', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const first = await applyAll(figma, plan);
  assert.deepEqual([first.errors, first.orphans], [[], []]);
  const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
  assert.deepEqual(page.children.filter(({ name }) => !name.startsWith('.Generated/')).map(({ name }) => name), []);
  const sets = page.children.filter(({ type }) => type === 'COMPONENT_SET');
  assert.deepEqual(sets.map(({ name, children }) => [name, children.length]), spec.families.map(({ name, variants }) => [`.Generated/${name}`, variants.length]));
  const writes = state.writes;
  const second = await applyAll(figma, plan);
  assert.deepEqual([second.created, second.updated, second.errors, second.orphans, state.writes], [0, 0, [], [], writes]);
});
