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
  stands only through `src/library-exceptions.mjs` (family, field, optional
  set, reason, follow-up issue); that is the only way Figma leads React.
- The snapshot is reduced from the library structure export by
  `node src/library-snapshot.mjs <export.json>...`. It is public: no node ids,
  file key or sample text. The Figma sync job refreshes it after every library
  write, and its diff is reviewed in that pull request.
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
