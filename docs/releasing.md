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

`pnpm release:prepare` runs the full check graph, which generates every
package, then the candidate packing and consumer matrix, which refuse a tree
that generation left changed. It never publishes. Set
`MUXUI_RELEASE_VERSIONS=@muxui/schema=<v>,@muxui/catalog=<v>,@muxui/tooling=<v>,@muxui/react=<v>`
to pack exact versions; without it each package packs as its source `rc.1`.

For a non-rc set, packing also:

- compiles the catalog with a React range derived from the set's React version
  (`^X.Y.Z`, which admits it; under `0.0.z` it admits only that version), so the
  manifest check and the installed resolver accept the React it ships with;
- rewrites each packed README's install guidance for `latest`
  (`pnpm add @muxui/react`, no `@next`). The repository's READMEs keep the rc
  install guidance and name both channels, and an rc set packs their channel
  guidance unchanged.

## Dry run

Dispatch it on `main` at the release commit; only a main dry run can be
promoted. It preflights the four versions against the registry, then reuses
main's green CI run for the same commit, or runs the full `pnpm release:prepare`.
Green means every job of that `ci.yml` run passed: the fixed `verified`,
`generate`, `build-docs` and `node-26-consumer` jobs, every matrix job that
`ci-jobs.mjs` lists, however many, and `check`. One failed or timed-out job
sends the dry run down the full path.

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
that still times out (for the version or its dist-tags) says so: the version
has probably landed, so re-check the registry and never republish it. npm's
output streams to the job log as it arrives.

The job has a 180-minute limit, measured from its start: its first step
records the time (`PUBLISH_JOB_STARTED_AT`), and `publish-set` starts nothing
that could run past the limit less 5 minutes, so a slow registry cannot let the
job be cancelled before the report prints. Every publish, npm command,
preflight read and wait attempt checks first, against how long it may take: an `npm publish` is
stopped after 10 minutes (SIGTERM, then SIGKILL 10 seconds later, and nothing
waits on it beyond that), the post-publication check's npm commands after 5
in the same way,
and each registry read after 30 seconds. The 5 minutes cover the report's reads
(made in parallel) and the runner's setup before the job's first step, which
the recorded start does not include. Run locally without that variable, the
limit is measured from when `publish-set` starts. Then it installs the four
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

A failed or stopped publish run reports and stops; it decides nothing and runs
nothing. Recovery reads each package's version document and package document
once more, and the report lists, for each of the four packages, what this run's
reads showed:

- whether its publish was attempted, and whether npm said it is being processed;
- whether any read showed the version published (the version document answering
  200, the package document listing it, or a dist-tag pointing at it), however a
  later read answered;
- the integrities and provenance metadata its version documents showed;
- the dist-tags last read, beside the ones the preflight recorded;
- how the last read of each document went;
- the post-publication check, when it named the package, or failed for the
  whole set.

Each row ends in one state:

- `not attempted`: this run did not publish it, and no read showed the version
  published.
- `published, matches the candidate`: every read agrees. The version was seen;
  every document that described it showed the candidate integrity, and every
  version document SLSA provenance metadata; the last reads answered with usable
  documents, the last package document listed the version, and its dist-tags
  are what the publish leaves (its own tag at the version, the other where the
  preflight saw it); no read showed other dist-tags; and no post-publication
  check named it. Evidence against a row stays, however a later read answers.
  Signatures are verified only by the post-publication check.
- `needs a decision`: anything else, with the reasons listed.

A post-publication check that names only packages outside the release (a
dependency) is shown once, on a `Set:` line above the rows.

The report proposes no next version and no deprecation. Its steps are the same
for every failure: stop; republish no version, whatever a later read shows;
move no dist-tag by hand; deprecate nothing until Andrew decides; prepare the
next release by hand from the registry state in the report, with a new dry run
and a new release manifest. A non-rc publish leaves `latest` wherever each
attempted publish moved it, and only the next non-rc release, with Andrew's
yes, moves it again.

Before preparing that dry run:

- keep the failed release's manifest (the `npm-candidate` artifact of its dry
  run), which lists the set that was approved; the report's rows show which
  publishes were attempted;
- re-read the registry for every `needs a decision` row (its version document,
  integrity, provenance and dist-tags), since the report shows only what the
  run read.

## Guards

- `.github/workflows/npm-publish.yml`
- `tooling/audits/repository-policy/publish-set.json`
- `tooling/audits/repository-policy/src/release-set.mjs`,
  `release-prepare.mjs`, `release-proof.mjs`, `release-lineage.mjs`,
  `release-manifest.mjs`
- `tooling/audits/repository-policy/src/npm-publication.mjs` (preflight,
  publish, read-back, post-publication check, recovery report)
