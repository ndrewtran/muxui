/*
 * Helpers the simple-controls group's records share.
 */

// An outline Button's icon is the strong content colour, as a neutral one's, so it selects the same mode.
const ICON_COLOURS = Object.freeze({
  primary: 'Primary', neutral: 'Neutral', outline: 'Neutral', ghost: 'Ghost', danger: 'Danger', 'danger-neutral': 'Danger neutral', 'danger-ghost': 'Danger ghost', inverse: 'Inverse',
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

/**
 * The value header ProgressBar and Meter share: a `Margin / <header>` frame for
 * its bottom margin around the header, which holds the value label and the
 * value output, each text in a frame named after its class.
 */
export function valueHeader(family) {
  const header = `.muxui-${family}__header`;
  return [
    { id: 'margin-header', parent: 'root', name: `Margin / ${header.slice(1)}`, node: 'FRAME', selector: header, bind: ['margin'], layout: { direction: 'VERTICAL', marginAsPadding: true } },
    { id: 'header', parent: 'margin-header', name: header.slice(1), node: 'FRAME', selector: header, bind: ['gap'], layout: { direction: 'HORIZONTAL', justify: 'SPACE_BETWEEN' } },
    { id: 'label', parent: 'header', name: 'muxui-value-label', node: 'FRAME', selector: '.muxui-value-label', bind: [], layout: { direction: 'HORIZONTAL' } },
    { id: 'label-text', parent: 'label', node: 'TEXT', selector: '.muxui-value-label', bind: ['text'] },
    { id: 'value', parent: 'header', name: 'muxui-value-output', node: 'FRAME', selector: '.muxui-value-output', bind: [], layout: { direction: 'HORIZONTAL' } },
    { id: 'value-text', parent: 'value', node: 'TEXT', selector: '.muxui-value-output', bind: ['text'] },
  ];
}

/** The track and its fill, which ProgressBar and Meter share; `empty` tells the variants whose fill has no width, which draw none. */
export const valueTrack = (family, empty) => [
  { id: 'track', parent: 'root', name: `muxui-${family}__track`, node: 'FRAME', selector: `.muxui-${family}__track`, bind: ['fill', 'overlay', 'radius', 'size'], layout: { direction: 'HORIZONTAL' } },
  { id: 'fill', parent: 'track', name: `muxui-${family}__fill`, node: 'FRAME', selector: `.muxui-${family}__fill`, bind: ['fill', 'overlay', 'radius', 'size', 'margin'], when: (variant) => !empty(variant) },
];
