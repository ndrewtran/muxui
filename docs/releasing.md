# Releasing

Publishing, a dist-tag change, deprecation and unpublishing each need Andrew's
explicit yes for that exact release. Nothing else here publishes.

Every release publishes all four packages (schema, catalog, tooling, React)
together, on one of two channels. A set that mixes them is refused.

- **rc release** (to `next`): each version is `<source version>-rc.N`, the rc
  after the registry's `next` or `rc.1` of a strictly higher base.
  `@muxui/react` stays `0.1.0-rc.N`. It never moves `latest`.
- **Non-rc release** (to `latest`): each version is an explicit plain `X.Y.Z`,
  given for all four packages. It need not match the source version, and the
  source `package.json` versions do not change. It moves `latest`, so it needs
  Andrew's explicit yes for that exact release. It is a release channel, not a
  support claim.

The dist-tag is never an input: it follows from the versions. Release
preparation writes it into every tarball's `publishConfig.tag` and the release
manifest's `publication.distTag`, so the sha512 pins and the manifest digest
cover it, and the rehearsal and the publish take `--tag` from the verified
manifest. npm provenance records each release's source commit.

## Prepare locally

`pnpm release:prepare` runs the full check graph, `pnpm generate:check` and the
candidate packing and consumer matrix. It never publishes. Set
`MUXUI_RELEASE_VERSIONS=@muxui/schema=<v>,@muxui/catalog=<v>,@muxui/tooling=<v>,@muxui/react=<v>`
to pack exact versions; without it each package packs as its source `rc.1`.

For a non-rc set, packing also:

- compiles the catalog with a React range derived from the set's React version
  (`^X.Y.Z`, which admits it; under `0.0.z` it admits only that version), so the
  manifest check and the installed resolver accept the React it ships with;
- rewrites each packed README's install guidance for `latest`
  (`pnpm add @muxui/react`, no `@next`). The repository's READMEs keep the rc
  guidance.

An rc set packs each README with its install guidance unchanged, but where the
source still says the package ships only as rc prereleases, or that `latest`
points at its first version, the packed README says that non-rc releases ship on
`latest` instead.

## Dry run

Dispatch it on `main` at the release commit; only a main dry run can be
promoted. It preflights the four versions against the registry, then reuses
main's green CI run for the same commit, or runs the full `pnpm release:prepare`.

```sh
gh workflow run npm-publish.yml --ref main -f mode=dry-run \
  -f schema-version=<x.y.z-rc.N> -f catalog-version=<x.y.z-rc.N> \
  -f tooling-version=<x.y.z-rc.N> -f version=0.1.0-rc.N
```

- The run uploads the `npm-candidate` artifact (four tarballs plus
  `muxui-portfolio.release-manifest.json`, kept 30 days). Its step summary lists
  each tarball's sha512.
- `mode=registry-preflight` only reads the registry for the four versions.

### Non-rc dry run

```sh
gh workflow run npm-publish.yml --ref main -f mode=registry-preflight \
  -f schema-version=<x.y.z> -f catalog-version=<x.y.z> \
  -f tooling-version=<x.y.z> -f version=<x.y.z>

gh workflow run npm-publish.yml --ref main -f mode=dry-run \
  -f schema-version=<x.y.z> -f catalog-version=<x.y.z> \
  -f tooling-version=<x.y.z> -f version=<x.y.z>
```

The preflight requires each version to be absent and each package to exist, with
exactly the `latest` and `next` dist-tags, and records both. There is no
ordering rule, but a version lower than the current `latest` or `next` (as
`0.0.1` is today) prints a notice on the run and in its summary. Below `latest`,
the release moves `latest` backwards; below `next`, it leaves `next` ahead of
it, so the rc line stays above the new `latest`.

## Publish

```sh
gh workflow run npm-publish.yml --ref main -f mode=publish \
  -f dry-run-id=<dry run id> -f tarball-sha512=<sha512-...,sha512-...,sha512-...,sha512-...> \
  <the same four version inputs>
```

The publish run re-verifies that dry run's artifact and never rebuilds. It
preflights the registry, publishes to the manifest's dist-tag in order (schema,
catalog, tooling, React) with provenance, and reads each package back: for an rc
release `next` must be the version and `latest` unchanged; for a non-rc release
`latest` must be the version and `next` unchanged. The read-back waits about 15
minutes for the version to appear and 15 more for its dist-tags, because npm
can take minutes to process a large tarball it accepted (React's `0.0.1` took
about 8). When npm printed that the package "is being processed", a read-back
that still times out says so: the version has probably landed, so re-check the
registry and never republish it. Then it installs the four
versions from the registry in a clean project, checks each against its sha512,
and runs `npm audit signatures`: every attestation must name those bytes, the
release commit and `npm-publish.yml` on `main`. The first failure stops the
set. `mode=publish` runs only from `main`. A non-rc publish uses the same
command with the four `X.Y.Z` version inputs of its dry run, and needs Andrew's
explicit yes for that exact release.

- A package that exists on npm publishes only through its trusted publisher.
  Before a package's next release, Andrew sets that up and allows publishing
  (browser 2FA); otherwise npm rejects with E403 `OIDC permission denied`.
- A first publish of a new package uses the temporary `NPM_TOKEN` secret of the
  `npm-publish` environment. Revoke it after the read-back passes.

## Recovery from a partial publish

The failed run prints a recovery plan and runs none of it. Recovery is the next
four-package release, prepared from what the registry holds. Each row says what
recovery read, not more:

- `not-attempted`: the next release keeps that version.
- `healthy` (the version read back with the candidate integrity, SLSA provenance
  metadata and the dist-tags the release expected): stays published; the next
  release moves it to its next rc, or for a non-rc release its next patch
  version (`0.0.1` to `0.0.2`). Signatures are verified only by the
  post-publication check.
- `bad-bytes` (another integrity on npm): deprecate with Andrew's yes, then move
  to the next rc or patch. A version listed without an integrity is `unverified`,
  not `bad-bytes`, until its bytes can be compared.
- `unverified`, `unattested` or `tags-unsettled` (the version landed, but a
  read recovery makes, the final preflight's included, does not show the
  release's own tag at it and the other tag where the preflight saw it), or
  `check-failed` (a failed post-publication check names it, or names no package;
  any bad bytes wait for that decision too): stop. Re-check the registry until
  the state is known. Never republish a version, move no dist-tag by hand, and
  deprecate nothing until then.

A version any read of the run found already published stays unavailable in its
row for the rest of the run, whatever a later read returns, and the plan stops
for a decision. Either registry endpoint showing it is enough, even when the
other read fails, and so is a dist-tag the preflight recorded at it.

The plan then preflights every version it would propose, even when another row
has already stopped it; until then a proposed version is provisional. The
dist-tags each of those reads finds count for its package whatever the read says
of the proposed version. A version the registry refuses (already published, or
drift) is marked unavailable in its row, one it cannot read is marked unknown,
and either way the plan stops for a decision; otherwise it prints the next
`MUXUI_RELEASE_VERSIONS`; dispatch a new dry run with those versions. An rc plan
never moves `latest`. After a failed non-rc release, `latest` stays where each
attempted publish left it; nothing re-tags it by hand, and only the next non-rc
release (with Andrew's yes) moves it again.

## Guards

- `.github/workflows/npm-publish.yml`
- `tooling/audits/repository-policy/publish-set.json`
- `tooling/audits/repository-policy/src/release-set.mjs`,
  `release-prepare.mjs`, `release-proof.mjs`, `release-lineage.mjs`,
  `release-manifest.mjs`
- `tooling/audits/repository-policy/src/npm-publication.mjs` (preflight,
  publish, read-back, post-publication check, recovery plan)
