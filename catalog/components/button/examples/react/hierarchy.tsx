import { Button } from '@muxui/react';

const row = { display: 'flex', flexWrap: 'wrap', gap: 'var(--muxui-reference-dimension-space-xs)', alignItems: 'center' } as const;

function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>;
}

export function ButtonHierarchyExample() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--muxui-reference-dimension-space-m)' }}>
      {/* One main action, with lower emphasis for the rest of the group. */}
      <div style={row}>
        <Button onActivate={() => undefined}>Save changes</Button>
        <Button variant="neutral" onActivate={() => undefined}>Cancel</Button>
        <Button variant="ghost" onActivate={() => undefined}>Reset</Button>
      </div>
      {/* A secondary action that needs an edge without a fill takes outline. */}
      <div style={row}>
        <Button variant="outline" icon={<PlusIcon />} onActivate={() => undefined}>Create post</Button>
        <Button onActivate={() => undefined}>Join</Button>
      </div>
      {/* A destructive action that is the main action of its group takes danger. */}
      <div style={row}>
        <Button variant="danger" onActivate={() => undefined}>Delete project</Button>
        <Button variant="neutral" onActivate={() => undefined}>Cancel</Button>
      </div>
      {/* A destructive action among repeated items takes the quieter danger-ghost. */}
      <div style={row}>
        <span>Quarterly report</span>
        <Button variant="danger-ghost" size="sm" onActivate={() => undefined}>Remove</Button>
      </div>
    </div>
  );
}
