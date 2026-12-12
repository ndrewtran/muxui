// ci-shards: 6
import assert from 'node:assert/strict';
import test from 'node:test';
import { VALUE_PARITY_ENFORCED, groupValueParity } from '../src/library-values.mjs';

// Opt-in like measure-browser.test.mjs: runs only when MUXUI_CHROME_EXECUTABLE is set.
// The simple-controls group's records (a shard of its families under MUXUI_TEST_SHARD), each set's default variant and its capped sample in every mode;
// a family that cannot be measured fails whatever the flag.
test('the generator draws the library\'s default variants: simple-controls', { skip: !process.env.MUXUI_CHROME_EXECUTABLE, timeout: 110_000 }, async (t) => {
  const { families, orphaned } = await groupValueParity('simple-controls', { shard: process.env.MUXUI_TEST_SHARD });
  await t.test('every value exception names a family with a record', () => assert.deepEqual(orphaned, []));
  for (const [family, { failures, remaining, unused }] of Object.entries(families)) {
    await t.test(`${family}: default variants are compared, and every exception excuses a difference`, () => {
      assert.deepEqual(failures, []);
      assert.deepEqual(unused, []);
    });
    await t.test(`${family}: ${remaining.length} value differences`, { todo: !VALUE_PARITY_ENFORCED && remaining.length > 0 }, () => assert.deepEqual(remaining, []));
  }
});
