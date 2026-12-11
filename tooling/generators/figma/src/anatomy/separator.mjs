/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'separator',
  components: [{
    name: 'Separator',
    component: 'Separator',
    axes: [{ prop: 'orientation', values: ['horizontal', 'vertical'] }],
    fixture: {},
    parts: [{ id: 'root', node: 'FRAME', selector: '.muxui-separator', bind: ['fill', 'size'], layout: { previewWidth: 256 } }],
    preview: ['orientation=horizontal', 'orientation=vertical'],
    notes: ['A horizontal separator fills its container in CSS; the component takes the library\'s 256px preview width.'],
  }],
};
