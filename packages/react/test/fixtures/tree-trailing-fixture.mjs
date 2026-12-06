import React from 'react';
import { Tree } from '../../src/collections.mjs';
import { Badge } from '../../src/supplemental/badge.ts';

const h = React.createElement;

/**
 * A Tree whose rows end in a count, so the browser proof can measure the column. One row breaks the contract with a native
 * button in the slot, so the proof can show the slot stays inert whatever it holds.
 */
export function TreeTrailingFixture() {
  const [actions, setActions] = React.useState([]);
  const [selected, setSelected] = React.useState([]);
  const [expanded, setExpanded] = React.useState(['reading']);
  const counts = { reading: 12, essays: 3, archive: 128 };
  const items = [
    {
      id: 'reading',
      label: 'Reading',
      textValue: 'Reading, 12 tabs',
      children: [
        { id: 'essays', label: 'Essays with a longer name' },
        { id: 'papers', label: 'Papers' },
      ],
    },
    { id: 'archive', label: 'Archive', textValue: 'Archive, 128 tabs' },
    // A consumer's own trailing field is item data, and renders nothing.
    { id: 'plain', label: 'No count', trailing: { note: 'consumer data' } },
  ];
  const renderTrailing = (item) => {
    if (item.id === 'papers') return h('button', { type: 'button', id: 'slot-button', onClick: () => { throw new Error('the slot button was pressed'); } }, 'Pin');
    return counts[item.id] === undefined ? null : h(Badge, { variant: 'plain' }, String(counts[item.id]));
  };
  return h('div', { id: 'trailing-fixture', 'data-actions': actions.join(','), 'data-selected-ids': selected.join(','), 'data-expanded-ids': expanded.join(',') },
    h(Tree, { 'aria-label': 'Folders', items, renderTrailing, selectedIds: selected, onSelectionChange: setSelected, expandedIds: expanded, onExpandedChange: setExpanded, onAction: (item) => setActions((value) => [...value, item?.id]) }));
}
