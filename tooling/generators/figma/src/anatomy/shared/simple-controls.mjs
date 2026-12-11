/*
 * Helpers the simple-controls group's records share.
 */

const ICON_COLOURS = Object.freeze({
  primary: 'Primary', neutral: 'Neutral', ghost: 'Ghost', danger: 'Danger', 'danger-neutral': 'Danger neutral', 'danger-ghost': 'Danger ghost', inverse: 'Inverse',
});

/** The Icon colour and Icon size modes the library sets on a Button's label, from its Kind (variant) and Size. */
export const buttonIconModes = () => [
  { collection: 'Icon colour', mode: (variant) => ICON_COLOURS[variant.axes.variant] },
  { collection: 'Icon size', mode: (variant) => (variant.axes.size === 'sm' ? 'Small' : 'Medium and large') },
];

/** Button's Kind values in the library's order. */
export const BUTTON_KINDS = Object.freeze(Object.keys(ICON_COLOURS));
