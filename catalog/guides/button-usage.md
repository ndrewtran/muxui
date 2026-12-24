---
id: muxui:guide:button-usage
---

# Button usage

Use Button for an immediate action. Use a link for navigation.

For React, import `Button` from `@muxui/react` and provide visible content
or an accessible label. Use `pending` while an immediate action is in flight;
pending Buttons remain focusable but do not activate again.

The [API reference](#api-reference) lists the `variant` and `size` values and
their defaults, derived from the React source. Express a destructive action with
one of the `danger` variants; there is no separate `tone` property.

## Choosing a variant

Choose the variant from the action's emphasis, then from its consequence.

- `primary` is the main affirmative action of a group, such as Save or Continue. Give each group one.
- `neutral` is a lower-emphasis action beside the main one, such as Cancel or Back. It is the default choice for that emphasis.
- `outline` is a secondary action that needs a visible edge without a filled shape, such as beside a filled main action or on a tinted surface. A `neutral` Button beside it reads as a state, such as Joined, so give two actions of equal weight the same variant.
- `ghost` is the lowest emphasis, such as Reset or an action in a toolbar.
- `danger` is a destructive action that is the main action of its group, such as Delete in a confirmation.
- `danger-neutral` and `danger-ghost` are destructive actions at the lower emphasis of `neutral` and `ghost`, such as Remove in a list row.
- `inverse` is chosen by the surface it sits on, not by emphasis. It fills with the strong neutral, dark in the light theme and light in the dark theme.

The Button emphasis in groups example shows one main action with lower-emphasis neighbours, an outline action with an icon beside a main one, a destructive confirmation, and a destructive action in a row.

## The extra-small size

`xs` is 24px high with 12px text, a 16px icon, and 6px between them. Use it for a dense row of secondary actions, such as Reply, Share and Save under a comment. Do not use it for a main action: give that one the medium or large size.

- Leave at least 4px between neighbours, because the focus ring reaches 4px past the Button. An attached ButtonGroup joins its Buttons instead, and draws the focused one above its neighbours.
- 24px is the minimum target size in WCAG 2.2 AA (2.5.8), so do not make an `xs` Button any smaller. A label of one character still gets a Button 24px wide.
- The compact density and a touch screen leave its height at 24px, as they leave the other sizes at theirs.

## Content

- Start the label with the verb for the result, such as Save changes or Delete project, not OK or Yes.
- Keep the label a short phrase that reads on its own, without the text around it.
- For an action with no visible text, use [IconButton](/components/icon-button/).

## An icon beside the label

Place a decorative icon directly in the Button, before or after the label. An svg placed there takes the Button's icon size: 1rem at the extra-small and small sizes, as in IconButton, and Button's icon size role, 1.25rem by default, at the medium and large sizes. To give one icon another size, set the svg's width and height with CSS, such as a class; its width and height attributes do not change it.

The Button keeps its control height for an icon no taller than the control, placed directly beside the label or in a wrapper displayed as flex. In an inline or block wrapper, the icon sits on a line of text, and the space below that line can make the Button taller.

Or pass the icon as `icon`. Button puts it in its icon part before the label, at the same icon size, and the label in its text part. Pass a decorative icon after the label, such as a chevron, as `trailingIcon`, in its trailing icon part at the same size.

## A toolbar that must fit a phone

Use `iconOnly="narrow"` for an action in a toolbar that must fit a phone, such as Undo or Share. It requires `icon` and a label. On a wide page the Button shows both. At the library's width breakpoint, a viewport 30rem wide or narrower, the label is hidden visually and the Button squares to the size of an IconButton of its size, in its own variant. Width alone decides, not whether the pointer is touch.

- The label stays the accessible name at every width, pending included, so it needs no aria-label. When the label alone is too short, an aria-label may give a fuller name that contains its words, such as Sort: Hot for Hot, so the name still matches what wide screens show (WCAG 2.5.3, label in name).
- Neither form shows a tooltip. Use it for actions whose icons read on their own, such as Undo, Redo or Share, and keep a toolbar's main action, such as Publish, a labelled Button.
- It cannot show the label beside a pending spinner, so `showTextWhileLoading` is refused.
- A trailing icon is hidden while the Button is square.
- For an action that is an icon at every width and in every layout, use [IconButton](/components/icon-button/).

The Button toolbar that fits a phone example squares Undo and Redo at the breakpoint and keeps Publish labelled.

## A square the app switches to

Use `iconOnly="square"` when the app decides when its toolbar is compact. The Button is the same square at every width, with the narrow form's requirements and name, and Mux adds no breakpoint. Switch one Button between the text form and the square from the app's own media query, for example with matchMedia or a media query hook, keeping its icon and label. A server-rendered page cannot know the width, so its first paint shows the form the server rendered, which changes after hydration; `narrow` is decided by CSS, so it is right from the first paint. For another width without that change, render the text Button and the square Button and switch between them with the app's own media or container query, keeping one visible and in the accessibility tree at a time, for example with display: none. The Menu trigger the app squares example does this for a Sort menu.

## Corner radius

At the medium and large sizes, a Button takes its corners from the Button radius role, which defaults to the theme's control radius. The extra-small and small sizes (`xs` and `sm`) take the theme's option radius instead, the radius that list options, rows, fields and small ToggleButtons also use, so setting the Button radius role leaves those Buttons as they are. IconButton follows the same rule.

A theme sets the two roles separately. Changing the option radius also changes the options, rows and fields that share it:

```css
:root {
  /* Button and IconButton at the medium and large sizes */
  --muxui-component-button-radius: 4px;
  /* Button and IconButton at the extra-small and small sizes, with options, rows and fields */
  --muxui-semantic-shape-option-radius: 4px;
}
```

## Common mistake

Giving every action in a group the `primary` variant. When all of them are primary, none reads as the main action. Keep one `primary` and move the others to `neutral` or `ghost`.

## In a form

Button renders a native button, so inside a form it does not submit or reset the form unless it is given the native `submit` or `reset` type. Handle the submission on the form's submit event, where the application can prevent the native submission and read the field values from the form's data. The Button in a form example shows a submit Button, a reset Button, and a submission handled by the application.

Button does not track a request. The application sets pending when its work starts and clears it when the work ends. A pending Button stays focusable and does not activate, so a pending submit Button does not submit its form by click or by Enter in a field. A server-rendered pending submit Button is disabled until it hydrates, so it is not focusable until then. A script that calls `requestSubmit` with a pending submit Button as the submitter is application code and is not blocked. A disabled Button is natively disabled, so it is neither focusable nor activatable. The [API reference](#api-reference) lists the props Mux UI defines; native button attributes such as `type` pass through to the button element.
