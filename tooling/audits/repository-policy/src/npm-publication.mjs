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
// deprecate, unpublish, dist-tag, or owner command exists here: a failed publication prints its recovery report and
// decides nothing.
import { execFileSync, spawn } from 'node:child_process';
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
      stop('Package absent', `${name} is absent, so a non-rc release cannot be its first publish: it would leave no next.`);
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
 * GETs a registry document: { status, body } with body null unless 200, and `unparsable` (why) when a 200's body is not a
 * JSON object, so the status of a positive read survives a broken body. Each request times out, and none follows
 * a redirect: the registry serves its documents and tarballs directly, so a redirect is a way off the public registry and
 * fails the read.
 */
export async function readRegistry(url, { fetch = globalThis.fetch } = {}) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(fetchTimeoutMs),
  });
  if (response.status !== 200) return { status: response.status, body: null };
  let body;
  try {
    body = await response.json();
  } catch (error) {
    return { status: 200, body: null, unparsable: error.message };
  }
  // A document is a JSON object; anything else (null, an array, a string) is no usable document.
  return body !== null && typeof body === 'object' && !Array.isArray(body) ? { status: 200, body } : { status: 200, body: null, unparsable: 'the body is not a JSON object' };
}

/** readRegistry that never throws: a failed request is { error }. */
const settledRead = (url, io) => readRegistry(url, io).catch((error) => ({ error }));

// Rate limits, server errors, and failed or timed-out requests are transient.
const transient = (status) => status === 429 || status >= 500;

/** The package document a read returned: null when absent (404); a failed or unreadable read throws. */
function packumentOf(name, read) {
  if (read.error) throw read.error;
  if (read.status === 404) return null;
  if (read.status !== 200) stop('Registry read failed', `Unexpected HTTP ${read.status} reading ${name}.`);
  if (read.body === null) stop('Registry read failed', `${name}'s package document could not be parsed: ${read.unparsable}.`);
  return read.body;
}

/**
 * Reads both registry documents of `name@version`, notes them in `io.ledger`, and classifies them (`classifyPreflight`).
 * Each read is made even when the other fails, and either one showing the version published is a collision, whatever the
 * other returned. With `io.deadline`, each read starts only when it still ends in time (`checkDeadline`).
 */
export async function preflight(version, io = {}, name = PACKAGE_NAME) {
  parseCandidate(name, version);
  checkDeadline(io, `before reading ${name}@${version}`, fetchTimeoutMs);
  const versionRead = await settledRead(packageUrl(name, version), io);
  checkDeadline(io, `before reading ${name}'s package document`, fetchTimeoutMs);
  const packageRead = await settledRead(packageUrl(name), io);
  note(io.ledger, name, { versionRead, packageRead });
  let packument;
  try {
    packument = packumentOf(name, packageRead);
  } catch (error) {
    if (versionRead.status !== 200) throw error;
    packument = null;
  }
  const listed = Object.hasOwn(packument?.versions ?? {}, version) || Object.values(packument?.['dist-tags'] ?? {}).includes(version);
  if (versionRead.error && !listed) throw versionRead.error;
  return classifyPreflight({ name, version, versionStatus: versionRead.status ?? 0, packument });
}

/**
 * Polls until `attempt` returns a value other than undefined, or throws after
 * `attempts` tries, with `hint` after the timeout's message. Errors from `attempt` stop immediately. Before every attempt,
 * the first included, it stops unless an attempt (`attemptMs` at most) still ends by `deadline` (a time `now()` returns).
 */
export async function poll(label, attempt, {
  attempts, intervalMs, hint, deadline, now = Date.now, attemptMs = fetchTimeoutMs, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), log = console.log,
}) {
  for (let index = 1; index <= attempts; index += 1) {
    checkDeadline({ deadline, now }, `while waiting for ${label}`, attemptMs);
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

// The publish job's time limit (its `timeout-minutes`), measured from the job's start (PUBLISH_JOB_STARTED_AT, which the
// job's first step records). publish-set starts nothing that could run past the limit less `REPORT_RESERVE_MINUTES`, which
// covers the recovery report (its reads run in parallel, each bounded at 30 seconds) and the runner's setup before the
// job's first step. Every command it starts is bounded: `npm publish` at 10 minutes, then SIGTERM, then SIGKILL; the
// post-publication check's npm commands at 5 minutes; each registry read at 30 seconds.
export const PUBLISH_JOB_MINUTES = 180;
export const REPORT_RESERVE_MINUTES = 5;
const publishTimeoutMs = 10 * 60_000;
const killGraceMs = 10_000;
const npmCommandTimeoutMs = 5 * 60_000;
// What one publish may take: the recheck's two reads, then `npm publish` with its SIGTERM and SIGKILL graces
// (`runBounded`); and what one of the check's npm commands may take, with the same graces.
const publishStepMs = 2 * fetchTimeoutMs + publishTimeoutMs + 3 * killGraceMs;
const npmCommandStepMs = npmCommandTimeoutMs + 3 * killGraceMs;

/**
 * Stops unless something that takes up to `needMs` and starts now still ends by `deadline` (if any): the time publish-set
 * must stop by, so the report prints before the job limit cancels the job.
 */
function checkDeadline({ deadline, now = Date.now }, during, needMs = 0) {
  if (deadline !== undefined && now() + needMs > deadline) {
    stop('Publication deadline', `The publish job's ${PUBLISH_JOB_MINUTES}-minute limit leaves too little time ${during}; publish-set stops here so the recovery report prints in time.`);
  }
}

/** The job's start from PUBLISH_JOB_STARTED_AT (epoch seconds) in milliseconds, or undefined when it is not set. */
function jobStartedAt(environment) {
  const value = environment.PUBLISH_JOB_STARTED_AT ?? '';
  if (value === '') return undefined;
  if (!/^\d+$/u.test(value)) stop('Environment invalid', `PUBLISH_JOB_STARTED_AT is ${JSON.stringify(value)}.`);
  return Number(value) * 1000;
}

/**
 * Watches `npm publish` output as it streams: keeps its last `limit` characters, for a stop message, and notes whether npm
 * printed that the package is being processed (npm prints it on stderr). Each chunk is searched whole, before the tail is
 * truncated, together with the end of the same `stream`'s previous chunk, so the notice is found when it spans two chunks
 * of one stream, whatever the other stream wrote between them.
 */
export function publishOutputWatcher(limit = 4000) {
  let tail = '';
  let processing = false;
  const overlaps = new Map();
  return {
    take(chunk, stream = 'stdout') {
      const text = `${overlaps.get(stream) ?? ''}${chunk}`;
      processing ||= processingNotice.test(text);
      overlaps.set(stream, text.slice(-200));
      tail = `${tail}${chunk}`.slice(-limit);
    },
    get tail() { return tail; },
    get processing() { return processing; },
  };
}

/**
 * Reads back a publish: the version document first (integrity and provenance),
 * then the packument's dist-tags, each with bounded retries for CDN propagation.
 * Defaults allow about 15 minutes for the version and 15 more for the dist-tags: npm has taken 8 minutes to show a 3 MB
 * tarball it accepted. `processing` says npm printed that the package is being processed, which either timeout then
 * repeats. `io.deadline` (with `io.now`) stops either wait early (`poll`).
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
  const log = io.log ?? console.log;
  // A failed request, a transient status, or a body that cannot be parsed is read again.
  const retried = (url, read) => {
    if (read.error) log(`Request to ${url} failed: ${read.error.message}`);
    return Boolean(read.error) || transient(read.status) || (read.status === 200 && read.body === null);
  };
  const versionResult = await poll(`${name}@${version}`, async () => {
    const url = packageUrl(name, version);
    const read = await settledRead(url, io);
    note(io.ledger, name, { versionRead: read });
    if (retried(url, read) || read.status === 404) return undefined;
    if (read.status === 200) return judgeVersionDocument({ name, version, expectedIntegrity, document: read.body });
    stop('Registry read failed', `Unexpected HTTP ${read.status} reading ${name}@${version}.`);
  }, { attempts: versionAttempts, intervalMs, hint, ...io });

  const distTags = await poll(`${name} dist-tags ${parseCandidate(name, version).distTag}=${version}`, async () => {
    const url = packageUrl(name);
    const read = await settledRead(url, io);
    note(io.ledger, name, { packageRead: read });
    if (retried(url, read)) return undefined;
    const packument = packumentOf(name, read);
    return judgeDistTags({ name, version, recorded, packument }) === 'done' ? packument['dist-tags'] : undefined;
  }, { attempts: tagAttempts, intervalMs, hint, ...io });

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

/**
 * `npm <args>` in `cwd` (the publish job's npm is the one `check-npm` verified), killable and bounded like `npm publish`
 * (`runBounded`), with its output collected: { status, signal, stdout, stderr, error }. A command stopped at its time limit
 * has `error.code` ETIMEDOUT, as a timed-out spawnSync does; it never throws. `command` stands in for npm in tests.
 */
export async function runNpm(args, { cwd, env, command = 'npm', timeoutMs = npmCommandTimeoutMs, graceMs = killGraceMs }) {
  const output = { stdout: [], stderr: [] };
  const { code, signal, timedOut, error } = await runBounded(command, args, {
    cwd, env, timeoutMs, graceMs, onStdout: (chunk) => output.stdout.push(chunk), onStderr: (chunk) => output.stderr.push(chunk),
  });
  const text = (chunks) => Buffer.concat(chunks).toString('utf8');
  const stopped = timedOut ? Object.assign(new Error(`npm ${args[0]} did not finish within its time limit and was stopped`), { code: 'ETIMEDOUT' }) : undefined;
  return { status: timedOut ? null : code, signal, stdout: text(output.stdout), stderr: text(output.stderr), error: error ?? stopped };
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
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)), log = console.log, deadline, now,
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
    const npm = async (args) => run(args, { cwd: project, env });

    await poll('the published packages to install from the registry', async () => {
      const install = await npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps']);
      if (install.status === 0) return true;
      log(`npm install failed: ${npmOutput(install).split('\n').at(-1)}`);
      return undefined;
    }, { attempts: installAttempts, intervalMs, sleep, log, deadline, now, attemptMs: npmCommandStepMs });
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
      const audit = await npm(['audit', 'signatures', '--json', '--include-attestations']);
      const { report, failure, transient } = readAudit(audit);
      if (report) return { audit, result: report };
      if (!transient) stop(title, `npm audit signatures failed with ${failure}`);
      if (auditRuns === auditAttempts) stop(title, `npm audit signatures failed ${auditAttempts} times; last with ${failure}`);
      log(`npm audit signatures failed with ${failure}`);
      return undefined;
    }, { attempts: auditAttempts, intervalMs, sleep, log, deadline, now, attemptMs: npmCommandStepMs });
    const named = (entries) => entries.map((entry) => `${entry.name}@${entry.version}`).join(', ');
    // Every package either list names is reported, not only the first list's.
    const flagged = [...result.invalid, ...result.missing];
    if (flagged.length > 0) {
      stop(title, [
        result.invalid.length > 0 ? `npm audit signatures found invalid signatures or attestations: ${named(result.invalid)}.` : '',
        result.missing.length > 0 ? `npm audit signatures found missing registry signatures: ${named(result.missing)}.` : '',
      ].filter(Boolean).join(' '), [...new Set(flagged.map((entry) => entry.name))]);
    }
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
// What this run's reads showed: the ledger the recovery report is made from.

/**
 * A ledger of what this run's registry reads showed of each release version, by package name. Every read of a release
 * package's version document or package document is noted (`note`), so a read that showed the version published is never
 * lost to a later stale or failed one. An entry is { version, seen, integrities, missingIntegrity, provenance,
 * missingProvenance, tags, tagReads, listed, versionRead, packageRead }: where the version was seen published, the
 * integrities any document showed for it and the provenance metadata its version documents showed, the dist-tags last
 * read (null when the package was absent) and every distinct set read, whether the last package document listed the
 * version, and how the last read of each document went.
 */
export function createLedger(packages) {
  return new Map(packages.map(({ name, version }) => [name, {
    version, seen: [], integrities: [], missingIntegrity: false, provenance: false, missingProvenance: false, tags: undefined, tagReads: [], listed: false, versionRead: 'not read', packageRead: 'not read',
  }]));
}

/** How a read (from `settledRead`) went, as the report prints it. */
const describeRead = ({ status, error, unparsable }) => {
  if (error) return `failed (${error.message})`;
  if (unparsable) return `answered 200 with no usable document (${unparsable})`;
  if (status === 200) return 'answered 200';
  if (status === 404) return 'answered 404 (not found)';
  return `answered HTTP ${status}`;
};

/** Notes a read of `name`'s version document (`versionRead`) and package document (`packageRead`) in `ledger`, if any. */
function note(ledger, name, { versionRead, packageRead } = {}) {
  const entry = ledger?.get(name);
  if (!entry) return;
  const saw = (where) => {
    if (!entry.seen.includes(where)) entry.seen.push(where);
  };
  if (versionRead) {
    entry.versionRead = describeRead(versionRead);
    if (versionRead.status === 200) {
      saw('the version document answered 200');
      const dist = versionRead.body?.dist;
      if (versionRead.body) {
        if (!dist?.integrity) entry.missingIntegrity = true;
        else if (!entry.integrities.includes(dist.integrity)) entry.integrities.push(dist.integrity);
        if (/^https:\/\/slsa\.dev\/provenance\//u.test(dist?.attestations?.provenance?.predicateType ?? '')) entry.provenance = true;
        else entry.missingProvenance = true;
      }
    }
  }
  if (packageRead) {
    entry.packageRead = describeRead(packageRead);
    entry.listed = false;
    const tagsRead = (tags) => {
      entry.tags = tags;
      if (!entry.tagReads.some((earlier) => JSON.stringify(earlier) === JSON.stringify(tags))) entry.tagReads.push(tags);
    };
    if (packageRead.status === 404) tagsRead(null);
    if (packageRead.status === 200 && packageRead.body) {
      // A copy: what this read showed, whatever later happens to the document it came from.
      const tags = { ...packageRead.body['dist-tags'] };
      // The version's key is the evidence, whatever its value (npm has served null entries).
      if (Object.hasOwn(packageRead.body.versions ?? {}, entry.version)) {
        entry.listed = true;
        saw('the package document listed it');
        const integrity = packageRead.body.versions[entry.version]?.dist?.integrity;
        if (integrity && !entry.integrities.includes(integrity)) entry.integrities.push(integrity);
      }
      for (const [tag, target] of Object.entries(tags)) if (target === entry.version) saw(`the ${tag} dist-tag pointed at it`);
      tagsRead(tags);
    }
  }
}

// ---------------------------------------------------------------------------
// Ordered publication and its recovery report.

/**
 * Publishes `packages` in order, one at a time, and stops at the first failure.
 *
 * First every package is preflighted (read-only), so a collision or drift anywhere in the set stops the release before
 * the first publish. So does a first publish (the package is absent) when there is no `token`: such a package cannot
 * publish through trusted publishing, and nothing falls back. Then for each package: the drift recheck, `publish(package,
 * { token })` (the injected `npm publish`, which may return { processing }; `token` is given to a first publish only, an
 * existing package publishes through OIDC), and the registry read-back of its integrity, provenance, and dist-tags. Last,
 * `verifyPublished` checks the whole set as a consumer installs it, against `sourceCommit`. Every registry read is noted in
 * a ledger (`createLedger`). Nothing starts that could run past the job's limit (`PUBLISH_JOB_MINUTES` from `startedAt`,
 * the job's start, or else now) less `REPORT_RESERVE_MINUTES`: every publish, npm command and wait attempt checks first.
 * Returns { verified, notices }: the packages read back, and the preflight's lower-than notices.
 * A failure rethrows with `error.progress` = { attempted, verified, failed, notices, preflight, ledger }: the packages whose
 * publish was attempted (with the preflight's dist-tags, and whether npm said it is still processing them), those whose
 * read-back passed, the one that failed with the phase it failed in (`verify`, with no package, for the final check, plus
 * the `packages` it named and its `reason`), the notices so far, each preflight's state by name, and the ledger. Nothing
 * later is attempted.
 */
export async function publishSet({ packages, ...rest }) {
  const ledger = createLedger(packages);
  const progress = { attempted: [], verified: [], failed: null, notices: [], preflight: {}, ledger };
  try {
    return await publishInOrder({ packages, ...rest }, progress);
  } catch (error) {
    // Whatever stops the run, recovery gets what it attempted and read.
    if (error !== null && typeof error === 'object' && !error.progress) error.progress = progress;
    throw error;
  }
}

/** publishSet's steps, recording into `progress` (and its ledger) as they go. */
async function publishInOrder({ packages, publish, token, sourceCommit, ...options }, progress) {
  const log = options.log ?? console.log;
  const { ledger } = progress;
  const now = options.now ?? Date.now;
  // The time publish-set must stop by: the job's limit from its start (`startedAt`, or now), less the report's reserve.
  const deadline = (options.startedAt ?? now()) + (PUBLISH_JOB_MINUTES - REPORT_RESERVE_MINUTES) * 60_000;
  const io = { ...options, ledger, now, deadline };
  const recorded = new Map();
  for (const { name, version } of packages) {
    let state;
    try {
      state = await preflight(version, io, name);
    } catch (error) {
      progress.failed = { name, version, phase: 'preflight' };
      // The dist-tags the stopped preflight read, which later reads may replace in the ledger.
      progress.preflight[name] = { stopped: true, tags: ledger.get(name).tags };
      error.progress = progress;
      throw error;
    }
    log(`${name}@${version}: 404 (no collision)`);
    log(`${name} ${describe(state)}`);
    const notice = logNotice(log, name, version, state);
    if (notice) progress.notices.push(notice);
    recorded.set(name, state);
    progress.preflight[name] = state;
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
      checkDeadline(io, `before ${name}@${version} was published`, publishStepMs);
      log(`Publishing ${name}@${version} (${index + 1} of ${packages.length})`);
      assertNoDrift(recorded.get(name), await preflight(version, io, name));
      log(`No drift since the preflight: ${name} ${describe(recorded.get(name))}`);
      phase = 'publish';
      // The preflight's dist-tags go with the attempt, so the report can tell whether the publish left them as expected.
      const attempt = { name, version, integrity, recorded: recorded.get(name), processing: false };
      progress.attempted.push(attempt);
      // Only a package that does not exist yet gets the token; an existing one publishes through OIDC.
      const first = recorded.get(name).kind === 'first';
      log(`Authentication for ${name}: ${first ? 'temporary npm token (first publish)' : 'trusted publishing (OIDC)'}`);
      // `publish` may return { processing }: whether npm said the package is being processed. A failed publish carries it too.
      try {
        attempt.processing = (await publish(pkg, { token: first ? token : undefined }))?.processing === true;
      } catch (error) {
        attempt.processing = error.processing === true;
        throw error;
      }
      if (attempt.processing) log(`npm says ${name}@${version} is being processed and may take a few minutes to become available; the read-back waits for it.`);
      phase = 'read-back';
      log(`Read back ${name}@${version}`);
      const result = await readBack({ name, version, expectedIntegrity: integrity, recorded: recorded.get(name), processing: attempt.processing }, io);
      log(`dist.integrity: ${result.integrity}`);
      log(`provenance: ${result.predicateType}`);
      log(`dist-tags: ${JSON.stringify(result.distTags)}`);
      progress.verified.push({ name, version, integrity, distTags: result.distTags });
      log(`Published ${name}@${version} (${index + 1} of ${packages.length})`);
    } catch (error) {
      progress.failed = { name, version, phase };
      const failure = error instanceof NpmPublicationError ? error : new NpmPublicationError(`${phase === 'publish' ? 'Publish' : 'Registry'} failed`, `${name}@${version}: ${error.message}`);
      failure.progress = progress;
      throw failure;
    }
  }
  // Every package is published and read back; last, what a consumer installs from the registry, with its signatures.
  try {
    await verifyPublished({
      packages: progress.verified, sourceCommit, environment: io.environment, run: io.runNpm, installAttempts: io.installAttempts, intervalMs: io.intervalMs, sleep: io.sleep, log, deadline: io.deadline, now,
    });
  } catch (error) {
    const failure = error instanceof NpmPublicationError ? error : new NpmPublicationError('Post-publication check failed', error.message);
    // The packages the check named, or none when it failed for the whole set; the report carries it into their rows.
    progress.failed = { name: null, version: null, phase: 'verify', packages: failure.packages ?? [], reason: failure.message };
    failure.progress = progress;
    throw failure;
  }
  return { verified: progress.verified, notices: progress.notices };
}

/** The steps every recovery report ends with: recovery decides nothing, and proposes no version and no deprecation. */
export const RECOVERY_STEPS = Object.freeze([
  'stop: publish nothing more from this run',
  'republish no version, whatever a later read shows',
  'move no dist-tag by hand',
  'deprecate nothing until Andrew decides',
  'prepare the next release by hand from the registry state above, with a new dry run and a new release manifest',
]);

/** Whether `tags` (null for an absent package) are the preflight's or what publishing `version` over `recorded` leaves. */
function tagsAllowed({ name, version, recorded, tags }) {
  try {
    judgeDistTags({ name, version, recorded, packument: tags === null ? null : { 'dist-tags': tags } });
    return true;
  } catch {
    return false;
  }
}
const sameTags = (tags, expected) => Boolean(tags) && Object.keys(tags).sort().join() === 'latest,next' && tags.latest === expected.latest && tags.next === expected.next;
/** What the preflight read of a package's dist-tags, as a row prints it. */
function preflightText(state) {
  if (!state) return 'nothing (it stopped before this package)';
  if (state.stopped) {
    const { tags } = state;
    const read = tags === null ? 'the package absent' : tags === undefined ? 'no dist-tags' : (Object.keys(tags).sort().join() === 'latest,next' ? `latest=${tags.latest} next=${tags.next}` : JSON.stringify(tags));
    return `${read}, and stopped at this package`;
  }
  return state.kind === 'first' ? 'the package absent' : `latest=${state.latest} next=${state.next}`;
}
const tagsText = (tags) => (tags === null ? 'the package was absent' : tags === undefined ? 'none read' : JSON.stringify(tags));

/**
 * One package's row of the report, from the ledger `entry` of what the run read, its `attempt` (if its publish was
 * attempted), the `candidate` integrity, the preflight's `state`, and the `failed` phase. The row is `not attempted`, or
 * `published, matches the candidate` only when the version was seen published, every version document read showed the
 * candidate integrity with provenance metadata, the last reads of both documents answered and its dist-tags are what the
 * publish leaves (its own tag at the version, the other where the preflight saw it), and no post-publication check failure
 * covers it. Anything else `needs a decision`, with its reasons.
 */
function reportRow({ name, version, candidate, entry, attempt, preflightState, failed }) {
  const reasons = [];
  const named = failed?.phase === 'verify' && failed.packages?.includes(name);
  const wholeSet = failed?.phase === 'verify' && !failed.packages?.length;
  if (!attempt) {
    if (entry.seen.length > 0) reasons.push('this run did not publish it, but a read showed the version published');
  } else {
    if (entry.seen.length === 0) {
      reasons.push(`the publish was attempted, and no read showed the version published${attempt.processing ? '; npm said it is being processed, so it has probably landed' : ''}`);
    } else {
      const others = entry.integrities.filter((integrity) => integrity !== candidate);
      if (others.length > 0) reasons.push(`a read showed another integrity: ${others.join(', ')}`);
      if (entry.missingIntegrity || entry.integrities.length === 0) reasons.push('a version document showed no integrity, or none could be read');
      if (entry.missingProvenance || !entry.provenance) reasons.push('a version document showed no provenance metadata, or none could be read');
      if (entry.versionRead !== 'answered 200') reasons.push(`the last read of the version document ${entry.versionRead}`);
      if (entry.packageRead !== 'answered 200') reasons.push(`the last read of the package document ${entry.packageRead}`);
      else if (!entry.listed) reasons.push('the last read of the package document did not list the version');
      const expected = expectedDistTags(attempt);
      if (!sameTags(entry.tags, expected)) reasons.push(`the last dist-tags read are not what the publish leaves (latest=${expected.latest} next=${expected.next})`);
      // Any read of dist-tags that were neither the preflight's (not yet updated) nor what the publish leaves is drift,
      // which stays a reason however a later read answers.
      for (const tags of entry.tagReads) {
        if (JSON.stringify(tags) !== JSON.stringify(entry.tags) && !tagsAllowed({ name, version, recorded: attempt.recorded, tags })) {
          reasons.push(`a read showed dist-tags that are neither the preflight's nor what the publish leaves: ${JSON.stringify(tags)}`);
        }
      }
    }
    if (named) reasons.push(`the post-publication check named it: ${failed.reason}`);
    if (wholeSet) reasons.push(`the post-publication check failed for the whole set: ${failed.reason}`);
  }
  const state = reasons.length > 0 ? 'needs a decision' : attempt ? 'published, matches the candidate' : 'not attempted';
  const seen = entry.seen.length > 0;
  const lines = [
    `- ${name}@${version}: ${state}`,
    `  publish: ${attempt ? `attempted${attempt.processing ? '; npm said it is being processed' : ''}` : 'not attempted'}`,
    `  seen published: ${seen ? entry.seen.join('; ') : 'no read showed it'}`,
    ...(seen ? [
      `  integrity: ${entry.integrities.length === 0 ? 'none readable' : entry.integrities.map((integrity) => `${integrity}${integrity === candidate ? ' (the candidate\'s)' : ''}`).join(', ')}${entry.integrities.some((integrity) => integrity !== candidate) ? `; the candidate's is ${candidate}` : ''}`,
      `  provenance metadata: ${entry.provenance ? (entry.missingProvenance ? 'seen, and missing in another read' : 'seen') : 'not seen'}`,
    ] : []),
    `  dist-tags: last read ${tagsText(entry.tags)}; the preflight read ${preflightText(preflightState)}`,
    `  last reads: version document ${entry.versionRead}; package document ${entry.packageRead}`,
    ...(reasons.length > 0 ? ['  needs a decision because:', ...reasons.map((reason) => `    - ${reason}`)] : []),
  ];
  return { name, version, state, publish: attempt ? 'attempted' : 'not attempted', seen: entry.seen, integrities: entry.integrities, tags: entry.tags, reasons, lines };
}

/**
 * The recovery report of a failed publication (`progress`, from `publishSet`'s error) for the publish set `set` (in order,
 * with each candidate's `integrity`). Recovery reads each package's version document and package document once more, notes
 * them with every earlier read of the run, and reports, for each package, what those reads showed and one plain state:
 * `not attempted`, `published, matches the candidate`, or `needs a decision` with its reasons, plus `notes` for the set
 * (a post-publication check that named packages outside the release). It decides nothing: it proposes no next version and
 * no deprecation, and ends with `RECOVERY_STEPS`. Read-only.
 */
export async function recoverPublication({ set, progress = {} }, io = {}) {
  const { attempted = [], failed = null, preflight: preflightStates = {} } = progress;
  const ledger = progress.ledger ?? createLedger(set);
  await Promise.all(set.map(async ({ name, version }) => {
    const [versionRead, packageRead] = await Promise.all([settledRead(packageUrl(name, version), io), settledRead(packageUrl(name), io)]);
    note(ledger, name, { versionRead, packageRead });
  }));
  const packages = set.map(({ name, version, integrity }) => {
    const attempt = attempted.find((entry) => entry.name === name);
    return reportRow({
      name, version, candidate: attempt?.integrity ?? integrity, entry: ledger.get(name), attempt, preflightState: preflightStates[name], failed,
    });
  });
  // A post-publication check that names packages outside the release (a dependency) is shown once, for the set.
  const outside = failed?.phase === 'verify' ? (failed.packages ?? []).filter((name) => !set.some((entry) => entry.name === name)) : [];
  const notes = outside.length > 0 ? [`the post-publication check failed on packages outside the release (${outside.join(', ')}): ${failed.reason}`] : [];
  return { notes, packages, steps: [...RECOVERY_STEPS] };
}

/** A step summary's lines for the preflight's lower-than notices, if any. */
const noticeLines = (notices = []) => notices.flatMap((notice) => [`**Notice:** ${notice}`, '']);

const reportLines = (report) => [
  'Recovery report (a report only; nothing was published again, deprecated, unpublished, or re-tagged):',
  ...report.notes.map((note) => `Set: ${note}`),
  ...report.packages.flatMap(({ lines }) => lines),
  ...report.steps.map((step, index) => `${index + 1}. ${step}`),
];

/** Reads the registry once more for each package of the failed run and prints the recovery report; returns it. */
async function reportRecovery({ packages, error, environment, io }) {
  const log = io.log ?? console.log;
  const { failed } = error.progress ?? {};
  const report = await recoverPublication({ set: packages, progress: error.progress }, io);
  const lines = reportLines(report);
  for (const line of lines) log(line);
  // The report is in the log already; a summary that cannot be written must not hide the failure being reported.
  try {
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
  } catch (summaryError) {
    log(`::warning title=Step summary not written::${summaryError.message}`);
  }
  return report;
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

/**
 * Runs `command args` with its output passed to `onStdout` and `onStderr` as it arrives, and resolves { code, signal,
 * timedOut, error }; it never rejects. After `timeoutMs` the child gets SIGTERM, after `graceMs` more SIGKILL, and
 * `graceMs` after that the promise settles whatever the child's streams do; a child that exits while something else holds
 * its streams open settles `graceMs` after its exit. So nothing waits on it longer than `timeoutMs` plus three graces.
 */
function runBounded(command, args, { cwd, env, timeoutMs, graceMs, onStdout, onStderr }) {
  return new Promise((resolve) => {
    const timers = [];
    const later = (ms, action) => timers.push(setTimeout(action, ms));
    let settled = false;
    let timedOut = false;
    let exit = {};
    const settle = (error) => {
      if (settled) return;
      settled = true;
      for (const timer of timers) clearTimeout(timer);
      resolve({ code: exit.code ?? null, signal: exit.signal ?? null, timedOut, error });
    };
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.on('error', (error) => settle(error));
    child.on('exit', (code, signal) => {
      exit = { code, signal };
      later(graceMs, () => settle());
    });
    child.on('close', () => settle());
    later(timeoutMs, () => {
      timedOut = true;
      child.kill('SIGTERM');
      later(graceMs, () => {
        child.kill('SIGKILL');
        later(graceMs, () => settle());
      });
    });
  });
}

/**
 * Runs `command args` (`npm publish`) through `runBounded`, streaming its output here as it arrives (`stdout`, `stderr`), so
 * a stalled publish shows its last line, and watching it (`publishOutputWatcher`). Resolves { processing } when it exits 0;
 * otherwise rejects with the output's tail, carrying `processing`.
 */
export async function spawnPublish(command, args, {
  cwd, env, timeoutMs = publishTimeoutMs, graceMs = killGraceMs, stdout = process.stdout, stderr = process.stderr,
} = {}) {
  const watcher = publishOutputWatcher();
  const { code, signal, timedOut, error } = await runBounded(command, args, {
    cwd,
    env,
    timeoutMs,
    graceMs,
    onStdout: (chunk) => { stdout.write(chunk); watcher.take(chunk, 'stdout'); },
    onStderr: (chunk) => { stderr.write(chunk); watcher.take(chunk, 'stderr'); },
  });
  const tail = watcher.tail.trim().slice(-2000);
  const { processing } = watcher;
  if (error) throw Object.assign(error, { processing });
  if (timedOut) throw Object.assign(new Error(`npm publish did not finish within its time limit and was stopped: ${tail}`), { processing });
  if (code !== 0) throw Object.assign(new Error(`npm publish exited with ${signal ?? code}: ${tail}`), { processing });
  return { processing };
}

// `npm publish` of one candidate tarball, to the dist-tag of the verified release manifest (the tarball's publishConfig
// carries the same one). Run outside the checkout so npm reads no project config; the registry and the candidate's
// publishConfig pin the destination, and no registry-url is set, so no .npmrc is written.
function npmPublish({ file, distTag }, environment, { token }) {
  return spawnPublish('npm', ['publish', file, '--tag', distTag, '--provenance', '--access', 'public', `--registry=${REGISTRY}`], {
    cwd: environment.RUNNER_TEMP,
    env: publishEnvironment(environment, token),
  });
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
      log(`${version} is an admitted candidate version for ${distTag}.`);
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
      let published;
      try {
        published = await publishSet({ environment, startedAt: jobStartedAt(environment), ...io, packages, token, sourceCommit: environment.GITHUB_SHA, publish: io.publish ?? ((pkg, auth) => npmPublish(pkg, environment, auth)) });
      } catch (error) {
        error.report = await reportRecovery({ packages, error, environment, io });
        throw error;
      }
      // Outside the handler above: the set is published, so a summary that cannot be written fails as itself.
      writeSummary(environment, [
        `### Published to ${packages[0].distTag}`,
        '',
        ...published.verified.map(({ name: packageName, version: packageVersion, integrity, distTags }) => `- ${packageName}@${packageVersion}: \`${integrity}\`, dist-tags \`${JSON.stringify(distTags)}\``),
        '',
        ...noticeLines(published.notices),
      ].join('\n'));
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
