const isFilled = (variant) => variant.state === 'filled';
const field = (props) => ({ $h: 'TextField', label: 'Label', name: 'name', ...props });
const submit = { $h: 'Button', type: 'submit', children: 'Submit' };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'form',
  components: [{
    name: 'Form',
    component: 'Form',
    rest: 'idle',
    axes: [],
    states: ['idle', 'focused', 'filled', 'server-invalid'],
    scenarios: {
      filled: { children: [field({ defaultValue: 'Value' }), submit] },
      // Errors from the application, keyed by field name, as a server would return them.
      'server-invalid': { validationErrors: { name: 'Error' }, children: [field({ defaultValue: 'Value' }), submit] },
    },
    stateTarget: '.muxui-form .muxui-field-input',
    fixture: { children: [field({}), submit] },
    properties: [
      { name: 'Field', type: 'SLOT', part: 'field' },
      { name: 'Submit action', type: 'SLOT', part: 'submit-slot' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-form', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      // The Field slot holds a text field, drawn as frames.
      { id: 'field', parent: 'root', name: 'Field', node: 'FRAME', selector: '.muxui-form .muxui-text-field', bind: ['gap'], layout: { direction: 'VERTICAL' } },
      { id: 'label', parent: 'field', name: 'muxui-field-label', node: 'FRAME', selector: '.muxui-form .muxui-field-label', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'label-text', parent: 'label', node: 'TEXT', selector: '.muxui-form .muxui-field-label', bind: ['text'] },
      {
        id: 'input', parent: 'field', name: 'muxui-field-input', node: 'FRAME', selector: '.muxui-form .muxui-field-input',
        bind: ['fill', 'overlay', 'radius', 'padding', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true },
      },
      { id: 'value', parent: 'input', node: 'TEXT', selector: '.muxui-form .muxui-field-input', bind: ['text'], when: (variant) => isFilled(variant) || variant.state === 'server-invalid' },
      // The input draws its border with an inset outline; the library draws it as a frame over the input.
      { id: 'focus-outline', parent: 'input', name: 'Focus outline', node: 'FRAME', selector: '.muxui-form .muxui-field-input', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      {
        id: 'error', parent: 'field', name: 'muxui-field-error', node: 'FRAME', selector: '.muxui-form .muxui-field-error', bind: [], layout: { direction: 'HORIZONTAL' },
        when: (variant) => variant.state === 'server-invalid',
      },
      { id: 'error-text', parent: 'error', node: 'TEXT', selector: '.muxui-form .muxui-field-error', bind: ['text'], when: (variant) => variant.state === 'server-invalid' },
      { id: 'margin-submit', parent: 'root', name: 'Margin / Submit action', node: 'FRAME', selector: '.muxui-form > .muxui-button', bind: ['margin'], layout: { direction: 'VERTICAL', marginAsPadding: true } },
      { id: 'submit-slot', parent: 'margin-submit', name: 'Submit action', node: 'FRAME', selector: '.muxui-form > .muxui-button', bind: ['radius', 'size'], layout: { direction: 'HORIZONTAL' } },
      { id: 'submit', parent: 'submit-slot', name: 'Submit action', node: 'INSTANCE', of: 'button/Button', selector: '.muxui-form > .muxui-button', bind: [], modes: [{ collection: 'Icon colour', mode: 'Primary' }] },
    ],
    preview: ['state=idle', 'state=focused', 'state=filled', 'state=server-invalid'],
    notes: [
      'The Field slot holds a TextField, drawn as frames as the library draws it; the Submit action slot holds a Button instance in the Primary icon colour mode.',
      'The submit button\'s top margin is drawn as the Margin / Submit action frame.',
      'Server-invalid shows the error the application returns for the field by name.',
      'The form fills its container in CSS; the component takes the library\'s 320px preview width.',
    ],
  }],
};
