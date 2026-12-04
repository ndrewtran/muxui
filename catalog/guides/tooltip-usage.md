# Tooltip usage

Use Tooltip with a focusable trigger and concise descriptive content.

## Tooltip or an alternative

Tooltip content describes the trigger and is not interactive: the Tooltip surface ignores pointer events, so a link or button inside it cannot be clicked. Choose another family when the content needs more. The [Behavior](#behavior) section lists the details.

| The content | Use |
| --- | --- |
| Needs to be read and acted on, and opens on a press | [Popover](/components/popover/) |
| Previews what a link or item opens, on hover or focus | [PreviewTrigger](/components/preview-trigger/) |
| Is a task that holds the page until it is done | [Dialog](/components/dialog/) |

## Icon-only triggers

A Tooltip describes its trigger. It does not name it, so a trigger that shows only an icon needs its own accessible name, and the Tooltip text adds a description to that name. IconButton requires an accessible name. The Tooltip on an icon button example gives an IconButton its own name and a Tooltip.

## Shortcuts

A Tooltip can show a tool's keyboard shortcut after its text. Write each key in a kbd element and hide the keys from assistive technology, then state the same shortcut on the trigger with `aria-keyshortcuts`. Keep text before the keys, because the hidden keys alone give the trigger no description. The Tooltip only shows the keys: the application registers the shortcut itself. The visible keys and `aria-keyshortcuts` both follow the platform, such as ⌘ B with Meta+B on macOS. Tooltip does not style kbd elements, so they show as the browser's monospace text unless the application styles them as key caps.

```tsx
import { IconButton, Tooltip } from '@muxui/react';

const bold = (
  <IconButton aria-label="Bold" aria-keyshortcuts="Control+B">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
    </svg>
  </IconButton>
);

<Tooltip
  trigger={bold}
  content={<>Make the selected text bold <span aria-hidden="true"><kbd>Ctrl</kbd> <kbd>B</kbd></span></>}
/>
```

## Content

- Say what the trigger does or means in a short phrase, such as Shortcuts and tips for this page.
- Add to the trigger's name rather than repeating it.

## Common mistake

Putting something the user needs only in a Tooltip. It opens on hover after a delay, or on keyboard focus, so a user who does neither may never see it. Keep essential instructions visible in the page.
