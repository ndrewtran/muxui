import { Badge } from '@muxui/react';

const folders = [
  { name: 'Reading', count: 12 },
  { name: 'Research', count: 4 },
  { name: 'Archive', count: 128 },
];

export function PlainBadgeExample() {
  return <ul style={{ display: 'grid', gap: '0.25rem', inlineSize: '14rem', margin: 0, padding: 0, listStyle: 'none' }}>
    {folders.map(({ name, count }) => <li key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
      {name} <Badge variant="plain" label={`${count} tabs`}>{count}</Badge>
    </li>)}
  </ul>;
}
