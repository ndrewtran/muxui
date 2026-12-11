import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { reactCompatibility } from '../generated/index.mjs';
import { ASSISTIVE_TECHNOLOGY } from '../src/assistive-technology.mjs';
import { carriesUpstreamPropName, compatibilityUpstream } from '../src/r1-contracts.mjs';
import { runChild } from './support/child-process.mjs';
import { generatedDeclarations } from './support/declarations.mjs';
import { exactLockedProblems, readLockfile } from './support/locked-dependencies.mjs';

const packageRoot = resolve(import.meta.dirname, '..');
const repositoryRoot = resolve(packageRoot, '../..');
const generatedJson = async (name) => JSON.parse(
  (await readFile(resolve(packageRoot, `generated/${name}`), 'utf8'))
    .replace(/^\/\/ @generated-from:.*\n\/\/ @generated-content-sha256:.*\n/u, ''),
);
const readJson = async (path) => JSON.parse(await readFile(resolve(repositoryRoot, path), 'utf8'));

test('package has an exact standalone React Aria substrate identity', async () => {
  assert.equal(reactCompatibility.package, '@muxui/react');
  assert.equal(reactCompatibility.upstream.package, 'react-aria-components');
  const manifest = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.private, true);
  // The declared upstream identity is the exact, locked dependency.
  assert.equal(reactCompatibility.upstream.version, manifest.dependencies['react-aria-components']);
  const substrate = { dependencies: { 'react-aria-components': manifest.dependencies['react-aria-components'] } };
  assert.deepEqual(exactLockedProblems(await readLockfile(), 'packages/react', substrate), []);
});

test('the declared upstream follows the pin and keeps the retained commit only for the retained version', async () => {
  const manifest = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
  const pin = manifest.dependencies['react-aria-components'];
  const { upstream: retained } = JSON.parse(await readFile(
    resolve(packageRoot, '../../catalog/react-r1-0/react-aria-1.20.0-family-evaluation.snapshot.json'),
    'utf8',
  ));
  assert.deepEqual(reactCompatibility.upstream, compatibilityUpstream({ pin, retained }));

  // The generator derives the version; it keeps no dependency version of its own to go stale.
  assert.doesNotMatch(await readFile(resolve(packageRoot, 'src/generate.mjs'), 'utf8'), /React Aria Components \d|react-aria-components['"][^\n]*\d+\.\d+\.\d+/u);

  // An in-memory upgrade declares the new version without the old version's commit.
  const upgraded = pin.replace(/^(\d+)\.(\d+)/u, (_, major, minor) => `${major}.${Number(minor) + 1}`);
  assert.notEqual(upgraded, pin);
  assert.deepEqual(compatibilityUpstream({ pin: upgraded, retained }), { package: 'react-aria-components', version: upgraded });
  assert.equal(compatibilityUpstream({ pin: retained.version, retained }).gitHead, retained.commit);
});

test('a binding may not list an upstream is* prop name in its root block or in any part\'s', () => {
  const part = (props) => ({ member: 'Item', props, events: [], defaults: {}, propDetails: {}, eventDetails: {}, types: {} });
  assert.equal(carriesUpstreamPropName({ props: ['disabled', 'items'] }), false);
  assert.equal(carriesUpstreamPropName({ props: ['disabled'], partApis: { item: part(['id', 'disabled']) } }), false);
  assert.equal(carriesUpstreamPropName({ props: ['isDisabled'] }), true);
  // The same name in a part is the same drift, wherever the part sits among the others.
  assert.equal(carriesUpstreamPropName({ props: ['disabled'], partApis: { section: part(['title']), item: part(['id', 'isDisabled']) } }), true);
  // A lower-case is prefix is an ordinary word, not the upstream form.
  assert.equal(carriesUpstreamPropName({ props: ['island'], partApis: { item: part(['issue']) } }), false);
});

test('direct publication fails closed while the package is private', () => {
  const result = runChild(process.execPath, ['src/publish-guard.mjs'], {
    cwd: packageRoot,
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /MUXUI_REACT_R15_PUBLISH_FORBIDDEN/u);
});

test('generated public types do not expose substrate APIs', async () => {
  // Every shipped declaration: a module that ships beside the index is a consumer's to read as well.
  const declarations = generatedDeclarations();
  const { 'index.d.ts': types, 'button.d.ts': buttonTypes, 'fields.d.ts': fieldTypes, 'overlays.d.ts': overlayTypes } = declarations;
  for (const [file, text] of Object.entries(declarations)) {
    assert.doesNotMatch(text, /react-aria-components|react-stately|@internationalized\/date|isPending|isDisabled|isSelected|isExpanded|onPress/u, file);
  }
  assert.match(types, /^export type \{ ButtonActivationEvent, ButtonPointerType, ButtonProps \} from '\.\/button\.js';$/mu);
  assert.match(types, /^export \{ Button \} from '\.\/button\.js';$/mu);
  assert.match(buttonTypes, /export (?:interface|type) ButtonProps/u);
  assert.match(types, /^export type \{ DialogProps,[^}]* \} from '\.\/overlays\.js';$/mu);
  assert.match(overlayTypes, /export (?:interface|type) DialogProps/u);
  assert.match(types, /^export type \{ AutocompleteItem,[^}]* \} from '\.\/fields\.js';$/mu);
  assert.match(fieldTypes, /export (?:interface|type) TextFieldProps/u);
  assert.match(types, /^export type \{ MuxUIColorChannel, MuxUIColorSpace, MuxUIColorValue \} from '\.\/color-context\.js';$/mu);
});

test('the published records claim no stable or assistive-technology support, list what is unverified, and carry no release process', async () => {
  const manifest = await readJson('packages/react/package.json');
  const release = await generatedJson('release.json');
  const closure = await generatedJson('r1-5-closure.json');
  const contract = await generatedJson('r1-6-contract.json');
  const descriptor = await generatedJson('descriptor.json');
  assert.equal(manifest.private, true);
  assert.equal(release.packagePrivate, true);
  assert.equal(reactCompatibility.compatibilityProfile.runtimeProfile, 'web.react');
  assert.equal(reactCompatibility.compatibilityProfile.status, 'representative-baseline');
  assert.ok(reactCompatibility.compatibilityProfile.notClaimed.includes('assistive technology'));
  for (const record of [reactCompatibility, closure, descriptor]) assert.equal(record.support, 'unproved; every export is experimental');

  assert.deepEqual(release.assistiveTechnology, JSON.parse(JSON.stringify(ASSISTIVE_TECHNOLOGY)));
  assert.equal(release.assistiveTechnology.claim, 'none');
  assert.deepEqual(reactCompatibility.compatibilityProfile.assistiveTechnology, release.assistiveTechnology);
  // Every family named as unverified is one the package exports.
  const exported = new Set(closure.families.map((family) => family.export.name));
  for (const { check, families = [] } of release.assistiveTechnology.unverified) {
    for (const name of families) assert.ok(exported.has(name), `${check}: ${name}`);
  }

  // Release process state stays out of the package: no publication, evidence, authorization, or rollback record.
  for (const [name, record] of [['release.json', release], ['r1-5-closure.json', closure], ['r1-6-contract.json', contract], ['compatibility.mjs', reactCompatibility]]) {
    for (const key of ['evidence', 'publication', 'publicationPreparation', 'rollback']) assert.equal(key in record, false, `${name} ${key}`);
    assert.doesNotMatch(JSON.stringify(record), /E-R1|decision:00|authoriz|S1\.0|tests\/evidence/u, name);
  }
  for (const family of closure.families) assert.equal('evidence' in family, false, family.family);
});
