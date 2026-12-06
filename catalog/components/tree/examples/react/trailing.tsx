import { Badge, Tree } from '@muxui/react';

const counts: Record<string, number> = { reading: 2, archive: 128 };

export function TrailingTreeExample() {
  return <Tree aria-label="Bookmarks" defaultExpandedIds={['reading']} items={[
    { id: 'reading', label: 'Reading', textValue: 'Reading, 2 items', children: [{ id: 'essays', label: 'Essays' }, { id: 'papers', label: 'Papers' }] },
    { id: 'archive', label: 'Archive', textValue: 'Archive, 128 items' },
  ]} renderTrailing={(item) => item.id && counts[item.id] !== undefined ? <Badge variant="plain">{counts[item.id]}</Badge> : null} />;
}
