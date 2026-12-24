import { marginFrame } from './shared/common.mjs';
import { classFrame, classText, ICON, iconButtonFrames } from './shared/scenarios.mjs';

const isMobile = (variant) => variant.axes.layout === 'mobile';
const groupOpen = (variant) => variant.state !== 'group-closed';
// The sidebar's content as the library draws it, in its order; `options` are the states that change it.
function content({ current = true, external = false, open = true, status = 'online' } = {}) {
  return [
    { $h: 'Sidebar.Header', children: 'Field team' },
    { $h: 'Sidebar.Search', placeholder: 'Search' },
    { $h: 'Sidebar.Divider' },
    {
      $h: 'Sidebar.NavList',
      children: [
        { $h: 'Sidebar.NavItem', href: '#overview', current, external, badge: '3', children: 'Overview' },
        { $h: 'Sidebar.NavItem', defaultExpanded: open, items: [{ href: '#now', label: 'Now' }, { href: '#next', label: 'Next' }, { href: '#later', label: 'Later' }], children: 'Roadmap' },
        { $h: 'Sidebar.NavDivider' },
        {
          $h: 'Sidebar.Section',
          label: 'Projects',
          children: { $h: 'Sidebar.NavItem', href: '#alpha', action: { $h: 'IconButton', 'aria-label': 'Project options', size: 'sm', variant: 'ghost', children: ICON }, children: 'Alpha' },
        },
      ],
    },
    { $h: 'Sidebar.Footer', children: { $h: 'Sidebar.NavList', children: { $h: 'Sidebar.NavItem', href: '#settings', children: 'Settings' } } },
    { $h: 'Sidebar.AccountCard', name: 'Sample user', email: 'sample@example.com', status, children: { $h: 'Sidebar.AccountMenu', items: [{ id: 'profile', label: 'Profile' }], onAction: '$noop' } },
    { $h: 'Sidebar.FeatureCard', title: 'Feature title', description: 'Feature description', dismissLabel: 'Dismiss', onDismiss: '$noop' },
  ];
}
// The fixture is a Provider (which folds and opens the drawer) around the Root; the Root takes the density.
const root = (density, options, extra = {}) => ({ $h: 'Sidebar.Root', 'aria-label': 'Workspace', density, ...extra, children: content(options) });
const tree = (density, options, extra) => ({ children: root(density, options, extra) });

// The rail's list comes before the footer's, so a selector's first match is in it.
const navList = '.muxui-sidebar__nav-list';
const topItem = (index) => `.muxui-sidebar__nav-list > .muxui-sidebar__nav-item:nth-child(${index})`;
const accountCard = '.muxui-sidebar__account-card';
const featureCard = '.muxui-sidebar__feature-card';
const navLinkBind = ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'sidebar',
  components: [{
    name: 'Sidebar',
    component: 'Sidebar.Provider',
    axes: [
      { name: 'Density', values: { default: tree('default'), compact: tree('compact') } },
      // Collapsed folds the rail; mobile adds the drawer trigger, which the library draws in place of the rail.
      { name: 'Layout', values: { expanded: {}, collapsed: { defaultCollapsed: true }, mobile: { children: [{ $h: 'Sidebar.MobileTrigger', children: content() }, root('default')] } } },
    ],
    rest: 'default',
    // The library's account-menu-open and mobile-open are left out: the account menu and the drawer open only on a
    // press, which no prop does. Its nav-keyboard-focus is left out too: keyboard focus on a row is focus-visible.
    states: ['default', 'group-closed', 'hovered', 'focus-visible', 'no-border', 'not-current', 'offline', 'external', 'mobile-closed'],
    scenarios: {
      external: tree('default', { external: true }),
      'group-closed': tree('default', { open: false }),
      'no-border': tree('default', {}, { hideBorder: true }),
      'not-current': tree('default', { current: false }),
      offline: tree('default', { status: 'offline' }),
      // The mobile layout at rest: the drawer trigger shows and the drawer is closed.
      'mobile-closed': {},
    },
    // Hover and focus land on the first row's link.
    stateTarget: `${topItem(1)} .muxui-sidebar__nav-link`,
    // Every rail state on the default density, open; each density open and folded at rest; the closed drawer on mobile.
    exclude: (variant) => {
      const { density, layout } = variant.axes;
      const drawerState = variant.state === 'mobile-closed';
      if (layout === 'mobile') return !drawerState || density !== 'default';
      if (drawerState) return true;
      if (layout === 'collapsed' || density === 'compact') return variant.state !== 'default';
      return false;
    },
    fixture: {},
    properties: [
      { name: 'Show search', type: 'BOOLEAN', part: 'search', default: true },
      { name: 'Show account', type: 'BOOLEAN', part: ['account-margin', 'account'], default: true },
      { name: 'Show status', type: 'BOOLEAN', part: 'account-status', default: true },
      { name: 'Account name', type: 'TEXT', part: 'account-name-text' },
      { name: 'Account email', type: 'TEXT', part: 'account-email-text' },
      { name: 'Show feature', type: 'BOOLEAN', part: ['feature-margin', 'feature'], default: true },
      { name: 'Feature title', type: 'TEXT', part: 'feature-title-text' },
      { name: 'Feature description', type: 'TEXT', part: 'feature-description-text' },
      { name: 'Dismiss label', type: 'TEXT', part: 'feature-dismiss-text' },
      { name: 'Header', type: 'SLOT', part: 'header' },
      { name: 'Navigation', type: 'SLOT', part: 'navigation' },
      { name: 'Footer', type: 'SLOT', part: 'footer' },
      { name: 'Show badge', type: 'BOOLEAN', part: 'item-1-badge', default: true },
      { name: 'Section label', type: 'TEXT', part: 'section-label-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-sidebar', bind: ['fill', 'overlay', 'stroke', 'size'], layout: { direction: 'VERTICAL', previewWidth: 256 } },
      { ...classFrame('header', 'root', '.muxui-sidebar__header', { bind: ['padding', 'gap'], align: 'CENTER' }), name: 'Header' },
      { id: 'header-text', parent: 'header', node: 'TEXT', selector: '.muxui-sidebar__header', bind: ['text'] },
      // The search field; its magnifier is a Foundations helper in the library, which the generator does not plan.
      classFrame('search', 'root', '.muxui-sidebar__search', { bind: ['padding', 'gap'], align: 'CENTER' }),
      classFrame('search-input', 'search', '.muxui-sidebar__search-input', { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size'], align: 'CENTER' }),
      { id: 'search-placeholder', parent: 'search-input', node: 'TEXT', selector: '.muxui-sidebar__search-input', pseudo: 'placeholder', bind: ['text'] },
      marginFrame('divider-margin', 'root', 'muxui-sidebar__divider', '.muxui-sidebar__divider'),
      classFrame('divider', 'divider-margin', '.muxui-sidebar__divider', { bind: ['fill', 'stroke', 'size'] }),
      { ...classFrame('navigation', 'root', navList, { bind: ['padding', 'gap'], direction: 'VERTICAL' }), name: 'Navigation' },
      // The current row with its badge.
      classFrame('item-1', 'navigation', topItem(1), { direction: 'VERTICAL' }),
      classFrame('item-1-link', 'item-1', `${topItem(1)} > .muxui-sidebar__nav-link`, { bind: navLinkBind, align: 'CENTER' }),
      ...classText('item-1-label', 'item-1-link', `${topItem(1)} .muxui-sidebar__nav-label`),
      ...classText('item-1-badge', 'item-1-link', `${topItem(1)} .muxui-sidebar__nav-badge`),
      // A group: its disclosure row and, open, its three child rows. Its chevron is a Foundations helper in the library.
      classFrame('item-2', 'navigation', topItem(2), { direction: 'VERTICAL' }),
      classFrame('item-2-details', 'item-2', `${topItem(2)} > .muxui-sidebar__nav-details`, { direction: 'VERTICAL' }),
      classFrame('item-2-link', 'item-2-details', `${topItem(2)} .muxui-sidebar__nav-details > .muxui-sidebar__nav-link`, { bind: navLinkBind, align: 'CENTER' }),
      ...classText('item-2-label', 'item-2-link', `${topItem(2)} .muxui-sidebar__nav-details > .muxui-sidebar__nav-link .muxui-sidebar__nav-label`),
      classFrame('item-2-children', 'item-2-details', `${topItem(2)} .muxui-sidebar__nav-children`, { bind: ['padding', 'gap'], direction: 'VERTICAL', when: groupOpen }),
      ...[1, 2, 3].flatMap((index) => {
        const at = `${topItem(2)} .muxui-sidebar__nav-children > .muxui-sidebar__nav-item:nth-child(${index})`;
        return [
          classFrame(`child-${index}`, 'item-2-children', at, { direction: 'VERTICAL', when: groupOpen }),
          classFrame(`child-${index}-link`, `child-${index}`, `${at} > .muxui-sidebar__nav-link`, { bind: navLinkBind, align: 'CENTER', when: groupOpen }),
          { id: `child-${index}-text`, parent: `child-${index}-link`, node: 'TEXT', selector: `${at} > .muxui-sidebar__nav-link`, bind: ['text'], when: groupOpen },
        ];
      }),
      marginFrame('nav-divider-margin', 'navigation', 'muxui-sidebar__nav-divider', '.muxui-sidebar__nav-divider'),
      classFrame('nav-divider', 'nav-divider-margin', '.muxui-sidebar__nav-divider', { bind: ['padding'] }),
      { id: 'nav-divider-line', parent: 'nav-divider', name: '::before', node: 'FRAME', selector: '.muxui-sidebar__nav-divider', pseudo: 'before', bind: ['stroke', 'size'], layout: { direction: 'HORIZONTAL' } },
      // A section with one row that has a row action, an instance of the IconButton record.
      marginFrame('section-margin', 'navigation', 'muxui-sidebar__section', '.muxui-sidebar__section'),
      classFrame('section', 'section-margin', '.muxui-sidebar__section', { bind: ['gap'], direction: 'VERTICAL' }),
      ...classText('section-label', 'section', '.muxui-sidebar__section-label'),
      classFrame('section-items', 'section', '.muxui-sidebar__section-items', { bind: ['gap'], direction: 'VERTICAL' }),
      classFrame('section-item', 'section-items', '.muxui-sidebar__section-items > .muxui-sidebar__nav-item', { direction: 'VERTICAL' }),
      classFrame('section-row', 'section-item', '.muxui-sidebar__section-items .muxui-sidebar__nav-row', { align: 'CENTER' }),
      classFrame('section-link', 'section-row', '.muxui-sidebar__section-items .muxui-sidebar__nav-row > .muxui-sidebar__nav-link', { bind: navLinkBind, align: 'CENTER' }),
      ...classText('section-link-label', 'section-link', '.muxui-sidebar__section-items .muxui-sidebar__nav-row .muxui-sidebar__nav-label'),
      classFrame('section-action', 'section-row', '.muxui-sidebar__section-items .muxui-sidebar__nav-action', { align: 'CENTER' }),
      { id: 'section-action-button', parent: 'section-action', name: 'muxui-button', node: 'INSTANCE', of: 'icon-button/IconButton', selector: '.muxui-sidebar__section-items .muxui-sidebar__nav-action > .muxui-button', bind: [] },
      { ...classFrame('footer', 'root', '.muxui-sidebar__footer', { bind: ['fill', 'padding', 'gap'], direction: 'VERTICAL' }), name: 'Footer' },
      classFrame('footer-list', 'footer', '.muxui-sidebar__footer .muxui-sidebar__nav-list', { bind: ['padding', 'gap'], direction: 'VERTICAL' }),
      classFrame('footer-item', 'footer-list', '.muxui-sidebar__footer .muxui-sidebar__nav-item', { direction: 'VERTICAL' }),
      classFrame('footer-link', 'footer-item', '.muxui-sidebar__footer .muxui-sidebar__nav-link', { bind: navLinkBind, align: 'CENTER' }),
      ...classText('footer-label', 'footer-link', '.muxui-sidebar__footer .muxui-sidebar__nav-label'),
      marginFrame('account-margin', 'root', 'muxui-sidebar__account-card', accountCard),
      classFrame('account', 'account-margin', accountCard, { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'shadow'], align: 'CENTER' }),
      classFrame('account-avatar-wrap', 'account', `${accountCard} .muxui-sidebar__account-avatar-wrap`, { bind: ['size'] }),
      classFrame('account-avatar', 'account-avatar-wrap', `${accountCard} .muxui-sidebar__account-avatar`, { bind: ['fill', 'radius', 'size'], align: 'CENTER' }),
      { id: 'account-avatar-text', parent: 'account-avatar', node: 'TEXT', selector: `${accountCard} .muxui-sidebar__account-avatar`, bind: ['text'] },
      classFrame('account-status', 'account-avatar-wrap', `${accountCard} .muxui-sidebar__account-status`, { bind: ['fill', 'stroke', 'radius', 'size', 'inset'] }),
      classFrame('account-info', 'account', `${accountCard} .muxui-sidebar__account-info`, { direction: 'VERTICAL' }),
      ...classText('account-name', 'account-info', `${accountCard} .muxui-sidebar__account-name`),
      ...classText('account-email', 'account-info', `${accountCard} .muxui-sidebar__account-email`),
      // The account options button; its glyph is a Foundations helper in the library, which the generator does not plan.
      ...iconButtonFrames('account-trigger', 'account', `${accountCard} .muxui-sidebar__account-trigger`),
      marginFrame('feature-margin', 'root', 'muxui-sidebar__feature-card', featureCard),
      classFrame('feature', 'feature-margin', featureCard, { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap'], direction: 'VERTICAL' }),
      ...classText('feature-title', 'feature', `${featureCard} .muxui-sidebar__feature-card-title`),
      ...classText('feature-description', 'feature', `${featureCard} .muxui-sidebar__feature-card-description`),
      classFrame('feature-dismiss', 'feature', `${featureCard} .muxui-sidebar__feature-card-dismiss`, { bind: ['fill', 'radius', 'padding'], align: 'CENTER' }),
      { id: 'feature-dismiss-text', parent: 'feature-dismiss', node: 'TEXT', selector: `${featureCard} .muxui-sidebar__feature-card-dismiss`, bind: ['text'] },
      { id: 'feature-dismiss-outline', parent: 'feature-dismiss', name: 'Focus outline', node: 'FRAME', selector: `${featureCard} .muxui-sidebar__feature-card-dismiss`, bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      // The drawer trigger on mobile; its glyph is a Foundations helper in the library.
      ...iconButtonFrames('mobile-trigger', 'root', '.muxui-sidebar__mobile-trigger', { when: isMobile }),
    ],
    preview: ['density=default,layout=expanded,state=default', 'density=compact,layout=expanded,state=default', 'density=default,layout=collapsed,state=default', 'density=default,layout=expanded,state=group-closed'],
    notes: [
      'The fixture is a Provider around the Root, with a header, search, divider, a nav list (a current row with a badge, an open group of three, a divider and a section whose row has an action), a footer list, an account card with its menu, and a feature card, in the library\'s order.',
      'Collapsed folds the rail through the Provider; mobile adds the drawer trigger, with the drawer closed.',
      'The library\'s account-menu-open and mobile-open states are left out: the account menu and the drawer open only on a press, which no prop does. Its nav-keyboard-focus is left out as well: keyboard focus on a nav row is the focus-visible state.',
      'Rows are drawn without icons: the nav icons, chevrons, search, account and drawer glyphs are Foundations helpers in the library, which the generator does not plan. The row action is an IconButton instance.',
      'React leads: NavTile, a link that stands out with a picture and a colour in one of three variants, has no layer or variant here until the library sync (#627); the fixture draws none.',
      'The rail fills its container; the component takes a 256px preview width, the 16rem the examples use.',
    ],
  }],
};
