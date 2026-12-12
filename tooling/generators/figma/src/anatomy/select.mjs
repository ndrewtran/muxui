import { fieldTexts, OPTIONS, popupParts, SIZE_AXIS, stateIs } from './shared/fields.mjs';

const texts = fieldTexts('root');
// `open` and `open-selected` draw the popup; `open-field` draws only the field in its open state.
const showsPopup = stateIs('open');
const isSelected = (variant) => /(^|-)selected$/u.test(variant.state ?? '');

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'select',
  components: [{
    name: 'Select',
    component: 'Select',
    // An open Select renders its popup in a portal.
    portal: true,
    axes: [SIZE_AXIS],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'selected', 'disabled', 'invalid', 'open', ['open', 'selected'], ['invalid', 'focus-visible'], 'open-field', ['invalid', 'open-field']],
    semantics: { selected: { defaultValue: 'one' }, disabled: { disabled: true }, invalid: { invalid: true }, open: { defaultOpen: true } },
    scenarios: { 'open-field': { defaultOpen: true } },
    stateTarget: '.muxui-select__trigger',
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error', placeholder: 'Placeholder', items: OPTIONS },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
      { name: 'Value', type: 'TEXT', part: 'value' },
      { name: 'Options', type: 'SLOT', part: 'options' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-select', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      ...texts.label,
      { id: 'trigger', parent: 'root', name: 'muxui-select__trigger', node: 'FRAME', selector: '.muxui-select__trigger', bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'SPACE_BETWEEN', centerInMinHeight: true } },
      { id: 'value-frame', parent: 'trigger', name: 'muxui-select__value', node: 'FRAME', selector: '.muxui-select__value', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'placeholder', parent: 'value-frame', node: 'TEXT', selector: '.muxui-select__value', bind: ['text'], when: (variant) => !isSelected(variant) },
      { id: 'value', parent: 'value-frame', node: 'TEXT', selector: '.muxui-select__value', bind: ['text'], when: isSelected },
      // The arrow is a Foundations helper, which the generator does not plan.
      { id: 'focus-outline', parent: 'trigger', name: 'Focus outline', node: 'FRAME', selector: '.muxui-select__trigger', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      ...popupParts({ parent: 'root', popup: '.muxui-select__popup', list: '.muxui-select__list', option: '.muxui-select__option', when: showsPopup }),
      ...texts.description,
      ...texts.error,
    ],
    preview: ['size=md,state=default', 'size=md,state=selected', 'size=md,state=open', 'size=md,state=invalid', 'size=md,state=disabled'],
    notes: [
      'The trigger shows the placeholder, or the selected option\'s text; its arrow is a Foundations helper, left out.',
      'The open states draw the popup below the field, its list as the Options slot; open-field draws only the field in its open state.',
      'The field fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
