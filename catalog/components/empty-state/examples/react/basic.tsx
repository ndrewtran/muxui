import { Button, EmptyState } from '@muxui/react';

function BookmarkGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z" /></svg>;
}

export function BasicEmptyStateExample() {
  return <EmptyState
    icon={<BookmarkGlyph />}
    title="No bookmarks yet"
    description="Bookmark a page to keep it here, or import bookmarks from another browser."
    actions={<>
      <Button onActivate={() => {}}>Import bookmarks</Button>
      <Button variant="ghost" onActivate={() => {}}>Learn more</Button>
    </>}
  />;
}
