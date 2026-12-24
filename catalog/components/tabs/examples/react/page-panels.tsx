import { useId, useState } from 'react';
import { Tabs, Text, TextArea } from '@muxui/react';

// Each tab names an element of the page, so Tabs draws the two tabs and no panel.
export function TabsPagePanelsExample() {
  const id = useId();
  const [view, setView] = useState('write');
  const [note, setNote] = useState('The review moves to Thursday.\nBring the draft agenda.');

  return (
    <div style={{ display: 'grid', gap: 'var(--muxui-reference-dimension-space-xs)', maxInlineSize: '32rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text as="h3" variant="heading" size="sm">Meeting note</Text>
        <Tabs
          aria-label="Note view"
          variant="segment"
          size="sm"
          value={view}
          onChange={setView}
          items={[
            { id: 'write', label: 'Write', panelId: `${id}-write` },
            { id: 'preview', label: 'Preview', panelId: `${id}-preview` },
          ]}
        />
      </div>
      {/* Only hidden while Preview shows, so the text area keeps its undo history, its scroll position and its selection. */}
      <div id={`${id}-write`} role="tabpanel" aria-label="Write" hidden={view !== 'write'}>
        <TextArea.Root value={note} onChange={setNote}>
          <TextArea.Label>Note</TextArea.Label>
          <TextArea.TextArea rows={4} />
        </TextArea.Root>
      </div>
      {/* On the page only while it is shown. Nothing inside takes focus, so the panel itself is a Tab stop. */}
      {view === 'preview' ? (
        <div id={`${id}-preview`} role="tabpanel" aria-label="Preview" tabIndex={0}>
          <Text style={{ whiteSpace: 'pre-wrap' }}>{note}</Text>
        </div>
      ) : null}
    </div>
  );
}
