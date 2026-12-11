// The committed declaration reference, packages/react/reference/ (Decision 0031 typed rendering), promise 5 under
// TypeScript 6 and its classic API: the compiler agrees with what it says. The other promises are in
// declaration-reference.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { consumerTsc } from './support/declaration-surface.mjs';
import { checkTypeParameters } from './support/reference-defaults.mjs';
import { declarations, files, manifest, testCompilerAgreement, typedEntries } from './support/reference-compiler.mjs';

// ---- 5. the compiler ------------------------------------------------------------------------------

testCompilerAgreement('TypeScript 6', consumerTsc());

// The probes instantiate a generic part at the model's own default, so a default that is valid but wrong passes
// them. The compiler is asked what the declaration says instead, and nothing from the model is passed as an argument.
test('the default and constraint of every type parameter are the declaration\'s own, as the compiler reads them', () => {
  const { checked, failures } = checkTypeParameters({ files, entries: typedEntries, declarations, manifest });
  assert.deepEqual(failures, []);
  assert.equal(checked, 12, 'six generic parts, each with a default and a constraint to compare');
});
