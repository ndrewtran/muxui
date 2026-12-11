/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'file-trigger',
  components: [{
    name: 'FileTrigger',
    component: 'FileTrigger',
    axes: [],
    rest: 'idle',
    states: ['idle', 'hovered', 'pressed', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-file-trigger',
    fixture: { children: 'Choose a file' },
    properties: [{ name: 'Trigger content', type: 'SLOT', part: 'content' }],
    parts: [
      {
        id: 'root', node: 'FRAME', selector: '.muxui-file-trigger', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true },
      },
      { id: 'content', parent: 'root', name: 'Trigger content', node: 'FRAME', selector: '.muxui-file-trigger .muxui-button__label', bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'text', parent: 'content', node: 'TEXT', selector: '.muxui-file-trigger .muxui-button__label', bind: ['text'] },
    ],
    preview: ['state=idle', 'state=hovered', 'state=focus-visible', 'state=disabled'],
    notes: [
      'FileTrigger renders a Button; its label is the Trigger content slot, as the library draws it.',
      'The hidden file input is not drawn.',
    ],
  }],
};
