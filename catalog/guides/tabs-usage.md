# Tabs usage

Use the Mux UI Tabs contract and provide an accessible name with `aria-label` or `aria-labelledby`. The `variant` defaults to `underline`, which keeps the selected indicator to the label width and draws the indicator and the selected label in the link colour. Use `pill` or `overflow` for an inverse filled rounded surface, or `segment` for a filled rail whose tabs size to their labels and horizontal padding.

All variants support horizontal and vertical orientation. The `overflow` variant adds scroll arrows and keeps keyboard-focused tabs in view when the list exceeds its viewport. Reduced-motion preferences settle the selected shape immediately.

## Tabs, Disclosure, or links

- Use Tabs to change the view or the content displayed: alternative views of one subject, shown one at a time, such as a project's Overview, Activity, and Team.
- Use [ToggleButtonGroup](/components/toggle-button-group/) or [RadioGroup](/components/radio-group/) for a form field or a setting. They set a value, and Tabs change what is shown.
- Use [Disclosure](/components/disclosure/) or [DisclosureGroup](/components/disclosure-group/) when sections should stay in the page and several can be open together to compare.
- Use [Link](/components/link/) or [HeaderNav](/components/header-nav/) to go to another page. Tabs switch panels on the current page.
- Use [TabNav](/components/tab-nav/) when each tab goes to its own page, and Tabs when tabs switch panels on one page.

## Choosing a variant

The variants are visual choices, and none carries a meaning of its own. Pick the one that suits where the tabs sit. The Tabs variants example shows each in a context.

- Underline suits the sections of a page, such as Overview, Activity, and Team.
- Pill suits a short row of filters above a list, such as All, Open, and Closed.
- Segment suits a few peer views inside a card or panel, such as Day, Week, and Month.
- Overflow answers a space limit. Use it when the tabs can be wider than their container, because it adds scroll arrows.

## Keyboard activation

- By default, an arrow key selects the tab it reaches, which suits panels that appear at once.
- Set `keyboardActivation` to `manual` when showing a panel is slow or has side effects, such as loading data or starting a request. Arrow keys then only move focus, and Enter or Space selects the focused tab.
- Tabs loads nothing. The application starts a panel's request when its tab is selected, and shows a loading state in the panel until the content arrives.

The Tabs activation and panel loading example sets the two side by side and counts the requests each starts as you move across the tabs.

## Panels the page draws

An item's `panel` is content Tabs draws below the tabs and removes when another tab is selected. Give the item a `panelId` instead when its content belongs elsewhere on the page or has to stay mounted, such as a text area under Write and Preview tabs. Tabs then draws the tab and no panel, and the page shows and hides the element with that id.

- Give the element the tabpanel role and an `aria-label` of its own.
- Keep the element on the page while its tab is selected, because the selected tab points at it. While another tab is selected, hide it or leave it out.
- Make the element a Tab stop when nothing inside it takes focus, as Tabs does for the panels it draws.
- One Tabs can hold both kinds, but an item with both a `panel` and a `panelId` throws an error.

The Tabs with panels the page draws example keeps a text area mounted under Write and adds the preview to the page only while Preview is selected.

## Content

- Label each tab with a short noun, such as Activity.
- Give every item a stable `id`. The selected `value` is one of those ids.

## Common mistake

Keeping the automatic default for panels that load data. Moving across the tabs with the arrow keys selects every tab it passes, so each one loads. Set `keyboardActivation` to `manual`.
