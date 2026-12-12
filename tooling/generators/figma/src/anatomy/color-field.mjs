import { SIZE_AXIS, SLOT_FIELD_PROPERTIES, SLOT_FIELD_STATES, slotFieldParts } from './shared/fields.mjs';

const INPUT = '.muxui-color-field .muxui-field-input';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-field',
  components: [{
    name: 'ColorField',
    component: 'ColorField',
    axes: [SIZE_AXIS],
    rest: 'empty',
    // The library has no read-only state here, and an invalid compound with focus.
    states: [...SLOT_FIELD_STATES.filter((state) => state !== 'read-only'), ['invalid', 'focus-visible']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    scenarios: { default: { defaultValue: '#4967D8' } },
    stateTarget: INPUT,
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error' },
    properties: [...SLOT_FIELD_PROPERTIES],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-color-field', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 280 } },
      ...slotFieldParts({
        input: INPUT,
        inputBind: ['fill', 'overlay', 'radius', 'padding', 'size', 'shadow'],
        // An empty ColorField shows no text: it has no placeholder.
        inputParts: [{ id: 'value', parent: 'input', node: 'TEXT', selector: INPUT, bind: ['text'], when: (variant) => Boolean(variant.props.defaultValue) }],
      }),
    ],
    preview: ['size=md,state=empty', 'size=md,state=default', 'size=md,state=focus-visible', 'size=md,state=invalid', 'size=md,state=disabled'],
    notes: [
      'The input is the Input slot; it shows the hex value, and nothing while empty (ColorField has no placeholder).',
      'The description and error are the Description content and Error content slots, as the library draws them.',
      'The field fills its container in CSS; the component takes the library\'s 280px preview width.',
    ],
  }],
};
