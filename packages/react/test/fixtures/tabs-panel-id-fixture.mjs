import React from 'react';
import { Tabs } from '../../src/tabs.ts';

const h = React.createElement;

/**
 * Tabs beside the elements its items name with `panelId`, which the page draws: the one for the `write` tab stays mounted
 * and is only hidden, and any other exists only while its tab is selected. Tabs takes the selection as `value` when
 * `controlled`, and keeps its own otherwise. Every other prop goes to Tabs.
 */
export function PanelIdPage({ items, controlled = false, defaultValue = items[0].id, onChange, ...props }) {
  const [shown, setShown] = React.useState(defaultValue);
  const change = (id) => { setShown(id); onChange?.(id); };
  return h(React.Fragment, null,
    h(Tabs, { 'aria-label': 'Views', items, onChange: change, ...(controlled ? { value: shown } : { defaultValue }), ...props }),
    items.filter(({ id, panelId }) => panelId !== undefined && (id === 'write' || id === shown)).map(({ id, label, panelId }) => h('div', {
      key: id, id: panelId, role: 'tabpanel', 'aria-label': label, hidden: id !== shown,
    }, id === 'write' ? h('textarea', { 'aria-label': 'Note' }) : 'The note')));
}

/** The Write and Preview items, each naming an element of the page whose id starts with `prefix`. */
export const pageItems = (prefix = 'page') => [
  { id: 'write', label: 'Write', panelId: `${prefix}-write` },
  { id: 'preview', label: 'Preview', panelId: `${prefix}-preview` },
];
