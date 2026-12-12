import assert from 'node:assert/strict';
import test from 'node:test';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { COMPONENT_BATCH_BUDGET_BYTES, closingScriptBytes } from '../src/batches.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { SANDBOX_FILE_KEY, seededSpec, tokenExport } from './fake-figma.mjs';

// A script past this share of the budget is named in the test's output before it reaches the limit.
const WARN_SHARE = 0.9;

// The layout and preview scripts cover every record at once and cannot split, so a shard of the records never sees them.
test('the full plan\'s layout and preview scripts fit the budget', async (t) => {
  const { source } = await loadTokenSource();
  const resolvedSets = [];
  for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const bytes = closingScriptBytes(seededSpec(resolvedSets, source), { exported: tokenExport(source), fileKey: SANDBOX_FILE_KEY });
  for (const [script, size] of Object.entries(bytes)) {
    t.diagnostic(`${size > COMPONENT_BATCH_BUDGET_BYTES * WARN_SHARE ? 'WARNING: near the budget: ' : ''}${script} ${size} of ${COMPONENT_BATCH_BUDGET_BYTES} bytes`);
  }
  assert.deepEqual(Object.entries(bytes).filter(([, size]) => size > COMPONENT_BATCH_BUDGET_BYTES), [], JSON.stringify(bytes));
});
