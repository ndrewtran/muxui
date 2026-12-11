const action = (index) => ({
  id: `action-${index}`,
  parent: 'actions',
  name: 'muxui-button',
  node: 'INSTANCE',
  of: 'button/Button',
  selector: `.muxui-toolbar > .muxui-button:nth-child(${index})`,
  bind: [],
  modes: [{ collection: 'Icon colour', mode: 'Ghost' }],
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'toolbar',
  components: [{
    name: 'Toolbar',
    component: 'Toolbar',
    axes: [{ prop: 'variant', values: ['contained', 'plain'] }, { prop: 'orientation', values: ['horizontal', 'vertical'] }],
    rest: 'default',
    states: ['default', 'hovered', 'pressed', 'focus-visible'],
    // The first action carries the interaction state.
    stateTarget: '.muxui-toolbar > .muxui-button:nth-child(1)',
    fixture: { 'aria-label': 'Actions', children: [{ $h: 'Button', children: 'Save' }, { $h: 'Button', children: 'Share' }] },
    properties: [{ name: 'Actions', type: 'SLOT', part: 'actions' }],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-toolbar',
        bind: ['fill', 'stroke', 'radius', 'padding', 'gap', 'size'],
        layout: { direction: (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL'), align: 'CENTER', previewWidth: 400 },
      },
      // React has no wrapper around the actions; the slot is drawn on the toolbar and spaces its actions by the toolbar gap.
      { id: 'actions', parent: 'root', name: 'Actions', node: 'FRAME', selector: '.muxui-toolbar', bind: ['gap'], layout: { direction: (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL'), align: 'CENTER' } },
      action(1),
      action(2),
    ],
    preview: ['variant=contained,orientation=horizontal,state=default', 'variant=contained,orientation=horizontal,state=hovered', 'variant=plain,orientation=horizontal,state=default', 'variant=contained,orientation=vertical,state=default'],
    notes: [
      'The actions sit in an Actions slot, as the library draws them: two Button instances in the Ghost icon colour mode.',
      'The first action carries the interaction state.',
      'The toolbar is a block that fills its container; the component takes the library\'s 400px preview width.',
    ],
  }],
};
