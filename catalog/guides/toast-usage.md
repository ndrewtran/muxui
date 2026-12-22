# Toast usage

Wrap transient notifications in ToastProvider. Use useToast for event-driven notifications or mount Toast to enqueue one declarative notification.

## What belongs in a toast

- Use a toast for a discrete result the user can miss without harm, such as Saved or Export ready.
- Keep work that is still running beside the control that started it, such as the `pending` state of a [Button](/components/button/) or a [ProgressBar](/components/progress-bar/).
- Keep a failure the user must act on beside its source, with the error text and a way to retry.
- Skip a toast for routine updates, such as every autosave.

The Toast result and inline failure example compares the two on one Save Button. A finished save adds a success toast, a failed save leaves its error and a Try again Button beside Save, and the pending state sits on the Button.

## Variants

Choose the variant from what happened. Each variant tints the toast, draws its border in the status colour, and shows its icon, so the status never rests on colour alone.

- `neutral` is the default, for information, with an info icon.
- `success` is for a completed action, with a check.
- `warning` is for something the user may want to check, with a triangle.
- `danger` is for a failure, with an alert circle. A `danger` toast stays until the user dismisses it, unless it sets a `duration`.

## Content

- Write the message as the result in one short sentence, such as Report exported.
- Add a title only to say what the message is about, such as Export.
- Say the outcome in the title or the message, such as Export failed. The status icon and the tint are not announced, so a screen reader hears only the words.

## Common mistake

Reporting a failure the user must act on only in a toast. A `danger` toast stays until it is dismissed, but it sits away from the control that failed, and once it is dismissed the error text and the way to retry go with it. Show the error beside the control that failed, and add a toast only if a short note helps.

## Provider and queue

Components that call useToast or mount Toast sit inside a ToastProvider, which renders the notification region and owns the queue. The provider takes these props.

- `maxVisible` is how many toasts show at once. It defaults to 5, and it is read when the provider first mounts, so a later change has no effect.
- `placement` is the viewport corner of the region: `top-start`, `top-end`, `bottom-start`, or `bottom-end`. It defaults to `top-end`.
- `className` styles the region.

While a toast shows, F6 moves focus to the notifications region, where Tab moves through each toast and its dismiss button.

useToast returns a manager. Its add method takes a message and the options `title`, `variant`, `duration`, `onDismiss`, and `className`, enqueues a toast, and returns the toast's key. Its remove method closes the toast with that key, so keep the key when the application needs to close the toast itself. The Toast keys and removal example sets both provider props, keeps a pending export on its Button, and removes the finished result's toast by its key.

## Declarative toasts

Mounting Toast enqueues one notification, and it is meant for a result that has already happened. While the same Toast remains mounted and how long it stays is unchanged, a later render that changes its message, title, variant, or className updates the visible toast in place: the content inside the toast that is already shown changes, and no new toast element appears. The update does not restart the timer or its ring and does not call `onDismiss`. Changing `duration`, or changing `variant` to or from `danger` without a `duration`, changes how long the toast stays, so it replaces the notification with a new one. A Toast that was dismissed, or that timed out, stays gone through any prop change; only remounting it, or changing its `key`, shows it again. The Toast updated in place example shows a second Save updating the first result, with the pending state on the Save Button instead of in a toast. Screen-reader announcement or re-announcement after an in-place Toast update is unverified. Applications must not rely on it for essential information.

## Timing

Duration is in milliseconds, and it defaults to 5000. A `danger` toast has no duration unless it sets one, so it stays until the user dismisses it or the application removes it by key; a `danger` toast with a duration leaves when it runs out, like any other. A duration of zero keeps a toast of any variant until the user dismisses it or the application removes it by key. The largest supported duration is 2147483647 ms, about 24.8 days. A larger duration, a negative one, or one that is not finite throws a TypeError, and no toast is added. The [Behavior](#behavior) section lists when timers pause and what an update, a dismissal, and an unmount do.

## Time left

While a toast's timer runs, a ring around its dismiss button empties clockwise to show the time left, and the dismiss button turns round to match it. The ring stops whenever the timer pauses. While the pointer is over the toast region or focus is inside it, the ring also turns grey, to show that you are holding it; while a toast enters, it stays full in its status colour and starts when the entry ends. When the pause ends, the ring and the timer go on from the time left. A toast without a timer, such as a `danger` toast or one with a duration of zero, has no ring.

The ring is decorative: it is hidden from assistive technology, and the time left is never announced. Under reduced motion it drops about once a second instead of moving smoothly. Under forced colours it is drawn in the system text colour, and in the system grey while hover or focus holds it.
