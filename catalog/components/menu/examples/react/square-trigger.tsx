import { useState, useSyncExternalStore } from 'react';
import { Menu } from '@muxui/react';

function SortIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21 16-4 4-4-4" /><path d="M17 20V4" /><path d="m3 8 4-4 4 4" /><path d="M7 4v16" /></svg>;
}

function ChevronDownIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
}

// The app's own breakpoint. The server snapshot is the labelled trigger, the form a server-rendered first paint shows.
const COMPACT = '(max-width: 40rem)';
const subscribe = (onChange: () => void) => {
  const query = matchMedia(COMPACT);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export function SquareTriggerMenuExample() {
  const compact = useSyncExternalStore(subscribe, () => matchMedia(COMPACT).matches, () => false);
  const [sort, setSort] = useState('');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--muxui-semantic-layout-control-gap)' }}>
      <Menu.Root onAction={(item) => setSort(item?.id ?? '')}>
        {/* A chevron follows the label on a wide layout; on the compact layout a square, named by its label, hides it. */}
        <Menu.Trigger iconOnly={compact ? 'square' : undefined} icon={<SortIcon />} trailingIcon={<ChevronDownIcon />}>Sort</Menu.Trigger>
        <Menu.Popup>
          <Menu.List aria-label="Sort">
            <Menu.Item id="name">Name</Menu.Item>
            <Menu.Item id="modified">Last modified</Menu.Item>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
      <output>{sort}</output>
    </div>
  );
}
