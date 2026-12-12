import { framedText } from './shared/common.mjs';
import { classFrame, classText } from './shared/scenarios.mjs';

const hasRows = (variant) => variant.state !== 'empty';
const columns = [{ id: 'name', label: 'Name' }, { id: 'email', label: 'Email' }, { id: 'role', label: 'Role' }];
// One row of each change: removed, updated (its second column changes), added. The library also draws an unchanged
// row first; it is left out to keep each variant within the applier's script budget.
const rows = [
  { id: 'removed', label: 'Ada', kind: 'removed', values: { name: 'Ada', email: 'ada@example.com', role: 'Admin' } },
  { id: 'updated', label: 'Grace', kind: 'updated', before: { name: 'Grace', email: 'grace@example.com', role: 'Editor' }, after: { name: 'Grace', email: 'grace@example.org', role: 'Editor' } },
  { id: 'added', label: 'Alan', kind: 'added', values: { name: 'Alan', email: 'alan@example.com', role: 'Viewer' } },
];
const cell = (row, column) => `.muxui-data-diff__body > .muxui-data-diff__row:nth-child(${row}) > .muxui-data-diff__cell:nth-child(${column + 1})`;

// The rows each state selects: every change at rest, only the removed row when mixed, none when unselected.
const isSelected = (variant, index) => hasRows(variant) && variant.state !== 'unselected' && (variant.state !== 'mixed' || rows[index - 1].id === 'removed');

/**
 * The selection cell of a row (`row` is the row's selector) with its checkbox drawn as frames, as the library draws it,
 * and, for a selected body row (`index` from 1), the track its ::before draws down the cell's start edge. The header's
 * select-all cell renders without rows too; a body row's only with rows.
 */
function selection(id, parent, row, index) {
  const at = `${row} > .muxui-data-diff__selection`;
  const gate = index ? { when: hasRows } : {};
  return [
    { ...classFrame(id, parent, at, { bind: ['fill', 'overlay', 'padding', 'size'], align: 'CENTER' }), ...gate },
    ...(index ? [{ id: `${id}-track`, parent: id, name: '::before', node: 'FRAME', selector: at, pseudo: 'before', bind: ['stroke'], layout: { placement: 'fill' }, when: (variant) => isSelected(variant, index) }] : []),
    { ...classFrame(`${id}-checkbox`, id, `${at} .muxui-checkbox`, { bind: ['gap', 'size'], align: 'CENTER' }), ...gate },
    { ...classFrame(`${id}-indicator`, `${id}-checkbox`, `${at} .muxui-checkbox__indicator`, { bind: ['fill', 'overlay', 'stroke', 'radius', 'size'], align: 'CENTER' }), ...gate },
  ];
}

/** A body row: its selection cell, then one cell per column; the updated row's second cell shows its before and after values. */
function bodyRow(index) {
  const id = `row-${index}`;
  const row = `.muxui-data-diff__body > .muxui-data-diff__row:nth-child(${index})`;
  const kind = rows[index - 1].kind;
  const parts = [
    { ...classFrame(id, 'body', row, { bind: ['fill', 'overlay', 'stroke'] }), when: hasRows },
    ...selection(`${id}-selection`, id, row, index),
  ];
  columns.forEach((_, column) => {
    const cellId = `${id}-cell-${column + 1}`;
    const at = cell(index, column + 1);
    parts.push({ ...classFrame(cellId, id, at, { bind: ['padding', 'size'], align: 'CENTER' }), when: hasRows });
    // The change marker: a sign, or an icon for an updated row.
    if (column === 0) {
      parts.push({ ...classFrame(`${cellId}-change`, cellId, `${at} .muxui-data-diff__change`, { bind: ['size'], align: 'CENTER' }), when: hasRows });
      if (kind !== 'updated') parts.push({ id: `${cellId}-change-text`, parent: `${cellId}-change`, node: 'TEXT', selector: `${at} .muxui-data-diff__change`, bind: ['text'], when: hasRows });
    }
    if (kind === 'updated' && column === 1) {
      parts.push(
        { ...classFrame(`${cellId}-values`, cellId, `${at} .muxui-data-diff__values`, { bind: ['gap'], align: 'CENTER' }), when: hasRows },
        { ...classFrame(`${cellId}-before`, `${cellId}-values`, `${at} .muxui-data-diff__before`, { bind: ['fill'] }), when: hasRows },
        ...classText(`${cellId}-removed`, `${cellId}-before`, `${at} .muxui-data-diff__removed`, { when: hasRows }),
        { ...classFrame(`${cellId}-after`, `${cellId}-values`, `${at} .muxui-data-diff__after`, { bind: ['fill'] }), when: hasRows },
        ...classText(`${cellId}-added`, `${cellId}-after`, `${at} .muxui-data-diff__added`, { when: hasRows }),
      );
    } else {
      // The first cell's value is a bare text node beside the change marker and the visually hidden row summary.
      parts.push({ id: `${cellId}-text`, parent: cellId, node: 'TEXT', selector: at, bind: ['text'], when: hasRows, ...(column === 0 ? { ownText: true } : {}) });
    }
  });
  return parts;
}

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'data-diff',
  components: [{
    name: 'DataDiff',
    component: 'DataDiff',
    axes: [],
    // Every proposed change starts selected, so the library's rest state is selected.
    rest: 'selected',
    states: ['selected', 'unselected', 'mixed', 'hovered', 'focus-visible', 'pending', 'disabled', 'empty'],
    semantics: { mixed: { defaultSelectedIds: ['removed'] }, pending: { pending: true }, disabled: { disabled: true }, empty: { rows: [] } },
    scenarios: { unselected: { defaultSelectedIds: [] } },
    // Hover lights the first row; focus rings the scrolling viewport, which takes focus and is there without rows too.
    stateTarget: (variant) => (variant.state === 'hovered' ? '.muxui-data-diff__body > .muxui-data-diff__row:nth-child(1)' : '.muxui-data-diff__viewport'),
    fixture: { label: 'Label', description: 'Description', columns, rows, onApply: '$noop' },
    properties: [
      { name: 'Label', type: 'TEXT', part: 'title-text' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Changes content', type: 'SLOT', part: 'viewport' },
      { name: 'Show footer', type: 'BOOLEAN', part: 'footer', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-data-diff', bind: ['fill', 'overlay', 'stroke', 'radius', 'size'], layout: { direction: 'VERTICAL', previewWidth: 680 } },
      classFrame('header', 'root', '.muxui-data-diff__header', { bind: ['fill', 'overlay', 'padding', 'gap'], align: 'CENTER' }),
      ...framedText('title', 'header', '.muxui-data-diff__title'),
      ...framedText('description', 'header', '.muxui-data-diff__description'),
      { ...classFrame('viewport', 'root', '.muxui-data-diff__viewport', { bind: ['stroke'], direction: 'VERTICAL' }), name: 'Changes content' },
      classFrame('table', 'viewport', '.muxui-data-diff__table', { bind: ['size'], direction: 'VERTICAL' }),
      classFrame('head', 'table', '.muxui-data-diff__head', { direction: 'VERTICAL' }),
      classFrame('head-row', 'head', '.muxui-data-diff__head-row'),
      ...selection('head-selection', 'head-row', '.muxui-data-diff__head-row'),
      ...columns.flatMap((_, index) => [
        { ...classFrame(`column-${index + 1}`, 'head-row', `.muxui-data-diff__column:nth-child(${index + 2})`, { bind: ['fill', 'overlay', 'padding'], align: 'CENTER' }) },
        { id: `column-${index + 1}-text`, parent: `column-${index + 1}`, node: 'TEXT', selector: `.muxui-data-diff__column:nth-child(${index + 2})`, bind: ['text'] },
      ]),
      classFrame('body', 'table', '.muxui-data-diff__body', { direction: 'VERTICAL' }),
      ...rows.flatMap((_, index) => bodyRow(index + 1)),
      // Without rows the body holds one row whose cell, spanning every column, shows the empty message.
      { ...classFrame('empty-row', 'body', '.muxui-data-diff__empty-row'), when: (variant) => !hasRows(variant) },
      {
        id: 'empty', parent: 'empty-row', name: 'muxui-data-diff__empty', node: 'FRAME', selector: '.muxui-data-diff__empty', bind: ['padding'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, when: (variant) => !hasRows(variant),
      },
      { id: 'empty-text', parent: 'empty', node: 'TEXT', selector: '.muxui-data-diff__empty', bind: ['text'], when: (variant) => !hasRows(variant) },
      classFrame('footer', 'root', '.muxui-data-diff__footer', { bind: ['fill', 'overlay', 'padding', 'gap'], align: 'CENTER' }),
      ...framedText('totals', 'footer', '.muxui-data-diff__totals'),
      { id: 'apply', parent: 'footer', name: 'muxui-button', node: 'FRAME', selector: '.muxui-data-diff__apply', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true } },
      ...framedText('apply-label', 'apply', '.muxui-data-diff__apply-label'),
    ],
    preview: ['state=selected', 'state=mixed', 'state=pending', 'state=empty'],
    notes: [
      'The fixture shows one removed, one updated and one added row over three columns; every change starts selected. The library also draws an unchanged row first, which the record leaves out so each variant fits the applier\'s script budget.',
      'Unselected is a record scenario (no ids selected at first); mixed, pending, disabled and empty are the catalog states. Empty keeps the header\'s select-all cell and shows the empty message in the body, as React renders it.',
      'Each selection checkbox and the Apply button are drawn as frames, as the library draws them. The check, change and arrow icons are Foundations helpers in the library, which the generator does not plan.',
      'The table is drawn as rows of cells in auto layout; the DataDiff fills its container, so the component takes the library\'s 680px preview width.',
    ],
  }],
};
