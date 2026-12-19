import React from 'react';
import { Tabs } from '../../src/tabs.ts';
import { TabNav } from '../../src/supplemental/tab-nav.ts';
import { Badge } from '../../src/supplemental/badge.ts';

const h = React.createElement;

/** The content colours a tab label's own markup may use, each on a span of the label. */
export const CONTENT_TOKENS = ['strong', 'default', 'label', 'muted', 'label-muted', 'muted-dim', 'secondary', 'faint', 'link', 'link-hover', 'link-pressed'];

/** The Badges a label may hold, by name: soft and solid, neutral and toned. */
export const BADGES = { soft: {}, solid: { variant: 'solid' }, 'soft-brand': { tone: 'brand' }, 'soft-error': { tone: 'error' }, 'solid-brand': { tone: 'brand', variant: 'solid' } };

// A label with secondary text, such as a count, in each content colour, and a count in each Badge.
const label = (text) => h(React.Fragment, null, text, ' ', CONTENT_TOKENS.map((token) => h('span', {
  key: token, 'data-token': token, style: { color: `var(--muxui-semantic-content-${token})` },
}, '128 ')), Object.entries(BADGES).map(([name, props]) => h(Badge, { key: name, 'data-badge': name, ...props }, '12')));
const names = ['Inbox', 'Sent', 'Archive'];

/** The filled variants, as Tabs and as TabNav, each with its first tab selected. */
export const CONTENT_ROWS = ['pill', 'segment', 'overflow'].flatMap((variant) => ['tabs', 'nav'].map((kind) => ({ id: `${kind}-${variant}`, kind, variant })));

function Row({ id, kind, variant }) {
  if (kind === 'nav') {
    const items = names.map((name) => ({ id: name.toLowerCase(), label: label(name), href: `#${id}-${name.toLowerCase()}` }));
    return h(TabNav, { 'aria-label': id, variant, items, value: items[0].id });
  }
  const items = names.map((name) => ({ id: name.toLowerCase(), label: label(name), textValue: name, panel: h('p', null, name) }));
  return h(Tabs, { 'aria-label': id, variant, items, defaultValue: items[0].id });
}

export function SelectedContentFixture() {
  React.useEffect(() => { document.documentElement.dataset.selectedContentHydrated = 'true'; }, []);
  return h('main', { style: { display: 'grid', gap: '16px', justifyItems: 'start' } },
    CONTENT_ROWS.map((row) => h('div', { key: row.id, id: row.id }, h(Row, row))));
}
