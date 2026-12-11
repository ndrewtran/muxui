import { contentAxis, controlParts, FIELD_STATES, fieldProperties, fieldTexts, isFilled, SIZE_AXIS } from './shared/fields.mjs';

const texts = fieldTexts('root');
const isClear = (variant) => variant.state?.startsWith('clear-') ?? false;

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'search-field',
  components: [{
    name: 'SearchField',
    component: 'SearchField',
    axes: [SIZE_AXIS, contentAxis({ defaultValue: 'Value' })],
    rest: 'idle',
    states: [...FIELD_STATES, ['clear', 'hovered'], ['clear', 'pressed'], ['clear', 'focus-visible']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    targets: { clear: '.muxui-search-field__clear' },
    stateTarget: '.muxui-search-field .muxui-field-input',
    // The clear button shows only while the field has text.
    exclude: (variant) => isClear(variant) && !isFilled(variant),
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error', placeholder: 'Placeholder' },
    properties: fieldProperties(),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-search-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...texts.label,
      { id: 'control', parent: 'root', name: 'muxui-search-field__control', node: 'FRAME', selector: '.muxui-search-field__control', bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      ...controlParts('input', 'control', '.muxui-search-field .muxui-field-input'),
      { id: 'clear', parent: 'control', name: 'muxui-search-field__clear', node: 'FRAME', selector: '.muxui-search-field__clear', bind: ['fill', 'overlay', 'stroke', 'radius', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, when: isFilled },
      ...texts.description,
      ...texts.error,
    ],
    preview: ['size=md,content=empty,state=idle', 'size=md,content=filled,state=focused', 'size=md,content=filled,state=clear-hovered', 'size=md,content=empty,state=disabled'],
    notes: [
      'The input and its clear button sit in the control row; the clear button shows only while the field has text.',
      'The clear icon is a Foundations helper, which the generator does not plan; the clear button is drawn without it.',
      'The field fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
