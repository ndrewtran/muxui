import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'text-field',
  components: [{
    name: 'TextField',
    component: 'TextField',
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }],
    rest: 'idle',
    states: ['idle', 'hovered', 'focused', 'disabled', 'invalid', ['invalid', 'focused']],
    semantics: { disabled: { disabled: true }, invalid: { invalid: true } },
    stateTarget: '.muxui-field-input',
    fixture: { label: 'Label', description: 'Description', defaultValue: 'Value' },
    properties: [
      { name: 'Label', type: 'TEXT', part: 'label' },
      { name: 'Value', type: 'TEXT', part: 'value' },
      { name: 'Description', type: 'TEXT', part: 'description' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: partSelector('text-field', 'root'), bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 208 } },
      { id: 'label', parent: 'root', node: 'TEXT', selector: partSelector('text-field', 'label'), bind: ['text'] },
      {
        id: 'input',
        parent: 'root',
        node: 'FRAME',
        selector: partSelector('text-field', 'input'),
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true },
      },
      { id: 'value', parent: 'input', node: 'TEXT', selector: partSelector('text-field', 'input'), bind: ['text'] },
      { id: 'description', parent: 'root', node: 'TEXT', selector: partSelector('text-field', 'description'), bind: ['text'] },
    ],
    preview: [
      'size=md,state=idle',
      'size=md,state=hovered',
      'size=md,state=focused',
      'size=md,state=invalid',
      'size=md,state=disabled',
    ],
    notes: [
      'The input value is a text child of the input frame, measured on the input element.',
      'The field is 100% wide in CSS; the component takes a fixed 208px preview width and the input fills it.',
      'Pressed does not apply to a text input; the error message part is not modelled in this batch.',
      'The library also has a Content axis (empty, filled, password), Show label and Show description booleans, and Error, Placeholder and Masked value texts; they wait for those fixtures and parts.',
    ],
  }],
};
