import { Button, EmptyState } from '@muxui/react';

export function SidePaneEmptyStateExample() {
  return <div style={{ inlineSize: '16rem' }}>
    <EmptyState
      size="sm"
      title="No tabs match"
      description="Try another word, or search every window."
      actions={<Button size="sm" variant="neutral" onActivate={() => {}}>Clear search</Button>}
    />
  </div>;
}
