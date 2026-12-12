const isExpanded = (variant) => variant.axes.expanded === 'true';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'disclosure',
  components: [{
    name: 'Disclosure',
    component: 'Disclosure',
    axes: [{ name: 'Expanded', values: { false: {}, true: { defaultExpanded: true } } }],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-disclosure__trigger',
    fixture: { title: 'Title', children: 'Content' },
    // A following Disclosure, so this one is not its parent's last child, which CSS draws without its bottom border.
    after: { $h: 'Disclosure', title: 'Next', children: 'Content' },
    properties: [
      { name: 'Title', type: 'TEXT', part: 'title' },
      { name: 'Content', type: 'SLOT', part: 'content' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-disclosure', bind: ['stroke', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      {
        id: 'trigger', parent: 'root', name: 'muxui-disclosure__trigger', node: 'FRAME', selector: '.muxui-disclosure__trigger',
        bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true },
      },
      { id: 'title', parent: 'trigger', node: 'TEXT', selector: '.muxui-disclosure__trigger', bind: ['text'] },
      // The panel shows only while expanded; its content is the Content slot.
      { id: 'content', parent: 'root', name: 'Content', node: 'FRAME', selector: '.muxui-disclosure__panel-host', bind: ['padding', 'margin'], layout: { direction: 'VERTICAL' }, when: isExpanded },
      { id: 'content-text', parent: 'content', node: 'TEXT', selector: '.muxui-disclosure__panel-host', bind: ['text'], when: isExpanded },
    ],
    preview: ['expanded=false,state=default', 'expanded=true,state=default', 'expanded=false,state=hovered', 'expanded=false,state=focus-visible', 'expanded=false,state=disabled'],
    notes: [
      'The panel renders only while expanded; it is the Content slot.',
      'The disclosure fills its container in CSS; the component takes the library\'s 400px preview width.',
    ],
  }],
};
