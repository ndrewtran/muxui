import { useState } from 'react';
import { Menu } from '@muxui/react';

function CopyIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M4 16V5a1 1 0 0 1 1-1h11" /></svg>;
}

function EditIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
}

function ArchiveIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" /></svg>;
}

export function ItemIconsMenuExample() {
  const [lastAction, setLastAction] = useState('');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--muxui-semantic-layout-control-gap)' }}>
      <Menu.Root onAction={(item) => setLastAction(item?.id ?? '')}>
        <Menu.Trigger>Page actions</Menu.Trigger>
        <Menu.Popup>
          <Menu.List aria-label="Page actions">
            {/* Every item of this section has an icon, so the labels line up. The icons are decoration: each item is named by its label. */}
            <Menu.Section>
              <Menu.Header>Edit</Menu.Header>
              <Menu.Item id="duplicate" icon={<CopyIcon />}>Duplicate page</Menu.Item>
              <Menu.Item id="rename" icon={<EditIcon />}>Rename page</Menu.Item>
              <Menu.Item id="archive" icon={<ArchiveIcon />}>Archive page</Menu.Item>
            </Menu.Section>
            <Menu.Separator />
            {/* This section has no icons at all, rather than an icon on some items. */}
            <Menu.Section>
              <Menu.Header>Export</Menu.Header>
              <Menu.Item id="pdf">Export as PDF</Menu.Item>
              <Menu.Item id="markdown">Export as Markdown</Menu.Item>
            </Menu.Section>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
      <output>{lastAction}</output>
    </div>
  );
}
