import React from 'react';
import { Tree } from '../../src/collections.mjs';
import { Badge } from '../../src/supplemental/badge.ts';
import { Button } from '../../src/button.ts';

const h = React.createElement;

/** A Tree whose rows end in a count, one in an action, so the browser proof can measure the column and press the action. */
export function TreeTrailingFixture() {
  const [presses, setPresses] = React.useState(0);
  const [selected, setSelected] = React.useState([]);
  const [expanded, setExpanded] = React.useState(['reading']);
  const count = (value) => h(Badge, { variant: 'plain' }, String(value));
  const items = [
    {
      id: 'reading',
      label: 'Reading',
      textValue: 'Reading, 12 tabs',
      trailing: count(12),
      children: [
        { id: 'essays', label: 'Essays with a longer name', trailing: count(3) },
        { id: 'papers', label: 'Papers', trailing: h(Button, { size: 'sm', variant: 'ghost', id: 'row-action', onActivate: () => setPresses((value) => value + 1) }, 'Share') },
      ],
    },
    { id: 'archive', label: 'Archive', trailing: count(128) },
    { id: 'plain', label: 'No count' },
  ];
  return h('div', { id: 'trailing-fixture', 'data-presses': presses, 'data-selected-ids': selected.join(','), 'data-expanded-ids': expanded.join(',') },
    h(Tree, { 'aria-label': 'Folders', items, selectedIds: selected, onSelectionChange: setSelected, expandedIds: expanded, onExpandedChange: setExpanded }));
}
