/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'link',
  components: [{
    name: 'Link',
    component: 'Link',
    axes: [{ name: 'Current', values: { false: {}, true: { current: true } } }],
    rest: 'idle',
    states: ['idle', 'hovered', 'pressed', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-link',
    fixture: { href: '#', children: 'Link' },
    properties: [{ name: 'Label', type: 'TEXT', part: 'label' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-link', bind: ['radius', 'gap', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'label', parent: 'root', node: 'TEXT', selector: '.muxui-link', bind: ['text'] },
    ],
    preview: ['current=false,state=idle', 'current=false,state=hovered', 'current=false,state=focus-visible', 'current=true,state=idle', 'current=false,state=disabled'],
    notes: ['The link text is the root\'s own text; its underline is the text style\'s decoration.'],
  }],
};
