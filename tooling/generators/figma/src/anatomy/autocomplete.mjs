import { controlParts, fieldProperties, fieldTexts, isInvalid, OPTIONS, SIZE_AXIS } from './shared/fields.mjs';

const texts = fieldTexts('search');
const isFilled = (variant) => ['filled', 'open-filtered'].includes(variant.state);
const [input, placeholder, value, outline] = controlParts('input', 'search', '.muxui-autocomplete .muxui-field-input', {
  empty: (variant) => !isFilled(variant),
  filled: isFilled,
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'autocomplete',
  components: [{
    name: 'Autocomplete',
    component: 'Autocomplete',
    axes: [SIZE_AXIS],
    rest: 'default',
    states: ['default', 'hovered', 'filled', 'disabled', 'invalid', 'open', 'open-filtered', ['invalid', 'focus-visible'], 'open-field'],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    // No prop opens the suggestions (typing or a pointer press does), so the open states render the closed field.
    scenarios: { filled: { defaultValue: 'Option' }, open: {}, 'open-filtered': { defaultValue: 'Option' }, 'open-field': {} },
    stateTarget: '.muxui-autocomplete .muxui-field-input',
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error', placeholder: 'Placeholder', items: OPTIONS },
    properties: fieldProperties({ error: 'Error message' }),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-autocomplete', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      // The search field holds the label, input and description; it is a block, so they stack.
      { id: 'search', parent: 'root', name: 'muxui-autocomplete__search', node: 'FRAME', selector: '.muxui-autocomplete__search', bind: ['size'], layout: { direction: 'VERTICAL' } },
      ...texts.label,
      input,
      placeholder,
      value,
      outline,
      ...texts.description,
      ...texts.error,
    ],
    preview: ['size=md,state=default', 'size=md,state=filled', 'size=md,state=invalid', 'size=md,state=disabled'],
    notes: [
      'The search field holds the label, the input and the description, stacked as its block layout draws them.',
      'The suggestions popup is not drawn: it opens on typing or a press, and no prop opens it for a fixture.',
      'The field fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
