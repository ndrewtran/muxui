---
id: muxui:guide:themes
---

# Themes & tokens

Mux UI styles are generated from the canonical default theme. Consumers use semantic roles through the generated stylesheet; component pages do not need a second palette or a parallel styling system.

## Token contract

The canonical source, `muxui:token:default-theme`, declares the token schema
(`schemaVersion`) and token contract (`tokenContractVersion`) versions. The
contract removes provisional token IDs that had no Mux UI consumer. Removed
names are absent from the generated stylesheet and rejected by authoring,
Scale, and component recipes. See the [token contract migration guide](/token-migration/)
for the direct change map.

Authoring documents must declare the source's `tokenContractVersion`. Validation
requires an exact source contract match and does not normalize older documents
or rewrite overrides. Preserve explicit values and mode branches while moving
to current semantic roles.

See the [token contract migration guide](/token-migration/) for preferred typography and motion names, active colour roles, surface and geometry retirement guidance, and the roles that have no direct replacement.

## Color modes

The default theme declares `light` and `dark` color schemes, with standard and more-contrast modes, comfortable and compact density, and full or reduced motion. The default mode is light, standard contrast, comfortable density, full motion, and left-to-right direction.

Each axis is selected by a data attribute:

| Attribute | Values |
| --- | --- |
| `data-muxui-color-scheme` | `light`, `dark` |
| `data-muxui-contrast` | `standard`, `more` |
| `data-muxui-density` | `comfortable`, `compact` |
| `data-muxui-motion` | `full`, `reduced` |
| `data-muxui-direction` | `ltr`, `rtl` |

Set an attribute on the document root to apply a mode to the whole page, or on any element to apply it to that subtree.

Motion is reduced when the system asks for it (`prefers-reduced-motion: reduce`) or when `data-muxui-motion="reduced"` is on an element or one of its ancestors, and the motion tokens follow both. `full` is the default and overrides neither.

[ColorModeToggle](/components/color-mode-toggle/) switches the page between light and dark, and [ColorModePicker](/components/color-mode-picker/) offers Light and Dark with a System choice that follows the operating system. Both write the result to `data-muxui-color-scheme` on the document root, so they set the scheme for the whole page, and both remember the choice in the browser. Each component's generated reference lists its props, defaults, and how a saved choice is restored.

The package has no switch for the other axes, so set their attributes yourself.

### Animated or icon

ColorModeToggle draws its mode one of two ways, and both are the same switch with the same name.

- The default `animated` appearance morphs a sun into a moon once per change. Use it where the toggle stands on its own, such as the end of a header or a settings row.
- `appearance="icon"` shows a static sun or moon drawn as an IconButton, with its `variant` and states. Use it beside other icon buttons, in a toolbar or a sidebar footer, so it matches them, or pass `icons` to use the set the rest of the product uses.
- `size` takes IconButton's sizes on both: `xs` and `sm` draw a 16 px icon, `md` and `lg` a 20 px one. Reduced motion shows the animated glyph's new shape at once, and the icon appearance never moves.

### When to turn persistence off

Leave persistence on, the default, when the control sets the page's scheme: the choice is saved and written to the document root.

Set `persist={false}` when something else owns the mode, for example a preview that applies `data-muxui-color-scheme` to one panel, a setting saved to the user's account, or a framework that writes the root itself. The control then reads and writes no storage and never writes the root. Give it `mode` and `onModeChange`, keep the mode in your state, and apply it where it belongs. It takes no `storageKey` or `defaultMode`. ColorModePicker takes the same flag, and its System choice is then a value you resolve yourself.

## Preset themes

Import `@muxui/react/themes.css` after `@muxui/react/styles.css` to enable the preset palettes, and read their IDs from `MUXUI_THEME_PRESETS` in `@muxui/react/themes`. Set `data-muxui-theme` on the same element as any `data-muxui-color-scheme` or `data-muxui-contrast` attribute, because the preset palette is chosen from the attributes on that element. A preset element without its own `data-muxui-color-scheme` follows the scheme around it: inside a dark scope it takes the preset's dark palette. `ColorModeToggle` and `ColorModePicker` write to the document root, so put `data-muxui-theme` on `<html>` for them to drive a preset. Presets recompute the color dependency closure; spacing, typography, motion, and density come from the base theme. An unknown preset ID matches no preset declarations, so normal base and inherited styles apply.

```tsx
<div data-muxui-theme="standard-harbour" data-muxui-color-scheme="dark">{children}</div>
```

`@muxui/react/themes-apca.css` holds the same presets with text colors chosen by APCA 0.0.98G-4g endpoint selection instead of the WCAG 2 contrast ratio. It has the same selectors, cascade layer, and rule order as `themes.css`, so import it in place of `themes.css`. If both load, the one imported last wins wherever they differ. Each shade's text is the light or dark endpoint of its palette, and the two files differ only in which endpoint they pick: `themes.css` takes the one with the higher WCAG 2 contrast ratio, `themes-apca.css` the one with the higher absolute APCA Lc score. Only the `*-fg` text tokens and the declarations that depend on them change, and `MUXUI_THEME_PRESETS` is the same for both. Choose it when your own tooling scores text with APCA; keep `themes.css` otherwise. Neither file promises a minimum score for every pair.

```css
@import '@muxui/react/styles.css';
@import '@muxui/react/themes-apca.css';
```

[ThemePicker](/components/theme-picker/) lets people choose a preset from one grid of swatches, and can end it with a Random toggle. It reports the chosen theme ID, and Random turning on or off, and changes nothing outside itself, so the application sets `data-muxui-theme` to that ID. When Random turns on, the application rolls a preset and passes it back as the picker's value. Its swatches carry each preset's own colours for the color scheme in force, so the picker needs neither `themes.css` nor a theme scope. The component's generated reference lists its props, defaults, and events.

## Custom compiled themes

A theme authored in Scale can ship the way the presets do: one generated stylesheet that paints the theme on any element carrying its `data-muxui-theme` attribute, in light and dark, with standard and more contrast.

1. Author the theme in Scale and save its `muxui-theme-authoring-v1` document, for example `theme.json` with the id `muxui:theme:example-moss`. The document must allow both colour schemes and both contrasts, since the stylesheet has a block for each; one restricted to a single scheme, contrast or density is refused.
2. In a checkout of Mux UI at the version you install, compile it:

   ```sh
   pnpm --filter @muxui/tokens theme:css path/to/theme.json --out path/to/theme.css
   ```

   Paths are relative to where you run pnpm. Without `--out` the stylesheet goes to stdout; run `pnpm --silent` then, so pnpm's script banner stays out of the file. `--scope` takes `:root` or a class selector instead of the attribute, one class or several (`.brand.wide`); whichever you use must match the element that carries `data-muxui-contrast`, because each block tests it on the scope element itself. A scope without its own `data-muxui-color-scheme` follows the scheme around it, as a preset does. The compiler's contrast warnings go to stderr. A document on another token contract version is refused, not migrated.
3. Load the file after Mux UI's stylesheet. Its rules sit in `muxui.tokens`, like `themes.css`.

   ```css
   @import '@muxui/react/styles.css';
   @import './theme.css';
   ```

4. Set `data-muxui-theme="example-moss"` on the document root, the element that carries `data-muxui-color-scheme` and `data-muxui-contrast`.

The file declares every colour the document's Scale inputs assign, every token the document changes from the default theme in any of the four states (a radius, a weight), and every token that reads one of those, with values resolved. Everything else comes from the base theme: those tokens are inherited, not declared. So give an element one theme only. With `--scope :root` or a class on an element that `themes.css` or a second custom file also matches, the tokens this file leaves alone come from the other theme. The command compiles the document in every combination of its modes and refuses a token whose value changes with motion, density or the responsive attribute where these blocks would freeze it, or where a mode block of `styles.css` would declare another value. For a token the document does not set itself, the refusal also names the tokens it set that it reads. A document that repeats the default's own recipe, a fluid one included, compiles unchanged.

A theme may set its own line height or font size for any size, `semantic.typography.<role>-<size>-line-height` or `-font-size`, or a utility one such as `body-line-height` or `small-size`, in px. Every theme typography length is written in rem (px / 16), as the default's are, in the four blocks and in a preview compiled through the authoring tools, so it follows the root font size: the px you write is read at the default 16px root. A length you give in rem stays as given. Where the default scales under responsive sizes (the line heights from 16/24 up and the text sizes), the file adds a responsive block that scales the theme's value the same way. It applies on the theme element when that element or an ancestor carries `data-muxui-responsive`, and on every element with `data-muxui-responsive` inside it. Like the fixed values, it carries into a nested theme that does not set the token, such as a preset; a nested custom theme that sets it keeps its own. A responsive preview compiled through the authoring tools shows the same values.

- A line height keeps its ratio to its text size, as Mux's does, and rounds to the nearest 4px. At the default 16px root, a 28px Text/M line is 1.75rem, 28px at full width and 24px on a phone, where the text is 14px. A value off the 4px grid also lands on the grid at full width.
- A font size takes the default's clamp with each length scaled by the theme's size over the default's. An 18px Text/M stays 18/16 of Mux's Text/M at every width.

Still refused: a recipe of your own on one of these tokens (`fluid`, `formula` or `mix`) that is not the default's, and a change to a token outside typography that responsive sizes, motion or density change, such as control padding.

Regenerate the file on every Mux UI upgrade: the token source and the compiler change with it. Its header shows when the file is stale or was edited:

```css
/* @generated-from: muxui:theme:example-moss
 * @generated-content-sha256: sha256:<digest of everything after this line>
 * token-contract: <token contract version>
 * token-source-sha256: <hash of the token source>
 * document-sha256: <hash of theme.json>
 * muxui-commit: <Mux UI commit>
 * Do not edit: regenerate from the document on every Mux UI upgrade.
 */
```

- `@generated-content-sha256` is the sha256 of the file's UTF-8 bytes after the newline that ends that line, through the final newline: the rest of the header and the CSS. A hand edit anywhere below it no longer matches. The file uses LF line endings, so a tool that rewrites them (git's `autocrlf`) makes it read as edited.
- `token-source-sha256` must equal `tokenSource.sha256` in the installed `@muxui/react/compatibility`. When it differs, the file was compiled against another token source.
- `document-sha256` is the sha256 of the document file's bytes, so it changes when the document does.
- `muxui-commit` is the commit the compiler ran from, with `+dirty` when tracked files differed from it, or `unknown` outside a git checkout of Mux UI. Only a clean commit identifies the compiler; compare it with the release tag of the Mux UI version you install.

## Cascade layers

`@muxui/react/styles.css`, `@muxui/react/themes.css`, and `@muxui/react/themes-apca.css` put every rule in the cascade layers `muxui.tokens`, `muxui.components`, and `muxui.utilities`, in that order. Tokens and theme presets sit in `muxui.tokens`, component styles in `muxui.components`, and `muxui.utilities` is declared and empty.

For ordinary declarations, CSS outside any layer beats Mux UI, whatever its specificity, so your own unlayered rules override a component without `!important`. A rule in a layer ranked after `muxui.components` beats it too, and `muxui.utilities` is the place in Mux UI's own order for rules of yours that should outrank component defaults. To restyle by token, assign the `--muxui-semantic-*` and `--muxui-component-*` variables a component's styles read on a theme scope element, not on one rendered component. Declare your layer order once, before importing Mux UI, so a reset or framework sits below it and your layers sit above:

```css
@layer reset, muxui.tokens, muxui.components, muxui.utilities, app;
@import '@muxui/react/styles.css';
@import '@muxui/react/themes.css';
```

`!important` reverses the layer order, and it works per property. Where Mux UI declares a property `!important` (forced colors and reduced motion), that declaration stays in its layer and beats a competing declaration of the same property, normal or `!important`, in a later layer or in your unlayered CSS. An `!important` declaration in a layer you rank before Mux UI's layers, or in a `style` attribute, can win over it. It protects only the properties it names: where forced colors work through a component's own custom properties, a direct unlayered `background` declaration of yours is not blocked.

## Semantic roles

Use the generated Mux UI roles for content, surfaces, borders, actions, focus, typography, and motion. Component styles consume the roles exposed by the generated stylesheet. Consumers should not copy resolved color values into application CSS. Prefer semantic typography family roles such as `semantic.typography.text-font-family` and `semantic.typography.label-font-family`; raw reference family aliases are implementation details.

Scale's private Typography role matrix is an authoring projection over these
semantic roles. It derives the eight roles and seven metric groups from the
canonical source, and stores Weight, Leading, and Tracking changes as explicit
typed overrides. Expressive content keeps its own family but shares the body/
text metric tokens, so its linked values update with the text group and do not
create expressive metric token IDs.

## Surfaces

The default theme's opaque `semantic.surface.*` roles are plain aliases of neutral steps: `background` is `neutral-5`, `canvas` is `neutral-10`, `strong` is `neutral-90`, and so on. The others are translucent layers of a neutral step over transparency, so they tint the surface behind them. `hover` and `pressed` are the mid neutral, `neutral-50` (hover 16% in light and 12% in dark, pressed 30% and 76%). `raised`, `subtle` and `track` are `neutral-30` at the strength that lands on their former step over the page colour: raised 12.6% in light and 4.7% in dark (`neutral-10`), subtle 21.1% and 14.4% (`neutral-12`), and track 65.2% in light (reference `neutral-22`) and, in dark, `neutral-60` at 79.9% (reference `neutral-60`), the track at least as far from the page as the solid step was, also with its colour rounded to whole bytes. `faint` is raised at 50% over transparency, so it is raised's tint at half raised's strength: `neutral-30` at 6.3% in light and 2.35% in dark. On the page raised, subtle and track look as the solid steps did; on canvas, inside a subtle panel or on a strong surface they read a step further. In dark, a strong surface is light and a raised or subtle tint darkens it, so `content-on-strong` text on such a tint reaches only about 3:1: use it there for large text and UI, not body text. A theme that swaps only the neutral colours in raw CSS keeps its opaque surfaces exactly, with no surface variables to declare. Each layer follows its swapped step at the default strength, so hover and pressed keep their recipe, and raised, subtle and track land near the swapped steps they stand for rather than on them; compile the theme through the authoring tools to fit them.

A floating panel, such as a popup, menu or dialog, or a pinned element, must never show what is under it, so it paints `surface.raised-opaque`, the colour raised paints on the page colour:

```css
background-color: var(--muxui-semantic-surface-raised-opaque);
```

Use `raised` for a fill that sits on a surface and may tint it, such as a card, a field or a code block. Use `raised-opaque` for anything that covers other content: a popup, a dialog, a toast, a pinned header or column, a loading placeholder that stands in for a popup, or a badge over an avatar. `raised-opaque` is always derived from `raised`: where raised is a tint, it is the same tint at the same strength over `surface.background`; where raised is its solid step, it is that step. A theme that changes raised, its neutrals or the page colour moves it too, and an authoring document cannot override it on its own (`MUXUI_THEME_DERIVED_TOKEN`); override `raised` instead. In raw CSS the generated value reads the neutral and the page colour, not raised, so CSS that overrides `--muxui-semantic-surface-raised` always sets `--muxui-semantic-surface-raised-opaque` beside it, at any scope including the root. Raw CSS that redeclares the page colour or a neutral on a nested scope redeclares `--muxui-semantic-surface-raised-opaque` there too, since a variable's `var()` references resolve where it is declared. It is opaque wherever the page colour is; on a translucent page colour it carries that translucency. The Autocomplete list paints it over `surface.background`, so a theme that overrides only `overlay.background` no longer shows that colour under the list. Another translucent surface, such as hover over a pinned element, layers over it: `background: linear-gradient(var(--muxui-semantic-surface-hover), var(--muxui-semantic-surface-hover)) var(--muxui-semantic-surface-raised-opaque)`.

`faint` is quieter than `raised`: half its tint, so it lands halfway between the page colour and raised, and like raised it tints whatever it sits on. Use it for a panel or region that should sit more quietly than raised, such as a secondary pane beside a raised one or a grouped area that needs only a hint of separation. It is not for anything that covers other content, and no Mux UI component paints it yet. Its default is `raised` itself at 50% over transparency, `color-mix(in srgb, var(--muxui-semantic-surface-raised) 50%, transparent)`, which keeps raised's colour at half its alpha whether raised is a tint, its solid step or a colour a theme gives it. Every theme, preset and compiled stylesheet declares it that way, so it follows the raised of its own scope. In raw CSS, faint reads `--muxui-semantic-surface-raised` where faint is declared: on `:root`, on every `data-muxui-color-scheme` scope and on every preset's `data-muxui-theme` scope. CSS that overrides raised on one of those elements moves faint with it. CSS that overrides raised on any other element redeclares faint beside it, as `--muxui-semantic-surface-faint: color-mix(in srgb, var(--muxui-semantic-surface-raised) 50%, transparent)`, since a variable's `var()` references resolve where it is declared.

The same holds for a scheme or theme scope. An element with `data-muxui-color-scheme` or `data-muxui-theme` whose region should read as that scheme's page must paint `surface-background` itself. Otherwise raised, faint, subtle and track inside it tint whatever is behind it, such as a page of the other scheme.

Presets and themes compiled through the authoring tools, Scale or not, keep the `neutral-50` layers for `hover` and `pressed`, and compose `canvas`, `disabled` and `emphasis` from the page colour with a neutral tint mixed over it:

```css
--muxui-semantic-surface-canvas: color-mix(in srgb, var(--muxui-semantic-color-neutral-30) 13.6%, var(--muxui-semantic-surface-background));
```

The tint is the theme's own neutral-50, neutral-90, neutral-100 or neutral-30 step (the lighter neutral-30 lets a tinted ramp keep its colour at the light end), and its strength is fitted to the theme's own palette per colour scheme, so each surface, composed as the browser composes it, stays within 2 of 255 per channel of the neutral step it stands for (`theme.scale.surfaces` lists those steps). The result is opaque, so a surface hides what is under it and its contrast with text is one known value. Where no tint gets that close, or the page colour or tint is translucent, the surface keeps its plain alias.

`raised`, `subtle` and `track` take the same fit, as the same tint at the same strength over transparency, so on the page colour they paint what the opaque mix would. The tint is one of those steps or the layer's own (`neutral-60` for the dark track), at no more than 90%, wherever it lands nearest. A layer stays a tint only within 12 of 255 of its step's colour; otherwise it is solid, exactly its step. Most land within 2 of 255, and every preset keeps raised and subtle as tints, with monochrome presets in dark up to 4 off for `subtle`. A track also keeps at least its step's contrast against the page colour (`theme.scale.surfaces.layers` marks it `contrastFloor`) in three ways of painting it, which are the guarantee: the exact mix, that mix rounded to whole bytes, and its colour with the strength as an alpha byte, rounded the same way. Where the nearest tint falls short, it takes the nearest one that reaches it, which moves most tracks by a step or less. Where a theme's neutrals are saturated, only a grey far from the track's colour reaches that contrast, so its dark track stays solid. Over a translucent page colour, or one no neutral tint reaches, the layers are solid steps too. A layer whose step is lighter than a light page, or darker than a dark one, is always its solid step, since no tint over the page can reach it. Changing a neutral step re-fits all three layers, possibly with a different tint, `raised-opaque` follows raised's fit (`theme.scale.surfaces.layers` names it as raised's `opaque` token), and `faint` follows raised as it is. A document that leaves the page colour, tints and those steps as the default's keeps the plain aliases and layers too.

To set a surface yourself, give its token a hex `value` in an authoring document's `overrides`, or a `value` with a `mix`. Your value wins over the generated one. Overriding `raised` moves `raised-opaque` with it: a tint over transparency becomes the same tint over the page colour, an opaque colour is used as it is, and a translucent hex is composited onto the page colour. It moves `faint` too, which stays raised at 50% over transparency: raised's colour at half its alpha. A document may also override `faint` on its own, like any theme token. Overrides cannot alias another token: a `mix` at weight `1` paints that token alone.

```json
"semantic.surface.canvas": {
  "type": "color", "unit": "hex", "value": "#f2f1f0",
  "mix": { "space": "srgb", "token": "semantic.color.neutral-50", "color": "semantic.surface.background", "weight": 0.08 }
}
```

## Responsive dimensions

Responsive dimension recipes are opt-in. Add `data-muxui-responsive` to a theme scope after importing `@muxui/react/styles.css` to activate viewport-based values. The default root values remain static.

## Fonts

The generated theme uses Inter for display and body text, Playfair Display for expressive text, and Roboto Mono for code. The package includes the font assets and their licenses with the local candidate.
