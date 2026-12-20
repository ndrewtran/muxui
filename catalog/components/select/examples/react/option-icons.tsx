import { Select } from '@muxui/react';

function GlobeIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>;
}

function UsersIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 3 6" /></svg>;
}

function LockIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
}

// Every option has an icon, so the labels line up. The icons are decoration: each option is named by its label, and the
// trigger shows only the chosen label.
const visibility = [
  { id: 'public', label: 'Public', icon: <GlobeIcon /> },
  { id: 'team', label: 'Team', icon: <UsersIcon /> },
  { id: 'private', label: 'Private', icon: <LockIcon /> },
];

export function OptionIconsSelectExample() {
  return <Select label="Visibility" name="visibility" items={visibility} defaultValue="team" />;
}
