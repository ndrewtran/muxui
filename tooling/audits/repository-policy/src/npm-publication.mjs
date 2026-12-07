// Registry checks and ordered publication for .github/workflows/npm-publish.yml, and the candidate version
// rule shared with release-prepare.mjs. The publish job checks out only this file, release-set.mjs, and
// publish-set.json, so nothing else is imported.
//
//   node npm-publication.mjs validate-version   VERSION                           @muxui/react's rule
//   node npm-publication.mjs check-npm
//   node npm-publication.mjs preflight-set      MUXUI_RELEASE_VERSIONS            every package the release publishes, read-only
//   node npm-publication.mjs verify-candidate   CANDIDATE_DIR MUXUI_RELEASE_VERSIONS EXPECTED_SHA512 GITHUB_SHA
//   node npm-publication.mjs publish-set        the same, plus RUNNER_TEMP, and NPM_TOKEN for a first publish
//   node npm-publication.mjs preflight|recheck|read-back   one package (PACKAGE, default @muxui/react)
//
// Inputs come from the environment. Only `publish-set` writes to the registry, through `npm publish`. A package that
// exists on npm publishes through trusted publishing: npm exchanges the job's OIDC identity for a short-lived token
// per package. A package that does not exist yet cannot (`npm trust` needs an existing package), so its first publish
// alone uses the temporary NPM_TOKEN secret of the npm-publish environment, passed to that one `npm publish`;
// provenance is signed with the job's OIDC identity either way. Everything else is a public registry read. No
// deprecate, unpublish, dist-tag, or owner command exists here: a failed publication prints its recovery plan and
// executes none of it.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  PORTFOLIO_MANIFEST_FILE, candidateFileNames, compareVersions, readPublishSet, releaseChannel, releaseDistTag, tarballFileName, versionBoundsProblem,
} from './release-set.mjs';

export const PACKAGE_NAME = '@muxui/react';
export const REGISTRY = 'https://registry.npmjs.org';
// The one repository and workflow whose provenance a published package must carry: the publish workflow of this repository, on main.
export const PUBLISHING_REPOSITORY = 'ndrewtran/muxui';
export const PUBLISHING_WORKFLOW = '.github/workflows/npm-publish.yml';
// npm trusted publishing (OIDC) needs npm CLI 11.5.1 or later.
export const MINIMUM_NPM = '11.5.1';
// A release is all rc or all non-rc. An rc release publishes every package at `<base>-rc.N` to `next`: rc.1 first, then
// each rc the next number after the rc `next` points at, or the rc.1 of a higher base; @muxui/react's rc base stays 0.1.0.
// A non-rc release publishes every package at a plain `X.Y.Z` to `latest`, with no ordering rule.
const candidatePattern = /^(?<base>\d+\.\d+\.\d+)-rc\.(?<rc>[1-9]\d*)$/u;
const pinnedBases = new Map([[PACKAGE_NAME, '0.1.0']]);

/** Whether the base version `left` is strictly higher than `right` (both `X.Y.Z`), numerically per part. */
const isHigherBase = (left, right) => {
  const [a, b] = [left, right].map((base) => base.split('.').map(Number));
  const part = a.findIndex((value, index) => value !== b[index]);
  return part !== -1 && a[part] > b[part];
};

export class NpmPublicationError extends Error {
  constructor(title, message) {
    super(message);
    this.title = title;
  }
}

/** Throws an NpmPublicationError; `packages`, when given, names the packages a failed post-publication check is about. */
const stop = (title, message, packages) => {
  throw Object.assign(new NpmPublicationError(title, message), packages ? { packages } : {});
};

/**
 * Returns { channel, base, rc, distTag } of an admitted release version of `name`, or throws: an rc (`<base>-rc.N`, N >= 1,
 * to `next`) or a non-rc release (a plain `X.Y.Z`, to `latest`, where `rc` is null), within the bounds
 * `versionBoundsProblem` sets.
 */
export function parseCandidate(name, version) {
  const bounds = versionBoundsProblem(version);
  if (bounds) stop('Invalid version', `${bounds}.`);
  if (releaseChannel(version) === 'non-rc') return { channel: 'non-rc', base: version, rc: null, distTag: 'latest' };
  const match = candidatePattern.exec(String(version ?? ''));
  const pinned = pinnedBases.get(name);
  if (!match || (pinned !== undefined && match.groups.base !== pinned)) {
    stop('Invalid version', `${JSON.stringify(version)} is not an admitted candidate version for ${name} (${pinned ?? '<version>'}-rc.N, N >= 1, or a non-rc X.Y.Z).`);
  }
  return { channel: 'rc', base: match.groups.base, rc: Number(match.groups.rc), distTag: 'next' };
}

/** Returns the rc number of an admitted @muxui/react candidate version (null for a non-rc release), or throws. */
export const parseCandidateVersion = (version) => parseCandidate(PACKAGE_NAME, version).rc;

/** The version after `version` on its channel, what a release that follows it publishes: rc.N+1, or the next patch. */
export function fixForwardVersion(version, name = PACKAGE_NAME) {
  const { base, rc } = parseCandidate(name, version);
  if (rc === null) {
    const [major, minor, patch] = base.split('.').map(Number);
    return `${major}.${minor}.${patch + 1}`;
  }
  return `${base}-rc.${rc + 1}`;
}

export function meetsMinimumNpm(version, minimum = MINIMUM_NPM) {
  const parse = (value) => /^(\d+)\.(\d+)\.(\d+)/u.exec(value)?.slice(1).map(Number);
  const actual = parse(String(version).trim());
  if (!actual) return false;
  const required = parse(minimum);
  for (let index = 0; index < 3; index += 1) {
    if (actual[index] !== required[index]) return actual[index] > required[index];
  }
  return true;
}

/**
 * Classifies the pre-publish registry state of `name`. `versionStatus` is the HTTP status
 * of the version document; `packument` is the parsed package document, or null
 * when the package is absent (404).
 *
 * - first: the package is absent, so this must be its rc.1 (the registry sets `latest`). A
 *   non-rc release never first-publishes a package: it would leave no `next`.
 * - later: `latest` and `next` are recorded as-is, both must be published versions, and no
 *   other dist-tag may exist. An rc is either the next number after `next` on the same base
 *   (rc.N+1) or the rc.1 of a strictly higher base. A non-rc release has no ordering rule;
 *   `lowerThanTags` says when it sorts below `latest` or `next`.
 */
export function classifyPreflight({ name = PACKAGE_NAME, version, versionStatus, packument }) {
  const { base, rc } = parseCandidate(name, version);
  if (versionStatus === 200) stop('Version exists', `${name}@${version} is already on the registry; never overwrite or republish.`);
  // A package document that lists the version, or points a dist-tag at it, shows it published whatever the version read returned.
  if (packument && Object.hasOwn(packument.versions ?? {}, version)) stop('Version exists', `${name}@${version} is listed in the packument; never overwrite or republish.`);
  const tagged = Object.entries(packument?.['dist-tags'] ?? {}).find(([, target]) => target === version);
  if (tagged) stop('Version exists', `${name}'s ${tagged[0]} dist-tag points at ${version}; never overwrite or republish.`);
  if (versionStatus !== 404) stop('Registry read failed', `Unexpected HTTP ${versionStatus} reading ${name}@${version}.`);

  if (packument === null) {
    if (rc === null) {
      stop('Package absent', `${name} is absent, so a non-rc release cannot be its first publish: it would leave no next. Publish its rc.1 first.`);
    }
    if (rc !== 1) {
      stop('Package absent', `${name} is absent, so only ${base}-rc.1 can be a first publish; ${version} follows a published rc.`);
    }
    return { kind: 'first', latest: '', next: '' };
  }

  const tags = packument['dist-tags'] ?? {};
  const versions = Object.keys(packument.versions ?? {});
  const tagNames = Object.keys(tags).sort();
  if (tagNames.join(',') !== 'latest,next') {
    stop('Dist-tag drift', `Expected exactly latest and next; found ${JSON.stringify(tags)}. Any dist-tag drift stops for a decision.`);
  }
  const { latest, next } = tags;
  if (!versions.includes(latest)) stop('Dist-tag drift', `latest points at ${latest}, which is not a published version.`);
  if (!versions.includes(next)) stop('Dist-tag drift', `next points at ${next}, which is not a published version.`);
  if (rc === null) return { kind: 'later', latest, next };
  const previous = candidatePattern.exec(next)?.groups;
  const nextNumber = previous?.base === base && Number(previous.rc) + 1 === rc;
  const higherBase = previous !== undefined && rc === 1 && isHigherBase(base, previous.base);
  if (!nextNumber && !higherBase) {
    stop('Not the next candidate', `${version} must be the next release candidate after next (rc.N+1); next points at ${next}. A higher base version starts at its rc.1. Anything else stops for a decision.`);
  }
  return { kind: 'later', latest, next };
}

/**
 * The notice a non-rc release gets when its version sorts below what `latest` or `next` points at now, or null. It is
 * not a refusal: a non-rc release has no ordering rule, but a human should see that `latest` would move backwards, or
 * that the rc line stays above it.
 */
export function lowerThanTags({ name = PACKAGE_NAME, version, state }) {
  if (releaseChannel(version) !== 'non-rc' || state.kind !== 'later') return null;
  const higher = ['latest', 'next'].filter((tag) => compareVersions(version, state[tag]) < 0);
  if (higher.length === 0) return null;
  return `${name}@${version} is lower than ${higher.map((tag) => `${tag} (${state[tag]})`).join(' and ')}; npm installs ${version} by default once latest moves to it.`;
}

/** Fails unless the current state matches the one recorded by the preflight. */
export function assertNoDrift(recorded, current) {
  for (const key of ['kind', 'latest', 'next']) {
    if ((recorded[key] ?? '') !== (current[key] ?? '')) {
      stop('Registry drift', `${key} changed since the preflight: recorded ${JSON.stringify(recorded[key] ?? '')}, now ${JSON.stringify(current[key] ?? '')}.`);
    }
  }
}

/**
 * The dist-tags publishing `version` over the preflight's `recorded` state leaves: its own tag (`next` for an rc, `latest`
 * for a non-rc release) at the version and the other unchanged, except that a first publish sets both to it.
 */
function expectedDistTags({ name, version, recorded }) {
  const { distTag } = parseCandidate(name, version);
  const other = distTag === 'next' ? 'latest' : 'next';
  return { [distTag]: version, [other]: recorded.kind === 'first' ? version : recorded[other] };
}

/**
 * Judges one dist-tag observation after publishing. Returns 'done', or 'wait'
 * while the packument still shows the pre-publish state (or is absent on a first
 * publish); any other state throws. The version's own dist-tag (`next` for an rc,
 * `latest` for a non-rc release) must point at it, and the other must be unchanged,
 * except that the registry sets `latest` to an rc on its package's first publish.
 */
export function judgeDistTags({ name = PACKAGE_NAME, version, recorded, packument }) {
  const expected = expectedDistTags({ name, version, recorded });
  if (packument === null) {
    if (recorded.kind === 'first') return 'wait';
    stop('Registry read failed', `${name} returned 404 after publishing over an existing package.`);
  }
  const tags = packument['dist-tags'] ?? {};
  const known = Object.keys(tags).sort().join(',');
  if (known === 'latest,next' && tags.next === expected.next && tags.latest === expected.latest) return 'done';
  if (recorded.kind === 'later' && known === 'latest,next' && tags.next === recorded.next && tags.latest === recorded.latest) return 'wait';
  stop('Dist-tag drift', `Expected next=${expected.next} and latest=${expected.latest}; found ${JSON.stringify(tags)}. Any dist-tag drift stops for a decision.`);
}

/** Judges the version document: integrity and SLSA provenance must match. */
export function judgeVersionDocument({ name = PACKAGE_NAME, version, expectedIntegrity, document }) {
  const integrity = document?.dist?.integrity;
  if (integrity !== expectedIntegrity) {
    stop('Registry integrity mismatch', `${name}@${version} has ${integrity ?? 'no integrity'}; expected ${expectedIntegrity}.`);
  }
  const predicateType = document?.dist?.attestations?.provenance?.predicateType;
  if (!/^https:\/\/slsa\.dev\/provenance\//u.test(predicateType ?? '')) {
    stop('Provenance missing', `${name}@${version} has no SLSA provenance attestation.`);
  }
  return { integrity, predicateType };
}

const packageUrl = (name, version) => `${REGISTRY}/${name}${version ? `/${version}` : ''}`;

const fetchTimeoutMs = 30_000;

/**
 * GETs a registry document: { status, body } with body null unless 200. Each request times out, and none follows a redirect:
 * the registry serves its documents and tarballs directly, so a redirect is a way off the public registry and fails the read.
 */
export async function readRegistry(url, { fetch = globalThis.fetch } = {}) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(fetchTimeoutMs),
  });
  return { status: response.status, body: response.status === 200 ? await response.json() : null };
}

// Rate limits, server errors, and failed or timed-out requests are transient.
const transient = (status) => status === 429 || status >= 500;

/** Like readRegistry, but a thrown request becomes { status: 0 } so polling retries it. */
async function readRegistryForPoll(url, io) {
  try {
    return await readRegistry(url, io);
  } catch (error) {
    (io.log ?? console.log)(`Request to ${url} failed: ${error.message}`);
    return { status: 0, body: null };
  }
}

async function readPackument(name, io) {
  const { status, body } = await readRegistry(packageUrl(name), io);
  if (status === 404) return null;
  if (status !== 200) stop('Registry read failed', `Unexpected HTTP ${status} reading ${name}.`);
  return body;
}

/**
 * Reads both registry documents of `name@version` and classifies them (`classifyPreflight`). Returns { state } or
 * { error }, with `packument` the package document it read (null when absent, undefined when it could not be read), so
 * its dist-tags count whatever the classification says. Each read is made even when the other fails, and either one
 * showing the version published is a collision, whatever the other returned. Never throws.
 */
async function observePreflight(name, version, io) {
  let versionStatus;
  let versionError;
  let packument;
  let packumentError;
  try {
    ({ status: versionStatus } = await readRegistry(packageUrl(name, version), io));
  } catch (error) {
    versionError = error;
  }
  try {
    packument = await readPackument(name, io);
  } catch (error) {
    packumentError = error;
  }
  try {
    const listed = Object.hasOwn(packument?.versions ?? {}, version) || Object.values(packument?.['dist-tags'] ?? {}).includes(version);
    if (versionError && !listed) throw versionError;
    if (packumentError && versionStatus !== 200) throw packumentError;
    return { state: classifyPreflight({ name, version, versionStatus: versionStatus ?? 0, packument: packument ?? null }), packument };
  } catch (error) {
    return { error, packument };
  }
}

export async function preflight(version, io = {}, name = PACKAGE_NAME) {
  parseCandidate(name, version);
  const { state, error } = await observePreflight(name, version, io);
  if (error) throw error;
  return state;
}

/**
 * Polls until `attempt` returns a value other than undefined, or throws after
 * `attempts` tries, with `hint` after the timeout's message. Errors from `attempt` stop immediately.
 */
export async function poll(label, attempt, { attempts, intervalMs, hint, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), log = console.log }) {
  for (let index = 1; index <= attempts; index += 1) {
    const result = await attempt();
    if (result !== undefined) return result;
    if (index < attempts) {
      log(`Waiting for ${label} (attempt ${index} of ${attempts})`);
      await sleep(intervalMs);
    }
  }
  const minutes = Math.round(((attempts - 1) * intervalMs) / 60_000);
  stop('Registry propagation timeout', `${label} did not appear after ${attempts} attempts${minutes > 0 ? ` (about ${minutes} minutes)` : ''}.${hint ? ` ${hint}` : ''}`);
}

// What npm prints when the registry accepted a publish it has not finished processing (a large tarball can take minutes).
const processingNotice = /being processed and may take a few minutes to become available/iu;

/**
 * Reads back a publish: the version document first (integrity and provenance),
 * then the packument's dist-tags, each with bounded retries for CDN propagation.
 * Defaults allow about 15 minutes for the version and 15 more for the dist-tags: npm has taken 8 minutes to show a 3 MB
 * tarball it accepted. `processing` says npm printed that the package is being processed, which a timeout then repeats.
 */
export async function readBack({ name = PACKAGE_NAME, version, expectedIntegrity, recorded, processing = false }, {
  versionAttempts = 61,
  tagAttempts = 61,
  intervalMs = 15_000,
  ...io
} = {}) {
  const hint = processing
    ? 'npm said it is being processed and may take a few minutes to become available, so it has probably landed: re-check the registry before deciding anything, and never republish it.'
    : undefined;
  const versionResult = await poll(`${name}@${version}`, async () => {
    const { status, body } = await readRegistryForPoll(packageUrl(name, version), io);
    if (status === 200) return judgeVersionDocument({ name, version, expectedIntegrity, document: body });
    if (status === 0 || status === 404 || transient(status)) return undefined;
    stop('Registry read failed', `Unexpected HTTP ${status} reading ${name}@${version}.`);
  }, { attempts: versionAttempts, intervalMs, hint, ...io });

  const distTags = await poll(`${name} dist-tags ${parseCandidate(name, version).distTag}=${version}`, async () => {
    const { status, body } = await readRegistryForPoll(packageUrl(name), io);
    if (status === 0 || transient(status)) return undefined;
    if (status !== 200 && status !== 404) stop('Registry read failed', `Unexpected HTTP ${status} reading ${name}.`);
    const packument = status === 404 ? null : body;
    return judgeDistTags({ name, version, recorded, packument }) === 'done' ? packument['dist-tags'] : undefined;
  }, { attempts: tagAttempts, intervalMs, ...io });

  return { ...versionResult, distTags };
}

export function recordedFromEnvironment(environment) {
  const kind = environment.PRE_KIND;
  if (kind !== 'first' && kind !== 'later') stop('Preflight missing', `PRE_KIND must be first or later, not ${JSON.stringify(kind)}.`);
  return { kind, latest: environment.PRE_LATEST ?? '', next: environment.PRE_NEXT ?? '' };
}

export function writeOutputs(environment, values) {
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join('');
  if (environment.GITHUB_OUTPUT) appendFileSync(environment.GITHUB_OUTPUT, lines);
}

function writeSummary(environment, markdown) {
  if (environment.GITHUB_STEP_SUMMARY) appendFileSync(environment.GITHUB_STEP_SUMMARY, markdown);
}

const describe = (state) => (state.kind === 'first'
  ? 'absent (first publish; the registry will set latest)'
  : `dist-tags latest=${state.latest} next=${state.next}`);

/** Logs a preflight's lower-than notice as a GitHub notice annotation, so it shows on the run; returns it, or null. */
function logNotice(log, name, version, state) {
  const notice = lowerThanTags({ name, version, state });
  if (notice) log(`::notice title=Lower than an existing dist-tag::${notice}`);
  return notice;
}

// ---------------------------------------------------------------------------
// The release's package set and its candidate.

/**
 * The version of each package the release publishes, from `name=version` pairs (the workflow's MUXUI_RELEASE_VERSIONS):
 * exactly one pair per member of the publish set, each an admitted candidate version of its package, all rc or all
 * non-rc. That each rc is an rc of the package's source version is `release-set.mjs validate-versions` in the prepare
 * job, which has the sources.
 */
export function parseVersionPairs(text, publishSet) {
  const given = new Map();
  for (const pair of String(text ?? '').split(',').map((part) => part.trim()).filter(Boolean)) {
    const [name, version, ...extra] = pair.split('=');
    if (version === undefined || extra.length > 0) stop('Invalid versions', `${JSON.stringify(pair)} is not name=version.`);
    if (!publishSet.packages.some((entry) => entry.name === name)) stop('Invalid versions', `${name} is not in the publish set.`);
    if (given.has(name)) stop('Invalid versions', `${name} is listed twice.`);
    parseCandidate(name, version);
    given.set(name, version);
  }
  const missing = publishSet.packages.filter(({ name }) => !given.has(name)).map(({ name }) => name);
  if (missing.length > 0) stop('Invalid versions', `Every release publishes every member of the set; missing ${missing.join(', ')}.`);
  const { problem } = releaseDistTag(given);
  if (problem) stop('Invalid versions', `${problem[0].toUpperCase()}${problem.slice(1)}.`);
  return new Map(publishSet.packages.map(({ name }) => [name, given.get(name)]));
}

const integrityOf = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
const integrityPattern = /^sha512-[A-Za-z0-9+/]{86}==$/u;

/** The integrities the `tarball-sha512` input authorizes: one sha512 per tarball, comma separated. */
function parseAuthorized(text) {
  const listed = String(text ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  const bad = listed.filter((integrity) => !integrityPattern.test(integrity));
  if (bad.length > 0) stop('Integrity mismatch', `The tarball-sha512 input lists ${JSON.stringify(bad)}, ${bad.length === 1 ? 'which is not a sha512 integrity' : 'which are not sha512 integrities'}.`);
  return new Set(listed);
}

/**
 * Stops unless the tarball-sha512 input (`text`) authorizes exactly the tarballs a release publishes: the sha512
 * integrities of `published` (their manifest records), no more and no fewer, comma separated.
 */
export function assertAuthorizedTarballs(published, text) {
  const authorized = parseAuthorized(text);
  const recorded = new Set(published.map((record) => record.integrity));
  if (authorized.size !== recorded.size || ![...recorded].every((integrity) => authorized.has(integrity))) {
    stop('Integrity mismatch', `This release publishes ${published.map((record) => `${record.name} ${record.integrity}`).join(', ')}; the tarball-sha512 input authorizes ${authorized.size === 0 ? 'nothing' : [...authorized].join(', ')}.`);
  }
}

/**
 * Reads the downloaded candidate the way the publish job must trust it: exactly the tarball of each package and the
 * portfolio manifest; the manifest is for this commit (`revision`), lists the set in publish order at the versions
 * the inputs name, and publishes to the dist-tag those versions publish to; each tarball is the manifest's recorded bytes
 * (sha512); and the tarballs are exactly the ones the operator authorized (`expectedIntegrity`, the tarball-sha512 input:
 * their sha512 integrities, comma separated). The prepare job already verified the manifest against its sources, and
 * each tarball's own `publishConfig.tag` against that dist-tag; this repeats only what the bytes and inputs can show.
 * Returns the packages to publish, in publish order, as { name, version, file, integrity, distTag }, `distTag` the
 * manifest's.
 */
export function readCandidateSet({ directory, publishSet, versions, revision, expectedIntegrity }) {
  const expected = candidateFileNames(publishSet, versions);
  const found = readdirSync(directory).sort();
  if (found.join() !== [...expected].sort().join()) {
    stop('Candidate ambiguous', `Expected exactly the tarball of each package and one release manifest, ${JSON.stringify(expected)}; found ${JSON.stringify(found)}.`);
  }
  const manifest = JSON.parse(readFileSync(join(directory, PORTFOLIO_MANIFEST_FILE), 'utf8'));
  if (manifest.source?.revision !== revision) {
    stop('Candidate lineage', `The release manifest is for ${manifest.source?.revision}; this run is at ${revision}.`);
  }
  const records = manifest.packages ?? [];
  if (records.map(({ name }) => name).join() !== publishSet.packages.map(({ name }) => name).join()) {
    stop('Candidate lineage', `The release manifest lists ${records.map(({ name }) => name).join(', ')}, not the publish set in order.`);
  }
  const { distTag, problem } = releaseDistTag(versions);
  if (problem) stop('Invalid versions', `${problem[0].toUpperCase()}${problem.slice(1)}.`);
  if (manifest.publication?.distTag !== distTag) {
    stop('Dist-tag mismatch', `The release manifest publishes to ${JSON.stringify(manifest.publication?.distTag ?? null)}; the versions ${[...versions.values()].join(', ')} publish to ${distTag}.`);
  }
  const packages = [];
  for (const record of records) {
    const { name } = record;
    const version = versions.get(name);
    if (record.version !== version || record.file !== tarballFileName(name, version)) {
      stop('Version mismatch', `${name} is ${record.version} (${record.file}) in the release manifest; the version input is ${version}.`);
    }
    const file = join(directory, record.file);
    const integrity = integrityOf(readFileSync(file));
    if (!integrityPattern.test(record.integrity ?? '') || integrity !== record.integrity) {
      stop('Integrity mismatch', `${name}@${version} tarball is ${integrity}; the release manifest records ${record.integrity}.`);
    }
    // Every publish command takes its dist-tag from the verified manifest, which the check above held to the versions.
    packages.push({ name, version, file, integrity, distTag: manifest.publication.distTag });
  }
  assertAuthorizedTarballs(records, expectedIntegrity);
  return packages;
}

const slsaPredicate = 'https://slsa.dev/provenance/v1';
const hexOfIntegrity = (integrity) => Buffer.from(integrity.slice('sha512-'.length), 'base64').toString('hex');

/**
 * Judges the registry's attestation document of `name@version` (`attestations`, from `dist.attestations.url`): its SLSA
 * provenance statement must be for exactly these bytes (the subject's name and sha512 are the package's and `integrity`'s),
 * built from `sourceCommit` by this repository's publish workflow on main, in one of its runs. The registry accepts that
 * attestation only for a publish its own Sigstore verification passed, and this reads the statement through TLS from
 * the public registry; the bundle's signature and certificate chain are not verified here (`npm audit signatures` does).
 */
export function judgeAttestation({ name, version, integrity, sourceCommit, attestations }) {
  const provenance = (attestations?.attestations ?? []).filter((entry) => entry?.predicateType === slsaPredicate);
  if (provenance.length !== 1) stop('Provenance missing', `${name}@${version} has ${provenance.length} SLSA provenance attestations, not 1.`);
  const envelope = provenance[0].bundle?.dsseEnvelope;
  let statement;
  try {
    statement = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')) ?? {};
  } catch {
    stop('Provenance invalid', `${name}@${version} has an attestation whose statement cannot be read.`);
  }
  const { workflow } = statement.predicate?.buildDefinition?.externalParameters ?? {};
  const run = String(statement.predicate?.runDetails?.metadata?.invocationId ?? '');
  const [subject, ...otherSubjects] = statement.subject ?? [];
  const repositoryUrl = `https://github.com/${PUBLISHING_REPOSITORY}`;
  const runUrl = `${repositoryUrl}/actions/runs/`;
  const checks = {
    'the payload type': envelope.payloadType === 'application/vnd.in-toto+json',
    'the statement type': statement._type === 'https://in-toto.io/Statement/v1' && statement.predicateType === slsaPredicate,
    'a single subject': subject !== undefined && otherSubjects.length === 0,
    'the subject name': subject?.name === `pkg:npm/${name.replace('@', '%40')}@${version}`,
    'the subject sha512': Object.keys(subject?.digest ?? {}).join() === 'sha512' && subject?.digest.sha512 === hexOfIntegrity(integrity),
    'the workflow repository': workflow?.repository === repositoryUrl,
    'the workflow': workflow?.path === PUBLISHING_WORKFLOW && workflow?.ref === 'refs/heads/main',
    'the source commit': (statement.predicate?.buildDefinition?.resolvedDependencies ?? [])
      .some((dependency) => dependency?.uri?.startsWith(`git+${repositoryUrl}@`) && dependency.digest?.gitCommit === sourceCommit),
    'the run': run.startsWith(runUrl) && /^\d+\/attempts\/\d+$/u.test(run.slice(runUrl.length)),
  };
  const wrong = Object.entries(checks).filter(([, holds]) => !holds).map(([what]) => what);
  if (wrong.length > 0) {
    stop('Provenance mismatch', `${name}@${version} has provenance that is not ${integrity} built from ${sourceCommit} by ${PUBLISHING_WORKFLOW} in ${PUBLISHING_REPOSITORY}: wrong ${wrong.join(', ')}.`);
  }
  return { run };
}

// ---------------------------------------------------------------------------
// The post-publication check: what a consumer installing the release gets.

/** `npm <args>` in `cwd`, bounded; the publish job's npm is the one `check-npm` verified. */
function runNpm(args, { cwd, env }) {
  return spawnSync('npm', args, { cwd, env, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
}

/**
 * The environment of the check's npm: no npm script context and no credential (the token, NODE_AUTH_TOKEN, and any npm auth
 * setting), with the user and global configuration pointed at two empty files in `project`, so only the project's `.npmrc`
 * (the public registry) applies.
 */
function checkEnvironment(environment, project) {
  const env = Object.fromEntries(Object.entries(environment).filter(([key]) => !/^(?:npm_|yarn_)/iu.test(key) && key !== 'NODE_AUTH_TOKEN' && key !== 'NPM_TOKEN'));
  return { ...env, npm_config_userconfig: join(project, 'user.npmrc'), npm_config_globalconfig: join(project, 'global.npmrc'), npm_config_engine_strict: 'false' };
}

const npmOutput = (result) => (result.error?.message || result.stderr || result.stdout || `exited with ${result.signal ?? result.status}`).trim().slice(-2000);

// npm error codes after which `npm audit signatures` is run again: an attestation endpoint that still lags the publish
// (404), a throttled or failing registry, or a dropped or timed-out connection.
const transientNpmCode = /^(?:E404|E408|E429|E5\d\d|ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN)$/u;

/**
 * Reads one `npm audit signatures --json` run: { report } when npm reported its invalid, missing, and verified lists, or else
 * { failure, transient }: npm's error code and message, and whether running it again may pass (a transient code, or no
 * output and no code at all).
 */
function readAudit(audit) {
  let parsed;
  try {
    parsed = JSON.parse(audit.stdout);
  } catch {
    parsed = undefined;
  }
  if (Array.isArray(parsed?.invalid) && Array.isArray(parsed.missing) && Array.isArray(parsed.verified)) return { report: parsed };
  const code = audit.error?.code ?? parsed?.error?.code ?? /npm (?:error|ERR!) code (\S+)/u.exec(audit.stderr ?? '')?.[1];
  const message = ([parsed?.error?.summary, parsed?.error?.detail].filter(Boolean).join(' ') || npmOutput(audit)).replace(/\s*\n\s*/gu, ' ');
  return { failure: `${code ?? 'no error code'}: ${message}`, transient: code ? transientNpmCode.test(code) : !String(audit.stdout ?? '').trim() };
}

/**
 * Verifies a published release the way a consumer receives it. A new project outside the checkout, whose npm configuration
 * is empty but for the public registry, installs every package in `packages` ({ name, version, integrity }) at its exact
 * version, with scripts ignored; the install is retried while the registry's install metadata still lags the publish. Then,
 * for each package:
 * - the integrity npm installed it at (package-lock.json) is the authorized one;
 * - `npm audit signatures --json --include-attestations` exits 0 with no invalid and no missing signature, and its
 *   `verified` list (the packages whose attestation it verified: the Sigstore signature and certificate chain of the bundle,
 *   and the registry's signature over the version) holds the package as a direct dependency. The audit is retried, as the
 *   install is, only while npm fails with a transient error (`readAudit`); a report of any invalid or missing signature
 *   fails at once;
 * - the statement npm verified names those bytes, built from `sourceCommit` by this repository's publish workflow on main
 *   (`judgeAttestation`).
 * `run(args, { cwd, env })` runs npm; tests inject it so they touch no network.
 */
export async function verifyPublished({
  packages, sourceCommit, environment = process.env, run = runNpm, installAttempts = 10, auditAttempts = installAttempts, intervalMs = 30_000,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)), log = console.log,
}) {
  const title = 'Post-publication check failed';
  const project = mkdtempSync(join(tmpdir(), 'muxui-published-'));
  try {
    writeFileSync(join(project, 'package.json'), `${JSON.stringify({
      name: 'muxui-published-check', private: true, dependencies: Object.fromEntries(packages.map(({ name, version }) => [name, version])),
    }, null, 2)}\n`);
    writeFileSync(join(project, '.npmrc'), `registry=${REGISTRY}/\n`);
    writeFileSync(join(project, 'user.npmrc'), '');
    writeFileSync(join(project, 'global.npmrc'), '');
    const env = checkEnvironment(environment, project);
    const npm = (args) => run(args, { cwd: project, env });

    await poll('the published packages to install from the registry', async () => {
      const install = npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps']);
      if (install.status === 0) return true;
      log(`npm install failed: ${npmOutput(install).split('\n').at(-1)}`);
      return undefined;
    }, { attempts: installAttempts, intervalMs, sleep, log });
    const lock = JSON.parse(readFileSync(join(project, 'package-lock.json'), 'utf8'));
    for (const { name, version, integrity } of packages) {
      const installed = lock.packages?.[`node_modules/${name}`];
      if (installed?.version !== version || installed.integrity !== integrity) {
        stop(title, `${name} installed as ${installed?.version ?? 'nothing'} with ${installed?.integrity ?? 'no integrity'}; expected ${version} with ${integrity}.`, [name]);
      }
    }

    let auditRuns = 0;
    const { audit, result } = await poll('npm audit signatures to read the published signatures and attestations', async () => {
      auditRuns += 1;
      const audit = npm(['audit', 'signatures', '--json', '--include-attestations']);
      const { report, failure, transient } = readAudit(audit);
      if (report) return { audit, result: report };
      if (!transient) stop(title, `npm audit signatures failed with ${failure}`);
      if (auditRuns === auditAttempts) stop(title, `npm audit signatures failed ${auditAttempts} times; last with ${failure}`);
      log(`npm audit signatures failed with ${failure}`);
      return undefined;
    }, { attempts: auditAttempts, intervalMs, sleep, log });
    const named = (entries) => entries.map((entry) => `${entry.name}@${entry.version}`).join(', ');
    const namesOf = (entries) => entries.map((entry) => entry.name);
    if (result.invalid.length > 0) stop(title, `npm audit signatures found invalid signatures or attestations: ${named(result.invalid)}.`, namesOf(result.invalid));
    if (result.missing.length > 0) stop(title, `npm audit signatures found missing registry signatures: ${named(result.missing)}.`, namesOf(result.missing));
    if (audit.status !== 0) stop(title, `npm audit signatures exited ${audit.status}: ${npmOutput(audit)}`);
    for (const { name, version, integrity } of packages) {
      const covered = result.verified.find((entry) => entry.name === name && entry.version === version
        && entry.location === `node_modules/${name}` && entry.registry === `${REGISTRY}/`);
      if (covered === undefined) stop(title, `npm audit signatures did not verify an attestation of ${name}@${version}.`, [name]);
      try {
        judgeAttestation({ name, version, integrity, sourceCommit, attestations: { attestations: covered.attestationBundles } });
      } catch (error) {
        throw Object.assign(error, { packages: [name] });
      }
    }
    log(`Installed ${packages.map(({ name, version }) => `${name}@${version}`).join(', ')} from ${REGISTRY} at the authorized integrity; npm audit signatures verified each registry signature and Sigstore attestation, built from ${sourceCommit} by ${PUBLISHING_WORKFLOW} on main.`);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Ordered publication and its recovery plan.

/** Keeps a preflight's "version exists" in `progress.taken`, as a refusal of that version for every later plan of the run. */
function noteTaken(progress, name, version, error) {
  if (error instanceof NpmPublicationError && error.title === 'Version exists') {
    progress.taken.push({ name, version, reason: `${error.title}: ${error.message}`, exists: true });
  }
}

/**
 * Publishes `packages` in order, one at a time, and stops at the first failure.
 *
 * First every package is preflighted (read-only), so a collision or drift anywhere in the set stops the release before
 * the first publish. So does a first publish (the package is absent) when there is no `token`: such a package cannot
 * publish through trusted publishing, and nothing falls back. Then for each package: the drift recheck, `publish(package,
 * { token })` (the injected `npm publish`, which may return what npm printed; `token` is given to a first publish only, an
 * existing package publishes through OIDC), and the registry read-back of its integrity, provenance, and dist-tags. Last,
 * `verifyPublished` checks the whole set as a consumer installs it, against `sourceCommit`. Returns { verified, notices }:
 * the packages read back, and the preflight's lower-than notices. A failure rethrows with `error.progress` = { attempted,
 * verified, failed, notices, taken }: the packages whose publish was attempted, those whose read-back passed, the one that
 * failed with the phase it failed in (`verify`, with no package, for the final check, plus the `packages` it named and its
 * `reason`), the notices so far, and each version a preflight or recheck found already on the registry. Nothing later is
 * attempted.
 */
export async function publishSet({ packages, publish, token, sourceCommit, ...io }) {
  const log = io.log ?? console.log;
  const progress = { attempted: [], verified: [], failed: null, notices: [], taken: [] };
  const recorded = new Map();
  for (const { name, version } of packages) {
    let state;
    try {
      state = await preflight(version, io, name);
    } catch (error) {
      noteTaken(progress, name, version, error);
      progress.failed = { name, version, phase: 'preflight' };
      error.progress = progress;
      throw error;
    }
    log(`${name}@${version}: 404 (no collision)`);
    log(`${name} ${describe(state)}`);
    const notice = logNotice(log, name, version, state);
    if (notice) progress.notices.push(notice);
    recorded.set(name, state);
  }
  const firstPublishes = packages.filter(({ name }) => recorded.get(name).kind === 'first').map(({ name }) => name);
  if (firstPublishes.length > 0 && !token) {
    progress.failed = { name: firstPublishes[0], version: packages.find(({ name }) => name === firstPublishes[0]).version, phase: 'preflight' };
    const failure = new NpmPublicationError('First publish needs a token', `${firstPublishes.join(', ')} ${firstPublishes.length === 1 ? 'does' : 'do'} not exist on npm yet, and trusted publishing cannot create a package. Add the temporary NPM_TOKEN secret to the npm-publish environment and dispatch again; nothing falls back and nothing was published.`);
    failure.progress = progress;
    throw failure;
  }
  log(`Preflight passed for ${packages.length} packages; publishing in order.`);

  for (const [index, pkg] of packages.entries()) {
    const { name, version, integrity } = pkg;
    let phase = 'recheck';
    try {
      log(`Publishing ${name}@${version} (${index + 1} of ${packages.length})`);
      assertNoDrift(recorded.get(name), await preflight(version, io, name));
      log(`No drift since the preflight: ${name} ${describe(recorded.get(name))}`);
      phase = 'publish';
      // The preflight's dist-tags go with the attempt, so recovery can tell whether the publish left them as expected.
      progress.attempted.push({ name, version, integrity, recorded: recorded.get(name) });
      // Only a package that does not exist yet gets the token; an existing one publishes through OIDC.
      const first = recorded.get(name).kind === 'first';
      log(`Authentication for ${name}: ${first ? 'temporary npm token (first publish)' : 'trusted publishing (OIDC)'}`);
      // `publish` returns what npm printed, if anything.
      const output = await publish(pkg, { token: first ? token : undefined });
      const processing = processingNotice.test(String(output ?? ''));
      if (processing) log(`npm says ${name}@${version} is being processed and may take a few minutes to become available; the read-back waits for it.`);
      phase = 'read-back';
      log(`Read back ${name}@${version}`);
      const result = await readBack({ name, version, expectedIntegrity: integrity, recorded: recorded.get(name), processing }, io);
      log(`dist.integrity: ${result.integrity}`);
      log(`provenance: ${result.predicateType}`);
      log(`dist-tags: ${JSON.stringify(result.distTags)}`);
      progress.verified.push({ name, version, integrity, distTags: result.distTags });
      log(`Published ${name}@${version} (${index + 1} of ${packages.length})`);
    } catch (error) {
      if (phase === 'recheck') noteTaken(progress, name, version, error);
      progress.failed = { name, version, phase };
      const failure = error instanceof NpmPublicationError ? error : new NpmPublicationError(`${phase === 'publish' ? 'Publish' : 'Registry'} failed`, `${name}@${version}: ${error.message}`);
      failure.progress = progress;
      throw failure;
    }
  }
  // Every package is published and read back; last, what a consumer installs from the registry, with its signatures.
  try {
    await verifyPublished({
      packages: progress.verified, sourceCommit, environment: io.environment, run: io.runNpm, installAttempts: io.installAttempts, intervalMs: io.intervalMs, sleep: io.sleep, log,
    });
  } catch (error) {
    const failure = error instanceof NpmPublicationError ? error : new NpmPublicationError('Post-publication check failed', error.message);
    // The packages the check named, or none when it failed for the whole set; recovery carries the failure into their rows.
    progress.failed = { name: null, version: null, phase: 'verify', packages: failure.packages ?? [], reason: failure.message };
    failure.progress = progress;
    throw failure;
  }
  return { verified: progress.verified, notices: progress.notices };
}

/**
 * Reads, from the registry, what each attempted package actually is, because a failed publish command can still
 * have landed: 'healthy' (the candidate's bytes, with provenance), 'bad-bytes' (another integrity), 'unattested'
 * (the candidate's bytes without provenance), or 'unverified' (unreadable, not visible, or listed without an integrity to compare). A 404 after an attempt is
 * never 'absent': npm may have accepted the PUT with the version visible only later, whether or not the command
 * reported an error, so it stays unverified until read again. A version that landed, healthy or not, is also held to
 * its dist-tags (`recorded`, the preflight's): unless a fresh read shows them as the publish should leave them (its own
 * tag at the version, the other unchanged), it is 'tags-unsettled', with `bytes` its version's state. Read-only.
 */
export async function assessAttempted(attempted, io = {}) {
  return Promise.all(attempted.map(async ({ name, version, integrity, recorded }) => {
    const landed = await assessVersion({ name, version, integrity }, io);
    if (landed.state !== 'healthy' && landed.state !== 'bad-bytes') return landed;
    const reason = await distTagProblem({ name, version, recorded }, io);
    return reason === null ? landed : { name, version, state: 'tags-unsettled', bytes: landed.state, reason };
  }));
}

async function assessVersion({ name, version, integrity }, io) {
  try {
    const { status, body } = await readRegistry(packageUrl(name, version), io);
    if (status !== 200) return { name, version, state: 'unverified' };
    // Without a digest nothing shows which bytes landed, so it is neither healthy nor bad bytes.
    if (!body?.dist?.integrity) return { name, version, state: 'unverified', reason: 'the registry lists no integrity for it, so its bytes cannot be compared yet' };
    try {
      judgeVersionDocument({ name, version, expectedIntegrity: integrity, document: body });
      return { name, version, state: 'healthy' };
    } catch (error) {
      return { name, version, state: body?.dist?.integrity === integrity ? 'unattested' : 'bad-bytes', reason: error.message };
    }
  } catch {
    return { name, version, state: 'unverified' };
  }
}

/** Why a fresh read of `name`'s dist-tags is not what publishing `version` over `recorded` should leave, or null when it is. */
async function distTagProblem({ name, version, recorded }, io) {
  try {
    const packument = await readPackument(name, io);
    if (judgeDistTags({ name, version, recorded, packument }) === 'done') return null;
    return `they do not show the publish yet: ${JSON.stringify(packument?.['dist-tags'] ?? null)}`;
  } catch (error) {
    return error instanceof NpmPublicationError ? error.message : `they could not be read: ${error.message}`;
  }
}

/**
 * The recovery plan after a failed publication. It is a plan and nothing here runs it. `set` is the publish set in order,
 * `assessed` the result of `assessAttempted`, and `failed` the phase that stopped the run. Recovery is the next release:
 * all four packages again, each at the version the registry's observed state admits. A package never attempted keeps its
 * version; a healthy version stays published and the next release moves past it; only a version that published bad bytes
 * is deprecated, with Andrew's yes, and moved past too. An outcome the registry does not settle (an attempted package it
 * does not show, the candidate bytes without provenance, dist-tags the publish did not leave as expected, or a failed
 * post-publication check) stops for a decision, never
 * as "nothing to do" and never as a republish of the same version, and the plan proposes no next release until it is
 * settled. So does `refused` (from `preflightNextRelease`): a proposed version the registry's current state does not admit,
 * which its package's row marks `unavailable` (or `unknown`, when the registry could not be read) in place of the
 * instruction to release it. Until `checked` says the next-version preflight has run, every proposed version is marked
 * provisional.
 */
export function planRecovery({ set, assessed, failed = null, refused = [], checked = false }) {
  const byName = new Map(assessed.map((entry) => [entry.name, entry]));
  // A failed post-publication check holds every row it names (all landed rows when it names none), and any bad bytes,
  // until it is understood: no deprecation is recommended meanwhile.
  const checkFailed = ({ name, state }) => failed?.phase === 'verify'
    && (state === 'bad-bytes' || (state === 'healthy' && (failed.packages?.length ? failed.packages.includes(name) : true)));
  const packages = set.map(({ name, version }) => {
    const assessment = byName.get(name) ?? {};
    const { state = 'not-attempted', bytes, reason } = checkFailed({ name, ...assessment })
      ? { state: 'check-failed', bytes: assessment.state, reason: failed.reason ?? 'see the failure above' }
      : assessment;
    const after = fixForwardVersion(version, name);
    // What recovery read of a landed version, in the words of what was checked: its version document, integrity and
    // provenance metadata (not its signatures; the post-publication check verifies those), and its dist-tags.
    const landed = bytes === 'bad-bytes' ? 'published bad bytes' : 'read back with the candidate integrity and SLSA provenance metadata';
    const readBack = 'read back with the candidate integrity, SLSA provenance metadata and the expected dist-tags';
    // A proposed version is provisional until the next-version preflight has read it.
    const provisional = checked ? '' : ' (provisional until the next-version preflight runs)';
    // `held` is what the row says when the registry refuses its proposed next version: the instruction to release it is dropped.
    const tagsUnsettled = `${landed}, but its dist-tags are not what the release expected (${reason}); stop for a decision, re-check the registry until they are, move no dist-tag by hand, and deprecate nothing until then`;
    // `proposed` is the version the row's next release would publish, which a refusal is matched against.
    const action = {
      'not-attempted': { deprecate: false, nextVersion: version, text: `never attempted; the next release keeps ${version}${provisional}`, held: 'never attempted' },
      healthy: { deprecate: false, nextVersion: after, text: `${readBack}; stays published and is not deprecated; the next release moves to ${after}${provisional}`, held: `${readBack}; stays published and is not deprecated` },
      'bad-bytes': { deprecate: true, nextVersion: after, text: `published bad bytes; deprecate ${version} (with Andrew's yes) and move to ${after}${provisional}`, held: `published bad bytes; deprecate ${version} (with Andrew's yes)` },
      unattested: { deprecate: false, text: 'published the candidate bytes without provenance; stop for a decision, and deprecate nothing automatically' },
      unverified: { deprecate: false, text: `${reason ?? 'the publish may have landed and is not visible yet'}; stop for a decision, re-check the registry later, do not republish this version, and deprecate nothing until it is known` },
      'tags-unsettled': { deprecate: false, text: tagsUnsettled, held: tagsUnsettled, proposed: after },
      'check-failed': { deprecate: false, text: `${landed}, but the post-publication check failed on it (${reason}); stop for a decision, and deprecate nothing until the failure is understood` },
    }[state];
    const { held, proposed = action.nextVersion, ...row } = action;
    const refusal = proposed === undefined ? undefined : refused.find((entry) => entry.name === name && entry.version === proposed);
    if (refusal?.unknown) {
      return { name, version, state, ...(bytes ? { bytes } : {}), ...row, nextVersion: undefined, unknown: proposed, text: `${held}; whether ${proposed} is available is unknown: the registry could not be read, so stop for a decision` };
    }
    if (refusal) {
      return { name, version, state, ...(bytes ? { bytes } : {}), ...row, nextVersion: undefined, unavailable: proposed, text: `${held}; ${proposed} is unavailable: the registry does not admit it for the next release, so stop for a decision` };
    }
    return { name, version, state, ...(bytes ? { bytes } : {}), ...row };
  });
  const unsettled = failed?.phase === 'verify' || refused.length > 0 || packages.some(({ nextVersion }) => nextVersion === undefined);
  const nextVersions = unsettled ? null : packages.map(({ name, nextVersion }) => `${name}=${nextVersion}`).join(',');
  // An rc release never moves latest. A non-rc release moved it for each package its publish reached, and only the next
  // non-rc release moves it again.
  const latest = set.every(({ version }) => releaseChannel(version) === 'rc')
    ? 'latest is not claimed or promoted'
    : 'latest points wherever each attempted publish left it; no dist-tag is moved by hand, and only the next non-rc release moves latest again, with Andrew\'s explicit yes for that exact release';
  return {
    packages,
    nextVersions,
    steps: [
      'stop further publication; preserve every published version and the release manifest',
      ...(failed?.phase === 'verify' ? ['stop for a decision: the post-publication check failed on published versions; deprecate nothing until the failure is understood'] : []),
      ...refused.map(({ name, version, reason, unknown }) => (unknown
        ? `stop for a decision: whether the registry admits ${name}@${version} for the next release is unknown (${reason})`
        : `stop for a decision: the registry does not admit ${name}@${version} for the next release (${reason})`)),
      ...packages.filter(({ deprecate }) => deprecate).map(({ name, text }) => `${name}: ${text}`),
      unsettled
        ? 're-check the registry until every package above is settled, then prepare the next release from it'
        : `prepare the next release of all four packages at ${nextVersions}${checked ? '' : ' once the next-version preflight admits them'}, with a new dry run and a new release manifest; no record is rewritten`,
      latest,
    ],
  };
}

/**
 * Preflights every version a plan proposes (rows of `planRecovery` with a `nextVersion`), against each package's current registry
 * state, exactly as the next release's own preflight will. Returns { refused, packuments }: the refusals as { name, version,
 * reason, exists, unknown } (a version already published, which sets `exists`, dist-tag drift, or a registry that cannot be
 * read, which sets `unknown`), and the package document each preflight read, whatever it concluded of the version (a Map by
 * name; null for an absent package, no entry when it could not be read). Read-only, and it never throws.
 */
export async function preflightNextRelease(packages, io = {}) {
  const refused = [];
  const packuments = new Map();
  for (const { name, nextVersion } of packages) {
    const { error, packument } = await observePreflight(name, nextVersion, io);
    if (packument !== undefined) packuments.set(name, packument);
    if (error) {
      const known = error instanceof NpmPublicationError;
      refused.push({
        name,
        version: nextVersion,
        reason: known ? `${error.title}: ${error.message}` : `the registry could not be read: ${error.message}`,
        exists: known && error.title === 'Version exists',
        unknown: !known || error.title === 'Registry read failed',
      });
    }
  }
  return { refused, packuments };
}

/**
 * The refusals of each version a plan's row proposes (`rows`) that an attempt's preflight recorded at one of its package's
 * dist-tags: that version is published, whatever a later read returns.
 */
const recordedAtTags = (attempted, rows) => rows.flatMap(({ name, nextVersion }) => {
  const recorded = attempted.find((attempt) => attempt.name === name)?.recorded ?? {};
  const tag = nextVersion === undefined ? undefined : ['latest', 'next'].find((key) => recorded[key] === nextVersion);
  return tag ? [{ name, version: nextVersion, reason: `Version exists: the preflight recorded ${name}'s ${tag} dist-tag at ${nextVersion}; never overwrite or republish.`, exists: true }] : [];
});

/**
 * The recovery plan of a failed publication (`progress`, from `publishSet`'s error) for the publish set `set`, from what the
 * registry shows now. Read-only. A published package is healthy only if every dist-tag read recovery makes agrees with what
 * the release expected (its own tag at the version, the other where the preflight saw it): the fresh read in
 * `assessAttempted`, and the final preflight of the proposed next release, whose own read of the package's tags counts
 * whatever it concluded of the proposed version. Any disagreement makes it `tags-unsettled`, and the plan proposes no next
 * release. A final preflight that cannot read the registry for a proposed version leaves that version's availability
 * unknown (its row's `unknown`), which stops the plan as well. A version any read of the run found on the registry
 * (`progress.taken`, a dist-tag an attempt's preflight recorded, or the final preflight) stays refused: its row marks it
 * unavailable, whatever a later read returns and whether or not the other packages are settled.
 */
export async function recoverPublication({ set, progress = {} }, io = {}) {
  const { attempted = [], failed = null } = progress;
  const assessed = await assessAttempted(attempted, io);
  const proposed = planRecovery({ set, assessed, failed, refused: progress.taken ?? [] }).packages;
  const taken = [...(progress.taken ?? []), ...recordedAtTags(attempted, proposed)];
  const plan = planRecovery({ set, assessed, failed, refused: taken });
  // Every row that proposes a version is checked, even when another row has already stopped the plan, so no row says a
  // release keeps or moves to a version nothing has read.
  const { refused, packuments } = await preflightNextRelease(plan.packages.filter(({ nextVersion }) => nextVersion !== undefined), io);
  // The dist-tags the final preflight read count whatever it concluded of the proposed version.
  const reassessed = assessed.map((entry) => {
    if (!packuments.has(entry.name) || (entry.state !== 'healthy' && entry.state !== 'bad-bytes')) return entry;
    const expected = expectedDistTags(attempted.find(({ name }) => name === entry.name));
    const tags = packuments.get(entry.name)?.['dist-tags'] ?? null;
    if (tags && Object.keys(tags).sort().join() === 'latest,next' && tags.latest === expected.latest && tags.next === expected.next) return entry;
    const reason = `the final preflight read dist-tags ${JSON.stringify(tags)}; expected latest=${expected.latest} next=${expected.next}`;
    return { name: entry.name, version: entry.version, state: 'tags-unsettled', bytes: entry.state, reason };
  });
  return planRecovery({ set, assessed: reassessed, failed, refused: [...taken, ...refused], checked: true });
}

/** A step summary's lines for the preflight's lower-than notices, if any. */
const noticeLines = (notices = []) => notices.flatMap((notice) => [`**Notice:** ${notice}`, '']);

const planLines = (plan) => [
  'Recovery plan (a plan only; nothing was deprecated, unpublished, or re-tagged):',
  ...plan.packages.map(({ name, version, state, text }) => `- ${name}@${version}: ${state}; ${text}`),
  ...plan.steps.map((step, index) => `${index + 1}. ${step}`),
  ...(plan.nextVersions ? [`Next release: MUXUI_RELEASE_VERSIONS=${plan.nextVersions}`] : []),
];

/**
 * Reads the registry for what the failed run attempted, and for whether it admits the proposed next release, and prints the
 * recovery plan; never executes it.
 */
async function reportRecovery({ packages, error, environment, io }) {
  const log = io.log ?? console.log;
  const { failed } = error.progress ?? {};
  const plan = await recoverPublication({ set: packages, progress: error.progress }, io);
  const lines = planLines(plan);
  for (const line of lines) log(line);
  writeSummary(environment, [
    '### Publication stopped',
    '',
    ...(failed ? [`Failed: ${failed.name ? `${failed.name}@${failed.version}` : 'the release'} (${failed.phase}): ${error.message}`, ''] : []),
    ...noticeLines(error.progress?.notices),
    '```',
    ...lines,
    '```',
    '',
  ].join('\n'));
  return plan;
}

/**
 * The environment of one `npm publish`. No credential is inherited: the temporary token, NODE_AUTH_TOKEN, and any npm auth
 * setting are removed, so an existing package can only publish through OIDC. A first publish adds `token` as npm's
 * `//registry.npmjs.org/:_authToken` config for this child process alone, not a file. The job's OIDC request variables stay,
 * because provenance is signed with them in both cases.
 */
export function publishEnvironment(environment, token) {
  const env = { ...environment, npm_config_engine_strict: 'false' };
  for (const key of Object.keys(env)) {
    if (key === 'NODE_AUTH_TOKEN' || key === 'NPM_TOKEN' || /^npm_config_.*(?:_authToken|_auth|_password)$/iu.test(key)) delete env[key];
  }
  if (token) env['npm_config_//registry.npmjs.org/:_authToken'] = token;
  return env;
}

// `npm publish` of one candidate tarball, to the dist-tag of the verified release manifest (the tarball's publishConfig
// carries the same one). Run outside the checkout so npm reads no project config; the registry and the candidate's
// publishConfig pin the destination, and no registry-url is set, so no .npmrc is written. npm's output is shown as it
// printed it once the command ends, and returned, so the read-back knows when npm said the package is still processing.
function npmPublish({ file, distTag }, environment, { token }) {
  const result = spawnSync('npm', ['publish', file, '--tag', distTag, '--provenance', '--access', 'public', `--registry=${REGISTRY}`], {
    cwd: environment.RUNNER_TEMP,
    env: publishEnvironment(environment, token),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm publish exited with ${result.signal ?? result.status}: ${npmOutput(result)}`);
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
}

/** The temporary NPM_TOKEN of this run, or undefined (an unset secret is an empty string). Taken out of the environment. */
function takeToken(environment) {
  const token = environment.NPM_TOKEN || undefined;
  delete environment.NPM_TOKEN;
  if (token !== undefined && !/^\S+$/u.test(token)) stop('Environment invalid', 'NPM_TOKEN is not a single-line token.');
  return token;
}

function requireEnvironment(environment, checks) {
  for (const [name, pattern] of Object.entries(checks)) {
    if (!pattern.test(environment[name] ?? '')) stop('Environment invalid', `${name} is ${JSON.stringify(environment[name] ?? null)}.`);
  }
}

/** The verified candidate of this run: the packages to publish, in publish order. */
function candidateFromEnvironment(environment) {
  requireEnvironment(environment, { GITHUB_SHA: /^[0-9a-f]{40}$/u, CANDIDATE_DIR: /^\/\S+$/u });
  const publishSet = readPublishSet();
  const versions = parseVersionPairs(environment.MUXUI_RELEASE_VERSIONS, publishSet);
  return readCandidateSet({
    directory: environment.CANDIDATE_DIR, publishSet, versions, revision: environment.GITHUB_SHA, expectedIntegrity: environment.EXPECTED_SHA512,
  });
}

export async function main(command, environment = process.env, io = {}) {
  const version = environment.VERSION;
  const name = environment.PACKAGE ?? PACKAGE_NAME;
  const log = io.log ?? console.log;
  switch (command) {
    case 'validate-version': {
      const { distTag } = parseCandidate(PACKAGE_NAME, version);
      log(`${version} is an admitted candidate version for ${distTag}; the release after it is ${fixForwardVersion(version)}.`);
      return;
    }
    case 'check-npm': {
      const npmVersion = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
      if (!meetsMinimumNpm(npmVersion)) stop('npm too old', `Trusted publishing needs npm ${MINIMUM_NPM} or later; found ${npmVersion}.`);
      log(`npm ${npmVersion} supports trusted publishing (>= ${MINIMUM_NPM}).`);
      return;
    }
    case 'preflight': {
      const state = await preflight(version, io, name);
      log(`${name}@${version}: 404 (no collision)`);
      log(`${name} ${describe(state)}`);
      logNotice(log, name, version, state);
      writeOutputs(environment, { kind: state.kind, latest: state.latest, next: state.next });
      return;
    }
    case 'preflight-set': {
      const publishSet = readPublishSet();
      const versions = parseVersionPairs(environment.MUXUI_RELEASE_VERSIONS, publishSet);
      const lines = [];
      for (const [packageName, packageVersion] of versions) {
        const state = await preflight(packageVersion, io, packageName);
        log(`${packageName}@${packageVersion}: 404 (no collision)`);
        log(`${packageName} ${describe(state)}`);
        const notice = logNotice(log, packageName, packageVersion, state);
        lines.push(`- ${packageName}@${packageVersion}: ${describe(state)}${notice ? `. **Notice:** ${notice}` : ''}`);
      }
      writeSummary(environment, `### Registry preflight\n\n${lines.join('\n')}\n\nThe set publishes to \`${releaseDistTag(versions).distTag}\`.\n`);
      return;
    }
    case 'recheck': {
      const recorded = recordedFromEnvironment(environment);
      assertNoDrift(recorded, await preflight(version, io, name));
      log(`No drift since the preflight: ${name} ${describe(recorded)}`);
      return;
    }
    case 'read-back': {
      const recorded = recordedFromEnvironment(environment);
      const result = await readBack({ name, version, expectedIntegrity: environment.EXPECTED_SHA512, recorded }, io);
      log(`dist.integrity: ${result.integrity}`);
      log(`provenance: ${result.predicateType}`);
      log(`dist-tags: ${JSON.stringify(result.distTags)}`);
      writeSummary(environment, [
        `### Published ${name}@${version}`,
        '',
        `- dist.integrity: \`${result.integrity}\``,
        `- provenance: \`${result.predicateType}\``,
        `- dist-tags: \`${JSON.stringify(result.distTags)}\``,
        '',
      ].join('\n'));
      return;
    }
    case 'verify-candidate': {
      const packages = candidateFromEnvironment(environment);
      log(`Candidate verified: ${packages.map((entry) => `${entry.name}@${entry.version} ${entry.integrity}`).join(', ')}`);
      return;
    }
    case 'publish-set': {
      requireEnvironment(environment, { RUNNER_TEMP: /^\/\S+$/u });
      const packages = candidateFromEnvironment(environment);
      const token = takeToken(environment);
      log(`Publish set: ${packages.map((entry) => `${entry.name}@${entry.version}`).join(', ')}`);
      try {
        const { verified, notices } = await publishSet({ environment, ...io, packages, token, sourceCommit: environment.GITHUB_SHA, publish: io.publish ?? ((pkg, auth) => npmPublish(pkg, environment, auth)) });
        writeSummary(environment, [
          `### Published to ${packages[0].distTag}`,
          '',
          ...verified.map(({ name: packageName, version: packageVersion, integrity, distTags }) => `- ${packageName}@${packageVersion}: \`${integrity}\`, dist-tags \`${JSON.stringify(distTags)}\``),
          '',
          ...noticeLines(notices),
        ].join('\n'));
      } catch (error) {
        await reportRecovery({ packages, error, environment, io });
        throw error;
      }
      return;
    }
    default:
      stop('Unknown command', `Expected validate-version, check-npm, preflight, preflight-set, recheck, read-back, verify-candidate, or publish-set; got ${JSON.stringify(command)}.`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    await main(process.argv[2]);
  } catch (error) {
    const title = error instanceof NpmPublicationError ? error.title : 'npm publication check failed';
    console.log(`::error title=${title}::${error.message}`);
    process.exitCode = 1;
  }
}
