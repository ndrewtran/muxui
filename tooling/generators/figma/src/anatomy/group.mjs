const button = (index) => ({
  id: `button-${index}`, parent: 'controls', name: 'muxui-button', node: 'INSTANCE', of: 'button/Button',
  selector: `.muxui-group > .muxui-button:nth-child(${index})`, bind: [], modes: [{ collection: 'Icon colour', mode: 'Primary' }],
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'group',
  components: [{
    name: 'Group',
    component: 'Group',
    // The library's set has one variant, Default=Default; a record axis needs two values, so this is a standalone component.
    axes: [],
    fixture: { 'aria-label': 'Actions', children: [1, 2, 3].map((index) => ({ $h: 'Button', children: `Action ${index}` })) },
    properties: [{ name: 'Controls', type: 'SLOT', part: 'controls' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-group', bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', previewWidth: 440 } },
      // The Controls slot is the group's own row of children.
      { id: 'controls', parent: 'root', name: 'Controls', node: 'FRAME', selector: '.muxui-group', bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      button(1),
      button(2),
      button(3),
    ],
    preview: [''],
    notes: [
      'The Controls slot holds three Button instances in the Primary icon colour mode, as the library draws it.',
      'The group is a flex row that fills its container; the component takes the library\'s 440px preview width.',
    ],
  }],
};
