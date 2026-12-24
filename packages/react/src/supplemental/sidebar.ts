import React from 'react';
import type { AnchorHTMLAttributes, ChangeEventHandler, ComponentType, CSSProperties, ForwardRefExoticComponent, HTMLAttributes, ReactElement, ReactNode, RefAttributes, RefObject } from 'react';
import { Dialog as AriaDialog, DialogTrigger as AriaDialogTrigger, Focusable as AriaFocusable, MenuTrigger as AriaMenuTrigger } from 'react-aria-components';
import { AriaButton, AriaLink, AriaModal, AriaModalOverlay } from '../substrate.ts';
import type { DialogTriggerProps as AriaDialogTriggerProps } from 'react-aria-components';
import { ClearPressResponder } from 'react-aria/private/interactions/PressResponder';
import XIcon from 'lucide-react/dist/esm/icons/x.mjs';
import SearchIcon from 'lucide-react/dist/esm/icons/search.mjs';
import ChevronDownIcon from 'lucide-react/dist/esm/icons/chevron-down.mjs';
import MenuIcon from 'lucide-react/dist/esm/icons/menu.mjs';
import ChevronsUpDownIcon from 'lucide-react/dist/esm/icons/chevrons-up-down.mjs';
import PanelLeftIcon from 'lucide-react/dist/esm/icons/panel-left.mjs';
import ExternalLinkIcon from 'lucide-react/dist/esm/icons/external-link.mjs';
import type { MuxUICollectionItem, MuxUIItems } from '../collection-items.ts';
import { Menu } from '../menu.ts';
import type { MenuListProps } from '../menu.ts';
import { Tooltip } from '../overlays.ts';
import { IconButton } from './icon-button.ts';
import type { IconButtonProps } from './icon-button.ts';
import { cssColor, customSurface, parseCustomColor } from './custom-color.ts';
import { h, useIsomorphicLayoutEffect, cx, dataState, nativePart } from './part-utils.ts';
import type { PartProps } from './part-utils.ts';
import { sidebarUnreachable, sidebarFocusFirst, sidebarHandoff, SidebarDrawerExit, useDrawerMotion } from './navigation-drawer.ts';
import { useMuxLabels } from '../mux-labels.ts';

/**
 * The props Mux UI defines for Sidebar.Root, the compound's root; the catalog's web.react API is derived from
 * this type (Decision 0031). Provider, Search, NavList, Section, NavItem, NavTile, NavButton, AccountCard, AccountMenu,
 * MobileTrigger and FeatureCard define theirs in the OwnProps types below, and Toggle, Header, Divider, NavDivider and Footer define none.
 * They are type literals, not interfaces, so the public props types stay assignable to Record<string, unknown>.
 */
type SidebarOwnProps = {
  /** Removes the border on the column's edge. */
  hideBorder?: boolean;
  /** `compact` tightens nav rows, gaps, section labels, and nesting; text sizes and focus rings are unchanged. */
  density?: 'default' | 'compact';
};

/** The props Mux UI defines for Sidebar.Provider; its API is the provider entry in the catalog's partApis. */
type SidebarProviderOwnProps = {
  /** Folded state; supply it with `onCollapsedChange` to control the rail. */
  collapsed?: boolean;
  /** Whether the rail starts folded, when it controls itself. */
  defaultCollapsed?: boolean;
  /** Called with the new folded state each time the rail folds or unfolds. */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** A key that toggles the rail with Cmd on macOS or Ctrl elsewhere; ignored while typing in a text field or editor. */
  shortcut?: string;
  /**
   * Set it when rows show pictures: every top-level row's label then starts where a label beside a `picture` does, open,
   * folded and in the MobileTrigger's drawer, whether or not a row has a picture yet.
   */
  pictures?: boolean;
};

/** The props Mux UI defines for Sidebar.Search; its API is the search entry in the catalog's partApis. */
type SidebarSearchOwnProps = {
  /** The input's placeholder and accessible name; folded, it also names the button that unfolds the rail. Defaults to the `sidebarSearch` label (Search). */
  placeholder?: string;
  /** The input's value, when the caller controls it. */
  value?: string;
  /** Called with the change event of the input each time its value changes. */
  onChange?: ChangeEventHandler<HTMLInputElement>;
};

/** The props Mux UI defines for Sidebar.NavList; its API is the nav-list entry in the catalog's partApis. */
type SidebarNavListOwnProps = {
  /** Wraps the list in a `nav` landmark with this accessible name. Without it the list has no landmark of its own. */
  navLabel?: string;
};

/** The props Mux UI defines for Sidebar.Section; its API is the section entry in the catalog's partApis. */
// The open-state fields repeat SidebarExpandedProps, which the derivation does not read through an intersection.
type SidebarSectionOwnProps = {
  /** The section's visible heading, which also names its list. */
  label: ReactNode;
  /** Makes the heading a button that shows and hides the section's items. A folded rail shows every section's items and no button. */
  collapsible?: boolean;
  /** Whether a collapsible section is open, when the caller controls it. */
  expanded?: boolean;
  /** Whether a collapsible section starts open, when it controls itself. */
  defaultExpanded?: boolean;
  /** Called with the new open state each time a collapsible section opens or closes. */
  onExpandedChange?: (expanded: boolean) => void;
};

/** The icon a nav item or button draws: a component that takes a class name, such as one from an icon library. */
type SidebarIconProps = { className?: string };

/** Open state shared by every nav group: supply `expanded` with `onExpandedChange` to control it, or `defaultExpanded` to start it open. */
export type SidebarExpandedProps = {
  /** Whether the group is open, when the caller controls it. */
  expanded?: boolean;
  /** Whether the group starts open, when it controls itself. */
  defaultExpanded?: boolean;
  /** Called with the new open state each time the group opens or closes. */
  onExpandedChange?: (expanded: boolean) => void;
};

/**
 * A nested nav entry. An entry with `items` and no `href` is a disclosure group; with both, it is a link beside a
 * toggle button. `id` is a stable React key and defaults to `href`. `icon` draws a smaller icon before the label.
 */
// The two arms repeat SidebarExpandedProps and the fields they share, since the derivation reads no intersection with a union.
export type SidebarNavEntry =
  | { expanded?: boolean; defaultExpanded?: boolean; onExpandedChange?: (expanded: boolean) => void; id?: string; label: ReactNode; icon?: ComponentType<SidebarIconProps>; current?: boolean; href: string; items?: SidebarNavEntry[] }
  | { expanded?: boolean; defaultExpanded?: boolean; onExpandedChange?: (expanded: boolean) => void; id?: string; label: ReactNode; icon?: ComponentType<SidebarIconProps>; current?: boolean; href?: string; items: SidebarNavEntry[] };

/** The props Mux UI defines for Sidebar.NavItem; its API is the nav-item entry in the catalog's partApis. */
// The open-state fields repeat SidebarExpandedProps, which the derivation does not read through an intersection.
type SidebarNavItemOwnProps = {
  /** The destination. Without it, `items` make a disclosure group. */
  href?: string;
  /** An icon drawn before the label. Folded, an item without one keeps the first character of its label. */
  icon?: ComponentType<SidebarIconProps>;
  /**
   * A decorative picture drawn before the label in place of `icon`, such as an `Avatar.Root` at `size="sm"`. The row
   * sets its size, 32px, or 24px in a compact Root, and scales a larger one down. It is hidden from assistive technology, because the label names the row. Folded, it stands for the row.
   */
  picture?: ReactNode;
  /** A count or short mark shown after the label. */
  badge?: ReactNode;
  /** Marks the item's page with `aria-current="page"`; on a group without `href` it only styles the header. */
  current?: boolean;
  /** The entries nested under the item. */
  items?: SidebarNavEntry[];
  /** Marks the link as leaving the application, with an icon that says so. */
  external?: boolean;
  /** Whether the group is open, when the caller controls it. */
  expanded?: boolean;
  /** Whether the group starts open, when it controls itself. */
  defaultExpanded?: boolean;
  /** Called with the new open state each time the group opens or closes. */
  onExpandedChange?: (expanded: boolean) => void;
  /**
   * A control of its own beside the link, such as an IconButton or a Menu trigger, which the caller names. It is a
   * separate tab stop after the link; folded, it shows over the row while it has keyboard focus. Needs `href`.
   */
  action?: ReactNode;
  /** A class for the item's list element. */
  className?: string;
};

/**
 * How a NavTile is drawn: `edge`, the picture along the tile's start edge beside a wash of the colour; `solid`, the colour
 * itself with a round picture; or `cover`, the picture over the whole tile with the words on the colour at its foot.
 */
export type SidebarNavTileVariant = 'edge' | 'solid' | 'cover';

/** The props Mux UI defines for Sidebar.NavTile; its API is the nav-tile entry in the catalog's partApis. */
type SidebarNavTileOwnProps = {
  /** The destination. */
  href: string;
  /** The tile's name, up to three lines. Folded, it is the tooltip, and its first character stands in for a missing picture. */
  title: string;
  /** A line under the title, up to two lines long. */
  description?: ReactNode;
  /** A small last line, such as a count or a date, cut at one line. */
  meta?: ReactNode;
  /**
   * A decorative picture, such as an image: one node, which the tile stretches to its own box and crops to fill it. It is
   * hidden from assistive technology, because the words name the tile. Folded, it stands for the tile.
   */
  picture?: ReactNode;
  /**
   * An opaque colour, as #rgb, #rrggbb or rgb(). `edge` washes the page's background with it under the ordinary text;
   * `solid` and `cover` fill with it under white or black text, whichever contrasts more. A colour that cannot be read
   * or is not opaque draws the tile without one, in neutral.
   */
  color?: string;
  /** How the tile is drawn. `cover` without a picture is drawn as `solid`. */
  variant?: SidebarNavTileVariant;
  /** Marks the tile's page with `aria-current="page"` and a line inside the tile. */
  current?: boolean;
  /** Marks the link as leaving the application, with an icon that says so. */
  external?: boolean;
  /** A class for the tile's list element. */
  className?: string;
};

/** The props Mux UI defines for Sidebar.NavButton; its API is the nav-button entry in the catalog's partApis. */
type SidebarNavButtonOwnProps = {
  /** An icon drawn inside the button. */
  icon?: ComponentType<SidebarIconProps>;
  /** The button's accessible name. */
  label?: string;
  /** Marks the link as the current page: it is styled as such. */
  current?: boolean;
};

/** The props Mux UI defines for Sidebar.AccountCard; its API is the account-card entry in the catalog's partApis. */
type SidebarAccountCardOwnProps = {
  /** The account's name. */
  name: string;
  /** The account's email address. */
  email: string;
  /** The avatar image. Without it, the card shows the first letter of the name. */
  avatarSrc?: string;
  /** The avatar image's text alternative; without it, the name. */
  avatarAlt?: string;
  /** Marks the account online or offline with a dot on the avatar. */
  status?: 'online' | 'offline';
};

/** The props Mux UI defines for Sidebar.AccountMenu; its API is the account-menu entry in the catalog's partApis. */
type SidebarAccountMenuOwnProps = {
  /** The menu's options as data, as Menu.List takes them. Children take precedence. */
  items?: MuxUIItems;
  /** Called when the user activates an option, with the item record for a list built from `items`. */
  onAction?: (item?: MuxUICollectionItem) => void;
};

/** The props Mux UI defines for Sidebar.MobileTrigger; its API is the mobile-trigger entry in the catalog's partApis. */
type SidebarMobileTriggerOwnProps = {
  /** A mark or name shown beside the button that opens the drawer. */
  logo?: ReactNode;
};

/** The props Mux UI defines for Sidebar.FeatureCard; its API is the feature-card entry in the catalog's partApis. */
type SidebarFeatureCardOwnProps = {
  /** The card's heading. */
  title?: string;
  /** The card's supporting text. */
  description?: string;
  /** The dismiss button's label. Defaults to the `sidebarDismiss` label (Dismiss). */
  dismissLabel?: string;
  /** Called when the dismiss button is pressed; without it the card has no button. */
  onDismiss?: () => void;
};

export type SidebarProps = HTMLAttributes<HTMLElement> & SidebarOwnProps;
export type SidebarProviderProps = SidebarProviderOwnProps & { children?: ReactNode };
/** Names the control with the `sidebarToggle` label (Toggle sidebar) unless `aria-label` or `aria-labelledby` says otherwise. */
export type SidebarToggleProps = Omit<IconButtonProps, 'aria-label' | 'aria-labelledby'> & { 'aria-label'?: string; 'aria-labelledby'?: string };
type SidebarSearchProps = PartProps<HTMLDivElement> & SidebarSearchOwnProps;
export type SidebarSectionProps = PartProps<HTMLLIElement> & SidebarSectionOwnProps;
export type SidebarNavItemProps = SidebarNavItemOwnProps & { children?: ReactNode };
export type SidebarNavTileProps = SidebarNavTileOwnProps;
export type SidebarNavListProps = PartProps<HTMLUListElement> & SidebarNavListOwnProps;
type SidebarNavButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & SidebarNavButtonOwnProps;
type SidebarAccountCardProps = PartProps<HTMLDivElement> & SidebarAccountCardOwnProps;
/** The part of Menu's list props that AccountMenu supports. The card's button names the menu and owns its open state. */
export type SidebarAccountMenuProps = SidebarAccountMenuOwnProps & Pick<MenuListProps, 'children' | 'className'>;
type SidebarMobileTriggerProps = SidebarMobileTriggerOwnProps & { children?: ReactNode };
type SidebarFeatureCardProps = PartProps<HTMLDivElement> & SidebarFeatureCardOwnProps;

/* Sidebar */
/** What Provider shares with Root, Toggle, Search and the nav parts. */
type SidebarContextValue = {
  collapsed: boolean;
  pictures: boolean;
  setCollapsed: (next: boolean) => void;
  toggle: () => void;
  rootId: string;
  setRootId: (id: string | undefined) => void;
  roots: Set<HTMLElement>;
  toggles: Set<HTMLElement>;
  menuButtons: Set<HTMLElement>;
  requests: RefObject<number>;
};
/** What AccountCard shares with the AccountMenu inside it. */
type SidebarAccountValue = { anchor: RefObject<HTMLDivElement | null>; register: () => () => void };
// Folding state lives in Sidebar.Provider so Root, Toggle, and the shortcut share it. Without a Provider every part renders as before.
const SidebarContext = React.createContext<SidebarContextValue | null>(null);
// AccountCard shares its element with AccountMenu so the menu can anchor to the card, and AccountMenu tells the card it is mounted.
const SidebarAccountContext = React.createContext<SidebarAccountValue | null>(null);
function useSidebarAccount() { const account = React.useContext(SidebarAccountContext); if (!account) throw new Error('Sidebar.AccountMenu must be used inside Sidebar.AccountCard'); return account; }
function useSidebarPart(part: string) { const context = React.useContext(SidebarContext); if (!context) throw new Error(`Sidebar.${part} must be used inside Sidebar.Provider`); return context; }
const SIDEBAR_EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
// The parts a folded rail hides. They fade out on the fold clock, so they still render when folding starts.
const SIDEBAR_FOLD_HIDDEN = '.muxui-sidebar__nav-toggle, .muxui-sidebar__nav-children, .muxui-sidebar__section-toggle, .muxui-sidebar__account-trigger, .muxui-sidebar__feature-card, .muxui-sidebar__search-input';
// userAgentData is not in the DOM library yet.
const sidebarShortcutModifier = (event: KeyboardEvent) => (/mac|iphone|ipad|ipod/iu.test((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '') ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
// Providers that own a shortcut. One pair of document listeners serves them all, so exactly one Provider handles a chord.
const sidebarShortcuts = new Set<{ key: string; toggle: () => void; order: number; nodes: () => Element[] }>();
let sidebarMounts = 0;
function handleSidebarShortcut(event: KeyboardEvent, capturing: boolean) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey || !sidebarShortcutModifier(event)) return;
  // The composed path sees through shadow roots, where the document only sees the host.
  const path: (EventTarget | null)[] = event.composedPath?.() ?? [event.target];
  // Leave the chord to text editing, where Cmd or Ctrl plus B means bold.
  if (path[0] instanceof Element && path[0].closest(SIDEBAR_EDITABLE)) return;
  const matches = [...sidebarShortcuts].filter(({ key }) => key === event.key?.toLowerCase()).sort((a, b) => a.order - b.order);
  const holder = matches.find(({ nodes }) => nodes().some((node) => path.includes(node)));
  // A Sidebar's own controls stop keydown before it bubbles (Tooltip triggers do), so their chords are taken while
  // capturing. Every other target gets to handle the chord first: it is ours in the bubble phase, if still uncancelled,
  // for the Provider that mounted last.
  const owner = capturing ? holder : holder ?? matches.at(-1);
  if (!owner) return;
  event.preventDefault();
  owner.toggle();
}
const onSidebarShortcutCapture = (event: KeyboardEvent) => handleSidebarShortcut(event, true);
const onSidebarShortcutBubble = (event: KeyboardEvent) => handleSidebarShortcut(event, false);

/** The column's focus candidates after its drawer is gone: the link matching the drawer's focused link, the current link, a Toggle, then Root. */
function sidebarColumnCandidates({ roots, toggles }: SidebarContextValue, href: string | null) {
  const links = [...roots].flatMap((root) => [...root.querySelectorAll<HTMLAnchorElement>('a[href]')]);
  return [links.find((link) => link.getAttribute('href') === href), links.find((link) => link.getAttribute('aria-current') === 'page'), ...toggles, ...roots];
}

/** Whether an optional node of a row renders anything. */
const renders = (node: ReactNode) => node !== undefined && node !== null && node !== '' && typeof node !== 'boolean';
/** The text a NavItem label spells out, through elements and fragments. */
function sidebarLabelText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(sidebarLabelText).join('');
  return React.isValidElement<{ children?: ReactNode }>(node) ? sidebarLabelText(node.props.children) : '';
}
/** Names a folded icon with a Mux Tooltip, unless `disabled`; outside a Provider it returns the trigger untouched. */
function SidebarRailTooltip({ label, disabled = false, children }: { label: ReactNode; disabled?: boolean; children: ReactElement }) {
  const sidebar = React.useContext(SidebarContext);
  if (!sidebar || label === undefined || label === null || label === '') return children;
  // Native hosts join the tooltip trigger through Focusable; React Aria links already consume it.
  const trigger = typeof children.type === 'string' ? h(AriaFocusable, null, children) : children;
  // The checks above leave content that renders something, which the Tooltip's own type cannot see.
  return h(Tooltip, { content: label as Exclude<ReactNode, null | undefined | boolean>, trigger, placement: 'end', offset: 8, disabled: disabled || !sidebar.collapsed });
}
/** The visible header of the outermost nav group around `node`: where focus goes when folding hides the nested link it was on. */
function sidebarGroupHeader(node: Element) {
  let list = node.closest('.muxui-sidebar__nav-children');
  while (list?.parentElement?.closest('.muxui-sidebar__nav-children')) list = list.parentElement.closest('.muxui-sidebar__nav-children');
  return list?.parentElement!.querySelector<HTMLElement>(':scope > summary, :scope > .muxui-sidebar__nav-row > .muxui-sidebar__nav-link');
}
/** Open state of a nav group: the caller's when `expanded` is given, otherwise kept here starting from `defaultExpanded`. */
function useSidebarExpanded({ expanded, defaultExpanded = false, onExpandedChange }: SidebarExpandedProps): [boolean, (next: boolean) => void] {
  const controlled = expanded !== undefined;
  const [internal, setInternal] = React.useState(defaultExpanded);
  const open = controlled ? expanded : internal;
  const setOpen = (next: boolean) => { if (next === open) return; if (!controlled) setInternal(next); onExpandedChange?.(next); };
  return [open, setOpen];
}
type SidebarNavNodeProps = SidebarExpandedProps & {
  label: ReactNode;
  href?: string;
  icon?: ComponentType<SidebarIconProps>;
  picture?: ReactNode;
  badge?: ReactNode;
  current?: boolean;
  external?: boolean;
  items?: SidebarNavEntry[];
  child?: boolean;
  action?: ReactNode;
  className?: string;
};
/**
 * One nav entry at any depth, as a link, a disclosure group, or a link group. Without `href`, items form a native
 * details group; with `href`, the link and a separate toggle button share a row, since a summary cannot hold a link,
 * and so does an action. `child` entries are the rows nested under a top-level NavItem: a label and an optional icon,
 * with no picture, mark, badge, action, or rail tooltip.
 */
function SidebarNavNode({ label, href, icon: Icon, picture, badge, current = false, external = false, items, child = false, action, className: itemClassName, expanded, defaultExpanded, onExpandedChange }: SidebarNavNodeProps): ReactElement {
  const sidebar = React.useContext(SidebarContext);
  const [open, setOpen] = useSidebarExpanded({ expanded, defaultExpanded, onExpandedChange });
  const detailsRef = React.useRef<HTMLDetailsElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  // The group's visible control: the summary of a disclosure group, the toggle of a link group. Only focus is called on it.
  const controlRef = React.useRef<HTMLButtonElement>(null);
  const listId = React.useId();
  const labelId = React.useId();
  const [, rerender] = React.useReducer((count: number) => count + 1, 0);
  // The browser can open a details group itself (find in page); a caller that refuses the change gets its state back.
  useIsomorphicLayoutEffect(() => { if (detailsRef.current && detailsRef.current.open !== open) detailsRef.current.open = open; });
  // Closing the group, by the user or by the caller's `expanded`, hides the links inside it. Focus on one of them moves to the group's control, which stays visible.
  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    if (open || !list || !list.contains((list.getRootNode() as Document | ShadowRoot).activeElement)) return;
    controlRef.current?.focus({ preventScroll: true });
  }, [open]);
  // Only a top-level row takes a picture, and only one that renders something.
  const hasPicture = !child && renders(picture);
  if (hasPicture && Icon) throw new Error('Sidebar.NavItem takes an icon or a picture, not both');
  // Folded, an item without an icon or a picture keeps a mark in the icon column: the first character of its label, or a dot if it has no text.
  const initial = child || Icon || hasPicture || !sidebar ? undefined : [...sidebarLabelText(label).trim()][0]?.toUpperCase() ?? '•';
  // A component the item is given may take more than a class name, so the spread keeps aria-hidden out of SidebarIconProps.
  const leading = hasPicture ? h('span', { className: 'muxui-sidebar__nav-picture', 'aria-hidden': true }, picture) : Icon ? h(Icon, { className: 'muxui-sidebar__nav-icon', ...{ 'aria-hidden': true } }) : initial && h('span', { className: 'muxui-sidebar__nav-mark', 'aria-hidden': true }, initial);
  // A link group's toggle takes its name from the rendered label, so a label that is a component still names it. A child's label is its link's whole content.
  const linkGroup = Boolean(href && items?.length);
  const body = (...trailing: ReactNode[]) => (child ? [leading, label, ...trailing] : [leading, h('span', { id: linkGroup ? labelId : undefined, className: 'muxui-sidebar__nav-label' }, label), badge && h('span', { className: 'muxui-sidebar__nav-badge' }, badge), ...trailing]);
  const named = (node: ReactElement) => (child ? node : h(SidebarRailTooltip, { label, children: node }));
  const className = cx('muxui-sidebar__nav-link', child && 'muxui-sidebar__nav-child-link', hasPicture && 'muxui-sidebar__nav-link--picture', current && 'muxui-sidebar__nav-link--current');
  const chevron = h(ChevronDownIcon, { className: 'muxui-sidebar__nav-chevron', 'aria-hidden': true, focusable: 'false' });
  // The action sits beside the link, never inside it, so each keeps its own name and tab stop. A summary cannot hold it.
  const hasAction = action !== undefined && action !== null && action !== false;
  if (hasAction && !href) throw new Error('Sidebar.NavItem takes an action only with an href');
  const trailingAction = hasAction ? h('div', { className: 'muxui-sidebar__nav-action' }, action) : null;
  const nested = items?.length ? h('ul', { ref: listRef, id: href ? listId : undefined, className: 'muxui-sidebar__nav-children', hidden: href ? !open : undefined }, items.map((entry, index) => h(SidebarNavNode, { key: entry.id ?? entry.href ?? index, ...entry, child: true }))) : null;
  let content;
  if (!nested) {
    content = named(h(AriaLink, { href, className, ...{ 'aria-current': current ? 'page' : undefined } }, ...body(external && h(ExternalLinkIcon, { className: 'muxui-sidebar__nav-external', 'aria-hidden': true, focusable: 'false' }))));
    if (trailingAction) content = h('div', { className: 'muxui-sidebar__nav-row' }, content, trailingAction);
  } else if (href) {
    content = h(React.Fragment, null,
      h('div', { className: 'muxui-sidebar__nav-row' },
        named(h(AriaLink, { id: child ? labelId : undefined, href, className, ...{ 'aria-current': current ? 'page' : undefined } }, ...body())),
        trailingAction,
        h(AriaButton, { ref: controlRef, className: 'muxui-sidebar__nav-button muxui-sidebar__nav-toggle', 'aria-labelledby': labelId, 'aria-expanded': open, 'aria-controls': listId, onPress: () => setOpen(!open) }, chevron)),
      nested);
  } else {
    // Folded, the group has no room to open: activating it unfolds the sidebar and opens the group.
    const onClick = (event: React.MouseEvent) => { event.preventDefault(); if (sidebar?.collapsed) { sidebar.setCollapsed(false); setOpen(true); } else setOpen(!open); };
    const onToggle = (event: React.SyntheticEvent<HTMLDetailsElement>) => { if (event.currentTarget.open === open) return; setOpen(event.currentTarget.open); rerender(); };
    content = h('details', { ref: detailsRef, className: 'muxui-sidebar__nav-details', open, onToggle }, named(h('summary', { ref: controlRef, className, onClick }, ...body(chevron))), nested);
  }
  return h('li', { className: cx('muxui-sidebar__nav-item', itemClassName) }, content);
}

const NAV_TILE_BLACK = [0, 0, 0] as const;
/**
 * A link that stands out among the rows: up to three lines of words over a colour, a picture, or both. Folded it is a row of
 * the rail, and every part of it is the same element in both states, so each moves between its two places on the fold clock.
 */
const SidebarNavTile = function SidebarNavTile({ href, title, description, meta, picture, color, variant = 'edge', current = false, external = false, className }: SidebarNavTileProps) {
  const sidebar = React.useContext(SidebarContext);
  const collapsed = Boolean(sidebar?.collapsed);
  const words = React.useRef<HTMLSpanElement>(null);
  // Folding and unfolding, the words keep the lines they have when open while the edge crops them, so they need their open
  // width. A cleanup runs before Root's attribute changes, so this reads it while Root is still open; a tile that starts
  // folded takes the stylesheet's, from the default open size. What the picture and the external icon take is added back, and
  // the stylesheet takes off what they take by then, since either can change while the rail is folded.
  useIsomorphicLayoutEffect(() => {
    if (collapsed) return undefined;
    return () => {
      const element = words.current;
      if (!element) return;
      const style = getComputedStyle(element);
      const [start, end] = ['start', 'end'].map((side) => style.getPropertyValue(`--muxui-component-sidebar-tile-words-${side}`));
      // A column the page has hidden has no width to read.
      element.style.setProperty('--muxui-component-sidebar-tile-room', style.width === 'auto' ? '' : `calc(${style.width} + ${start} + ${end})`);
    };
  }, [collapsed]);
  const hasPicture = renders(picture);
  const name = title.trim();
  // Over a picture the words always need a ground of their own, so a cover without a colour stands on black.
  const fill = (color === undefined ? null : parseCustomColor(color)) ?? (variant === 'cover' && hasPicture ? NAV_TILE_BLACK : null);
  const surface = fill && customSurface(fill);
  const colors = fill && surface ? {
    '--muxui-component-sidebar-tile-color': cssColor(fill),
    '--muxui-component-sidebar-tile-foreground': cssColor(surface.foreground),
    '--muxui-component-sidebar-tile-faint': cssColor(surface.faint),
    '--muxui-component-sidebar-tile-hover': cssColor(surface.hover),
    '--muxui-component-sidebar-tile-pressed': cssColor(surface.pressed),
    '--muxui-component-sidebar-tile-cover': `${Math.round(surface.cover * 100)}%`,
  } as CSSProperties : undefined;
  const leading = hasPicture
    ? h('span', { className: 'muxui-sidebar__nav-tile-picture', 'aria-hidden': true }, picture)
    : sidebar && h('span', { className: 'muxui-sidebar__nav-mark', 'aria-hidden': true }, [...name][0]?.toUpperCase() ?? '•');
  // The spaces keep the lines apart in the link's name; they are not drawn between blocks.
  const link = h(AriaLink, { href, className: 'muxui-sidebar__nav-tile-link', ...{ 'aria-current': current ? 'page' : undefined } },
    leading,
    h('span', { className: 'muxui-sidebar__nav-label' }, h('span', { ref: words, className: 'muxui-sidebar__nav-tile-words' },
      h('span', { className: 'muxui-sidebar__nav-tile-title' }, title),
      renders(description) && h(React.Fragment, null, ' ', h('span', { className: 'muxui-sidebar__nav-tile-description' }, description)),
      renders(meta) && h(React.Fragment, null, ' ', h('span', { className: 'muxui-sidebar__nav-tile-meta' }, meta)))),
    external && h(ExternalLinkIcon, { className: 'muxui-sidebar__nav-external', 'aria-hidden': true, focusable: 'false' }));
  return h('li', {
    className: cx('muxui-sidebar__nav-tile', hasPicture && 'muxui-sidebar__nav-tile--picture', fill && 'muxui-sidebar__nav-tile--color', current && 'muxui-sidebar__nav-tile--current', className),
    style: colors,
    // Without a picture there is nothing to cover.
    'data-muxui-variant': variant === 'cover' && !hasPicture ? 'solid' : variant,
    // A blank title has no tooltip, but keeps its place in the tree, so the link stays mounted as the title comes and goes.
  }, h(SidebarRailTooltip, { label: name || '•', disabled: name === '', children: link }));
};

const SidebarProvider = function SidebarProvider({ collapsed, defaultCollapsed = false, onCollapsedChange, shortcut, pictures = false, children }: SidebarProviderProps) {
  const controlled = collapsed !== undefined;
  const [internal, setInternal] = React.useState(defaultCollapsed);
  const [customRootId, setRootId] = React.useState<string | undefined>(undefined);
  // Roots and Toggles register their elements for the shortcut's target check and for rescuing focus when folding hides it.
  const [roots] = React.useState(() => new Set<HTMLElement>());
  const [toggles] = React.useState(() => new Set<HTMLElement>());
  // The MobileTrigger menu buttons, so Root can hand focus to one when layout swaps the column for the drawer.
  const [menuButtons] = React.useState(() => new Set<HTMLElement>());
  // Counts fold requests so a pending Search focus can tell that another fold has happened since.
  const requests = React.useRef(0);
  const generatedRootId = React.useId();
  const current = controlled ? collapsed : internal;
  const latest = React.useRef({ controlled, current, onCollapsedChange });
  latest.current = { controlled, current, onCollapsedChange };
  const setCollapsed = React.useCallback((next: boolean) => { const state = latest.current; if (next === state.current) return; requests.current += 1; if (!state.controlled) setInternal(next); state.onCollapsedChange?.(next); }, []);
  const toggle = React.useCallback(() => setCollapsed(!latest.current.current), [setCollapsed]);
  // Precedence between Providers follows mount order. The sequence is assigned once, so a changed shortcut keeps it.
  const mounted = React.useRef(0);
  React.useEffect(() => {
    mounted.current ||= (sidebarMounts += 1);
    if (!shortcut) return undefined;
    const entry = { key: shortcut.toLowerCase(), toggle, order: mounted.current, nodes: () => [...roots, ...toggles] };
    if (sidebarShortcuts.size === 0) {
      document.addEventListener('keydown', onSidebarShortcutCapture, true);
      document.addEventListener('keydown', onSidebarShortcutBubble);
    }
    sidebarShortcuts.add(entry);
    return () => {
      sidebarShortcuts.delete(entry);
      if (sidebarShortcuts.size === 0) {
        document.removeEventListener('keydown', onSidebarShortcutCapture, true);
        document.removeEventListener('keydown', onSidebarShortcutBubble);
      }
    };
  }, [shortcut, toggle, roots, toggles]);
  const value = React.useMemo(() => ({ collapsed: current, pictures, setCollapsed, toggle, rootId: customRootId ?? generatedRootId, setRootId, roots, toggles, menuButtons, requests }), [current, pictures, setCollapsed, toggle, customRootId, generatedRootId, roots, toggles, menuButtons]);
  return h(SidebarContext.Provider, { value }, children);
};
const SidebarRoot = /*#__PURE__*/ React.forwardRef<HTMLElement, SidebarProps>(function SidebarRoot({ hideBorder = false, density = 'default', ...props }, ref) {
  const sidebar = React.useContext(SidebarContext);
  const node = React.useRef<HTMLElement>(null);
  React.useImperativeHandle(ref, () => node.current as HTMLElement);
  // Root's motion waits two frames after mount (data-muxui-sidebar-ready), so state the page settles while Root hydrates
  // or mounts, such as a fold restored from the window width or a remembered closed Section, applies without animating.
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setReady(true)); });
    return () => cancelAnimationFrame(frame);
  }, []);
  const { roots, setRootId } = (sidebar ?? {}) as Partial<SidebarContextValue>;
  // A caller-supplied id replaces the generated one so Toggle's aria-controls follows it.
  useIsomorphicLayoutEffect(() => { if (!setRootId || props.id === undefined) return undefined; setRootId(props.id); return () => setRootId(undefined); }, [setRootId, props.id]);
  useIsomorphicLayoutEffect(() => { const element = node.current as HTMLElement; if (!roots) return undefined; roots.add(element); return () => { roots.delete(element); }; }, [roots]);
  // Folding hides some content. If focus sat in it, move it to a control that survives: the group of a hidden
  // nested link, the folded Search button for the Search input, else the Toggle, else Root itself.
  useIsomorphicLayoutEffect(() => {
    const root = node.current;
    const active = root?.ownerDocument.activeElement;
    if (!sidebar?.collapsed || !root || !active || !root.contains(active) || !(sidebarUnreachable(active) || active.closest(SIDEBAR_FOLD_HIDDEN))) return;
    const group = sidebarGroupHeader(active);
    const search = active.closest('.muxui-sidebar__search')?.querySelector<HTMLElement>('.muxui-sidebar__search-button');
    sidebarFocusFirst([group, search, ...sidebar.toggles, root], sidebar.roots);
  }, [sidebar?.collapsed]);
  // When layout hides Root (the drawer took over) while focus is inside it, hand focus to the menu button if that is rendered.
  const { menuButtons } = (sidebar ?? {}) as Partial<SidebarContextValue>;
  React.useEffect(() => {
    const root = node.current;
    if (!menuButtons || !root || typeof ResizeObserver === 'undefined') return undefined;
    // The browser may blur the hidden element before the observer runs, so remember that focus was inside while Root
    // rendered, starting with focus that arrived before this subscribed (autofocus). Focus a user sends elsewhere resets it.
    let inside = root.contains(document.activeElement);
    const track = (event: FocusEvent) => {
      if (event.type === 'focusin') inside = true;
      else if (root.getClientRects().length > 0 || (event.relatedTarget && !root.contains(event.relatedTarget as Node))) inside = false;
    };
    root.addEventListener('focusin', track);
    root.addEventListener('focusout', track);
    const observer = new ResizeObserver(() => {
      if (!inside || root.getClientRects().length > 0) return;
      inside = false;
      sidebarHandoff(() => [...menuButtons], roots!, (active) => root.contains(active));
    });
    observer.observe(root);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', track);
      root.removeEventListener('focusout', track);
    };
  }, [menuButtons, roots]);
  return h('aside', { ...props, ref: node, id: props.id ?? sidebar?.rootId, 'data-muxui-foldable': dataState(sidebar), 'data-muxui-collapsed': dataState(sidebar?.collapsed), 'data-muxui-sidebar-density': density === 'compact' ? 'compact' : undefined, 'data-muxui-sidebar-pictures': dataState(sidebar?.pictures), 'data-muxui-sidebar-ready': ready ? '' : undefined, className: cx('muxui-sidebar', hideBorder && 'muxui-sidebar--no-border', props.className) });
});
const SidebarToggle = /*#__PURE__*/ React.forwardRef<HTMLButtonElement, SidebarToggleProps>(function SidebarToggle({ onActivate, className, children, ...props }, ref) {
  const sidebar = useSidebarPart('Toggle');
  const labels = useMuxLabels();
  const node = React.useRef<HTMLButtonElement>(null);
  React.useImperativeHandle(ref, () => node.current as HTMLButtonElement);
  const { toggles } = sidebar;
  useIsomorphicLayoutEffect(() => { const element = node.current as HTMLButtonElement; toggles.add(element); return () => { toggles.delete(element); }; }, [toggles]);
  return h(IconButton, { 'aria-label': labels.sidebarToggle, ...props, ref: node, 'aria-expanded': !sidebar.collapsed, 'aria-controls': sidebar.rootId, className: cx('muxui-sidebar__toggle', className), onActivate: (event) => { onActivate?.(event); sidebar.toggle(); } }, children ?? h(PanelLeftIcon, { className: 'muxui-sidebar__toggle-icon', 'aria-hidden': true, focusable: 'false' }));
});
const SidebarHeader = /*#__PURE__*/ React.forwardRef<HTMLDivElement, PartProps<HTMLDivElement>>(function SidebarHeader(props, ref) { return nativePart('div', 'muxui-sidebar__header', props, ref); });
const SidebarSearch = /*#__PURE__*/ React.forwardRef<HTMLDivElement, SidebarSearchProps>(function SidebarSearch({ placeholder: suppliedPlaceholder, value, onChange, className, ...props }, ref) {
  const sidebar = React.useContext(SidebarContext);
  const labels = useMuxLabels();
  const placeholder = suppliedPlaceholder === undefined ? labels.sidebarSearch : suppliedPlaceholder;
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Folded, the icon is a button that unfolds the sidebar and asks for the input's focus. A controlled parent may
  // apply the change later, so the request waits for Root to be expanded; it lapses if another fold happens or
  // the sidebar stays folded.
  const pending = React.useRef<{ request: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const unfold = () => {
    // The button renders only inside a Provider.
    sidebar!.setCollapsed(false);
    clearTimeout(pending.current?.timer);
    pending.current = { request: sidebar!.requests.current, timer: setTimeout(() => { pending.current = null; }, 1000) };
  };
  useIsomorphicLayoutEffect(() => {
    const wanted = pending.current;
    if (!wanted || !sidebar || sidebar.collapsed) return;
    clearTimeout(wanted.timer);
    pending.current = null;
    if (wanted.request === sidebar.requests.current) inputRef.current?.focus();
  }, [sidebar?.collapsed]);
  React.useEffect(() => () => clearTimeout(pending.current?.timer), []);
  return nativePart('div', 'muxui-sidebar__search', { ...props, className }, ref, h(React.Fragment, null,
    sidebar && h(SidebarRailTooltip, { label: placeholder, children: h('button', { type: 'button', className: 'muxui-sidebar__nav-button muxui-sidebar__search-button', 'aria-label': placeholder, onClick: unfold }) }),
    h(SearchIcon, { className: 'muxui-sidebar__search-icon', 'aria-hidden': true, focusable: 'false' }),
    h('input', { ref: inputRef, className: 'muxui-sidebar__search-input', placeholder, value, onChange, 'aria-label': placeholder })));
});
const SidebarDivider = /*#__PURE__*/ React.forwardRef<HTMLHRElement, PartProps<HTMLHRElement>>(function SidebarDivider(props, ref) { return nativePart('hr', 'muxui-sidebar__divider', props, ref); });
// The list keeps the ref and every attribute; `navLabel` only adds the landmark around it.
const SidebarNavList = /*#__PURE__*/ React.forwardRef<HTMLUListElement, SidebarNavListProps>(function SidebarNavList({ navLabel, ...props }, ref) {
  const list = nativePart('ul', 'muxui-sidebar__nav-list', props, ref);
  return navLabel ? h('nav', { className: 'muxui-sidebar__nav', 'aria-label': navLabel }, list) : list;
});
// A decorative break between groups of rows inside a list: an item hidden from assistive technology, so the list
// still holds only list items and its count is unchanged.
const SidebarNavDivider = /*#__PURE__*/ React.forwardRef<HTMLLIElement, PartProps<HTMLLIElement>>(function SidebarNavDivider(props, ref) { return nativePart('li', 'muxui-sidebar__nav-divider', { 'aria-hidden': true, ...props }, ref); });
const SidebarSection = /*#__PURE__*/ React.forwardRef<HTMLLIElement, SidebarSectionProps>(function SidebarSection({ label, collapsible = false, expanded, defaultExpanded = true, onExpandedChange, className, children, ...props }, ref) {
  const sidebar = React.useContext(SidebarContext);
  const labelId = React.useId();
  const listId = React.useId();
  const listRef = React.useRef<HTMLUListElement>(null);
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useSidebarExpanded({ expanded, defaultExpanded, onExpandedChange });
  // A folded rail hides the heading's button and shows every section's items, so a closed section hides them again on unfolding.
  const shown = !collapsible || open || Boolean(sidebar?.collapsed);
  // Hiding the items, by the button, the caller's `expanded`, or unfolding, moves focus on one of them to the button.
  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    if (shown || !list || !list.contains((list.getRootNode() as Document | ShadowRoot).activeElement)) return;
    toggleRef.current?.focus({ preventScroll: true });
  }, [shown]);
  const heading = h('span', { id: labelId, className: 'muxui-sidebar__section-label' }, label);
  const title = collapsible
    ? h(AriaButton, { ref: toggleRef, className: 'muxui-sidebar__section-toggle', 'aria-expanded': open, 'aria-controls': listId, onPress: () => setOpen(!open) }, heading, h(ChevronDownIcon, { className: 'muxui-sidebar__nav-chevron', 'aria-hidden': true, focusable: 'false' }))
    : heading;
  // The heading's own box lets a folding rail collapse its height while the label keeps its place.
  return h('li', { ...props, ref, className: cx('muxui-sidebar__section', className) }, h('div', { className: 'muxui-sidebar__section-heading' }, title), h('ul', { ref: listRef, id: collapsible ? listId : undefined, className: 'muxui-sidebar__section-items', 'aria-labelledby': labelId, hidden: shown ? undefined : true }, children));
});
/** The column's foot, after the nav list: it stays in view while the list scrolls, and sticks to the bottom of the window when Root runs past it. */
const SidebarFooter = /*#__PURE__*/ React.forwardRef<HTMLDivElement, PartProps<HTMLDivElement>>(function SidebarFooter(props, ref) { return nativePart('div', 'muxui-sidebar__footer', props, ref); });
// The item hands each owned prop to the node, which also draws the nested entries, and the attributes it does not know go along.
const SidebarNavItem = function SidebarNavItem({ children, href, icon, picture, badge, current = false, external = false, items, expanded, defaultExpanded = false, onExpandedChange, action, className, ...props }: SidebarNavItemProps) { return h(SidebarNavNode, { ...props, href, icon, picture, badge, current, external, items, expanded, defaultExpanded, onExpandedChange, action, className, label: children }); };
const SidebarNavButton = /*#__PURE__*/ React.forwardRef<HTMLAnchorElement, SidebarNavButtonProps>(function SidebarNavButton({ href, icon: Icon, label, current = false, className, ...props }, ref) { return h('a', { ...props, ref, href, 'aria-label': label, className: cx('muxui-sidebar__nav-button', current && 'muxui-sidebar__nav-button--current', className) }, Icon && h(Icon, { className: 'muxui-sidebar__nav-btn-icon', ...{ 'aria-hidden': true } }), props.children); });
const SidebarAccountCard = /*#__PURE__*/ React.forwardRef<HTMLDivElement, SidebarAccountCardProps>(function SidebarAccountCard({ name, email, avatarSrc, avatarAlt, status, className, children, ...props }, ref) {
  const sidebar = React.useContext(SidebarContext);
  const labels = useMuxLabels();
  const card = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => card.current as HTMLDivElement);
  const [open, setOpen] = React.useState(false);
  // A folded rail hides the options button, so a menu left open has nothing to anchor to or return focus to:
  // close it and hand focus to a Toggle, else Root.
  const collapsed = Boolean(sidebar?.collapsed);
  useIsomorphicLayoutEffect(() => {
    if (!collapsed || !open) return;
    setOpen(false);
    sidebarHandoff(() => [...sidebar!.toggles, ...sidebar!.roots], sidebar!.roots, (active) => active.closest('[role="menu"]'));
  }, [collapsed]);
  // The options button exists to open an AccountMenu, so it shows only while one is mounted, however it is wrapped.
  // It stays in the tree, hidden, because the menu trigger around the card warns when it has no button to press.
  // One menu per card: two would open as two popovers over one trigger.
  const [hasMenu, setHasMenu] = React.useState(false);
  const registered = React.useRef(false);
  const register = React.useCallback(() => {
    if (registered.current) throw new Error('Sidebar.AccountCard takes one Sidebar.AccountMenu');
    registered.current = true;
    setHasMenu(true);
    return () => { registered.current = false; setHasMenu(false); };
  }, []);
  const account = React.useMemo(() => ({ anchor: card, register }), [register]);
  useIsomorphicLayoutEffect(() => { if (!hasMenu) setOpen(false); }, [hasMenu]);
  const content = h('div', { ...props, ref: card, className: cx('muxui-sidebar__account-card', className) }, h('div', { className: 'muxui-sidebar__account-avatar-wrap' }, avatarSrc ? h('img', { src: avatarSrc, alt: avatarAlt == null ? name : avatarAlt, className: 'muxui-sidebar__account-avatar' }) : h('div', { className: 'muxui-sidebar__account-avatar muxui-sidebar__account-avatar--placeholder', 'aria-hidden': true }, name?.charAt(0)), status && h('span', { className: `muxui-sidebar__account-status muxui-sidebar__account-status--${status}`, 'aria-label': status === 'online' ? labels.sidebarAccountOnline : labels.sidebarAccountOffline })), h('div', { className: 'muxui-sidebar__account-info' }, h('div', { className: 'muxui-sidebar__account-name' }, name), h('div', { className: 'muxui-sidebar__account-email' }, email)), h(IconButton, { hidden: !hasMenu, className: 'muxui-sidebar__account-trigger', 'aria-label': labels.sidebarAccountOptions }, h(ChevronsUpDownIcon, { className: 'muxui-sidebar__account-trigger-icon', 'aria-hidden': true, focusable: 'false' })), children);
  return h(SidebarAccountContext.Provider, { value: account }, h(AriaMenuTrigger, { isOpen: open && hasMenu && !collapsed, onOpenChange: setOpen, children: content }));
});
const SidebarAccountMenu = /*#__PURE__*/ React.forwardRef<HTMLDivElement, SidebarAccountMenuProps>(function SidebarAccountMenu({ items, children, onAction, className }, ref) {
  const account = useSidebarAccount();
  useIsomorphicLayoutEffect(() => account.register(), [account.register]);
  // The popup opens from the card, not the small button, so it lines up with the card's edge.
  return h(Menu.Popup, { anchorRef: account.anchor, placement: 'top-start' }, h(Menu.List, { items, onAction, ref, className: cx('muxui-sidebar__account-menu', className) }, children));
});
const SidebarMobileTrigger = function SidebarMobileTrigger({ children, logo }: SidebarMobileTriggerProps) {
  const sidebar = React.useContext(SidebarContext);
  const labels = useMuxLabels();
  const [open, setOpen] = React.useState(false);
  const latest = React.useRef({ open, sidebar });
  latest.current = { open, sidebar };
  const header = React.useRef<HTMLElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  // The drawer slides from the inline-start edge and drags closed from anywhere on it.
  const drawer = useDrawerMotion({ open, close: () => setOpen(false), trigger: button, edge: 'inline-start' });
  // The drawer's focused link and dialog when layout took it away, for the column link that should receive focus next.
  const handoff = React.useRef<{ dialog: Element | null; href: string | null } | null>(null);
  const menuButtons = sidebar?.menuButtons;
  useIsomorphicLayoutEffect(() => { const element = button.current as HTMLButtonElement; if (!menuButtons) return undefined; menuButtons.add(element); return () => { menuButtons.delete(element); }; }, [menuButtons]);
  // When layout hides this header (the column took over), an open drawer would be stranded: close it and hand focus to the column.
  React.useEffect(() => {
    if (!menuButtons || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (!latest.current.open || header.current!.getClientRects().length > 0) return;
      const dialog = document.activeElement?.closest('.muxui-sidebar__mobile-dialog') ?? null;
      handoff.current = { dialog, href: dialog ? document.activeElement!.closest('a[href]')?.getAttribute('href') ?? null : null };
      setOpen(false);
    });
    observer.observe(header.current!);
    return () => observer.disconnect();
  }, [menuButtons]);
  const exit = () => {
    const wanted = handoff.current;
    handoff.current = null;
    const { sidebar: current } = latest.current;
    if (wanted && current) sidebarHandoff(() => sidebarColumnCandidates(current, wanted.href), current.roots, (active) => wanted.dialog?.contains(active));
  };
  // The drawer is always full size, so its navigation ignores the folded state of the desktop sidebar. It keeps the Provider's
  // `pictures`, so the same navigation lines up in both.
  // React Aria's DialogTrigger types its children as a prop, and takes the trigger and the overlay as two children.
  // It hands its trigger's id, state and press handler to every pressable inside it, so the logo clears that: a link or
  // button there keeps its own id and action instead of opening the drawer.
  return h(AriaDialogTrigger, { isOpen: open, onOpenChange: setOpen } as AriaDialogTriggerProps,
    h('header', { ref: header, className: 'muxui-sidebar__mobile-header' }, logo && h('div', { className: 'muxui-sidebar__mobile-logo' }, h(ClearPressResponder, null, logo)), h(IconButton, { ref: button, className: 'muxui-sidebar__mobile-trigger', 'aria-label': labels.sidebarOpenNavigation }, h(MenuIcon, { className: 'muxui-sidebar__mobile-trigger-icon', 'aria-hidden': true, focusable: 'false' }))),
    h(AriaModalOverlay, { ref: drawer.overlayRef, isExiting: drawer.isExiting, isDismissable: drawer.isDismissable, shouldCloseOnInteractOutside: drawer.shouldCloseOnInteractOutside, className: 'muxui-sidebar__mobile-overlay' }, h(AriaModal, { ref: drawer.panelRef, className: 'muxui-sidebar__mobile-drawer' }, h(AriaDialog, { 'aria-label': labels.sidebarNavigationName, className: 'muxui-sidebar__mobile-dialog', ...{ 'data-muxui-sidebar-pictures': dataState(sidebar?.pictures) }, children: ({ close }) => h(SidebarContext.Provider, { value: null }, h(SidebarDrawerExit, { exit }), h('div', { className: 'muxui-sidebar__mobile-close-row' }, h(IconButton, { size: 'sm', className: 'muxui-sidebar__mobile-close-btn', onActivate: close, 'aria-label': labels.sidebarCloseNavigation }, h(XIcon, { className: 'muxui-sidebar__mobile-close-icon', 'aria-hidden': true, focusable: 'false' }))), children) }))));
};
const SidebarFeatureCard = /*#__PURE__*/ React.forwardRef<HTMLDivElement, SidebarFeatureCardProps>(function SidebarFeatureCard({ title, description, dismissLabel, onDismiss, ...props }, ref) { const labels = useMuxLabels(); return nativePart('div', 'muxui-sidebar__feature-card', props, ref, h(React.Fragment, null, title && h('div', { className: 'muxui-sidebar__feature-card-title' }, title), description && h('div', { className: 'muxui-sidebar__feature-card-description' }, description), props.children, onDismiss && h('button', { type: 'button', className: 'muxui-sidebar__feature-card-dismiss', onClick: onDismiss }, dismissLabel == null ? labels.sidebarDismiss : dismissLabel))); });

export const Sidebar: {
  Provider: ComponentType<SidebarProviderProps>;
  Root: ForwardRefExoticComponent<SidebarProps & RefAttributes<HTMLElement>>;
  Toggle: ForwardRefExoticComponent<SidebarToggleProps & RefAttributes<HTMLButtonElement>>;
  Header: ForwardRefExoticComponent<PartProps<HTMLDivElement> & RefAttributes<HTMLDivElement>>;
  Search: ForwardRefExoticComponent<SidebarSearchProps & RefAttributes<HTMLDivElement>>;
  Divider: ForwardRefExoticComponent<PartProps<HTMLHRElement> & RefAttributes<HTMLHRElement>>;
  NavList: ForwardRefExoticComponent<SidebarNavListProps & RefAttributes<HTMLUListElement>>;
  /** A decorative break between groups of rows inside a NavList or Section, hidden from assistive technology. */
  NavDivider: ForwardRefExoticComponent<PartProps<HTMLLIElement> & RefAttributes<HTMLLIElement>>;
  Section: ForwardRefExoticComponent<SidebarSectionProps & RefAttributes<HTMLLIElement>>;
  NavItem: ComponentType<SidebarNavItemProps>;
  /** A link that stands out among a list's rows, with a title, up to two more lines, a picture and a colour of its own. */
  NavTile: ComponentType<SidebarNavTileProps>;
  NavButton: ForwardRefExoticComponent<SidebarNavButtonProps & RefAttributes<HTMLAnchorElement>>;
  /** Shows the account. While an `AccountMenu` is mounted inside it, its Account options button opens that menu; without one the card has no button. */
  AccountCard: ForwardRefExoticComponent<SidebarAccountCardProps & RefAttributes<HTMLDivElement>>;
  /** The menu the card's Account options button opens: pass `Menu.Item`, `Menu.Section`, and `Menu.Separator` children, or `items`, and read the chosen item from `onAction`. Only valid inside `AccountCard`, one per card. */
  AccountMenu: ForwardRefExoticComponent<SidebarAccountMenuProps & RefAttributes<HTMLDivElement>>;
  MobileTrigger: ComponentType<SidebarMobileTriggerProps>;
  FeatureCard: ForwardRefExoticComponent<SidebarFeatureCardProps & RefAttributes<HTMLDivElement>>;
  /** The column's foot after the nav list, which stays in view while the list scrolls, open or folded. */
  Footer: ForwardRefExoticComponent<PartProps<HTMLDivElement> & RefAttributes<HTMLDivElement>>;
} = /*#__PURE__*/ Object.freeze({
  Provider: SidebarProvider,
  Root: SidebarRoot,
  Toggle: SidebarToggle,
  Header: SidebarHeader,
  Search: SidebarSearch,
  Divider: SidebarDivider,
  NavList: SidebarNavList,
  NavDivider: SidebarNavDivider,
  Section: SidebarSection,
  NavItem: SidebarNavItem,
  NavTile: SidebarNavTile,
  NavButton: SidebarNavButton,
  AccountCard: SidebarAccountCard,
  AccountMenu: SidebarAccountMenu,
  MobileTrigger: SidebarMobileTrigger,
  FeatureCard: SidebarFeatureCard,
  Footer: SidebarFooter,
});
