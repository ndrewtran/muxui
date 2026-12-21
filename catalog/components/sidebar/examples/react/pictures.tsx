import { Avatar, Sidebar } from '@muxui/react';

const icon = (path: string) => ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);
const Home = icon('M4 11l8-7 8 7v9H4z');
const Calendar = icon('M4 6h16v14H4zM4 10h16M8 3v4M16 3v4');
const Settings = icon('M4 8h9M17 8h3M4 16h3M11 16h9M15 5v6M9 13v6');

/** The team's name beside it names the row, so the initials need no name of their own. */
const initials = (text: string) => (
  <Avatar.Root size="sm">
    <Avatar.Fallback>{text}</Avatar.Fallback>
  </Avatar.Root>
);

export function PicturesSidebarExample() {
  return (
    // pictures lines every label up with the ones beside a picture, in the column, its folded rail and a drawer.
    <Sidebar.Provider pictures>
      <div style={{ height: '26rem' }}>
        <Sidebar.Root aria-label="Studio sidebar">
          <Sidebar.NavList navLabel="Studio">
            <Sidebar.NavItem href="#home" icon={Home}>Home</Sidebar.NavItem>
            <Sidebar.NavItem href="#calendar" icon={Calendar}>Calendar</Sidebar.NavItem>
            <Sidebar.Section label="Teams">
              <Sidebar.NavItem href="#ceramics" picture={initials('C')} current>Ceramics</Sidebar.NavItem>
              <Sidebar.NavItem href="#letterpress" picture={initials('L')} badge="3">Letterpress</Sidebar.NavItem>
              <Sidebar.NavItem href="#weaving" picture={initials('W')}>Weaving</Sidebar.NavItem>
            </Sidebar.Section>
          </Sidebar.NavList>
          <Sidebar.Footer>
            <Sidebar.NavList>
              <Sidebar.NavItem href="#settings" icon={Settings}>Settings</Sidebar.NavItem>
            </Sidebar.NavList>
          </Sidebar.Footer>
        </Sidebar.Root>
      </div>
      <Sidebar.Toggle />
    </Sidebar.Provider>
  );
}
