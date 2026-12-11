import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { anatomies } from '../src/anatomy/index.mjs';
import { loadAnatomySources, partPresent, resolveAnatomy } from '../src/anatomy.mjs';
import { LIBRARY_EXCEPTIONS, isValueField } from '../src/library-exceptions/index.mjs';
import { applyExceptions } from '../src/library-snapshot.mjs';
import { compareValues, valuesFromSpec } from '../src/library-values.mjs';
import { DEFAULT_MODE, loadTokenSource, measureFamilies } from '../src/measure.mjs';
import { compileComponentSpec } from '../src/spec.mjs';

// Flip to true once the records draw the library: a family with a record then fails on any value difference.
const VALUE_PARITY_ENFORCED = false;

const snapshot = JSON.parse(await readFile(new URL('fixtures/library-structure.json', import.meta.url), 'utf8'));

// Opt-in like measure-browser.test.mjs: runs only when MUXUI_CHROME_EXECUTABLE is set.
// Each set's default variant alone: other variants keep the mode audit and binding coverage.
test('the generator draws the library\'s default variants', { skip: !process.env.MUXUI_CHROME_EXECUTABLE, timeout: 110_000 }, async (t) => {
  const sets = [];
  for (const anatomy of anatomies) {
    for (const resolved of resolveAnatomy(anatomy, await loadAnatomySources(anatomy))) {
      const variant = resolved.defaultVariant;
      // A TEXT property whose part the default variant does not draw has no measured default text here.
      const properties = (resolved.anatomy.properties ?? []).filter(({ type, part }) => type !== 'TEXT' || partPresent(resolved.anatomy.parts.find(({ id }) => id === part), variant));
      sets.push({ ...resolved, anatomy: { ...resolved.anatomy, properties, preview: [] }, variants: [variant] });
    }
  }
  // Figma's default modes only: whether other modes agree is the mode audit's question.
  const measurements = await measureFamilies(sets, { isolate: true, modes: [DEFAULT_MODE] });
  const { source } = await loadTokenSource();
  const exported = compileFigmaExport({ source });
  const failures = new Map();
  const plan = { families: {} };
  for (const [index, set] of sets.entries()) {
    try {
      if (measurements[index].error) throw new Error(measurements[index].error);
      const spec = compileComponentSpec({ resolvedSets: [set], measurements: [measurements[index]], source, exported });
      for (const [family, values] of Object.entries(valuesFromSpec({ resolvedSets: [set], spec, measurements: [measurements[index]], exported }).families)) (plan.families[family] ??= []).push(...values);
    } catch (error) {
      failures.set(set.family, [...(failures.get(set.family) ?? []), `${set.key}: ${error.message}`]);
    }
  }
  const { remaining, unused } = applyExceptions(compareValues(plan, snapshot), LIBRARY_EXCEPTIONS.filter(({ field }) => isValueField(field)));
  assert.deepEqual(unused, []);
  for (const family of [...new Set(sets.map(({ family }) => family))].sort()) {
    // A record whose default variant cannot be measured or compiled fails whatever the flag.
    await t.test(`${family}: default variants measure`, () => assert.deepEqual(failures.get(family) ?? [], []));
    const gaps = remaining.filter((difference) => difference.family === family);
    await t.test(`${family}: ${gaps.length} value differences`, { todo: !VALUE_PARITY_ENFORCED && gaps.length > 0 }, () => assert.deepEqual(gaps, []));
  }
});
