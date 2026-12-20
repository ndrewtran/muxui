# ListBox usage

Use the Mux UI ListBox contract and provide an accessible name.

## ListBox or RadioGroup

Choose by the options and by whether the choice is a form field.

- Use ListBox when the options are rich, such as a title with a description, when the list is long enough to scroll, or when more than one option can be selected.
- Use [RadioGroup](/components/radio-group/) for a short set of one choice that the user should scan together. It is a form field that submits its value, which ListBox is not.
- For a compact trigger and popup, use [Select](/components/select/).

The Rich scrollable ListBox with multiple selection example shows titled options that scroll and can be selected together.

## One choice from a short list

Compare the same single choice in both. Three short options, Compact, Comfortable, and Spacious, suit a RadioGroup.

- A RadioGroup always keeps one option once the user has chosen. Clicking the chosen option again changes nothing.
- A ListBox with one selection lets the user click the selected option to clear it, so the selection can end up empty. Handle an empty selection, or use RadioGroup.
- Choose a ListBox for that same choice only when the options carry a detail line or the list is long enough to scroll, such as a list of templates.

The ListBox or RadioGroup for one choice example shows the three options as a RadioGroup and as a ListBox, then a scrolling list of templates where a ListBox fits.

## Items or children

ListBox takes its options from one source. Pass data as items for a plain list, or compose Section, Header, and Item as children when options need sections or custom content. If both are supplied, the children take precedence and the items are not rendered, so move every option into the source you choose. The Basic and Grid React ListBox examples show one source each.

## Content

- Give every item a stable string `id`.
- Start each rich option with a short title that people can scan, and put the detail on a second line.
- Set `textValue` to the title on an item with custom content, as the rich example does.
- Give a title or description Text no `variant` or `size`, so it takes the item's type and its focused and disabled colours. Use `color="muted"` for the description. A heading Text (`as="h1"` to `as="h6"`) keeps its own role.

## Item icons

- Give a ListBox.Item, or an item record, an `icon` when a familiar picture helps people find an option faster, such as an inbox or archive glyph. The icon sits before the label and is decoration: the label still names the item and drives typeahead.
- Give every item in a section an icon, or none. An item without an icon draws no space for one, so mixing them in one section breaks the line of labels.
- Use an icon that stands for the option, not a decoration repeated on every item, and keep the label: the icon never replaces it.
- An item record's `icon` is rendered, so it must be a ReactNode, such as an icon element. Keep any other data under a different field.

The ListBox items with icons example gives every item of its Folders section an icon and none to its Labels section.

## Common mistake

Using ListBox as a form field. It has no `name` prop and submits nothing, so read the selected IDs in `onSelectionChange` and send them yourself, or use RadioGroup for a single choice.
