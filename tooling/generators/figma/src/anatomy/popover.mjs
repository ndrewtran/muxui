const schemes = { Default: undefined, 'scoped-dark': 'Dark', 'scoped-light': 'Light' };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'popover',
  components: [{
    name: 'Popover',
    component: 'Popover',
    // Open on mount; the surface renders in a portal outside the fixture.
    portal: true,
    // The library names this axis Default; a scoped Popover sets its Colour mode on the component.
    axes: [{ name: 'Default', values: { Default: {}, 'scoped-dark': { colorScheme: 'dark' }, 'scoped-light': { colorScheme: 'light' } } }],
    fixture: { 'aria-label': 'Popover', defaultOpen: true, trigger: { $h: 'Button', children: 'Open' }, children: { $h: 'p', children: 'Content' } },
    properties: [{ name: 'Content', type: 'SLOT', part: 'content' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-popover', bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], modes: [{ collection: 'Colour', mode: (variant) => schemes[variant.axes.default] }] },
      // The surface's padding: the root has no auto layout in the library, so its slot carries it.
      { id: 'content', parent: 'root', name: 'Content', node: 'FRAME', selector: '.muxui-popover', bind: ['padding'], layout: { direction: 'VERTICAL' } },
      { id: 'paragraph', parent: 'content', name: 'p', node: 'FRAME', selector: '.muxui-popover > p', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'text', parent: 'paragraph', node: 'TEXT', selector: '.muxui-popover > p', bind: ['text'] },
    ],
    preview: ['default=Default', 'default=scoped-dark', 'default=scoped-light'],
    notes: [
      'The surface only: the trigger is not part of the library component. The fixture opens the Popover on mount.',
      'The Content slot holds a paragraph, as the library draws it.',
    ],
  }],
};
