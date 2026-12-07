// What release preparation does to one package of the publish set, and what it checks about the result:
// the candidate manifest (release version, dist-tag, sibling ranges), the packed README's install guidance, the
// `E-P2.1-01` audit of a packed tarball, and the renderer descriptor's pack-time provenance and export audit
// (`E-P2.1-02`). Pure functions; the callers hold the files.
import { posix } from 'node:path';
import { canonicalJson } from './canonical-json.mjs';
import { releaseDistTag } from './release-set.mjs';

export const CANDIDATE_REGISTRY = 'https://registry.npmjs.org';

/**
 * The publish configuration of every candidate of a release (`versions`: package name to version). Its dist-tag follows
 * the versions, `next` for an rc set and `latest` for a non-rc set, so the tarball bytes carry it; a mixed set has none.
 */
export function candidatePublishConfig(versions) {
  const { distTag, problem } = releaseDistTag(versions);
  if (problem) throw new Error(`P2_1_RELEASE_VERSIONS_INVALID: ${problem}`);
  return { access: 'public', tag: distTag, registry: CANDIDATE_REGISTRY };
}

/** Fields a candidate carries over from its source manifest unchanged. */
const carriedFields = ['type', 'license', 'repository', 'homepage', 'bugs', 'engines', 'bin', 'files', 'sideEffects', 'muxUi', 'peerDependencies'];

/** A sibling edge is a package-manager request for the rc and later builds of its line, not an exact pin. */
export const siblingRange = (version) => `^${version}`;

/**
 * The manifest a candidate publishes, from the manifest `pnpm pack` wrote: the release version, `private: false`, the
 * publish configuration with the release's dist-tag, the commit it was built from (`gitHead`, which npm records at
 * publish time as well), and every edge to a publish-set member as a range on that member's release version. Lifecycle
 * scripts and development dependencies are not part of a published package, and neither is a top-level `tag`: npm moves
 * `manifest.tag` ahead of the `--tag` it was given, so only `publishConfig.tag` may name the dist-tag.
 */
export function rewritePackedManifest({ packed, entry, versions, sourceRevision }) {
  const candidate = {
    ...packed,
    version: versions.get(entry.name),
    private: false,
    gitHead: sourceRevision,
    publishConfig: candidatePublishConfig(versions),
  };
  delete candidate.scripts;
  delete candidate.devDependencies;
  delete candidate.tag;
  if (packed.dependencies) {
    candidate.dependencies = Object.fromEntries(Object.entries(packed.dependencies).map(([name, range]) => [
      name,
      entry.runtimeEdges.includes(name) ? siblingRange(versions.get(name)) : range,
    ]));
  }
  return candidate;
}

// The packed README's channel guidance. The source READMEs describe the rc channel (`next`); a non-rc release rewrites
// these exact passages at pack time, and a passage that is missing fails the pack rather than shipping rc guidance.
const latestGuidance = [
  // @muxui/schema, @muxui/catalog, and @muxui/tooling.
  [
    'This package ships only as `-rc.N` prereleases on the `next` dist-tag of npm.\nEvery export is experimental, and no stable or support claim is made. npm also\npoints `latest` at a package\'s first published version; that is not a stable or\n`latest` support claim.',
    'This version is a non-rc release on the `latest` dist-tag of npm; release\ncandidates ship as `-rc.N` prereleases on `next`. Every export is experimental,\nand no stable or support claim is made: `latest` is a release channel, not a\nsupport claim.',
  ],
  // @muxui/react.
  [
    'This package is a prerelease on the `next` dist-tag of the npm registry.',
    'This version is a non-rc release on the `latest` dist-tag of the npm registry.',
  ],
  ['Install the prerelease from the `next` dist-tag on npm:', 'Install the release from the `latest` dist-tag on npm:'],
  [
    ' npm also points `latest` at the first published version; that is not a stable or `latest` support claim.',
    ' `latest` is a release channel, not a stable or support claim; release candidates ship on `next`.',
  ],
];
const nextInstall = /(@muxui\/[a-z0-9-]+)@next\b/gu;
// What an rc release packs in place of the passages written when every release was an rc, which stopped being true once
// `latest` carried a non-rc release. A README that no longer holds them packs unchanged.
const nextGuidance = [
  [
    latestGuidance[0][0],
    'This version is a `-rc.N` release candidate on the `next` dist-tag of npm;\nnon-rc releases ship on `latest`. Every export is experimental, and no stable\nor support claim is made: `latest` is a release channel, not a support claim.',
  ],
  [latestGuidance[3][0], ' Non-rc releases ship on `latest`, a release channel and not a stable or support claim.'],
];

/**
 * The README `name` packs for a release to `distTag`. The rc channel (`next`) packs the source README with `nextGuidance`
 * applied. A non-rc
 * release (`latest`) installs without a dist-tag (`pnpm add @muxui/react`) and describes the `latest` channel; it throws
 * unless the source README holds the rc guidance it replaces.
 */
export function channelReadme(text, { name, distTag }) {
  if (distTag === 'next') return nextGuidance.reduce((rewritten, [from, to]) => rewritten.replace(from, to), text);
  if (distTag !== 'latest') throw new Error(`P2_1_PACK_GUIDANCE_INVALID: ${name}: no README guidance for the dist-tag ${JSON.stringify(distTag)}`);
  let rewritten = text;
  let replaced = 0;
  for (const [from, to] of latestGuidance) {
    if (rewritten.includes(from)) {
      rewritten = rewritten.replace(from, to);
      replaced += 1;
    }
  }
  if (!rewritten.includes(`${name}@next`) || replaced === 0) {
    throw new Error(`P2_1_PACK_GUIDANCE_INVALID: ${name}: the README has no rc channel guidance to rewrite for latest`);
  }
  return rewritten.replace(nextInstall, '$1');
}

/** Why a packed README's install guidance does not match the dist-tag its release publishes to, or null. */
export function readmeChannelProblem(text, { name, distTag }) {
  if (distTag === 'next') return text.includes(`${name}@next`) ? null : `the README does not install ${name}@next`;
  if (text.includes('@next') || text.includes('`next` dist-tag of')) return 'the README still installs from or describes the next dist-tag';
  return new RegExp(`pnpm add (?:-D )?${name.replace('/', '\\/')}(?:\\s|$)`, 'u').test(text) ? null : `the README does not install ${name} from latest`;
}

/**
 * Whether a dependency specifier can only resolve against the registry: a semver range (`7.8.5`, `^1.2.3-rc.1`,
 * `>=1 <2 || 3.x`, a hyphen range) or a dist-tag (`latest`). Anything with a `:`, `/` or `@` is a path, link, Git
 * (URL or SCP form), tarball URL, hosting shorthand, other protocol, or npm alias, and is refused whatever its spelling.
 */
export const isRegistrySpecifier = (range) => /^(?=.*\S)[\w.^~<>=*|+\s-]+$/u.test(String(range));

const targetsOf = (value) => (typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(targetsOf));
const archivePath = (target) => `package/${posix.normalize(target)}`;
const unconditional = new Set(['package/package.json', 'package/README.md', 'package/LICENSE', 'package/NOTICE']);

/**
 * Problems (`{ code, detail }`) in a packed tarball against its publish-set entry and source manifest
 * (`E-P2.1-01`): only the declared public entries and the files `files` allows, no workspace-only entry, no
 * `workspace:` specifier, no dependency outside the registry and the publish set, no `@muxui/tokens`, and sibling
 * edges only along the declared runtime edges, as ranges on this release's rc versions. `entries` are `package/...`
 * archive paths and `packed` the tarball's manifest.
 */
export function findPackedPackageProblems({ entry, source, packed, entries, versions, sourceRevision }) {
  const problems = [];
  const add = (code, detail) => problems.push({ code, detail });
  const drift = (detail) => add('P2_1_PACK_MANIFEST_DRIFT', detail);

  if (packed.name !== entry.name || packed.version !== versions.get(entry.name)) drift(`${packed.name}@${packed.version} is not ${entry.name}@${versions.get(entry.name)}`);
  if (packed.private !== false) drift('private is not false');
  if (packed.scripts !== undefined) drift('lifecycle scripts are packed');
  if (packed.devDependencies !== undefined) drift('devDependencies are packed');
  if (packed.gitHead !== sourceRevision) drift(`gitHead is ${packed.gitHead}, not the release commit`);
  if (canonicalJson(packed.publishConfig) !== canonicalJson(candidatePublishConfig(versions))) drift('publishConfig is not the candidate publish configuration');
  if (packed.tag !== undefined) drift(`a top-level tag (${JSON.stringify(packed.tag)}) is packed; npm would publish to it instead of publishConfig.tag`);
  for (const field of carriedFields) {
    if (canonicalJson(packed[field] ?? null) !== canonicalJson(source[field] ?? null)) drift(`${field} differs from the source manifest`);
  }

  // Exports: the declared public entries, and none of the workspace-only ones.
  const declared = source.publishConfig?.exports ?? source.exports ?? {};
  const workspaceOnly = Object.keys(source.exports ?? {}).filter((key) => !Object.hasOwn(declared, key));
  const leakedEntries = workspaceOnly.filter((key) => Object.hasOwn(packed.exports ?? {}, key));
  if (leakedEntries.length > 0) add('P2_1_PACK_ENTRY_LEAKED', `workspace-only entries are exported: ${leakedEntries.join(', ')}`);
  else if (canonicalJson(packed.exports ?? null) !== canonicalJson(declared)) add('P2_1_PACK_EXPORTS_DRIFT', 'exports differ from the declared public entries');
  const publicTargets = new Set([...targetsOf(declared), ...targetsOf(source.bin)].map(archivePath));
  const leakedFiles = workspaceOnly.flatMap((key) => targetsOf(source.exports[key])).map(archivePath)
    .filter((path) => !publicTargets.has(path) && entries.includes(path));
  if (leakedFiles.length > 0) add('P2_1_PACK_ENTRY_LEAKED', `workspace-only files are packed: ${leakedFiles.join(', ')}`);

  // Files: the allowlist, and every public target present.
  const allowed = (path) => unconditional.has(path) || (source.files ?? []).some((file) => {
    const declaredPath = archivePath(file);
    return path === declaredPath || path.startsWith(`${declaredPath}/`);
  });
  const undeclared = entries.filter((path) => !allowed(path));
  if (undeclared.length > 0) add('P2_1_PACK_FILE_UNDECLARED', `files outside the allowlist: ${undeclared.join(', ')}`);
  const missing = [...publicTargets].filter((target) => (target.endsWith('*')
    ? !entries.some((path) => path.startsWith(target.slice(0, -1)))
    : !entries.includes(target)));
  if (missing.length > 0) add('P2_1_PACK_ENTRY_MISSING', `public entries are not packed: ${missing.join(', ')}`);

  // Dependencies: registry packages at the range the source declares, and only the declared Mux UI edges.
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [dependency, range] of Object.entries(packed[field] ?? {})) {
      const declared = source[field]?.[dependency];
      if (String(range).startsWith('workspace:')) add('P2_1_PACK_WORKSPACE_SPECIFIER', `${field} ${dependency} keeps its workspace specifier`);
      else if (dependency === '@muxui/tokens') add('P2_1_PACK_TOKENS_DEPENDENCY', `${field} ${dependency}: tokens stay a private build authority`);
      else if (dependency.startsWith('@muxui/')) {
        if (!(field === 'dependencies' && entry.runtimeEdges.includes(dependency))) {
          add('P2_1_PACK_UNLISTED_DEPENDENCY', `${field} ${dependency} is not an allowed Mux UI edge`);
        }
      } else if (!isRegistrySpecifier(range)) {
        add('P2_1_PACK_DEPENDENCY_SOURCE', `${field} ${dependency} is ${range}, not a registry range`);
      } else if (declared === undefined) {
        add('P2_1_PACK_UNLISTED_DEPENDENCY', `${field} ${dependency} is not a dependency the source declares`);
      } else if (range !== declared) {
        add('P2_1_PACK_DEPENDENCY_SOURCE', `${field} ${dependency} is ${range}, not the source's ${declared}`);
      }
    }
  }
  for (const edge of entry.runtimeEdges) {
    if (packed.dependencies?.[edge] !== siblingRange(versions.get(edge))) {
      add('P2_1_PACK_EDGE_RANGE', `dependencies ${edge} is ${packed.dependencies?.[edge]}, not ${siblingRange(versions.get(edge))}`);
    }
  }
  return problems;
}

export function assertPackedPackage(options) {
  const problems = findPackedPackageProblems(options);
  if (problems.length > 0) {
    throw new Error(`${problems[0].code}: ${options.entry.name}: ${problems.map(({ code, detail }) => `${detail} (${code})`).join('; ')}`);
  }
}

/**
 * The renderer descriptor with the release it was packed for. The provenance records where these bytes came from;
 * the resolver reads it and never compares it, so a catalog-only release leaves an unchanged package valid. The
 * source must be the generator's canonical form, so the stamped bytes stay canonical too.
 */
export function stampDescriptorProvenance(text, provenance) {
  const descriptor = JSON.parse(text);
  if (descriptor.provenance !== undefined || `${canonicalJson(descriptor)}\n` !== text) {
    throw new Error('P2_1_DESCRIPTOR_STAMP_INVALID: the descriptor is not the generator\'s canonical form without provenance');
  }
  return `${canonicalJson({ ...descriptor, provenance })}\n`;
}

const memberName = /^[A-Za-z_$][\w$]*$/u;

/**
 * Each descriptor binding's export identity, `<package>[/<subpath>]#<Member>`: exactly one `#`, then a plain
 * identifier. `valid` is false for anything else, the way the installed resolver rejects it.
 */
export function descriptorExports(descriptor) {
  return Object.entries(descriptor.bindings ?? {}).map(([binding, { export: identity }]) => {
    const parts = String(identity).split('#');
    const [specifier, member] = parts;
    return { binding, identity: String(identity), specifier, member, valid: parts.length === 2 && specifier.length > 0 && memberName.test(member) };
  });
}

/** Whether `specifier` is the package or a subpath of it (`<package>/<subpath>`). */
export const isPackageSpecifier = (specifier, packageName) => specifier === packageName || specifier.startsWith(`${packageName}/`);

/**
 * Problems in a descriptor against the exports its installed package really has (`E-P2.1-02`). `exportNames` maps a
 * module specifier to the names that module exports, and each binding must name `packageName` or one of its modules.
 * A member a different module exports does not count: `@muxui/react/markdown#Button` fails when only the package
 * root exports `Button`.
 */
export function findDescriptorExportProblems(descriptor, exportNames, { packageName }) {
  return descriptorExports(descriptor).flatMap(({ binding, identity, specifier, member, valid }) => {
    if (!valid) return [`${binding}: ${identity} is not <specifier>#<Member>`];
    if (!isPackageSpecifier(specifier, packageName)) return [`${binding}: ${specifier} is not ${packageName} or one of its modules`];
    const names = exportNames.get(specifier);
    if (names === undefined) return [`${binding}: ${specifier} is not an importable module of the package`];
    return names.includes(member) ? [] : [`${binding}: ${specifier} does not export ${member}`];
  });
}
