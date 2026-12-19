import { TabNav } from '@muxui/react';

export function BasicTabNavExample() {
  return <TabNav aria-label="Queue" value="open" items={[
    { id: 'open', label: 'Open', href: '#open' },
    { id: 'assigned', label: 'Assigned to me', href: '#assigned' },
    { id: 'closed', label: 'Closed', href: '#closed' },
  ]} />;
}
