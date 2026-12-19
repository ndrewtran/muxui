import React from 'react';
import { TabNav } from '../../src/supplemental/tab-nav.ts';
import { MuxProvider } from '../../src/mux-provider.ts';

const h = React.createElement;
const pages = [
  { id: 'open', label: 'Open', href: '/queue/open' },
  { id: 'assigned', label: 'Assigned to me', href: '/queue/assigned' },
  { id: 'closed', label: 'Closed', href: '/queue/closed' },
];
const many = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'].map((label) => ({ id: label.toLowerCase(), label, href: `/many/${label.toLowerCase()}` }));
const plain = pages.map((page) => ({ ...page, href: `#plain-${page.id}` }));

// Each routed TabNav, by id: its variant, orientation, items and first current item. The routed ones share one
// MuxProvider whose navigate records the href and moves that TabNav's value, as a router would. Each has its own
// addresses, so a navigation moves only the TabNav that holds the link.
const routes = (id) => pages.map((page) => ({ ...page, href: `/${id}${page.href}` }));
const ROUTED = [
  { id: 'underline', variant: 'underline', orientation: 'horizontal', items: routes('underline'), value: 'open' },
  { id: 'segment', variant: 'segment', orientation: 'horizontal', items: routes('segment'), value: 'open' },
  { id: 'pill', variant: 'pill', orientation: 'horizontal', items: routes('pill'), value: 'open' },
  { id: 'underline-vertical', variant: 'underline', orientation: 'vertical', items: routes('underline-vertical'), value: 'open' },
  { id: 'segment-vertical', variant: 'segment', orientation: 'vertical', items: routes('segment-vertical'), value: 'open' },
  { id: 'overflow', variant: 'overflow', orientation: 'horizontal', items: many, value: 'eight', width: '240px' },
];

export function TabNavFixture() {
  const [values, setValues] = React.useState(() => Object.fromEntries(ROUTED.map(({ id, value }) => [id, value])));
  React.useEffect(() => {
    window.__tabNavNavigations = [];
    window.__tabNavSet = (id, value) => setValues((current) => ({ ...current, [id]: value }));
    document.documentElement.dataset.tabNavHydrated = 'true';
  }, []);
  const navigate = (href) => {
    window.__tabNavNavigations.push(href);
    for (const { id, items } of ROUTED) {
      const item = items.find((candidate) => candidate.href === href);
      if (item) setValues((current) => ({ ...current, [id]: item.id }));
    }
  };
  return h('main', { style: { display: 'grid', gap: '24px', justifyItems: 'start' } },
    h(MuxProvider, { navigate },
      ROUTED.map(({ id, variant, orientation, items, width }) => h('div', { key: id, style: { width } },
        h(TabNav, { id, 'aria-label': `${id} sections`, variant, orientation, items, value: values[id] })))),
    // No provider: an ordinary link.
    h(TabNav, { id: 'plain', 'aria-label': 'Plain sections', items: plain, value: 'open' }));
}
