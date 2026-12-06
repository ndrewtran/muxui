import React from 'react';
import { Tree } from '../../src/collections.mjs';
import { Badge } from '../../src/supplemental/badge.ts';
import { Button } from '../../src/button.ts';

const h = React.createElement;

/**
 * Trees whose rows end in a count or an action, so the browser proof can measure the column and press each kind of action:
 * a Mux UI Button on a leaf and on a collapsed parent, a native button, and Buttons in a disabled item and a disabled Tree.
 */
export function TreeTrailingFixture() {
  const [presses, setPresses] = React.useState({});
  const [actions, setActions] = React.useState(0);
  const [selected, setSelected] = React.useState([]);
  const [expanded, setExpanded] = React.useState(['reading']);
  const press = (id) => () => setPresses((value) => ({ ...value, [id]: (value[id] ?? 0) + 1 }));
  const counts = { reading: 12, essays: 3, archive: 128 };
  const items = [
    {
      id: 'reading',
      label: 'Reading',
      textValue: 'Reading, 12 tabs',
      children: [
        { id: 'essays', label: 'Essays with a longer name' },
        { id: 'papers', label: 'Papers' },
        { id: 'notes', label: 'Notes' },
        { id: 'locked', label: 'Locked', disabled: true },
      ],
    },
    { id: 'drafts', label: 'Drafts', children: [{ id: 'draft', label: 'Draft' }] },
    { id: 'archive', label: 'Archive', textValue: 'Archive, 128 tabs' },
    // A consumer's own trailing field is item data, and renders nothing.
    { id: 'plain', label: 'No count', trailing: { note: 'consumer data' } },
  ];
  const renderTrailing = (item) => {
    if (item.id === 'papers') return h(Button, { size: 'sm', variant: 'ghost', id: 'row-action', onActivate: press('row-action') }, 'Share');
    if (item.id === 'drafts') return h(Button, { size: 'sm', variant: 'ghost', id: 'parent-action', onActivate: press('parent-action') }, 'New');
    if (item.id === 'notes') return h('button', { type: 'button', id: 'native-action', onClick: press('native-action') }, 'Pin');
    if (item.id === 'locked') return h(Button, { size: 'sm', variant: 'ghost', id: 'locked-action', onActivate: press('locked-action') }, 'Open');
    return counts[item.id] === undefined ? null : h(Badge, { variant: 'plain' }, String(counts[item.id]));
  };
  return h('div', { id: 'trailing-fixture', 'data-presses': JSON.stringify(presses), 'data-actions': actions, 'data-selected-ids': selected.join(','), 'data-expanded-ids': expanded.join(',') },
    h(Tree, { 'aria-label': 'Folders', items, renderTrailing, selectedIds: selected, onSelectionChange: setSelected, expandedIds: expanded, onExpandedChange: setExpanded, onAction: () => setActions((value) => value + 1) }),
    h(Tree, { 'aria-label': 'Disabled folders', id: 'disabled-tree', disabled: true, items: [{ id: 'shared', label: 'Shared' }], renderTrailing: () => h(Button, { size: 'sm', variant: 'ghost', id: 'disabled-tree-action', onActivate: press('disabled-tree-action') }, 'Open') }));
}
