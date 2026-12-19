import React from 'react';
import { Tabs } from '../../src/collections.mjs';

const h = React.createElement;
const items = ['Overview', 'Activity', 'Team'].map((label) => ({ id: label.toLowerCase(), label, panel: `${label} panel` }));

// Each Tabs selects its second tab: the underline ones across and down, an underline one disabled, and the filled
// variants whose selected labels keep their own colours.
export const LABEL_TABS = [
  { id: 'underline' },
  { id: 'underline-vertical', orientation: 'vertical' },
  { id: 'underline-disabled', disabled: true },
  { id: 'pill', variant: 'pill' },
  { id: 'segment', variant: 'segment' },
];

export function TabsUnderlineLabelFixture() {
  React.useEffect(() => {
    document.documentElement.dataset.tabsHydrated = 'true';
  }, []);
  return h('main', { style: { display: 'grid', gap: '24px', justifyItems: 'start' } },
    LABEL_TABS.map(({ id, ...props }) => h(Tabs, { key: id, id, items, defaultValue: 'activity', 'aria-label': id, ...props })));
}
