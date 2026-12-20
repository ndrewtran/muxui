# Repository policy audit

This package owns Mux UI's repository policy: generated-output markers, the
root task runner, and release preparation and publication.

## Root tasks

`src/run-workspace-task.mjs` implements the root `pnpm check`, `pnpm check:all`,
and `pnpm generate` (`src/scoped-verification.mjs` plans them):

- `pnpm check` checks the packages that own the changed paths (committed since
  `MUXUI_BASE_REF`, default `origin/main`, plus uncommitted and untracked files)
  and every package that depends on them. A path outside every package maps
  through `affectedPathOwners` in `repository-policy.json`, and
  `affectedPathConsumers` adds packages that read another package's source
  without a workspace dependency. A change to a `globalTaskInputs` path runs the
  full graph; an unmapped path fails with `MUXUI_AFFECTED_PATH_UNMAPPED`.
  `pnpm verify` (see "The local run") runs every task on every engine for a
  `globalTaskInputs` path, and reads three more keys of its own:
  `verifyEveryEngineInputs`, files that decide how the engines and the run
  behave, whose change also runs every task on every engine;
  `verifyEveryTaskInputs`, paths whose change runs every task on Chromium only;
  and `verifyLoosePaths`, paths outside every package that only unit tasks read.
- `--package <name|path>` and `--files <path[,path]>` replace the changed paths
  with an explicit scope, again with dependents. Selectors are repeatable, and
  one command takes one kind.
- `--component <family>` runs the whole `@muxui/react` check and the
  `@muxui/react-storybook` component audit of only those families' pages
  (`check:scoped` with `MUXUI_STORYBOOK_AUDIT_PROOF=component`). Families resolve
  by family, slug, or export name from the generated React contract.
- `pnpm check:all` checks every package; `pnpm generate` generates every package.
- `--preview` (or `--dry-run`) prints the plan and runs nothing.

Before checking, the runner generates the checked packages and their dependency
closure (plus `generationPrerequisites`) serially in dependency order and sets
`MUXUI_PREREQUISITES_READY=1`, so package scripts skip their standalone
prerequisite generation. React's check runs first and alone, because its pack
tests rewrite shared generated output; a full check then runs Storybook's
browser audits alone, and the remaining checks run two at a time. Every check
runs even after a failure, and the runner exits with the first failure. An
inherited Storybook family, story, or proof selection never narrows a package
check; a full check runs the forced full Storybook audit.

## CI

`.github/workflows/ci.yml` runs the same jobs on every pull request, push to
`main`, and manual dispatch. Shared setup (Node, pnpm, a frozen install, and
unpacking the generated output and the docs build) is the composite action
`.github/actions/prepare`.

| Job | What it does |
|---|---|
| `verified` | the gate: a pull request's head must carry its local pass (see "The gate") |
| `generate` | prints the job matrices and the consumer Node (`node src/ci-jobs.mjs matrix`), giving each WebKit entry Playwright's image as its `container`, generates every package in dependency order, fails unless the tree is still clean (`git diff --exit-code` and an empty `git status --porcelain --untracked-files=all`), and uploads the git-ignored output as one tar |
| `build-docs` | builds the docs site once and uploads it as one tar |
| `browser` matrix | the React and Scale browser jobs: Chromium on the runner's Chrome, Firefox from Playwright's build, which each Firefox job restores from the Actions cache (keyed on the `playwright-core` version `packages/react` pins) or installs on a miss, WebKit in Playwright's image, whose tag a test holds to the same pin |
| `run` matrix | unit files, the named commands (type tests, the Scale build), and the Storybook files |
| `run-built` matrix | the files and the docs check that read the built docs site, with `MUXUI_DOCS_DIST` set to the downloaded build |
| `node-26-consumer` | `src/release-prepare.mjs` packs the release candidate on the toolchain's Node 24, then on `CONSUMER_NODE`, which the generate job prints, `src/release-node-consumer.mjs` installs the four tarballs with React into clean npm and pnpm projects, engine-strict, imports every entry, server-renders React, and runs `muxui --help` |
| `check` | passes only when every other job passed |

A matrix job is a group of tasks from `src/ci-jobs.mjs`, which reads only
tracked files: each test file is a task per engine (and per `// ci-shards: n`
shard), and each named command is a task. The module owns how tasks group into
jobs (`JOB_SHAPES`): a browser job holds up to 23 files and runs them one at a
time; a unit job (`react`, `packages`, `tooling` or `apps unit`) holds up to 54
tasks and runs three side by side; a `storybook` job holds up to 18 and a
`storybook served` job up to 14, one at a time. The Figma Chrome files (the
`figma chrome` group) run only locally: on a hosted runner they took 3 to 5
times their local time, and `FIGMA_CHROME_IN_CI` (off) would give them jobs
of their own, up to 5 runs each on the runner's Chrome with a 150 s limit
each (`LIMITS.figmaChrome`); its comment has the measured cost. Each named command and the
one file that runs alone (the catalog example types) is a job named after
itself. No step
assumes how many jobs a matrix holds. Each matrix job runs `node
src/run-ci.mjs --job "<name>"`, which runs every task in its own process group and sets every
task's variables (Storybook audit mode, worker counts, engines), so the job
passes it only `JOB` and, in `run-built`, `MUXUI_DOCS_DIST`; a test holds that.
Nothing is retried.

The runner starts a file as `node --test --test-force-exit`, which exits once
every test Node knows of has ended. A test a file registers only after a
module-scope `await` (a top-level `await`, or an awaited `test()` in a
top-level loop) is lost whenever the earlier tests end first, and the file
usually still passes (a test caught as it starts is cancelled instead, which
fails it). So a test file finishes its module-scope awaits before its first
test; `test/test-registration.test.mjs` holds every file to that
(`src/test-registration.mjs`).

Three limits, each inside the next. `node src/run-ci.mjs --list` prints every
task's limit on this machine; `CI=1 node src/run-ci.mjs --list` prints CI's.

- A task's limit: 90 s for a test file, in every engine, and for a named
  command. At it the runner stops the task's process group and prints
  `TIMEOUT <task> <time> (limit of 90.0s reached)`: the file as a whole ran
  out of time. Node's own `--test-timeout` is 3 s under the file's limit and
  applies to each test, not the file, so a single hung test usually shows as
  `TIMEOUT <task> <time> (node's test timeout of 87.0s)` and its log names
  the test.
- A job's deadline: 780 s for a pooled job, a single-task job's limit plus 5 s
  (95 s). At it the runner stops the running tasks (`job deadline reached`) and
  reports the ones it never started as `NOT RUN`.
- The workflow's timeout: a matrix job's `timeout-minutes` is its entry's
  `timeout`, its deadline in whole minutes rounded up plus three for setup and
  the post-steps (16 minutes for a pooled job, 5 for a single-task one), so the
  runner names a stalled file before GitHub cancels the job. The fixed jobs:
  `verified` 2, `generate` 3, `build-docs` 3, `node-26-consumer` 6, `check` 2.

The Node 26 consumer is a fixed job in CI that the runner does not time: only
its 6-minute job timeout applies there. Its 220 s limit is the local run's.

To read a failed matrix job, open its Tests step. Each task has a `START` line
and a `PASS`, `FAIL` or `TIMEOUT` line with its time, and a `running:` line
every 30 s names what is still running. The summary at the end counts the
results, then prints each failed, timed-out or unstarted task with the last 40
lines of its log, the slowest tasks, those over the 25 s split target, and the
longest silence. A failed or cancelled matrix job uploads every task's full
log as `run-ci-logs-<job>-<attempt>`, kept 3 days. `node src/run-ci.mjs --job
"<name>"` runs the same job's tasks locally, and `--only <task>` one task.

The generated output and the docs build are named per run attempt and kept 3
days, so "Re-run failed jobs" reads the earlier attempt's uploads within that
time. `check` fails on a failed, cancelled (a job that reached its timeout), or
skipped job; a test runs its script against each of those results. Every job
name is in `expectedCiJobs()` in `src/release-lineage.mjs`: the fixed
`verified`, `generate` and `build-docs`, then `ciJobNames()` from the module
(the matrix jobs, `node-26-consumer` and `check`). The release dry run requires
all of them (see below), and a test holds that list to the workflow.

## The local run

`pnpm verify` (`src/run-ci.mjs`) runs the tasks `src/ci-jobs.mjs` finds: each
test file in each browser engine it supports, each shard of a file that carries
`// ci-shards: n`, and the named commands (type tests, the docs check, the
Scale build, the release pack with the Node 26 consumer). It picks the tasks HEAD's change can affect
(`src/verify-selection.mjs`), and on any doubt runs every task on Chromium
only. It tests the committed HEAD in one reused worktree under
`~/Library/Caches/muxui-verify`, behind a machine-wide lock; the lock, the
ledger of passed trees and the run logs live in `muxui-verify` under the git
common directory. The worktree keeps its `node_modules` while the lockfile is
the same, less Vite's and Storybook's dependency caches (`node_modules/.vite`
and `node_modules/.cache` in each package): a warm cache skips Vite's
dependency scan, so a new import re-optimises mid-run and reloads every open
Storybook page, and CI always starts cold.

A run is one of three:

- Every task on every engine (`full`). Four things give it: `--full`; no
  usable base; a changed toolchain input (`globalTaskInputs`: `.node-version`,
  `.npmrc`, the root `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml`), where a browser driver's version moves too; and a
  changed engine or runner input (`verifyEveryEngineInputs`): the React
  browser harness that launches the engines, `src/ci-jobs.mjs` that gives each
  task its engine, `src/browser-test-files.mjs` that lists the cross-engine
  files, the runner `src/run-ci.mjs`, and the selector
  `src/verify-selection.mjs`. `repository-policy.json` is not on the list: an
  edit to it changes which tasks a run picks, never how an engine starts, and
  it already runs every task on Chromium. Files that only find or launch Chromium
  (`tests/fixtures/chrome-path.mjs`, the Scale and Figma launchers) are not on
  it, since Chromium runs locally anyway, and neither is the CI workflow's
  WebKit container, which no local run uses.
- Every task on Chromium only (`scoped`): every task whose engine is not
  Firefox or WebKit, which GitHub CI runs. It is what any other doubt gives
  (373 of 557 tasks when the rule was set, in about 10 minutes against 14 to
  20 with all three engines). A changed React test file's own tasks still run
  on every engine.
- The tasks the change can affect (`scoped`).

Ask for `--full` for a change whose reach you doubt, such as one that only
Firefox or WebKit reads, or to reproduce a CI failure.

The change is `git diff --name-status --no-renames` from the merge-base of
`refs/remotes/origin/main` and HEAD to HEAD: what HEAD changed since it left
the last fetched `main`, so a branch behind `main` is compared from where it
left it, and `main`'s later changes are not part of it. There is no usable
base without `origin/main` or a common ancestor with it. It is always
`origin/main`, whichever remote a branch is pushed to. Nothing is fetched,
and uncommitted work is not part of it. A task belongs to the workspace
package at its folder; the Node 26 consumer belongs to the publish set. Paths compare case-sensitively. The
rules, in the order the selector applies them:

| Runs | When |
| --- | --- |
| Every task on every engine | `--full`; no `origin/main`, or no common ancestor with it; a path in `globalTaskInputs` or `verifyEveryEngineInputs` (`repository-policy.json`) |
| Every task on Chromium only | no change |
| Every task on Chromium only | a path in `verifyEveryTaskInputs`, or any other `package.json` or `tsconfig*.json` |
| Every task on Chromium only | a path that no workspace package folder contains, unless it matches an `affectedPathConsumers` key or a `verifyLoosePaths` entry. The catch-all owners in `affectedPathOwners` (`packages/`, `tooling/`) do not count, since they give a path unit tasks alone |
| Every task on Chromium only | a React test file that is a task with any status but added or modified, in practice a type change; a deleted one has no task left, so it reaches the next rule as React source |
| Every task on Chromium only | a path the package planner cannot place, or a change whose owners or `affectedPathConsumers` packages, with their dependents, include `@muxui/react` (its source, its test support, its tokens, the schema) |
| Every task on Chromium only | a task that no rule here selects and that has no owner package (it could never run in a narrower run) |
| Every unit task that is not a job of its own or run alone | otherwise, always |
| A changed or added React test file's own tasks, in every engine and shard, or the command that covers it (`react types`) | that file changed; with a Chromium-only rule too, its Firefox and WebKit tasks join it |
| The tasks of each changed package, of each package `affectedPathConsumers` names for a changed path, and of every package that depends on them; with the docs, the docs check and every `ci-needs: docs-dist` reader | by package |
| Nothing more | a `verifyLoosePaths` path: prose and repository tooling that only unit tasks read |

`verifyLoosePaths` lists files one by one: the root `AGENTS.md`,
`ARCHITECTURE.md` and `README.md`, `docs/releasing.md`, and the two files in
`tooling/git-hooks/` (the hook and its installer, which
`test/pre-push.test.mjs`, a unit task, runs; the root `prepare` script runs
the installer at install, which no task checks). A new file outside every
package is on no list, so it runs every task on Chromium only, and a test
fails until someone places it: check that no browser, Storybook or command
task reads it before adding it here.
`test/verify-selection.test.mjs` fails when a tracked path is not placed or an
entry matches no tracked path, and holds two rules the selection relies on: no
script reads a React test file that is a task, other than the file itself; and
every script outside `apps/docs` that reads `apps/docs` is a unit task, a
`ci-needs: docs-dist` reader, or imported only by those. It reads scripts as
text, so a path built at run time escapes it.

- Before the first task, and again at the end, the run prints which of the
  three it is with its count (`every task on every engine (full): <total>
  tasks`, `every task on Chromium only (scoped): <n> of <total> tasks`, with
  `, plus <k> on Firefox and WebKit` before `(scoped)` when a changed React
  test file adds its own, or
  `the tasks the change can affect (scoped): <n> of <total> tasks`; a scoped
  line adds that GitHub CI runs every task but the `figma chrome` group on
  Chromium, Firefox and WebKit on the pull request), and the reason. `--plan` prints the same for HEAD, each
  task with the rule that kept it, and runs and records nothing. It reads the
  tasks, the policy, the packages and the publish set from the working tree,
  not from HEAD, and ignores the ledger, so with uncommitted edits, or for a
  tree that has already passed, the run that follows can differ.
- A scoped run does not run what the change cannot affect, so it no longer
  catches a `main` that is already red, and a Chromium-only run does not catch
  a failure only Firefox or WebKit shows. GitHub CI still runs every task on
  all three engines on every pull request, except the `figma chrome` group
  (the Figma generator's Chrome measurements), which only `pnpm verify` runs.
  CI does not test that group on the merge result, so two pull requests that
  each passed value parity can leave `main`'s local verify red; a failure
  there is fixed in its own pull request, like any baseline.
- A `--full` run also works out the selection a run without `--full` would
  have made and names each failed task it would have skipped as
  `possible selection miss: <task>`. It may be a wrong rule, or a red `main`,
  a flaky timeout or an interrupt. A Firefox or WebKit task that only the
  Chromium-only rule left out is no miss: it is named as
  `failed only where the local run does not look: <task>`, to show how often
  that rule hides a failure. Only tasks that ran are named, so a change that
  stops a shared start (Storybook, the docs build) can leave a miss unnamed.
- Each task is its own process group with a limit of twice its CI limit, at
  most two minutes (the release pack keeps its 220 s); at the limit the group
  is stopped and the task named. No task is retried.
- The release pack runs alone before the pool when selected. The Figma Chrome files (`FIGMA_CHROME_FILES`, every
  shard) take turns among themselves (the `figma-chrome` mutex) while the pool
  runs, and fail unrun when no Chrome is named (the run names Playwright's
  headless shell), where their tests would otherwise skip and pass. A
  selected file that
  carries `// ci-needs: docs-dist` or `// ci-needs: storybook` gets the one
  docs build or the one Storybook the run starts.
- A pass appends `<tree> <time> <seconds>s <scope>` to the ledger, the scope
  `full` or `scoped` (a line with no scope is from before scopes and is
  full), and adds an empty `Verified locally` commit with the trailers
  `Verified-tree: <tree>` and `Verified-scope: <scope>`, unless `--no-record`
  is given, HEAD moved during the run, or HEAD already carries a proof that
  covers the pass.
- A tree that already passed returns at once, before the run tree is
  touched: a run that needs every engine takes only a full pass, any other run
  either. Needing every engine is decided as the selector decides it, from the
  change and the policy file as committed at HEAD, so `--full`, no usable
  base, or a toolchain or engine input changed since the merge-base never
  stops at a scoped pass that another change recorded for the same tree. A
  full pass on a tree whose proof says `scoped` adds a proof that says
  `full`. A scoped pass says the tasks the change since its merge-base with
  `origin/main` could affect passed, or every task on Chromium only, with that
  merge-base assumed green; it is not checked again when `main` moves.
- `--only <task,...>` runs named tasks in the current checkout and never
  records; `--list` prints every task; `--jobs <n>` sets the pool size;
  `--job <name>` runs one CI job's tasks, as CI does. `--full` and `--plan`
  refuse `--only`, `--job`, `--list` and `--setup`.

## The gate

Every task `pnpm verify` selects passes on this machine before a pull request
runs CI. Two checks read what a pass leaves:

- `tooling/git-hooks/pre-push` refuses to push a branch unless its tip's
  `Verified-tree` trailer names the tip's tree and that tree is in this
  clone's ledger (`muxui-verify/passed` under the git common directory, shared
  by every worktree). It reads only the tip, so a push to any remote or URL is
  checked the same way. `main` is treated like any other branch; tags and
  deletes pass. Each refusal prints one line naming what is missing and
  pointing here. `pnpm verify` puts its proof on the
  branch checked out, so when the pushed branch is another one, the line says
  to check that branch out and run `pnpm verify` there; on a detached HEAD, or
  for a pushed commit that is not a branch, it says to check out a branch.
- CI's first job, `verified`, checks out a pull request's head commit (not
  the merge commit) and fails unless its trailer names its tree, printing one
  line that points here. It reads one commit, so its limit is two minutes.
  `generate` needs it, so an unverified head
  runs nothing else and `check` fails. On a push or a manual run its steps
  are skipped and it passes. It is a signal: a red `check` blocks a merge only
  if `check` is made a required status in the repository's settings, which is
  the owner's to change.

Both read only the tree, so a scoped pass satisfies them as a full one does.
The scope is the ledger line's fourth field and the proof's `Verified-scope`
trailer (`git log -1 --format='%(trailers:key=Verified-scope,valueonly)'`).

Neither check asks whether the tip contains `main`. GitHub CI tests a pull
request merged with `main` as it was at the pull request's last event, and a
pushed pull request could already sit while `main` moved, so requiring a merge
before each push added a run without closing that gap. When `main` has moved,
do nothing unless the branch conflicts with it or needs something newer in it.
A merge makes a new tree, which needs a new run before the next push.

The hook is installed as a copy. The root `prepare` script runs
`tooling/git-hooks/install.sh` on every `pnpm install` in a checkout. The
`pnpm install` that `pnpm verify` runs in its run tree sets
`MUXUI_SKIP_HOOK_INSTALL=1`, and the installer then exits at once, so a run
never installs the hook of the commit it tests. The installer writes
`pre-push` into the hooks folder of the git common directory (a temporary
file beside it, then a rename), so the hook applies to every worktree of the
clone, and is a snapshot of the source at install time: checking out a
branch never runs that branch's hook files. The line after the hook's marker,
`# muxui-gate-version: <n>`, is its version (a hook without it is version 1);
the installer replaces an installed hook of the same or a lower version, and
leaves one of a higher version alone, printing one line, so an install from
an older checkout that has this installer never puts an older hook back. An
edit to the hook must raise the number, or an older checkout's install undoes
it. A hook of a higher version left behind by a branch that was dropped stays
until it is removed: delete `pre-push` from the hooks folder, then run
`pnpm install` in a current checkout. The installer never fails an
install, and does nothing when it is not run from the top level of a git work
tree (so a copy of this source inside another repository never installs
there). It leaves these alone, printing one line: a clone with
`core.hooksPath` set (git then ignores the hooks folder), and an existing
`pre-push` hook it did not write. A folder it cannot write prints one line.

Both guards live in the commit being installed or verified. A branch that left
`main` before them runs its own runner and installer, so its `pnpm verify` or
`pnpm install` can still put its older hook back for every worktree, and that
hook asks for the latest `main` again. Merge `main` into such a branch, or run
`pnpm install` again from a current checkout, to restore the current hook.

`git config muxui.gate off` turns the gate off for this clone: the hook passes
every push and the installer installs nothing. `git config --unset muxui.gate`
turns it back on; a clone that has no copy yet gets one at the next
`pnpm install`.

The hook checks nothing in a clone that never installed it (no
`pnpm install` since the gate landed, a hooks path of its own, a `pre-push` of
its own), with the gate turned off, or for `git push --no-verify`; CI then
checks only the trailer. Neither check proves that the branch works merged
with the current `main`. No local check and no pull request run tests a branch
merged with a `main` that moved after the pull request's last run, nor a
direct push to `main`: only `main`'s own push run tests those, after they
land. Nor can they stop commits or pull requests made
in the web interface, a hand-typed trailer (the gate stops forgetting, not
lying), `gh pr create` on a branch already pushed, failures that happen only
on Linux, a task a scoped run skipped (most Firefox and WebKit tasks among
them), or a flaky test that happened to pass.

When `pnpm verify` cannot pass because of a task the change does not touch,
fix that task first in its own pull request, then merge `main` and run again.
`git push --no-verify` is only for backing up a branch that has no pull
request. `test/pre-push.test.mjs` runs the hook, the installer and the
`verified` job's script in scratch repositories.

## Release preparation and lineage

A release is the declared publish set, `publish-set.json`: `@muxui/schema`,
`@muxui/catalog`, `@muxui/tooling`, and `@muxui/react`, in publish order, each with its
directory and the Mux UI packages it may depend on at runtime. Every release publishes
all four. Release preparation (`src/release-prepare.mjs`), the packed-entry tests of
`@muxui/tooling`, and the publish workflow all read it. Every other workspace package
stays private, and the source manifests of the set stay private too: packing sets
`private: false` on the candidate copy only.

`MUXUI_RELEASE_VERSIONS=<name>=<version>,...` gives every member one version: all an rc
of their source version (`<source version>-rc.N`; `@muxui/react` is `0.1.0-rc.N`), or
all a non-rc plain `X.Y.Z`, which need not match the source. A set that mixes the two,
or an empty or missing version, is refused. The workflow builds the variable from its
four required version inputs. Without the variable, a local preparation takes `-rc.1`
for each member. Whether each version is what the registry admits is the workflow's
registry preflight, which a dry run runs before it prepares.

The dist-tag follows from the versions (`releaseDistTag` in `src/release-set.mjs`): `next`
for an rc set, `latest` for a non-rc set, never an input. Each tarball is repacked
deterministically with the release version, `private: false`, `publishConfig.tag` set to
that dist-tag, no scripts or development dependencies, the release commit as `gitHead`,
and sibling edges as `^<version>` ranges. Each packed README's install guidance follows
the dist-tag (`channelReadme` in `src/release-package.mjs`; a non-rc release installs
without `@next`, and an rc release keeps the source README's channel guidance, which names
both channels, unchanged). The catalog's generated files are compiled for its version outside the
checkout, with the bindings' React range derived from the release's React version
(`rendererVersionRange`: `^X.Y.0-0` for an rc, `^X.Y.Z` for a non-rc release), so the
range always admits the React the set ships. Preparation audits every tarball against its declared entries, files, and
dependencies (a third-party dependency must be a registry range or dist-tag equal to
the source's, so no path, link, Git, URL, shorthand, or alias passes), checks that each
React descriptor binding is exported by its installed module and stamps the descriptor
with the release id and commit, installs all four tarballs into one isolated pnpm
consumer, keeps the React pnpm, npm, and yarn matrix, and rehearses
`npm publish --dry-run` for each tarball, in order.

One portfolio release manifest (`muxui-portfolio-release-v1`, `src/release-manifest.mjs`)
correlates the tuple: source commit and tree, each package's version, file, and
digests, the catalog, contract versions, descriptor and compatibility profile digests,
the `react` correlation block, and where and in which order the set publishes. Its
digest excludes how the checks ran, so the same commit and versions give the same
digest. `verifyPortfolioRelease` holds the manifest to the tarball bytes and recomputes
what it records instead of trusting it: the catalog bundle against its declared digest,
sidecars, module, and release record, the contract versions, the renderer descriptor
and its export identities, the lockfile and token source as committed at the release
commit, and the `react` correlation block (lockfile, generated outputs, catalog, token
and binding-spec identities, and the icon visual contract), and the publication's
dist-tag from the packed versions, which every tarball's `publishConfig.tag` must equal.
It rejects repacked bytes under a version, a package missing from the tuple, a package or
descriptor built from another commit or release, and a dist-tag the versions do not
name.

`.github/workflows/npm-publish.yml` builds a candidate once. `src/release-lineage.mjs`
is the part of that workflow that reads GitHub runs and checks the candidate set. A dry
run asks `main-ci` for the push run of `ci.yml` on `main` at its exact commit. It reuses
that run only when the run succeeded and every job in `expectedCiJobs()` has a successful job in
it; otherwise it runs the full `pnpm release:prepare`. It then verifies its own
candidate with `prepared` and uploads the tarballs and the manifest. Publish mode
promotes that dry run without building: `dry-run` verifies the dry run named by
`dry-run-id`, read as one attempt; `fetch-candidate` downloads that artifact's ZIP by the
verified id, checks it against the API digest, accepts only the expected file names,
and extracts them itself into a fresh directory outside the checkout; and `candidate`
verifies the versions, the sha512 of each tarball, and the manifest against the commit.
All of that runs in the `prepare` job, which has no OIDC access, so a candidate from
another commit, another workflow, or other versions ends the run before the `publish`
job starts.

### Ordered publication, verification, and recovery

One `publish` job, in the `npm-publish` environment (main only, no required reviewer),
publishes the set to its dist-tag in publish order. Starting `mode=publish` on `main`
publishes, so Andrew's yes for the exact release is a process rule GitHub does not
check. The job is the only job with `id-token: write`. A package that exists on npm
publishes through trusted publishing, which needs its own trusted publisher, set up with
Andrew's browser 2FA just before that package's next release (npm expires one after 2
days without a publish). A package that does not exist yet cannot (`npm trust` needs an
existing package): its first publish alone uses the temporary `NPM_TOKEN` secret of the
environment, which only the `Publish the set in order` step sees, is taken out of the
process environment when read, and reaches only that one `npm publish` as npm config of
the child process, never an `.npmrc`. Every other `npm publish` runs with every npm
credential removed. If the preflight finds a first publish and no token, the run refuses
before the first publish; it never falls back.

The job checks out only `src/npm-publication.mjs`, `src/release-set.mjs`, and
`publish-set.json`; every workflow input reaches it through `env:`, never inside a
`run:` script. `src/npm-publication.mjs` does the work:

- `verify-candidate` reads the downloaded artifact the way the job must trust it:
  exactly the four tarballs and the manifest, the manifest for this commit at the
  versions the inputs name and publishing to the dist-tag they name, every tarball the
  manifest's recorded sha512. The
  `tarball-sha512` input authorizes exactly those four integrities, in any order.
- `publish-set` preflights every package read-only, so a collision or a broken `next`
  lineage anywhere stops the release before the first publish. Then, per package in
  order, it rechecks for drift, runs `npm publish --tag <the manifest's dist-tag>
  --provenance --access public`, and reads back the version document (integrity and
  SLSA provenance) and the dist-tags: for an rc, `next` is the candidate and `latest`
  unchanged or set by the registry on a first publish; for a non-rc release, `latest` is
  the version and `next` unchanged. Last, `verifyPublished` installs the four exact versions from the
  registry into a clean project outside the checkout (npm configuration empty but for
  the registry, scripts ignored, the install retried while the registry's install
  metadata lags), holds each installed integrity to the authorized sha512, and runs
  `npm audit signatures --json --include-attestations`: no invalid or missing
  signature, every package verified as a direct dependency, and `judgeAttestation` binds
  each verified statement to those bytes, the release commit, and
  `.github/workflows/npm-publish.yml` of this repository on `refs/heads/main`. No
  registry read follows a redirect. The first failure stops the set.

Each package's version rule for an rc release: `<base>-rc.N`, where a first publish
(package absent) is its `rc.1` and a later one is the number after the rc `next` points
at, on the same base, or the `rc.1` of a strictly higher base. A non-rc release needs the
package to exist already (a first publish would leave no `next`) and has no ordering
rule; a version below the current `latest` or `next` prints a notice annotation and a
line in the summary. Either way, a version already on the registry, a missing `latest`
or `next`, or any other dist-tag stops for a decision. `registry-preflight` mode
runs the same read-only classification for the four versions and holds no credential.

A failure prints a recovery report and decides nothing. Every registry read of the run is
noted in a ledger (`createLedger` in `src/npm-publication.mjs`), so a read that showed a
version published is never lost to a later stale or failed one. Recovery reads each
package's version document and package document once more, and reports for each package
whether its publish was attempted, where the version was seen published, the integrities
and provenance metadata seen, the dist-tags last read beside the preflight's, how the last
reads went, and any post-publication check that named it. Each row is `not attempted`,
`published, matches the candidate` (only when every read agrees and no check named it), or
`needs a decision` with its reasons. The report proposes no next version and no
deprecation; its steps (`RECOVERY_STEPS`) stop, republish nothing, move no dist-tag, and
leave the next release to be prepared by hand. Measured from the job's start
(`PUBLISH_JOB_STARTED_AT`), `publish-set` starts no publish, npm command, preflight read or wait attempt that could run past the
job's limit (`PUBLISH_JOB_MINUTES`, 180) less `REPORT_RESERVE_MINUTES` (5), so the report always prints.

The tests are `test/release-set.test.mjs`, `test/release-manifest.test.mjs`,
`test/release-lineage.test.mjs`, and `test/npm-publication.test.mjs`. The last runs the
refusal corpus (a version collision, an artifact-integrity mismatch, a promotion lineage
from another commit, workflow, or version), the partial-publication rehearsals (a refused
publish, a failed read-back, a publish that landed after an error), and the
post-publication check against an in-process registry and npm (`test/registry-fake.mjs`),
with no network and no registry mutation.
