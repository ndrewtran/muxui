<!-- @generated-from: packages/react/src/generate.mjs -->
<!-- @generated-content-sha256: sha256:60038552c9400fe065d7b96f789d6f20e0f5fdc41f16ed1dee41221e12ed042e -->
# @muxui/react

The standalone Mux UI renderer for React.

- It exports the Mux UI-owned component families, from the root entry and isolated subpaths.
- React Aria Components is an internal replaceable substrate, pinned exactly.
- MuxUI owns the public APIs, tokens, selectors, styling, accessibility behavior, lifecycle, and prop names.

## Support

Release candidates ship on the `next` dist-tag of the npm registry; non-rc
releases ship on `latest`. The package contains only the standalone
`web.react` renderer and its internal runtime dependencies. Every Mux UI
component export is experimental; no stable, secondary-renderer, or
cross-platform support is claimed. No assistive-technology support is claimed:
automated accessibility, keyboard, and focus checks run, and manual and
screen-reader testing has not been done (`generated/release.json` lists what
is unverified).

## Install

Install the prerelease from the `next` dist-tag on npm:

```sh
pnpm add @muxui/react@next
```

It requires Node.js `>=24.19.0 <27`, React `>=19.2.0 <20`, and React DOM `>=19.2.0 <20`. `latest` is a release channel, not a stable or support claim.

## Usage

Import the generated MuxUI styles once, then use the React exports:

```tsx
import '@muxui/react/styles.css';
import { Button } from '@muxui/react';

export function Example() {
  return <Button onActivate={() => {}}>Save</Button>;
}
```

The renderer owns the MuxUI selectors, tokens, accessibility behavior, lifecycle, and public prop names. React Aria Components is an internal implementation substrate; this package does not transfer its APIs or styling boundary.

Responsive dimension recipes are opt-in. Add `data-muxui-responsive` to a theme scope after importing `styles.css` to activate the canonical viewport-based values for that scope; the default `:root` values remain static.

`styles.css` loads the bundled Inter and Roboto Mono faces from `assets/fonts` as woff2 slices by script and falls back to a face's complete TTF only for a character no slice holds, so a page of Latin text fetches the 106 kB Latin slice of upright Inter instead of its 877 kB TTF. Playfair Display loads as its complete TTFs.

## Locale, labels and routing

`MuxProvider` sets the application-wide context components read. Its `locale` prop is the language tag components format numbers and dates in and take their text direction from. Pass the locale the server detected, on the server and the client, so the markup hydrates unchanged; without one, components render `en-US` on the server and switch to the browser's language after hydration. Its optional `navigate` (and `useHref`) props hand the `href` of a `Link` or a breadcrumb to a client-side router instead of a page load. The provider renders no element; the page still owns `<html lang dir>`.

```tsx
import { MuxProvider } from '@muxui/react';

export function Root({ locale, children }: { locale: string; children: React.ReactNode }) {
  return <MuxProvider locale={locale}>{children}</MuxProvider>;
}
```

Its `labels` prop replaces the strings components write on their own: accessible names such as Dialog's close button, visible text such as ColorModePicker's options, and live-region announcements. Pass any subset of `MuxLabels`. A key left out, or given as a blank string, keeps the enclosing provider's string, or the English one in `MUXUI_DEFAULT_LABELS`, and a nested provider overrides only the keys it sets. A string that embeds a value, such as a count, is a function of it, and it builds the whole phrase, punctuation included. A label prop on one instance, such as Banner's `dismissLabel`, still wins. The package ships English strings only. Theme preset names and TextEditor font names are not labels and stay as written, and Markdown reads no labels: pass its `invalidFallback`.

- Place `MuxProvider` above `ToastProvider`: toasts read the labels where `ToastProvider` sits.
- Define `labels` once, outside the component or in `useMemo`. A new object on each render re-renders every component that reads labels.
- Pass the same `labels` on the server and the client, as with `locale`, so the markup hydrates unchanged.
- A function cannot cross from a Server Component to a Client Component, so build a table with function labels in client code.

```tsx
'use client';
import { MuxProvider, ToastProvider } from '@muxui/react';
import type { MuxLabels } from '@muxui/react';

const german: Partial<MuxLabels> = {
  dialogClose: 'Dialog schließen',
  calendarNextMonth: 'Nächster Monat',
  calendarPreviousMonth: 'Vorheriger Monat',
  colorModeLight: 'Hell',
  colorModeDark: 'Dunkel',
  multiSelectSelectedCount: (count) => `${count} ausgewählt`,
};

export function Root({ children }: { children: React.ReactNode }) {
  return (
    <MuxProvider locale="de-DE" labels={german}>
      <ToastProvider>{children}</ToastProvider>
    </MuxProvider>
  );
}
```

## State attributes

Components mark their state with `data-muxui-state-<name>` attributes (`data-muxui-state-disabled`, `data-muxui-state-selected`, `data-muxui-state-focus-visible`, ...). Boolean states are presence-only, so select `[data-muxui-state-disabled]` and never compare its value; enumerated states carry theirs (`data-muxui-state-orientation="vertical"`). React Aria's unprefixed state names are not emitted, apart from the two below, and there is no alias.

Two attributes are React Aria's own and are not part of this contract. Date and time field segments keep `data-placeholder` beside `data-muxui-state-placeholder`, because React Aria reads it to decide which segment a press in the padding of the field focuses. The hidden form input inside DatePicker and DateRangePicker keeps `data-disabled`, which React Aria sets below anything Mux UI can wrap. No Mux UI style selects either one, and neither should be relied on.

## Class hooks

A component's root element carries `muxui-<family>` (`muxui-tabs`), and a documented part carries `muxui-<family>__<part>` (`muxui-tabs__list`, `muxui-select__popup`). Two roots differ: `Input.Root` renders the wrapper `muxui-input__root` around the control `muxui-input`, and `Menu.Root` renders the wrapper `muxui-menu__root` around the list `muxui-menu`. `AlertDialog.Root` is a provider and renders no element, and `Card.Button` is the card root as a native button, `button.muxui-card`.

Modifiers (`muxui-checkbox--sm`, `muxui-card--outlined`) and every class not named as a part are internal and can change without notice; select state through the `data-muxui-state-*` attributes above. Four classes are shared by the form families and are documented only under a scope, normally the family root (`.muxui-select .muxui-field-label`): `muxui-field-label`, `muxui-field-input`, `muxui-field-description` and `muxui-field-error`. Six parts have another scope. The CheckboxGroup and RadioGroup labels sit under `.muxui-checkbox-group__field` and `.muxui-radio-group__field`, the Switch description and error sit under `.muxui-switch-field`, and the DatePicker and DateRangePicker calendars sit in their popovers, as `.muxui-date-picker__popover .muxui-calendar` and `.muxui-date-range-picker__popover .muxui-calendar`.

Part classes were dash forms before (`muxui-tab-list` is now `muxui-tabs__list`) and there is no alias, so update selectors to the BEM name. Class names can change between versions, and the server and client markup of one page must come from the same installed version.

## Local tarball usage

To develop against an unpublished build, install the versioned local candidate from the package directory instead:

```sh
pnpm add ./muxui-react-0.1.0-alpha.0.tgz
```

## Cascade layers

Every rule in `styles.css`, `themes.css`, and `themes-apca.css` sits in one of the cascade layers `muxui.tokens`, `muxui.components`, and `muxui.utilities`, in that order. Tokens, theme presets, and direction rules are in `muxui.tokens`; component, field, collection, overlay, and supplemental styles are in `muxui.components`, which opens with the forced-colours block that points the text colour tokens at system colours, so it outranks every theme preset; `muxui.utilities` is declared and empty. Each file starts with the full order statement.

For ordinary declarations, CSS outside a layer beats CSS inside one, whatever its specificity, so your own unlayered rules override Mux UI without `!important` or a higher-specificity selector. A rule in a layer ranked after `muxui.components` beats it too, and `muxui.utilities` is the place in Mux UI's own order for rules of yours that should outrank component defaults. To restyle by token, assign the `--muxui-semantic-*` and `--muxui-component-*` variables a component's styles read on a theme scope element, not on one rendered component. Under forced colours Mux UI's text colour tokens (`--muxui-semantic-content-*` and the other text and label colours) resolve to system text colours, which a browser keeps as written on a background too, so never paint them as a fill behind text.

`!important` reverses the layer order, and it works per property. Where Mux UI declares a property `!important` (forced colors and reduced motion), that declaration beats a competing declaration of the same property, normal or `!important`, in a later layer or in your unlayered CSS. It can lose to an `!important` declaration in a layer you rank before Mux UI's layers, or in a `style` attribute. It protects only the properties it names: where forced colors work through a component's own custom properties, a direct unlayered `background` declaration of yours is not blocked.

To place a reset or framework below Mux UI, declare your layer order once, before importing the Mux UI stylesheets:

```css
@layer reset, muxui.tokens, muxui.components, muxui.utilities, app;
@import '@muxui/react/styles.css';
@import '@muxui/react/themes.css';
```

The first `@layer` statement that names a layer fixes its rank, so a later order statement in the Mux UI files cannot reorder yours.

## Optional preset themes

The optional `@muxui/react/themes` entry exports the 15 canonical Scale
preset records. Import `@muxui/react/themes.css` after `styles.css` when a
consumer needs a selectable preset palette:

```tsx
import '@muxui/react/styles.css';
import '@muxui/react/themes.css';
import { MUXUI_THEME_PRESETS } from '@muxui/react/themes';

export function ThemeScope({ children }: { children: React.ReactNode }) {
  return <div data-muxui-theme="standard-harbour" data-muxui-color-scheme="light">{children}</div>;
}
```

Theme and mode attributes belong on the same scope element. A preset scope
without its own `data-muxui-color-scheme` follows the nearest scheme around
it, light or dark. The preset CSS
recomputes the color dependency closure for light/dark and standard/more
contrast combinations while leaving spacing, typography, motion, and density
values in the base theme. An unknown ID matches no preset declarations; normal
base and inherited styles apply on that scope. Forced-colors component rules
retain their system-color priority.

The optional `@muxui/react/themes-apca.css` holds the same presets as
`themes.css`, with the same selectors, cascade layer, and rule order, so a page
imports one or the other after `styles.css`; when both load, the one imported
last wins wherever they differ. Only the way each shade's text color is chosen
differs: `themes.css` picks the light or dark endpoint text with the higher
WCAG 2 contrast ratio, and `themes-apca.css` picks the endpoint with the
higher APCA 0.0.98G-4g score (absolute Lc). Choose it when your own tooling
scores text with APCA. Each file only selects the endpoint with the higher score
under its method and does not promise a minimum score for every pair. The
`@muxui/react/themes` metadata is the same for both.

Component styles consume semantic roles from `catalog/tokens/default-theme.json`: gaps, content insets, outer spacing, viewport clearance, surfaces, borders, typography, shapes, and motion are independently themeable. Explicit per-mode palette painting uses non-inverting semantic palette aliases so dark styles are not inverted twice. Choose tokens by their documented meaning, not because their default values happen to match.

Structural CSS remains literal where it expresses geometry rather than a theme choice: zero/reset values, percentages and intrinsic sizing, border overlaps, visually hidden accessibility patterns, calendar grids, and text-segment alignment. The styling-token tests cover all authored component stylesheets; the browser check verifies gap/inset override isolation.

Supporting runtime exports: `ToastProvider` and `useToast` are available alongside `Toast` for managed notifications.
`useCommandPalette` is available alongside `CommandPalette` for command query, grouping, and execution.

| Export | Lifecycle | Module | Selector | Public props |
| --- | --- | --- | --- | --- |
| Activity | experimental | . | .muxui-activity | label, items, status, expanded, defaultExpanded, actions |
| AlertDialog | experimental | . | .muxui-alert-dialog | open, defaultOpen; trigger: disabled; close: disabled |
| Autocomplete | experimental | . | .muxui-autocomplete | label, description, errorMessage, value, defaultValue, disabled, size, readOnly, required, invalid, name, items, placeholder |
| Avatar | experimental | . | .muxui-avatar | size, colorKey |
| Badge | experimental | . | .muxui-badge | tone, variant, icon, label |
| Banner | experimental | . | .muxui-banner | placement, title, icon, tone, emphasis, customColor, align, actions, link, dismissible, dismissControl, dismissed, defaultDismissed, dismissLabel, label, alert, role |
| Breadcrumbs | experimental | . | .muxui-breadcrumbs | items |
| Button | experimental | . | .muxui-button | disabled, pending, showTextWhileLoading, variant, size, icon, trailingIcon, iconOnly |
| ButtonGroup | experimental | . | .muxui-button-group | orientation, attached, disabled, role |
| Calendar | experimental | . | .muxui-calendar | label, value, defaultValue, focusedValue, minValue, maxValue, unavailableDateMatcher, disabled, readOnly, required, invalid |
| Card | experimental | . | .muxui-card | variant, padding; button: variant, padding, selected, pending, disabled |
| Checkbox | experimental | . | .muxui-checkbox | checked, defaultChecked, disabled, size, indeterminate, name, required, value, invalid |
| CheckboxField | experimental | . | .muxui-checkbox-field | checked, defaultChecked, indeterminate, name, value, disabled, invalid, required, readOnly, size; button: disabled |
| CheckboxGroup | experimental | . | .muxui-checkbox-group | label, description, errorMessage, value, defaultValue, disabled, readOnly, required, invalid, name, orientation, size |
| CodeBlock | experimental | . | .muxui-code-block | mode, source, before, after, language, filename, lineNumbers, copyable, wrap |
| ColorArea | experimental | . | .muxui-color-area | label, value, defaultValue, disabled, readOnly |
| ColorField | experimental | . | .muxui-color-field | label, description, errorMessage, value, defaultValue, disabled, readOnly, required, invalid, size, name |
| ColorModePicker | experimental | . | .muxui-color-mode-picker | persist, mode, defaultMode, storageKey, disabled |
| ColorModeToggle | experimental | . | .muxui-color-mode-toggle | appearance, icons, variant, size, persist, mode, defaultMode, storageKey, disabled |
| ColorPicker | experimental | . | .muxui-color-picker | value, defaultValue, disabled, readOnly |
| ColorSlider | experimental | . | .muxui-color-slider | label, value, defaultValue, channel, colorSpace, disabled, readOnly, orientation |
| ColorSwatch | experimental | . | .muxui-color-swatch | color, secondaryColor, shape, colorName, disabled |
| ColorSwatchPicker | experimental | . | .muxui-color-swatch-picker | items, value, defaultValue, disabled, readOnly |
| ColorWheel | experimental | . | .muxui-color-wheel | value, defaultValue, outerRadius, innerRadius, disabled, readOnly |
| ComboBox | experimental | . | .muxui-combo-box | label, description, errorMessage, items, sections, value, defaultValue, selectedId, defaultSelectedId, disabled, size, readOnly, required, invalid, name, placeholder |
| CommandPalette | experimental | . | .muxui-command-palette | open, defaultOpen, size, closeOnSelect; trigger: disabled; backdrop: dismissable, scrim; popup: translucent; close: disabled; content: autoFocusFirst; search-field: variant; clear-button: disabled; item: id, title, description, textValue, href, target, disabled, closeOnSelect; shortcut: keys |
| DataDiff | experimental | . | .muxui-data-diff | label, description, columns, rows, selectedIds, defaultSelectedIds, pending, disabled, applyLabel, emptyMessage |
| DateField | experimental | . | .muxui-date-field | label, description, errorMessage, value, defaultValue, minValue, maxValue, unavailableDateMatcher, disabled, size, readOnly, required, invalid, name |
| DatePicker | experimental | . | .muxui-date-picker | label, description, errorMessage, value, defaultValue, minValue, maxValue, unavailableDateMatcher, open, defaultOpen, disabled, size, readOnly, required, invalid, name |
| DateRangePicker | experimental | . | .muxui-date-range-picker | label, description, errorMessage, value, defaultValue, minValue, maxValue, unavailableDateMatcher, open, defaultOpen, disabled, size, readOnly, required, invalid, startName, endName |
| Dialog | experimental | . | .muxui-dialog | title, description, actions, open, defaultOpen, dismissable, presentation, trigger, backdropClassName, panelClassName, titleClassName, descriptionClassName, contentClassName, actionsClassName, closeClassName |
| Disclosure | experimental | . | .muxui-disclosure | title, expanded, defaultExpanded, disabled, id |
| DisclosureGroup | experimental | . | .muxui-disclosure-group | expandedIds, defaultExpandedIds, multiple, disabled |
| DropZone | experimental | . | .muxui-drop-zone | disabled |
| FileTrigger | experimental | . | .muxui-file-trigger | acceptedFileTypes, allowsMultiple, acceptDirectory, defaultCamera, disabled |
| Form | experimental | . | .muxui-form | validationBehavior, validationErrors |
| GridList | experimental | . | .muxui-grid-list | items, selectedIds, defaultSelectedIds, disabled, selectionMode, layout, orientation; item: id, textValue, disabled |
| Group | experimental | . | .muxui-group | disabled, invalid, readOnly, role |
| HeaderNav | experimental | . | .muxui-header-nav | variant; logo: href; nav-button: current |
| IconButton | experimental | . | .muxui-icon-button | disabled, pending, variant, size |
| Image | experimental | . | .muxui-image | alt, fallbackSrc, fallbackSrcSet, radius, fit |
| Input | experimental | . | .muxui-input | value, defaultValue, disabled, invalid, required, readOnly, size |
| InputTags | experimental | . | .muxui-input-tags | tagPlacement, size, placeholder, value, defaultValue, allowDuplicates, maxTags, validate, label, description, errorMessage, disabled, invalid, required |
| Lightbox | experimental | . | .muxui-lightbox | items, renderContent, selectedKey, defaultSelectedKey, open, defaultOpen, loop, swipeNavigation |
| Link | experimental | . | .muxui-link | href, disabled, current, target, rel |
| ListBox | experimental | . | .muxui-list-box | items, selectedIds, defaultSelectedIds, disabled, selectionMode, disallowEmptySelection, layout, orientation, iconOnly; section: title; item: id, textValue, disabled, icon |
| Markdown | experimental | ./markdown | .muxui-markdown | source, baseUrl, invalidFallback |
| Menu | experimental | . | .muxui-menu | open, defaultOpen, disabled, shouldCloseOnSelect; trigger: disabled, pending, variant, size, icon, trailingIcon, iconOnly; popup: placement, offset, crossOffset, shouldFlip, containerPadding, modal; list: items, disabled, shouldCloseOnSelect, selectionMode, selectedIds; item: id, textValue, disabled, icon, variant, shouldCloseOnSelect; shortcut: keys; submenu: delay; section: title |
| Message | experimental | . | .muxui-message | sender, author, actions, sources, sourcesExpanded, defaultSourcesExpanded, followUps, streaming, streamingLabel |
| Meter | experimental | . | .muxui-meter | value, minValue, maxValue, label, formatOptions |
| MultiSelect | experimental | . | .muxui-multi-select | size, label, placeholder, description, errorMessage, disabled, required, invalid, supportingText, emptyStateTitle, emptyStateDescription, items, selectedKeys, defaultSelectedKeys, showSearch, showFooter, selectedCountFormatter; item: disabled, textValue |
| NumberField | experimental | . | .muxui-number-field | label, description, errorMessage, value, defaultValue, disabled, size, readOnly, required, invalid, minValue, maxValue, step, name, formatOptions |
| PaymentInput | experimental | . | .muxui-payment-input | value, defaultValue, disabled, invalid, required, readOnly, size; card-icon: cardType |
| Popover | experimental | . | .muxui-popover | trigger, open, defaultOpen, dismissable, placement, offset, crossOffset, shouldFlip, containerPadding, modal, colorScheme |
| PreviewTrigger | experimental | . | .muxui-preview-trigger | trigger, delay, closeDelay, open, defaultOpen, disabled, placement, offset, crossOffset, shouldFlip, containerPadding |
| ProgressBar | experimental | . | .muxui-progress-bar | value, minValue, maxValue, label |
| ProgressCircle | experimental | . | .muxui-progress-circle | value, minValue, maxValue, size, label |
| PromptComposer | experimental | . | .muxui-prompt-composer | inputLabel, value, defaultValue, inputProps, pending, disabled, error, sources, commands, attachments, accept, multiple, models, selectedModel, defaultSelectedModel |
| RadioField | experimental | . | .muxui-radio-field | value, disabled, invalid, required, size; button: disabled |
| RadioGroup | experimental | . | .muxui-radio-group | label, errorMessage, options, children, value, defaultValue, disabled, readOnly, required, invalid, orientation, size, name |
| RangeCalendar | experimental | . | .muxui-range-calendar | label, value, defaultValue, focusedValue, minValue, maxValue, unavailableDateMatcher, disabled, readOnly, required, invalid |
| Resizable | experimental | . | .muxui-resizable | sizes, defaultSizes, orientation, keyboardStep, keyboardLargeStep, precision, disabled, readOnly |
| SearchField | experimental | . | .muxui-search-field | label, description, errorMessage, value, defaultValue, disabled, size, readOnly, required, invalid, name, placeholder, inputProps |
| Select | experimental | . | .muxui-select | label, description, errorMessage, items, value, defaultValue, open, defaultOpen, disabled, size, readOnly, required, invalid, name, placeholder, children, selectedContent, trigger, placement, offset, crossOffset, shouldFlip, containerPadding, modal; trigger: disabled; popup: placement, offset, crossOffset, shouldFlip, containerPadding, modal; list: items; option: id, textValue, disabled, icon |
| SelectNative | experimental | . | .muxui-select-native | label, description, errorMessage, disabled, required, invalid, size |
| Separator | experimental | . | .muxui-separator | orientation |
| Sidebar | experimental | . | .muxui-sidebar | hideBorder, density; provider: collapsed, defaultCollapsed, shortcut, pictures; search: placeholder, value; nav-list: navLabel; section: label, collapsible, expanded, defaultExpanded; nav-item: href, icon, picture, badge, current, items, external, expanded, defaultExpanded, action, className; nav-tile: href, title, description, meta, picture, color, variant, current, external, className; nav-button: icon, label, current; account-card: name, email, avatarSrc, avatarAlt, status; account-menu: items; mobile-trigger: logo; feature-card: title, description, dismissLabel |
| Skeleton | experimental | . | .muxui-skeleton | label; line: width; circle: size; block: width, height, aspectRatio |
| Slider | experimental | . | .muxui-slider | label, value, defaultValue, min, max, step, disabled, readOnly, orientation, name |
| Switch | experimental | . | .muxui-switch | label, description, errorMessage, selected, defaultSelected, disabled, size, readOnly, required, invalid, name, value |
| SwitchField | experimental | . | .muxui-switch-field | checked, defaultChecked, name, value, disabled, invalid, required, readOnly, size; button: disabled |
| Table | experimental | . | .muxui-table | columns, rows, selectedIds, defaultSelectedIds, sortDescriptor, disabled, selectionMode |
| TabNav | experimental | . | .muxui-tab-nav | items, value, variant, size, orientation |
| Tabs | experimental | . | .muxui-tabs | items, value, defaultValue, disabled, orientation, keyboardActivation, size, variant |
| TagGroup | experimental | . | .muxui-tag-group | label, items, variant, color, selectionMode, selectedKeys, defaultSelectedKeys, disabled |
| TagSelect | experimental | . | .muxui-tag-select | size, label, placeholder, description, errorMessage, disabled, required, invalid, items, selectedKeys, defaultSelectedKeys, getItemLabel; item: disabled, textValue |
| Text | experimental | . | .muxui-text | variant, size, color, as, truncate |
| TextArea | experimental | . | .muxui-text-area | value, defaultValue, disabled, invalid, required, readOnly, size |
| TextEditor | experimental | ./text-editor | .muxui-text-editor | value, defaultValue, label, description, errorMessage, disabled, readOnly, required, invalid, placeholder, limit, toolbar, floating, bubbleMenu, selectionActions, selectionInstruction, autoFocus, minRows, maxRows, preset, markdown |
| TextField | experimental | . | .muxui-text-field | label, description, errorMessage, value, defaultValue, disabled, size, readOnly, required, invalid, name, placeholder, type, inputProps |
| ThemePicker | experimental | . | .muxui-theme-picker | value, defaultValue, random, defaultRandom, disabled |
| TimeField | experimental | . | .muxui-time-field | label, description, errorMessage, value, defaultValue, minValue, maxValue, disabled, size, readOnly, required, invalid, name |
| Toast | experimental | . | .muxui-toast | message, title, variant, duration |
| ToggleButton | experimental | . | .muxui-toggle-button | selected, defaultSelected, disabled, size, variant, preventFocusOnPress |
| ToggleButtonGroup | experimental | . | .muxui-toggle-button-group | selectedIds, defaultSelectedIds, selectionMode, disabled, orientation, disallowEmptySelection, size |
| TokenField | experimental | . | .muxui-token-field | label, value, defaultValue, disabled, readOnly, name, placeholder |
| Toolbar | experimental | . | .muxui-toolbar | orientation, variant |
| Tooltip | experimental | . | .muxui-tooltip | content, trigger, delay, closeDelay, placement, offset, crossOffset, shouldFlip, containerPadding, open, defaultOpen, disabled |
| Tree | experimental | . | .muxui-tree | items, selectedIds, defaultSelectedIds, expandedIds, defaultExpandedIds, disabled, selectionMode, expansionTrigger |
| Virtualizer | experimental | . | .muxui-virtualizer | layout, items, height, itemHeight, overscan, disabled, children, minItemWidth, maxItemWidth, estimatedItemHeight, maxColumns |

## Composition and native input contracts

These contracts are projected from the component bindings in the canonical catalog.

### Menu

- Existing Menu items render a named action list, and the standalone Menu takes the props of Menu.List. Menu.Root, Trigger, Popup, List, Item, Submenu, Section, Header, and Separator compose a triggered or nested menu without upstream imports.
- Menu.Root supports open, defaultOpen, and onOpenChange. Root disabled state disables its trigger and all items; a child disabled=false cannot enable a disabled ancestor.
- Menu.Trigger renders as a Button and takes its variant, size, and pending; left unset, a text trigger is neutral. With iconOnly set to true it renders as an IconButton: its children are the icon, it is square at every size and ghost unless given a variant, and it requires a non-empty aria-label or aria-labelledby. With iconOnly="narrow" or "square" it renders Button's icon-only form: it requires icon and label children and needs no aria-label; it is a square of IconButton's size, always for square and on a viewport 30rem wide or narrower for narrow, which shows the icon and label on a wide page. It keeps its variant, neutral unless given one, and is named by its label at every width unless an aria-label gives a fuller name, with no tooltip. iconOnly takes true, "narrow" or "square"; leave it out for a text trigger, which may also lead with an icon. trailingIcon adds a decorative icon after the label, such as a chevron, which the square hides. A pending trigger stays focusable and does not open the menu.
- The app chooses square at render time, so on a server-rendered page iconOnly={narrow ? 'square' : undefined} first paints the text trigger and squares after hydration. CSS decides narrow, so it is right from the first paint. For another width, render two Menus, one per trigger form, since a Menu.Root takes one trigger, and let the app's media or container query keep one visible and in the accessibility tree, for example with display: none.
- Arrow keys and typeahead navigate enabled items. Submenus open after the configured hover delay or the direction-aware forward arrow; the backward arrow returns to the parent item. Escape or selection closes the menu and restores trigger focus.
- Tab or Shift+Tab closes the menu and any open submenu and moves focus on from the trigger by the browser's own tab order.
- Without a Menu.Trigger, Tab or Shift+Tab moves focus on from the control that opened the menu, else from the popup's anchor.
- A Menu.Trigger inside a Toolbar sends Tab or Shift+Tab out of the Toolbar, as Tab from the closed trigger does.
- Menu.Submenu accepts exactly a Menu.Item trigger and a Menu.Popup as its two children. It has no DOM host, className, or ref. Mux draws a decorative chevron at the end of its item, after any shortcut, pointing where the submenu opens and mirrored right to left; style the item further using .muxui-menu__item[data-muxui-state-has-submenu] and [data-muxui-state-open].
- Items require stable string IDs. Supply textValue for rich content. A per-item onAction runs before list and root onAction/onSelect. Data-backed actions preserve normalized item metadata; compound actions return identity fields id, key, and value.
- Menu.List and the standalone Menu take selectionMode, selectedIds, and onSelectionChange together for checkable items; the types require all three once selectionMode is set. The application owns the checked ids, a list of strings, so they persist while the popup is closed. single makes radio items, one checked at a time, and pressing the checked item keeps it checked; its selectedIds takes at most one distinct id, and several throw. multiple makes checkbox items that toggle. An item is checked only when it is activated, by a click, Shift+click, Enter, or Space; Shift with the arrow keys, Home, End, Page Up, or Page Down only moves focus, and Cmd or Ctrl+A checks nothing. Left unset, the items are plain action items.
- A checkable item exposes aria-checked and leads with a check mark slot that shows the mark only while it is checked, so labels stay aligned. A submenu's item in a checkable list keeps the slot, is never checked, has no aria-checked, and its id is never reported. Checked state is separate from aria-current, which an item still forwards.
- Checking an item calls onSelectionChange, then the item's and the list's onAction and the root's onAction and onSelect; pressing the checked item of a single list calls only the action callbacks. Without a shouldCloseOnSelect on the list or the root, a plain list closes when an item is chosen, and a checkable list follows the menu pattern: a pointer press closes a single list and keeps a multiple list open, Enter closes either, and Space keeps either open. A shouldCloseOnSelect on the item, the list, or the root wins.
- Menu.Item takes icon, a decorative icon before its label, in a .muxui-menu__item-icon span hidden from assistive technology; in a checkable list it follows the check mark slot, so labels stay aligned. The item's name and typeahead come from its label alone. Only an item given an icon draws its box, which is the item's line height square, and the glyph takes --muxui-item-icon-size, 16px by default. The icon rests in the secondary content colour, takes the item's colour when the item is focused or disabled, so a disabled item fades once, and in forced colours draws in the item's system colour.
- Menu.Item takes variant="danger" for an item that destroys or removes something, and so does an item of a list's items data. It renders data-muxui-variant="danger" on the item, whose label and icon take --muxui-component-menu-danger-foreground in every state, as the danger-ghost Button's label does; a disabled danger item fades as any disabled item and stays in that colour. While a danger item is hovered or focused, the focus layer is a 10% tint of the danger background, and a 15% tint while it is pressed. In forced colours a danger item draws as any item. Left unset, an item is a plain one.
- Menu.Shortcut shows key caps at the end of an item, one kbd per entry of keys, or its children when keys is empty or absent, and is hidden from assistive technology. Give the item its real shortcut with aria-keyshortcuts.
- Menu.Popup accepts placement, offset, crossOffset, shouldFlip, containerPadding, anchorRef, and modal. Placement uses top, bottom, start, end, or a logical alignment such as bottom-start or end-top. Geometry numbers must be finite, containerPadding and delay must be nonnegative. Without a placement, a top-level popup opens at bottom-start and a popup inside a Menu.Submenu opens beside its item at end-top.
- For context coordinates, position a consumer-owned element at the desired point and pass its element ref as anchorRef while controlling Menu.Root open. modal=false allows outside content to remain accessible.
- Mux selectors are .muxui-menu__root, .muxui-menu__trigger, .muxui-menu__popup, .muxui-menu__list, .muxui-menu__item, .muxui-menu__item-indicator, .muxui-menu__item-check, .muxui-menu__item-icon, .muxui-menu__item-chevron, .muxui-menu__shortcut, .muxui-menu__shortcut-key, .muxui-menu__section, .muxui-menu__header, and .muxui-menu__separator. A danger item carries data-muxui-variant="danger". Item states use data-muxui-state-disabled, data-muxui-state-focused, data-muxui-state-focus-visible, data-muxui-state-selected, data-muxui-state-has-submenu, and data-muxui-state-open. Root uses data-muxui-state-open and data-muxui-state-disabled. The trigger also carries Button's classes and data-muxui-variant and data-muxui-size, an icon-only trigger IconButton's, and a narrow or square trigger Button's data-muxui-icon-only and its icon, text and trailing icon parts.
- Trigger refs target native buttons and preserve native handlers, as Button's do; the trigger takes onActivate in place of onClick. A caller's preventDefault on pointerdown does not stop the menu opening, while one on keydown does; Select.Trigger honours both. Root, Popup, List, and Item refs target divs; Section and Header refs target section/header elements; Separator refs target an hr; Shortcut refs target a span.
- With a fine pointer wider than a phone, rows are 32px and an item's text, and a section header, start where an md field's text does; a touch or phone-width screen keeps 36px rows.

Public parts: `root`, `trigger`, `popup`, `list`, `item`, `item-indicator`, `item-icon`, `shortcut`, `submenu`, `section`, `header`, `separator`.

### ListBox

- Existing items and controlled or uncontrolled string ID selections remain supported. ListBox.Root aliases ListBox; Section, Header, and Item compose static collections.
- Options come from items or from children: when both are supplied, children take precedence and items are not rendered.
- With selectionMode single, pressing the selected item again clears the selection, so a ListBox can end with nothing selected. With disallowEmptySelection an active selection cannot be cleared: the last selected item stays selected when pressed again, and Escape leaves it. The list may still start with nothing selected.
- A scrolling list opens with its first selected item, in list order, in view: it scrolls itself, never the page, once, when it is first shown with items. It does not scroll for a selection of all, for a list already scrolled by then, or when the selection changes later.
- Items require stable string IDs. Supply textValue for rich children so typeahead has an unambiguous text value. Sections are named by Header or title, or by aria-label when no visible header is present.
- layout=stack navigates along the orientation. layout=grid uses actual item positions for two-dimensional arrow navigation; consumer CSS or style determines the columns and dimensions. Orientation is vertical by default.
- iconOnly shows every item, from items or from children, as its icon alone, centred with no inline padding. The label is clipped, not removed, in a .muxui-list-box__item-label span, and section headers stay visible. Each item needs an icon and a label: one without either throws. The icon takes the item's colour at rest too. In a grid the tracks default to auto-fill at the md control size and stretch to fill the row; style.gridTemplateColumns overrides them. A horizontal grid keeps its one row, with columns no narrower than the md control size.
- Root disabled state disables every compound item and suppresses selection/action callbacks. A child disabled=false cannot re-enable an item under a disabled root.
- ListBox.Item takes icon, and an item record takes it too: a decorative icon before the label, in a .muxui-list-box__item-icon span hidden from assistive technology. The item's name and typeahead come from its label alone. Only an item given an icon draws its box, which is the item's line height square, and the glyph takes --muxui-item-icon-size, 16px by default. The icon rests in the secondary content colour and takes the item's colour when the item is hovered, selected or disabled, so a disabled item fades once. Like the label, it keeps its resting colour on an item that keyboard focus reaches without the pointer. In forced colours it draws in the item's system colour.
- Data-backed onAction returns the item record. Compound onAction returns identity fields id, key, and value; onSelectionChange always returns string IDs or all.
- Mux selectors are .muxui-list-box, .muxui-list-box__section, .muxui-list-box__header, .muxui-list-box__item, .muxui-list-box__item-icon, and .muxui-list-box__item-label. An iconOnly root carries data-muxui-icon-only. Root states include data-muxui-state-layout, data-muxui-state-orientation, data-muxui-state-disabled, and data-muxui-state-focus-visible; items expose data-muxui-state-selected, data-muxui-state-disabled, data-muxui-state-focused, and data-muxui-state-focus-visible.
- Root and Item refs target divs; Section and Header refs target section/header elements.

Public parts: `root`, `section`, `header`, `item`, `item-icon`, `item-label`.

### GridList

- Arrow keys move between items.
- Controlled and uncontrolled Core key selections are supported.
- With onAction set and selectionMode single or multiple, a click or Enter on an item runs the action while nothing is selected, and Space starts a selection. Once an item is selected, a click changes the selection instead of running the action, and Enter runs no action.
- GridList.Item composes static items with a stable string id; supply textValue for rich children so typeahead and the item name stay unambiguous. When children are present, items is ignored.
- Root disabled state disables every GridList.Item and suppresses selection and action callbacks. A child disabled=false cannot re-enable an item under a disabled root. Data-backed onAction returns the normalized item; compound onAction returns identity fields id, key, and value.
- In the default vertical stack, Up and Down arrows move between items and Left and Right arrows reach controls nested in the focused item. With layout=grid or orientation=horizontal, arrow keys move between items by their rendered positions, mirrored in right-to-left, and Tab and Shift+Tab move through the nested controls of the focused item. layout=grid lays items out in auto-fill columns of at least 10rem whose content wraps; orientation=horizontal scrolls along the inline axis. The default column tracks have no specificity, so a plain class or inline style on the GridList sets grid-template-columns whatever the stylesheet order.
- Nested links and buttons run only their own action and never change selection or run onAction.
- A nested Button or Link follows its GridList.Item, so a disabled item disables it. An explicit disabled prop on the Button or Link wins, so disabled={false} keeps it active.
- Mux selectors are .muxui-grid-list and .muxui-grid-list__item. Root states include data-muxui-state-layout, data-muxui-state-orientation, and data-muxui-state-focus-visible; items expose data-muxui-state-selected, data-muxui-state-disabled, data-muxui-state-hovered, data-muxui-state-focused, and data-muxui-state-focus-visible. Root and Item refs target divs.
- Inside a Virtualizer with layout=grid, a GridList must use layout=grid and the vertical orientation. It carries data-muxui-virtualized, mounts only the visible rows, renders each row inside positioned wrapper elements instead of as a direct child, and takes no padding because the layout spaces its items from the GridList CSS gap. Its own column-gap and row-gap set that spacing; see Virtualizer.

Public parts: `root`, `item`.

### Virtualizer

- Only a bounded visible window plus overscan is mounted.
- The focused item stays mounted wherever it is scrolled, so the mounted count can exceed the visible window plus overscan.
- The default stack layout's scroll extent is the item count times itemHeight, plus the viewport's padding, so scrolling to the end reaches the last row.
- The default stack layout is a list of the items passed, in rows placed itemHeight apart, and its rows cannot be selected.
- Stack layout renders items only. It does not virtualize children, a render function, or another collection such as Table or Tree.
- height and itemHeight are in pixels and must be finite numbers greater than 0, or Virtualizer throws a TypeError.
- overscan counts whole rows mounted above and below the window, and must be an integer of 0 or more.
- Virtualizer sets the viewport's block size from height and its overflow to auto, replacing any block size or overflow in style.
- Rows are not measured: content taller than itemHeight overflows its row and overlaps the next one.
- layout=grid wraps one GridList that has layout=grid and the vertical orientation: Virtualizer layout=grid around GridList layout=grid. The Virtualizer renders no element and takes no ref; the GridList is the scroll region and keeps its name, selection, keyboard, and nested-control behavior. Grid mode takes none of aria-label, aria-labelledby, items, height, itemHeight, disabled, onScroll, className, or style; set them on the GridList, and a prop passed to the Virtualizer throws a TypeError that names it. The stack layout likewise throws for minItemWidth, maxItemWidth, estimatedItemHeight, and maxColumns.
- Grid columns are clamp(floor(width / (minItemWidth + column gap)), 1, maxColumns) for the GridList inner width. maxColumns only caps the count, so a narrow container shows fewer columns, and a container narrower than minItemWidth shows one column that fits it. Grid defaults are minItemWidth 200, maxItemWidth unbounded so items stretch to fill their columns, estimatedItemHeight 200, maxColumns unbounded, and overscan 2. A maxItemWidth below the column width stops items growing and centers the grid, keeping the gap.
- Grid rows size to their measured content, so titles and nested actions are never clipped and items in a row share its height. estimatedItemHeight is a plain estimate for every row that has not mounted yet, the same whatever the item width, so it sets the scrollbar extent until rows are measured; each mounted row then takes its measured content height and is measured again when the width changes or its content grows. Content that shrinks without a width change or item update keeps the row height until the next one.
- Grid spacing is the CSS gap on the GridList: the layout content gap token by default, overridden with column-gap and row-gap in an inline style or in a class loaded after the Mux UI stylesheet. The resolved pixel gap is read on mount, when the GridList resizes, and on window resize, so fluid gap tokens work; a gap that is not a pixel length counts as 0. The gap separates items and also insets the first and last rows and columns from the GridList edges, so the GridList takes no padding.
- Grid overscan counts whole rows mounted above and below the viewport, and the focused item stays mounted wherever it is scrolled. Give the GridList a block size to make it a bounded scroller, or leave it unbounded so the page or an ancestor scrolls it. Arrow keys follow rendered positions, mirrored in right-to-left, and Home, End, PageUp, and PageDown reach items that are not mounted yet and bring the focused item fully into view.

Public parts: `root`, `viewport`, `item`.

### Select

- Named Select items, form submission, sizes, controlled or uncontrolled string values, and open state are supported.
- Interactive control sizes use the shared sm, md, and lg targets; md is the default.
- Select.Root, Label, Trigger, Value, Popup, List, Item, Description, and Error compose the same control.
- Supply label, aria-label, or aria-labelledby on the root, or include a nonempty Select.Label directly, in a fragment, or in native wrappers.
- Root label, description, and errorMessage props also render with compound children.
- The simple trigger prop accepts a native button element and preserves its native ref, attributes, and handlers.
- Select.Trigger also owns a native button.
- Use Select.Value inside a custom trigger to retain selected-value accessibility.
- selectedContent customizes the simple default trigger value.
- Select.Value children customize compound selected content; its default renders the selected item children.
- Item IDs and textValue are plain strings, and the underlying library's render props and state objects are not public.
- Select.Item takes icon, and an item record takes it too: a decorative icon before the label in the popup, in a .muxui-select__option-icon span hidden from assistive technology. The trigger's selected value never shows it, including Select.Value's default content, and the item's name and typeahead come from its label alone. Only an option given an icon draws its box, which is the option's line height square, and the glyph takes --muxui-item-icon-size: 16px, and 20px in a large Select's popup on a phone-width viewport or a touch screen. The icon rests in the secondary content colour, takes the option's colour when the option is focused, selected or disabled, so a disabled option fades once, and in forced colours draws in the option's system colour.
- Arrow keys open and navigate the list.
- Selection and Escape close the list and restore trigger focus.
- Root disabled state cannot be overridden by child disabled=false.
- readOnly preserves the value and suppresses onChange.
- Popup geometry uses finite offset and crossOffset, nonnegative finite containerPadding, and logical placement such as bottom-start or end-top.
- The placement defaults to bottom-start and the offset to 8px.
- Popup-specific props override root geometry.
- anchorRef positions the popup against a consumer-owned element, and modal=false keeps outside content accessible.
- Select class names are .muxui-select, .muxui-select__label, .muxui-select__trigger, .muxui-select__value, .muxui-select__popup, .muxui-select__list, .muxui-select__option, .muxui-select__option-icon, .muxui-select__description, and .muxui-select__error.
- Root states include data-muxui-state-open, data-muxui-state-disabled, data-muxui-state-read-only, and data-muxui-state-invalid.
- Options expose data-muxui-state-selected, data-muxui-state-disabled, data-muxui-state-focused, and data-muxui-state-focus-visible.
- Root, Popup, List, and Item refs target divs; Trigger targets a button; Label, Value, Description, and Error target spans.
- Error renders only while invalid.
- Named forms submit the selected item id, not item.value.
- errorMessage is shown only while the field is invalid, through the invalid prop or failed validation, and replaces the default message; it never makes the field invalid by itself.
- With a fine pointer wider than a phone, the list's rows are a size below the field's (32px for sm and md, 36px for lg), and an option's text starts under the field's text; a touch or phone-width screen keeps rows at the field's size.

Public parts: `root`, `label`, `trigger`, `value`, `popup`, `list`, `option`, `option-icon`, `description`, `error`.

### TextField

- Controlled and uncontrolled values are supported.
- Keyboard input preserves the native accessible interaction model.
- Standard native input attributes are applied to the input part.
- Interactive control sizes use the shared sm, md, and lg targets; md is the default.
- The forwarded ref resolves to the outer div; inputRef resolves to the native HTMLInputElement for focus and selection.
- inputProps accepts native input keyboard, paste, focus, blur, selection, composition, and styling props; its className merges with the Mux input class.
- Root id, value, defaultValue, onChange, name, type, accessible name, validation, disabled, readOnly, and required remain authoritative; inputProps cannot replace them. Root native input attributes take precedence when supplied.
- errorMessage renders only while the field is invalid, through the invalid prop or failed native, custom, or server validation, and replaces the built-in message.

Public parts: `root`, `label`, `input`, `description`, `error`.

### SearchField

- Controlled and uncontrolled values are supported.
- Keyboard input preserves the native accessible interaction model.
- Enter calls onSubmit with the current text, including an empty string.
- Escape on a field with text calls onChange with an empty string, then onClear.
- Escape on an empty field does nothing.
- The clear button does the same as Escape.
- A read-only field does not submit or clear from the keyboard.
- Enter and Escape do nothing while an input method composition is in progress.
- A native keydown handler in inputProps that calls preventDefault stops both shortcuts.
- The root has data-muxui-state-empty while the field is empty, and not while it holds text.
- Interactive control sizes use the shared sm, md, and lg targets; md is the default.
- The forwarded ref resolves to the outer div; inputRef resolves to the native HTMLInputElement for focus and selection.
- inputProps accepts native input keyboard, paste, focus, blur, selection, composition, and styling props.
- The className in inputProps merges with the Mux input class.
- inputProps cannot replace the root's id, value, defaultValue, onChange, name, type, accessible name, validation, disabled, readOnly, or required.
- Root native input attributes take precedence when supplied.
- errorMessage renders only while the field is invalid.
- A field is invalid through the invalid prop or failed native, custom, or server validation.
- errorMessage replaces the built-in message.

Public parts: `root`, `label`, `input`, `clear`, `description`, `error`.

### CommandPalette

- Search and collection navigation preserve React Aria keyboard semantics.
- Escape closes the palette. Inside SearchField, Escape first clears a non-empty query and closes the palette only once the query is empty.
- Phones have no Escape key and the browser's own search clear button is hidden, so add ClearButton to SearchField where touch input matters.
- closeOnSelect controls whether activating an item closes the palette.
- Trigger, Backdrop, Popup, Close, Input, ListBox, and Item throw outside Root, because they read its context; Root renders without any of them.
- Input is a native input. It takes value, defaultValue, onChange, and keyboard, paste, composition, and selection handlers.
- The ref on Input resolves to an HTMLInputElement for focus and cursor restoration.
- The application controls the query on Input and supplies the Item results to ListBox.
- Content keeps the application's filtering and ordering, and has no inputValue prop.
- The optional useCommandPalette hook manages reusable command data.
- Applications may compose loading content, Empty, Footer, and custom Item content.
- Empty is a polite, atomic status region (role status). Keep one Empty mounted and change its text, such as from loading text to the no-match message; with no text it takes no space.
- Enter during IME composition, or cancelled by Input onKeyDown, does not activate a command.
- Input defaults autoFocus to true when the palette opens.
- Collection takes items and a render function that returns an Item or Section element for each, and adds no element or class of its own.
- Shortcut displays key text, with each key in a kbd element, and registers no keyboard shortcut.
- Shortcut is aria-hidden by default.
- ItemAction shows its label and an Enter key cap only while its Item is focused, and hides that Item's ItemMeta meanwhile.
- The ItemAction label joins the focused option's accessible name; the key cap is hidden from assistive technology.
- Backdrop scrim left unset paints the modal scrim only on a phone-width viewport (30rem or narrower); scrim true paints it at every width and scrim false at none. A transparent Backdrop still covers the window, so an outside press dismisses.
- SearchField leads with a decorative search icon, as tall as the input's text, before its Input and ClearButton. That text is 16/24 on every screen and at every palette size, so iOS does not zoom it.
- On a phone-width viewport the Popup is a full-width panel from the top of the visible viewport: it pads the top and side safe areas, follows the visible viewport as an on-screen keyboard scrolls it, and ends above that viewport's foot.
- Popup translucent makes the popup a translucent, blurred surface.
- The --muxui-command-palette-min-height custom property, unset by default, sets the palette's least height, so it keeps its height as results arrive or give way to Empty. Set it through Popup's style or className, which reach the dialog inside the popup, or on any ancestor. The visual viewport height still caps it.
- Content autoFocusFirst focuses the first enabled item while the search input has focus: when the list mounts, each time the query changes, and as items arrive, leave or are disabled, until the arrow, Home, End, Page Up or Page Down keys move the focus to another item. The palette does not move the focus on hover; an application that does ends it the same way. Enter always activates the focused item.
- LoadMoreItem is a presentational div that loads nothing and tracks no scrolling, so the application owns pagination.
- Chips, Chip, and ChipRemove are structural: they change neither the query nor the results.
- The application keeps the chip data and handles removal.
- Description renders a visible paragraph and does not link itself to the Popup.
- Give Description an id and pass it to the Popup's aria-describedby to connect them.
- useCommandPalette accepts commands with string IDs and preserves extended application metadata.
- useCommandPalette returns query, setQuery, filteredCommands, groupedCommands, runCommand, and getItemProps.
- The hook supports query with onQueryChange, or defaultQuery.
- Default matching trims the query and uses locale-aware, case- and accent-insensitive substring matching across title, subtitle, group, and keywords.
- Default ranking prefers exact titles, title prefixes, title substrings, then secondary fields, and preserves input order for ties.
- Hook filter and sort callbacks override matching and ranking.
- filter:false and sort:false preserve externally supplied results and order, and sort:()=>0 also preserves order.
- groupBy and getGroupTitle customize grouping.
- By default, groups use command.group in first-seen order, with an empty title for ungrouped commands.
- runCommand accepts a command or its string ID, and ignores disabled or missing commands.
- runCommand awaits command.action, then the hook onAction.
- runCommand then calls close when command.closeOnSelect ?? closeOnSelect is true, but only after success.
- Rejections propagate to the runCommand caller without closing.
- The hook does not navigate hrefs or implement browser commands.
- getItemProps adapts a command to Item props: id, title, description, textValue, href, target, disabled, and onActivate.
- getItemProps sets Item closeOnSelect:false, so only the hook close callback dismisses after actions.
- Pass close to the hook when automatic dismissal is wanted.
- Connect Input value and native onChange to the hook query and setQuery.
- Item activation through getItemProps catches action failures and calls the optional hook onError(error, command).
- Without onError, failures go to the global error reporter or the console.
- Failures keep the palette open.
- Direct runCommand callers handle its rejected promise themselves.

Public parts: `root`, `trigger`, `backdrop`, `popup`, `title`, `description`, `close`, `content`, `search-field`, `search-icon`, `input`, `clear-button`, `listbox`, `section`, `section-header`, `item`, `separator`, `collection`, `item-icon`, `item-content`, `item-title`, `item-description`, `item-meta`, `item-action`, `shortcut`, `load-more-item`, `empty`, `footer`, `chips`, `chip`, `chip-remove`.

### Popover

- A Popover renders in a portal and is positioned against its trigger.
- Closing returns focus to the element that was focused when the Popover opened.
- If the element that opened the Popover has left the DOM when the Popover closes or unmounts, focus moves to the nearest ancestor recorded at opening that is still connected and focusable.
- That move happens only when focus would otherwise be on the document body, and with no such ancestor focus stays there.
- When overlays are stacked, Escape closes the topmost one.
- trigger is required and must be a focusable React element.
- Pressing the trigger toggles the Popover.
- Open state is controlled with open and onOpenChange, or starts from defaultOpen when uncontrolled.
- placement accepts top, bottom, start, end, top-start, top-end, bottom-start, bottom-end, start-top, start-bottom, end-top, and end-bottom.
- start and end resolve through the current locale direction.
- An unsupported placement, a non-finite offset or crossOffset, a non-boolean shouldFlip, or a negative or non-finite containerPadding throws a TypeError.
- anchorRef positions the Popover against another DOM element, while the trigger still opens it and keeps its accessibility relationships.
- The Popover's height is held within the visible viewport, less containerPadding and offset, on whichever side it opens, a flipped side included, and the limit follows the visible viewport as it shrinks or grows, keeping a focused control where it was in the Popover.
- Content taller than that scrolls inside the muxui-popover surface, whose padding scrolls with it so the focus ring of a control at any edge is not clipped.
- A surface whose content scrolls and holds no control that Tab can reach is itself a Tab stop, in modal and non-modal mode. A focused stop shows a ring inset in the surface's text colour; a modal surface's focus on opening shows it only when the surface is a stop.
- It stops being one when the content fits or gains such a control.
- Scrolling past the end of a tall Popover does not scroll the page behind it, including a new wheel gesture that starts at the end of a non-modal one; a wheel counts along each axis it moves, sideways with Shift, and passes when the surface or a scroller inside can take it along any of them; a zoom gesture (Ctrl or Cmd) and a wheel over content that fits along every axis it moves are left to the page.
- Nor does a scroll key that would carry past either end of a non-modal surface, whether the surface or something inside it has focus: Arrow Up or Down, alone or with Cmd or Option; Page Up or Down; Home or End, alone or with Ctrl; Space, alone or with Shift; or Arrow Left or Right when the content is wider than the surface, which clips it. Shift with any other of these keys extends a selection and is left to the page. A key the focused element uses itself, such as one typed in a field or Space on a button, or one a scroller inside the surface can still take, is left to it, inside an open shadow root too.
- Focus that moves to a control below the fold, by Tab or programmatically, scrolls it into view with room for its focus ring.
- A Popover whose content fits keeps its size and does not scroll.
- With modal set to false, the Popover is non-blocking: it has no focus containment, outside-content exclusion, or scroll locking.
- Changing modal while open keeps the existing content, uncontrolled values, and child state.
- Entering modal mode focuses the dialog surface when focus is outside it.
- Keep the muxui-popover__positioner and muxui-popover selectors, and the data-muxui-state-placement and transition state attributes.
- data-muxui-modal on the positioner exposes the modal setting for consumer styling.
- colorScheme makes the open Popover a scope of that color scheme: data-muxui-color-scheme is set on the positioner that wraps the surface, so tokens and Mux UI components inside resolve as they do on a page of that scheme, whatever the page uses.
- With colorScheme set to inherit, the open Popover is a scope of the scheme around it: that of the nearest element at or above the trigger, or at or above anchorRef's element once the Popover renders after that element mounts, that has data-muxui-color-scheme, else the document root's. A Popover already open on its first client render reads its scope just after mounting, so colors inside it can ease in from the page's scheme. Only dark counts as dark, as the stylesheet reads it, so where nothing sets a scheme the Popover is light. The positioner carries the resolved light or dark, never inherit.
- A scoped Popover's surface is that scheme's raised popup surface with the scheme's default text, not the strong surface an unscoped Popover has, because that surface is inverted against its page and Mux UI components inside would not read on it.
- A scoped Popover also carries the data-muxui-theme and data-muxui-contrast of the nearest element at or above its trigger, or anchorRef with inherit, that has each, read when it opens and falling back to the document root, because a preset palette is chosen from the attributes on the scope element and the portal sits outside the trigger's surroundings.
- While the Popover is open, a change to either attribute, or with inherit to data-muxui-color-scheme, on the element it reads from or on one of its ancestors, the document root included, re-themes the open Popover without reopening it; an attribute that nothing carries is absent from the Popover, and watching stops when it closes.
- A trigger node replaced while the Popover is open is picked up on the Popover's next render or the next time it opens. A trigger node moved under other ancestors while the Popover is open is not watched there until it reopens.
- With colorScheme unset, the Popover adds none of these attributes, renders no extra element, and looks and behaves as before.
- A dismissable non-modal Popover also closes on an outside press, and on Escape while focus is on the trigger.
- A key pressed on the trigger that the Popover does not use goes on to the elements around the trigger, so Escape on the trigger of a closed Popover reaches an overlay that holds it. A trigger with its own onKeyDown decides that itself: on a React Aria component trigger, such as Button, a key its handler does not pass on with continuePropagation stops there.
- With dismissable set to false, Escape, an outside press, and the trigger do not close the Popover, in modal and non-modal mode.
- A button with slot="close" in the content still closes it.
- Pressing a close-slot button closes an uncontrolled Popover and calls onOpenChange(false).
- A controlled Popover stays open until its owner sets open to false.

Public parts: `trigger`, `root`, `content`.

### Tooltip

- A Tooltip opens on pointer hover after its delay, and opens at once on keyboard focus.
- Only one Tooltip is open at a time.
- Escape closes the open Tooltip.
- A Tooltip renders in a portal.
- content is required, and trigger is required and must be a focusable React element.
- placement accepts top, bottom, start, end, top-start, top-end, bottom-start, bottom-end, start-top, start-bottom, end-top, and end-bottom.
- start and end resolve through the current locale direction.
- An unsupported placement, a non-finite offset or crossOffset, a non-boolean shouldFlip, or a negative or non-finite containerPadding throws a TypeError.
- anchorRef positions the Tooltip against another DOM element, while the trigger still owns hover, focus, and the description.
- Keep the muxui-tooltip selector and the data-muxui-state-placement, data-muxui-state-entering, and data-muxui-state-exiting attributes for consumer styling.
- With disabled set, the Tooltip does not open, and an open one closes.
- The trigger stays operable: disabled adds no aria-disabled or data-muxui-state-disabled to it.
- A Tooltip describes its trigger and does not name it, so an icon-only trigger needs its own accessible name.
- The Tooltip surface has pointer events turned off, so links and buttons in its content do not receive clicks.

Public parts: `trigger`, `tooltip`.

### Dialog

- A Dialog renders in a portal and makes the content outside it inert while it is open.
- Page scrolling is locked while a Dialog is open.
- When overlays are stacked, Escape closes the topmost one.
- Closing returns focus to the element that was focused when the Dialog opened.
- If the element that opened the Dialog has left the DOM when the Dialog closes or unmounts, focus moves to the nearest ancestor recorded at opening that is still connected and focusable.
- That move happens only when focus would otherwise be on the document body, and with no such ancestor focus stays there.
- trigger is optional and renders the element that opens the Dialog.
- Open state is controlled with open and onOpenChange, or starts from defaultOpen when uncontrolled.
- Optional description and actions render with the stable muxui-dialog__description and muxui-dialog__actions selectors.
- Mux UI part classes stay when consumer backdrop, panel, title, description, content, actions, and close classes are applied.
- Default styling is preserved unless the consumer overrides it.
- With dismissable set to false, Escape, an outside press, and the trigger do not close the Dialog.
- A Dialog with dismissable set to false has no built-in close button.
- A button with slot="close" in the content or actions still closes it.
- Pressing a close-slot button closes an uncontrolled Dialog and calls onOpenChange(false).
- A controlled Dialog stays open until its owner sets open to false.
- presentation sets where the Dialog appears: center, the default, in the middle of the viewport, or sheet along the bottom edge of the visible viewport.
- A sheet slides up from below the viewport and leaves the same way without fading, while its backdrop fades its scrim colour.
- A drag on a sheet starts on its grip or title; the description, the content, the actions, the close button, and any control inside the title keep their own presses.
- A drag moves the sheet down with the pointer and never above its resting place; up past it, the drag scrolls the sheet's content instead.
- Releasing a drag after the pointer has moved down further than the smaller of 96 pixels and half the sheet's height from where it was pressed, or flinging it down at 800 pixels a second or faster after at least 16 pixels, dismisses the sheet as Escape does; any other release returns it to rest, even while the sheet is still sliding in.
- A drag dismissal calls onOpenChange(false) as Escape does, so a controlled owner that keeps the Dialog open keeps the sheet open, and the sheet returns to rest.
- Pressing a sheet's grip or title moves neither focus nor the selection of a focused field.
- A sheet scrolls as one, so a title or description of any length scrolls with the content, while the close button, a filled circle of the small control size centred in a target of at least 44 pixels at the logical end of the top band and inset to clear the sheet's corner radius, and the grip under it stay at the top and the actions stay at the bottom.
- A sheet rests on the bottom edge of the visible viewport however far an on-screen keyboard shrinks or scrolls it, holds its place while the page is pinch-zoomed, and pads each physical side by that side's safe-area inset in either direction.
- A sheet that is not dismissable has no grip and cannot be dragged.
- Under reduced motion a sheet appears and leaves at once, shows no grip, and cannot be dragged.
- The sheet's panel carries data-muxui-state-dragging while a drag holds it.
- A drag ends and the sheet returns to rest when the Dialog stops being dismissable or the visible viewport changes its width, height or scroll during the drag.
- An overlay placed against a trigger inside a sheet, such as a Popover, moves with that trigger whenever the sheet moves or the visible viewport scrolls, a Dialog opened from a sheet covers the page as one opened from the page does, and the sheet sends the page no resize event.
- A Dialog whose presentation changes while it is open settles where the new presentation rests, with none of the other presentation's motion.

Public parts: `backdrop`, `root`, `grip`, `title`, `description`, `content`, `actions`, `close`.

### AlertDialog

- Open state is controlled with open and onOpenChange, or starts from defaultOpen when uncontrolled.
- Escape closes the dialog, and pressing the backdrop does not.
- A close request reaches onOpenChange(false), and a controlled owner keeps the dialog open by leaving open unchanged.
- Close is a button in the close slot. It closes the dialog and runs no confirming action.
- The confirming action is the application's own button, such as one placed in Actions.
- AlertDialog does not track the confirming action's progress or outcome, so the application owns them.
- Closing returns focus to the trigger.
- Keep muxui-alert-dialog__backdrop, __popup, __content, __title, __description, __actions, and __close selectors when consumer className values customize the corresponding parts.

Public parts: `root`, `trigger`, `backdrop`, `popup`, `content`, `title`, `description`, `actions`, `close`.

### Button

- Activation requests one immediate action
- Pending suppresses activation while retaining focusability
- Inside a form, Button does not submit or reset the form unless it is given the native submit or reset type
- A pending submit Button does not submit its form by click or by Enter in a field; the application sets and clears pending around its own work
- A server-rendered pending submit Button is disabled until it hydrates, so it is not focusable until then
- A script that calls requestSubmit with a pending submit Button as the submitter is application code and is not blocked
- Disabled applies the native disabled attribute, so the Button is neither focusable nor activatable
- Variant and size select finite visual recipes
- showTextWhileLoading keeps the pending label visible beside its spinner
- icon and trailingIcon render in parts before and after the text part, at the size recipe's icon size
- iconOnly requires icon and label children and refuses showTextWhileLoading. The label is clipped, not removed, and the Button squares to IconButton's size in its variant, hiding trailingIcon: always for square, on a viewport 30rem wide or narrower for narrow
- The app chooses square at render time, so on a server-rendered page iconOnly={narrow ? 'square' : undefined} first paints the text form and squares after hydration. CSS decides narrow, so it is right from the first paint. For another width, render both forms and let the app's media or container query keep one visible and in the accessibility tree, for example with display: none.
- The ref resolves to the native HTMLButtonElement; native pointer, pointer capture, auxiliary click, and context-menu handlers run on that host. Consumers may capture and release pointers without replacing onActivate.

Public parts: `root`, `label`, `icon`, `text`, `trailing-icon`.

### IconButton

- Composes Mux Button; onActivate, refs, form attributes, and finite variants follow Button.
- Renders caller-supplied icon children in a decorative wrapper.
- Square xs, sm, md, and lg sizes follow Mux minimum control heights; pending replaces the icon without changing geometry.
- The pending spinner animates like Button's and stops under reduced motion; showTextWhileLoading is not part of this icon-only API.
- The ref resolves to the native HTMLButtonElement; native pointer, pointer capture, auxiliary click, and context-menu handlers run on that host. Consumers may capture and release pointers without replacing onActivate.

Public parts: `root`, `icon`.
