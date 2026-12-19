import React from 'react';
import { TabNav } from '../../src/supplemental/tab-nav.ts';
import { MuxProvider } from '../../src/mux-provider.ts';

const h = React.createElement;
const pages = [
  { id: 'open', label: 'Open', href: '/queue/open' },
  { id: 'assigned', label: 'Assigned to me', href: '/queue/assigned' },
  { id: 'closed', label: 'Closed', href: '/queue/closed' },
];
const many = (id) => ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'].map((label) => ({ id: label.toLowerCase(), label, href: `/${id}/many/${label.toLowerCase()}` }));
const plain = pages.map((page) => ({ ...page, href: `#plain-${page.id}` }));

// Each routed TabNav, by id: its variant, orientation, items, first current item and the style of its nav. The routed
// ones share one MuxProvider whose navigate records the href and moves that TabNav's value, as a router would, and whose
// useHref prefixes every rendered href with /app. Each has its own addresses, so a navigation moves only the TabNav that
// holds the link. The rtl one sits in a right-to-left block.
const routes = (id) => pages.map((page) => ({ ...page, href: `/${id}${page.href}` }));
export const ROUTED = [
  { id: 'underline', variant: 'underline', orientation: 'horizontal', items: routes('underline'), value: 'open' },
  { id: 'segment', variant: 'segment', orientation: 'horizontal', items: routes('segment'), value: 'open' },
  { id: 'pill', variant: 'pill', orientation: 'horizontal', items: routes('pill'), value: 'open' },
  { id: 'overflow', variant: 'overflow', orientation: 'horizontal', items: many('overflow'), value: 'eight', style: { inlineSize: '240px' } },
  { id: 'underline-vertical', variant: 'underline', orientation: 'vertical', items: routes('underline-vertical'), value: 'open' },
  { id: 'segment-vertical', variant: 'segment', orientation: 'vertical', items: routes('segment-vertical'), value: 'open' },
  { id: 'pill-vertical', variant: 'pill', orientation: 'vertical', items: routes('pill-vertical'), value: 'open' },
  { id: 'overflow-vertical', variant: 'overflow', orientation: 'vertical', items: many('overflow-vertical'), value: 'eight', style: { blockSize: '12rem' } },
  { id: 'rtl', variant: 'underline', orientation: 'horizontal', items: routes('rtl'), value: 'assigned', dir: 'rtl' },
  // A narrow row whose list the page lets wrap (tab-nav-support.mjs), with the current link on the first of its lines.
  { id: 'wrapped', variant: 'underline', orientation: 'horizontal', items: [...routes('wrapped'), { id: 'archived', label: 'Archived', href: '/wrapped/queue/archived' }], value: 'open', style: { inlineSize: '240px' }, className: 'tab-nav-wrapped' },
];
/** Every TabNav on the page: the routed ones and the plain one. */
export const TAB_NAV_COUNT = ROUTED.length + 1;

export function TabNavFixture() {
  const [values, setValues] = React.useState(() => Object.fromEntries(ROUTED.map(({ id, value }) => [id, value])));
  const [itemsById, setItemsById] = React.useState(() => Object.fromEntries(ROUTED.map(({ id, items }) => [id, items])));
  React.useEffect(() => {
    window.__tabNavNavigations = [];
    window.__tabNavSet = (id, value) => setValues((current) => ({ ...current, [id]: value }));
    window.__tabNavSetItems = (id, items) => setItemsById((current) => ({ ...current, [id]: items }));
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
    h(MuxProvider, { navigate, useHref: (href) => `/app${href}` },
      ROUTED.map(({ id, variant, orientation, style, dir, className }) => h('div', { key: id, dir, 'data-wrapper': id },
        h(TabNav, { id, 'aria-label': `${id} sections`, variant, orientation, items: itemsById[id], value: values[id], style, className })))),
    // No provider: an ordinary link.
    h(TabNav, { id: 'plain', 'aria-label': 'Plain sections', items: plain, value: 'open' }));
}
