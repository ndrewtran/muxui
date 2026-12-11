# @muxui/figma

Private Figma component generator. The library follows React, catalog records
and `@muxui/tokens`: behaviour and CSS stay in `@muxui/react`, tokens in
`catalog/tokens/`, variant axes in catalog records. This package owns only the
anatomy records, the comparison with the library and the transport.

- Every catalog family gets a record: `src/anatomy/<slug>.mjs` default-exports
  it, and `src/anatomy/index.mjs` discovers records by file name. Helpers
  shared by a group of records live in `src/anatomy/shared/`, which is not
  scanned.
- `test/parity.test.mjs` compares the generator's plan with the checked-in
  library snapshot, `test/fixtures/library-structure.json`. A difference
  stands only through `src/library-exceptions.mjs` (family, field, set for
  the list fields, the exact `library` and `generator` values, reason,
  follow-up issue); that will be, once `PARITY_ENFORCED` is on, the only way
  Figma leads React.
- The snapshot is public: no node ids, file key or sample text. The reducer
  copies layout, bindings and mode summaries from explicit field lists and
  throws on any other field; add a field only if it carries no text, id or
  key. `test/library-snapshot.test.mjs` checks every key by position and
  every string for ids, keys, links, addresses, card numbers and sample text.
  `layout` and `bindings` are not compared yet: they are kept for value
  parity, which a later change adds.
- Repeated set names are numbered by page order (`<name> [2]`). Foundations
  helpers sharing a name add their size and their position among namesakes
  (`Icon / muxui-icon@24 [3]`). A swap default the export cannot tie to one
  helper is `<name> [?]`; the reducer lists those and the parity test reports
  them until a refresh resolves them.
- Refreshing the snapshot reads the library and never writes to it. The
  scripts in `export/` refuse any file but the one named by
  `MUXUI_FIGMA_LIBRARY_FILE_KEY` and any output path inside the repository;
  never write the key here. With a folder outside the repository as `$OUT`:
  1. `node export/receive.mjs "$OUT"` (port 9231).
  2. In the library, run `export/extract.js`, then `export/nested-modes.js`,
     through the Desktop Bridge plugin as async function bodies of `figma`
     and `args`, with `args` `{ base: 'http://localhost:9231/', fileKey }`.
     Re-run `extract.js` with the finished pages in `skip` until every page
     is saved.
  3. `node export/merge.mjs "$OUT/pages" "$OUT/library-structure.json"`.
  4. `node src/library-snapshot.mjs "$OUT/library-structure.json" >
     "$OUT/snapshot.json"`, then move it to
     `test/fixtures/library-structure.json`. The Figma sync job does this
     after every library write, and its diff is reviewed in that pull
     request.
- The applier is assembled per job from `src/applier-*.mjs` by
  `src/applier.mjs`, minified and embedded in batch scripts: keep each module
  in conservative syntax. It writes only `.Generated/` names on its tagged
  `Generated` page and never deletes beyond the glyph vectors it replaces.
  Every script refuses any file but the sandbox named by
  `MUXUI_FIGMA_SANDBOX_FILE_KEY`; never write a file key in this repository.
- Not enforced yet: `EVERY_FAMILY_HAS_A_RECORD` in `test/anatomy.test.mjs`
  turns the missing-record count from a todo into a failure, and
  `PARITY_ENFORCED` in `test/parity.test.mjs` does the same for differences
  in families that have a record. Flip each when the records are complete.
- `pnpm check --package @muxui/figma` runs the tests; the Chrome measurement
  tests need `MUXUI_CHROME_EXECUTABLE`. The CLI (`figma:components report |
  plan | batch <n>`) never writes to Figma. Writing any Figma file needs
  Andrew's yes for that file.
