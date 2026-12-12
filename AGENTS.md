# Mux UI

Mux UI is a React design system and component library published as prereleases
under `@muxui/*`. Its catalog records feed the package, the `muxui` CLI, the docs
site and Storybook. Product facts are in `ARCHITECTURE.md`.

## Routes

- `catalog/`: canonical records (components, patterns, guides, tokens).
- `packages/`: `react`, `schema`, `catalog`, `tooling` (published) and `tokens`.
- `apps/`: docs site, Storybook, Scale theme editor. Projections only.
- `tooling/`: repository policy, release scripts, the Figma generator.
- `tests/fixtures/`: shared test fixtures.

Read the nearest local `AGENTS.md` when one exists.

## Source rules

- Author a fact once in its owner, then run `pnpm generate`. Never hand-edit
  generated output; fix the source the drift message names.
- Path and generated-marker rules live in
  `tooling/audits/repository-policy/repository-policy.json`; the catalog
  compiler keeps each component and pattern in its slug's directory.
- Prerelease compatibility is current-only: remove superseded names and formats
  outright and update every caller. No aliases, coercions or migrators.
- Shipped dependencies are pinned exactly; name a dependency by purpose, never
  its version, in prose.

## Verification

- `pnpm verify`: in a separate worktree, the test tasks the committed HEAD's
  change since it left `origin/main` can affect; every task on Chromium only
  on any doubt (GitHub CI runs Firefox and WebKit), though a changed React
  test file still runs its own tasks on every engine; and every task on every
  engine for `--full`, no common base, a toolchain change
  (`globalTaskInputs`) or a change to the engine and runner files
  (`verifyEveryEngineInputs`). A pass records the tree and its scope and adds
  an empty `Verified locally` commit; one run at a time per machine, and a
  tree that already passed returns at once. `--plan` prints the selection without
  running it, `--only <task>` runs named tasks in this checkout without
  recording a pass, and `--list` prints every task.
- `pnpm check`: changed packages plus dependents, with scoped generation, for
  the edit loop. Narrow it with `--package <name|path>`, `--component
  <family-or-slug>` or `--files <path[,path]>`; `--dry-run` prints the plan.
- `pnpm --filter <package> check`: one package's complete check.
- `pnpm generate`: repeated generation is a no-op; CI fails when generation
  changes a tracked file or leaves an untracked one.
- `pnpm check:all`: the full graph. Use it for workspace configuration,
  dependency or release changes.
- `pnpm release:prepare`: release preparation; never publishes.

## Before a pull request

- Every task `pnpm verify` selects passes on this machine before any push:
  the session that pushes commits, runs `pnpm verify` and pushes the commit
  it adds; every selected task passes in that one run, and none is retried.
  Merging `origin/main` first is not required. GitHub CI runs every task
  except the `figma chrome` group (the Figma generator's Chrome
  measurements), which only `pnpm verify` runs. CI does not test that group
  on the merge result, so two pull requests that each passed value parity
  can leave `main`'s local verify red; fix such a failure in its own pull
  request, like any baseline. Which change runs which tasks is the table in
  `tooling/audits/repository-policy/README.md`, "The local run". Run
  `pnpm verify --full` for a change whose reach you doubt, or to reproduce a
  CI failure locally.
- A pass adds a `Verified locally` commit and a line in this clone's ledger;
  the pre-push hook (copied into the clone's hooks folder at `pnpm install`)
  refuses a tip without both, and CI's first job fails a pull request head
  without the commit. Any new commit, a merge of main included, needs a new
  run.
- When `pnpm verify` cannot pass, fix the failing task first in its own pull
  request. `git push --no-verify` only backs up a branch with no PR.
  `git config muxui.gate off` turns the gate off for a clone; see
  `tooling/audits/repository-policy/README.md`, "The gate".
- Lanes and subagents never run it. While working they run one scoped check
  for what changed: `pnpm check`, or `pnpm verify --only <task>`.
- Every test file or shard answers within two minutes; `pnpm verify` stops and
  names one that does not. Reaching a limit is a failure: split the file, or
  give a long list a `// ci-shards: n` header. Its summary lists the files over
  target, the next to split.
- Compare a failing job with the latest `main` run. A failure `main` already has
  is baseline: report it and keep its fix out of the change.
- Browser tests wait on page state, never `networkidle`.

## Needs Andrew's yes

- Publishing, a dist-tag change, deprecation or unpublishing.
- Production, daily-driver channels, or changes in a consumer project.
- Outside-service writes beyond the task's scope: Figma, the npm registry,
  GitHub settings, the tracker, credentials, billing.
- Destructive or privileged actions: deleting unrelated work, rewriting shared
  history, broadening access, exposing private material, a new trust boundary.
- New support claims (stable, platform, assistive technology), or deliberately
  disabling an accessibility, licence, security or release-integrity check.

A task's go-ahead covers its ordinary implementation: dependencies, components,
props, internal packages, refactors and tests.

## Issues

GitHub Issues on `ndrewtran/muxui` through `gh`. Triage labels: `needs-triage`,
`needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
