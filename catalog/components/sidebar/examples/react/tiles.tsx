import { Sidebar } from '@muxui/react';

const icon = (path: string) => ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);
const Home = icon('M4 11l8-7 8 7v9H4z');
const Calendar = icon('M4 6h16v14H4zM4 10h16M8 3v4M16 3v4');

// A lantern in the middle of a plain sky, so it survives every crop. A data URL keeps the example self-contained.
const lantern = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='240'%3E%3Crect width='320' height='240' fill='%235f739f'/%3E%3Cpath d='M160 30v30' stroke='%23fff' stroke-width='6'/%3E%3Crect x='115' y='60' width='90' height='110' rx='30' fill='%23f0b64a'/%3E%3Cpath d='M130 60h60v14h-60zM130 156h60v14h-60z' fill='%23a04a4a'/%3E%3C/svg%3E";

// One of each to compare them. A sidebar of your own uses one variant, since several compete.
const variants = ['edge', 'solid', 'cover'] as const;

export function TilesSidebarExample() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 'var(--muxui-reference-dimension-space-s)' }}>
      {variants.map((variant) => (
        <div key={variant} style={{ inlineSize: '16rem' }}>
          <Sidebar.Root aria-label={`Sidebar with the ${variant} tile`}>
            <Sidebar.NavList>
              <Sidebar.NavItem href="#home" icon={Home} current>Home</Sidebar.NavItem>
              <Sidebar.NavTile
                href="#lantern-walk"
                variant={variant}
                title="Lantern walk"
                description="Saturday at dusk"
                meta="48 places left"
                color="#343d78"
                picture={<img src={lantern} alt="" />}
              />
              <Sidebar.NavItem href="#calendar" icon={Calendar}>Calendar</Sidebar.NavItem>
            </Sidebar.NavList>
          </Sidebar.Root>
        </div>
      ))}
    </div>
  );
}
