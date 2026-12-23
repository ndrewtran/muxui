import { Button } from '@muxui/react';

export function ButtonVariantsExample() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--muxui-reference-dimension-space-xs)', alignItems: 'center' }}>
      <Button variant="outline" size="xs" onActivate={() => undefined}>Outline</Button>
      <Button variant="primary" size="sm" onActivate={() => undefined}>Primary</Button>
      <Button variant="neutral" size="md" onActivate={() => undefined}>Neutral</Button>
      <Button variant="ghost" size="lg" onActivate={() => undefined}>Ghost</Button>
      <Button variant="danger" size="md" onActivate={() => undefined}>Delete</Button>
    </div>
  );
}
