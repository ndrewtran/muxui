# Scale

- Private theme editor over `catalog/tokens/`; it owns no token fact. It also
  holds the browser proofs of the built docs site (`test/browser/docs-*.test.mjs`,
  reading `apps/docs/dist`, or the build `MUXUI_DOCS_DIST` names).
- A docs proof with a long list carries `// ci-shards: n` and takes its share
  from `MUXUI_TEST_SHARD` (`shard` in `test/browser/shard.mjs`); unset, it runs
  everything. The shared page helpers are `test/browser/docs-styling-page.mjs`
  and `test/browser/docs-blocks-page.mjs`.
- `check:browser:docs` runs three files at once, so size every deadline for
  contention. Use `previewsRendered` and `measured` from
  `test/browser/docs-site.mjs` at their default timeouts or longer. Wait on page
  state, never `networkidle`.
- Keep one concern per file, and list a new docs proof in `check:browser:docs`.
