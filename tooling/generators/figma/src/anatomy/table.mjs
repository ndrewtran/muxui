const column = (key) => `.muxui-table__header th[data-key="${key}"]`;
const row = (key) => `.muxui-table__body > .muxui-table__row[data-key="${key}"]`;
const nameCell = (key) => `${row(key)} > [role="rowheader"]`;
const roleCell = (key) => `${row(key)} > [role="gridcell"]:last-child`;
const ROW_BIND = ['fill', 'overlay', 'stroke', 'padding', 'size', 'shadow'];
const CELL_BIND = ['fill', 'stroke', 'padding', 'size'];
const sorted = (direction) => ({ sortDescriptor: { column: 'name', direction } });

/** A body row: its name cell and its role cell, each a frame holding its text. The first row's role cell is the Cell content slot. */
function rowParts(key, { slot = false } = {}) {
  return [
    { id: key, parent: 'body', name: 'muxui-table__row', node: 'FRAME', selector: row(key), bind: ROW_BIND, layout: { direction: 'HORIZONTAL' } },
    { id: `${key}-name`, parent: key, name: 'muxui-table__cell', node: 'FRAME', selector: nameCell(key), bind: CELL_BIND, layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
    { id: `${key}-name-text`, parent: `${key}-name`, node: 'TEXT', selector: nameCell(key), bind: ['text'] },
    { id: `${key}-role`, parent: key, name: slot ? 'Cell content' : 'muxui-table__cell', node: 'FRAME', selector: roleCell(key), bind: CELL_BIND, layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
    { id: `${key}-role-text`, parent: `${key}-role`, node: 'TEXT', selector: roleCell(key), bind: ['text'] },
  ];
}

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'table',
  components: [{
    name: 'Table',
    component: 'Table',
    axes: [
      { name: 'Sort', values: { unsorted: {}, ascending: sorted('ascending'), descending: sorted('descending') } },
      { name: 'Selection', values: { none: {}, selected: { selectionMode: 'single', defaultSelectedIds: ['first'] } } },
    ],
    rest: 'idle',
    states: [
      'idle', 'hovered', 'focus-visible', 'selected', 'multiple-selected', 'disabled',
      ['column-name', 'focus-visible'], ['column-role', 'focus-visible'], ['cell-name', 'focus-visible'], ['cell-role', 'focus-visible'], ['row', 'focus-visible'],
    ],
    semantics: { selected: { selectionMode: 'single', defaultSelectedIds: ['first'] }, disabled: { disabled: true } },
    scenarios: { 'multiple-selected': { selectionMode: 'multiple', defaultSelectedIds: ['first', 'second'] } },
    targets: { 'column-name': column('name'), 'column-role': column('role'), 'cell-name': nameCell('first'), 'cell-role': roleCell('first'), row: row('first') },
    // The first row carries hover and focus unless a target names another part.
    stateTarget: row('first'),
    fixture: {
      'aria-label': 'People',
      columns: [{ id: 'name', label: 'Name', isRowHeader: true, sortable: true }, { id: 'role', label: 'Role' }],
      rows: [{ id: 'first', name: 'Ada', role: 'Engineer' }, { id: 'second', name: 'Grace', role: 'Admiral' }, { id: 'third', name: 'Margaret', role: 'Director' }],
    },
    properties: [
      { name: 'Column 1', type: 'TEXT', part: 'column-name-text' },
      { name: 'Column 2', type: 'TEXT', part: 'column-role-text' },
      { name: 'Row 1 name', type: 'TEXT', part: 'first-name-text' },
      { name: 'Cell content', type: 'SLOT', part: 'first-role' },
      { name: 'Row 2 name', type: 'TEXT', part: 'second-name-text' },
      { name: 'Row 2 role', type: 'TEXT', part: 'second-role-text' },
      { name: 'Row 3 name', type: 'TEXT', part: 'third-name-text' },
      { name: 'Row 3 role', type: 'TEXT', part: 'third-role-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-table', bind: ['fill', 'stroke', 'radius', 'size'], layout: { direction: 'VERTICAL', previewWidth: 560 } },
      { id: 'header', parent: 'root', name: 'muxui-table__header', node: 'FRAME', selector: '.muxui-table__header', bind: ['fill', 'stroke', 'shadow'], layout: { direction: 'VERTICAL' } },
      { id: 'header-row', parent: 'header', name: 'row', node: 'FRAME', selector: '.muxui-table__header > tr', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'column-name', parent: 'header-row', name: 'muxui-table__column', node: 'FRAME', selector: column('name'), bind: ['fill', 'stroke', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'column-name-content', parent: 'column-name', name: 'muxui-table__column-content', node: 'FRAME', selector: `${column('name')} .muxui-table__column-content`, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'column-name-text', parent: 'column-name-content', node: 'TEXT', selector: `${column('name')} .muxui-table__column-content`, bind: ['text'] },
      { id: 'column-role', parent: 'header-row', name: 'muxui-table__column', node: 'FRAME', selector: column('role'), bind: ['fill', 'stroke', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'column-role-text', parent: 'column-role', node: 'TEXT', selector: column('role'), bind: ['text'] },
      { id: 'body', parent: 'root', name: 'muxui-table__body', node: 'FRAME', selector: '.muxui-table__body', bind: [], layout: { direction: 'VERTICAL' } },
      ...rowParts('first', { slot: true }),
      ...rowParts('second'),
      ...rowParts('third'),
    ],
    preview: ['sort=unsorted,selection=none,state=idle', 'sort=ascending,selection=none,state=idle', 'sort=unsorted,selection=selected,state=idle', 'sort=unsorted,selection=none,state=row-focus-visible'],
    notes: [
      'A two-column table, Name (sortable, the row header) and Role, with three rows; the first row\'s role cell is the Cell content slot, as the library draws it.',
      'Sort passes a sort descriptor for the Name column; Selection selects the first row.',
      'Focus targets move focus to a column header, a cell or the first row; plain hover and focus apply to the first row.',
      'The sort icon is a Foundations helper in the library and is left out.',
      'The table fills its container; the component takes the library\'s 560px preview width.',
    ],
  }],
};
