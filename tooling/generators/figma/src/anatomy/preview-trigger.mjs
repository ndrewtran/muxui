/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'preview-trigger',
  components: [{
    name: 'PreviewTrigger',
    component: 'PreviewTrigger',
    // Open on mount; the preview renders in a portal outside the fixture.
    portal: true,
    axes: [],
    fixture: { 'aria-label': 'Preview', defaultOpen: true, trigger: { $h: 'a', href: '#preview', children: 'Preview' }, children: { $h: 'p', children: 'Content' } },
    properties: [{ name: 'Content', type: 'SLOT', part: 'content' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-preview-trigger', bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'] },
      // The surface's padding: the root has no auto layout in the library, so its slot carries it.
      { id: 'content', parent: 'root', name: 'Content', node: 'FRAME', selector: '.muxui-preview-trigger', bind: ['padding'], layout: { direction: 'VERTICAL' } },
      { id: 'paragraph', parent: 'content', name: 'p', node: 'FRAME', selector: '.muxui-preview-trigger__content > p', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'text', parent: 'paragraph', node: 'TEXT', selector: '.muxui-preview-trigger__content > p', bind: ['text'] },
    ],
    notes: [
      'The preview only: the trigger is not part of the library component. The fixture opens it on mount.',
      'The Content slot holds a paragraph, as the library draws it; the content wrapper adds no box of its own.',
    ],
  }],
};
