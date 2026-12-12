const panel = (id) => `.muxui-resizable__panel[data-muxui-panel-id="${id}"]`;

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'resizable',
  components: [{
    name: 'Resizable',
    component: 'Resizable',
    axes: [{ prop: 'orientation', values: ['horizontal', 'vertical'] }],
    rest: 'idle',
    states: ['idle', 'focus-visible', 'resized', 'disabled'],
    semantics: { disabled: { disabled: true } },
    scenarios: { resized: { defaultSizes: { main: 70, side: 30 } } },
    stateTarget: '.muxui-resizable__handle',
    fixture: {
      'aria-label': 'Workspace',
      // A split view takes the height its container gives it; the library's preview is 240px tall.
      style: { blockSize: '240px' },
      defaultSizes: { main: 50, side: 50 },
      children: [
        { $h: 'ResizablePanel', id: 'main', children: 'Main panel' },
        { $h: 'ResizableHandle', id: 'split', before: 'main', after: 'side', 'aria-label': 'Resize panels' },
        { $h: 'ResizablePanel', id: 'side', children: 'Side panel' },
      ],
    },
    properties: [{ name: 'Main panel', type: 'SLOT', part: 'main' }, { name: 'Side panel', type: 'SLOT', part: 'side' }],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-resizable',
        bind: ['size'],
        layout: { direction: (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL'), previewWidth: 560 },
      },
      { id: 'main', parent: 'root', name: 'Main panel', node: 'FRAME', selector: panel('main'), bind: [], layout: { direction: 'VERTICAL' } },
      { id: 'main-text', parent: 'main', node: 'TEXT', selector: panel('main'), bind: ['text'] },
      { id: 'handle', parent: 'root', name: 'muxui-resizable__handle', node: 'FRAME', selector: '.muxui-resizable__handle', bind: ['fill', 'stroke'], layout: { direction: 'VERTICAL' } },
      { id: 'side', parent: 'root', name: 'Side panel', node: 'FRAME', selector: panel('side'), bind: [], layout: { direction: 'VERTICAL' } },
      { id: 'side-text', parent: 'side', node: 'TEXT', selector: panel('side'), bind: ['text'] },
    ],
    preview: ['orientation=horizontal,state=idle', 'orientation=horizontal,state=focus-visible', 'orientation=horizontal,state=resized'],
    notes: [
      'The two panels are the Main panel and Side panel slots, as the library draws them, each holding its sample text.',
      'Resized moves the handle from an even split to 70/30, through defaultSizes.',
      'The handle\'s grip is a pseudo-element; the record draws the handle only.',
      'The root fills its container in CSS; the component takes the library\'s 560px preview width, and the fixture gives it the library\'s 240px height, as an application\'s layout would.',
    ],
  }],
};
