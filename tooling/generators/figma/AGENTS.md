# @muxui/figma

Private Figma component generator. The library follows React, catalog records
and `@muxui/tokens`: behaviour and CSS stay in `@muxui/react`, tokens in
`catalog/tokens/`, variant axes in catalog records. This package owns only the
anatomy records, the comparison with the library and the transport.

- Every catalog family gets a record: `src/anatomy/<slug>.mjs` default-exports
  it, and `src/anatomy/index.mjs` discovers records by file name. Helpers
  shared by a group of records live in `src/anatomy/shared/<group>.mjs`
  (groups in `src/library-exceptions/groups.mjs`), helpers for every group in
  `src/anatomy/shared/common.mjs`; the folder is not scanned. A family the
  library draws with another family's set (TabNav with the Tabs set) owns no
  component: its record lists none, names that family in `drawnWith` and says
  how in `note`. A record's
  fixture can render an `after` element after the component (for CSS that
  styles a last child), a TEXT part can read only its element's own text
  (`ownText`), and an absolute part can sit centred on its measured `left`
  and `top` (`placement: 'centre'`); the types in `src/anatomy.mjs` say how.
- `test/parity.test.mjs` compares the generator's plan with the checked-in
  library snapshot, `src/library-structure.json` (in `src/` because the
  compile's tie-break reads it), and
  `test/value-parity-<group>.test.mjs` (one per record group, sharded by
  family) measures each set's default variant and compares its root layout
  and every own layer's bound variables with the snapshot's
  (`src/library-values.mjs`); its mode audit also reads up to eight of the
  set's sampled variants, fewer for a set of many parts (`auditVariants`). A difference stands only through
  `src/library-exceptions/<group>.mjs` (family, field, set, the exact
  `library` and `generator` values, reason, follow-up issue #627); that is
  the only way Figma leads React. Each group file holds only its group's families
  (`src/library-exceptions/groups.mjs`), so record lanes never share one.
  A property that differs by mode binds the one variable that carries every
  mode's token; where several do, the one the library binds on the same
  layer, the outermost alias, the set's own or the only semantic token wins
  (`unifyModes`), and any other tie refuses. A `modeConsistency` pin governs
  a refusal: it binds the default mode's value, or a tie's first candidate
  by key, with a coverage note naming the pin; unpinned, `report`, `plan`
  and `batch` fail. A mode pin matches on field and values in any variant,
  and names a `variant` that has the refusal, its witness: value parity
  fails a pin whose witness it measured without the refusal, and the full
  compile (`report`, `plan`, `batch`) fails any such pin. A literal size
  more than 1 px from React's rendered box is a `mismatch` that `report`
  fails on and `plan` and `batch` warn of.
- The snapshot is public: no node ids, file key or sample text. The reducer
  copies layout, bindings and mode summaries from explicit field lists and
  throws on any other field; add a field only if it carries no text, id or
  key. `test/library-snapshot.test.mjs` checks every key by position and
  every string for ids, keys, links, addresses, card numbers and sample text.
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
     `src/library-structure.json`. The Figma sync job does this
     after every library write, and its diff is reviewed in that pull
     request.
- The applier is assembled per job from `src/applier-*.mjs` by
  `src/applier.mjs`, minified and embedded in batch scripts: keep each module
  in conservative syntax. It writes only `.Generated/` names on its tagged
  `Generated` page and deletes only the glyph vectors it replaces and SLOT
  properties no layer references any more.
  Every script refuses any file but the sandbox named by
  `MUXUI_FIGMA_SANDBOX_FILE_KEY`; never write a file key in this repository.
- Enforced: every catalog family needs a record (`EVERY_FAMILY_HAS_A_RECORD`
  in `test/anatomy.test.mjs`), and an unpinned or unused difference fails
  structure parity (`PARITY_ENFORCED` in `test/parity.test.mjs`) and value
  parity (`VALUE_PARITY_ENFORCED` in `src/library-values.mjs`). A React or
  token change that moves a measured value updates its group's pins in the
  same PR: `node src/cli.mjs parity <families>` prints them.
- `pnpm check --package @muxui/figma` runs the tests (`test/check.mjs`: a
  file with a `// ci-shards: n` header runs as its n shards, three runs at a
  time, the Figma Chrome files one at a time among them, each run stopped at
  two minutes). The Chrome measurement tests need `MUXUI_CHROME_EXECUTABLE`:
  without it they skip in `pnpm check`, while `pnpm verify` sets it to the
  cached headless shell or any Chrome it finds, and fails them unrun only
  when it finds none (`pnpm verify --setup` installs one). They are
  `FIGMA_CHROME_FILES` in
  `tooling/audits/repository-policy/src/ci-jobs.mjs`, which a policy test
  holds to every test file here that reads the variable: locally they take
  turns, and CI leaves them out until `FIGMA_CHROME_IN_CI` gives them jobs of
  their own. Set a shard count by timing each shard alone. The CLI (`figma:components report |
  plan | batch <n|all> [--out <folder>] | parity [<family>...]`) never
  writes to Figma; `parity` prints each difference no exception excuses in
  the exceptions files' shape, then the exceptions that excuse nothing and
  the families it could not compare, and exits 1 if any of the three lists
  is not empty; `batch`
  writes scripts to a temporary folder and prints it. Writing any Figma file needs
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
