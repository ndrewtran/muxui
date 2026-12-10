# Mux UI documentation

This private Astro Starlight app will host the Mux UI documentation surface.

Run these commands from the repository root:

```sh
pnpm --filter @muxui/docs check
pnpm --filter @muxui/docs build
pnpm docs
```

Documentation content lives in `src/content/docs/`. The site is a projection
over canonical catalog and guide sources; it does not own component facts.

## Component pages

`/components/<slug>/` pages project one catalog component record. Their sections, each an h2 with a stable id and an outline entry, run: Basic example (`basic`), Installation and imports (`installation`), Usage (`usage`), Behavior (`behavior`), Examples (`examples`), Used in blocks (`used-in-blocks`, only when a block uses the component), API reference (`api-reference`), Events (`events`), Accessibility (`accessibility`), Styling (`styling`), and Sources (`sources`).

The facts behind those sections come from `../component-reference.mjs`, which turns a component record, the renderer descriptor and contract, and the package manifest into section facts, so the app authors no per-family text. A component's usage guide is related by its declared id (`muxui:guide:<slug>-usage`). A usage guide that names no family, `control-sizing-usage`, is shared guidance: it has its own Docs page and sidebar entry like the other shared guides, and `scripts/check-component-sections.mjs` fails when any such guide is unreachable. The API reference shows the types the package ships. `../component-reference.mjs` passes the committed declaration reference (`packages/react/reference/`) through, and `src/lib/api-reference.ts` arranges it: a "Parts and related exports" index with the exact import of each export, one unified table per part (members in a Common group, then one group per alternative of the part's props type, each closing with its "not allowed" and "not declared" members; a part's own members typed `never` close its shared group the same way), and the types the family exports. A part that is the same component as another (`TextEditor.Root`) shows the ref and native surface of the part it names. The catalog adds each default, labelled authored while its family has not moved to TypeScript, and which prop reports which event. A member's comment shows only when the declaration has one. The Sources section ends with a Declarations group, as Storybook's does: the family's reference file in `packages/react/reference/`, then the source of each declaration module that file was generated from. Exports no family owns (the package-level values and types, the shared types and every entry of the export map) are at `/package-exports/`, where each shared and package-level type and each package-level value also names the source file of the module that declares it. A page with more than eight parts opens only its first; a link to a part or a type opens it (a second time too), and a printed page opens them all. `scripts/check-component-sections.mjs` proves the section order of every built route, that each projected string equals its catalog value, that every row, ref, native line, import, type and event equals what `scripts/typed-reference.mjs` derives from the reference and the catalog, with the inventory deciding which page holds each export, that the Sources section lists the record, examples, runtime, manifest and declaration sources in that order, and that every type and package-level value on `/package-exports/` shows the source the inventory's module gives it; `scripts/check-reference-records.mjs` pins the facts four ledger records ask for (DISCLOSURE-01, SWITCH-FIELD-01, TEXT-AREA-01, TEXT-EDITOR-02, which holds every export as `scripts/text-editor-declarations.mjs` writes it and holds that file against `packages/react/src/text-editor/index.ts`) and what DataDiff forbids. `apps/scale/test/browser/docs-api-reference.test.mjs` proves in Chrome that canonical deep links, a repeated link and printing open what they name.

The Styling section (`styling`; the earlier fragment `#anatomy-and-styling` stays as an empty alias inside its heading) replaces the separate Anatomy and States lists with four blocks, each a captioned table or text with its own outline entry. **Hooks** lists every class the part map documents (one row per catalog anatomy entry), the state attributes the catalog declares with the interaction states a Mux rule selects, the reflected prop attributes and the few `size`, `variant` or `color` attributes a family does not set. Each row says where a render of a catalog example showed it (`On`), or that only a rule selects it (`styled`); element tags, the Rendered DOM block and companion hooks are observations of those renders and are labelled as such, never a contract. **Tokens** lists the recipe's roles in a table for the component roles and one for the semantic roles, with each role's meaning, policy and default in both schemes, and what reads each component role (a rule, its structured parts, a token that depends on it, or nothing). Only a secondary group over 24 roles (CodeBlock, DataDiff and Text semantic roles) is a closed `details` element; printing opens it. **Override rules** is the README's "Cascade layers" text verbatim, the reduced-motion paragraph from what `motion.mjs` reads, the What-wins table whose seven rows `packages/react/test/browser/styling-overrides.test.mjs` runs in Chromium, and the count of `!important` declarations on the family's own hooks by cause. **Recipe** is generated CSS and markup for the family (one change for each theme role, part rule and state rule that the family needs, scoped to a `my-scope` wrapper, with an opening sentence that counts them), two live previews of the page's own Basic example (Default, and With the recipe, which runs the recipe's CSS), a Computed change table that the browser fills in from those previews once they have rendered, and again when a preview changes (`src/components/styling/styling-measure.ts` is built once into `/_muxui/styling-measure.<hash>.js` by `astro.config.mjs`, as the theme prepaint script is, and every component page loads it with one deferred script tag, so no page carries a copy; the name carries the first 12 hexadecimal digits of the SHA-256 of the script, so a cached copy can never be paired with the page of another build, and the check requires every page to name the file the build holds, under the name its content gives) (a value pair, `unchanged`, no matching element, or, for a state the Basic example does not show, one cell that says so until both previews show it; until then a cell reads "Not measured yet."), with each preview reserving the recorded height of its example so the page does not move when it renders (`src/lib/preview-heights.json`, recorded by `apps/scale/test/browser/record-preview-heights.mjs` as the height the example settles at with its own reservation taken off, plus 2px, and held to the families that have previews by `scripts/check-component-sections.mjs`; `docs-styling.test.mjs` measures the same independently and records a sample again to see the file does not move), and the checks the page can state for every family. All of it is derived by `packages/react/test/support/styling-reference.mjs` (read once through `getStylingFacts` in `src/lib/catalog.ts`, with server renders of the family's own examples from `src/components/styling/observations.ts`) and `src/components/styling/` prints it: the page derives nothing. `scripts/styling-expectation.mjs` is the independent reading that `scripts/check-component-sections.mjs` holds each of the 84 pages to: it reads the part map, the catalog record, the token record and its graph, the README, the built stylesheet and the page's own built examples, never the projection or a page component, and writes its own lists where the reference has them (the interaction states, and the What-wins table, whose winners it works out by the cascade), and fails on a missing, extra or reordered row (the state, reflected and not-set rows are derived from the catalog, the stylesheet's selectors and the page's examples, with the same parts the page names for each), another hook, a tag or an element or attribute value the page's examples do not have, a changed policy, default (compared as exact values, an alias and a swatch included) or reader (each reader's selector and condition, in the stylesheet's order, and whether it names a documented hook), a group heading that says a state is present or absent when an enumerated state carries a value, another README paragraph, a What-wins row that moved, a recipe step that is not a row or a role no rule reads, a claim no source supports, a lost alias, or a Sources "Styling" entry for a file the repository does not track. `apps/scale/test/browser/docs-styling.test.mjs` proves in Chrome, on nine pages, the heading structure and both fragments, the table header associations, the three closed groups and their keyboard focus, 360 px, print, the contrast of the quiet text in light and dark, the headings of the previews' examples kept out of the outline, the values the previews measure (every step changes one), a state step read once both previews show the state, the shared script and the previews in either order, the contrast of everything the previews paint (text, glyphs and fills of all 77 families in both schemes, none lowered under the rule: 4.5:1 for normal text, 3:1 for large text, glyphs and fills), the height every family reserves (its example's own height plus the margin, within 1px) and the layout shift of the tallest examples with their scripts late.

The `/accessibility/` guide is the one author of the Support status and Verification text that every Storybook family page also shows. Support status holds the claim, the existing automated proof (linking the tested profile below) and the known limitations, and `scripts/check-shared-guidance.mjs` holds the built page to the same text and checks the routes and anchors it links. The `/lifecycle/` guide links the same tested profile from its exact-tuple advice, and the same script checks that link reaches the built heading.

## Installation

The Installation page (`/installation/`) states the package prerequisites from `packages/react/package.json` and the install and usage snippets from the generated package README. Its Tested profile section shows what the package records about its own testing: the `reactCompatibility.compatibilityProfile` that `packages/react/src/generate.mjs` generates from `catalog/react-r1-5/closure.json`, read through `src/lib/compatibility-profile.ts`. It lists the tested Node.js, React, React DOM and browser versions, the display profiles and what is not claimed, and says that it records testing, not support. `scripts/check-shared-guidance.mjs` holds the built page to those owners. Release-version copy belongs to the release owner and the page does not repeat the record's `version` or `publication`.

## Blocks

The private Blocks section (`/blocks/`) projects the catalog's `pattern` records.
It has its own full-width layout in `src/layouts/BlocksLayout.astro`,
shares the site header and theme, and previews each variant in an isolated iframe
route (`/blocks/<block>/<variant>/preview/`) that runs the canonical example source.

`src/lib/blocks.ts` reads blocks through the catalog query API (list, get with
`--section examples`, `--uses`, and the derived `usedIn` view). Group and category
order follow the category registry in `catalog/patterns/categories.json`, which
`@muxui/catalog` exports as `PATTERN_CATEGORY_GROUPS`. The registry also declares each
category's display label, which the app shows as written; a group reads as its
capitalised id. The app owns no block, pattern, example, search, or prose fact. The section is unpublished and claims nothing about a public
docs surface.

The section's own controls are Mux UI components, not imitations. The rail
(`BlocksRailIsland.tsx`), the gallery (`BlocksGalleryIsland.tsx`), and the block
toolbar and stage (`BlockViewerIsland.tsx`) are React islands over the server-rendered
pages, built from `@muxui/react` components (Sidebar, SearchField, SelectNative, Text,
ToggleButtonGroup, Button), and `styles/blocks.css` holds only layout and the preview and
code surfaces, so it must not restyle a Mux component. The rail is Sidebar navigation at
`density="compact"`: groups
are Sections, categories are items, a block is a link group (its link opens the first variant,
a toggle opens its variants), and variants are links, with the open page as the current item.
The rail island keeps which groups are collapsed, so the choice survives the in-place swap, and
opening a page opens the groups that hold it. The breadcrumb and a gallery card's title are
navigation, not inline text links, so they are plain anchors inside Mux headings that take their
colour and focus ring from Mux tokens. The preview resize handle is the one custom control:
Resizable sizes adjacent panels in percent, while the handle sets the preview's width in pixels. `scripts/blocks-browse.ts` holds the filter and the open page,
`scripts/blocks-view.ts` the toolbar's width, theme, and view (remembered for the tab), and
`scripts/blocks-client.ts` only swaps the pane in place when a Blocks link is followed.

The rail filters in the browser from `/blocks/filter-index.json`. Its query grammar
and term matching are `@muxui/catalog/search`, the same code `searchArtifacts` runs,
and its `uses` sets are the API's own `list --uses` answers. The index's search terms
are one of two reads of the generated bundle (the declared `@muxui/catalog/bundle` export,
limited to `searchIndex`): the query API answers searches but has no operation that
lists the indexed terms, and the browser matcher needs them. The other is each component
record's `category`, which places it in the sidebar's AI Agent or Components group
(`src/lib/component-categories.ts`); the query API's component brief does not carry it.
`test/blocks-loader.test.mjs` proves the filter answers every query as the API does,
over the shipped catalog and over test-only fixture patterns that give it several blocks.
