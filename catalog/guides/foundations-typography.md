---
id: muxui:guide:foundations-typography
---

# Typography

The default theme declares Inter for display and body text, Playfair Display for expressive content, and Roboto Mono for technical content. Typography roles bind a family, colour, size, weight, line height, and letter spacing so a specimen shows the complete role rather than an isolated number.

Use semantic family roles in application and component CSS. Display, heading, and title content use their corresponding display family role; body text uses the text family role; labels use the label family role; code uses the mono family role; and expressive content uses the expressive family role.

```css
.page-title {
  font-family: var(--muxui-semantic-typography-display-font-family);
  font-size: var(--muxui-semantic-typography-display-m-font-size);
  font-weight: var(--muxui-semantic-typography-display-font-weight);
  line-height: var(--muxui-semantic-typography-display-m-line-height);
}

.prose {
  font-family: var(--muxui-semantic-typography-text-font-family);
}
```

Contract 4.0.0 removes the legacy semantic family names `semantic.typography.display-font`, `body-font`, `mono-font`, and `expressive-font`. Use the corresponding `*-font-family` roles in authoring and CSS.

The removed reference family aliases were implementation details. Preferred semantic roles point directly to the four base reference stacks:

| Semantic role | Base reference stack |
| --- | --- |
| `display-font-family`, `heading-font-family`, `title-font-family` | `reference.typography.display-font` |
| `label-font-family`, `text-font-family` | `reference.typography.body-font` |
| `mono-font-family` | `reference.typography.mono-font` |
| `expressive-font-family` | `reference.typography.expressive-font` |

Application and component guidance should use the semantic family role that describes the content.

The source keeps eight typography roles and 28 size variants in seven metric groups. Display, heading, and title use weight 600; label uses 500; strong uses 600; text and mono use 400. Expressive uses its own family, but shares the text role's size, weight, line-height, and tracking metrics, so expressive text remains regular 400. Every size has a fixed line height on the 4px grid: each `<role>-<size>-line-height` aliases the `reference.dimension.line-height-*` step that matches its `text-*` size (12/16, 14/20, 16/24, 20/28, 22/28, 24/32, 28/36, 32/40, 36/44, 40/48, 44/52 and 48/56 px). With responsive sizes (`data-muxui-responsive`) the steps from 16/24 up shrink with their sizes, each keeping its ratio and rounding to the 4px grid. A theme may set its own line height or font size per size in px; it compiles in rem (px / 16), so it follows the root font size as Mux's does, and in a compiled theme stylesheet it scales the same way under responsive sizes, from the theme's value. Pair a size with the line height of the same role and size. Text that inherits its size inherits its line. Shared weight references keep equivalent roles aligned.

Static `body-size`, `small-size`, and `tiny-size` (16, 14 and 12px) are utility metrics with their own `body-line-height`, `small-line-height` and `tiny-line-height`, and stay fixed under responsive sizes. Component text uses the role variants instead, so it follows the type scale: content text is Text/M, field text and the labels of Checkbox, radios and Switch are Text/S, field labels (TagGroup, ProgressBar and Meter included) Label/S, control labels Label/M (Label/S on sm and md Buttons, ToggleButtons and Tabs) and emphasised headings Strong/M. A theme that overrides the `label-m` size or line height does not reach sm and md Buttons, ToggleButtons or Tabs, or field labels, which read `label-s`, or Switch labels, which read `text-s`. `body-size` remains for glyphs sized beside that text, such as the Select arrow and the NumberField stepper. On a phone-width viewport and on touch-first devices field text, with those Checkbox, radio and Switch labels, is Text/M and at least 16/24, so iOS does not zoom a focused field. CommandPalette's search input is that size on every screen. `badge-size` is 12px on `badge-line-height`, and `compact-line-height` is a tight 20px line for single-line labels at the body size. The strong role is the label role at semibold, for emphasised labels, current items and compact headings: `strong-font-weight` is 600 while `label-font-weight` is the label role's 500 default, and its family, line height, tracking and three sizes (`xs`, `s`, `m`) match the label role's.

Use `display-color`, `text-color`, and `mono-color` for adaptive typography. These active colour roles have dark branches. The removed `display-default-color`, `text-default-color`, and `mono-default-color` were fixed light-mode roles; choose an active color role deliberately when migrating.

The explorer renders actual sample text at the canonical metrics and shows the site value after Scale is applied. Size, weight, leading, and tracking remain separate roles, so theme overrides can change one dimension without silently changing the others. Scale's Typography role matrix derives the same eight roles, seven metric groups, and 28 size variants from the source. Its bulk Weight and Tracking edits write explicit typed semantic overrides, and it shows each role's fixed line height beside its size; expressive keeps its own family, its weight and tracking cells stay linked to the body/text group, and it takes that group's sizes with their fixed line heights.

Common mistake: assigning a display size to long body copy, using the mono family for ordinary labels, or treating a reference alias as an application contract. Typography roles carry both hierarchy and reading purpose.
