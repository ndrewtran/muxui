/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'drop-zone',
  components: [{
    name: 'DropZone',
    component: 'DropZone',
    axes: [],
    rest: 'idle',
    states: ['idle', 'focus-visible', 'drop-target', 'disabled'],
    semantics: { disabled: { disabled: true } },
    // A drag sets the drop target state; the fixture cannot drag, so it sets the attribute React Aria would.
    scenarios: { 'drop-target': {} },
    partEffects: { 'drop-target': [{ part: 'root', attributes: ['data-muxui-state-drop-target'] }] },
    stateTarget: '.muxui-drop-zone',
    fixture: { 'aria-label': 'Upload files', children: 'Drop files here' },
    properties: [{ name: 'Drop content', type: 'SLOT', part: 'content' }],
    parts: [
      {
        id: 'root', node: 'FRAME', selector: '.muxui-drop-zone', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', previewWidth: 440 },
      },
      // The Drop content slot is the zone's own children.
      { id: 'content', parent: 'root', name: 'Drop content', node: 'FRAME', selector: '.muxui-drop-zone', bind: [], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
      { id: 'text', parent: 'content', node: 'TEXT', selector: '.muxui-drop-zone', bind: ['text'] },
    ],
    preview: ['state=idle', 'state=focus-visible', 'state=drop-target', 'state=disabled'],
    notes: [
      'The fixture cannot drag files, so drop-target sets the state attribute a drag would.',
      'The zone fills its container in CSS; the component takes the library\'s 440px preview width.',
    ],
  }],
};
