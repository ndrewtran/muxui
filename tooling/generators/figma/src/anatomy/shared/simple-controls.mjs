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

/** The choice fields' states (CheckboxField, RadioField; SwitchField adds pressed): rest `idle`, then interactions and invalid. */
export const CHOICE_FIELD_STATES = Object.freeze(['idle', 'hovered', 'focus-visible', 'disabled', 'invalid', ['invalid', 'hovered']]);
export const isInvalid = (variant) => variant.state?.startsWith('invalid') ?? false;

/** A choice field's Label, Show description, Description and Error properties, by the library's names. */
export const choiceFieldProperties = () => [
  { name: 'Label', type: 'TEXT', part: 'label' },
  { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
  { name: 'Description', type: 'TEXT', part: 'description-text' },
  { name: 'Error', type: 'TEXT', part: 'error-text' },
];
