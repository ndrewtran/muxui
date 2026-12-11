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

## Running the applier

Only with Andrew's yes for the sandbox file, through the Desktop Bridge plugin.

1. Before every session, and before any write below, read-only:
   `return figma.fileKey` matches `MUXUI_FIGMA_SANDBOX_FILE_KEY`, and
   `return figma.root.getSharedPluginData('muxui', 'sandbox')` returns `1`.
   Stop on any difference; an agent never sets the marker.
2. Andrew marks a new sandbox once, by hand, after the key check:
   `figma.root.setSharedPluginData('muxui', 'sandbox', '1')`. Scripts refuse
   a file without it (`MUXUI_FIGMA_NOT_SANDBOX`) and any other file key
   (`MUXUI_FIGMA_WRONG_FILE`).
3. `figma:components batch all` (or `batch <n>`) writes
   `muxui-figma-batch-<n>.js` into a new temporary folder and prints it;
   `--out <folder>` names one outside the repository. Never copy a script
   into the repository.
4. Run the batches in order, each with the tool's longest timeout. Never start
   a batch, or rerun one, before the previous call has returned its summary:
   a timed-out call can leave its run going.
5. Each run holds a lock, a timestamp in the `Generated` page's shared plugin
   data `muxui` / `lock`, and clears it when it ends. A run that finds a lock
   under ten minutes old refuses with `MUXUI_FIGMA_RUN_LOCKED` and writes
   nothing.
6. If a run was interrupted (a timeout, a closed plugin), wait ten minutes, or
   confirm nothing is still running and, after the step 1 check, clear the
   lock by hand on the page tagged `muxui` / `id` = `page:generated`:
   `figma.root.children.find((page) => page.getSharedPluginData('muxui', 'id') === 'page:generated').setSharedPluginData('muxui', 'lock', '')`.
   Then rerun the same batch; reruns finish what a run left and change
   nothing else.
