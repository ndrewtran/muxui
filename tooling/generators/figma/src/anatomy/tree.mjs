const expanded = (variant) => variant.axes.expansion !== 'collapsed';
const nestedExpanded = (variant) => variant.axes.expansion === 'nested-expanded';
// A selected row's chevron takes the row's text colour (currentColor in CSS), so it is measured on the row.
const selectedFolder = (variant) => /selected/u.test(variant.state);

/**
 * One tree row: item, gridcell and content frames, a chevron toggle for a
 * parent, and the label. `slot` makes the label the Item content slot, as
 * the library draws the first row; otherwise `property` names its text.
 */
function row(id, key, { parent = false, slot = false, when } = {}) {
  const at = `.muxui-tree__item[data-key="${key}"]`;
  const gate = when ? { when } : {};
  const label = `${at} .muxui-tree__item-label`;
  return [
    { id, parent: 'root', name: 'muxui-tree__item', node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size'], layout: { direction: 'HORIZONTAL' }, ...gate },
    { id: `${id}-cell`, parent: id, name: 'gridcell', node: 'FRAME', selector: `${at} > [role="gridcell"]`, bind: [], layout: { direction: 'HORIZONTAL' }, ...gate },
    {
      id: `${id}-content`,
      parent: `${id}-cell`,
      name: 'muxui-tree__item-content',
      node: 'FRAME',
      selector: `${at} .muxui-tree__item-content`,
      bind: ['padding', 'gap', 'size'],
      layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true },
      ...gate,
    },
    ...(parent ? [
      { id: `${id}-toggle`, parent: `${id}-content`, name: 'muxui-tree__toggle', node: 'FRAME', selector: `${at} .muxui-tree__toggle`, bind: ['fill', 'radius', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate },
      { id: `${id}-chevron`, parent: `${id}-toggle`, name: 'Disclosure / Lucide chevron-right', node: 'INSTANCE', of: 'lucide/chevron-right', selector: `${at} .muxui-tree__toggle svg`, bind: ['size', 'text'], measureFrom: (variant) => (key === 'folder' && selectedFolder(variant) ? { color: at } : {}), ...gate },
    ] : []),
    { id: `${id}-label`, parent: `${id}-content`, name: slot ? 'Item content' : 'muxui-tree__item-label', node: 'FRAME', selector: label, bind: parent ? [] : ['margin'], layout: { direction: 'HORIZONTAL' }, ...gate },
    { id: `${id}-text`, parent: `${id}-label`, node: 'TEXT', selector: label, bind: ['text'], ...gate },
  ];
}

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'tree',
  components: [{
    name: 'Tree',
    component: 'Tree',
    axes: [{ name: 'Expansion', values: { collapsed: {}, expanded: { defaultExpandedIds: ['folder'] }, 'nested-expanded': { defaultExpandedIds: ['folder', 'nested-folder'] } } }],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'selected', 'disabled', ['multiple-selected', 'focus-visible']],
    semantics: { selected: { defaultSelectedIds: ['folder'] }, disabled: { disabled: true } },
    scenarios: { 'multiple-selected': { selectionMode: 'multiple', defaultSelectedIds: ['folder', 'root-file'] } },
    // The first row carries the interaction state.
    stateTarget: '.muxui-tree__item[data-key="folder"]',
    fixture: {
      'aria-label': 'Files',
      items: [
        {
          id: 'folder',
          label: 'Folder',
          children: [{ id: 'nested-folder', label: 'Nested folder', children: [{ id: 'nested-file', label: 'Nested file' }] }, { id: 'file', label: 'File' }],
        },
        { id: 'root-file', label: 'Root file' },
      ],
    },
    properties: [
      { name: 'Item content', type: 'SLOT', part: 'folder-label' },
      { name: 'Root file', type: 'TEXT', part: 'root-file-text' },
      { name: 'Nested folder', type: 'TEXT', part: 'nested-folder-text' },
      { name: 'File', type: 'TEXT', part: 'file-text' },
      { name: 'Nested file', type: 'TEXT', part: 'nested-file-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-tree', bind: ['fill', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 320 } },
      ...row('folder', 'folder', { parent: true, slot: true }),
      ...row('nested-folder', 'nested-folder', { parent: true, when: expanded }),
      ...row('nested-file', 'nested-file', { when: nestedExpanded }),
      ...row('file', 'file', { when: expanded }),
      ...row('root-file', 'root-file'),
    ],
    preview: ['expansion=collapsed,state=idle', 'expansion=expanded,state=idle', 'expansion=nested-expanded,state=selected'],
    notes: [
      'The first row\'s label is the Item content slot, as the library draws it; the other rows carry their labels as text properties.',
      'A parent row\'s chevron is a toggle frame holding a Lucide chevron-right instance; React renders it as a ghost IconButton.',
      'The first row carries the interaction state.',
      'The tree is a block that fills its container; the component takes the library\'s 320px preview width.',
    ],
  }],
};
