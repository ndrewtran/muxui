import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { LIBRARY_EXCEPTIONS, isValueField } from '../src/library-exceptions/index.mjs';
import { applyExceptions } from '../src/library-snapshot.mjs';
import { compareValues, defaultVariantValues } from '../src/library-values.mjs';

// Flip to true once the records draw the library: a family with a record then fails on any value difference.
const VALUE_PARITY_ENFORCED = false;

const snapshot = JSON.parse(await readFile(new URL('fixtures/library-structure.json', import.meta.url), 'utf8'));

// Opt-in like measure-browser.test.mjs: runs only when MUXUI_CHROME_EXECUTABLE is set.
// Each set's default variant alone: other variants keep the mode audit and binding coverage.
test('the generator draws the library\'s default variants', { skip: !process.env.MUXUI_CHROME_EXECUTABLE, timeout: 110_000 }, async (t) => {
  const resolvedSets = [];
  for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const { plan, failures } = await defaultVariantValues(resolvedSets);
  const { remaining, unused } = applyExceptions(compareValues(plan, snapshot), LIBRARY_EXCEPTIONS.filter(({ field }) => isValueField(field)));
  assert.deepEqual(unused, []);
  for (const family of [...new Set(resolvedSets.map(({ family }) => family))].sort()) {
    // A record whose default variant cannot be measured or compiled fails whatever the flag.
    await t.test(`${family}: default variants measure`, () => assert.deepEqual(failures[family] ?? [], []));
    const gaps = remaining.filter((difference) => difference.family === family);
    await t.test(`${family}: ${gaps.length} value differences`, { todo: !VALUE_PARITY_ENFORCED && gaps.length > 0 }, () => assert.deepEqual(gaps, []));
  }
});
