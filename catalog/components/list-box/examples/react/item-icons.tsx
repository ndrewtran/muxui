import { useState } from 'react';
import { ListBox } from '@muxui/react';

function InboxIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 13h5l2 3h4l2-3h5" /><path d="M5 5h14l2 8v6H3v-6z" /></svg>;
}

function StarIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" /></svg>;
}

function ArchiveIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" /></svg>;
}

export function ItemIconsListBoxExample() {
  const [selected, setSelected] = useState<string[] | 'all'>(['inbox']);
  return (
    <ListBox aria-label="Mail views" selectedIds={selected} onSelectionChange={setSelected}>
      {/* Every item of this section has an icon, so the labels line up. The icons are decoration: each item is named by its label. */}
      <ListBox.Section title="Folders">
        <ListBox.Item id="inbox" icon={<InboxIcon />}>Inbox</ListBox.Item>
        <ListBox.Item id="starred" icon={<StarIcon />}>Starred</ListBox.Item>
        <ListBox.Item id="archive" icon={<ArchiveIcon />}>Archive</ListBox.Item>
      </ListBox.Section>
      {/* This section has no icons at all, rather than an icon on some items. */}
      <ListBox.Section title="Labels">
        <ListBox.Item id="clients">Clients</ListBox.Item>
        <ListBox.Item id="invoices">Invoices</ListBox.Item>
      </ListBox.Section>
    </ListBox>
  );
}
