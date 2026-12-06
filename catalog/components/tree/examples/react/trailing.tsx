import { Badge, Tree } from '@muxui/react';

const folder = (id: string, label: string, count: number, children?: { id: string; label: string }[]) => ({
  id,
  label,
  textValue: `${label}, ${count} items`,
  trailing: <Badge variant="plain">{count}</Badge>,
  children,
});

export function TrailingTreeExample() {
  return <Tree aria-label="Bookmarks" defaultExpandedIds={['reading']} items={[
    folder('reading', 'Reading', 2, [{ id: 'essays', label: 'Essays' }, { id: 'papers', label: 'Papers' }]),
    folder('archive', 'Archive', 128),
  ]} />;
}
