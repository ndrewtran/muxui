import { marginFrame } from './shared/common.mjs';
import { controlParts, fieldProperties, fieldTexts, OPTIONS, SIZE_AXIS } from './shared/fields.mjs';

const texts = fieldTexts('root');
const isSelected = (variant) => /(^|-)selected$/u.test(variant.state ?? '');
// The control row draws the field's box; the input inside it is transparent.
const [input, placeholder, value] = controlParts('input', 'control', '.muxui-combo-box .muxui-field-input', {
  empty: (variant) => !isSelected(variant),
  filled: isSelected,
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'combo-box',
  components: [{
    name: 'ComboBox',
    component: 'ComboBox',
    axes: [SIZE_AXIS],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'selected', 'disabled', 'invalid', 'open', ['open', 'selected'], 'open-grouped', ['invalid', 'focus-visible'], 'open-field', ['invalid', 'open-field']],
    // No prop opens the list (it opens on typing or the trigger), so the open states render the closed field.
    semantics: { disabled: { disabled: true }, invalid: { invalid: true }, open: {} },
    scenarios: { selected: { defaultSelectedId: 'one' }, 'open-grouped': {}, 'open-field': {} },
    stateTarget: '.muxui-combo-box__control',
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error', placeholder: 'Placeholder', items: OPTIONS },
    properties: fieldProperties({ error: 'Error message' }),
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-combo-box', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      ...texts.label,
      { id: 'control', parent: 'root', name: 'muxui-combo-box__control', node: 'FRAME', selector: '.muxui-combo-box__control', bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      input,
      placeholder,
      value,
      // The trigger button; its arrow is a Foundations helper, which the generator does not plan.
      marginFrame('trigger-margin', 'control', 'muxui-button', '.muxui-combo-box__trigger'),
      { id: 'trigger', parent: 'trigger-margin', name: 'muxui-button', node: 'FRAME', selector: '.muxui-combo-box__trigger', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
      { id: 'focus-outline', parent: 'control', name: 'Focus outline', node: 'FRAME', selector: '.muxui-combo-box__control', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      ...texts.description,
      ...texts.error,
    ],
    preview: ['size=md,state=default', 'size=md,state=selected', 'size=md,state=focus-visible', 'size=md,state=invalid', 'size=md,state=disabled'],
    notes: [
      'The control row draws the field\'s box around the input and the trigger button; the button\'s margin is a Margin / muxui-button frame, as the library draws it.',
      'The trigger\'s arrow is a Foundations helper, left out.',
      'The open list is not drawn: ComboBox opens on typing or its trigger, and no prop opens it for a fixture.',
      'The field fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
