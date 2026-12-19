import { useState } from 'react';
import { MuxProvider, TabNav } from '@muxui/react';

const sections = [
  { id: 'profile', label: 'Profile', href: '/settings/profile' },
  { id: 'notifications', label: 'Notifications', href: '/settings/notifications' },
  { id: 'billing', label: 'Billing', href: '/settings/billing' },
];

// An app passes its router's navigate and useHref to MuxProvider, and the current route's item as value. Here a
// state stands in for the router, so the indicator slides as the route changes and the page never reloads.
export function RouterTabNavExample() {
  const [path, setPath] = useState('/settings/profile');
  const current = sections.find((section) => section.href === path);
  return <MuxProvider navigate={setPath}>
    <TabNav aria-label="Settings" variant="segment" value={current?.id} items={sections} />
  </MuxProvider>;
}
