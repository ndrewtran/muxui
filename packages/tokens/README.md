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
`{ responsive: true }` selects the stored fluid recipes. A fluid recipe either
clamps a viewport-relative length, or names a `token` to follow at the token's
full-size ratio to it, rounded to a multiple of `round` rem; the line heights
from `line-height-m` up follow their text sizes this way. In React's stylesheet,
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
  Palettes are tuned (`theme.scale.algorithm` `muxui-oklch-v3`): shade 5 and
  shade 100 are strengthened, then each other shade that would fail WCAG 2 4.5:1
  or APCA |Lc| 60 against its endpoint texts, light and dark, moves along OKLCH
  lightness to the nearest passing position between its neighbours. The search
  never moves shades 5, 10, 60 (the base) or 100, and a shade with no passing
  position stays as generated, so a custom base can still report an unsafe
  foreground.
  `whiteAnchor` makes neutral shade 5 pure white and gives shade 10 the tuned
  shade 5 it replaces; shades 12 to 50 lift with it by luminance, and 60 and
  darker stay in the raw ladder. Shade 10 is also the dark scheme's text, so on
  a light base (OKLCH L about 0.61 or more) tuning can move shades 70 to 98,
  only ever to improve contrast; no preset is affected. A very light base (L
  about 0.9 or more), whose lifted steps would tie or swap, gets only the white
  shade 5. A monochrome palette serves brand and neutral, so its light brand
  steps lift too.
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
  that it reads). A theme's typography lengths (`semantic.typography.*`, every
  one a line height or a font size) are written in rem: a plain px length
  compiles as px / 16, as the default's static values are, so it follows the
  root font size, and the px a theme author writes is read at the default 16 px
  root. A length the override gives in rem stays as given. This holds for every
  web output of the authoring path, the four blocks and
  `compileThemeAuthoringDocument` with `web.css`, responsive or not. A native
  target keeps the px the document writes, with or without `rootFontSizePx`,
  and the document itself keeps its px. Where a per-size line height's or font size's default scales under
  responsive sizes, and no motion or density block declares it, `css` adds a
  responsive block after the four blocks: an `@scope` from `scope`, with no
  limit, that declares it and every declared token that reads it on the scope when it or an ancestor is
  responsive and on each `[data-muxui-responsive]` inside, so it carries into
  nested themes as the fixed values do and a nested theme's own block wins.
  There it scales as the default does: a line height follows the default's
  text step at the theme's full-size ratio with the default's 4 px rounding,
  and a font size takes the default's clamp with every length scaled by the
  theme's value over the default's. `compileThemeAuthoringDocument` with
  `responsive` scales the same lengths the same way. The check holds the
  block's values to the document's own in every combination, and refuses as
  before what the block does not carry. Returns `{ css, body, responsive,
  tokenIds, diagnostics }`; `body` is the four blocks and `responsive` the
  responsive block (empty when there is none). React's build joins each
  preset's light blocks and gathers every preset's dark blocks into one dark
  scope, and refuses a preset with a responsive block, which the join would
  drop.

Theme instances use `muxui-theme-authoring-v1` and contain `id`, `source`,
`tokenContractVersion`, `modes`, typed `overrides`, and optional Scale inputs.
Authoring documents must declare the source's `tokenContractVersion` and match
the canonical source exactly. Older contract versions are rejected; the compiler
does not normalize documents or rewrite overrides. Scale-generated assignments
must agree with their inputs. Other allowed semantic and component overrides
are preserved. Unknown tokens or fields, wrong types, unsafe string values, and
edits to fixed foundations are rejected. The private Scale app provides a
local editor and validated file persistence.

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

The export describes the Figma library's variables, text styles and effect
styles. Change values in the token source, not in Figma: Figma is a
projection, and a library sync writes what the export lists. A sync never
deletes a style or variable the export does not list, so the library's
Figma-only text styles (Expressive, and the Underline, Italic and
Strikethrough variants) stay as they are. Likewise a sync leaves alone any
Theme mode the export does not list (a product theme), and a Theme variable
a later sync adds takes Base's value in those modes.

```sh
pnpm --filter @muxui/tokens figma:export report     # counts and lossy notes (JSON)
pnpm --filter @muxui/tokens figma:export document   # the whole library document
pnpm --filter @muxui/tokens figma:export map        # token ID to library variable
```

`compileFigmaExport({ source })` in `src/figma.mjs` builds the document, and
`figmaTokenMap(document)` maps each token ID to `{ collection, name }` with
the collection's Figma name. Other workspace tools import both from
`@muxui/tokens/figma`.

The library has eight collections:

| Collection | Modes | Holds |
| --- | --- | --- |
| Primitives | Value | reference tokens (palette, dimensions, numbers, font families as Figma family names, durations, easings) and one variable per non-zero shadow layer field |
| Theme | Base | the brand and neutral ramp steps a Scale preset sets, and three hidden `derived/*` blend slots |
| Colour | Light, Dark | semantic and component colours |
| Size | Comfortable, Compact | semantic and component dimensions |
| Typography | Value | `typography/*` sizes, weights, families and line heights |
| Motion | Full, Reduced | semantic and component durations, easings and transitions, with each transition's CSS parts (`-duration`, `-easing`, and for a spring `-spring-bounce`, `-spring-visual-duration`) |
| Icon colour | Default, Primary, Neutral, Ghost, Danger, Danger neutral, Danger ghost, Inverse | the icon colour a Button kind selects |
| Icon size | Default, Small, Medium and large | the icon size and stroke a Button size selects |

A mode value is a literal, an alias to another variable, or a composed colour:
an alias plus an opacity in percent, which is how Figma holds a translucent
token (`color-mix` with transparent). Composed colours do not nest, so a
composed colour's alias always reaches an opaque colour through plain aliases.
Each Colour variable takes its Base recipe. A recipe that reaches a ramp step
aliases it. A blend of two colours aliases a Colour variable that reaches
Theme when the two are equal under Base and every Scale preset (so
`surface/raised-opaque` follows `surface/canvas`); any other blend reads a
hidden `derived/*` Theme slot that holds its Base value.

Theme has one mode, Base. A product theme is a new Theme mode, added in
Figma, that sets the ramp steps and the three blend slots. Theme holds every
ramp step any Scale preset sets, so the export compiles each preset to list
them. A translucent surface whose weight a Scale preset fits keeps its Base
weight. A few semantic colours (`surface/canvas`, `surface/disabled`,
`surface/emphasis` and `color/color-50-fg`) take Base's ramp alias rather
than each preset's own value, so a product mode moves them only through the
ramp.
The library has no contrast or direction modes, and a token that differs on
an axis its collection does not select is reported.

Library variables with no React token yet are stand-ins named
`component/<family>/<role>` (plus the icon and Tag opacity helpers), listed in
`FIGMA_STAND_INS`. Each is hidden and Figma-led until React gains the token
(issue #532); then its row is removed and the token takes its place.

Typography roles become text styles bound to their family, size and weight
variables, with each size's fixed pixel line height. Effect tokens become effect styles
whose non-zero layer fields bind the Primitives `shadow/<name>/<layer>/<field>`
variables; effect tokens are styles, not variables, so they are not in the map.
