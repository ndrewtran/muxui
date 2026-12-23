---
id: muxui:guide:token-migration
---

# Token contract migration

The current versions are `schemaVersion` and `tokenContractVersion` in the
`muxui:token:default-theme` source. Token contract `10.0.0` put every
dimension of the default theme on a 4px grid and gave each type size a fixed
line height, `9.0.0` renamed the semibold
weight token and the Monochrome Terracotta preset, added the strong typography
role, made the hover, pressed, raised, subtle and track surfaces translucent and added an opaque raised surface and a faint surface, `8.0.0` replaced the
source's single Scale contrast algorithm with a list and a default, `7.0.0`
replaced the TagGroup colour tokens, and `6.0.0` changed the meaning of the
spring-bearing transition tokens; all five are described below. Token contract `5.2.0` added two component-owned DataDiff change backgrounds derived from
existing status accents, `5.1.0` added the separate CodeBlock change
backgrounds, and `5.0.0`
added typed easing and transition compositions while retaining the `4.0.0`
removals. Those versions are past migration steps. Removed names are not
exported, emitted as CSS variables, accepted by authoring documents, or
available to component recipes. This guide is a direct change map for the
current contract.

Easing overrides now use a typed value. Replace a string override such as
`{ "type": "string", "unit": "string", "value": "cubic-bezier(0.2, 0, 0, 1)" }`
with `{ "type": "easing", "unit": "structured", "value": { "kind":
"cubic-bezier", "x1": 0.2, "y1": 0, "x2": 0, "y2": 1 } }`. Transition
overrides keep their canonical references and may adjust approved spring
settings:

```json
{
  "type": "transition",
  "unit": "structured",
  "value": {
    "kind": "transition",
    "duration": "semantic.motion.interaction-duration",
    "spring": {
      "kind": "time",
      "visualDuration": "semantic.motion.interaction-duration",
      "bounce": 0.2
    }
  }
}
```

Token contract `10.0.0` is a breaking change to the dimension tokens: every
spacing, size, radius, text size and line height of the default theme is now a
multiple of 4px, and text sizes below 24px are even. Hairline gaps (`micro-gap`
1px, `dense-gap` 2px), `editor-mark-radius` (2px) and the 9999px pill radius
stay as they were. A `@muxui/tokens` test fails when a value leaves the grid or
a literal disagrees with its rem value.

Spacing: `space-4xs` 5.2 to 4, `space-3xs` 7 to 8, `space-2xs` 9.9 to 12,
`space-xs` 14 to 16, `space-s` 19.8 to 20, `space-l` 39.6 to 40, `space-2xl`
79.2 to 80, `space-3xl` 111.9 to 112, `space-4xl` 158.3 to 160, and
`section-space-xs` to `-xl` 40, 80, 112, 160 and 224. Each fluid recipe keeps
its viewports and ends at the new value; `space-4xs` and `text-xs` are flat,
since their minimum was above their maximum. `semantic.layout.shortcut-gap` is
4, `navigation-inset-inline` 12 and `navigation-search-inset` 36. Control side
padding follows `space-xs` (14 to 16px each side), and `space-3xs` at compact
density (7 to 8px), so each Button is 4px wider, or 2px at compact density;
control heights stay 32, 36 and 40.

Type: `text-*` and `font-size-*` are 12, 14, 16, 20, 22, 24, 28, 32, 36, 40, 44
and 48px from `xs` to `8xl`. `semantic.typography.title-l-font-size` and
`title-s-font-size` are aliases of `text-2xl` and `text-l` (24 and 20px)
instead of formulas, and `badge-size` is 12px.

Line heights are fixed lengths. The new `reference.dimension.line-height-xs` to
`line-height-8xl` hold 16, 20, 24, 28, 28, 32, 36, 40, 44, 48, 52 and 56px, one
per `text-*` step, and each typography role has one line height per size,
`semantic.typography.<role>-<size>-line-height`, such as `text-s-line-height`.
`theme.typography.roles` variants point at them, and a variant's `lineHeight`
is now a `dimension` in `px`. `body-line-height` (24px) is a length, and
`small-line-height` (20px), `tiny-line-height` (16px) and `badge-line-height`
(16px) pair with `small-size`, `tiny-size` and `badge-size`.
`compact-line-height` is now a fixed 20px line for single-line text at the
body size. Removed: `reference.number.line-height-relaxed`, the shared
`semantic.typography.display-line-height`, `heading-line-height`,
`title-line-height`, `label-line-height`, `strong-line-height`,
`text-line-height` and `mono-line-height`, and `supporting-line-height` and
`prose-line-height`. Pair each size with the line height of the same role and
size: replace `line-height: var(--muxui-semantic-typography-text-line-height)`
beside `font-size: var(--muxui-semantic-typography-text-s-font-size)` with
`var(--muxui-semantic-typography-text-s-line-height)`. Text that inherits its
size inherits its line, and a calculation that multiplied a unitless line
height by a font size now reads the length or `1lh`. Scale shows each role's
line height beside its size and no longer edits leading. Under opt-in
responsive sizes (`data-muxui-responsive`) the line heights from
`line-height-m` to `line-height-8xl` shrink with their text sizes, each keeping
its full-size ratio to its size and rounding to the nearest 4px: at a 474px
viewport 48px text is 33.5px on a 40px line. `line-height-xs` and
`line-height-s` stay fixed, and so does `semantic.typography.body-line-height`:
it is its own 24px value rather than an alias of `line-height-m`, since
`body-size` does not scale. A theme's own px line height or font size for a
size that scales, compiled with `theme:css`, scales the same way from the
theme's value. Component text no longer reads `body-size`: content
text is Text/M, field text and the labels of Checkbox, radios and Switch Text/S,
field labels (TagGroup, ProgressBar and Meter included) Label/S, control labels
Label/M (Label/S on sm and md Buttons, ToggleButtons and Tabs) and emphasised headings
Strong/M, so under responsive sizes it scales with them, while field text, with
those Checkbox, radio and Switch labels, is Text/M and at least 16/24 on a
phone-width viewport and on touch-first devices.
`body-size` and `body-line-height` remain for glyphs sized beside text, such as
the Select arrow. Theme overrides of `body-size` and `compact-line-height` no
longer reach component text, and no React component uses `compact-line-height`
now. The moved text is `1rem`, so a page whose root font size is not 16px sees
it change. CommandPalette's search input is Text/M and at least 16/24 on every
screen.

Radii: `reference.dimension.radius-s` (6px) is removed, and with it the `s`
multiplier of `theme.scale.radius`; `semantic.shape.radius-s` and
`option-radius` alias `radius-m` (8px). `navigation-radius` is 8px and
`navigation-surface-radius` 12px. A custom Scale curvature may still land
between grid steps.

Authoring documents declare `10.0.0`. A document that declares `9.0.0` is
rejected with `MUXUI_THEME_CONTRACT_INVALID`, and one that overrides a removed
token is rejected as an unknown token (`MUXUI_THEME_OVERRIDE_UNKNOWN`, or
`MUXUI_TOKEN_OVERRIDE_UNKNOWN` from the compiler): move a line-height override
to the per-size tokens as a `px` length, and a `radius-s` override to
`radius-m`. An override of `body-line-height` or `compact-line-height` written
as a unitless number is refused with `MUXUI_THEME_OVERRIDE_TYPE_INVALID`; write
it as a `px` length.

New since the published 0.0.1, though added at contract `9.0.0` without a
release: `component.banner.neutral-edge`, `brand-edge`, `success-edge`,
`warning-edge` and `danger-edge`, colours you can override in a theme: each
tone's icon colour mixed with transparent at 20%, read by the inline Banner's
1px border.

Token contract `9.0.0` is a breaking change to the typography tokens.
`semantic.typography.label-weight` is now
`semantic.typography.strong-font-weight`, the weight of the new `strong`
typography role: the label role at semibold, in sizes `xs`, `s` and `m`. Its
value is unchanged. An authoring document that overrides the old name is
rejected as an unknown token (`MUXUI_THEME_OVERRIDE_UNKNOWN`, or
`MUXUI_TOKEN_OVERRIDE_UNKNOWN` from the compiler); move the override to
`semantic.typography.strong-font-weight`, and replace
`--muxui-semantic-typography-label-weight` in CSS with
`--muxui-semantic-typography-strong-font-weight`. The new tokens are
`semantic.typography.strong-font-family`, `strong-xs-font-size`,
`strong-s-font-size`, `strong-m-font-size`, `strong-line-height` and
`strong-letter-spacing`, and the source's `theme.typography.roles` now requires
`strong`. Authoring documents for that contract declared `9.0.0`. A document that declared `8.0.0`
was rejected with `MUXUI_THEME_CONTRACT_INVALID`; one that did not override the
renamed token needed only the new version.

Token contract `9.0.0` also renames the Monochrome Terracotta preset to Sienna,
so no two presets share a name. Its theme ID `monochrome-terracotta` is now
`monochrome-sienna`, and its colour reference
`reference.color.preset-terracotta-color` is now
`reference.color.preset-sienna-color`, with the same value. Replace the old ID
in `data-muxui-theme` attributes and saved choices, and the old reference in
authoring documents. A Scale document saved from the preset also stores
`"presetId": "terracotta"` in its `scale` inputs: change it to `"sienna"` as
well. The old value still validates, since the document's colours are its own,
but Scale then names the theme Terracotta, the Standard preset's name, and marks
no Monochrome preset as current. The Standard Terracotta (`standard-terracotta`)
keeps its name, ID and tokens.

ThemePicker changes with it. Its presets are one grid with no collection
headings, and Random is a toggle after them instead of a radio option.
`value`, `defaultValue` and `onChange` carry a preset's theme ID only: the
`random` value and the `ThemePickerValue` type are removed, so type them with
`MuxUIThemeId`. The Random toggle shows when `onRandomChange` is passed, and
`onRandomChange(on)` reports each change. `random` now says whether Random is on
when the page controls it, and `defaultRandom` whether it starts on. Where a
page passed `random` to show the option and handled `onChange('random')`, pass
`onRandomChange` instead: when it reports `true`, roll a preset and set it as
`value`; when it reports `false`, keep the value. Picking a preset while Random
is on reports the preset and turns Random off.

Token contract `9.0.0` is also a breaking change to the meaning of
`semantic.surface.hover` and `semantic.surface.pressed`. Both were opaque
neutral steps (hover was `semantic.color.neutral-14`; pressed was
`reference.color.neutral-20` in light and `reference.color.neutral-70` in dark).
Both are now translucent layers of the theme's mid neutral,
`semantic.color.neutral-50`, over transparency: hover at 16% in light and 12% in
dark, pressed at 30% in light and 76% in dark. They tint the surface behind
them, so `--muxui-semantic-surface-hover` and `--muxui-semantic-surface-pressed`
hold a `color-mix()` with alpha. The Figma export writes each as a per-mode
literal colour with alpha, no longer as an alias of `semantic.color.neutral-14`
or the neutral references. In the default theme both land within 1/255 of
their former colours over `semantic.surface.background` in both schemes.
Presets shift more, since each keeps the default strengths over its own
neutrals: across the shipped themes, schemes and the two states, 52 of 64 move
by more than 1/255, up to 18/255 (dark Monochrome Mountain Meadow pressed goes
from `#176753` to `#056752`). Over `surface.raised` or `surface.subtle` they
follow that surface, so they differ from the page by scheme: slightly darker
in light and slightly lighter in dark (default dark hover paints `#1b1a18`
over the page, `#1d1c1a` over raised and `#22201e` over subtle). Both now follow
`semantic.color.neutral-50`, not `semantic.color.neutral-14` or the neutral
references: a document that changed only neutral-14 no longer moves the hover
surface, and an override of neutral-50, or a Scale neutral palette, moves both.
No token was added or removed. A fill that must hide what is behind it, such as
a pinned or overlapping element, now layers the token over an opaque surface on
the same element, such as `semantic.surface.raised-opaque` (described below),
for example
`background: linear-gradient(var(--muxui-semantic-surface-hover), var(--muxui-semantic-surface-hover)) var(--muxui-semantic-surface-raised-opaque)`.
`semantic.surface.raised` is translucent too, so it does not hide what is under
it.
A theme document that overrides either token with an opaque colour keeps that
opaque colour.

Token contract `9.0.0` also makes `semantic.surface.raised`,
`semantic.surface.subtle` and `semantic.surface.track` translucent. They were
opaque neutral steps (raised `semantic.color.neutral-10`, subtle
`semantic.color.neutral-12`, track `reference.color.neutral-22` in light and
`reference.color.neutral-60` in dark). Each is now a neutral step over
transparency at the strength that paints the former step on
`semantic.surface.background`: `semantic.color.neutral-30` at 12.6% in light
and 4.7% in dark for raised, 21.1% and 14.4% for subtle, 65.2% in light for
track, and `semantic.color.neutral-60` at 79.9% for the dark track, which keeps
at least the former track's contrast against the page. On the page they land
within 4/255 of their former colours in the default theme; on canvas, inside a subtle or
raised panel, or on a strong surface they tint what is under them. Their CSS
variables hold a `color-mix()` with alpha, and the Figma export writes each as a
per-mode literal colour with alpha. The source's `theme.scale.surfaces` table
is new: it names the page colour (`ground`, `semantic.surface.background`), the
neutral steps a preset may tint with (`tints`), the opaque surfaces a preset
paints as the page colour with a tint over it (`solids`: canvas, disabled and
emphasis, each within 2/255 of its step or else the step itself), and these three translucent surfaces
(`layers`), which presets fit as a tint over transparency. The default theme
keeps canvas, disabled and emphasis as plain aliases of their steps. Each layer
is a tint only within
12/255 of its former colour, and a track only at or above its former solid
step's contrast against the page; where no neutral tint does that, it stays
that solid step. On a tint over a strong
surface in dark, `semantic.content.on-strong` reaches about 3:1, for large text
and UI only. A theme that swaps only the
neutral colours in raw CSS no longer lands these three exactly on the swapped
neutral-10, neutral-12 and neutral-22 steps: each is the swapped neutral-30 (or
neutral-60) at the default strength.
It adds `semantic.surface.raised-opaque` (`--muxui-semantic-surface-raised-opaque`),
the opaque colour raised paints on `semantic.surface.background`: raised's tint
at raised's strength over the page colour, or raised's solid step where raised
is solid. A floating or pinned element that covered what is under it with the
former opaque raised now paints
`background-color: var(--muxui-semantic-surface-raised-opaque)`; Mux UI's
popups, menus, list boxes, dialogs, toasts and pinned cells do, and
`--muxui-popup-bg` now holds it and is painted as it is, with no page colour
under it, so a value you give it must be opaque. Keep `semantic.surface.raised` for a fill that
may tint what it sits on. The new token is derived from raised in every theme:
an authoring document cannot override it (`MUXUI_THEME_DERIVED_TOKEN`), and an
override of raised, its neutrals or the page colour moves it. In raw CSS the
generated value reads the neutral and the page colour, not raised, so CSS that
overrides `--muxui-semantic-surface-raised` always sets
`--muxui-semantic-surface-raised-opaque` too, at any scope including the root;
raw CSS that redeclares the page colour or a neutral on a nested scope
redeclares the new token there too. It is opaque wherever the page colour is.
The source's
`theme.scale.surfaces.layers` names it as raised's `opaque` token, and the source
must author it as raised's recipe over the page colour.
It also adds `semantic.surface.faint` (`--muxui-semantic-surface-faint`), a
translucent surface for a panel that should sit more quietly than raised:
quieter than raised, half its tint, so it lands halfway between the page colour
and raised. Its default is `semantic.surface.raised` at 50% over transparency,
so it follows raised in every theme, and a document may override it on its
own. No Mux UI component paints it yet. In raw CSS it reads
`--muxui-semantic-surface-raised` where it is declared, on `:root` and on every
colour-scheme and preset theme scope, so CSS that overrides raised on one of those
elements moves it; CSS that overrides raised on any other element redeclares
`--muxui-semantic-surface-faint` beside it.
A theme document that overrides raised, subtle or track with an opaque colour
keeps that opaque colour.

Token contract `8.0.0` is a breaking change to the source's Scale contrast
metadata, to neutral Auto, and to the generated palettes.
`theme.scale.contrast.algorithm` is removed.
`algorithms` lists the endpoint methods (`wcag2-endpoint-v1` and
`apca-endpoint-v1`) and `defaultAlgorithm` names the one Scale uses unless a
document sets the optional `scale.contrastAlgorithm`. A neutral palette under
`contrastPivot: "auto"` no longer uses the fixed pivot 60. Like a named palette,
it picks the shade-5 or shade-100 text that scores higher under the chosen
method, so some `semantic.color.neutral-<shade>-fg` assignments change: for a
neutral of `#878685`, shade 60 now takes `#2a2928` where `7.0.0` took
`#f9f7f5`. Generated palettes change as well: `theme.scale.algorithm` is now
`muxui-oklch-v2` (it was `muxui-oklch-v1`). Shade 5 is lighter (a white-anchored
neutral keeps its pure white), and shade 100 is darker. Shades 10 and 60 stay
fixed. Every other shade that fails WCAG 2 4.5:1 or APCA Lc 60 against its
endpoint texts moves to the nearest lightness between its neighbours that
passes both; a shade with no such lightness keeps its generated value and can
still fall short. Harbour's named
shades 5, 30 and 100 and its neutral shades 5, 50 and 100 change, so its
`reference.color.brand-5` goes from `#f2f9fb` to `#f7fbfc`. No token was added
or removed.

Authoring documents declare `8.0.0`. A document that declares `7.0.0` is
rejected with `MUXUI_THEME_CONTRACT_INVALID`, and its message names the version
found and the version required. Scale's Import and Load apply the same checks,
so they reject an `8.0.0` file until it declares `9.0.0` and moves any override
of the renamed tokens, as the `9.0.0` section above describes.

Token contract `7.0.0` is a breaking change to the TagGroup component tokens.
Tags take a colour (neutral, brand, the status colours, and 17 hue families) and
a variant, and a selected tag keeps its label colour while hovered, so
`component.taggroup.selected-foreground-hover` is removed. An authoring
document that overrides it is rejected as an unknown token
(`MUXUI_THEME_OVERRIDE_UNKNOWN`, or `MUXUI_TOKEN_OVERRIDE_UNKNOWN` from the
compiler); override the selected label of the colour, such as
`component.taggroup.brand-selected-foreground`, instead.
`component.taggroup.tag-background` now aliases the translucent
`semantic.action.neutral-background` rather than `semantic.surface.subtle`, so
neutral tags paint over any surface. The new tokens are
`component.taggroup.<colour>-foreground`, `-strong-foreground`, `-dot`,
`-tint-weak`, `-tint-heavy`, `-selected-background`, and `-selected-foreground`
for each colour, the `neutral-dot` and `neutral-selected-*` roles, and the
shared `selected-overlay-scheme` and `selected-overlay-light`. Authoring
documents declare `7.0.0`.

Token contract `6.0.0` is a breaking change to transition tokens. The
interaction, state, dismiss, reveal, content-resize, modal, and modal-dismiss
transitions carry a spring, and
`--muxui-semantic-motion-<role>-transition`, `-transition-duration`, and
`-transition-easing` now resolve to that spring's settle duration and
`linear()` curve instead of the perceived duration and a keyword or
cubic-bezier. A transition duration therefore means settle time, and the modal
and modal-dismiss transitions gained springs. A transition record that declares
a spring names no easing token, and a transition override must keep its
record's shape: an override for a spring role must keep the authored spring, as
in the example above, or it is rejected with
`MUXUI_TOKEN_MOTION_TRANSITION_TOPOLOGY`, and an override that adds an easing
reference to a spring is rejected with `MUXUI_TOKEN_MOTION_TRANSITION_INVALID`.
Because no spring composite reads them, `semantic.motion.reveal-easing`,
`semantic.motion.dismiss-easing`, and `semantic.motion.modal-easing` are
removed, and an authoring document that overrides one is rejected as an unknown
token (`MUXUI_THEME_OVERRIDE_UNKNOWN`, or `MUXUI_TOKEN_OVERRIDE_UNKNOWN` from
the compiler). `semantic.motion.interaction-easing` stays for determinate
progress interpolation. No compatibility aliases are provided: authoring
documents declare `6.0.0`, replace a consumer's raw `<role>-duration` and
`<role>-easing` pair with the composite's `-transition-duration` and
`-transition-easing`, and replace a scope's base-duration override with the
composite override described in the Motion foundation guide. Component records
now list the composites each component reads instead of `feedback-duration`.

Token contract `4.0.0` removed redundant or unused token IDs before consumer
adoption. The change map below lists them.

## Change map

| Removed ID | Change |
| --- | --- |
| `reference.duration.fast` | Use `reference.motion.duration-fast` for the fixed 120ms primitive. Use a semantic motion role when reduced motion must resolve to 0ms. |
| `reference.duration.instant`, `reference.duration.moderate`, `reference.duration.slow`, `reference.duration.deliberate` | Use the corresponding `reference.motion.duration-*` primitive. |
| `reference.dimension.scale` | No replacement is provided; remove the unused scale token reference. |
| `reference.typography.display-font-family`, `heading-font-family`, `title-font-family` | Use the corresponding semantic family role, which resolves to `reference.typography.display-font`. |
| `reference.typography.label-font-family`, `text-font-family` | Use `semantic.typography.label-font-family` or `semantic.typography.text-font-family`. |
| `reference.typography.mono-font-family`, `expressive-font-family` | Use `semantic.typography.mono-font-family` or `semantic.typography.expressive-font-family`. |
| `semantic.typography.display-font` | Use `semantic.typography.display-font-family`. |
| `semantic.typography.body-font` | Use `semantic.typography.text-font-family` for body text; use `semantic.typography.label-font-family` for labels. |
| `semantic.typography.expressive-font` | Use `semantic.typography.expressive-font-family`. |
| `semantic.typography.mono-font` | Use `semantic.typography.mono-font-family`. |
| `semantic.typography.display-default-color`, `text-default-color`, `mono-default-color` | Use `display-color`, `text-color`, or `mono-color` when adaptive color is intended. |
| `semantic.motion.feedback` | Use `semantic.motion.feedback-duration`. |
| `semantic.surface.body-background` | Use `semantic.surface.subtle` only when the subtle surface role is the intended contract. Keep canvas, background, and raised roles distinct. |
| `semantic.motion.feedback-easing`, `state-easing`, `enter-easing`, `exit-easing`, `content-easing` | Choose the easing role owned by the actual component or transition. No generic replacement is provided. |
| `semantic.motion.enter-duration`, `content-duration` | Choose the duration role owned by the entering or content component. No generic replacement is provided. |
| `semantic.layout.navigation-inset-block`, `content-row-min-height` | Move the explicit value to component-owned geometry after identifying the consuming layout. No token replacement is provided. |
| `semantic.layout.tight-inset` | Use `semantic.layout.inset-tight` for the compact options and transient-control inset. The resolved 4xs spacing value and theme override policy are unchanged. |
| `semantic.action.selection-pressed` | Use `semantic.action.background-pressed` for the pressed primary-action background in both schemes. It resolves to `semantic.color.color-80`, two scale steps from the rest fill and away from the label. `semantic.action.selection-background-pressed` remains only for compatibility; no component uses it. |
| `semantic.shape.micro-radius` | Use `semantic.shape.radius-xs`. The semantic role now resolves to the 4px `reference.dimension.radius-xs` value instead of the former 5.2px spacing alias. |
| `semantic.shape.compact-radius` | Use `semantic.shape.radius-s`. The semantic role now resolves to the 8px `reference.dimension.radius-m` value instead of the former 7px spacing alias. |
| `semantic.shape.thumb-radius`, `wheel-radius` | Move the explicit value to component-owned geometry after identifying the consuming control. No token replacement is provided. |
| `semantic.effect.scrim-subtle`, `scrim-strong` | Choose supported `semantic.effect.scrim` or `semantic.overlay.scrim` by modal layering intent. No strength alias is provided. |
| `semantic.control.min-height` | Use `semantic.control.size-md` for the shared default target. `component.button.min-height` remains the Button-specific role. |
| Unnumbered `reference.color` hue and error/warning/success aliases | Use the explicit numbered `-60` primitive when defining semantic roles. Consumer CSS should use the relevant semantic color role. |
| `reference.color.scrim-subtle`, `scrim-default`, `scrim-strong` | Choose `semantic.effect.scrim` or `semantic.overlay.scrim` by modal layering intent. No fixed scrim compatibility references remain. |

## Preserve behavior while changing names

The raw `reference.motion.duration-fast` primitive is fixed at 120ms. Semantic
roles such as `semantic.motion.feedback-duration` use that primitive in full
motion and switch to `reference.motion.duration-instant` in reduced motion.
Do not replace a semantic role with a raw reference when that mode behavior is
part of the contract. Check light and dark color modes, both density modes,
responsive output, and full and reduced motion after moving an override.

Typography family roles remain semantic application and component contracts.
Display, heading, and title use the display family; labels use the label
family; body copy uses the text family; code uses the mono family;
expressive content uses its own family. Adaptive `display-color`, `text-color`,
and `mono-color` roles have dark branches.

## Authoring and Scale

Authoring documents must declare the source's `tokenContractVersion` and
reference only current token IDs. The compiler validates an exact contract match; it does
not normalize older same-major documents or rewrite overrides. Scale imports
follow the same rule. Saved Scale settings accept numeric curvature factors,
numeric contrast pivots (or `auto`), and a contrast method (WCAG 2 or APCA);
invalid values are rejected without conversion.
White at neutral-5 (`scale.whiteAnchor: true`) now also lifts the light end,
and `theme.scale.algorithm` is `muxui-oklch-v3`: neutral-10 takes the tuned
neutral-5 it replaces and shades 12 to 50 lighten with it. Documents without
the anchor are unchanged. An anchored document saved under `muxui-oklch-v2`
fails with `MUXUI_THEME_SCALE_ASSIGNMENT_INVALID: reference.color.neutral-10`,
or `reference.color.brand-10` for a monochrome theme, and Scale cannot open
it, because import validates first. Regenerate it through the authoring API:
call `generateScaleTheme({ source, ...document.scale })` from
`@muxui/tokens/authoring`, replace each override that its `assignments` names
with the new value, keep every other override, then import the result.
Regenerate or update a document by choosing current
roles and preserving each explicit override and mode branch deliberately.

Scale's private Typography role matrix remains a projection over the canonical
source. It derives eight roles, seven metric groups, and 28 size variants. Bulk
Weight and Tracking edits are explicit typed semantic overrides, and each
role's fixed line height shows beside its size; expressive content keeps its
own family while sharing the text metric tokens.
