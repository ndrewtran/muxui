import React from 'react';
import { Tabs } from '../../src/tabs.ts';
import { TabNav } from '../../src/supplemental/tab-nav.ts';

const h = React.createElement;
const labels = (count) => ['Overview', 'Activity', 'Members', 'Billing', 'Usage', 'Settings', 'Security', 'Audit', 'Exports', 'Archive'].slice(0, count);

// Overflow rows on a 390px phone width, as Tabs and as TabNav: two tabs that fit and ten that do not, across and down,
// plus a right-to-left row. The first tab is selected, so every row starts scrolled to its start.
export const OVERFLOW_ROWS = ['tabs', 'nav'].flatMap((kind) => [
  { id: `${kind}-fits`, kind, count: 2, orientation: 'horizontal' },
  { id: `${kind}-overflows`, kind, count: 10, orientation: 'horizontal' },
  { id: `${kind}-fits-vertical`, kind, count: 2, orientation: 'vertical' },
  { id: `${kind}-overflows-vertical`, kind, count: 10, orientation: 'vertical' },
  { id: `${kind}-overflows-rtl`, kind, count: 10, orientation: 'horizontal', dir: 'rtl' },
]);

function Row({ id, kind, count, orientation }) {
  const names = labels(count);
  if (kind === 'nav') {
    const items = names.map((label) => ({ id: label.toLowerCase(), label, href: `#${id}-${label.toLowerCase()}` }));
    return h(TabNav, { 'aria-label': id, variant: 'overflow', orientation, items, value: items[0].id });
  }
  const items = names.map((label) => ({ id: label.toLowerCase(), label, panel: h('p', null, label) }));
  return h(Tabs, { 'aria-label': id, variant: 'overflow', orientation, items, defaultValue: items[0].id });
}

export function OverflowEndsFixture() {
  React.useEffect(() => { document.documentElement.dataset.overflowEndsHydrated = 'true'; }, []);
  return h('main', { style: { inlineSize: '390px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' } },
    OVERFLOW_ROWS.map((row) => h('div', { key: row.id, id: row.id, dir: row.dir, className: row.orientation === 'vertical' ? 'overflow-ends-vertical' : undefined }, h(Row, row))));
}
