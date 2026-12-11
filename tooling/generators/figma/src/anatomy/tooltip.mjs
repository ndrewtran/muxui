/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'tooltip',
  components: [{
    name: 'Tooltip',
    component: 'Tooltip',
    // Open on mount; the tooltip renders in a portal outside the fixture.
    portal: true,
    // The library's set has one variant, Default=Default; a record axis needs two values, so this is a standalone component.
    axes: [],
    fixture: { defaultOpen: true, trigger: { $h: 'Button', children: 'Help' }, content: 'Tooltip' },
    properties: [{ name: 'Content', type: 'TEXT', part: 'text' }],
    parts: [
      // The root hugs its content frame, so the frame has a size; the library draws it without auto layout.
      { id: 'root', node: 'FRAME', selector: '.muxui-tooltip', bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL' } },
      // The surface's padding, on the content frame as the library draws it.
      { id: 'scope', parent: 'root', name: 'muxui-tooltip__scope', node: 'FRAME', selector: '.muxui-tooltip', bind: ['padding'], layout: { direction: 'HORIZONTAL' } },
      { id: 'text', parent: 'scope', node: 'TEXT', selector: '.muxui-tooltip__scope', bind: ['text'] },
    ],
    preview: [''],
    notes: ['The surface only: the trigger is not part of the library component. The fixture opens the Tooltip on mount.'],
  }],
};
