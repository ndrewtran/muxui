import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test, { after } from 'node:test';
import * as npm from '../src/npm-publication.mjs';
import { verifyCandidate, verifyDryRun } from '../src/release-lineage.mjs';
import { PORTFOLIO_MANIFEST_FILE, tarballFileName } from '../src/release-set.mjs';
import { createRegistry } from './registry-fake.mjs';
import {
  archiveOf, artifactsOf, commit, manifestOf, otherCommit, publishSet, readCommitted, tree, tupleFixture,
} from './release-tuple-fixture.mjs';

// The publish job of npm-publish.yml against an in-process registry (E-P2.1-06): no network, no registry mutation.
const scratch = mkdtempSync(join(tmpdir(), 'muxui-npm-publication-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const names = publishSet.packages.map(({ name }) => name);
const [schema, catalog, tooling, react] = names;
// The first portfolio release: the three new packages' rc.1 and @muxui/react's next number.
const first = { schema: '0.6.0-rc.1', catalog: '3.0.0-rc.1', tooling: '1.1.0-rc.1', react: '0.1.0-rc.5' };
const versionOf = { [schema]: first.schema, [catalog]: first.catalog, [tooling]: first.tooling, [react]: first.react };
// What the recovery plan says of a healthy package: what recovery read of it.
const readBack = 'read back with the candidate integrity, SLSA provenance metadata and the expected dist-tags';
// What the recovery plan says of an attempted package the registry does not show.
const unverifiedPlan = 'the publish may have landed and is not visible yet; stop for a decision, re-check the registry later, do not republish this version, and deprecate nothing until it is known';
const draftIntegrity = (character) => `sha512-${character.repeat(86)}==`;

// The temporary first-publish token of these runs; no test log may ever hold it.
const temporaryToken = 'npm_temporary_first_publish_token';

let sequence = 0;
/**
 * A candidate directory as the publish job downloads it (the set's tarballs and one portfolio manifest) with the
 * environment that names it. `revision` builds the whole release at another commit; `edit(files)` changes the tuple's
 * files before they are packed.
 */
function candidateOf({ versions = {}, revision = commit, edit } = {}) {
  const tuple = tupleFixture({ versions, commits: Object.fromEntries(names.map((name) => [name, revision])) });
  edit?.(tuple.files);
  const artifacts = artifactsOf(tuple, { revision });
  const manifest = manifestOf(artifacts, { source: { revision, tree } });
  const directory = join(scratch, `candidate-${sequence += 1}`);
  mkdirSync(directory);
  for (const [name, bytes] of artifacts) writeFileSync(join(directory, tarballFileName(name, tuple.versions[name])), bytes);
  writeFileSync(join(directory, PORTFOLIO_MANIFEST_FILE), JSON.stringify(manifest));
  // The tarball-sha512 input authorizes exactly the tarballs this release publishes: every package, for the first release.
  const integrity = manifest.packages.map((record) => record.integrity).join(',');
  const text = names.map((name) => `${name}=${tuple.versions[name]}`).join(',');
  return {
    directory, manifest, artifacts, integrity, text, tree, versions: new Map(names.map((name) => [name, tuple.versions[name]])),
    environment: { GITHUB_SHA: commit, CANDIDATE_DIR: directory, MUXUI_RELEASE_VERSIONS: text, EXPECTED_SHA512: integrity, RUNNER_TEMP: scratch, NPM_TOKEN: temporaryToken },
  };
}

// @muxui/react has its rc.1 to rc.4 history; the three new packages are absent.
const reactHistory = () => ({
  [react]: {
    versions: Object.fromEntries([1, 2, 3, 4].map((rc) => [`0.1.0-rc.${rc}`, draftIntegrity(String(rc))])),
    tags: { latest: '0.1.0-rc.1', next: '0.1.0-rc.4' },
  },
});

/**
 * One publish run's two jobs against `registry`: the prepare job's promotion checks, then the publish job.
 */
function publishRun({ registry, candidate = candidateOf(), github = dryRunGithub({}, candidate.environment.GITHUB_SHA), sha = candidate.environment.GITHUB_SHA, environment = {}, lines = [] }) {
  const io = { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish };
  const env = { ...candidate.environment, GITHUB_SHA: sha, ...environment };
  return {
    lines,
    run: async () => {
      // prepare: Verify dry run, Verify promoted candidate (needs: prepare, so a failure here ends the run before approval).
      await verifyDryRun({ repository, sha, dryRunId: '555', currentRunId: '777', github });
      verifyCandidate({ directory: candidate.directory, publishSet, versions: candidate.versions, expectedSha512: candidate.integrity, sha, tree: candidate.tree, readCommitted });
      // publish: Re-verify candidate, Publish the set in order.
      await npm.main('verify-candidate', env, io);
      await npm.main('publish-set', env, io);
    },
  };
}

const repository = 'ndrewtran/muxui';
const dryRunRun = (overrides, at = commit) => ({
  id: 555, path: '.github/workflows/npm-publish.yml', event: 'workflow_dispatch', head_branch: 'main', head_sha: at, status: 'completed',
  conclusion: 'success', run_attempt: 1, repository: { full_name: repository }, head_repository: { full_name: repository }, ...overrides,
});
// A scripted read-only GitHub client answering for dry run 555 at commit `at`.
const dryRunGithub = (overrides = {}, at = commit) => async (path) => {
  if (path.includes('/jobs')) return { jobs: [{ name: 'prepare', conclusion: 'success', steps: [{ name: 'Upload candidate', conclusion: 'success' }] }, { name: 'publish', conclusion: 'skipped' }] };
  if (path.includes('/artifacts')) {
    return { artifacts: [{ id: 9, name: 'npm-candidate', size_in_bytes: 4096, digest: `sha256:${'a'.repeat(64)}`, expired: false, workflow_run: { id: 555, head_sha: at } }] };
  }
  return dryRunRun(overrides, at);
};

test('every package has its own rc rule: a first publish is its rc.1, a later one the next number over next', () => {
  assert.deepEqual(npm.parseCandidate(catalog, '3.0.0-rc.3'), { channel: 'rc', base: '3.0.0', rc: 3, distTag: 'next' });
  for (const invalid of ['3.0.0-rc.0', '3.0.0-rc.01', '3.0.0-beta.1', ' 3.0.0-rc.2', '3.0.0-rc.2\n', '', undefined]) {
    assert.throws(() => npm.parseCandidate(catalog, invalid), /not an admitted candidate version for @muxui\/catalog/u, String(invalid));
  }
  // @muxui/react stays pinned to 0.1.0-rc.N (Roadmap R1 exit).
  assert.equal(npm.parseCandidate(react, '0.1.0-rc.5').rc, 5);
  assert.throws(() => npm.parseCandidate(react, '3.0.0-rc.1'), /not an admitted candidate version for @muxui\/react \(0\.1\.0-rc\.N/u);
  assert.equal(npm.fixForwardVersion('3.0.0-rc.1', catalog), '3.0.0-rc.2');
  assert.equal(npm.fixForwardVersion('0.1.0-rc.4'), '0.1.0-rc.5');

  const classify = (name, version, versionStatus, packument) => npm.classifyPreflight({ name, version, versionStatus, packument });
  const document = (tags, ...versions) => ({ 'dist-tags': tags, versions: Object.fromEntries(versions.map((version) => [version, {}])) });
  assert.deepEqual(classify(schema, '0.6.0-rc.1', 404, null), { kind: 'first', latest: '', next: '' });
  assert.throws(() => classify(schema, '0.6.0-rc.2', 404, null), /@muxui\/schema is absent, so only 0\.6\.0-rc\.1 can be a first publish/u);

  const published = document({ latest: '3.0.0-rc.1', next: '3.0.0-rc.2' }, '3.0.0-rc.1', '3.0.0-rc.2');
  assert.deepEqual(classify(catalog, '3.0.0-rc.3', 404, published), { kind: 'later', latest: '3.0.0-rc.1', next: '3.0.0-rc.2' });
  assert.throws(() => classify(catalog, '3.0.0-rc.4', 404, published), /must be the next release candidate after next \(rc\.N\+1\); next points at 3\.0\.0-rc\.2/u);
  // A strictly higher base version starts at its rc.1 (Decision 0035); the other candidates over the same history stop for a decision.
  assert.deepEqual(classify(catalog, '3.1.0-rc.1', 404, published), { kind: 'later', latest: '3.0.0-rc.1', next: '3.0.0-rc.2' });
  assert.deepEqual(classify(catalog, '4.0.0-rc.1', 404, published), { kind: 'later', latest: '3.0.0-rc.1', next: '3.0.0-rc.2' });
  assert.throws(() => classify(catalog, '3.1.0-rc.2', 404, published), /must be the next release candidate after next \(rc\.N\+1\); next points at 3\.0\.0-rc\.2/u);
  assert.throws(() => classify(catalog, '2.2.0-rc.1', 404, published), /must be the next release candidate/u);
  assert.throws(() => classify(catalog, '2.2.0-rc.2', 404, published), /must be the next release candidate/u);
  // The base compares numerically per part, not as text.
  const tens = document({ latest: '3.9.0-rc.1', next: '3.9.0-rc.1' }, '3.9.0-rc.1');
  assert.deepEqual(classify(catalog, '3.10.0-rc.1', 404, tens), { kind: 'later', latest: '3.9.0-rc.1', next: '3.9.0-rc.1' });
  assert.throws(() => classify(catalog, '3.8.0-rc.1', 404, tens), /must be the next release candidate/u);
  // A higher base is no way round the other checks: a version already on the registry, and any extra dist-tag, still stop.
  assert.throws(() => classify(catalog, '3.1.0-rc.1', 200, published), /@muxui\/catalog@3\.1\.0-rc\.1 is already on the registry/u);
  assert.throws(() => classify(catalog, '3.1.0-rc.1', 404, document({ latest: '3.0.0-rc.1', next: '3.0.0-rc.2', beta: '3.0.0-rc.1' }, '3.0.0-rc.1', '3.0.0-rc.2', '3.1.0-rc.1')), /is listed in the packument/u);
  assert.throws(() => classify(catalog, '3.1.0-rc.1', 404, document({ latest: '3.0.0-rc.1', next: '3.0.0-rc.2', beta: '3.0.0-rc.1' }, '3.0.0-rc.1', '3.0.0-rc.2')), /Expected exactly latest and next/u);
  // React keeps its pinned base, so no higher base is a candidate for it.
  assert.throws(() => classify(react, '0.2.0-rc.1', 404, document({ latest: '0.1.0-rc.1', next: '0.1.0-rc.5' }, '0.1.0-rc.1', '0.1.0-rc.5')), /not an admitted candidate version for @muxui\/react \(0\.1\.0-rc\.N/u);
  assert.throws(() => classify(catalog, '3.0.0-rc.2', 200, published), /@muxui\/catalog@3\.0\.0-rc\.2 is already on the registry/u);
  assert.throws(() => classify(catalog, '3.0.0-rc.2', 404, published), /is listed in the packument/u);
  assert.throws(() => classify(catalog, '3.0.0-rc.3', 404, document({ latest: '3.0.0-rc.1', next: '3.0.0-rc.2', beta: '3.0.0-rc.1' }, '3.0.0-rc.1', '3.0.0-rc.2')), /Expected exactly latest and next/u);
  assert.throws(() => classify(catalog, '3.0.0-rc.3', 500, null), /Unexpected HTTP 500/u);
});

test('a release names one admitted version for every member of the publish set', () => {
  const text = names.map((name) => `${name}=${versionOf[name]}`).join(',');
  assert.deepEqual([...npm.parseVersionPairs(text, publishSet)], [[schema, first.schema], [catalog, first.catalog], [tooling, first.tooling], [react, first.react]]);
  const rejects = (value, message) => assert.throws(() => npm.parseVersionPairs(value, publishSet), message, value);
  rejects('', /missing @muxui\/schema, @muxui\/catalog, @muxui\/tooling, @muxui\/react/u);
  rejects(text.replace(`,${react}=${first.react}`, ''), /missing @muxui\/react/u);
  rejects(`${text},${react}=0.1.0-rc.6`, /@muxui\/react is listed twice/u);
  rejects(`${text},@muxui/tokens=1.0.0-rc.1`, /@muxui\/tokens is not in the publish set/u);
  rejects(text.replace(first.react, '0.2.0-rc.1'), /not an admitted candidate version for @muxui\/react/u);
  // A non-rc version among rc ones mixes the channels.
  rejects(text.replace(first.tooling, '1.1.0'), /A release is all rc or all non-rc; 0\.6\.0-rc\.1, 3\.0\.0-rc\.1, 1\.1\.0, 0\.1\.0-rc\.5 mixes them/u);
  rejects(`${text},bad`, /"bad" is not name=version/u);
});

test('the publish job reads the candidate as the manifest records it', () => {
  const candidate = candidateOf();
  const read = (overrides = {}) => npm.readCandidateSet({
    directory: candidate.directory, publishSet, versions: candidate.versions, revision: commit, expectedIntegrity: candidate.integrity, ...overrides,
  });
  const packages = read();
  assert.deepEqual(packages.map(({ name, version }) => [name, version]), names.map((name) => [name, candidate.versions.get(name)]));
  assert.deepEqual(packages.map(({ integrity }) => integrity), candidate.manifest.packages.map(({ integrity }) => integrity));
  assert.ok(packages.every(({ file }) => file.startsWith(candidate.directory)));

  // The manifest must record the version the input names.
  const edited = candidateOf();
  const manifest = structuredClone(edited.manifest);
  manifest.packages[0].version = '0.6.0-rc.9';
  writeFileSync(join(edited.directory, PORTFOLIO_MANIFEST_FILE), JSON.stringify(manifest));
  assert.throws(() => npm.readCandidateSet({ directory: edited.directory, publishSet, versions: edited.versions, revision: commit, expectedIntegrity: edited.integrity }), /@muxui\/schema is 0\.6\.0-rc\.9 \(muxui-schema-0\.6\.0-rc\.1\.tgz\) in the release manifest; the version input is 0\.6\.0-rc\.1/u);

  // The authorization lists exactly the tarballs the release publishes.
  assert.throws(() => read({ expectedIntegrity: '' }), /the tarball-sha512 input authorizes nothing/u);
  assert.throws(() => read({ expectedIntegrity: packages[3].integrity }), /This release publishes @muxui\/schema sha512-.*, @muxui\/react sha512-.*; the tarball-sha512 input authorizes sha512-/u);
  assert.throws(() => read({ expectedIntegrity: `${candidate.integrity},${draftIntegrity('x')}` }), /the tarball-sha512 input authorizes .*x+==/u);
  assert.throws(() => read({ expectedIntegrity: 'sha512-short' }), /lists \["sha512-short"\], which is not a sha512 integrity/u);
  assert.deepEqual(read({ expectedIntegrity: [...candidate.integrity.split(',')].reverse().join(', ') }).map(({ name }) => name), names, 'any order');
  assert.throws(() => read({ versions: new Map([...candidate.versions, [catalog, '3.0.0-rc.2']]) }), /Expected exactly the tarball of each package/u);
});

test('the set publishes in publish order, each package preflighted, rechecked, published, and read back before the next', async () => {
  const registry = createRegistry({ seed: reactHistory() });
  const { run, lines } = publishRun({ registry });
  await run();

  // The three new packages first-publish with the temporary token; @muxui/react exists and publishes through OIDC.
  assert.deepEqual(registry.writes, names.map((name) => ({ op: 'publish', name, version: versionOf[name], tag: 'next', auth: name === react ? 'oidc' : 'token' })));
  assert.ok(!lines.join('\n').includes(temporaryToken), 'the token is never echoed');
  // A package's read-back finishes before the next package's publish begins.
  const at = (line) => lines.findIndex((entry) => entry === line);
  for (const [index, name] of names.slice(0, -1).entries()) {
    const done = at(`Published ${name}@${versionOf[name]} (${index + 1} of 4)`);
    assert.ok(done > 0 && done < at(`Publishing ${names[index + 1]}@${versionOf[names[index + 1]]} (${index + 2} of 4)`), name);
  }
  // Every package was preflighted before the first publish.
  assert.ok(at('Preflight passed for 4 packages; publishing in order.') < at(`Publishing ${schema}@${first.schema} (1 of 4)`));
  // The registry set latest on each first publish, and next moved over @muxui/react's history without touching latest.
  assert.deepEqual(registry.packument(schema)['dist-tags'], { next: first.schema, latest: first.schema });
  assert.deepEqual(registry.packument(react)['dist-tags'], { latest: '0.1.0-rc.1', next: first.react });
});

// E-P2.1-06: simulated refusals, with no registry mutation. Each stops the release before any publish.
test('E-P2.1-06 refusals: a version collision stops the whole set before the first publish', async () => {
  const collide = async (seed, message, candidate) => {
    const registry = createRegistry({ seed: { ...reactHistory(), ...seed } });
    const { run } = publishRun({ registry, candidate });
    await assert.rejects(run(), message);
    assert.deepEqual(registry.writes, [], 'nothing was published, not even the packages before the collision');
  };
  // A later package's version is already on the registry: schema and catalog must not publish either.
  await collide({ [tooling]: { versions: { [first.tooling]: draftIntegrity('t') }, tags: { latest: first.tooling, next: first.tooling } } }, /@muxui\/tooling@1\.1\.0-rc\.1 is already on the registry/u);
  await collide({ [react]: { versions: { ...reactHistory()[react].versions, [first.react]: draftIntegrity('5') }, tags: { latest: '0.1.0-rc.1', next: first.react } } }, /@muxui\/react@0\.1\.0-rc\.5 is already on the registry/u);
  // The first-publish and next-lineage rules, per package.
  await collide({}, /@muxui\/schema is absent, so only 0\.6\.0-rc\.1 can be a first publish/u, candidateOf({ versions: { [schema]: '0.6.0-rc.2' } }));
  await collide({ [catalog]: { versions: { '3.0.0-rc.3': draftIntegrity('c'), '3.0.0-rc.4': draftIntegrity('d') }, tags: { latest: '3.0.0-rc.3', next: '3.0.0-rc.4' } } }, /must be the next release candidate after next/u);
});

test('E-P2.1-06 refusals: an artifact-integrity mismatch stops the release before any publish', async () => {
  const refuse = async ({ candidate = candidateOf(), environment = {}, message, edit }) => {
    const registry = createRegistry({ seed: reactHistory() });
    edit?.(candidate);
    const io = { ...registry.io(), publish: registry.publish };
    const env = { ...candidate.environment, ...environment };
    await assert.rejects(npm.main('publish-set', env, io), message);
    assert.deepEqual(registry.writes, []);
  };
  // A tarball repacked under its recorded version: the bytes differ from the manifest's integrity.
  const repacked = tupleFixture();
  repacked.files[tooling]['src/extra.mjs'] = 'export {};\n';
  await refuse({
    edit: ({ directory }) => writeFileSync(join(directory, tarballFileName(tooling, first.tooling)), archiveOf(repacked.files[tooling])),
    message: /@muxui\/tooling@1\.1\.0-rc\.1 tarball is sha512-.*; the release manifest records sha512-/u,
  });
  // The operator authorized another @muxui/react digest.
  await refuse({ environment: { EXPECTED_SHA512: draftIntegrity('x') }, message: /@muxui\/react sha512-.*; the tarball-sha512 input authorizes sha512-x+==/u });
  await refuse({ environment: { EXPECTED_SHA512: '' }, message: /the tarball-sha512 input authorizes nothing/u });
  // A manifest edited after preparation to match another artifact.
  await refuse({
    edit: ({ directory, manifest }) => writeFileSync(join(directory, PORTFOLIO_MANIFEST_FILE), JSON.stringify({ ...manifest, packages: manifest.packages.map((record) => (record.name === catalog ? { ...record, integrity: draftIntegrity('m') } : record)) })),
    message: /@muxui\/catalog@3\.0\.0-rc\.1 tarball is sha512-.*; the release manifest records sha512-m+==/u,
  });
});

test('E-P2.1-06 refusals: an invalid promotion lineage stops the release before any publish', async () => {
  const refuse = async ({ github, candidate, sha, environment, message }) => {
    const registry = createRegistry({ seed: reactHistory() });
    const { run } = publishRun({ registry, github, candidate, sha, environment });
    await assert.rejects(run(), message);
    assert.deepEqual(registry.writes, []);
    assert.deepEqual(registry.requests, [], 'no registry read either: the lineage fails before the publish job starts');
  };
  // A dry run at another commit, from another workflow, or never a successful dispatch.
  await refuse({ github: dryRunGithub({ head_sha: otherCommit }), message: /ran at b+, not a+/u });
  await refuse({ github: dryRunGithub({ path: '.github/workflows/ci.yml' }), message: /is \.github\/workflows\/ci\.yml, not \.github\/workflows\/npm-publish\.yml/u });
  await refuse({ github: dryRunGithub({ event: 'push' }), message: /ran on push, not workflow_dispatch/u });
  // A candidate that another commit built, promoted at this one.
  await refuse({ candidate: candidateOf({ revision: otherCommit }), message: /P2_1_MANIFEST_SOURCE_MISMATCH: the manifest source revision is b+, not a+/u });
  // A candidate of other versions than the inputs name.
  const stale = candidateOf({ versions: { [react]: '0.1.0-rc.6' } });
  await refuse({ candidate: { ...stale, versions: new Map([...stale.versions, [react, first.react]]) }, message: /Expected exactly the tarball of each package and one release manifest/u });

  // The publish job repeats the lineage it can read from the bytes, in case its artifact is not the one prepare checked.
  const registry = createRegistry({ seed: reactHistory() });
  const io = { ...registry.io(), publish: registry.publish };
  const candidate = candidateOf({ revision: otherCommit });
  await assert.rejects(npm.main('verify-candidate', candidate.environment, io), /The release manifest is for b+; this run is at a+/u);
  const other = candidateOf();
  await assert.rejects(npm.main('verify-candidate', { ...other.environment, MUXUI_RELEASE_VERSIONS: other.text.replace(first.react, '0.1.0-rc.6') }, io), /Expected exactly the tarball of each package/u);
  await assert.rejects(npm.main('publish-set', { ...other.environment, GITHUB_SHA: 'main' }, io), /GITHUB_SHA is "main"/u);
  await assert.rejects(npm.main('publish-set', { ...other.environment, CANDIDATE_DIR: 'relative/dir' }, io), /CANDIDATE_DIR is "relative\/dir"/u);
  assert.deepEqual(registry.writes, []);
});

// The rehearsal: a later package fails after earlier ones published. The recovery is a plan, never executed here.
async function failedRun({ faults }) {
  const registry = createRegistry({ seed: reactHistory(), faults });
  const candidate = candidateOf();
  const { run, lines } = publishRun({ registry, candidate });
  const error = await run().then(() => assert.fail('the run should stop'), (stopped) => stopped);
  return { registry, candidate, error, lines };
}

test('E-P2.1-06 rehearsal: a refused publish after earlier packages published stops the set and deprecates nothing', async () => {
  const { registry, candidate, error, lines } = await failedRun({ faults: { refuse: [tooling] } });
  assert.match(error.message, /tooling@1\.1\.0-rc\.1: npm error code E403|E403/u);
  // schema and catalog published and verified; tooling was attempted and refused; react was never reached.
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog]);
  assert.deepEqual(error.progress.verified.map(({ name }) => name), [schema, catalog]);
  assert.deepEqual(error.progress.failed, { name: tooling, version: first.tooling, phase: 'publish' });
  assert.equal(registry.packument(tooling), null);
  assert.deepEqual(registry.packument(react)['dist-tags'], { latest: '0.1.0-rc.1', next: '0.1.0-rc.4' }, '@muxui/react is untouched');
  assert.ok(!lines.some((line) => line.startsWith(`Publishing ${react}`)));

  // The plan: healthy versions stay published, a package never attempted needs nothing, and the refused one is a decision
  // (npm may have accepted the PUT), not "never published"; no one is deprecated.
  const plan = lines.filter((line) => /^- |^\d+\. |^Recovery plan/u.test(line));
  assert.deepEqual(plan.slice(0, 5), [
    'Recovery plan (a plan only; nothing was deprecated, unpublished, or re-tagged):',
    `- ${schema}@${first.schema}: healthy; ${readBack}; stays published and is not deprecated; the next release moves to 0.6.0-rc.2`,
    `- ${catalog}@${first.catalog}: healthy; ${readBack}; stays published and is not deprecated; the next release moves to 3.0.0-rc.2`,
    `- ${tooling}@${first.tooling}: unverified; ${unverifiedPlan}`,
    `- ${react}@${first.react}: not-attempted; never attempted; the next release keeps ${first.react}`,
  ]);
  // tooling's outcome is not settled, so the plan stops there and proposes no next release.
  assert.ok(plan.some((line) => /re-check the registry until every package above is settled/u.test(line)));
  assert.ok(!lines.some((line) => line.startsWith('Next release:')));
  assert.ok(!plan.some((line) => /deprecate \S+@|deprecate \d/u.test(line.replace(/deprecate nothing until|is not deprecated/gu, ''))));
  assert.deepEqual(registry.writes.map(({ op, name }) => `${op} ${name}`), [`publish ${schema}`, `publish ${catalog}`], 'recovery wrote nothing');

  // Fix forward in a new dispatch, once a later look at the registry settled tooling as never published: it and react keep
  // their versions; the packages that did publish move to their next rc. The tuple is verified again against a new manifest, and the first release's record is untouched.
  const before = readFileSync(join(candidate.directory, PORTFOLIO_MANIFEST_FILE), 'utf8');
  const fixed = candidateOf({ versions: { [schema]: '0.6.0-rc.2', [catalog]: '3.0.0-rc.2' } });
  const verified = verifyCandidate({ directory: fixed.directory, publishSet, versions: fixed.versions, expectedSha512: fixed.integrity, sha: commit, tree, readCommitted });
  assert.notEqual(verified.digest, candidate.manifest.digest, 'a new release manifest');
  registry.faults.refuse = [];
  await publishRun({ registry, candidate: fixed }).run();
  assert.deepEqual(registry.writes.map(({ name, version }) => `${name}@${version}`), [
    `${schema}@${first.schema}`, `${catalog}@${first.catalog}`, `${schema}@0.6.0-rc.2`, `${catalog}@3.0.0-rc.2`, `${tooling}@${first.tooling}`, `${react}@${first.react}`,
  ]);
  assert.equal(readFileSync(join(candidate.directory, PORTFOLIO_MANIFEST_FILE), 'utf8'), before, 'no record is rewritten');
});

test('E-P2.1-06 rehearsal: a failed read-back deprecates only the version that published bad bytes and fixes it forward', async () => {
  const { registry, error, lines } = await failedRun({ faults: { corrupt: [catalog] } });
  assert.equal(error.title, 'Registry integrity mismatch');
  assert.deepEqual(error.progress.failed, { name: catalog, version: first.catalog, phase: 'read-back' });
  // The set stopped at the bad package: tooling and react never published.
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog]);
  const plan = lines.filter((line) => /^- |^\d+\. |^Recovery plan/u.test(line));
  assert.deepEqual(plan.slice(1, 5), [
    `- ${schema}@${first.schema}: healthy; ${readBack}; stays published and is not deprecated; the next release moves to 0.6.0-rc.2`,
    `- ${catalog}@${first.catalog}: bad-bytes; published bad bytes; deprecate ${first.catalog} (with Andrew's yes) and move to 3.0.0-rc.2`,
    `- ${tooling}@${first.tooling}: not-attempted; never attempted; the next release keeps ${first.tooling}`,
    `- ${react}@${first.react}: not-attempted; never attempted; the next release keeps ${first.react}`,
  ]);
  assert.ok(plan.some((line) => /@muxui\/catalog: published bad bytes; deprecate 3\.0\.0-rc\.1/u.test(line)), 'the steps name the one deprecation');
  // Every outcome is settled, so recovery is the next four-package release from the registry's state.
  const next = `${schema}=0.6.0-rc.2,${catalog}=3.0.0-rc.2,${tooling}=${first.tooling},${react}=${first.react}`;
  assert.equal(lines.at(-1), `Next release: MUXUI_RELEASE_VERSIONS=${next}`);
  assert.ok(plan.includes(`3. prepare the next release of all four packages at ${next}, with a new dry run and a new release manifest; no record is rewritten`), plan.join('\n'));
  // That tuple is what the registry now admits: each version is absent and the next rc after next, or a first rc.1.
  const admitted = [];
  for (const pair of next.split(',')) {
    const [name, version] = pair.split('=');
    admitted.push((await npm.preflight(version, registry.io(), name)).kind);
  }
  assert.deepEqual(admitted, ['later', 'later', 'first', 'later']);
  assert.equal(plan.filter((line) => /: published bad bytes; deprecate/u.test(line)).length, 1);
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog], 'recovery and the preflights wrote nothing');
});

test('E-P2.1-06 rehearsal: a read-back that cannot see the version, or sees it unattested, is a decision and not a deprecation', async () => {
  const lagging = await failedRun({ faults: { invisible: [tooling] } });
  assert.equal(lagging.error.title, 'Registry propagation timeout');
  assert.ok(lagging.lines.includes(`- ${tooling}@${first.tooling}: unverified; ${unverifiedPlan}`));
  const unattested = await failedRun({ faults: { unattested: [catalog] } });
  assert.equal(unattested.error.title, 'Provenance missing');
  assert.ok(unattested.lines.includes(`- ${catalog}@${first.catalog}: unattested; published the candidate bytes without provenance; stop for a decision, and deprecate nothing automatically`));
  assert.deepEqual(lagging.registry.writes.map(({ name }) => name), [schema, catalog, tooling], 'recovery wrote nothing');
  assert.deepEqual(unattested.registry.writes.map(({ name }) => name), [schema, catalog], 'recovery wrote nothing');
});

test('E-P2.1-06 rehearsal: a publish that errored after npm accepted it is unverified, never absent, and never republished', async () => {
  const { registry, error, lines } = await failedRun({ faults: { landThenFail: [catalog] } });
  assert.deepEqual(error.progress.failed, { name: catalog, version: first.catalog, phase: 'publish' });
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog], 'the publish landed, and nothing later was attempted');
  const plan = lines.filter((line) => /^- |^\d+\. |^Recovery plan/u.test(line));
  assert.deepEqual(plan.slice(1, 5), [
    `- ${schema}@${first.schema}: healthy; ${readBack}; stays published and is not deprecated; the next release moves to 0.6.0-rc.2`,
    `- ${catalog}@${first.catalog}: unverified; ${unverifiedPlan}`,
    `- ${tooling}@${first.tooling}: not-attempted; never attempted; the next release keeps ${first.tooling}`,
    `- ${react}@${first.react}: not-attempted; never attempted; the next release keeps ${first.react}`,
  ]);
  assert.ok(!plan.some((line) => line.includes('never published')), 'a 404 after an attempt is not "never published"');
  assert.ok(!plan.some((line) => /: published bad bytes; deprecate/u.test(line)));
  // Later the version is visible: it was published, so publishing it again would be a collision.
  registry.reveal(catalog);
  const later = await npm.assessAttempted(error.progress.attempted, registry.io());
  assert.deepEqual(later.map(({ name, state }) => [name, state]), [[schema, 'healthy'], [catalog, 'healthy']]);
  await assert.rejects(npm.preflight(first.catalog, registry.io(), catalog), /@muxui\/catalog@3\.0\.0-rc\.1 is already on the registry/u);
});

test('a recovery plan deprecates a version only when the registry holds other bytes for it', () => {
  const set = [{ name: schema, version: first.schema }, { name: catalog, version: first.catalog }];
  const plan = (assessed) => npm.planRecovery({ set, assessed }).packages.map(({ state, deprecate, nextVersion }) => ({ state, deprecate, nextVersion }));
  assert.deepEqual(plan([]), [{ state: 'not-attempted', deprecate: false, nextVersion: first.schema }, { state: 'not-attempted', deprecate: false, nextVersion: first.catalog }]);
  assert.deepEqual(plan([{ name: schema, state: 'healthy' }, { name: catalog, state: 'bad-bytes' }]), [
    { state: 'healthy', deprecate: false, nextVersion: '0.6.0-rc.2' }, { state: 'bad-bytes', deprecate: true, nextVersion: '3.0.0-rc.2' },
  ]);
  for (const state of ['healthy', 'unattested', 'unverified']) {
    assert.ok(plan([{ name: schema, state }, { name: catalog, state }]).every(({ deprecate }) => deprecate === false), state);
  }
  // An unsettled outcome, or a failed post-publication check, proposes no next release.
  assert.equal(npm.planRecovery({ set, assessed: [] }).nextVersions, `${schema}=${first.schema},${catalog}=${first.catalog}`);
  for (const state of ['unattested', 'unverified']) assert.equal(npm.planRecovery({ set, assessed: [{ name: catalog, state }] }).nextVersions, null, state);
  assert.equal(npm.planRecovery({ set, assessed: [{ name: schema, state: 'healthy' }, { name: catalog, state: 'healthy' }], failed: { name: null, version: null, phase: 'verify' } }).nextVersions, null);
  // A plan that has not preflighted its proposed versions marks them provisional; recovery's own plan has.
  const unchecked = npm.planRecovery({ set, assessed: [{ name: schema, state: 'healthy' }] });
  assert.match(unchecked.packages[0].text, /; the next release moves to 0\.6\.0-rc\.2 \(provisional until the next-version preflight runs\)$/u);
  assert.match(unchecked.packages[1].text, /^never attempted; the next release keeps 3\.0\.0-rc\.1 \(provisional until the next-version preflight runs\)$/u);
  assert.match(unchecked.steps.at(-2), /^prepare the next release of all four packages at .* once the next-version preflight admits them, /u);
  const checked = npm.planRecovery({ set, assessed: [{ name: schema, state: 'healthy' }], checked: true });
  assert.ok(![...checked.packages.map(({ text }) => text), ...checked.steps].some((line) => line.includes('next-version preflight')));
});

test('a recovery plan proposes no next release that the registry does not admit, such as a version published since the preflight', async () => {
  // catalog has its rc.1; this release publishes its rc.2. After schema publishes, someone else publishes catalog 3.0.0-rc.2,
  // so catalog's recheck stops it before its publish: catalog was never attempted, and its version is taken.
  const registry = createRegistry({ seed: { ...reactHistory(), ...existingPackage(catalog, '3.0.0-rc.1') } });
  const candidate = candidateOf({ versions: { [catalog]: '3.0.0-rc.2' } });
  const lines = [];
  const io = {
    ...registry.io({ log: (line) => lines.push(line) }),
    publish: async (pkg, auth) => {
      await registry.publish(pkg, auth);
      if (pkg.name === schema) await registry.publish({ name: catalog, version: '3.0.0-rc.2', file: join(candidate.directory, tarballFileName(catalog, '3.0.0-rc.2')) }, {});
    },
  };
  const error = await npm.main('publish-set', candidate.environment, io).then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.deepEqual(error.progress.failed, { name: catalog, version: '3.0.0-rc.2', phase: 'recheck' });
  // The row says the version is taken, not that the next release keeps it.
  assert.ok(lines.includes(`- ${catalog}@3.0.0-rc.2: not-attempted; never attempted; 3.0.0-rc.2 is unavailable: the registry does not admit it for the next release, so stop for a decision`), lines.join('\n'));
  assert.ok(!lines.some((line) => line.includes('the next release keeps 3.0.0-rc.2')));
  // The rest of the tuple is admitted; catalog's version is not, so the plan stops and prints no tuple.
  assert.deepEqual(lines.filter((line) => /^\d+\. stop for a decision/u.test(line)), [
    `2. stop for a decision: the registry does not admit ${catalog}@3.0.0-rc.2 for the next release (Version exists: ${catalog}@3.0.0-rc.2 is already on the registry; never overwrite or republish.)`,
  ]);
  assert.ok(lines.some((line) => /re-check the registry until every package above is settled/u.test(line)));
  assert.ok(!lines.some((line) => line.startsWith('Next release:')), lines.join('\n'));
});

test('a recovery plan stops, with no tuple, when the registry state is ambiguous or cannot be read', async () => {
  const set = [{ name: schema, version: first.schema }, { name: catalog, version: '3.0.0-rc.2' }];
  const refusals = async (registryIo) => (await npm.preflightNextRelease(npm.planRecovery({ set, assessed: [{ name: schema, state: 'healthy' }] }).packages, registryIo)).refused;
  const seed = (tags) => ({ [schema]: { versions: { [first.schema]: draftIntegrity('s') }, tags: { latest: first.schema, next: first.schema } }, [catalog]: { versions: { '3.0.0-rc.1': draftIntegrity('c') }, tags } });

  // A settled registry admits the whole tuple.
  assert.deepEqual(await refusals(createRegistry({ seed: seed({ latest: '3.0.0-rc.1', next: '3.0.0-rc.1' }) }).io()), []);
  // An extra dist-tag, or next at a version the packument does not list, is drift.
  const drift = await refusals(createRegistry({ seed: seed({ latest: '3.0.0-rc.1', next: '3.0.0-rc.1', beta: '3.0.0-rc.1' }) }).io());
  assert.deepEqual(drift.map(({ name, version }) => `${name}@${version}`), [`${catalog}@3.0.0-rc.2`]);
  assert.match(drift[0].reason, /^Dist-tag drift: Expected exactly latest and next/u);
  assert.match((await refusals(createRegistry({ seed: seed({ latest: '3.0.0-rc.1', next: '3.0.0-rc.9' }) }).io()))[0].reason, /next points at 3\.0\.0-rc\.9, which is not a published version/u);
  // A registry that answers 500, or cannot be reached, is unreadable.
  const status500 = await refusals({ fetch: async () => ({ status: 500, json: async () => null }) });
  assert.deepEqual(status500.map(({ reason }) => reason), [`Registry read failed: Unexpected HTTP 500 reading ${schema}.`, `Registry read failed: Unexpected HTTP 500 reading ${catalog}.`]);
  const unreachable = await refusals({ fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.deepEqual(unreachable.map(({ reason }) => reason), ['the registry could not be read: fetch failed', 'the registry could not be read: fetch failed']);

  const plan = npm.planRecovery({ set, assessed: [{ name: schema, state: 'healthy' }], refused: drift });
  assert.equal(plan.nextVersions, null);
  assert.ok(plan.steps.includes(`stop for a decision: the registry does not admit ${catalog}@3.0.0-rc.2 for the next release (${drift[0].reason})`));
  assert.ok(!plan.steps.some((step) => step.startsWith('prepare the next release')));
});

test('the publication CLI preflights the whole set read-only, and verifies a candidate before publishing', async () => {
  const registry = createRegistry({ seed: reactHistory() });
  const candidate = candidateOf();
  const lines = [];
  const summary = join(scratch, `summary-${sequence += 1}`);
  writeFileSync(summary, '');
  const io = { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish };
  await npm.main('preflight-set', { MUXUI_RELEASE_VERSIONS: candidate.text, GITHUB_STEP_SUMMARY: summary }, io);
  assert.deepEqual(lines.splice(0), [
    `${schema}@${first.schema}: 404 (no collision)`, `${schema} absent (first publish; the registry will set latest)`,
    `${catalog}@${first.catalog}: 404 (no collision)`, `${catalog} absent (first publish; the registry will set latest)`,
    `${tooling}@${first.tooling}: 404 (no collision)`, `${tooling} absent (first publish; the registry will set latest)`,
    `${react}@${first.react}: 404 (no collision)`, `${react} dist-tags latest=0.1.0-rc.1 next=0.1.0-rc.4`,
  ]);
  assert.match(readFileSync(summary, 'utf8'), /^### Registry preflight\n\n- @muxui\/schema@0\.6\.0-rc\.1: absent/u);
  assert.deepEqual(registry.writes, []);

  await npm.main('verify-candidate', candidate.environment, io);
  assert.match(lines.splice(0)[0], /^Candidate verified: @muxui\/schema@0\.6\.0-rc\.1 sha512-.*, @muxui\/catalog@3\.0\.0-rc\.1 sha512-/u);
  assert.deepEqual(registry.writes, [], 'verification publishes nothing');
  await assert.rejects(npm.main('preflight-set', { MUXUI_RELEASE_VERSIONS: '' }, io), /missing @muxui\/schema/u);
  await assert.rejects(npm.main('unknown', {}, io), /Expected validate-version, check-npm, preflight, preflight-set, recheck, read-back, verify-candidate, or publish-set/u);

  await npm.main('publish-set', { ...candidate.environment, GITHUB_STEP_SUMMARY: summary }, io);
  assert.match(readFileSync(summary, 'utf8'), /### Published to next\n\n- @muxui\/schema@0\.6\.0-rc\.1: `sha512-.*`, dist-tags `\{"next":"0\.6\.0-rc\.1","latest":"0\.6\.0-rc\.1"\}`/u);
  assert.deepEqual(registry.writes.map(({ name }) => name), names);
});

// The first publish of a package that does not exist yet (npm trust needs an existing package) uses the temporary token;
// an existing package publishes through OIDC; the run never falls back from one to the other.
const existingPackage = (name, rc) => ({ [name]: { versions: { [rc]: draftIntegrity('e') }, tags: { latest: rc, next: rc } } });

test('a set with three first publishes uses the token for exactly those three and OIDC for @muxui/react', async () => {
  const registry = createRegistry({ seed: reactHistory() });
  const lines = [];
  const candidate = candidateOf();
  const environment = { ...candidate.environment };
  await npm.main('publish-set', environment, { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish });
  assert.deepEqual(registry.writes.map(({ name, auth }) => [name, auth]), [[schema, 'token'], [catalog, 'token'], [tooling, 'token'], [react, 'oidc']]);
  assert.deepEqual(lines.filter((line) => line.startsWith('Authentication for ')), [
    `Authentication for ${schema}: temporary npm token (first publish)`,
    `Authentication for ${catalog}: temporary npm token (first publish)`,
    `Authentication for ${tooling}: temporary npm token (first publish)`,
    `Authentication for ${react}: trusted publishing (OIDC)`,
  ]);
  assert.ok(!lines.join('\n').includes(temporaryToken));
  assert.equal(environment.NPM_TOKEN, undefined, 'the token leaves the environment once read, so no later child inherits it');
  // Provenance is read back for a first publish as for any other.
  for (const { name } of registry.writes) assert.ok(registry.packument(name).versions[versionOf[name]].dist.attestations.provenance);
});

test('a first publish without the token refuses before any write and never falls back', async () => {
  for (const NPM_TOKEN of ['', undefined]) {
    const registry = createRegistry({ seed: reactHistory() });
    const lines = [];
    const candidate = candidateOf();
    await assert.rejects(
      npm.main('publish-set', { ...candidate.environment, NPM_TOKEN }, { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish }),
      (error) => error.title === 'First publish needs a token'
        && /^@muxui\/schema, @muxui\/catalog, @muxui\/tooling do not exist on npm yet, and trusted publishing cannot create a package\./u.test(error.message) && !error.message.includes(react),
    );
    assert.deepEqual(registry.writes, [], 'nothing was published, not even @muxui/react');
    assert.ok(!lines.includes('Preflight passed for 4 packages; publishing in order.'));
  }
  // One new package is named alone, and a token that is not one line is refused before the registry is read.
  const registry = createRegistry({ seed: { ...reactHistory(), ...existingPackage(schema, '0.6.0-rc.1'), ...existingPackage(catalog, '3.0.0-rc.1') } });
  const candidate = candidateOf({ versions: { [schema]: '0.6.0-rc.2', [catalog]: '3.0.0-rc.2' } });
  await assert.rejects(npm.main('publish-set', { ...candidate.environment, NPM_TOKEN: '' }, { ...registry.io(), publish: registry.publish }), /@muxui\/tooling does not exist on npm yet/u);
  const requests = registry.requests.length;
  await assert.rejects(npm.main('publish-set', { ...candidate.environment, NPM_TOKEN: 'two words' }, { ...registry.io(), publish: registry.publish }), /NPM_TOKEN is not a single-line token/u);
  assert.equal(registry.requests.length, requests);
  assert.deepEqual(registry.writes, []);
});

test('a token that is present is not used for a package that already exists', async () => {
  // schema and catalog exist (rc.2 follows their rc.1); tooling is new; the token is set.
  const registry = createRegistry({ seed: { ...reactHistory(), ...existingPackage(schema, '0.6.0-rc.1'), ...existingPackage(catalog, '3.0.0-rc.1') } });
  const candidate = candidateOf({ versions: { [schema]: '0.6.0-rc.2', [catalog]: '3.0.0-rc.2' } });
  await publishRun({ registry, candidate }).run();
  assert.deepEqual(registry.writes.map(({ name, auth }) => [name, auth]), [[schema, 'oidc'], [catalog, 'oidc'], [tooling, 'token'], [react, 'oidc']]);

  // With every package existing, no token is used at all, and none is needed.
  const existing = createRegistry({ seed: { ...reactHistory(), ...existingPackage(schema, '0.6.0-rc.1'), ...existingPackage(catalog, '3.0.0-rc.1'), ...existingPackage(tooling, '1.1.0-rc.1') } });
  const later = candidateOf({ versions: { [schema]: '0.6.0-rc.2', [catalog]: '3.0.0-rc.2', [tooling]: '1.1.0-rc.2' } });
  await publishRun({ registry: existing, candidate: later, environment: { NPM_TOKEN: '' } }).run();
  assert.deepEqual(existing.writes.map(({ auth }) => auth), ['oidc', 'oidc', 'oidc', 'oidc']);
});

test('npm publish inherits no credential, and a first publish gets the token as config of that one process', () => {
  const environment = {
    PATH: '/usr/bin', NPM_TOKEN: temporaryToken, NODE_AUTH_TOKEN: 'other', 'npm_config_//registry.npmjs.org/:_authToken': 'config', ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request',
  };
  const existing = npm.publishEnvironment(environment, undefined);
  assert.deepEqual(Object.keys(existing).sort(), ['ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'PATH', 'npm_config_engine_strict'], 'the OIDC request stays, every npm credential goes');
  const first = npm.publishEnvironment(environment, temporaryToken);
  assert.equal(first['npm_config_//registry.npmjs.org/:_authToken'], temporaryToken);
  assert.equal(first.NPM_TOKEN, undefined);
  assert.equal(first.NODE_AUTH_TOKEN, undefined);
  assert.equal(first.ACTIONS_ID_TOKEN_REQUEST_URL, 'https://oidc.example');
  assert.equal(environment.NPM_TOKEN, temporaryToken, 'the caller\'s environment is not edited');
});

test('no read of the registry follows a redirect, and the publish job fails closed before it publishes', async () => {
  // Every request passes redirect: 'error' (the fake refuses any that does not).
  let seen;
  await npm.readRegistry(`${npm.REGISTRY}/${react}`, { fetch: async (url, init) => { seen = init; return { status: 404 }; } });
  assert.equal(seen.redirect, 'error');
  for (const url of [`${npm.REGISTRY}/${react}/${first.react}`, `${npm.REGISTRY}/${react}`]) {
    const registry = createRegistry({ seed: reactHistory() });
    registry.redirect(url);
    await assert.rejects(npm.main('publish-set', candidateOf().environment, { ...registry.io(), publish: registry.publish }), /fetch failed/u, url);
    assert.deepEqual(registry.writes, [], url);
  }
});

// The post-publication check reads what a consumer installs: the registry's install, its integrity, and npm audit signatures.
function publishedRegistry({ commit: at = commit } = {}) {
  const bytes = new Map(names.map((name) => [name, Buffer.from(`${name} published bytes`)]));
  const integrityOf = (name) => `sha512-${createHash('sha512').update(bytes.get(name)).digest('base64')}`;
  const registry = createRegistry({ seed: Object.fromEntries(names.map((name) => [name, { tarballs: { [versionOf[name]]: bytes.get(name) }, tags: { latest: versionOf[name], next: versionOf[name] }, commit: at }])) });
  const packages = names.map((name) => ({ name, version: versionOf[name], integrity: integrityOf(name) }));
  return { registry, packages };
}

test('the post-publication check installs the exact versions from the registry and verifies their integrity and signed provenance', async () => {
  const { registry, packages } = publishedRegistry();
  const environments = [];
  const lines = [];
  const run = (args, options) => {
    environments.push(options.env);
    return registry.npm(args, options);
  };
  const environment = { PATH: '/usr/bin', NPM_TOKEN: temporaryToken, NODE_AUTH_TOKEN: temporaryToken, npm_config__authToken: temporaryToken, npm_config_registry: 'https://elsewhere.example' };
  await npm.verifyPublished({ packages, sourceCommit: commit, environment, run, intervalMs: 0, log: (line) => lines.push(line) });
  assert.deepEqual(registry.npmCalls, ['install --ignore-scripts --no-audit --no-fund --legacy-peer-deps', 'audit signatures --json --include-attestations']);
  assert.match(lines.at(-1), /^Installed @muxui\/schema@0\.6\.0-rc\.1, .* npm audit signatures verified each registry signature and Sigstore attestation, built from a{40}/u);
  // npm runs with no credential and no inherited registry: only the project's .npmrc and two empty config files apply.
  for (const env of environments) {
    assert.deepEqual(Object.keys(env).filter((key) => /token|^npm_config_registry$/iu.test(key)), []);
    assert.match(env.npm_config_userconfig, /muxui-published-.*user\.npmrc$/u);
  }
});

test('the post-publication check fails on other bytes, a bad signature, or provenance that is not this commit and workflow', async () => {
  const refuses = async (change, message) => {
    const { registry, packages } = publishedRegistry();
    const checked = change(registry, packages) ?? packages;
    await assert.rejects(npm.verifyPublished({ packages: checked, sourceCommit: commit, run: registry.npm, installAttempts: 2, intervalMs: 0, sleep: async () => {}, log: () => {} }), message);
  };
  await refuses((_registry, packages) => packages.map((entry) => (entry.name === catalog ? { ...entry, integrity: draftIntegrity('o') } : entry)), /@muxui\/catalog installed as 3\.0\.0-rc\.1 with sha512-.*; expected 3\.0\.0-rc\.1 with sha512-o+==/u);
  await refuses((_registry, packages) => packages.map((entry) => (entry.name === react ? { ...entry, version: '0.1.0-rc.6' } : entry)), /did not appear after 2 attempts/u);
  await refuses((registry) => { registry.auditFaults[tooling] = 'invalid'; }, /invalid signatures or attestations: @muxui\/tooling@1\.1\.0-rc\.1/u);
  await refuses((registry) => { registry.auditFaults[schema] = 'missing'; }, /missing registry signatures: @muxui\/schema@0\.6\.0-rc\.1/u);
  await refuses((registry) => { registry.attestation(react, first.react).predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit = otherCommit; }, /@muxui\/react@0\.1\.0-rc\.5 has provenance .*: wrong the source commit\./u);
  await refuses((registry) => { registry.attestation(schema, first.schema).predicate.buildDefinition.externalParameters.workflow.ref = 'refs/heads/feature'; }, /wrong the workflow\./u);
  await refuses((registry) => { registry.attestation(catalog, first.catalog).subject[0].digest.sha512 = '0'.repeat(128); }, /wrong the subject sha512\./u);
});

test('the post-publication check retries npm audit signatures through a transient failure, and surfaces npm\'s error', async () => {
  // npm's JSON error for an attestation endpoint that still lags the publish, and a spawn that timed out with no output.
  const notFound = { status: 1, stdout: JSON.stringify({ error: { code: 'E404', summary: `404 Not Found - GET ${npm.REGISTRY}/-/npm/v1/attestations/@muxui%2freact@0.1.0-rc.5`, detail: '' } }), stderr: 'npm error code E404\n' };
  const timedOut = { status: null, stdout: '', stderr: '', error: Object.assign(new Error('spawnSync npm ETIMEDOUT'), { code: 'ETIMEDOUT' }) };
  const scripted = (registry, failures) => (args, options) => (args[0] === 'audit' && failures.length > 0 ? failures.shift() : registry.npm(args, options));
  const check = ({ registry, packages }, run, lines = []) => npm.verifyPublished({ packages, sourceCommit: commit, run, installAttempts: 3, intervalMs: 0, sleep: async () => {}, log: (line) => lines.push(line) });

  // Two transient failures, then npm's report: the check passes.
  const passing = publishedRegistry();
  const lines = [];
  await check(passing, scripted(passing.registry, [notFound, timedOut]), lines);
  assert.equal(passing.registry.npmCalls.filter((call) => call.startsWith('audit')).length, 1, 'the fake answered the third audit');
  assert.ok(lines.includes(`npm audit signatures failed with E404: 404 Not Found - GET ${npm.REGISTRY}/-/npm/v1/attestations/@muxui%2freact@0.1.0-rc.5`), lines.join('\n'));
  assert.ok(lines.includes('npm audit signatures failed with ETIMEDOUT: spawnSync npm ETIMEDOUT'));
  assert.match(lines.at(-1), /^Installed /u);

  // A transient failure that never clears fails after the bound, with npm's last code and message.
  const lagging = publishedRegistry();
  await assert.rejects(check(lagging, scripted(lagging.registry, [notFound, notFound, notFound])), (error) => error.title === 'Post-publication check failed'
    && error.message === `npm audit signatures failed 3 times; last with E404: 404 Not Found - GET ${npm.REGISTRY}/-/npm/v1/attestations/@muxui%2freact@0.1.0-rc.5`);

  // Any other npm error fails at once, with its code and message.
  const usage = publishedRegistry();
  const calls = [];
  const failing = scripted(usage.registry, [{ status: 1, stdout: '', stderr: 'npm error code EUSAGE\nnpm error audit signatures needs a lockfile' }, notFound]);
  await assert.rejects(check(usage, (args, options) => { calls.push(args[0]); return failing(args, options); }), /^Error: npm audit signatures failed with EUSAGE: npm error code EUSAGE npm error audit signatures needs a lockfile$/u);
  assert.deepEqual(calls, ['install', 'audit']);

  // A reported invalid signature is not retried.
  const invalid = publishedRegistry();
  invalid.registry.auditFaults[tooling] = 'invalid';
  await assert.rejects(check(invalid, invalid.registry.npm), /invalid signatures or attestations: @muxui\/tooling@1\.1\.0-rc\.1/u);
  assert.deepEqual(invalid.registry.npmCalls, ['install --ignore-scripts --no-audit --no-fund --legacy-peer-deps', 'audit signatures --json --include-attestations']);
});

test('a release whose post-publication check fails stops after the publish for a decision, and proposes no next release', async () => {
  const registry = createRegistry({ seed: reactHistory() });
  registry.auditFaults[react] = 'invalid';
  const { run, lines } = publishRun({ registry });
  const error = await run().then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.equal(error.title, 'Post-publication check failed');
  assert.deepEqual(error.progress.failed, { name: null, version: null, phase: 'verify', packages: [react], reason: error.message });
  assert.deepEqual(registry.writes.map(({ name }) => name), names, 'every package published and read back first');
  assert.ok(lines.some((line) => line.startsWith(`- ${react}@${first.react}: check-failed; `)), lines.join('\n'));
  assert.ok(lines.some((line) => /stop for a decision: the post-publication check failed/u.test(line)), lines.join('\n'));
  assert.ok(!lines.some((line) => line.startsWith('Next release:')));
});

// ---------------------------------------------------------------------------
// A non-rc release: every package at a plain X.Y.Z, published to latest, with next left where it is.

// The registry as it stands today: every package exists, every published version is a prerelease, and latest sits below next.
const todaysRegistry = () => ({
  [schema]: { versions: Object.fromEntries(['0.0.0-stage', '0.6.0-rc.1', '0.6.0-rc.2', '0.6.0-rc.3'].map((version, index) => [version, draftIntegrity(String(index))])), tags: { latest: '0.6.0-rc.1', next: '0.6.0-rc.3' } },
  [catalog]: { versions: Object.fromEntries(['0.0.0-stage', '2.1.0-rc.1', '3.0.0-rc.1', '3.0.0-rc.2'].map((version, index) => [version, draftIntegrity(String(index))])), tags: { latest: '2.1.0-rc.1', next: '3.0.0-rc.2' } },
  [tooling]: { versions: Object.fromEntries(['0.0.0-stage', '1.1.0-rc.1', '1.1.0-rc.2', '1.1.0-rc.3', '1.1.0-rc.4'].map((version, index) => [version, draftIntegrity(String(index))])), tags: { latest: '1.1.0-rc.1', next: '1.1.0-rc.4' } },
  [react]: { versions: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((rc) => [`0.1.0-rc.${rc}`, draftIntegrity(String(rc))])), tags: { latest: '0.1.0-rc.1', next: '0.1.0-rc.7' } },
});
const nextToday = { [schema]: '0.6.0-rc.3', [catalog]: '3.0.0-rc.2', [tooling]: '1.1.0-rc.4', [react]: '0.1.0-rc.7' };
const low = Object.fromEntries(names.map((name) => [name, '0.0.1']));
const base = { [schema]: '0.6.0', [catalog]: '3.0.0', [tooling]: '1.1.0', [react]: '0.1.0' };
const textOf = (versions) => names.map((name) => `${name}=${versions[name]}`).join(',');

test('a non-rc version is any plain X.Y.Z for every package, publishes to latest, and fixes forward to the next patch', () => {
  for (const name of names) {
    assert.deepEqual(npm.parseCandidate(name, '0.0.1'), { channel: 'non-rc', base: '0.0.1', rc: null, distTag: 'latest' }, name);
    assert.equal(npm.parseCandidate(name, base[name]).distTag, 'latest', name);
  }
  for (const invalid of ['0.01.0', '1.0', '1.0.0-beta.1', 'v1.0.0', '1.0.0 ']) assert.throws(() => npm.parseCandidate(react, invalid), /not an admitted candidate version/u, invalid);
  assert.equal(npm.fixForwardVersion('0.0.1', schema), '0.0.2');
  assert.equal(npm.fixForwardVersion('3.0.0', catalog), '3.0.1');
  assert.deepEqual([...npm.parseVersionPairs(textOf(low), publishSet).values()], ['0.0.1', '0.0.1', '0.0.1', '0.0.1']);
  assert.deepEqual([...npm.parseVersionPairs(textOf(base), publishSet).values()], ['0.6.0', '3.0.0', '1.1.0', '0.1.0']);
  assert.throws(() => npm.parseVersionPairs(textOf({ ...low, [react]: '0.1.0-rc.8' }), publishSet), /A release is all rc or all non-rc/u);
  assert.throws(() => npm.parseVersionPairs(textOf({ ...base, [schema]: '0.6.0-rc.4' }), publishSet), /A release is all rc or all non-rc/u);
});

test('the non-rc preflight over today\'s registry records both tags, admits any absent version, and notices one lower than a tag', async () => {
  const registry = createRegistry({ seed: todaysRegistry() });
  const lines = [];
  const summary = join(scratch, `summary-${sequence += 1}`);
  writeFileSync(summary, '');
  const io = registry.io({ log: (line) => lines.push(line) });
  await npm.main('preflight-set', { MUXUI_RELEASE_VERSIONS: textOf(low), GITHUB_STEP_SUMMARY: summary }, io);
  const tags = todaysRegistry();
  for (const name of names) {
    const { latest, next } = tags[name].tags;
    assert.ok(lines.includes(`${name} dist-tags latest=${latest} next=${next}`), name);
    // 0.0.1 sorts below every published version, so latest would move backwards and the rc line stays above it.
    assert.ok(lines.includes(`::notice title=Lower than an existing dist-tag::${name}@0.0.1 is lower than latest (${latest}) and next (${next}); npm installs 0.0.1 by default once latest moves to it.`), name);
  }
  const written = readFileSync(summary, 'utf8');
  assert.match(written, /^### Registry preflight\n\n- @muxui\/schema@0\.0\.1: dist-tags latest=0\.6\.0-rc\.1 next=0\.6\.0-rc\.3\. \*\*Notice:\*\* @muxui\/schema@0\.0\.1 is lower than/u);
  assert.match(written, /The set publishes to `latest`\.\n$/u);

  // Each source base version sorts above every rc of its line, so it gets no notice.
  lines.splice(0);
  await npm.main('preflight-set', { MUXUI_RELEASE_VERSIONS: textOf(base) }, io);
  assert.deepEqual(lines.filter((line) => line.startsWith('::notice')), []);
  assert.equal(npm.lowerThanTags({ name: catalog, version: '2.5.0', state: { kind: 'later', latest: '2.1.0-rc.1', next: '3.0.0-rc.2' } }),
    '@muxui/catalog@2.5.0 is lower than next (3.0.0-rc.2); npm installs 2.5.0 by default once latest moves to it.');
  assert.equal(npm.lowerThanTags({ name: catalog, version: '3.0.0-rc.3', state: { kind: 'later', latest: '9.0.0', next: '9.0.0' } }), null, 'rc releases have their own ordering rule');

  // The rest of the preflight still holds: a version on the registry, an absent package, and any other dist-tag stop.
  const classify = (name, version, versionStatus, packument) => npm.classifyPreflight({ name, version, versionStatus, packument });
  const document = (tagSet, ...versions) => ({ 'dist-tags': tagSet, versions: Object.fromEntries(versions.map((version) => [version, {}])) });
  const today = document({ latest: '0.1.0-rc.1', next: '0.1.0-rc.7' }, '0.1.0-rc.1', '0.1.0-rc.7');
  assert.deepEqual(classify(react, '0.0.1', 404, today), { kind: 'later', latest: '0.1.0-rc.1', next: '0.1.0-rc.7' });
  assert.throws(() => classify(react, '0.0.1', 200, today), /@muxui\/react@0\.0\.1 is already on the registry/u);
  assert.throws(() => classify(react, '0.0.1', 404, document({ latest: '0.0.1', next: '0.1.0-rc.7' }, '0.0.1', '0.1.0-rc.7')), /is listed in the packument/u);
  assert.throws(() => classify(react, '0.0.1', 404, null), /@muxui\/react is absent, so a non-rc release cannot be its first publish/u);
  assert.throws(() => classify(react, '0.0.1', 404, document({ latest: '0.1.0-rc.1', next: '0.1.0-rc.7', beta: '0.1.0-rc.7' }, '0.1.0-rc.1', '0.1.0-rc.7')), /Expected exactly latest and next/u);
  assert.throws(() => classify(react, '0.0.1', 404, document({ latest: '0.1.0-rc.1' }, '0.1.0-rc.1')), /Expected exactly latest and next/u);
  assert.throws(() => classify(react, '0.0.1', 404, document({ latest: '0.1.0-rc.1', next: '0.1.0-rc.9' }, '0.1.0-rc.1')), /next points at 0\.1\.0-rc\.9, which is not a published version/u);
  await assert.rejects(npm.main('preflight-set', { MUXUI_RELEASE_VERSIONS: textOf({ ...low, [tooling]: '1.1.0-rc.5' }) }, io), /A release is all rc or all non-rc/u);
  assert.deepEqual(registry.writes, []);
});

test('the non-rc read-back is done when latest is the version and next is unchanged', () => {
  const recorded = { kind: 'later', latest: '0.1.0-rc.1', next: '0.1.0-rc.7' };
  const judge = (tags) => npm.judgeDistTags({ name: react, version: '0.0.1', recorded, packument: { 'dist-tags': tags } });
  assert.equal(judge({ latest: '0.0.1', next: '0.1.0-rc.7' }), 'done');
  assert.equal(judge({ latest: '0.1.0-rc.1', next: '0.1.0-rc.7' }), 'wait', 'the pre-publish state is still cached');
  for (const tags of [{ latest: '0.0.1', next: '0.0.1' }, { latest: '0.1.0-rc.1', next: '0.0.1' }, { latest: '0.0.1', next: '0.1.0-rc.8' }, { latest: '0.0.1', next: '0.1.0-rc.7', stable: '0.0.1' }]) {
    assert.throws(() => judge(tags), /Dist-tag drift: |Expected next=0\.1\.0-rc\.7 and latest=0\.0\.1/u, JSON.stringify(tags));
  }
  assert.throws(() => npm.judgeDistTags({ name: react, version: '0.0.1', recorded, packument: null }), /returned 404 after publishing over an existing package/u);
});

test('a non-rc release publishes every package to latest in order, leaves next, and reads each back', async () => {
  for (const versions of [low, base]) {
    const registry = createRegistry({ seed: todaysRegistry() });
    const candidate = candidateOf({ versions });
    assert.equal(candidate.manifest.publication.distTag, 'latest');
    const summary = join(scratch, `summary-${sequence += 1}`);
    writeFileSync(summary, '');
    // Every package exists, so the whole set publishes through OIDC and the token is never used.
    const { run, lines } = publishRun({ registry, candidate, environment: { GITHUB_STEP_SUMMARY: summary } });
    await run();
    assert.deepEqual(registry.writes, names.map((name) => ({ op: 'publish', name, version: versions[name], tag: 'latest', auth: 'oidc' })));
    for (const name of names) assert.deepEqual(registry.packument(name)['dist-tags'], { latest: versions[name], next: nextToday[name] }, name);
    assert.ok(lines.includes(`dist-tags: ${JSON.stringify({ latest: versions[react], next: nextToday[react] })}`));
    const written = readFileSync(summary, 'utf8');
    assert.match(written, /### Published to latest\n\n- @muxui\/schema@0\.(?:0\.1|6\.0): `sha512-/u);
    // The preflight's lower-than notices are in the summary as well as on the run: each 0.0.1 is below latest and next.
    const notices = written.split('\n').filter((line) => line.startsWith('**Notice:** '));
    assert.deepEqual(notices, versions === low
      ? names.map((name) => `**Notice:** ${name}@0.0.1 is lower than latest (${todaysRegistry()[name].tags.latest}) and next (${nextToday[name]}); npm installs 0.0.1 by default once latest moves to it.`)
      : []);
    assert.ok(npmCallsInstall(registry, versions), 'the post-publication check installed the four exact versions');
  }
});

const npmCallsInstall = (registry, versions) => registry.npmCalls.includes('install --ignore-scripts --no-audit --no-fund --legacy-peer-deps')
  && names.every((name) => registry.packument(name).versions[versions[name]] !== undefined);

test('the publish job publishes to the dist-tag its versions name, and refuses a manifest that names another', () => {
  const read = (candidate) => npm.readCandidateSet({ directory: candidate.directory, publishSet, versions: candidate.versions, revision: commit, expectedIntegrity: candidate.integrity });
  // Each package publishes to the verified manifest's dist-tag, which must be the one its versions name.
  for (const [versions, distTag] of [[low, 'latest'], [{}, 'next']]) {
    const candidate = candidateOf({ versions });
    assert.equal(candidate.manifest.publication.distTag, distTag);
    assert.deepEqual(read(candidate).map((entry) => entry.distTag), [distTag, distTag, distTag, distTag]);
  }
  // A dry run of a non-rc set cannot be promoted to next, nor an rc set to latest: the manifest's dist-tag must be the
  // versions' own, here and (with the manifest digest and each tarball's publishConfig.tag) in the prepare job.
  for (const [versions, forged] of [[low, 'next'], [{}, 'latest']]) {
    const candidate = candidateOf({ versions });
    const manifest = { ...candidate.manifest, publication: { ...candidate.manifest.publication, distTag: forged } };
    writeFileSync(join(candidate.directory, PORTFOLIO_MANIFEST_FILE), JSON.stringify(manifest));
    assert.throws(() => read(candidate), new RegExp(`Dist-tag mismatch|The release manifest publishes to "${forged}"`, 'u'));
    assert.throws(() => verifyCandidate({ directory: candidate.directory, publishSet, versions: candidate.versions, expectedSha512: candidate.integrity, sha: commit, tree, readCommitted }), /P2_1_MANIFEST_DIGEST_MISMATCH/u);
  }
});

test('a failed non-rc release fixes forward to the next patch, and its plan says where latest stands', async () => {
  const registry = createRegistry({ seed: todaysRegistry(), faults: { refuse: [tooling] } });
  const candidate = candidateOf({ versions: low });
  const summary = join(scratch, `summary-${sequence += 1}`);
  writeFileSync(summary, '');
  const { run, lines } = publishRun({ registry, candidate, environment: { GITHUB_STEP_SUMMARY: summary } });
  const error = await run().then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.deepEqual(error.progress.failed, { name: tooling, version: '0.0.1', phase: 'publish' });
  // The stopped run's summary keeps the preflight's lower-than notices too.
  assert.equal(readFileSync(summary, 'utf8').split('\n').filter((line) => line.startsWith('**Notice:** ')).length, 4);
  // schema and catalog moved latest; tooling and React did not.
  assert.deepEqual(registry.packument(schema)['dist-tags'], { latest: '0.0.1', next: '0.6.0-rc.3' });
  assert.deepEqual(registry.packument(react)['dist-tags'], { latest: '0.1.0-rc.1', next: '0.1.0-rc.7' });
  const plan = lines.filter((line) => /^- |^\d+\. |^Recovery plan/u.test(line));
  assert.deepEqual(plan.slice(1, 3), [
    `- ${schema}@0.0.1: healthy; ${readBack}; stays published and is not deprecated; the next release moves to 0.0.2`,
    `- ${catalog}@0.0.1: healthy; ${readBack}; stays published and is not deprecated; the next release moves to 0.0.2`,
  ]);
  assert.ok(plan.some((line) => /latest points wherever each attempted publish left it; no dist-tag is moved by hand, and only the next non-rc release moves latest again, with Andrew's explicit yes for that exact release/u.test(line)), plan.join('\n'));
  assert.ok(!plan.some((line) => /latest is not claimed or promoted/u.test(line)));

  // Settled outcomes plan the next non-rc release: published packages at the next patch, the rest at their version.
  const set = names.map((name) => ({ name, version: '0.0.1' }));
  const settled = npm.planRecovery({ set, assessed: [{ name: schema, state: 'healthy' }, { name: catalog, state: 'bad-bytes' }] });
  assert.equal(settled.nextVersions, `${schema}=0.0.2,${catalog}=0.0.2,${tooling}=0.0.1,${react}=0.0.1`);
  assert.deepEqual(settled.packages.map(({ deprecate }) => deprecate), [false, true, false, false]);
  assert.match(settled.steps.at(-1), /^latest points wherever each attempted publish left it/u);
  // That tuple is one non-rc release, so the next dry run accepts it.
  assert.deepEqual([...npm.parseVersionPairs(settled.nextVersions, publishSet).values()], ['0.0.2', '0.0.2', '0.0.1', '0.0.1']);
  // An rc plan keeps its own line about latest.
  assert.equal(npm.planRecovery({ set: [{ name: schema, version: first.schema }], assessed: [] }).steps.at(-1), 'latest is not claimed or promoted');
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog], 'recovery wrote nothing');
});

test('a tarball with a top-level tag is refused before the publish job, which would otherwise move that tag', async () => {
  // publishConfig.tag is latest, as the manifest's dist-tag is; the top-level tag says next.
  const candidate = candidateOf({ versions: low, edit: (files) => { files[schema]['package.json'].tag = 'next'; } });
  assert.equal(candidate.manifest.publication.distTag, 'latest');
  assert.throws(() => verifyCandidate({ directory: candidate.directory, publishSet, versions: candidate.versions, expectedSha512: candidate.integrity, sha: commit, tree, readCommitted }),
    /P2_1_MANIFEST_DIST_TAG_MISMATCH: @muxui\/schema carries a top-level tag "next"/u);

  // The publish job alone checks only the bytes against the manifest, so the prepare job's refusal is what stops it. The
  // fake registry publishes to the manifest's tag as npm does (`manifest.tag || defaultTag`), so it shows what would happen:
  // next moves to 0.0.1, latest stays, and the read-back stops the set.
  const registry = createRegistry({ seed: todaysRegistry() });
  const io = { ...registry.io(), publish: registry.publish };
  await assert.rejects(npm.main('publish-set', candidate.environment, io), (error) => error.title === 'Dist-tag drift' && /^Expected next=0\.6\.0-rc\.3 and latest=0\.0\.1; found \{"latest":"0\.6\.0-rc\.1","next":"0\.0\.1"\}/u.test(error.message));
  assert.deepEqual(registry.writes, [{ op: 'publish', name: schema, version: '0.0.1', tag: 'next', auth: 'oidc' }]);
});

test('a version collision at the preflight marks that version unavailable, and keeps no instruction to release it', async () => {
  // schema 0.0.1 is already on the registry, so the preflight stops before any write.
  const seed = todaysRegistry();
  seed[schema].versions['0.0.1'] = draftIntegrity('z');
  const registry = createRegistry({ seed });
  const candidate = candidateOf({ versions: low });
  const lines = [];
  const io = { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish };
  const error = await npm.main('publish-set', candidate.environment, io).then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.deepEqual(error.progress, {
    attempted: [], verified: [], failed: { name: schema, version: '0.0.1', phase: 'preflight' }, notices: [],
    taken: [{ name: schema, version: '0.0.1', reason: `Version exists: ${schema}@0.0.1 is already on the registry; never overwrite or republish.`, exists: true }],
  });
  assert.deepEqual(registry.writes, []);
  const plan = lines.filter((line) => /^- |^\d+\. |^Recovery plan|^Next release/u.test(line));
  assert.deepEqual(plan.slice(1, 5), [
    `- ${schema}@0.0.1: not-attempted; never attempted; 0.0.1 is unavailable: the registry does not admit it for the next release, so stop for a decision`,
    ...[catalog, tooling, react].map((name) => `- ${name}@0.0.1: not-attempted; never attempted; the next release keeps 0.0.1`),
  ]);
  assert.ok(plan.includes(`2. stop for a decision: the registry does not admit ${schema}@0.0.1 for the next release (Version exists: ${schema}@0.0.1 is already on the registry; never overwrite or republish.)`), plan.join('\n'));
  assert.ok(!plan.some((line) => line.startsWith('Next release:')));

  // The plan itself: a refused row has no next version, the others keep theirs, and the healthy and bad-bytes rows of a
  // refused next patch lose their instruction to move to it as well.
  const set = names.map((name) => ({ name, version: '0.0.1' }));
  const refusedPlan = npm.planRecovery({
    set,
    assessed: [{ name: schema, state: 'healthy' }, { name: catalog, state: 'bad-bytes' }],
    refused: [{ name: schema, version: '0.0.2', reason: 'taken' }, { name: catalog, version: '0.0.2', reason: 'taken' }],
  });
  assert.deepEqual(refusedPlan.packages.map(({ nextVersion, unavailable }) => [nextVersion, unavailable]), [[undefined, '0.0.2'], [undefined, '0.0.2'], ['0.0.1', undefined], ['0.0.1', undefined]]);
  assert.deepEqual(refusedPlan.packages.slice(0, 2).map(({ text }) => text), [
    `${readBack}; stays published and is not deprecated; 0.0.2 is unavailable: the registry does not admit it for the next release, so stop for a decision`,
    'published bad bytes; deprecate 0.0.1 (with Andrew\'s yes); 0.0.2 is unavailable: the registry does not admit it for the next release, so stop for a decision',
  ]);
  assert.equal(refusedPlan.nextVersions, null);
});

test('recovery calls a published package healthy only once a fresh read shows its dist-tags as the release expected', async () => {
  // A non-rc release: schema publishes, and its read-back finds next moved to the release version too, so the set stops.
  const registry = createRegistry({ seed: todaysRegistry() });
  const candidate = candidateOf({ versions: low });
  const lines = [];
  const io = {
    ...registry.io({ log: (line) => lines.push(line) }),
    publish: async (pkg, auth) => {
      await registry.publish(pkg, auth);
      registry.packument(pkg.name)['dist-tags'].next = pkg.version;
    },
  };
  const error = await npm.main('publish-set', candidate.environment, io).then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.equal(error.title, 'Dist-tag drift');
  assert.deepEqual(error.progress.failed, { name: schema, version: '0.0.1', phase: 'read-back' });
  assert.deepEqual(error.progress.attempted.map(({ recorded }) => recorded), [{ kind: 'later', latest: '0.6.0-rc.1', next: '0.6.0-rc.3' }], 'the preflight snapshot goes with the attempt');

  // The version document is healthy, but the tags are not what the release expected: no healthy row and no tuple.
  const row = lines.find((line) => line.startsWith(`- ${schema}@0.0.1: `));
  assert.equal(row, `- ${schema}@0.0.1: tags-unsettled; read back with the candidate integrity and SLSA provenance metadata, but its dist-tags are not what the release expected (Expected next=0.6.0-rc.3 and latest=0.0.1; found {"latest":"0.0.1","next":"0.0.1"}. Any dist-tag drift stops for a decision.); stop for a decision, re-check the registry until they are, move no dist-tag by hand, and deprecate nothing until then`);
  assert.ok(!lines.some((line) => line.includes('the next release moves to 0.0.2')));
  assert.ok(lines.some((line) => /re-check the registry until every package above is settled/u.test(line)));
  assert.ok(!lines.some((line) => line.startsWith('Next release:')), lines.join('\n'));

  // A registry still showing the pre-publish tags is not settled either.
  const stale = createRegistry({ seed: todaysRegistry() });
  stale.packument(schema).versions['0.0.1'] = registry.packument(schema).versions['0.0.1'];
  const [waiting] = await npm.assessAttempted(error.progress.attempted, stale.io());
  assert.deepEqual([waiting.state, waiting.bytes], ['tags-unsettled', 'healthy']);
  assert.match(waiting.reason, /^they do not show the publish yet: \{"latest":"0\.6\.0-rc\.1","next":"0\.6\.0-rc\.3"\}$/u);

  // Once a fresh read agrees (latest at the version, next back where the preflight saw it), the package is healthy and the
  // plan proposes the next release.
  registry.packument(schema)['dist-tags'].next = '0.6.0-rc.3';
  const assessed = await npm.assessAttempted(error.progress.attempted, registry.io());
  assert.deepEqual(assessed.map(({ name, state }) => [name, state]), [[schema, 'healthy']]);
  assert.equal(npm.planRecovery({ set: names.map((name) => ({ name, version: '0.0.1' })), assessed }).nextVersions, `${schema}=0.0.2,${catalog}=0.0.1,${tooling}=0.0.1,${react}=0.0.1`);
  // Bad bytes under drifted tags stop as well, and deprecate nothing until the tags are settled.
  const badBytes = npm.planRecovery({ set: [{ name: schema, version: '0.0.1' }], assessed: [{ name: schema, state: 'tags-unsettled', bytes: 'bad-bytes', reason: 'r' }] });
  assert.deepEqual([badBytes.packages[0].deprecate, badBytes.nextVersions], [false, null]);
  assert.match(badBytes.packages[0].text, /^published bad bytes, but its dist-tags are not what the release expected \(r\)/u);
  assert.deepEqual(registry.writes, [{ op: 'publish', name: schema, version: '0.0.1', tag: 'latest', auth: 'oidc' }], 'recovery wrote nothing');
});

test('recovery holds a published package to the dist-tags its final preflight reads, not only to the first read', async () => {
  // schema 0.0.1 published to latest over today's registry, and catalog stopped at its recheck: every outcome is settled.
  const registry = createRegistry({ seed: todaysRegistry() });
  const candidate = candidateOf({ versions: low });
  await registry.publish({ name: schema, version: '0.0.1', file: join(candidate.directory, tarballFileName(schema, '0.0.1')), distTag: 'latest' });
  const integrity = candidate.manifest.packages.find((record) => record.name === schema).integrity;
  const progress = {
    attempted: [{ name: schema, version: '0.0.1', integrity, recorded: { kind: 'later', latest: '0.6.0-rc.1', next: '0.6.0-rc.3' } }],
    failed: { name: catalog, version: '0.0.1', phase: 'recheck' },
  };
  const set = names.map((name) => ({ name, version: '0.0.1' }));
  const writes = structuredClone(registry.writes);
  assert.equal((await npm.recoverPublication({ set, progress }, registry.io())).nextVersions, `${schema}=0.0.2,${catalog}=0.0.1,${tooling}=0.0.1,${react}=0.0.1`);

  // The registry flaps: schema's first tag read in recovery is right, the next (the final preflight's) shows next at 0.0.1.
  let schemaReads = 0;
  const flapping = async (url, init) => {
    const response = await registry.fetch(url, init);
    if (url !== `${npm.REGISTRY}/${schema}`) return response;
    schemaReads += 1;
    if (schemaReads === 1) return response;
    const body = structuredClone(await response.json());
    body['dist-tags'].next = '0.0.1';
    return { status: 200, json: async () => body };
  };
  const plan = await npm.recoverPublication({ set, progress }, registry.io({ fetch: flapping }));
  assert.equal(schemaReads, 2, 'the fresh read, then the final preflight');
  assert.deepEqual(plan.packages.map(({ state }) => state), ['tags-unsettled', 'not-attempted', 'not-attempted', 'not-attempted']);
  assert.equal(plan.packages[0].text, 'read back with the candidate integrity and SLSA provenance metadata, but its dist-tags are not what the release expected (the final preflight read dist-tags {"latest":"0.0.1","next":"0.0.1"}; expected latest=0.0.1 next=0.6.0-rc.3); stop for a decision, re-check the registry until they are, move no dist-tag by hand, and deprecate nothing until then');
  assert.equal(plan.nextVersions, null);
  assert.ok(!plan.steps.some((step) => step.startsWith('prepare the next release')));
  assert.deepEqual(registry.writes, writes, 'recovery wrote nothing');
});

test('a version any read of the run saw on the registry stays unavailable, whatever a later read returns', async () => {
  const unavailable = (name) => `- ${name}@0.0.1: not-attempted; never attempted; 0.0.1 is unavailable: the registry does not admit it for the next release, so stop for a decision`;
  const exists = (name) => `stop for a decision: the registry does not admit ${name}@0.0.1 for the next release (Version exists: ${name}@0.0.1 is already on the registry; never overwrite or republish.)`;

  // (a) The preflight reads schema 0.0.1 on the registry (200) and stops; every later read is stale and shows it absent.
  const seed = todaysRegistry();
  seed[schema].versions['0.0.1'] = draftIntegrity('z');
  const registry = createRegistry({ seed });
  const stale = async (url, init) => {
    const response = await registry.fetch(url, init);
    if (url === `${npm.REGISTRY}/${schema}/0.0.1`) delete registry.packument(schema).versions['0.0.1'];
    return response;
  };
  const lines = [];
  const candidate = candidateOf({ versions: low });
  const error = await npm.main('publish-set', candidate.environment, { ...registry.io({ fetch: stale, log: (line) => lines.push(line) }), publish: registry.publish })
    .then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.deepEqual(error.progress.failed, { name: schema, version: '0.0.1', phase: 'preflight' });
  assert.equal(await npm.preflight('0.0.1', registry.io(), schema).then(({ kind }) => kind), 'later', 'a later read admits it');
  assert.ok(lines.includes(unavailable(schema)), lines.join('\n'));
  assert.ok(lines.includes(`2. ${exists(schema)}`));
  assert.ok(!lines.some((line) => line.startsWith('Next release:') || line.includes('the next release keeps 0.0.1') && line.startsWith(`- ${schema}@`)));
  assert.deepEqual(registry.writes, []);

  // (b) schema publishes and reads back; catalog's recheck then finds catalog 0.0.1 published by someone else; and
  // recovery's fresh read finds schema's next moved, so schema is unsettled. catalog's row still says its version is taken.
  const other = createRegistry({ seed: todaysRegistry() });
  const run = candidateOf({ versions: low });
  const catalogFile = join(run.directory, tarballFileName(catalog, '0.0.1'));
  const drifting = async (url, init) => {
    if (url === `${npm.REGISTRY}/${catalog}/0.0.1` && other.packument(catalog).versions['0.0.1']) other.packument(schema)['dist-tags'].next = '0.0.1';
    return other.fetch(url, init);
  };
  const io = {
    ...other.io({ fetch: drifting, log: (line) => lines.push(line) }),
    publish: async (pkg, auth) => {
      await other.publish(pkg, auth);
      if (pkg.name === schema) await other.publish({ name: catalog, version: '0.0.1', file: catalogFile, distTag: 'latest' });
    },
  };
  lines.splice(0);
  const stopped = await npm.main('publish-set', run.environment, io).then(() => assert.fail('the run should stop'), (failure) => failure);
  assert.deepEqual(stopped.progress.failed, { name: catalog, version: '0.0.1', phase: 'recheck' });
  const plan = lines.filter((line) => /^- |^\d+\. /u.test(line));
  assert.match(plan[0], new RegExp(`^- ${schema.replace('/', '\\/')}@0\\.0\\.1: tags-unsettled; `, 'u'));
  assert.deepEqual(plan.slice(1, 4), [unavailable(catalog), `- ${tooling}@0.0.1: not-attempted; never attempted; the next release keeps 0.0.1`, `- ${react}@0.0.1: not-attempted; never attempted; the next release keeps 0.0.1`]);
  assert.ok(plan.includes(`2. ${exists(catalog)}`), plan.join('\n'));
  assert.ok(!lines.some((line) => line.startsWith('Next release:')));
});

// A read that shows a version published is evidence: a failed read of the other endpoint, or a later stale read, never
// turns it back into an available version.
const respond = (status, body = null) => ({ status, json: async () => body });
const stoppedRun = (environment, io) => npm.main('publish-set', environment, io).then(() => assert.fail('the run should stop'), (failure) => failure);

test('a version either registry endpoint showed published stays unavailable, though the other failed and later reads are stale', async () => {
  for (const evidence of ['version document', 'package document']) {
    const seed = todaysRegistry();
    seed[schema].versions['0.0.1'] = draftIntegrity('z');
    const registry = createRegistry({ seed });
    const reads = { version: 0, packument: 0 };
    const fetch = async (url, init) => {
      if (url === `${npm.REGISTRY}/${schema}/0.0.1`) {
        reads.version += 1;
        if (reads.version > 1) return respond(404);
        if (evidence === 'package document') return respond(503);
      }
      if (url === `${npm.REGISTRY}/${schema}`) {
        reads.packument += 1;
        if (reads.packument === 1 && evidence === 'version document') return respond(503);
        if (reads.packument > 1) {
          const body = structuredClone(registry.packument(schema));
          delete body.versions['0.0.1'];
          return respond(200, body);
        }
      }
      return registry.fetch(url, init);
    };
    const lines = [];
    const error = await stoppedRun(candidateOf({ versions: low }).environment, { ...registry.io({ fetch, log: (line) => lines.push(line) }), publish: registry.publish });
    assert.equal(error.title, 'Version exists', evidence);
    assert.deepEqual(error.progress.taken.map(({ name, version }) => `${name}@${version}`), [`${schema}@0.0.1`], evidence);
    assert.ok(lines.includes(`- ${schema}@0.0.1: not-attempted; never attempted; 0.0.1 is unavailable: the registry does not admit it for the next release, so stop for a decision`), `${evidence}\n${lines.join('\n')}`);
    assert.ok(!lines.some((line) => line.startsWith('Next release:')), evidence);
    assert.deepEqual(registry.writes, [], evidence);
  }
});

test('a version the preflight recorded at a dist-tag is published, and recovery never proposes it', async () => {
  // schema's latest is 0.0.2. schema publishes 0.0.1; catalog's recheck cannot read the registry, so the set stops there,
  // and every later read of schema is stale: 0.0.2 is not found and not listed.
  const seed = todaysRegistry();
  seed[schema].versions['0.0.2'] = draftIntegrity('p');
  seed[schema].tags.latest = '0.0.2';
  const registry = createRegistry({ seed });
  let catalogReads = 0;
  let stale = false;
  const fetch = async (url, init) => {
    if (url === `${npm.REGISTRY}/${catalog}/0.0.1` && (catalogReads += 1) === 2) return respond(503);
    if (url === `${npm.REGISTRY}/${schema}/0.0.2`) {
      stale = true;
      return respond(404);
    }
    if (url === `${npm.REGISTRY}/${schema}` && stale) {
      const body = structuredClone(registry.packument(schema));
      delete body.versions['0.0.2'];
      return respond(200, body);
    }
    return registry.fetch(url, init);
  };
  const lines = [];
  const error = await stoppedRun(candidateOf({ versions: low }).environment, { ...registry.io({ fetch, log: (line) => lines.push(line) }), publish: registry.publish });
  assert.deepEqual(error.progress.failed, { name: catalog, version: '0.0.1', phase: 'recheck' });
  assert.equal(error.progress.attempted[0].recorded.latest, '0.0.2');
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema]);
  assert.ok(lines.some((line) => /^- @muxui\/schema@0\.0\.1: healthy; .*; 0\.0\.2 is unavailable: the registry does not admit it for the next release, so stop for a decision$/u.test(line)), lines.join('\n'));
  assert.ok(lines.some((line) => line.startsWith(`2. stop for a decision: the registry does not admit ${schema}@0.0.2 for the next release (Version exists: `)), lines.join('\n'));
  assert.ok(!lines.some((line) => line.startsWith('Next release:')), lines.join('\n'));
});

// One package published on each channel over today's registry, and the next release that follows it.
const rcAfterToday = { [schema]: '0.6.0-rc.4', [catalog]: '3.0.0-rc.3', [tooling]: '1.1.0-rc.5', [react]: '0.1.0-rc.8' };
async function publishedSchema({ tag, faults = {} }) {
  const versions = tag === 'latest' ? low : rcAfterToday;
  const registry = createRegistry({ seed: todaysRegistry(), faults });
  const candidate = candidateOf({ versions });
  const version = versions[schema];
  await registry.publish({ name: schema, version, file: join(candidate.directory, tarballFileName(schema, version)), distTag: tag });
  const { latest, next } = todaysRegistry()[schema].tags;
  const progress = {
    attempted: [{ name: schema, version, integrity: candidate.manifest.packages[0].integrity, recorded: { kind: 'later', latest, next } }],
    failed: { name: catalog, version: versions[catalog], phase: 'recheck' },
  };
  return { registry, version, follow: npm.fixForwardVersion(version, schema), progress, set: names.map((name) => ({ name, version: versions[name] })) };
}

test('a final preflight holds a published package to the dist-tags it read, even when it finds the proposed version taken', async () => {
  for (const tag of ['latest', 'next']) {
    for (const faults of [{}, { corrupt: [schema] }]) {
      const label = `${tag} ${JSON.stringify(faults)}`;
      const { registry, follow, progress, set } = await publishedSchema({ tag, faults });
      // Between recovery's first read and the final preflight, someone publishes the proposed version and moves the tag to it.
      const fetch = async (url, init) => {
        if (url === `${npm.REGISTRY}/${schema}/${follow}`) {
          const packument = registry.packument(schema);
          packument.versions[follow] = { ...packument.versions[set[0].version], version: follow };
          packument['dist-tags'][tag] = follow;
        }
        return registry.fetch(url, init);
      };
      const plan = await npm.recoverPublication({ set, progress }, registry.io({ fetch }));
      const [row] = plan.packages;
      assert.deepEqual([row.state, row.bytes, row.unavailable, row.deprecate], ['tags-unsettled', faults.corrupt ? 'bad-bytes' : 'healthy', follow, false], label);
      assert.match(row.text, new RegExp(`the final preflight read dist-tags .*"${tag}":"${follow.replaceAll('.', '\\.')}".*; ${follow.replaceAll('.', '\\.')} is unavailable: `, 'u'), label);
      assert.ok(!plan.steps.some((step) => /: published bad bytes; deprecate/u.test(step)), label);
      assert.equal(plan.nextVersions, null, label);
    }
  }
});

test('a final preflight that cannot read the proposed version leaves its availability unknown, and agreeing dist-tags keep the package healthy', async () => {
  for (const tag of ['latest', 'next']) {
    const { registry, follow, progress, set } = await publishedSchema({ tag });
    const reads = [];
    const fetch = async (url, init) => {
      if (url === `${npm.REGISTRY}/${schema}/${follow}`) return respond(503);
      if (url === `${npm.REGISTRY}/${schema}`) reads.push(structuredClone(registry.packument(schema)['dist-tags']));
      return registry.fetch(url, init);
    };
    const plan = await npm.recoverPublication({ set, progress }, registry.io({ fetch }));
    const [row] = plan.packages;
    assert.equal(reads.length, 2, tag);
    assert.deepEqual(reads[1], reads[0], tag);
    assert.deepEqual([row.state, row.unknown, row.unavailable, row.nextVersion], ['healthy', follow, undefined, undefined], tag);
    assert.match(row.text, new RegExp(`; whether ${follow.replaceAll('.', '\\.')} is available is unknown: the registry could not be read, so stop for a decision$`, 'u'), tag);
    assert.ok(plan.steps.includes(`stop for a decision: whether the registry admits ${schema}@${follow} for the next release is unknown (Registry read failed: Unexpected HTTP 503 reading ${schema}@${follow}.)`), plan.steps.join('\n'));
    assert.equal(plan.nextVersions, null, tag);
  }
});

test('recovery checks every row\'s proposed version, though another row already stopped the plan', async () => {
  // All four versions are already on the registry, at the release's own tag: the preflight stops at the first, and the
  // plan still reports all four collisions, as it did for an rc release before non-rc releases existed.
  for (const [tag, versions] of [['latest', low], ['next', rcAfterToday]]) {
    const seed = todaysRegistry();
    for (const name of names) {
      seed[name].versions[versions[name]] = draftIntegrity('t');
      seed[name].tags[tag] = versions[name];
    }
    const registry = createRegistry({ seed });
    const lines = [];
    const error = await stoppedRun(candidateOf({ versions }).environment, { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish });
    assert.deepEqual(error.progress.failed, { name: schema, version: versions[schema], phase: 'preflight' }, tag);
    assert.deepEqual(names.map((name) => lines.find((line) => line.startsWith(`- ${name}@`))), names.map((name) => `- ${name}@${versions[name]}: not-attempted; never attempted; ${versions[name]} is unavailable: the registry does not admit it for the next release, so stop for a decision`), tag);
    assert.equal(lines.filter((line) => /^\d+\. stop for a decision: the registry does not admit .* \(Version exists: /u.test(line)).length, 4, lines.join('\n'));
    assert.ok(!lines.some((line) => line.includes('the next release keeps') || line.startsWith('Next release:')), tag);
    assert.deepEqual(registry.writes, [], tag);
  }

  // tooling's refused publish leaves it unverified, and someone has since published @muxui/react's version: its row says so
  // rather than that the next release keeps it.
  const { registry, error } = await failedRun({ faults: { refuse: [tooling] } });
  registry.packument(react).versions[first.react] = { name: react, version: first.react, dist: { integrity: draftIntegrity('r') } };
  const plan = await npm.recoverPublication({ set: names.map((name) => ({ name, version: versionOf[name] })), progress: error.progress }, registry.io());
  assert.deepEqual(plan.packages.map(({ state, unavailable }) => [state, unavailable]), [['healthy', undefined], ['healthy', undefined], ['unverified', undefined], ['not-attempted', first.react]]);
  assert.equal(plan.nextVersions, null);
});

test('a version document without an integrity is unverified, not bad bytes, until its bytes can be compared', async () => {
  const { registry, version, progress, set } = await publishedSchema({ tag: 'latest' });
  delete registry.packument(schema).versions[version].dist.integrity;
  const plan = await npm.recoverPublication({ set, progress }, registry.io());
  const [row] = plan.packages;
  assert.deepEqual([row.state, row.deprecate, row.nextVersion], ['unverified', false, undefined]);
  assert.equal(row.text, 'the registry lists no integrity for it, so its bytes cannot be compared yet; stop for a decision, re-check the registry later, do not republish this version, and deprecate nothing until it is known');
  assert.ok(!plan.steps.some((step) => /deprecate \d/u.test(step)), plan.steps.join('\n'));
  assert.equal(plan.nextVersions, null);
});

test('a failed post-publication check is carried into the rows it names, and no row recommends a deprecation meanwhile', async () => {
  // npm audit signatures reports @muxui/react's attestation invalid: its row says the check failed on it, not that it is fine.
  const signatures = createRegistry({ seed: todaysRegistry() });
  signatures.auditFaults[react] = 'invalid';
  const lines = [];
  const error = await stoppedRun(candidateOf({ versions: low }).environment, { ...signatures.io({ log: (line) => lines.push(line) }), publish: signatures.publish });
  assert.deepEqual(error.progress.failed, { name: null, version: null, phase: 'verify', packages: [react], reason: error.message });
  const rows = lines.filter((line) => line.startsWith('- '));
  assert.deepEqual(rows.map((line) => line.split(';')[0]), [...[schema, catalog, tooling].map((name) => `- ${name}@0.0.1: healthy`), `- ${react}@0.0.1: check-failed`]);
  assert.equal(rows[3], `- ${react}@0.0.1: check-failed; read back with the candidate integrity and SLSA provenance metadata, but the post-publication check failed on it (${error.message}); stop for a decision, and deprecate nothing until the failure is understood`);
  assert.ok(!lines.some((line) => line.startsWith('Next release:')));

  // The clean install finds @muxui/schema at another integrity, and recovery then reads those bytes on the registry: the
  // row is the failed check's, with no deprecation instruction, and no step recommends one.
  const install = createRegistry({ seed: todaysRegistry() });
  const runNpm = (args, options) => {
    if (args[0] === 'install') install.packument(schema).versions['0.0.1'].dist.integrity = draftIntegrity('i');
    return install.npm(args, options);
  };
  lines.splice(0);
  const mismatch = await stoppedRun(candidateOf({ versions: low }).environment, { ...install.io({ runNpm, log: (line) => lines.push(line) }), publish: install.publish });
  assert.deepEqual(mismatch.progress.failed.packages, [schema]);
  const plan = await npm.recoverPublication({ set: names.map((name) => ({ name, version: '0.0.1' })), progress: mismatch.progress }, install.io());
  assert.deepEqual(plan.packages.map(({ state, bytes, deprecate }) => [state, bytes, deprecate]), [['check-failed', 'bad-bytes', false], ['healthy', undefined, false], ['healthy', undefined, false], ['healthy', undefined, false]]);
  assert.match(plan.packages[0].text, /^published bad bytes, but the post-publication check failed on it \(@muxui\/schema installed as 0\.0\.1 with sha512-i+==; expected 0\.0\.1 with sha512-.*\); stop for a decision, and deprecate nothing until the failure is understood$/u);
  assert.equal(plan.steps.filter((step) => /deprecate/u.test(step)).length, 1, plan.steps.join('\n'));
  assert.match(plan.steps[1], /^stop for a decision: the post-publication check failed on published versions; deprecate nothing until the failure is understood$/u);
  assert.equal(plan.nextVersions, null);
});

test('the read-back waits about 15 minutes for a version npm is still processing, and says so when it gives up', async () => {
  // npm accepts @muxui/react 0.0.1 and says it is being processed; it appears 8 minutes later, past the old 5-minute window.
  // The run uses the read-back's own window and interval; the fake clock moves only when the run sleeps.
  const window = { versionAttempts: undefined, tagAttempts: undefined, intervalMs: undefined };
  const registry = createRegistry({ seed: todaysRegistry(), faults: { delayed: { [react]: 8 * 60_000 } } });
  const lines = [];
  await npm.main('publish-set', candidateOf({ versions: low }).environment, { ...registry.io({ ...window, log: (line) => lines.push(line) }), publish: registry.publish });
  assert.deepEqual(registry.writes.map(({ name }) => name), names);
  assert.ok(lines.includes(`npm says ${react}@0.0.1 is being processed and may take a few minutes to become available; the read-back waits for it.`), lines.join('\n'));
  assert.ok(lines.filter((line) => line.startsWith(`Waiting for ${react}@0.0.1 `)).length > 20, 'it waited past the old 21 attempts');
  assert.ok(registry.now() >= 8 * 60_000);
  assert.ok(npmCallsInstall(registry, low), 'the post-publication check ran');

  // A version that takes longer than the window stops the set, and the stop message says npm was still processing it.
  const late = createRegistry({ seed: todaysRegistry(), faults: { delayed: { [react]: 20 * 60_000 } } });
  const error = await stoppedRun(candidateOf({ versions: low }).environment, { ...late.io(window), publish: late.publish });
  assert.equal(error.title, 'Registry propagation timeout');
  assert.equal(error.message, `${react}@0.0.1 did not appear after 61 attempts (about 15 minutes). npm said it is being processed and may take a few minutes to become available, so it has probably landed: re-check the registry before deciding anything, and never republish it.`);
  assert.deepEqual(error.progress.failed, { name: react, version: '0.0.1', phase: 'read-back' });
});
