import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { canonicalJson } from '../src/canonical-json.mjs';
import {
  candidatePublishConfig,
  channelReadme,
  descriptorExports,
  findDescriptorExportProblems,
  findPackedPackageProblems,
  readmeChannelProblem,
  rewritePackedManifest,
  siblingRange,
  stampDescriptorProvenance,
} from '../src/release-package.mjs';
import {
  candidateFileNames,
  candidateVersionProblem,
  compareVersions,
  parseReleaseVersions,
  readPublishSet,
  readSourceVersions,
  releaseChannel,
  releaseDistTag,
  rendererVersionRange,
  tarballFileName,
  validatePublishSet,
  versionBoundsProblem,
} from '../src/release-set.mjs';
import { fixForwardVersion, parseCandidate } from '../src/npm-publication.mjs';
import { caretAllows } from '../src/release-manifest.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const publishSet = readPublishSet(repositoryRoot);
const sourceVersions = readSourceVersions(publishSet, repositoryRoot);
const sourceManifest = (entry) => JSON.parse(readFileSync(resolve(repositoryRoot, entry.path, 'package.json'), 'utf8'));
const entryOf = (name) => publishSet.packages.find((entry) => entry.name === name);
const revision = 'a'.repeat(40);
const firstRelease = 'MUXUI_RELEASE_VERSIONS=@muxui/schema=0.6.0-rc.1,@muxui/catalog=3.0.0-rc.1,@muxui/tooling=1.1.0-rc.1,@muxui/react=0.1.0-rc.5'.split('=').slice(1).join('=');
// The two non-rc sets a release may name: every package at 0.0.1 (below every published version), and each at its
// source base version.
const lowRelease = '@muxui/schema=0.0.1,@muxui/catalog=0.0.1,@muxui/tooling=0.0.1,@muxui/react=0.0.1';
const baseRelease = '@muxui/schema=0.6.0,@muxui/catalog=3.0.0,@muxui/tooling=1.1.0,@muxui/react=0.1.0';
const semver = createRequire(resolve(repositoryRoot, 'packages/tooling/package.json'))('semver');

test('the publish set is schema, catalog, tooling, React, in that order, along the declared edges', () => {
  assert.deepEqual(publishSet.packages.map(({ name }) => name), ['@muxui/schema', '@muxui/catalog', '@muxui/tooling', '@muxui/react']);
  assert.deepEqual(Object.fromEntries(publishSet.packages.map(({ name, runtimeEdges }) => [name, runtimeEdges])), {
    '@muxui/schema': [],
    '@muxui/catalog': ['@muxui/schema'],
    '@muxui/tooling': ['@muxui/catalog', '@muxui/schema'],
    '@muxui/react': [],
  });
  for (const entry of publishSet.packages) {
    const source = sourceManifest(entry);
    assert.equal(source.name, entry.name);
    assert.equal(source.private, true, `${entry.name} stays private at source until its publish is authorized`);
    // The declared edges are the source's Mux UI runtime dependencies, so a new dependency must update the set.
    assert.deepEqual(Object.keys(source.dependencies ?? {}).filter((name) => name.startsWith('@muxui/')).sort(), [...entry.runtimeEdges].sort(), entry.name);
  }
});

test('a publish set must name unique packages at packages/<slug>, with edges only to packages that publish first', () => {
  const bad = (change) => assert.throws(() => validatePublishSet(change(structuredClone(publishSet))), /P2_1_PUBLISH_SET_INVALID/u);
  bad((value) => ({ ...value, schema: 'other' }));
  bad((value) => ({ ...value, packages: [] }));
  bad((value) => { value.packages[1].name = '@muxui/schema'; return value; });
  bad((value) => { value.packages[0].path = 'packages/catalog'; return value; });
  bad((value) => { value.packages[0].runtimeEdges = ['@muxui/catalog']; return value; });
  bad((value) => { value.packages[0].name = 'schema'; return value; });
});

test('a release gives every member of the set an rc of its source version, or defaults each to rc.1 locally', () => {
  const versions = parseReleaseVersions(firstRelease, publishSet, sourceVersions);
  assert.deepEqual([...versions], [['@muxui/schema', '0.6.0-rc.1'], ['@muxui/catalog', '3.0.0-rc.1'], ['@muxui/tooling', '1.1.0-rc.1'], ['@muxui/react', '0.1.0-rc.5']]);
  assert.deepEqual([...parseReleaseVersions(undefined, publishSet, sourceVersions).values()], ['0.6.0-rc.1', '3.0.0-rc.1', '1.1.0-rc.1', '0.1.0-rc.1']);
  const rejects = (text, pattern) => assert.throws(() => parseReleaseVersions(text, publishSet, sourceVersions), pattern);
  rejects(firstRelease.replace(',@muxui/react=0.1.0-rc.5', ''), /@muxui\/react needs a version/u);
  rejects(`${firstRelease},@muxui/tokens=2.0.0-rc.1`, /@muxui\/tokens is not in the publish set/u);
  rejects(`${firstRelease},@muxui/schema=0.6.0-rc.2`, /@muxui\/schema is listed twice/u);
  // A non-rc version among rc ones mixes the channels.
  rejects(firstRelease.replace('0.6.0-rc.1', '0.6.0'), /a release is all rc or all non-rc; 0\.6\.0, 3\.0\.0-rc\.1, 1\.1\.0-rc\.1, 0\.1\.0-rc\.5 mixes them/u);
  rejects(firstRelease.replace('0.6.0-rc.1', '0.7.0-rc.1'), /not a prerelease of the source version 0\.6\.0/u);
  rejects(firstRelease.replace('3.0.0-rc.1', '3.0.0-rc.0'), /@muxui\/catalog: "3\.0\.0-rc\.0" is not an rc version/u);
  rejects(firstRelease.replace('0.1.0-rc.5', '0.2.0-rc.1'), /@muxui\/react: 0\.2\.0-rc\.1 is not a prerelease of the source version 0\.1\.0-alpha\.0/u);
  rejects('@muxui/schema', /is not name=version/u);
  assert.equal(candidateVersionProblem('2.1.0-rc.12', '2.1.0'), null);
});

test('every release publishes every member: an empty or missing version is refused, here and in the workflow\'s check', () => {
  const rejects = (text, pattern) => assert.throws(() => parseReleaseVersions(text, publishSet, sourceVersions), pattern);
  rejects(firstRelease.replace('@muxui/tooling=1.1.0-rc.1', '@muxui/tooling='), /@muxui\/tooling needs a version: every release publishes every member of the set/u);
  rejects(firstRelease.replace(',@muxui/react=0.1.0-rc.5', ''), /@muxui\/react needs a version/u);
  rejects('@muxui/schema=,@muxui/catalog=,@muxui/tooling=,@muxui/react=', /@muxui\/schema needs a version/u);
  // The same check runs in seconds ahead of the preparation.
  const run = (environment) => spawnSync(process.execPath, [resolve(import.meta.dirname, '../src/release-set.mjs'), 'validate-versions'], { encoding: 'utf8', env: { PATH: process.env.PATH, ...environment } });
  const accepted = run({ MUXUI_RELEASE_VERSIONS: firstRelease });
  assert.equal(accepted.status, 0);
  assert.equal(accepted.stdout, '@muxui/schema 0.6.0-rc.1\n@muxui/catalog 3.0.0-rc.1\n@muxui/tooling 1.1.0-rc.1\n@muxui/react 0.1.0-rc.5\ndist-tag next\n');
  const nonRc = run({ MUXUI_RELEASE_VERSIONS: lowRelease });
  assert.equal(nonRc.status, 0);
  assert.equal(nonRc.stdout, '@muxui/schema 0.0.1\n@muxui/catalog 0.0.1\n@muxui/tooling 0.0.1\n@muxui/react 0.0.1\ndist-tag latest\n');
  assert.match(run({ MUXUI_RELEASE_VERSIONS: lowRelease.replace('@muxui/react=0.0.1', '@muxui/react=0.1.0-rc.8') }).stdout, /^::error title=Invalid release versions::P2_1_RELEASE_VERSIONS_INVALID: a release is all rc or all non-rc/u);
  assert.match(run({ MUXUI_RELEASE_VERSIONS: firstRelease.replace('@muxui/schema=0.6.0-rc.1', '@muxui/schema=') }).stdout, /^::error title=Invalid release versions::P2_1_RELEASE_VERSIONS_INVALID: @muxui\/schema needs a version/u);
  assert.match(run({}).stdout, /MUXUI_RELEASE_VERSIONS is not set/u);
});

test('a candidate holds one tarball per package in publish order and the portfolio manifest', () => {
  const versions = parseReleaseVersions(firstRelease, publishSet, sourceVersions);
  assert.deepEqual(candidateFileNames(publishSet, versions), [
    'muxui-schema-0.6.0-rc.1.tgz',
    'muxui-catalog-3.0.0-rc.1.tgz',
    'muxui-tooling-1.1.0-rc.1.tgz',
    'muxui-react-0.1.0-rc.5.tgz',
    'muxui-portfolio.release-manifest.json',
  ]);
  assert.equal(tarballFileName('@muxui/react', '0.1.0-rc.5'), 'muxui-react-0.1.0-rc.5.tgz');
});

test('the candidate set satisfies its own sibling ranges', () => {
  const versions = parseReleaseVersions(firstRelease, publishSet, sourceVersions);
  assert.equal(siblingRange(versions.get('@muxui/catalog')), '^3.0.0-rc.1');
  // `^3.0.0-rc.1` admits later builds of the line and not the prerelease line of the next minor.
  assert.equal(caretAllows('^3.0.0-rc.1', '3.0.0-rc.2'), true);
  assert.equal(caretAllows('^3.0.0-rc.1', '3.1.0-rc.1'), false);
});

test('a non-rc release gives every member an explicit plain X.Y.Z, whatever its source version, and publishes to latest', () => {
  assert.deepEqual([...parseReleaseVersions(lowRelease, publishSet, sourceVersions)], [['@muxui/schema', '0.0.1'], ['@muxui/catalog', '0.0.1'], ['@muxui/tooling', '0.0.1'], ['@muxui/react', '0.0.1']]);
  assert.deepEqual([...parseReleaseVersions(baseRelease, publishSet, sourceVersions).values()], ['0.6.0', '3.0.0', '1.1.0', '0.1.0']);
  assert.deepEqual(releaseDistTag(parseReleaseVersions(lowRelease, publishSet, sourceVersions)), { distTag: 'latest' });
  assert.deepEqual(releaseDistTag(parseReleaseVersions(firstRelease, publishSet, sourceVersions)), { distTag: 'next' });
  const rejects = (text, pattern) => assert.throws(() => parseReleaseVersions(text, publishSet, sourceVersions), pattern);
  // rc and non-rc never mix, in either direction, and a non-rc version is a plain semantic version.
  rejects(lowRelease.replace('@muxui/react=0.0.1', '@muxui/react=0.1.0-rc.8'), /P2_1_RELEASE_VERSIONS_INVALID: a release is all rc or all non-rc/u);
  rejects(baseRelease.replace('@muxui/catalog=3.0.0', '@muxui/catalog=3.0.0-rc.3'), /a release is all rc or all non-rc/u);
  for (const bad of ['0.01.1', '1.0', '1.0.0.0', 'v1.0.0', '1.0.0-beta.1', '1.0.0+build', ' 1.0.0']) {
    rejects(lowRelease.replace('@muxui/tooling=0.0.1', `@muxui/tooling=${bad}`), /@muxui\/tooling: .* is not an rc version \(1\.1\.0-rc\.N, N >= 1\) or a non-rc release \(X\.Y\.Z\)/u);
  }
  assert.equal(candidateVersionProblem('0.0.1', '0.1.0-alpha.0'), null);
  assert.equal(releaseChannel('0.1.0-rc.3'), 'rc');
  assert.equal(releaseChannel('0.0.1'), 'non-rc');
  assert.equal(releaseChannel('0.1.0-alpha.0'), null);
  assert.match(releaseDistTag(new Map([['a', '0.0.1'], ['b', '0.1.0-alpha.0']])).problem, /every version must be an rc/u);
  // Semantic-version precedence, as the preflight's lower-than notice reads it.
  assert.ok(compareVersions('0.0.1', '0.1.0-rc.7') < 0);
  assert.ok(compareVersions('0.1.0', '0.1.0-rc.7') > 0);
  assert.ok(compareVersions('0.1.0-rc.10', '0.1.0-rc.9') > 0);
  assert.equal(compareVersions('3.0.0', '3.0.0'), 0);
});

test('a non-rc candidate manifest carries latest, siblings at the set\'s versions, and passes the pack audit', () => {
  for (const text of [lowRelease, baseRelease]) {
    const versions = parseReleaseVersions(text, publishSet, sourceVersions);
    for (const entry of publishSet.packages) {
      const { source, packed } = packedFrom(entry, versions);
      assert.deepEqual(packed.publishConfig, { access: 'public', tag: 'latest', registry: 'https://registry.npmjs.org' }, entry.name);
      assert.equal(packed.version, versions.get(entry.name));
      for (const edge of entry.runtimeEdges) {
        assert.equal(packed.dependencies[edge], `^${versions.get(edge)}`);
        assert.ok(caretAllows(packed.dependencies[edge], versions.get(edge)) && semver.satisfies(versions.get(edge), packed.dependencies[edge]), `${entry.name} > ${edge}`);
      }
      assert.deepEqual(findPackedPackageProblems({ entry, source, packed, entries: entriesFor(source, packed), versions, sourceRevision: revision }), [], entry.name);
      // A tarball that would publish to next, or to no tag, is not this release's candidate.
      for (const tag of ['next', undefined]) {
        const retagged = { ...packed, publishConfig: { ...packed.publishConfig, tag } };
        assert.deepEqual(findPackedPackageProblems({ entry, source, packed: retagged, entries: entriesFor(source, retagged), versions, sourceRevision: revision }).map(({ code }) => code), ['P2_1_PACK_MANIFEST_DRIFT'], `${entry.name} ${tag}`);
      }
      // npm publishes to a top-level `tag` ahead of publishConfig.tag: packing strips one, and the audit refuses a tarball
      // that carries one, whatever it names.
      assert.equal(Object.hasOwn(rewritePackedManifest({ packed: { ...packed, tag: 'next' }, entry, versions, sourceRevision: revision }), 'tag'), false, entry.name);
      for (const tag of ['next', 'latest']) {
        const shadowed = { ...packed, tag };
        const problems = findPackedPackageProblems({ entry, source, packed: shadowed, entries: entriesFor(source, shadowed), versions, sourceRevision: revision });
        assert.deepEqual(problems.map(({ code }) => code), ['P2_1_PACK_MANIFEST_DRIFT'], `${entry.name} ${tag}`);
        assert.match(problems[0].detail, /a top-level tag .* is packed; npm would publish to it instead of publishConfig\.tag/u);
      }
    }
  }
  assert.throws(() => candidatePublishConfig(new Map([['@muxui/schema', '0.0.1'], ['@muxui/react', '0.1.0-rc.2']])), /P2_1_RELEASE_VERSIONS_INVALID: a release is all rc or all non-rc/u);
});

test('the catalog\'s React range admits the React version of every release set the validators accept', () => {
  // Every React version a release may name: rc builds of the pinned 0.1.0 base, and plain versions of every shape.
  const parts = [0, 1, 2, 9, 10];
  const candidates = [
    ...[1, 2, 7, 12].map((rc) => `0.1.0-rc.${rc}`),
    ...parts.flatMap((major) => parts.flatMap((minor) => parts.map((patch) => `${major}.${minor}.${patch}`))),
  ];
  let accepted = 0;
  for (const react of candidates) {
    const others = releaseChannel(react) === 'rc' ? firstRelease.replace(',@muxui/react=0.1.0-rc.5', '') : lowRelease.replace(',@muxui/react=0.0.1', '');
    const versions = parseReleaseVersions(`${others},@muxui/react=${react}`, publishSet, sourceVersions);
    const range = rendererVersionRange(versions.get('@muxui/react'));
    assert.ok(caretAllows(range, react), `${range} admits ${react}`);
    assert.ok(semver.satisfies(react, range), `node-semver: ${range} admits ${react}`);
    accepted += 1;
  }
  assert.equal(accepted, candidates.length);
  // The rc path keeps the minor line from the first prerelease, as the source version names it; a non-rc release names
  // itself, which under 0.0.z admits only that version.
  assert.equal(rendererVersionRange(sourceVersions.get('@muxui/react')), '^0.1.0-0');
  assert.equal(rendererVersionRange('0.1.0-rc.7'), '^0.1.0-0');
  assert.equal(rendererVersionRange('0.0.1'), '^0.0.1');
  assert.equal(semver.satisfies('0.0.2', '^0.0.1'), false);
  assert.equal(rendererVersionRange('0.1.0'), '^0.1.0');
  assert.equal(semver.satisfies('0.1.0', '^0.1.0-0'), true, 'the source-base set would also pass the rc range');
});

test('a release version stays within the numbers its caret range, its resolver, and the release after it can represent', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const withReact = (react) => `${lowRelease.replace(',@muxui/react=0.0.1', '')},@muxui/react=${react}`;
  // At each position the caret or the fix-forward bumps, max - 1 is the last number a release may name.
  for (const [accepted, refused] of [
    [`${max - 1}.0.0`, `${max}.0.0`],
    [`0.${max - 1}.0`, `0.${max}.0`],
    [`0.0.${max - 1}`, `0.0.${max}`],
    [`1.0.${max - 1}`, `1.0.${max}`],
  ]) {
    const versions = parseReleaseVersions(withReact(accepted), publishSet, sourceVersions);
    const range = rendererVersionRange(versions.get('@muxui/react'));
    assert.ok(caretAllows(range, accepted), `${range} admits ${accepted}`);
    assert.ok(semver.satisfies(accepted, range), `node-semver: ${range} admits ${accepted}`);
    assert.ok(Number.isSafeInteger(Number(fixForwardVersion(accepted).split('.')[2])), `the release after ${accepted}`);

    assert.match(versionBoundsProblem(refused), /is out of range: its caret upper bound and the release after it must stay within 9007199254740991/u, refused);
    assert.throws(() => parseReleaseVersions(withReact(refused), publishSet, sourceVersions), /P2_1_RELEASE_VERSIONS_INVALID: @muxui\/react: .* is out of range/u, refused);
    assert.throws(() => parseCandidate('@muxui/react', refused), /is out of range/u, refused);
    assert.throws(() => rendererVersionRange(refused), /CATALOG_RENDERER_VERSION_INVALID: .* is out of range/u, refused);
  }
  // The version the review found: node-semver, and so the installed resolver, rejects its own caret range, and so does the
  // manifest's caret check now.
  assert.equal(semver.satisfies(`${max}.0.0`, `^${max}.0.0`), false);
  assert.throws(() => caretAllows(`^${max}.0.0`, `${max}.0.0`), /P2_1_RANGE_UNSUPPORTED: \^9007199254740991\.0\.0 has no upper bound/u);
  assert.throws(() => caretAllows('^1.0.0', `${max + 2}.0.0`), /P2_1_VERSION_UNSUPPORTED/u);
  // A number the caret does not bump may reach max; past it, nothing is representable.
  assert.equal(versionBoundsProblem(`1.${max}.0`), null);
  assert.ok(caretAllows(`^1.${max}.0`, `1.${max}.0`) && semver.satisfies(`1.${max}.0`, `^1.${max}.0`));
  assert.match(versionBoundsProblem('99999999999999999999.0.0'), /is out of range/u);
  // An rc's next rc must be representable too.
  assert.match(candidateVersionProblem(`0.1.0-rc.${max}`, '0.1.0-alpha.0'), /is out of range/u);
  assert.equal(candidateVersionProblem(`0.1.0-rc.${max - 1}`, '0.1.0-alpha.0'), null);
});

test('the packed README installs from the dist-tag its release publishes to', () => {
  for (const { name, path } of publishSet.packages) {
    const source = readFileSync(resolve(repositoryRoot, path, 'README.md'), 'utf8');
    // The repository's READMEs describe the rc channel. An rc release packs them with the passage written when every
    // release was an rc made true now that latest carries a non-rc release.
    const next = channelReadme(source, { name, distTag: 'next' });
    assert.equal(readmeChannelProblem(next, { name, distTag: 'next' }), null, name);
    assert.doesNotMatch(next, /ships only as|points `latest` at/u, name);
    assert.match(next, /[Nn]on-rc releases ship on\s+`latest`/u, name);
    assert.equal(next.replace(/\s+/gu, ' ').includes('no stable'), true, name);
    assert.equal(channelReadme(next, { name, distTag: 'next' }), next, `${name}: a README already true packs unchanged`);
    assert.match(readmeChannelProblem(source, { name, distTag: 'latest' }), /still installs from or describes the next dist-tag/u, name);
    const latest = channelReadme(source, { name, distTag: 'latest' });
    assert.equal(readmeChannelProblem(latest, { name, distTag: 'latest' }), null, name);
    assert.doesNotMatch(latest, /@next|prerelease on the `next`|ships only as/u, name);
    assert.match(latest, new RegExp(`pnpm add (?:-D )?${name.replace('/', '\\/')}\\s`, 'u'), name);
    assert.match(latest, /non-rc release on the `latest` dist-tag/u, name);
    assert.match(readmeChannelProblem(latest, { name, distTag: 'next' }), /does not install/u, name);
  }
  // A README without the rc guidance it replaces fails the pack instead of shipping stale guidance.
  assert.throws(() => channelReadme('# @muxui/schema\n', { name: '@muxui/schema', distTag: 'latest' }), /P2_1_PACK_GUIDANCE_INVALID/u);
  assert.throws(() => channelReadme('x', { name: '@muxui/schema', distTag: 'beta' }), /P2_1_PACK_GUIDANCE_INVALID/u);
});

// The tarball `pnpm pack` writes for a source manifest: publishConfig.exports applied, workspace specifiers exact.
function packedFrom(entry, versions) {
  const source = sourceManifest(entry);
  const exact = (dependencies) => Object.fromEntries(Object.entries(dependencies ?? {}).map(([name, range]) => [
    name,
    range.startsWith('workspace:') ? sourceVersions.get(name) ?? '2.0.0' : range,
  ]));
  const { publishConfig: _publishConfig, ...rest } = source;
  const packed = structuredClone({ ...rest, exports: source.publishConfig?.exports ?? source.exports });
  if (source.dependencies) packed.dependencies = exact(source.dependencies);
  if (source.devDependencies) packed.devDependencies = exact(source.devDependencies);
  return { source, packed: rewritePackedManifest({ packed, entry, versions, sourceRevision: revision }) };
}

const targetsOf = (value) => (typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(targetsOf));

// The archive paths a tarball of the manifest holds: its metadata, the public entry targets, and its `files` directories.
function entriesFor(source, packed) {
  const targets = [...targetsOf(packed.exports), ...targetsOf(packed.bin)].filter((target) => !target.includes('*')).map((target) => `package/${target.slice(2)}`);
  const directories = source.files.filter((file) => !file.includes('.')).map((directory) => `package/${directory}/entry.mjs`);
  return [...new Set(['package/package.json', 'package/README.md', 'package/LICENSE', ...targets, ...directories])];
}

function audit(name, change = () => {}) {
  const entry = entryOf(name);
  const versions = parseReleaseVersions(firstRelease, publishSet, sourceVersions);
  const { source, packed } = packedFrom(entry, versions);
  const entries = entriesFor(source, packed);
  change(packed, entries, source);
  return [...new Set(findPackedPackageProblems({ entry, source, packed, entries, versions, sourceRevision: revision }).map(({ code }) => code))];
}

test('E-P2.1-01 every candidate manifest passes the pack audit: public entries, allowed edges, rc ranges, no scripts', () => {
  for (const { name } of publishSet.packages) assert.deepEqual(audit(name), [], name);
  const { packed } = packedFrom(entryOf('@muxui/tooling'), parseReleaseVersions(firstRelease, publishSet, sourceVersions));
  assert.deepEqual(packed.dependencies['@muxui/catalog'], '^3.0.0-rc.1');
  assert.deepEqual(packed.dependencies['@muxui/schema'], '^0.6.0-rc.1');
  assert.equal(packed.version, '1.1.0-rc.1');
  assert.equal(packed.private, false);
  assert.equal(packed.gitHead, revision);
  assert.deepEqual(packed.publishConfig, { access: 'public', tag: 'next', registry: 'https://registry.npmjs.org' });
  for (const field of ['scripts', 'devDependencies']) assert.equal(Object.hasOwn(packed, field), false, field);
});

test('E-P2.1-01 negative: a leaked compiler or authoring entry fails', () => {
  assert.deepEqual(audit('@muxui/catalog', (packed, entries) => {
    packed.exports['./compiler'] = './src/compiler.mjs';
    entries.push('package/src/compiler.mjs');
  }), ['P2_1_PACK_ENTRY_LEAKED', 'P2_1_PACK_FILE_UNDECLARED']);
  // The entry file alone, without its export, is a leak too.
  assert.deepEqual(audit('@muxui/catalog', (_packed, entries) => entries.push('package/src/compiler.mjs')), ['P2_1_PACK_ENTRY_LEAKED', 'P2_1_PACK_FILE_UNDECLARED']);
  assert.deepEqual(audit('@muxui/tooling', (packed, entries) => {
    packed.exports['./authoring'] = './src/authoring.mjs';
    entries.push('package/src/authoring.mjs');
  }), ['P2_1_PACK_ENTRY_LEAKED', 'P2_1_PACK_FILE_UNDECLARED']);
  assert.deepEqual(audit('@muxui/schema', (packed) => { packed.exports['./extra'] = './src/index.mjs'; }), ['P2_1_PACK_EXPORTS_DRIFT']);
  assert.deepEqual(audit('@muxui/catalog', (_packed, entries) => entries.splice(entries.indexOf('package/generated/entry.mjs'), 1, 'package/test/entry.mjs')), ['P2_1_PACK_FILE_UNDECLARED']);
  assert.deepEqual(audit('@muxui/schema', (_packed, entries) => entries.splice(entries.indexOf('package/src/index.mjs'), 1)), ['P2_1_PACK_ENTRY_MISSING']);
});

test('E-P2.1-01 negative: a workspace specifier, an unlisted dependency, and a tokens dependency each fail', () => {
  assert.ok(audit('@muxui/catalog', (packed) => { packed.dependencies['@muxui/schema'] = 'workspace:*'; }).includes('P2_1_PACK_WORKSPACE_SPECIFIER'));
  assert.ok(audit('@muxui/catalog', (packed) => { packed.dependencies['@muxui/schema'] = '0.6.0'; }).includes('P2_1_PACK_EDGE_RANGE'));
  assert.deepEqual(audit('@muxui/tooling', (packed) => { packed.dependencies['left-pad'] = '1.3.0'; }), ['P2_1_PACK_UNLISTED_DEPENDENCY']);
  assert.deepEqual(audit('@muxui/tooling', (packed) => { packed.dependencies['@muxui/foundation'] = '1.0.0'; }), ['P2_1_PACK_UNLISTED_DEPENDENCY']);
  // The schema and React depend on no Mux UI package, and an edge outside the declared ones fails for the rest.
  assert.deepEqual(audit('@muxui/schema', (packed) => { packed.dependencies = { '@muxui/catalog': '^3.0.0-rc.1' }; }), ['P2_1_PACK_UNLISTED_DEPENDENCY']);
  assert.deepEqual(audit('@muxui/catalog', (packed) => { packed.dependencies['@muxui/tooling'] = '^1.1.0-rc.1'; }), ['P2_1_PACK_UNLISTED_DEPENDENCY']);
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.ok(audit('@muxui/catalog', (packed) => { packed[field] = { ...packed[field], '@muxui/tokens': '2.0.0' }; }).includes('P2_1_PACK_TOKENS_DEPENDENCY'), field);
  }
  // A retained development dependency or lifecycle script is not part of a published package either.
  assert.deepEqual(audit('@muxui/catalog', (packed) => { packed.devDependencies = { '@muxui/tokens': '2.0.0' }; }), ['P2_1_PACK_MANIFEST_DRIFT']);
  assert.deepEqual(audit('@muxui/react', (packed) => { packed.scripts = { postinstall: 'node x.mjs' }; }), ['P2_1_PACK_MANIFEST_DRIFT']);
  assert.deepEqual(audit('@muxui/schema', (packed) => { packed.gitHead = 'b'.repeat(40); }), ['P2_1_PACK_MANIFEST_DRIFT']);
});

test('E-P2.1-01 negative: a dependency that installs from anywhere but the registry, or at another range than the source declares, fails', () => {
  // The source declares `semver` at an exact registry version; the packed manifest must say the same.
  for (const spec of ['file:../private-semver', 'link:../semver', 'git+https://example.com/semver.git', 'git://example.com/semver.git', 'https://example.com/semver.tgz',
    'github:someone/semver', 'someone/semver', 'someone/semver#main', 'npm:other-package@1.0.0', 'workspace:*', '../semver', 'portal:../semver']) {
    const codes = audit('@muxui/tooling', (packed) => { packed.dependencies.semver = spec; });
    assert.ok(codes.some((code) => ['P2_1_PACK_DEPENDENCY_SOURCE', 'P2_1_PACK_WORKSPACE_SPECIFIER'].includes(code)), `${spec}: ${codes}`);
  }
  for (const field of ['optionalDependencies', 'peerDependencies']) {
    assert.ok(audit('@muxui/tooling', (packed) => { packed[field] = { semver: 'file:../private-semver' }; }).includes('P2_1_PACK_DEPENDENCY_SOURCE'), field);
  }
  // A registry range that is not the one the source declares is a different dependency.
  assert.deepEqual(audit('@muxui/tooling', (packed) => { packed.dependencies.semver = '^7.0.0'; }), ['P2_1_PACK_DEPENDENCY_SOURCE']);
  assert.deepEqual(audit('@muxui/react', (packed) => { packed.peerDependencies.react = '*'; }), ['P2_1_PACK_MANIFEST_DRIFT', 'P2_1_PACK_DEPENDENCY_SOURCE']);
  // The declared ranges, including peer ranges with spaces, pass.
  assert.deepEqual(audit('@muxui/react'), []);
  assert.deepEqual(audit('@muxui/tooling'), []);
});

test('E-P2.1-01 an allowlist, not a blacklist: only a registry range or dist-tag passes, even when the source declares the same', () => {
  // The source and the packed manifest agree, so equality alone would pass: the specifier itself must be a registry one.
  const declared = (spec) => audit('@muxui/tooling', (packed, _entries, source) => {
    source.dependencies.semver = spec;
    packed.dependencies.semver = spec;
  });
  for (const spec of ['git@github.com:npm/node-semver.git', 'git+ssh://git@github.com/npm/node-semver.git', 'github:user/repo', 'user/repo', 'user/repo#semver:^7',
    'https://example.com/semver.tgz', 'file:../semver', 'link:../semver', 'npm:alias@1', 'portal:../semver', '../semver', '~/semver', '']) {
    assert.deepEqual(declared(spec), ['P2_1_PACK_DEPENDENCY_SOURCE'], JSON.stringify(spec));
  }
  for (const spec of ['7.8.5', '^1.2.3-rc.1', '>=1 <2 || 3.x', 'latest', '~2.0.0', '1.2.3 - 2.3.4', '*', '1.x', '>=1.0.0-beta.1+build.5']) {
    assert.deepEqual(declared(spec), [], spec);
  }
  assert.deepEqual(audit('@muxui/tooling', (packed, _entries, source) => {
    source.dependencies.semver = 'github:user/repo';
  }), ['P2_1_PACK_DEPENDENCY_SOURCE'], 'a registry range in the pack that the source no longer declares');
});

const sampleDescriptor = {
  id: 'renderer:@muxui/react',
  bindings: {
    'muxui:component:button#web.react': { export: '@muxui/react#Button' },
    'muxui:component:markdown#web.react': { export: '@muxui/react/markdown#Markdown' },
  },
};

test('E-P2.1-02 the pack-time descriptor audit finds every binding\'s member in its module, and only there', () => {
  const exportNames = new Map([['@muxui/react', ['Button', 'Card']], ['@muxui/react/markdown', ['Markdown']]]);
  const audited = (descriptor) => findDescriptorExportProblems(descriptor, exportNames, { packageName: '@muxui/react' });
  assert.deepEqual(audited(sampleDescriptor), []);
  // The right member under the wrong subpath is not an export of that module.
  const crossed = structuredClone(sampleDescriptor);
  crossed.bindings['muxui:component:button#web.react'].export = '@muxui/react/markdown#Button';
  assert.deepEqual(audited(crossed), ['muxui:component:button#web.react: @muxui/react/markdown does not export Button']);
  const absent = structuredClone(sampleDescriptor);
  absent.bindings['muxui:component:button#web.react'].export = '@muxui/react/button#Button';
  assert.deepEqual(audited(absent), ['muxui:component:button#web.react: @muxui/react/button is not an importable module of the package']);
  assert.deepEqual(descriptorExports(sampleDescriptor).map(({ specifier, member }) => `${specifier}#${member}`), ['@muxui/react#Button', '@muxui/react/markdown#Markdown']);
});

test('E-P2.1-02 negative: an export identity needs exactly one #, a plain member, and a module of the package', () => {
  // The installed resolver rejects each of these; the audit may not read past the second segment.
  const exportNames = new Map([['@muxui/react', ['Button']], ['@muxui/schema', ['Button']]]);
  const audited = (identity) => findDescriptorExportProblems({ bindings: { b: { export: identity } } }, exportNames, { packageName: '@muxui/react' });
  assert.deepEqual(audited('@muxui/react#Button'), []);
  assert.deepEqual(audited('@muxui/react#Button#junk'), ['b: @muxui/react#Button#junk is not <specifier>#<Member>']);
  for (const identity of ['@muxui/react', '@muxui/react#', '@muxui/react#Bu tton', '@muxui/react#1Button', '#Button', '@muxui/react#Button#']) {
    assert.equal(audited(identity).length, 1, identity);
    assert.match(audited(identity)[0], /is not <specifier>#<Member>/u, identity);
  }
  // Another package's module does not count, even when it exports the member.
  assert.deepEqual(audited('@muxui/schema#Button'), ['b: @muxui/schema is not @muxui/react or one of its modules']);
  assert.deepEqual(audited('@muxui/reactor#Button'), ['b: @muxui/reactor is not @muxui/react or one of its modules']);
});

test('pack-time provenance is stamped into the generator\'s canonical descriptor and nowhere else', () => {
  const source = readFileSync(resolve(repositoryRoot, 'packages/react/generated/renderer-descriptor.json'), 'utf8');
  const provenance = { releaseId: 'muxui-portfolio:abc', sourceCommit: revision };
  const stamped = stampDescriptorProvenance(source, provenance);
  const descriptor = JSON.parse(stamped);
  assert.deepEqual(descriptor.provenance, provenance);
  assert.equal(stamped, `${canonicalJson(descriptor)}\n`);
  assert.deepEqual({ ...descriptor, provenance: undefined }, { ...JSON.parse(source), provenance: undefined });
  assert.throws(() => stampDescriptorProvenance(stamped, provenance), /P2_1_DESCRIPTOR_STAMP_INVALID/u);
  assert.throws(() => stampDescriptorProvenance(JSON.stringify(JSON.parse(source), null, 2), provenance), /P2_1_DESCRIPTOR_STAMP_INVALID/u);
});
