# Scale

- Private theme editor over `catalog/tokens/`; it owns no token fact. It also
  holds the browser proofs of the built docs site (`test/browser/docs-*.test.mjs`,
  reading `apps/docs/dist`, or the build `MUXUI_DOCS_DIST` names by absolute
  path).
- A docs proof with a long list carries `// ci-shards: n` and takes its share
  from `MUXUI_TEST_SHARD` (`shard` in `test/browser/shard.mjs`); unset, it runs
  everything. A shard total other than the header's n, or an empty share,
  fails. The lists live in `test/browser/docs-lists.mjs`, and
  `test/shard.test.mjs` proves every shard of each one is non-empty; register a
  new sharded file there. The shared page helpers are
  `test/browser/docs-styling-page.mjs` and `test/browser/docs-blocks-page.mjs`.
- `check:browser:docs` runs three files at once, so size every deadline for
  contention. Use `previewsRendered` and `measured` from
  `test/browser/docs-site.mjs` at their default timeouts or longer. Wait on page
  state, never `networkidle`.
- No runner passes `--test-timeout`, so every long test has a limit of its own:
  `within` on `withSite` in `test/browser/docs-site.mjs`, otherwise a test
  `timeout` with the test's `signal` passed on to close the browser (node:test
  does not stop a timed-out test).
  A sharded file keeps its unsharded limit and uses 120 s per shard
  (`shardLimit`).
- Keep one concern per file, and list a new docs proof in `check:browser:docs`.
