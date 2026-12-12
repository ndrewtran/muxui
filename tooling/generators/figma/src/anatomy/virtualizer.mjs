const ROWS = 7;
const outer = '.muxui-virtualizer > [role="presentation"]';
const placer = (index) => `${outer} > [role="presentation"]:nth-child(${index})`;

// React Aria's two unnamed boxes: one sizes the scroll area, one places each row. The first row is the Row content slot.
const rows = Array.from({ length: ROWS }, (_, offset) => {
  const index = offset + 1;
  const item = `${placer(index)} > .muxui-virtualizer__item`;
  return [
    { id: `placer-${index}`, parent: 'outer', name: 'presentation', node: 'FRAME', selector: placer(index), bind: ['size'], layout: { direction: 'VERTICAL' } },
    {
      id: `row-${index}`,
      parent: `placer-${index}`,
      name: index === 1 ? 'Row content' : 'muxui-virtualizer__item',
      node: 'FRAME',
      selector: item,
      bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'],
      layout: { direction: 'HORIZONTAL', align: 'CENTER' },
    },
    { id: `row-${index}-text`, parent: `row-${index}`, node: 'TEXT', selector: item, bind: ['text'] },
  ];
}).flat();

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'virtualizer',
  components: [{
    name: 'Virtualizer',
    // The library leaves the set unpublished.
    private: true,
    component: 'Virtualizer',
    axes: [],
    rest: 'idle',
    states: ['idle', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-virtualizer',
    fixture: { 'aria-label': 'Rows', height: 240, items: Array.from({ length: 20 }, (_, index) => ({ id: `row-${index + 1}`, label: `Row ${index + 1}` })) },
    properties: [
      { name: 'Row content', type: 'SLOT', part: 'row-1' },
      ...Array.from({ length: ROWS - 1 }, (_, offset) => ({ name: `Row ${offset + 2}`, type: 'TEXT', part: `row-${offset + 2}-text` })),
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-virtualizer', bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      { id: 'outer', parent: 'root', name: 'presentation', node: 'FRAME', selector: outer, bind: [], layout: { direction: 'VERTICAL' } },
      ...rows,
    ],
    preview: ['state=idle', 'state=focus-visible', 'state=disabled'],
    notes: [
      'A stack Virtualizer of 20 rows in a 240px viewport: the record draws the seven rows React renders there.',
      'The first row is the Row content slot, as the library draws it; the others carry Row 2 to Row 7 texts.',
      'The library\'s grid states show a GridList in a grid Virtualizer, another composition; the record draws the row list only.',
      'The viewport fills its container; the component takes the library\'s 320px preview width.',
    ],
  }],
};
