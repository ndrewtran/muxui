import { useState } from 'react';
import { ComboBox } from '@muxui/react';

function CircleIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8" /></svg>;
}

function HalfCircleIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8" /><path d="M12 4v16" /></svg>;
}

function CheckCircleIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>;
}

// Every option has an icon, so the labels line up. The icons are decoration: the input shows the chosen label, and
// typing filters by the label alone.
const statuses = [
  { id: 'backlog', label: 'Backlog', icon: <CircleIcon /> },
  { id: 'in-progress', label: 'In progress', icon: <HalfCircleIcon /> },
  { id: 'done', label: 'Done', icon: <CheckCircleIcon /> },
];

export function OptionIconsComboBoxExample() {
  const [status, setStatus] = useState('');
  return (
    <>
      <ComboBox label="Status" name="status" items={statuses} onSelect={(item) => setStatus(item?.id ?? '')} />
      <output>{status}</output>
    </>
  );
}
