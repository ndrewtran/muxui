// The committed declaration reference, packages/react/reference/ (Decision 0031 typed rendering), promise 5 under
// TypeScript 7: the compiler agrees with what it says. The other promises are in declaration-reference.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { typeScript7Tsc } from './support/declaration-surface.mjs';
import { checkTypeParameters } from './support/reference-defaults.mjs';
import { PROBE_HEADER, runProbe } from './support/reference-probes.mjs';
import { declarations, files, manifest, testCompilerAgreement, typedEntries } from './support/reference-compiler.mjs';

// ---- 5. the compiler ------------------------------------------------------------------------------

testCompilerAgreement('TypeScript 7', typeScript7Tsc());

// The probes' own vocabulary, read off known shapes (the shipped model has no readonly member to show it on).
test('the probe vocabulary tells optional, required, never, readonly and an any apart', () => {
  const claims = [
    ["type S0 = { readonly a: 1; b?: 2; c: never; d?: never; e?: undefined };", 'ok'],
    ["type S1 = Assert<Mut<Sig<S0, 'a'>, 'required/live/readonly'>>;", 'ok'],
    ["type S2 = Assert<Mut<Sig<S0, 'b'>, 'optional/live'>>;", 'ok'],
    ["type S3 = Assert<Mut<Sig<S0, 'c'>, 'required/never'>>;", 'ok'],
    ["type S4 = Assert<Mut<Sig<S0, 'd'>, 'optional/never'>>;", 'ok'],
    ["type S5 = Assert<Mut<Sig<S0, 'e'>, 'optional/never'>>;", 'ok'],
    ["type S6 = Assert<Mut<Sig<S0, 'f'>, 'absent'>>;", 'ok'],
    ["type S7 = Assert<Mut<Sig<S0, 'a'>, 'required/live'>>;", 'error'],
    ["type S8 = Assert<Mut<Ty<any>, string>>;", 'error'],
    ["type S9 = Assert<Mut<Ty<string[]>, readonly string[]>>;", 'error'],
  ];
  const source = `${[...PROBE_HEADER, ...claims.map(([line]) => line)].join('\n')}\n`;
  const first = PROBE_HEADER.length;
  const probe = { source, probes: claims.slice(1).map(([, expect], at) => ({ id: claims[at + 1][0], line: first + at + 2, expect })) };
  for (const exact of [false, true]) assert.deepEqual(runProbe({ probe, tsc: typeScript7Tsc(), exactOptionalPropertyTypes: exact, declarations, manifest }), []);
});

// The probes instantiate a generic part at the model's own default, so a default that is valid but wrong passes
// them. The compiler is asked what the declaration says instead (reference-defaults reads it with the classic API),
// and nothing from the model is passed as an argument.
test('the default and constraint of every type parameter are the declaration\'s own, as the compiler reads them', () => {
  const { checked, failures } = checkTypeParameters({ files, entries: typedEntries, declarations, manifest });
  assert.deepEqual(failures, []);
  assert.equal(checked, 14, 'seven generic parts, each with a default and a constraint to compare');
});
