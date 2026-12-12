import { itemSet } from './shared/composites.mjs';

const items = itemSet({
  parent: 'root',
  selector: '.muxui-list-box__item',
  count: 3,
  item: { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
});
const layouts = { 'stack-vertical': ['stack', 'vertical'], 'stack-horizontal': ['stack', 'horizontal'], 'grid-vertical': ['grid', 'vertical'], 'grid-horizontal': ['grid', 'horizontal'] };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'list-box',
  components: [{
    name: 'ListBox',
    component: 'ListBox',
    axes: [{ name: 'Layout', values: Object.fromEntries(Object.entries(layouts).map(([name, [layout, orientation]]) => [name, { layout, orientation }])) }],
    rest: 'idle',
    states: ['idle', 'hovered', 'focus-visible', 'selected', 'multiple-selected', 'disabled', ['selected', 'focus-visible']],
    semantics: { selected: { defaultSelectedIds: ['first'] }, disabled: { disabled: true } },
    scenarios: { 'multiple-selected': { selectionMode: 'multiple', defaultSelectedIds: ['first', 'second'] } },
    stateTarget: '.muxui-list-box__item:nth-child(1)',
    fixture: { 'aria-label': 'Items', items: [{ id: 'first', label: 'Item 1' }, { id: 'second', label: 'Item 2' }, { id: 'third', label: 'Item 3' }] },
    properties: items.properties,
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-list-box',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: (variant) => (variant.axes.layout.endsWith('horizontal') ? 'HORIZONTAL' : 'VERTICAL'), previewWidth: 400 },
      },
      ...items.parts,
    ],
    preview: ['layout=stack-vertical,state=idle', 'layout=stack-vertical,state=selected', 'layout=stack-vertical,state=disabled'],
    notes: [
      'The first item is the Item content slot, as the library draws it; the other two items carry Item 2 and Item 3 texts.',
      'The list is a block that fills its container; the component takes the library\'s 400px preview width.',
      'Grid layouts wrap in CSS; the record draws them as a single row or column.',
    ],
  }],
};
