# Select usage

Use the Mux UI Select contract and provide an accessible name.

## Select, SelectNative, or ComboBox

Choose by what the field needs, starting with native form behavior against rich content.

| The field needs | Use |
| --- | --- |
| Native select behavior: native options and groups, several values, visible rows, or form reset | [SelectNative](/components/select-native/) |
| Rich content in the options or the trigger, or a styled popup list | Select |
| Filtering a long list as the user types | [ComboBox](/components/combo-box/) |

## Content

- Give every item a stable string `id`.
- Set `textValue` on an item whose content is more than plain text, as the Compound React Select example does.

## Option icons

- Give an item an `icon` when a familiar picture helps people tell the options apart, such as a globe for Public and a lock for Private. The icon sits before the label in the popup and is decoration: the label still names the option and drives typeahead.
- The trigger shows only the chosen label, never the icon.
- Give every option in the list an icon, or none. An option without an icon draws no space for one, so mixing them breaks the line of labels.
- An item record's `icon` is rendered, so it must be a ReactNode, such as an icon element. Keep any other data under a different field.

The Select options with icons example gives each visibility option an icon.

## Common mistake

Expecting a named Select to submit `item.value`. It submits the selected item's id, so make the id the value the server expects.
