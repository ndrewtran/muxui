// The committed declaration reference, packages/react/reference/ (Decision 0031 typed rendering), promise 5 under
// TypeScript 6 and its classic API: the compiler agrees with what it says. The other promises are in
// declaration-reference.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { consumerTsc } from './support/declaration-surface.mjs';
import { realInputs } from './support/reference-inputs.mjs';
import { loadReference } from './support/reference-catalog.mjs';
import { checkTypeParameters } from './support/reference-defaults.mjs';
import { WITNESSES, buildProbe, runProbe } from './support/reference-probes.mjs';

const { declarations, manifest } = realInputs();
const { inventory, files } = loadReference();

// ---- 5. the compiler ------------------------------------------------------------------------------

const typedEntries = inventory.entries.filter(({ untyped }) => !untyped).map(({ key }) => key);

const CONFIGURATIONS = [
  ['TypeScript 6', consumerTsc(), false],
  ['TypeScript 6', consumerTsc(), true],
];

let fullProbe;
const probeOfEverything = () => (fullProbe ??= buildProbe({ files, entries: typedEntries }));

for (const [compiler, tsc, exact] of CONFIGURATIONS) {
  test(`the compiler agrees with the reference and with the hand-written witnesses: ${compiler}, exactOptionalPropertyTypes ${exact ? 'on' : 'off'}`, () => {
    const probe = probeOfEverything();
    assert.ok(probe.probes.length > 9000, `${probe.probes.length} probes`);
    assert.equal(probe.probes.filter(({ id }) => id.startsWith('witness ')).length, WITNESSES.length + 1);
    assert.deepEqual(runProbe({ probe, tsc, exactOptionalPropertyTypes: exact, declarations, manifest }), []);
  });
}

// The probes instantiate a generic part at the model's own default, so a default that is valid but wrong passes
// them. The compiler is asked what the declaration says instead, and nothing from the model is passed as an argument.
test('the default and constraint of every type parameter are the declaration\'s own, as the compiler reads them', () => {
  const { checked, failures } = checkTypeParameters({ files, entries: typedEntries, declarations, manifest });
  assert.deepEqual(failures, []);
  assert.equal(checked, 12, 'six generic parts, each with a default and a constraint to compare');
});
