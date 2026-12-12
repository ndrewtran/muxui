import assert from 'node:assert/strict';
import test from 'node:test';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { closingScriptBytes } from '../src/batches.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { SANDBOX_FILE_KEY, seededSpec, tokenExport } from './fake-figma.mjs';

const BUDGET_BYTES = 40_000;

// The layout and preview scripts cover every record at once and cannot split, so a shard of the records never sees them.
test('the full plan\'s layout and preview scripts fit the budget', async () => {
  const { source } = await loadTokenSource();
  const resolvedSets = [];
  for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const bytes = closingScriptBytes(seededSpec(resolvedSets, source), { exported: tokenExport(source), fileKey: SANDBOX_FILE_KEY });
  assert.deepEqual(Object.entries(bytes).filter(([, size]) => size > BUDGET_BYTES), [], JSON.stringify(bytes));
});
