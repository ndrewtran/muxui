import { fieldProperties, fieldTexts, SIZE_AXIS } from './shared/fields.mjs';

const texts = fieldTexts('root');
const isDecimal = (variant) => variant.axes.format === 'decimal';
const BUTTON = ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'];
const INPUT = '.muxui-number-field .muxui-field-input';
// A stepper is an IconButton: its frame, the label frame inside it and the icon frame (the glyph is a Foundations helper).
const stepper = (id, selector) => [
  { id, parent: 'control', name: 'muxui-button', node: 'FRAME', selector, bind: BUTTON, layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
  { id: `${id}-label`, parent: id, name: 'muxui-button__label', node: 'FRAME', selector: `${selector} .muxui-button__label`, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
  { id: `${id}-icon`, parent: `${id}-label`, name: 'muxui-icon-button__icon', node: 'FRAME', selector: `${selector} .muxui-icon-button__icon`, bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
];
// The value text, one part per format so each format's text has its own property.
const valueText = (id, format) => ({ id, parent: 'intrinsic', node: 'TEXT', selector: INPUT, bind: ['text'], when: (variant) => variant.axes.format === format });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'number-field',
  components: [{
    name: 'NumberField',
    component: 'NumberField',
    axes: [
      SIZE_AXIS,
      {
        name: 'Format',
        values: {
          decimal: { defaultValue: 12 },
          currency: { defaultValue: 12, formatOptions: { style: 'currency', currency: 'USD' } },
          percent: { defaultValue: 0.12, formatOptions: { style: 'percent' } },
        },
      },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'focused', 'disabled', 'invalid', ['invalid', 'focused'], 'minimum', 'maximum', ['decrement', 'pressed'], ['increment', 'pressed']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    scenarios: { minimum: { defaultValue: 0, minValue: 0 }, maximum: { defaultValue: 100, maxValue: 100 } },
    targets: { decrement: '.muxui-number-field__decrement', increment: '.muxui-number-field__increment' },
    stateTarget: INPUT,
    // The library shows the limits and the pressed steppers only for decimal values.
    exclude: (variant) => !isDecimal(variant) && ['minimum', 'maximum', 'decrement-pressed', 'increment-pressed'].includes(variant.state),
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error' },
    properties: [
      ...fieldProperties({ placeholder: false }),
      { name: 'Currency value', type: 'TEXT', part: 'currency-value' },
      { name: 'Percent value', type: 'TEXT', part: 'percent-value' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-number-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
      ...texts.label,
      // The control's outline sits outside it (offset 0), so the library hosts the control and its outline in a frame.
      { id: 'host', parent: 'root', name: 'CSS outline host', node: 'FRAME', selector: '.muxui-number-field__control', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'control', parent: 'host', name: 'muxui-number-field__control', node: 'FRAME', selector: '.muxui-number-field__control', bind: ['fill', 'overlay', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL' } },
      ...stepper('decrement', '.muxui-number-field__decrement'),
      { id: 'input', parent: 'control', name: 'muxui-field-input', node: 'FRAME', selector: INPUT, bind: ['fill', 'radius', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true } },
      { id: 'intrinsic', parent: 'input', name: 'Input intrinsic content', node: 'FRAME', selector: INPUT, bind: [], layout: { direction: 'HORIZONTAL' } },
      valueText('value', 'decimal'),
      valueText('currency-value', 'currency'),
      valueText('percent-value', 'percent'),
      ...stepper('increment', '.muxui-number-field__increment'),
      { id: 'focus-outline', parent: 'host', name: 'Focus outline', node: 'FRAME', selector: '.muxui-number-field__control', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      ...texts.description,
      ...texts.error,
    ],
    preview: ['size=md,format=decimal,state=idle', 'size=md,format=currency,state=focused', 'size=md,format=decimal,state=increment-pressed', 'size=md,format=decimal,state=invalid', 'size=md,format=decimal,state=disabled'],
    notes: [
      'The steppers are IconButtons drawn as frames, as the library draws them; their glyphs are Foundations helpers, left out.',
      'The control\'s outline sits outside it, so a CSS outline host frame holds the control and its Focus outline, as in the library.',
      'Each format\'s value text is its own part, so Value, Currency value and Percent value are separate properties.',
      'The field is as wide as its content (fit-content), so the component hugs it.',
    ],
  }],
};
