import { itemSet } from './shared/composites.mjs';

const items = itemSet({
  parent: 'root',
  selector: '.muxui-grid-list__item',
  count: 4,
  item: { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
  cell: { selector: '[role="gridcell"]', name: 'gridcell' },
});
const layouts = { 'stack-vertical': ['stack', 'vertical'], 'stack-horizontal': ['stack', 'horizontal'], 'grid-vertical': ['grid', 'vertical'], 'grid-horizontal': ['grid', 'horizontal'] };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'grid-list',
  components: [{
    name: 'GridList',
    component: 'GridList',
    axes: [{ name: 'Layout', values: Object.fromEntries(Object.entries(layouts).map(([name, [layout, orientation]]) => [name, { layout, orientation }])) }],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'selected', 'multiple-selected', 'disabled', ['selected', 'focus-visible']],
    semantics: { selected: { defaultSelectedIds: ['first'] }, disabled: { disabled: true } },
    scenarios: { 'multiple-selected': { selectionMode: 'multiple', defaultSelectedIds: ['first', 'second'] } },
    stateTarget: '.muxui-grid-list__item:nth-child(1)',
    fixture: { 'aria-label': 'Items', items: [{ id: 'first', label: 'Item 1' }, { id: 'second', label: 'Item 2' }, { id: 'third', label: 'Item 3' }, { id: 'fourth', label: 'Item 4' }] },
    properties: items.properties,
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-grid-list',
        bind: ['fill', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: (variant) => (variant.axes.layout.endsWith('horizontal') ? 'HORIZONTAL' : 'VERTICAL'), previewWidth: 560 },
      },
      ...items.parts,
    ],
    preview: ['layout=stack-vertical,state=idle', 'layout=stack-vertical,state=selected', 'layout=stack-vertical,state=disabled'],
    notes: [
      'The first row\'s gridcell is the Item content slot, as the library draws it; the other rows carry Item 2 to Item 4 texts in their gridcells.',
      'The list is a block that fills its container; the component takes the library\'s 560px preview width.',
      'Grid layouts place cards in CSS grid columns; the record draws them as a single row or column.',
    ],
  }],
};
