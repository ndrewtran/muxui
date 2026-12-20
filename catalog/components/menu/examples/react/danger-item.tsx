import { useState } from 'react';
import { Menu } from '@muxui/react';

function EditIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
}

function LinkIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" /></svg>;
}

function TrashIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;
}

export function DangerItemMenuExample() {
  const [lastAction, setLastAction] = useState('');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--muxui-semantic-layout-control-gap)' }}>
      <Menu.Root onAction={(item) => setLastAction(item?.id ?? '')}>
        <Menu.Trigger>Post actions</Menu.Trigger>
        <Menu.Popup>
          <Menu.List aria-label="Post actions">
            <Menu.Item id="edit" icon={<EditIcon />}>Edit post</Menu.Item>
            <Menu.Item id="copy-link" icon={<LinkIcon />}>Copy link</Menu.Item>
            {/* The destructive item goes last, after a separator. Its label says what it does; the colour only adds a cue. */}
            <Menu.Separator />
            <Menu.Item id="delete" icon={<TrashIcon />} variant="danger">Delete post</Menu.Item>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
      <output>{lastAction}</output>
    </div>
  );
}
