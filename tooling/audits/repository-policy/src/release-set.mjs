// The declared publish set and the versions one release gives it. Every release publishes every member, either all at an
// rc (`-rc.N`, to the `next` dist-tag) or all at a non-rc `X.Y.Z` (to `latest`); the dist-tag follows from the versions.
// Release preparation, the pack checks, the release lineage, and the publish workflow all read `publish-set.json`
// through this module. Builtins only, so the workflow can validate its version inputs before it installs the workspace.
//
//   node release-set.mjs validate-versions   MUXUI_RELEASE_VERSIONS (`name=version` for every member of the set)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PUBLISH_SET_FILE = 'tooling/audits/repository-policy/publish-set.json';
export const PUBLISH_SET_SCHEMA = 'muxui-publish-set-v1';
/** The one manifest a release writes beside its tarballs. */
export const PORTFOLIO_MANIFEST_FILE = 'muxui-portfolio.release-manifest.json';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const packageName = /^@muxui\/[a-z0-9-]+$/u;
const rcVersion = /^(?<base>\d+\.\d+\.\d+)-rc\.(?<rc>[1-9]\d*)$/u;
const nonRcVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

/**
 * Why a release version's numbers cannot be represented where a release uses them, or null (also for a version of another
 * shape). A caret range on it (`^X.Y.Z`, as the sibling edges and the catalog's renderer range name) has an upper bound one
 * above its first non-zero number (the patch under `0.0.z`), and the release after it is the next patch, or the next rc.
 * node-semver, the installed resolver, and these checks all stop at Number.MAX_SAFE_INTEGER, so each of those must stay
 * within it.
 */
export function versionBoundsProblem(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/u.exec(String(version ?? ''));
  if (match === null) return null;
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const [major, minor, patch] = match.slice(1, 4).map(BigInt);
  const caretPart = major > 0n ? major : minor > 0n ? minor : patch;
  const rc = match[4] === undefined ? null : BigInt(match[4]);
  if ([major, minor, patch].some((part) => part > max) || caretPart >= max || patch >= max || (rc !== null && rc >= max)) {
    return `${version} is out of range: its caret upper bound and the release after it must stay within ${max} (Number.MAX_SAFE_INTEGER)`;
  }
  return null;
}

/** The dist-tag each release channel publishes to. */
export const CHANNEL_DIST_TAGS = Object.freeze({ rc: 'next', 'non-rc': 'latest' });

/** A version's release channel: `rc` for `X.Y.Z-rc.N` (N >= 1), `non-rc` for a plain `X.Y.Z`, or null for anything else. */
export function releaseChannel(version) {
  if (rcVersion.test(String(version ?? ''))) return 'rc';
  return nonRcVersion.test(String(version ?? '')) ? 'non-rc' : null;
}

/**
 * The one dist-tag a release's versions publish to (`next` for an rc set, `latest` for a non-rc set), or why there is
 * none: `{ distTag }` or `{ problem }`. A set mixing rc and non-rc versions, or holding neither, has no dist-tag.
 */
export function releaseDistTag(versions) {
  const listed = [...versions.values()];
  const channels = new Set(listed.map(releaseChannel));
  if (listed.length === 0 || channels.has(null)) return { problem: 'every version must be an rc (X.Y.Z-rc.N) or a non-rc release (X.Y.Z)' };
  if (channels.size !== 1) return { problem: `a release is all rc or all non-rc; ${listed.join(', ')} mixes them` };
  return { distTag: CHANNEL_DIST_TAGS[[...channels][0]] };
}

/** Semantic-version precedence of two `X.Y.Z[-pre]` versions: negative, zero, or positive. */
export function compareVersions(left, right) {
  const parse = (version) => {
    const [core, pre] = String(version).split(/-(.*)/su);
    return { core: core.split('.').map(Number), pre: pre ? pre.split('.') : [] };
  };
  const [a, b] = [parse(left), parse(right)];
  for (let index = 0; index < 3; index += 1) if (a.core[index] !== b.core[index]) return Math.sign(a.core[index] - b.core[index]);
  if (a.pre.length === 0 || b.pre.length === 0) return Math.sign(b.pre.length - a.pre.length);
  for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index += 1) {
    if (a.pre[index] === undefined) return -1;
    if (b.pre[index] === undefined) return 1;
    if (a.pre[index] === b.pre[index]) continue;
    const numeric = [a.pre[index], b.pre[index]].map((part) => /^\d+$/u.test(part));
    if (numeric[0] && numeric[1]) return Math.sign(Number(a.pre[index]) - Number(b.pre[index]));
    if (numeric[0] !== numeric[1]) return numeric[0] ? -1 : 1;
    return a.pre[index] < b.pre[index] ? -1 : 1;
  }
  return 0;
}

/**
 * The renderer version range a catalog compiled for `rendererVersion` names in its bindings. A non-rc release names
 * `^X.Y.Z` of itself, which admits it (and, under `0.0.z`, where a caret pins the patch, only it). Any other version names
 * `^X.Y.0-0`, the renderer's minor line from its first prerelease, so later rc builds of that line stay compatible.
 */
export function rendererVersionRange(rendererVersion) {
  if (releaseChannel(rendererVersion) === 'non-rc') {
    const problem = versionBoundsProblem(rendererVersion);
    if (problem) throw new Error(`CATALOG_RENDERER_VERSION_INVALID: ${problem}`);
    return `^${rendererVersion}`;
  }
  const match = /^(\d+)\.(\d+)\.\d+(?:[-+].*)?$/u.exec(String(rendererVersion ?? ''));
  if (match === null) throw new Error(`CATALOG_RENDERER_VERSION_INVALID: ${rendererVersion} is not a semantic version`);
  return `^${match[1]}.${match[2]}.0-0`;
}

function fail(code, detail) {
  throw new Error(`${code}: ${detail}`);
}

/**
 * Validates a parsed publish set: packages in publish order, each with its directory and the Mux UI packages it may
 * depend on at runtime. An edge must point at an earlier package, so the order publishes dependencies first.
 */
export function validatePublishSet(value) {
  const code = 'P2_1_PUBLISH_SET_INVALID';
  if (value?.schema !== PUBLISH_SET_SCHEMA || !Array.isArray(value.packages) || value.packages.length === 0) {
    fail(code, `expected ${PUBLISH_SET_SCHEMA} with a non-empty packages list`);
  }
  const earlier = new Set();
  for (const entry of value.packages) {
    if (!packageName.test(entry?.name ?? '') || earlier.has(entry.name)) fail(code, `package ${JSON.stringify(entry?.name)} is not a unique @muxui name`);
    if (entry.path !== `packages/${entry.name.slice('@muxui/'.length)}`) fail(code, `${entry.name} must live at packages/<slug>`);
    if (!Array.isArray(entry.runtimeEdges) || entry.runtimeEdges.some((edge) => !earlier.has(edge))) {
      fail(code, `${entry.name} runtimeEdges must name packages that publish before it`);
    }
    earlier.add(entry.name);
  }
  return value;
}

export function readPublishSet(root = repositoryRoot) {
  return validatePublishSet(JSON.parse(readFileSync(resolve(root, PUBLISH_SET_FILE), 'utf8')));
}

/** The package's tarball name, as `pnpm pack` and `npm pack` name it. */
export const tarballFileName = (name, version) => `${name.replace(/^@/u, '').replace('/', '-')}-${version}.tgz`;

/** The files a release candidate holds: one tarball per package in publish order, then the portfolio manifest. */
export function candidateFileNames(publishSet, versions) {
  return [...publishSet.packages.map(({ name }) => tarballFileName(name, versions.get(name))), PORTFOLIO_MANIFEST_FILE];
}

/**
 * Why `version` is not a release version of a package whose source is `sourceVersion`, or null: an rc of the source version
 * (`<source base>-rc.N`, N >= 1), or any non-rc `X.Y.Z`, which need not match the source, either within the bounds
 * `versionBoundsProblem` sets.
 */
export function candidateVersionProblem(version, sourceVersion) {
  const base = /^(\d+\.\d+\.\d+)/u.exec(sourceVersion ?? '')?.[1];
  const match = rcVersion.exec(version ?? '');
  if (!base) return `source version ${JSON.stringify(sourceVersion)} is not a semantic version`;
  if (releaseChannel(version) !== null && versionBoundsProblem(version)) return versionBoundsProblem(version);
  if (releaseChannel(version) === 'non-rc') return null;
  if (!match) return `${JSON.stringify(version)} is not an rc version (${base}-rc.N, N >= 1) or a non-rc release (X.Y.Z)`;
  return match.groups.base === base ? null : `${version} is not a prerelease of the source version ${sourceVersion} (${base}-rc.N)`;
}

/**
 * The version of each package the release publishes, as a Map in publish order. `text` is `name=version` pairs separated
 * by commas, one for every member of the set, all rc or all non-rc. Without `text` (a local preparation) each package
 * takes the first rc of its source version. `sourceVersions` is a Map of the version each member's source manifest carries.
 */
export function parseReleaseVersions(text, publishSet, sourceVersions) {
  const code = 'P2_1_RELEASE_VERSIONS_INVALID';
  const given = new Map();
  for (const pair of (text ?? '').split(',').map((part) => part.trim()).filter(Boolean)) {
    const [name, version, ...extra] = pair.split('=');
    if (version === undefined || extra.length > 0) fail(code, `${JSON.stringify(pair)} is not name=version`);
    if (!publishSet.packages.some((entry) => entry.name === name)) fail(code, `${name} is not in the publish set`);
    if (given.has(name)) fail(code, `${name} is listed twice`);
    given.set(name, version);
  }
  const versions = new Map();
  for (const { name } of publishSet.packages) {
    const source = sourceVersions.get(name);
    if (text === undefined || text === '') {
      versions.set(name, `${/^(\d+\.\d+\.\d+)/u.exec(source)?.[1]}-rc.1`);
    } else if (!given.get(name)) {
      fail(code, `${name} needs a version: every release publishes every member of the set (${publishSet.packages.map((entry) => entry.name).join(', ')})`);
    } else {
      versions.set(name, given.get(name));
    }
    const problem = candidateVersionProblem(versions.get(name), source);
    if (problem) fail(code, `${name}: ${problem}`);
  }
  const { problem } = releaseDistTag(versions);
  if (problem) fail(code, problem);
  return versions;
}

export function readSourceVersions(publishSet, root = repositoryRoot) {
  return new Map(publishSet.packages.map(({ name, path }) => [name, JSON.parse(readFileSync(resolve(root, path, 'package.json'), 'utf8')).version]));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    if (process.argv[2] !== 'validate-versions') fail('P2_1_RELEASE_SET_COMMAND_UNKNOWN', `expected validate-versions, got ${JSON.stringify(process.argv[2])}`);
    // Unset would default every package to rc.1 in a local preparation, which a workflow release never wants.
    if (!process.env.MUXUI_RELEASE_VERSIONS) fail('P2_1_RELEASE_VERSIONS_INVALID', 'MUXUI_RELEASE_VERSIONS is not set');
    const publishSet = readPublishSet();
    const versions = parseReleaseVersions(process.env.MUXUI_RELEASE_VERSIONS, publishSet, readSourceVersions(publishSet));
    for (const [name, version] of versions) console.log(`${name} ${version}`);
    console.log(`dist-tag ${releaseDistTag(versions).distTag}`);
  } catch (error) {
    console.log(`::error title=Invalid release versions::${error.message}`);
    process.exitCode = 1;
  }
}
