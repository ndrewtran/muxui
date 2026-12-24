import { createRef } from 'react';
import { Avatar, Menu, Sidebar } from '@muxui/react';
import type { SidebarNavTileProps, SidebarNavTileVariant } from '@muxui/react';

const toggleRef = createRef<HTMLButtonElement>();
const sectionRef = createRef<HTMLLIElement>();

const controlled = (
  <Sidebar.Provider collapsed={false} onCollapsedChange={(collapsed: boolean) => void collapsed} shortcut="b">
    <Sidebar.Toggle ref={toggleRef} size="sm" aria-label="Fold navigation" />
    <Sidebar.Root aria-label="Workspace">
      <Sidebar.NavList>
        <Sidebar.Section ref={sectionRef} label="Projects">
          <Sidebar.NavItem href="/overview">Overview</Sidebar.NavItem>
        </Sidebar.Section>
      </Sidebar.NavList>
    </Sidebar.Root>
  </Sidebar.Provider>
);
const uncontrolled = <Sidebar.Provider defaultCollapsed><Sidebar.Toggle /></Sidebar.Provider>;
// Category, block, and variant: entries nest through `items`, and each group is controlled or uncontrolled.
const nested = (
  <Sidebar.NavItem
    href="/catalog"
    expanded
    onExpandedChange={(expanded: boolean) => void expanded}
    items={[
      { id: 'button', label: 'Button', href: '/catalog/button', defaultExpanded: true, items: [{ label: 'Primary', href: '/catalog/button/primary', current: true }] },
      { label: <em>Group</em>, items: [{ label: 'Leaf', href: '/catalog/leaf' }] },
    ]}
  >
    Catalog
  </Sidebar.NavItem>
);
void controlled;
void uncontrolled;
void nested;

// @ts-expect-error A Section needs a visible label for its nested list.
const unlabelled = <Sidebar.Section><Sidebar.NavItem href="/">Home</Sidebar.NavItem></Sidebar.Section>;
// @ts-expect-error The collapsed callback receives a boolean.
const wrongCallback = <Sidebar.Provider onCollapsedChange={(collapsed: string) => void collapsed} />;
void unlabelled;
void wrongCallback;
// @ts-expect-error An entry without items is a link and needs an href.
const leafWithoutHref = <Sidebar.NavItem items={[{ label: 'Nowhere' }]}>Group</Sidebar.NavItem>;
// @ts-expect-error The expanded callback receives a boolean.
const wrongExpanded = <Sidebar.NavItem onExpandedChange={(expanded: string) => void expanded}>Group</Sidebar.NavItem>;
void leafWithoutHref;
void wrongExpanded;

const compact = <Sidebar.Root aria-label="Workspace" density="compact" />;
// @ts-expect-error Density is default or compact.
const wrongDensity = <Sidebar.Root aria-label="Workspace" density="dense" />;
void compact;
void wrongDensity;

// The Account options button opens the AccountMenu child, which takes Menu items or a list of items.
const accountRef = createRef<HTMLDivElement>();
const account = (
  <Sidebar.AccountCard name="Ada" email="ada@example.com" status="online">
    <Sidebar.AccountMenu ref={accountRef} className="account-menu" onAction={(item) => void item?.id}>
      <Menu.Item id="profile">Profile</Menu.Item>
      <Menu.Separator />
      <Menu.Item id="sign-out">Sign out</Menu.Item>
    </Sidebar.AccountMenu>
  </Sidebar.AccountCard>
);
const accountItems = <Sidebar.AccountMenu items={[{ id: 'profile', label: 'Profile' }]} />;
void account;
void accountItems;
// AccountMenu supports items, children, onAction and className, which the catalog record lists. Nothing else of Menu's list props reaches it.
// @ts-expect-error onSelect is not an AccountMenu prop; onAction reports the chosen item.
const accountSelect = <Sidebar.AccountMenu items={['Profile']} onSelect={() => undefined} />;
// @ts-expect-error The menu is not disabled on its own; the card owns its button.
const accountDisabled = <Sidebar.AccountMenu items={['Profile']} disabled />;
void accountSelect;
void accountDisabled;
// @ts-expect-error The card needs the name it shows.
const nameless = <Sidebar.AccountCard email="ada@example.com" />;
void nameless;

// A row's own action, a folding Section, icons on nested entries, the nav landmark, the group break and the foot.
const dividerRef = createRef<HTMLLIElement>();
const footerRef = createRef<HTMLDivElement>();
const listRef = createRef<HTMLUListElement>();
const rows = (
  <Sidebar.Root aria-label="Workspace">
    <Sidebar.NavList ref={listRef} navLabel="Workspace">
      <Sidebar.Section label="Projects" collapsible defaultExpanded={false} onExpandedChange={(expanded: boolean) => void expanded}>
        <Sidebar.NavItem href="/atlas" className="pinned" action={<button type="button" aria-label="Pin Atlas" />} items={[{ href: '/atlas/brief', label: 'Brief', icon: () => null }]}>Atlas</Sidebar.NavItem>
        <Sidebar.NavDivider ref={dividerRef} />
      </Sidebar.Section>
    </Sidebar.NavList>
    <Sidebar.Footer ref={footerRef}>Help</Sidebar.Footer>
  </Sidebar.Root>
);
void rows;
// Rows with a picture of any element, and the Provider setting that lines the other labels up with them.
const pictured = (
  <Sidebar.Provider pictures>
    <Sidebar.NavItem href="/atlas" picture={<Avatar.Root size="sm"><Avatar.Fallback>A</Avatar.Fallback></Avatar.Root>}>Atlas</Sidebar.NavItem>
  </Sidebar.Provider>
);
void pictured;
// @ts-expect-error A nested entry takes an icon, not a picture.
const nestedPicture = <Sidebar.NavItem items={[{ label: 'Brief', href: '/brief', picture: <span /> }]}>Atlas</Sidebar.NavItem>;
// @ts-expect-error The setting belongs to the Provider, which reaches the column and the drawer.
const rootPictures = <Sidebar.Root aria-label="Workspace" pictures />;
void nestedPicture;
void rootPictures;
// A tile needs a title and a destination alone, and takes two more lines, a picture and a colour.
const variant: SidebarNavTileVariant = 'cover';
const tileProps: SidebarNavTileProps = { href: '/walk', title: 'Lantern walk' };
const tiles = (
  <Sidebar.NavList>
    <Sidebar.NavTile {...tileProps} />
    <Sidebar.NavTile href="/walk" title="Lantern walk" description={<em>Saturday</em>} meta={48} picture={<img src="/walk.png" alt="" />} color="#343d78" variant={variant} current external className="event" />
  </Sidebar.NavList>
);
void tiles;
// @ts-expect-error A tile is a link, so it needs a destination.
const tileWithoutHref = <Sidebar.NavTile title="Lantern walk" />;
// @ts-expect-error The title names the tile and its tooltip, so it is a string.
const tileNodeTitle = <Sidebar.NavTile href="/walk" title={<b>Lantern walk</b>} />;
// @ts-expect-error A tile has one of three variants.
const tileVariant = <Sidebar.NavTile href="/walk" title="Lantern walk" variant="quiet" />;
// @ts-expect-error A tile takes no action; a NavItem does.
const tileAction = <Sidebar.NavTile href="/walk" title="Lantern walk" action={<button type="button" />} />;
void tileWithoutHref;
void tileNodeTitle;
void tileVariant;
void tileAction;
// @ts-expect-error The landmark's name is a string.
const wrongNavLabel = <Sidebar.NavList navLabel={<b>Workspace</b>} />;
// @ts-expect-error The Section's expanded callback receives a boolean.
const wrongSection = <Sidebar.Section label="Projects" collapsible onExpandedChange={(expanded: string) => void expanded} />;
void wrongNavLabel;
void wrongSection;
