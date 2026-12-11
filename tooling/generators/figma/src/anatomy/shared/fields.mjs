/*
 * Helpers the fields group's records share. A field in the library is a
 * vertical stack of a label, the control and a description, each text in a
 * frame named after its CSS class; the control's border is a "Focus outline"
 * frame over it, as the CSS draws it with an inset outline.
 */
export { framedText } from './common.mjs';

/** The library's field states: rest `idle`, then the interactions and the invalid compound. */
export const FIELD_STATES = Object.freeze(['idle', 'hovered', 'focused', 'disabled', 'invalid', ['invalid', 'focused']]);

/** Content axis: an empty control shows its placeholder, a filled one its value. */
export const contentAxis = (filled) => ({ name: 'Content', values: { empty: {}, filled } });
export const isEmpty = (variant) => variant.axes.content === 'empty';
export const isFilled = (variant) => variant.axes.content === 'filled';
export const isInvalid = (variant) => variant.state?.startsWith('invalid') ?? false;

/**
 * The control: its frame (named after its class), the placeholder when empty,
 * the value when filled, and the "Focus outline" frame that draws its outline.
 */
export function controlParts(id, parent, selector) {
  return [
    {
      id, parent, name: selector.replace(/^\./u, ''), node: 'FRAME', selector,
      bind: ['fill', 'overlay', 'radius', 'padding', 'size', 'shadow'],
      layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true },
    },
    { id: 'placeholder', parent: id, node: 'TEXT', selector, pseudo: 'placeholder', bind: ['text'], when: isEmpty },
    { id: 'value', parent: id, node: 'TEXT', selector, bind: ['text'], when: isFilled },
    { id: 'focus-outline', parent: id, name: 'Focus outline', node: 'FRAME', selector, bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
  ];
}

/** The field's component properties, by the library's names. */
export const fieldProperties = () => [
  { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
  { name: 'Label', type: 'TEXT', part: 'label-text' },
  { name: 'Value', type: 'TEXT', part: 'value' },
  { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
  { name: 'Description', type: 'TEXT', part: 'description-text' },
  { name: 'Error', type: 'TEXT', part: 'error-text' },
  { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
];
