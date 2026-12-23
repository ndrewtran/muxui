# Banner usage

Use Banner for a notice. On the page, the default placement, it is about the whole page or site, such as planned maintenance or a new feature, shown above the content until it ends or is dismissed. Inline, it sits in the content beside what it is about, such as the result of a form.

## Choosing a notice

- Use a page Banner for something everyone on the page should see and that stays relevant for a while. Show one at a time, at the top of the page, and keep the message to a sentence or two.
- Use an inline Banner for a message about one part of the page: an error after a form is sent, a section's state, or the result of what a person just did. Place it above the form or section it is about.
- To confirm a client-side action briefly, use [Toast](/components/toast/). After a full page load, such as a form that posts without script and comes back on a new page, confirm inline with a status Banner instead: a Toast needs script and disappears, and the Banner stays readable beside the form.
- To ask for a decision before going on, use [AlertDialog](/components/alert-dialog/). For feedback on one field, show it beside that field.

## Tone and colour

- Pick the tone by what the notice means: `neutral` for general news, `brand` for announcements, `success`, `warning` and `danger` for the state of the site or of what a person did.
- Use `subtle` for most notices and `solid` for a page Banner that must stand out. Use `striped`, a deep shade of the tone with diagonal stripes, for a page Banner about an unusual state of the site, such as read-only or a test copy. Inline is subtle only.
- Say what the notice is about in the `title` or the message, such as Maintenance. The tone is colour only, and colour is gone under forced colours and for many readers. Give an inline Banner the tone's icon too.
- A `customColor`, on a page Banner only, must be an opaque `#rgb`, `#rrggbb` or `rgb()` colour. Any opaque colour reads: `subtle` keeps the default text colour on a tint of it, `solid` has white or black text and controls, whichever contrasts more, and `striped` takes deep and light shades of the colour itself, or draws as `solid` in a browser without relative colours. Any other value falls back to the tone.

## Content

- On the page the title is a lead-in before the message. Inline it is a line of its own, and the message is a block that can hold paragraphs, a list and Links.
- Keep an inline message short: what happened, and what to do next.

## Actions and dismissal

- On a page Banner, give at most two actions and one link. Banner draws them in its own colours, so they read on every tone; the only other controls to place inside it are ones that carry its action classes, as below.
- On an inline Banner, `actions` takes any controls under the text: Buttons, Links, or a small form whose submit Button posts without script. They keep the page's colours, and a neutral Button is filled with the page's surface and raised a little, so it shows on the Banner.
- Name each action by what it does, such as See the schedule or Undo, and use a Link to go somewhere else.
- On a page Banner, use `dismissControl="button"` when dismissing should be plain to see, such as an announcement each person is expected to put away. A Button takes the place of the X, after the actions and before the link; it is always outlined and is not one of the two actions. Its text is `dismissLabel`, so give it a short one, such as Dismiss. Keep the X when dismissing matters less than the message. On an inline Banner, put a Button in the actions.
- `.muxui-banner__dismiss-action` selects that Button, for example to hide it without script. Put it with `muxui-banner__action` on a Button of your own, or a Link styled as a Button, anywhere in a page Banner to draw the same outlined look, such as in a `.muxui-banner__actions` group inside the message.
- Dismissal is off by default. Banner remembers nothing: control `dismissed` and store the dismissal yourself when it should last beyond the page.
- Banner does not move focus. When the dismiss button is pressed, move focus somewhere sensible, such as the main content, in `onDismiss`.

## Announcing

- A page Banner is a named region. Give it a `label` when the page has several, or let its title name it. Use `alert` only for a notice that needs attention at once, because it is read out as soon as it appears.
- An inline Banner is never a region and has no name. Give it `role="alert"` for an error or warning that appears after an action, `role="status"` for a result such as Saved, and no role for a notice that is part of the page from the start.
- Nothing on a Banner animates. It appears and goes at once, so an application that slides it in or out owns that motion and its reduced motion case.

The Basic React Banner example announces planned maintenance with a title, an icon, an action, a link and a dismiss button. The Custom colour React Banner example fills one with a custom colour and keeps its dismissal. The Inline React Banner example reports a form error with a list and a Link as an alert, and confirms a saved change as a status with an Undo Button that posts without script. The Striped React Banner example says the site is read-only for now.

## Common mistake

- Showing the tone only by colour. A warning that says only "Saturday 02:00 to 04:00" in amber is lost under forced colours; give it a title such as Maintenance.
- Confirming a form that posts without script with a Toast. The page reloads, the Toast needs script to show, and it goes before it is read; use an inline status Banner.
