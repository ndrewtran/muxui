import { useState } from 'react';
import { IconButton, Menu } from '@muxui/react';

function EditIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
}

function MoreHorizontalIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" /></svg>;
}

export function IconTriggerMenuExample() {
  const [lastAction, setLastAction] = useState('');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--muxui-semantic-layout-control-gap)' }}>
      <span>Quarterly report</span>
      <IconButton aria-label="Edit Quarterly report" size="sm"><EditIcon /></IconButton>
      {/* An icon-only trigger is an IconButton: square at its size, ghost by default, and named by its aria-label. */}
      <Menu.Root onAction={(item) => setLastAction(item?.id ?? '')}>
        <Menu.Trigger iconOnly size="sm" aria-label="More actions for Quarterly report"><MoreHorizontalIcon /></Menu.Trigger>
        <Menu.Popup>
          <Menu.List aria-label="More actions for Quarterly report">
            <Menu.Item id="duplicate">Duplicate</Menu.Item>
            <Menu.Item id="share">Share</Menu.Item>
            <Menu.Item id="archive">Archive</Menu.Item>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
      <output>{lastAction}</output>
    </div>
  );
}
