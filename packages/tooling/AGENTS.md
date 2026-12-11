# @muxui/tooling

- Owns the `muxui` CLI grammar, renderers and resolver. Query semantics belong to
  `@muxui/catalog`; response grammar to `@muxui/schema`.
- `src/authoring.mjs` (`@muxui/tooling/authoring`) is workspace only.
  `publishConfig.exports` lists the packed entries; `test/public-packs.test.mjs`
  checks the tarball.
- Edit `command-registry.json`, then regenerate. Never patch
  `generated/command-surface.mjs` or `generated/response-types.d.ts`.

## Writing tests

- Reuse the memoized fixtures: `compileFixtureBundle` in
  `test/pattern-fixture.mjs`, `fixture` in `test/pattern-authoring.test.mjs`,
  and the `once` discovery runs in `test/packed-cli.test.mjs` and
  `packedCliRuns` in `test/support/packed-cli.mjs`. Memoize new expensive
  fixtures. Helpers run pnpm and tar through `runStep`
  (`test/support/run-step.mjs`), which gives each step a deadline.
- `createRendererProject` (`test/support/renderer-project.mjs`) writes a fresh
  project and runs `pnpm install --offline` per call. Build one per test module
  and swap bindings with its `install(list)`.
