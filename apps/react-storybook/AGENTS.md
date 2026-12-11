# React Storybook

- Private projection and visual and accessibility proof for `@muxui/react`.
  Stories read the canonical component contract; they never define an inventory.
- `pnpm check --component <family-or-slug>` runs that family's React and
  Storybook checks. `pnpm --filter @muxui/react-storybook check` is the full
  audit.
- Style-only component changes need that family's accessibility and browser
  proof in light and dark.
- A proof that visits Storybook pages joins the single fused visit through
  `auditPagePaints` (`test/helpers/page-visit.mjs`) and the shared workers in
  `test/helpers/storybook-audit.mjs`, so axe and colour collection share one
  open per page and scheme. The family audit is `test/storybook-a11y.test.mjs`;
  page-scoped audits are in `test/storybook-pages-a11y.test.mjs`. No story page
  is audited for axe or colour by two files. The three
  `test/storybook-typed-reference-*.test.mjs` files each open CommandPalette's
  Docs page, for different proofs.
- A file with a long list carries `// ci-shards: n` and takes its share from
  `MUXUI_TEST_SHARD` (`test/helpers/test-shard.mjs`); unset, it runs everything.
  The variable's total must be that n, an empty share fails unless a family or
  page selection explains it, and
  `test/storybook-a11y-shards.test.mjs` proves each file's shards cover its list.
  A file that needs Storybook carries `// ci-needs: storybook` and uses
  `MUXUI_STORYBOOK_URL` when it is set.
