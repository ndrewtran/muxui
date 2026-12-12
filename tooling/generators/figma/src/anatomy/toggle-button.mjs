/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'toggle-button',
  components: [{
    name: 'ToggleButton',
    component: 'ToggleButton',
    axes: [
      { prop: 'variant', name: 'Kind', values: ['default', 'quiet'] },
      { prop: 'size', values: ['sm', 'md', 'lg'], default: 'md' },
      { name: 'Selected', values: { false: {}, true: { defaultSelected: true } } },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'pressed', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-toggle-button',
    fixture: { children: 'Toggle' },
    properties: [{ name: 'Label', type: 'TEXT', part: 'label' }],
    parts: [
      {
        id: 'root', node: 'FRAME', selector: '.muxui-toggle-button', bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true },
      },
      { id: 'label', parent: 'root', node: 'TEXT', selector: '.muxui-toggle-button', bind: ['text'] },
      // The CSS draws the border as an inset outline; the library draws it as a frame over the button.
      { id: 'focus-outline', parent: 'root', name: 'Focus outline', node: 'FRAME', selector: '.muxui-toggle-button', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
    ],
    preview: ['variant=default,size=md,selected=false,state=idle', 'variant=default,size=md,selected=false,state=hovered', 'variant=default,size=md,selected=true,state=idle', 'variant=quiet,size=md,selected=false,state=idle', 'variant=default,size=md,selected=false,state=disabled'],
    notes: ['The 1px outline with a -1px offset is the button border; the library draws it as a Focus outline frame over the button, and so does the record.'],
  }],
};
