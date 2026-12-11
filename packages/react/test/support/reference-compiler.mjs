// Promise 5 of the committed declaration reference, the compiler agrees with what it says, set up once for the
// TypeScript 6 and TypeScript 7 test files so the two cannot drift apart.
import assert from 'node:assert/strict';
import test from 'node:test';
import { realInputs } from './reference-inputs.mjs';
import { loadReference } from './reference-catalog.mjs';
import { WITNESSES, buildProbe, runProbe } from './reference-probes.mjs';

export const { declarations, manifest } = realInputs();
export const { inventory, files } = loadReference();

export const typedEntries = inventory.entries.filter(({ untyped }) => !untyped).map(({ key }) => key);

let fullProbe;
const probeOfEverything = () => (fullProbe ??= buildProbe({ files, entries: typedEntries }));

/** Registers the agreement test for `compiler` (its `tsc` script), with exactOptionalPropertyTypes off and then on. */
export function testCompilerAgreement(compiler, tsc) {
  for (const exact of [false, true]) {
    test(`the compiler agrees with the reference and with the hand-written witnesses: ${compiler}, exactOptionalPropertyTypes ${exact ? 'on' : 'off'}`, () => {
      const probe = probeOfEverything();
      assert.ok(probe.probes.length > 9000, `${probe.probes.length} probes`);
      assert.equal(probe.probes.filter(({ id }) => id.startsWith('witness ')).length, WITNESSES.length + 1);
      assert.deepEqual(runProbe({ probe, tsc, exactOptionalPropertyTypes: exact, declarations, manifest }), []);
    });
  }
}
