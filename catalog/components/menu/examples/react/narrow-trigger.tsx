import { useState } from 'react';
import { Button, Menu } from '@muxui/react';

function ShareIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4" /><path d="m15.4 6.5-6.8 4" /></svg>;
}

export function NarrowTriggerMenuExample() {
  const [lastAction, setLastAction] = useState('');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--muxui-semantic-layout-control-gap)' }}>
      <Button variant="neutral" onActivate={() => undefined}>Edit</Button>
      {/* One trigger for every width: icon and label on a wide page, a square named by its label at the narrow breakpoint. */}
      <Menu.Root onAction={(item) => setLastAction(item?.id ?? '')}>
        <Menu.Trigger iconOnly="narrow" icon={<ShareIcon />}>Share</Menu.Trigger>
        <Menu.Popup>
          <Menu.List aria-label="Share">
            <Menu.Item id="link">Copy link</Menu.Item>
            <Menu.Item id="email">Email</Menu.Item>
            <Menu.Item id="embed">Embed</Menu.Item>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
      <Button onActivate={() => undefined}>Publish</Button>
      <output>{lastAction}</output>
    </div>
  );
}
