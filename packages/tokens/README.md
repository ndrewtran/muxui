# Mux UI tokens

`catalog/tokens/default-theme.json` owns the default palettes, type scales,
font metadata, spacing, effects, modes, and Scale preset inputs. This private
package validates those sources and produces target-specific output. Guide
pages explain migration rationale and are not a second token registry.

## Compile a theme

The Node entry point exposes `compileTokenGraph`, `compileWebTheme`, and
`compileNativeTheme`. A caller that needs both the graph and its web theme
compiles the graph once and passes it to `webThemeFromGraph`. The browser-safe `@muxui/tokens/core` entry point owns
the same graph resolver and CSS value formatting. Sources and overrides are
validated before output; unsupported native recipes receive explicit
diagnostics. Native transforms do not establish renderer support. A source
with a Scale block is held to the same surface table rules as authoring
(`MUXUI_THEME_SOURCE_METADATA_INVALID`), so these compilers, the requirement
sets built on `compileTokenGraph` and the Figma export refuse a source the
Scale path refuses.

Type and spacing dimensions use their static `rem` defaults. Passing
`{ responsive: true }` selects the stored fluid recipes. In React's stylesheet,
`data-muxui-responsive` on a theme scope enables the corresponding opt-in CSS.
The default remains static at every viewport, and `rem` dimensions continue
to respect the consumer's root font size.

The Scale browser verification covers the live theme-builder flow and palette
generation uses the complete canonical source.

## Token contract

The default source, `catalog/tokens/default-theme.json`, declares its token
schema (`schemaVersion`) and token contract (`tokenContractVersion`) versions.
Contract 4.0 removed 34 provisional IDs that had no Mux UI consumer. Removed
IDs are absent from the graph and generated CSS, and authoring and component
recipes must use current token IDs. The [token contract migration guide](../../catalog/guides/token-migration.md)
contains the direct change map.

The active typography family roles point to four base reference stacks, and
motion roles retain purpose-specific reduced behavior. When changing an
override, verify its value and mode branches instead of assuming equal current
values imply interchangeable contracts.

## Author theme instances

`@muxui/tokens/authoring` is browser-safe. Its functions require the complete
canonical source through `{ source }`:

- `generateScaleTheme({ source, mode, presetId, namedColor, neutralColor,
  whiteAnchor, contrastPivot, contrastAlgorithm, curvature })` returns typed
  assignments and light/dark palette projections. `contrastAlgorithm` is
  `wcag2-endpoint-v1` (default) or `apca-endpoint-v1`; it sets how Auto and
  the safe check score the shade-5 and shade-100 text candidates.
  Palettes are tuned (`theme.scale.algorithm` `muxui-oklch-v2`): shade 5 and
  shade 100 are strengthened, then each other shade that would fail WCAG 2 4.5:1
  or APCA |Lc| 60 against its endpoint texts, light and dark, moves along OKLCH
  lightness to the nearest passing position between its neighbours. The search
  never moves shades 5, 10, 60 (the base) or 100, and a shade with no passing
  position stays as generated, so a custom base can still report an unsafe
  foreground.
  The default theme's opaque surfaces are plain aliases of neutral steps, and
  its translucent ones are a neutral step over transparency: hover and pressed
  of `semantic.color.neutral-50`, raised, subtle and track of
  `semantic.color.neutral-30` (the dark track of `semantic.color.neutral-60`). A
  theme that swaps only neutral colours in raw CSS keeps its opaque surfaces
  exactly; each layer follows its swapped step at the default weight, so raised,
  subtle and track land near their swapped steps, not on them.
  `surfacesByMode` holds each scheme's composed surfaces: the page colour with
  the neutral tint (one of `theme.scale.surfaces.tints`: neutral-50, -90, -100
  and the lighter -30, earlier first on a tie) and weight that
  `fitScaleSurface` finds nearest each solid step in `theme.scale.surfaces`,
  measured on unrounded channels as the browser composes nested mixes
  (`composedChannels`). A surface where nothing opaque
  lands within 2 of 255 is left out and keeps its plain alias. The surfaces in
  `theme.scale.surfaces.layers` (raised, subtle and track) take the same fit as
  the tint over transparency, from the tints plus the layer's own, at most 90%,
  each landing as near its step as it can. A layer is a tint only within 12 of 255
  of its step's colour, and is otherwise the solid step itself, as it is over a
  translucent page colour. A layer whose step is lighter than a light page, or
  darker than a dark one, is always its solid step, since no tint over the page
  can reach it. A layer marked `contrastFloor` (the track) also
  keeps at least its step's contrast against the page colour, taking the
  nearest tint that does; where none does within the limit, it is the solid
  step. A layer's `opaque` token (raised's is
  `semantic.surface.raised-opaque`, for anything that covers other content) is
  in `surfacesByMode` beside it: the layer's tint and weight over the page
  colour, or the layer's solid step where it is solid. A document that overrides
  raised itself moves the opaque token with it, and one that overrides the
  opaque token is rejected (`MUXUI_THEME_DERIVED_TOKEN`). As with surface
  fitting, only the authoring path (`compileThemeAuthoringDocument` and
  `compileThemeStylesheet`) derives it and rejects an override of it;
  `compileTokenGraph` and `compileWebTheme` with `overrides` do neither.
  `semantic.surface.faint` is quieter than raised: half its tint, so it lands
  halfway between the page colour and raised. It is not fitted: its default is
  `semantic.surface.raised` itself at 50% over transparency, which keeps
  raised's colour at half its alpha whatever raised is, in every theme, target
  and scheme. A document may override it like any theme token. Hover and
  pressed are not in either table: every theme keeps the source's own recipe
  for them, resolved against its own `semantic.color.neutral-50`. Surfaces stay
  out of `assignments`, so a document's own value for a surface wins.
  `compileThemeAuthoringDocument` runs the same fit on every document's own
  effective neutral steps, with or without Scale inputs; a document whose page
  colour, tints and steps all equal the default's keeps the plain aliases and
  the source's translucent layers.
- `scaleForegrounds(palette, { pivot, algorithm })` returns the chosen text,
  alternative and scores per shade of a named or neutral palette, the same
  choice `generateScaleTheme` compiles. Auto picks the higher score under the
  algorithm for both palettes.
- `compileScalePresetTheme({ source, collection, presetId, modes })` resolves a
  canonical standard or monochrome preset through the same authoring document
  and compiler path used by Scale. Consumers should derive preset metadata and
  CSS from this API rather than copying the canonical seed definitions.
- `validateThemeAuthoringDocument(document, { source })` checks identity,
  contract version, declared modes, token types, override policy, and Scale
  assignment consistency, then compiles the document in every combination of
  its declared modes, as `compileThemeAuthoringDocument` does. A document is
  valid when each combination compiles; a cycle, including a page colour that
  reads a surface fitted over it, is refused with the combination that closes
  it (`... in colorScheme.dark`).
- `serializeThemeAuthoringDocument(document, { source })` produces stable JSON.
- `compileThemeAuthoringDocument(document, { source, target, modes,
  responsive, selector })` compiles a selected theme. Web selectors are `:root`
  or a class scope; native targets may also need `rootFontSizePx`.
- `compileThemeStylesheet(document, { source, scope })` writes a theme as
  Mux writes each preset in `themes.css`: four blocks in `@layer
  muxui.tokens`, light and dark by standard and more contrast, under `scope`
  (default `[data-muxui-theme='<slug>']` from the document id; also `:root` or
  a class). The two dark blocks sit in a dark `@scope` that stops at the next
  nested scheme, so a scope without its own `data-muxui-color-scheme` follows
  the scheme around it. Each decision compares the document compiled in every
  combination of its modes, responsive or not, with the default theme in the
  same combination. The blocks declare the document's Scale colour
  assignments, every token whose compiled value differs from the default's in
  any combination, and every token that reads one of those there, with values
  resolved. A declared token whose block value is not the document's in some
  combination, or that a motion, density or responsive block of `styles.css`
  would declare with another value, is refused
  (`MUXUI_THEME_STYLESHEET_MODE_HIDDEN`, naming the combination each token was
  found hidden in and, for a token the document does not set, the tokens it set
  that it reads). Returns `{ css, body, tokenIds,
  diagnostics }`; React's build joins each preset's light blocks and gathers
  every preset's dark blocks into one dark scope.

Theme instances use `muxui-theme-authoring-v1` and contain `id`, `source`,
`tokenContractVersion`, `modes`, typed `overrides`, and optional Scale inputs.
Authoring documents must declare the source's `tokenContractVersion` and match
the canonical source exactly. Older contract versions are rejected; the compiler
does not normalize documents or rewrite overrides. Scale-generated assignments
must agree with their inputs. Other allowed semantic and component overrides
are preserved. Unknown tokens or fields, wrong types, unsafe string values, and
edits to fixed foundations are rejected. The private Scale app provides a
local editor and validated file persistence.

## Optional Tailwind integration

Mux components use ordinary CSS. Tailwind is installed and run by consumers;
it is not a dependency or peer dependency of Mux packages.

At consumer build time, `compileTailwindTheme(source)` from
`@muxui/tokens/tailwind` emits an `@theme inline` block whose variables refer
to Mux's CSS variables. Mux's stylesheet puts its rules in the layers
`muxui.tokens`, `muxui.components`, and `muxui.utilities` itself, so do not
import it into a layer of your own. Declare your layer order first, with Mux's
layers below Tailwind's utilities:

```css
@layer theme, base, muxui.tokens, muxui.components, muxui.utilities, components, utilities;
@import "tailwindcss";
@import "@muxui/react/styles.css";
@import "./muxui-tailwind-theme.css";
```

For ordinary declarations, CSS outside any layer beats Mux, so your own
unlayered rules override a component without `!important`.

For example, `bg-muxui-component-button-background` uses the current Mux
button background token, and `rounded-muxui-component-button-radius` uses its
radius. Consumers can override the ordinary Mux CSS variables or apply later
utility styles. The adapter also maps typography, spacing, shadows, easing,
and transition durations. Tailwind's own theme values remain available.

The isolated `tests/fixtures/tailwind-consumer` fixture compiles the real Mux
stylesheet and exercises each supported namespace with its pinned Tailwind.
The mapping follows Tailwind's [theme variable contract](https://tailwindcss.com/docs/theme)
and its [transition-duration implementation](https://github.com/tailwindlabs/tailwindcss/blob/main/packages/tailwindcss/src/utilities.ts).

## Compile a theme stylesheet

`theme:css` compiles a theme document into a stylesheet with a provenance
header, for a product that ships its own Scale theme beside Mux UI's
stylesheet. The themes guide covers loading and regenerating it.

```sh
pnpm --filter @muxui/tokens theme:css theme.json --out theme.css   # write a file
pnpm --silent --filter @muxui/tokens theme:css theme.json          # or stdout
```

Paths resolve from where pnpm runs; `--scope` overrides the default scope.
Diagnostics go to stderr. A refused document or scope exits 1; a missing or
unknown argument exits 2.
`themeStylesheetFile(documentText, { scope, sourceText, commit })` in
`src/theme-css.mjs` returns `{ text, diagnostics }`. Line 1 of the header
names the document id; line 2 is the sha256 of every line after it, so the
remaining fields (`token-contract`, `token-source-sha256` over the token
source's bytes, as `compatibility.mjs` records it, `document-sha256` over the
document's bytes, and `muxui-commit`) cannot change unnoticed. `muxui-commit`
is the checkout's HEAD, `+dirty` when a tracked file differs from it, or
`unknown` outside a git checkout of Mux UI.

## Export to Figma

The export writes Figma variables, text styles and effect styles and never
imports. Figma content is never canonical; rerun the export after token changes
instead of editing Figma.

```sh
pnpm --filter @muxui/tokens figma:export report     # lossy/unsupported report (JSON)
pnpm --filter @muxui/tokens figma:export plan       # collections, modes, batch sizes
pnpm --filter @muxui/tokens figma:export batch 1    # one ready-to-run applier script
pnpm --filter @muxui/tokens figma:export scripts    # every script, in order
```

`compileFigmaExport({ source })` in `src/figma.mjs` builds the document from
the canonical graph resolver. Collections are fixed by layer and type:
`Reference` (unscoped), `Semantic color`, `Semantic dimension`, and
`Semantic number and string`, with component tokens joining the semantic
collection for their type. Each collection's modes are the union of the axes
its tokens vary on (at most four modes), and the first mode follows
`theme.defaultModes`. Motion and direction are not exported. Aliases stay Figma
aliases; color-mix and formula recipes are resolved per mode, fluid sizes use
their static defaults, and dimensions are pixels at a 16px root. Each variable
carries its token ID and meaning in its description and
`codeSyntax.WEB = var(--muxui-…)`. Typography roles become text styles bound
to font-size and font-weight variables; effect tokens become effect styles.
Durations, easings, and transitions are listed as unsupported.
Other workspace tools import the compiler from `@muxui/tokens/figma`.

Run the scripts in order through a Plugin API runner such as the Figma MCP
`use_figma` tool. Each script is at most 40,000 bytes and self-contained: it
ensures every collection and mode, then upserts its slice. Variables come
first, with alias targets before aliases, then text and effect styles; the
last script reports orphans. Items are matched by the Mux ID in shared plugin
data (`muxui`/`id`). The applier creates missing items, updates changed ones,
leaves unchanged ones alone, never deletes, and returns a compact summary:
created/updated/unchanged counts, orphaned items, orphaned modes
(`modeOrphans`), `errorCount`, and a capped error list. When a collection
gains an axis, a stale default mode is renamed to the new default rather than
duplicated.
