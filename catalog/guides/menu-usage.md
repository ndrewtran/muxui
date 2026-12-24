# Menu usage

Use the Mux UI Menu contract and provide an accessible name.

## Menu or other controls

- Use Menu for secondary commands that would crowd the screen if every one were shown.
- Keep the commands people use most visible, as [Button](/components/button/) controls or in a [Toolbar](/components/toolbar/), not inside a menu.
- Use [Select](/components/select/) to choose a value in a form, not to run a command.

## Grouping commands

- Keep the menu flat. Group the secondary commands in named sections, with a separator between unrelated groups.
- Use a submenu only for a clearly subordinate group, such as Share, and keep it to one level. Its item ends with a chevron that points where it opens, so do not add one.

The Menu for secondary commands example puts the main action beside the menu and groups the rest in named sections. The Nested React Menu example adds one Share submenu.

## Checked items

- Set `selectionMode` to `single` when the menu picks one option of several that applies to what people are working on, such as a text style or which workspace to work in, and to `multiple` for settings that are each on or off, such as which panels show.
- Use [Select](/components/select/) for a value people fill in as part of a form, a [ToggleButtonGroup](/components/toggle-button-group/) for a setting whose few options are used often enough to stay on screen, and a [RadioGroup](/components/radio-group/) when the choices and their descriptions should stay visible.
- The application owns the checked ids: pass them as `selectedIds` and keep the ids `onSelectionChange` reports, so they stay checked when the menu opens again. A `single` menu takes at most one id.
- A checked item shows a check mark, and every item keeps the space for one so the labels align. Pressing the checked item of a `single` menu keeps it checked.
- Checked is not current. Mark the item for the page or view people are on with `aria-current`, and use checking for a choice they make.
- A click on a `single` menu closes it and a click on a `multiple` menu keeps it open, so people can change several settings in one visit. Enter closes either and Space keeps either open. Set `shouldCloseOnSelect` only to change that.

The Menu with checked items example checks one text style at a time and turns view panels on and off.

## Shortcuts

- Show an item's keyboard shortcut with Menu.Shortcut at the end of the item. Its key caps are decoration hidden from assistive technology, so state the same shortcut on the item with `aria-keyshortcuts`.
- Menu.Shortcut only shows keys. The application registers the shortcut, and the label should match the keys of the platform it runs on.

The Menu for secondary commands example shows the shortcut of its Duplicate page command.

## Item icons

- Give a Menu.Item an `icon` when a familiar picture helps people find a command faster, such as a copy or archive glyph. The icon sits before the label, after the check mark in a checkable menu, and is decoration: the label still names the item and drives typeahead.
- Give every item in a section an icon, or none. An item without an icon draws no space for one, so mixing them in one section breaks the line of labels.
- Use an icon that stands for the command, not a decoration repeated on every item, and keep the label: the icon never replaces it.

The Menu items with icons example gives every item of its Edit section an icon and none to its Export section.

## Danger items

- Give a Menu.Item `variant="danger"` when it destroys or removes something, such as Delete, Remove, Block or Revoke. Its label and icon take the danger colour, and hovering, focusing or pressing it tints its row red. An item of a list's `items` takes the same `variant`.
- Put a danger item last, after a separator, so it sits apart from the everyday commands.
- When the action cannot be undone, confirm it in an [AlertDialog](/components/alert-dialog/) before it runs.
- The colour is a cue, not the only signal: the label and icon must say what the item does, such as Delete post with a trash icon.

The Menu with a danger item example ends a post's actions with Delete post after a separator.

## A trigger that fits a phone

- Give a toolbar's trigger `iconOnly="narrow"`, an `icon` and a label, such as Share. On a wide page it shows both. At the library's width breakpoint, a viewport 30rem wide or narrower, it squares to the size of an IconButton and the label is hidden visually. It stays neutral unless given a variant, and the label names it at every width, so it needs no aria-label. When the label alone is too short, an aria-label may give a fuller name that contains its words, such as Sort: Hot for Hot (WCAG 2.5.3, label in name). It shows no tooltip.
- When the app decides its own compact width, give the trigger `iconOnly="square"` there instead: the same square at every width, which the app switches to and from the text trigger from its own media query, for example with matchMedia. On a server-rendered page the first paint shows the form the server rendered, which changes after hydration; `narrow` is right from the first paint. For another width without that change, render two Menus, one with each trigger, and switch between them with the app's own media or container query, keeping one visible and in the accessibility tree at a time, for example with display: none.
- End a trigger's label with a chevron as `trailingIcon`. The square hides it.
- Use `iconOnly` alone, which is true, for a trigger that is an icon at every width and in every layout, such as a row's More actions, and name it with an aria-label. `iconOnly` takes true, narrow or square, as `iconOnly="square"`; leave it out for a text trigger.
- Do not put two triggers in one Menu.Root, such as a labelled one for wide pages and an icon-only one for phones, hidden in turn by media queries. Menu.Root keeps a reference to one trigger, which places the popup and takes focus back when the menu closes, and both triggers would get the same id, so a second trigger is not supported. Use one `iconOnly="narrow"` trigger instead, or for a custom width one the app switches to `iconOnly="square"`, or two Menus as above.

The Menu trigger that fits a phone example puts a Share menu between two Buttons of a toolbar. The Menu trigger the app squares example switches a Sort trigger with a chevron to a square at its own breakpoint.

## Content

- Start each item with the verb for what it does, such as Duplicate page.
- Name each section for what its commands have in common, such as Edit or Export.
- Give every item a stable string `id`, and a `textValue` when its content is more than plain text.
- A Text in an item's label or description takes the item's type and its focused and disabled colours. Leave out the Text's variant and size to keep that. A Text rendered as a heading keeps its own role.

## Common mistake

Putting the main action of a screen, such as Publish, inside a menu. It then costs an extra click on every use, so make it a Button and keep the menu for the rest.
