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

// The rehearsal: a later package fails after earlier ones published. Recovery reports and stops; nothing is executed.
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

  // The report: schema and catalog match the candidate, the refused tooling publish needs a decision (npm may have accepted
  // the PUT), and React was never attempted. It proposes nothing and deprecates nothing, and recovery writes nothing.
  assert.deepEqual(error.report.packages.map(({ state }) => state), ['published, matches the candidate', 'published, matches the candidate', 'needs a decision', 'not attempted']);
  assert.ok(lines.includes(`- ${tooling}@${first.tooling}: needs a decision`), lines.join('\n'));
  assert.match(error.report.packages[2].reasons.join('\n'), /^the publish was attempted, and no read showed the version published$/u);
  assertDecisionOnly({ report: error.report, lines });
  assert.deepEqual(registry.writes.map(({ op, name }) => `${op} ${name}`), [`publish ${schema}`, `publish ${catalog}`], 'recovery wrote nothing');

  // Andrew decides from the report, once a later look at the registry settles tooling as never published, and prepares
  // the next release by hand: tooling and react keep their versions; the packages that did publish move to their next rc.
  // The tuple is verified again against a new manifest, and the first release's record is untouched.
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

test('E-P2.1-06 rehearsal: a failed read-back that finds other bytes needs a decision, and deprecates nothing', async () => {
  const { registry, error, lines } = await failedRun({ faults: { corrupt: [catalog] } });
  assert.equal(error.title, 'Registry integrity mismatch');
  assert.deepEqual(error.progress.failed, { name: catalog, version: first.catalog, phase: 'read-back' });
  // The set stopped at the bad package: tooling and react never published.
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog]);
  assert.deepEqual(error.report.packages.map(({ state }) => state), ['published, matches the candidate', 'needs a decision', 'not attempted', 'not attempted']);
  const bad = error.report.packages[1];
  assert.match(bad.reasons.join('\n'), /^a read showed another integrity: sha512-/u);
  assert.ok(bad.lines.some((line) => /^ {2}integrity: sha512-\S+; the candidate's is sha512-/u.test(line)), bad.lines.join('\n'));
  assertDecisionOnly({ report: error.report, lines });
});

test('E-P2.1-06 rehearsal: a read-back that cannot see the version, or sees it unattested, needs a decision', async () => {
  const lagging = await failedRun({ faults: { invisible: [tooling] } });
  assert.equal(lagging.error.title, 'Registry propagation timeout');
  assert.ok(lagging.lines.includes(`- ${tooling}@${first.tooling}: needs a decision`));
  assert.ok(lagging.lines.includes('  seen published: no read showed it'));
  const unattested = await failedRun({ faults: { unattested: [catalog] } });
  assert.equal(unattested.error.title, 'Provenance missing');
  assert.equal(unattested.error.report.packages[1].state, 'needs a decision');
  assert.ok(unattested.error.report.packages[1].reasons.includes('a version document showed no provenance metadata, or none could be read'));
  for (const { error, lines } of [lagging, unattested]) assertDecisionOnly({ report: error.report, lines });
  assert.deepEqual(lagging.registry.writes.map(({ name }) => name), [schema, catalog, tooling], 'recovery wrote nothing');
  assert.deepEqual(unattested.registry.writes.map(({ name }) => name), [schema, catalog], 'recovery wrote nothing');
});

test('E-P2.1-06 rehearsal: a publish that errored after npm accepted it needs a decision, and is never republished', async () => {
  const { registry, error, lines } = await failedRun({ faults: { landThenFail: [catalog] } });
  assert.deepEqual(error.progress.failed, { name: catalog, version: first.catalog, phase: 'publish' });
  assert.deepEqual(registry.writes.map(({ name }) => name), [schema, catalog], 'the publish landed, and nothing later was attempted');
  assert.deepEqual(error.report.packages.map(({ state }) => state), ['published, matches the candidate', 'needs a decision', 'not attempted', 'not attempted']);
  assert.ok(!lines.some((line) => line.includes('never published')), 'a 404 after an attempt is not "never published"');
  assertDecisionOnly({ report: error.report, lines });
  // Later the version is visible: a new report shows it matching the candidate, and publishing it again would collide.
  registry.reveal(catalog);
  const set = names.map((name) => ({ name, version: versionOf[name] }));
  const later = await npm.recoverPublication({ set, progress: error.progress }, registry.io());
  assert.deepEqual(later.packages.map(({ state }) => state), ['published, matches the candidate', 'published, matches the candidate', 'not attempted', 'not attempted']);
  await assert.rejects(npm.preflight(first.catalog, registry.io(), catalog), /@muxui\/catalog@3\.0\.0-rc\.1 is already on the registry/u);
});

test('a version someone else published since the preflight is reported, and nothing is proposed for it', async () => {
  // catalog has its rc.1; this release publishes its rc.2. After schema publishes, someone else publishes catalog 3.0.0-rc.2,
  // so catalog's recheck stops it before its publish: catalog was never attempted, and the registry holds its version.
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
  const row = error.report.packages[1];
  assert.equal(row.state, 'needs a decision');
  assert.deepEqual(row.reasons, ['this run did not publish it, but a read showed the version published']);
  assert.ok(lines.includes(`- ${catalog}@3.0.0-rc.2: needs a decision`), lines.join('\n'));
  assertDecisionOnly({ report: error.report, lines });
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

test('a release whose post-publication check fails stops after the publish, and the row it names needs a decision', async () => {
  const registry = createRegistry({ seed: reactHistory() });
  registry.auditFaults[react] = 'invalid';
  const { run, lines } = publishRun({ registry });
  const error = await run().then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.equal(error.title, 'Post-publication check failed');
  assert.deepEqual(error.progress.failed, { name: null, version: null, phase: 'verify', packages: [react], reason: error.message });
  assert.deepEqual(registry.writes.map(({ name }) => name), names, 'every package published and read back first');
  assert.ok(lines.includes(`- ${react}@${first.react}: needs a decision`), lines.join('\n'));
  assert.ok(lines.includes(`    - the post-publication check named it: ${error.message}`), lines.join('\n'));
  assert.deepEqual(error.report.packages.slice(0, 3).map(({ state }) => state), names.slice(0, 3).map(() => 'published, matches the candidate'));
  assertDecisionOnly({ report: error.report, lines });

  // A check that names no package (the install never succeeded) leaves every published row needing a decision.
  const install = createRegistry({ seed: reactHistory() });
  const failing = publishRun({ registry: install });
  const runNpm = (args, options) => (args[0] === 'install' ? { status: 1, stdout: '', stderr: 'npm error code E500' } : install.npm(args, options));
  const whole = await npm.main('publish-set', failing.run && candidateOf().environment, { ...install.io({ runNpm }), publish: install.publish }).then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.deepEqual(whole.progress.failed.packages, []);
  assert.ok(whole.report.packages.every(({ state, reasons }) => state === 'needs a decision' && reasons.some((reason) => reason.startsWith('the post-publication check failed for the whole set: '))));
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

test('a failed non-rc release reports the dist-tags each package was left with, and proposes nothing', async () => {
  const registry = createRegistry({ seed: todaysRegistry(), faults: { refuse: [tooling] } });
  const candidate = candidateOf({ versions: low });
  const summary = join(scratch, `summary-${sequence += 1}`);
  writeFileSync(summary, '');
  const { run, lines } = publishRun({ registry, candidate, environment: { GITHUB_STEP_SUMMARY: summary } });
  const error = await run().then(() => assert.fail('the run should stop'), (stopped) => stopped);
  assert.deepEqual(error.progress.failed, { name: tooling, version: '0.0.1', phase: 'publish' });
  // The stopped run's summary keeps the preflight's lower-than notices, and holds the report.
  const written = readFileSync(summary, 'utf8');
  assert.equal(written.split('\n').filter((line) => line.startsWith('**Notice:** ')).length, 4);
  assert.ok(written.includes('Recovery report (a report only;'));
  // schema and catalog moved latest; tooling and React did not, and each row says where its tags stand.
  assert.deepEqual(registry.packument(schema)['dist-tags'], { latest: '0.0.1', next: '0.6.0-rc.3' });
  assert.deepEqual(registry.packument(react)['dist-tags'], { latest: '0.1.0-rc.1', next: '0.1.0-rc.7' });
  assert.deepEqual(error.report.packages.map(({ state }) => state), ['published, matches the candidate', 'published, matches the candidate', 'needs a decision', 'not attempted']);
  assert.ok(lines.includes('  dist-tags: last read {"latest":"0.0.1","next":"0.6.0-rc.3"}; the preflight read latest=0.6.0-rc.1 next=0.6.0-rc.3'), lines.join('\n'));
  assert.ok(lines.includes('  dist-tags: last read {"latest":"0.1.0-rc.1","next":"0.1.0-rc.7"}; the preflight read latest=0.1.0-rc.1 next=0.1.0-rc.7'), lines.join('\n'));
  assertDecisionOnly({ report: error.report, lines });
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

test('a version collision at the preflight stops before any write, and the report shows where the version was seen', async () => {
  // schema 0.0.1 is already on the registry, so the preflight stops before any write.
  const seed = todaysRegistry();
  seed[schema].versions['0.0.1'] = draftIntegrity('z');
  const { registry, error, lines, report, row } = await stoppedReport({ seed });
  assert.deepEqual([error.progress.attempted, error.progress.verified, error.progress.failed, error.progress.notices], [[], [], { name: schema, version: '0.0.1', phase: 'preflight' }, []]);
  assert.deepEqual(registry.writes, []);
  assert.deepEqual(row(schema).seen, ['the version document answered 200', 'the package document listed it']);
  assert.deepEqual(report.packages.map(({ state }) => state), ['needs a decision', 'not attempted', 'not attempted', 'not attempted']);
  assert.ok(lines.includes(`- ${schema}@0.0.1: needs a decision`) && lines.includes(`- ${catalog}@0.0.1: not attempted`), lines.join('\n'));
  assert.ok(lines.includes('  dist-tags: last read {"latest":"2.1.0-rc.1","next":"3.0.0-rc.2"}; the preflight read nothing (it stopped before this package)'), lines.join('\n'));
  assertDecisionOnly({ report, lines });
});

test('a published package whose read-back saw dist-tag drift needs a decision, even once the tags read clean', async () => {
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
  const [schemaRow] = error.report.packages;
  assert.equal(schemaRow.state, 'needs a decision');
  assert.deepEqual(schemaRow.reasons, ['the last dist-tags read are not what the publish leaves (latest=0.0.1 next=0.6.0-rc.3)']);
  // The drifted tags were the last read, so they are not repeated as an earlier drift.
  assertDecisionOnly({ report: error.report, lines });

  // A fresh read agrees (latest at the version, next back where the preflight saw it), but the drift the run saw stays.
  registry.packument(schema)['dist-tags'].next = '0.6.0-rc.3';
  const set = candidate.manifest.packages.map(({ name, version, integrity }) => ({ name, version, integrity }));
  const settled = await npm.recoverPublication({ set, progress: error.progress }, registry.io());
  assert.equal(settled.packages[0].state, 'needs a decision');
  assert.deepEqual(settled.packages[0].reasons, ['a read showed dist-tags that are neither the preflight\'s nor what the publish leaves: {"latest":"0.0.1","next":"0.0.1"}']);
  assert.deepEqual(registry.writes, [{ op: 'publish', name: schema, version: '0.0.1', tag: 'latest', auth: 'oidc' }], 'recovery wrote nothing');
});

// A read that shows a version published is evidence: a failed read of the other endpoint, or a later stale read, never
// turns it back into an available version.
const respond = (status, body = null) => ({ status, json: async () => body });
const stoppedRun = (environment, io) => npm.main('publish-set', environment, io).then(() => assert.fail('the run should stop'), (failure) => failure);

test('a version either registry endpoint showed published is reported, though the other failed and later reads are stale', async () => {
  for (const [evidence, where] of [['version document', 'the version document answered 200'], ['package document', 'the package document listed it']]) {
    const seed = todaysRegistry();
    seed[schema].versions['0.0.1'] = draftIntegrity('z');
    const reads = { version: 0, packument: 0 };
    const { registry, error, lines, report, row } = await stoppedReport({
      seed,
      io: (fake) => ({
        fetch: async (url, init) => {
          if (url === `${npm.REGISTRY}/${schema}/0.0.1`) {
            reads.version += 1;
            if (reads.version > 1) return respond(404);
            if (evidence === 'package document') return respond(503);
          }
          if (url === `${npm.REGISTRY}/${schema}`) {
            reads.packument += 1;
            if (reads.packument === 1 && evidence === 'version document') return respond(503);
            if (reads.packument > 1) {
              const body = structuredClone(fake.packument(schema));
              delete body.versions['0.0.1'];
              return respond(200, body);
            }
          }
          return fake.fetch(url, init);
        },
      }),
    });
    assert.equal(error.title, 'Version exists', evidence);
    assert.deepEqual(row(schema).seen, [where], evidence);
    assert.equal(row(schema).state, 'needs a decision', evidence);
    assertDecisionOnly({ report, lines });
    assert.deepEqual(registry.writes, [], evidence);
  }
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

test('a version document without an integrity needs a decision until its bytes can be compared', async () => {
  const { registry, version, progress, set } = await publishedSchema({ tag: 'latest' });
  delete registry.packument(schema).versions[version].dist.integrity;
  const report = await npm.recoverPublication({ set, progress }, registry.io());
  const [row] = report.packages;
  assert.equal(row.state, 'needs a decision');
  assert.deepEqual(row.reasons, ['a version document showed no integrity, or none could be read']);
  assert.deepEqual(report.steps, decisionSteps);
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

// ---------------------------------------------------------------------------
// The recovery report: what this run's reads showed of each package, and one set of steps that stop for a decision.

const decisionSteps = [
  'stop: publish nothing more from this run',
  'republish no version, whatever a later read shows',
  'move no dist-tag by hand',
  'deprecate nothing until Andrew decides',
  'prepare the next release by hand from the registry state above, with a new dry run and a new release manifest',
];
/** A stopped publish run over `seed` (today's registry by default): its error, printed lines, report, and registry. */
async function stoppedReport({ seed = todaysRegistry(), faults, versions = low, io = {}, change } = {}) {
  const registry = createRegistry({ seed, faults });
  change?.(registry);
  const lines = [];
  const options = typeof io === 'function' ? io(registry) : io;
  const error = await stoppedRun(candidateOf({ versions }).environment, { ...registry.io({ log: (line) => lines.push(line), ...options }), publish: options.publish ?? registry.publish });
  const row = (name) => error.report.packages.find((entry) => entry.name === name);
  return { registry, error, lines, report: error.report, row };
}
/** The report proposes nothing: its steps are the fixed decision steps, and no line names a next version or a deprecation. */
function assertDecisionOnly({ report, lines }) {
  assert.deepEqual(report.steps, decisionSteps);
  const printed = lines.slice(lines.findIndex((line) => line.startsWith('Recovery report'))).join('\n');
  assert.ok(printed.startsWith('Recovery report'), lines.join('\n'));
  assert.doesNotMatch(printed, /Next release|MUXUI_RELEASE_VERSIONS=|moves to|keeps \d|deprecate (?!nothing)/u, printed);
}

test('recovery reports what the reads showed when an earlier read listed the version after it, and proposes nothing', async () => {
  for (const [tag, versions] of [['latest', low], ['next', rcAfterToday]]) {
    // schema's next version is already listed; schema publishes, catalog's recheck cannot read the registry, and from
    // then on schema's package document no longer lists that next version.
    const follow = npm.fixForwardVersion(versions[schema], schema);
    const seed = todaysRegistry();
    seed[schema].versions[follow] = draftIntegrity('f');
    let catalogReads = 0;
    let stale = false;
    const { registry, error, lines, report, row } = await stoppedReport({
      seed,
      versions,
      io: (fake) => ({
        fetch: async (url, init) => {
          if (url === `${npm.REGISTRY}/${catalog}/${versions[catalog]}` && (catalogReads += 1) === 2) {
            stale = true;
            return respond(503);
          }
          const response = await fake.fetch(url, init);
          if (url !== `${npm.REGISTRY}/${schema}` || !stale) return response;
          const body = structuredClone(await response.json());
          delete body.versions[follow];
          return respond(200, body);
        },
      }),
    });
    assert.deepEqual(error.progress.failed, { name: catalog, version: versions[catalog], phase: 'recheck' }, tag);
    assert.deepEqual(registry.writes.map(({ name }) => name), [schema], tag);
    assert.deepEqual(report.packages.map(({ state }) => state), ['published, matches the candidate', 'not attempted', 'not attempted', 'not attempted'], tag);
    assert.ok(lines.includes(`- ${schema}@${versions[schema]}: published, matches the candidate`), lines.join('\n'));
    assert.ok(!lines.join('\n').includes(follow), `${tag}: the report never names ${follow}`);
    assert.deepEqual(row(schema).reasons, []);
    assertDecisionOnly({ report, lines });
  }
});

test('a version document that answered 200 with a body that cannot be parsed still shows the version published', async () => {
  let schemaReads = 0;
  const { registry, error, lines, report, row } = await stoppedReport({
    io: (fake) => ({
      fetch: async (url, init) => (url === `${npm.REGISTRY}/${schema}/0.0.1` && (schemaReads += 1) === 1
        ? { status: 200, json: async () => { throw new SyntaxError('truncated response'); } }
        : fake.fetch(url, init)),
    }),
  });
  assert.equal(error.title, 'Version exists');
  assert.deepEqual(registry.writes, []);
  assert.equal(row(schema).state, 'needs a decision');
  assert.ok(row(schema).seen.includes('the version document answered 200'), JSON.stringify(row(schema)));
  assert.match(row(schema).reasons.join('\n'), /this run did not publish it, but a read showed the version published/u);
  assert.deepEqual(report.packages.slice(1).map(({ state }) => state), ['not attempted', 'not attempted', 'not attempted']);
  assertDecisionOnly({ report, lines });
});

test('every package a failed post-publication check names reaches its row, whatever a later read shows', async () => {
  // One audit reports schema's signature invalid and React's missing: both rows need a decision, the others match.
  const mixed = await stoppedReport({ change: (registry) => Object.assign(registry.auditFaults, { [schema]: 'invalid', [react]: 'missing' }) });
  assert.deepEqual(mixed.error.progress.failed.packages, [schema, react]);
  assert.deepEqual(mixed.report.packages.map(({ state }) => state), ['needs a decision', 'published, matches the candidate', 'published, matches the candidate', 'needs a decision']);
  for (const name of [schema, react]) assert.match(mixed.row(name).reasons.join('\n'), /the post-publication check named it: /u, name);
  assertDecisionOnly(mixed);

  // React's audit fails, then every later read of its version document fails: the row keeps the named failure.
  let audited = false;
  const unreadable = await stoppedReport({
    change: (registry) => { registry.auditFaults[react] = 'invalid'; },
    io: (fake) => ({
      runNpm: (args, options) => { const result = fake.npm(args, options); if (args[0] === 'audit') audited = true; return result; },
      fetch: async (url, init) => (audited && url === `${npm.REGISTRY}/${react}/0.0.1` ? respond(503) : fake.fetch(url, init)),
    }),
  });
  const reasons = unreadable.row(react).reasons.join('\n');
  assert.match(reasons, /the post-publication check named it: npm audit signatures found invalid signatures or attestations: @muxui\/react@0\.0\.1/u);
  assert.match(reasons, /the last read of the version document answered HTTP 503/u);
  assertDecisionOnly(unreadable);

  // The audit names only React, and schema's bytes change after it: schema's row shows the other integrity, not the check.
  const other = await stoppedReport({
    change: (registry) => { registry.auditFaults[react] = 'invalid'; },
    io: (fake) => ({
      runNpm: (args, options) => {
        const result = fake.npm(args, options);
        if (args[0] === 'audit') fake.packument(schema).versions['0.0.1'].dist.integrity = draftIntegrity('b');
        return result;
      },
    }),
  });
  const schemaReasons = other.row(schema).reasons.join('\n');
  assert.equal(other.row(schema).state, 'needs a decision');
  assert.match(schemaReasons, /a read showed another integrity: sha512-b+==/u);
  assert.doesNotMatch(schemaReasons, /post-publication check/u);
  assertDecisionOnly(other);
});

test('other bytes, an unreadable package document, or a publish no read showed each need a decision, and nothing is deprecated', async () => {
  // schema publishes other bytes: its read-back stops the set.
  const bad = await stoppedReport({ faults: { corrupt: [schema] } });
  assert.equal(bad.error.title, 'Registry integrity mismatch');
  assert.equal(bad.row(schema).state, 'needs a decision');
  assert.match(bad.row(schema).reasons.join('\n'), /a read showed another integrity: /u);
  assertDecisionOnly(bad);

  // schema publishes the candidate, catalog's recheck fails, and recovery cannot read schema's package document.
  let failedRecheck = false;
  let catalogReads = 0;
  const unreadable = await stoppedReport({
    io: (fake) => ({
      fetch: async (url, init) => {
        if (url === `${npm.REGISTRY}/${catalog}/0.0.1` && (catalogReads += 1) === 2) {
          failedRecheck = true;
          return respond(503);
        }
        return failedRecheck && url === `${npm.REGISTRY}/${schema}` ? respond(503) : fake.fetch(url, init);
      },
    }),
  });
  assert.equal(unreadable.row(schema).state, 'needs a decision');
  assert.match(unreadable.row(schema).reasons.join('\n'), /the last read of the package document answered HTTP 503/u);
  assertDecisionOnly(unreadable);

  // catalog's publish is refused while schema's bytes change on the registry: neither row recommends anything.
  const cross = await stoppedReport({
    faults: { refuse: [catalog] },
    io: (fake) => ({
      publish: async (pkg, auth) => {
        if (pkg.name === catalog) fake.packument(schema).versions['0.0.1'].dist.integrity = draftIntegrity('x');
        return fake.publish(pkg, auth);
      },
    }),
  });
  assert.deepEqual(cross.error.progress.failed, { name: catalog, version: '0.0.1', phase: 'publish' });
  assert.deepEqual(cross.report.packages.map(({ state }) => state), ['needs a decision', 'needs a decision', 'not attempted', 'not attempted']);
  assert.match(cross.row(catalog).reasons.join('\n'), /the publish was attempted, and no read showed the version published/u);
  assertDecisionOnly(cross);
  for (const { registry } of [bad, unreadable, cross]) assert.ok(registry.writes.length <= 2);
});

test('a set whose four versions are already on the registry reports all four, and writes nothing', async () => {
  for (const [tag, versions] of [['latest', low], ['next', rcAfterToday]]) {
    const seed = todaysRegistry();
    for (const name of names) {
      seed[name].versions[versions[name]] = draftIntegrity('t');
      seed[name].tags[tag] = versions[name];
    }
    const { registry, report, lines, row } = await stoppedReport({ seed, versions });
    assert.deepEqual(report.packages.map(({ state }) => state), names.map(() => 'needs a decision'), tag);
    assert.deepEqual(row(react).seen, ['the version document answered 200', 'the package document listed it', `the ${tag} dist-tag pointed at it`], tag);
    assert.deepEqual(registry.writes, [], tag);
    assertDecisionOnly({ report, lines });
  }
});

test('the dist-tag wait lasts about 15 minutes after the version appears, and a timeout repeats npm\'s processing notice', async () => {
  // The version appears at once and its dist-tags 14 minutes after the publish: the run waits and passes.
  const window = { versionAttempts: undefined, tagAttempts: undefined, intervalMs: undefined };
  const registry = createRegistry({ seed: todaysRegistry(), faults: { delayedTags: { [react]: 14 * 60_000 } } });
  const lines = [];
  await npm.main('publish-set', candidateOf({ versions: low }).environment, { ...registry.io({ ...window, log: (line) => lines.push(line) }), publish: registry.publish });
  assert.ok(lines.filter((line) => line.startsWith(`Waiting for ${react} dist-tags latest=0.0.1 `)).length > 41, 'it waited past the old dist-tag window');

  // Dist-tags that take longer stop the set, and when npm said the package is being processed, the stop message says so.
  const late = createRegistry({ seed: todaysRegistry(), faults: { delayed: { [react]: 0 }, delayedTags: { [react]: 20 * 60_000 } } });
  const error = await stoppedRun(candidateOf({ versions: low }).environment, { ...late.io(window), publish: late.publish });
  assert.equal(error.title, 'Registry propagation timeout');
  assert.match(error.message, /^@muxui\/react dist-tags latest=0\.0\.1 did not appear after 61 attempts \(about 15 minutes\)\. npm said it is being processed /u);
});

test('the publish job stops in time to print the report inside the job limit, however slow the registry', async () => {
  // Every request takes 8 seconds, and each version and its dist-tags appear late but inside their windows: without a
  // deadline the set would take over 180 minutes. publish-set stops by 175 (the limit less the report's reserve).
  const delayed = Object.fromEntries(names.map((name) => [name, 23 * 60_000]));
  const delayedTags = Object.fromEntries(names.map((name) => [name, 46 * 60_000]));
  const registry = createRegistry({ seed: todaysRegistry(), faults: { delayed, delayedTags }, latencyMs: 8_000 });
  const lines = [];
  const error = await stoppedRun(candidateOf({ versions: low }).environment, {
    ...registry.io({ versionAttempts: undefined, tagAttempts: undefined, intervalMs: undefined, log: (line) => lines.push(line) }), publish: registry.publish,
  });
  assert.equal(error.title, 'Publication deadline');
  assert.match(error.message, /^The publish job's 180-minute limit leaves too little time while waiting for @muxui\/react /u);
  assert.ok(registry.now() >= 170 * 60_000 && registry.now() <= 180 * 60_000, `the report finished at ${registry.now() / 60_000} minutes`);
  assert.ok(lines.some((line) => line.startsWith('Recovery report')), lines.join('\n'));
  assert.deepEqual(error.report.steps, decisionSteps);
});

test('npm publish output is watched as it streams: a bounded tail, and npm\'s processing notice even when split across chunks', () => {
  const watcher = npm.publishOutputWatcher(64);
  watcher.take(Buffer.from('npm notice Publishing to https://registry.npmjs.org/ with tag latest\n'));
  assert.equal(watcher.processing, false);
  watcher.take(Buffer.from('npm notice Your package is being proc'));
  watcher.take(Buffer.from('essed and may take a few minutes to become available\n'));
  assert.equal(watcher.processing, true);
  assert.ok(watcher.tail.length <= 64 && watcher.tail.endsWith('to become available\n'));
});

// ---------------------------------------------------------------------------
// Evidence that a row does not match the candidate stays in the row, whatever a later read shows.

test('a dist-tag drift a read-back saw stays a reason after a later read shows the tags clean', async () => {
  for (const [tag, versions] of [['latest', low], ['next', rcAfterToday]]) {
    let drifted = false;
    const { error, lines, report, row } = await stoppedReport({
      versions,
      io: (fake) => ({
        fetch: async (url, init) => {
          const response = await fake.fetch(url, init);
          if (drifted || fake.writes.length !== 1 || url !== `${npm.REGISTRY}/${schema}`) return response;
          // The read-back's first read of schema's tags shows the other tag moved to the release version too.
          drifted = true;
          const body = structuredClone(await response.json());
          body['dist-tags'][tag === 'next' ? 'latest' : 'next'] = versions[schema];
          return respond(200, body);
        },
      }),
    });
    assert.equal(error.title, 'Dist-tag drift', tag);
    assert.equal(row(schema).state, 'needs a decision', tag);
    assert.deepEqual(row(schema).reasons.map((reason) => reason.split(':')[0]), ['a read showed dist-tags that are neither the preflight\'s nor what the publish leaves'], tag);
    assertDecisionOnly({ report, lines });
  }
});

test('an unusable or contradicting final document is not a match', async () => {
  const cases = [
    ['version document null', (url) => url === `${npm.REGISTRY}/${schema}/0.0.1`, () => respond(200, null), /^the last read of the version document answered 200 with no usable document/u],
    ['package document null', (url) => url === `${npm.REGISTRY}/${schema}`, () => respond(200, null), /^the last read of the package document answered 200 with no usable document/u],
    ['package document lists another integrity', (url) => url === `${npm.REGISTRY}/${schema}`, (body) => {
      body.versions['0.0.1'].dist.integrity = draftIntegrity('d');
      return respond(200, body);
    }, /^a read showed another integrity: sha512-d+==$/u],
    ['package document omits the version', (url) => url === `${npm.REGISTRY}/${schema}`, (body) => {
      delete body.versions['0.0.1'];
      return respond(200, body);
    }, /^the last read of the package document did not list the version$/u],
  ];
  for (const [label, matches, answer, reason] of cases) {
    // schema publishes; catalog's publish is refused, and recovery's reads of schema get the document under test.
    let recovering = false;
    const { error, report, lines, row } = await stoppedReport({
      faults: { refuse: [catalog] },
      io: (fake) => ({
        publish: async (pkg, auth) => {
          if (pkg.name === catalog) recovering = true;
          return fake.publish(pkg, auth);
        },
        fetch: async (url, init) => {
          const response = await fake.fetch(url, init);
          return recovering && matches(url) ? answer(structuredClone(await response.json())) : response;
        },
      }),
    });
    assert.equal(error.progress.failed.name, catalog, label);
    assert.equal(row(schema).state, 'needs a decision', label);
    assert.ok(row(schema).reasons.some((entry) => reason.test(entry)), `${label}: ${row(schema).reasons.join('; ')}`);
    assertDecisionOnly({ report, lines });
  }

  // A body that could not be parsed in the middle of a read-back, followed by good reads, is no evidence against the row.
  let truncated = false;
  const { row } = await stoppedReport({
    faults: { refuse: [catalog] },
    io: (fake) => ({
      fetch: async (url, init) => {
        if (!truncated && fake.writes.length === 1 && url === `${npm.REGISTRY}/${schema}/0.0.1`) {
          truncated = true;
          return { status: 200, json: async () => { throw new SyntaxError('truncated body'); } };
        }
        return fake.fetch(url, init);
      },
    }),
  });
  assert.ok(truncated);
  assert.equal(row(schema).state, 'published, matches the candidate');
});

// ---------------------------------------------------------------------------
// The report prints inside the publish job's time limit, measured from the job's start.

test('the report prints inside the job limit, with the job\'s setup before publish-set counted', async () => {
  // The review's fake clock: npm publish takes 3, 3, 3.3 and 10 minutes; every read 8 seconds (29 for React's once three
  // packages are out); each npm command of the check 5 minutes; the first three versions and their dist-tags appear only at
  // the 61st read. The job spent 8 minutes before publish-set started. Without a deadline from the job's start the report
  // finished at 172m21s after publish-set started, past the limit.
  const setup = 8 * 60_000;
  const timings = [180, 180, 199, 599];
  const published = new Set();
  const reads = new Map();
  let elapsed = 0;
  const { error, lines, report } = await stoppedReport({
    change: (fake) => { fake.auditFaults[react] = 'invalid'; },
    io: (fake) => ({
      startedAt: -setup,
      now: () => elapsed,
      sleep: async (ms) => { elapsed += ms; },
      versionAttempts: undefined,
      tagAttempts: undefined,
      intervalMs: undefined,
      publish: async (pkg, auth) => {
        elapsed += 1000 * timings[published.size];
        published.add(pkg.name);
        return fake.publish(pkg, auth);
      },
      runNpm: (args, options) => {
        elapsed += 299_000;
        return fake.npm(args, options);
      },
      fetch: async (url, init) => {
        const name = names.find((candidate) => url === `${npm.REGISTRY}/${candidate}` || url === `${npm.REGISTRY}/${candidate}/0.0.1`);
        elapsed += name === react && published.size >= 3 ? 29_000 : 8_000;
        const response = await fake.fetch(url, init);
        if (!published.has(name) || name === react) return response;
        const count = (reads.get(url) ?? 0) + 1;
        reads.set(url, count);
        if (count >= 61) return response;
        if (url.endsWith('/0.0.1')) return respond(404);
        return respond(200, { ...(await response.json()), 'dist-tags': todaysRegistry()[name].tags });
      },
    }),
  });
  assert.equal(error.title, 'Publication deadline', error.message);
  assert.ok(lines.at(-1).startsWith('5. '), 'the report printed');
  assert.ok(setup + elapsed <= npm.PUBLISH_JOB_MINUTES * 60_000, `the report finished ${(setup + elapsed) / 60_000} minutes into the job`);
  assert.deepEqual(report.steps, decisionSteps);
});

test('every wait checks the deadline before its first attempt, and every publish and npm command before it starts', async () => {
  // A wait with no time left makes no attempt at all.
  let attempts = 0;
  await assert.rejects(
    npm.poll('the version', async () => { attempts += 1; }, { attempts: 3, intervalMs: 0, deadline: 10, now: () => 10, sleep: async () => {}, log: () => {} }),
    (error) => error.title === 'Publication deadline',
  );
  assert.equal(attempts, 0);

  // A job with less time left than a publish may take before the report must print writes nothing, and still reports.
  const registry = createRegistry({ seed: todaysRegistry() });
  const lines = [];
  const error = await stoppedRun(candidateOf({ versions: low }).environment, { ...registry.io({ startedAt: -170 * 60_000, log: (line) => lines.push(line) }), publish: registry.publish });
  assert.equal(error.title, 'Publication deadline');
  assert.match(error.message, /before @muxui\/schema@0\.0\.1 was published/u);
  assert.deepEqual(registry.writes, []);
  assert.deepEqual(error.report.packages.map(({ state }) => state), names.map(() => 'not attempted'));

  // The post-publication check runs no npm command it has no time for.
  const { registry: published, packages } = publishedRegistry();
  await assert.rejects(npm.verifyPublished({ packages, sourceCommit: commit, run: published.npm, deadline: 60_000, now: () => 0, log: () => {} }), (failure) => failure.title === 'Publication deadline');
  assert.deepEqual(published.npmCalls, []);
});

test('a publish still running at its time limit gets SIGTERM, then SIGKILL, and never holds the job', async () => {
  const sink = { write: () => true };
  const directory = mkdtempSync(join(scratch, 'child-'));
  // A child that ignores SIGTERM after npm says the package is being processed.
  const stubborn = join(directory, 'stubborn.pid');
  const started = Date.now();
  const error = await npm.spawnPublish(process.execPath, ['-e', `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(${JSON.stringify(stubborn)}, String(process.pid)); process.stderr.write('npm notice Your package is being processed and may take a few minutes to become available\\n'); setInterval(() => {}, 1000);`], { timeoutMs: 1_000, graceMs: 300, stdout: sink, stderr: sink })
    .then(() => assert.fail('it should stop'), (failure) => failure);
  assert.match(error.message, /^npm publish did not finish within its time limit and was stopped/u);
  assert.equal(error.processing, true);
  assert.ok(Date.now() - started < 5_000);
  assert.throws(() => process.kill(Number(readFileSync(stubborn, 'utf8')), 0), { code: 'ESRCH' }, 'the child is gone');

  // A child that exits but leaves a grandchild holding its output open settles soon after its exit.
  const holder = join(directory, 'holder.pid');
  const startedHolder = Date.now();
  const result = await npm.spawnPublish(process.execPath, ['-e', `const child = require('node:child_process').spawn('sleep', ['30'], { stdio: 'inherit' }); require('node:fs').writeFileSync(${JSON.stringify(holder)}, String(child.pid)); process.exit(0);`], { timeoutMs: 10_000, graceMs: 300, stdout: sink, stderr: sink });
  try {
    assert.deepEqual(result, { processing: false });
    assert.ok(Date.now() - startedHolder < 5_000);
  } finally {
    process.kill(Number(readFileSync(holder, 'utf8')));
  }
});

// ---------------------------------------------------------------------------
// Only a stopped publication enters recovery, and recovery always has what the run attempted.

test('a summary that cannot be written after a complete publish reports itself, and is not a recovery', async () => {
  const registry = createRegistry({ seed: todaysRegistry() });
  const lines = [];
  // The step summary path is a directory, so writing it fails.
  const environment = { ...candidateOf({ versions: low }).environment, GITHUB_STEP_SUMMARY: scratch };
  const error = await npm.main('publish-set', environment, { ...registry.io({ log: (line) => lines.push(line) }), publish: registry.publish })
    .then(() => assert.fail('the summary write should fail'), (failure) => failure);
  assert.equal(error.code, 'EISDIR');
  assert.equal(error.report, undefined);
  assert.equal(registry.writes.length, 4);
  assert.ok(!lines.some((line) => line.startsWith('Recovery report') || line.includes('not attempted')), lines.join('\n'));
});

test('recovery has the run\'s attempts whatever stops it, and a summary it cannot write does not hide the failure', async () => {
  // Something outside a package's own publish step throws: the error still carries the run's progress.
  const registry = createRegistry({ seed: todaysRegistry() });
  const log = (line) => { if (line.startsWith('Preflight passed')) throw new Error('the log is closed'); };
  const error = await npm.publishSet({ packages: candidateOf({ versions: low }).manifest.packages.map(({ name, version, integrity }) => ({ name, version, integrity })), publish: registry.publish, sourceCommit: commit, ...registry.io({ log }) })
    .then(() => assert.fail('the run should stop'), (failure) => failure);
  assert.equal(error.message, 'the log is closed');
  assert.deepEqual(Object.keys(error.progress.preflight), names);
  assert.ok(error.progress.ledger instanceof Map);

  // tooling's publish is refused, and the step summary cannot be written: the report still prints, and the error is
  // the refusal, not the summary's.
  const refused = createRegistry({ seed: todaysRegistry(), faults: { refuse: [tooling] } });
  const lines = [];
  const environment = { ...candidateOf({ versions: low }).environment, GITHUB_STEP_SUMMARY: scratch };
  const stopped = await stoppedRun(environment, { ...refused.io({ log: (line) => lines.push(line) }), publish: refused.publish });
  assert.deepEqual(stopped.progress.failed, { name: tooling, version: '0.0.1', phase: 'publish' });
  assert.deepEqual(stopped.report.packages.map(({ state }) => state), ['published, matches the candidate', 'published, matches the candidate', 'needs a decision', 'not attempted']);
  assert.ok(lines.some((line) => line.startsWith('::warning title=Step summary not written::')), lines.join('\n'));
});

test('the stream watcher finds npm\'s processing notice before it truncates, and per stream', () => {
  const notice = 'npm notice Your package is being processed and may take a few minutes to become available\n';
  // The notice at the start of a chunk far longer than the tail.
  const long = npm.publishOutputWatcher(4000);
  long.take(Buffer.from(`${notice}${'x'.repeat(5000)}`), 'stderr');
  assert.deepEqual([long.processing, long.tail.length], [true, 4000]);
  // stdout written between two halves of the notice on stderr.
  const interleaved = npm.publishOutputWatcher();
  interleaved.take(Buffer.from(notice.slice(0, 40)), 'stderr');
  interleaved.take(Buffer.from('+ @muxui/schema@0.0.1\n'), 'stdout');
  interleaved.take(Buffer.from(notice.slice(40)), 'stderr');
  assert.equal(interleaved.processing, true);
});

test('a row whose preflight stopped at it shows the dist-tags that preflight read', async () => {
  // schema 0.0.1 is already published, so the preflight stops at schema; recovery's own read shows other tags.
  const seed = todaysRegistry();
  seed[schema].versions['0.0.1'] = draftIntegrity('o');
  let reads = 0;
  const { row } = await stoppedReport({
    seed,
    io: (fake) => ({
      fetch: async (url, init) => {
        const response = await fake.fetch(url, init);
        if (url !== `${npm.REGISTRY}/${schema}` || (reads += 1) !== 2) return response;
        const body = structuredClone(await response.json());
        body['dist-tags'].next = body['dist-tags'].latest;
        return respond(200, body);
      },
    }),
  });
  assert.ok(row(schema).lines.includes('  dist-tags: last read {"latest":"0.6.0-rc.1","next":"0.6.0-rc.1"}; the preflight read latest=0.6.0-rc.1 next=0.6.0-rc.3, and stopped at this package'), row(schema).lines.join('\n'));
});

test('nothing outside the five steps tells the operator which version to publish', async () => {
  assert.throws(() => npm.classifyPreflight({ name: react, version: '0.0.1', versionStatus: 404, packument: null }), (error) => error.message === '@muxui/react is absent, so a non-rc release cannot be its first publish: it would leave no next.');
  const lines = [];
  await npm.main('validate-version', { VERSION: '0.0.2' }, { log: (line) => lines.push(line) });
  assert.deepEqual(lines, ['0.0.2 is an admitted candidate version for latest.']);
});

test('a post-publication check that names only packages outside the release is shown once for the set', async () => {
  const { error, lines, report } = await stoppedReport({
    io: (fake) => ({
      runNpm: (args, options) => {
        const result = fake.npm(args, options);
        if (args[0] !== 'audit') return result;
        const audit = JSON.parse(result.stdout);
        audit.invalid.push({ name: 'fixture-dependency', version: '1.0.0', location: 'node_modules/fixture-dependency' });
        return { status: 1, stdout: JSON.stringify(audit), stderr: '' };
      },
    }),
  });
  assert.deepEqual(error.progress.failed.packages, ['fixture-dependency']);
  assert.deepEqual(report.notes, [`the post-publication check failed on packages outside the release (fixture-dependency): ${error.message}`]);
  const printed = lines.slice(lines.findIndex((line) => line.startsWith('Recovery report')));
  assert.equal(printed.filter((line) => line.includes('fixture-dependency')).length, 1, printed.join('\n'));
  assert.equal(printed[1], `Set: ${report.notes[0]}`);
});

test('a version listed with a null entry in the package document stays evidence after a stale read', async () => {
  // The version document answers 404; only the first package document has the version's key, with a null value.
  let packageReads = 0;
  const { registry, error, report, lines, row } = await stoppedReport({
    io: (fake) => ({
      fetch: async (url, init) => {
        const response = await fake.fetch(url, init);
        if (url !== `${npm.REGISTRY}/${schema}` || (packageReads += 1) !== 1) return response;
        const body = structuredClone(await response.json());
        body.versions['0.0.1'] = null;
        return respond(200, body);
      },
    }),
  });
  assert.equal(error.title, 'Version exists');
  assert.deepEqual(registry.writes, []);
  assert.equal(row(schema).state, 'needs a decision');
  assert.deepEqual(row(schema).seen, ['the package document listed it']);
  assertDecisionOnly({ report, lines });
});

test('the post-publication check\'s npm commands are killable and bounded, and start only with time for their whole bound', async () => {
  // A command that ignores SIGTERM is killed, and the check gets npm's timeout code back, within the bound.
  const pidFile = join(mkdtempSync(join(scratch, 'npm-command-')), 'pid');
  const started = Date.now();
  const result = await npm.runNpm(['-e', `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`], { command: process.execPath, cwd: scratch, env: process.env, timeoutMs: 1_000, graceMs: 300 });
  assert.equal(result.error?.code, 'ETIMEDOUT');
  assert.ok(Date.now() - started < 5_000);
  assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0), { code: 'ESRCH' }, 'the command is gone');

  // With five minutes and ten seconds left, the install (five minutes, then up to thirty seconds of SIGTERM and SIGKILL
  // graces) does not start.
  const { registry, packages } = publishedRegistry();
  await assert.rejects(
    npm.verifyPublished({ packages, sourceCommit: commit, run: registry.npm, deadline: 5 * 60_000 + 10_000, now: () => 0, log: () => {} }),
    (failure) => failure.title === 'Publication deadline',
  );
  assert.deepEqual(registry.npmCalls, []);
});

test('entering publish-set late, with slow reads, still prints the report inside the job limit', async () => {
  // publish-set starts 176 minutes into the job, and every read takes 29 seconds (reads made together share them).
  const entered = 176 * 60_000;
  let elapsed = 0;
  const { registry, error, lines, report } = await stoppedReport({
    io: (fake) => ({
      startedAt: -entered,
      now: () => elapsed,
      fetch: async (url, init) => {
        const start = elapsed;
        const response = await fake.fetch(url, init);
        elapsed = Math.max(elapsed, start + 29_000);
        return response;
      },
    }),
  });
  assert.equal(error.title, 'Publication deadline');
  assert.deepEqual(registry.writes, []);
  assert.ok(lines.at(-1).startsWith('5. '), 'the report printed');
  assert.ok(entered + elapsed <= npm.PUBLISH_JOB_MINUTES * 60_000, `the report finished ${(entered + elapsed) / 60_000} minutes into the job`);
  assert.deepEqual(report.steps, decisionSteps);
});
