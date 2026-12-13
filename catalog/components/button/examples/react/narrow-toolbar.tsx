import { Button } from '@muxui/react';

function UndoIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>;
}

function RedoIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg>;
}

function ArrowRightIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>;
}

export function ButtonNarrowToolbarExample() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--muxui-reference-dimension-space-xs)' }}>
      {/* Icon and label on a wide page; at the narrow breakpoint the label hides visually and still names each Button. */}
      <Button variant="ghost" iconOnly="narrow" icon={<UndoIcon />} onActivate={() => undefined}>Undo</Button>
      <Button variant="ghost" iconOnly="narrow" icon={<RedoIcon />} onActivate={() => undefined}>Redo</Button>
      {/* The main action keeps its label at every width, with a decorative trailing icon after it. */}
      <Button trailingIcon={<ArrowRightIcon />} onActivate={() => undefined}>Publish</Button>
    </div>
  );
}
