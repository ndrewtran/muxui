import { classFrame, iconButtonFrames } from './shared/scenarios.mjs';

const isDesktop = (variant) => variant.axes.layout === 'desktop';
const LINKS = ['Docs', 'Components', 'Blocks'];
const links = (current) => LINKS.map((label, index) => ({ $h: 'HeaderNav.NavButton', href: `#${label.toLowerCase()}`, current: index === current, children: label }));
const logo = { $h: 'HeaderNav.Logo', children: 'Logo' };
const navigation = (current) => ({ $h: 'HeaderNav.Secondary', 'aria-label': 'Main', children: links(current) });
const actions = { $h: 'HeaderNav.Actions', children: { $h: 'Button', variant: 'primary', children: 'Sign in' } };
// Desktop shows the links and actions; mobile hides them behind the drawer trigger, which holds both.
const children = (layout, current = 0) => (layout === 'desktop'
  ? [logo, navigation(current), actions]
  : [logo, { $h: 'HeaderNav.MobileTrigger', children: [navigation(current), actions] }]);
const navButton = (index) => `.muxui-header-nav__secondary > .muxui-header-nav__nav-button:nth-child(${index})`;

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'header-nav',
  components: [{
    name: 'HeaderNav',
    component: 'HeaderNav.Root',
    axes: [
      'variant',
      { name: 'Layout', values: { desktop: { children: children('desktop') }, mobile: { children: children('mobile') } } },
    ],
    // The library's rest state is default; mobile rests closed.
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'closed', 'open', 'current', ['close', 'hovered'], ['close', 'focus-visible']],
    // The second link becomes the current page; the drawer opens and closes from its trigger, which no prop sets, so the
    // open and close states draw it closed.
    semantics: { current: { children: children('desktop', 1) } },
    scenarios: { closed: {}, open: {} },
    targets: { close: '.muxui-header-nav__mobile-trigger' },
    // Hover and focus land on the second link, which is not current; on mobile, on the drawer trigger.
    stateTarget: (variant) => (isDesktop(variant) ? navButton(2) : '.muxui-header-nav__mobile-trigger'),
    // The library's 16 variants: each variant's desktop states and its mobile drawer states.
    exclude: (variant) => {
      const desktopState = ['default', 'hovered', 'focus-visible', 'current'].includes(variant.state);
      return isDesktop(variant) !== desktopState;
    },
    fixture: { 'aria-label': 'Site' },
    properties: [
      { name: 'Logo', type: 'SLOT', part: 'logo' },
      { name: 'Navigation', type: 'SLOT', part: 'navigation' },
      { name: 'Show actions', type: 'BOOLEAN', part: 'actions', default: true },
      { name: 'Actions', type: 'SLOT', part: 'actions' },
      { name: 'First link', type: 'TEXT', part: 'link-1-text' },
      { name: 'Second link', type: 'TEXT', part: 'link-2-text' },
      { name: 'Third link', type: 'TEXT', part: 'link-3-text' },
    ],
    parts: [
      {
        id: 'root', node: 'FRAME', selector: '.muxui-header-nav', bind: ['fill', 'overlay', 'stroke', 'padding', 'gap', 'size'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'SPACE_BETWEEN', previewWidth: 960 },
      },
      { ...classFrame('logo', 'root', '.muxui-header-nav__logo', { align: 'CENTER' }), name: 'Logo' },
      { id: 'logo-text', parent: 'logo', node: 'TEXT', selector: '.muxui-header-nav__logo', bind: ['text'] },
      { ...classFrame('navigation', 'root', '.muxui-header-nav > .muxui-header-nav__secondary', { bind: ['gap'], align: 'CENTER', when: isDesktop }), name: 'Navigation' },
      ...[1, 2, 3].flatMap((index) => [
        classFrame(`link-${index}`, 'navigation', navButton(index), { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size'], align: 'CENTER', when: isDesktop }),
        { id: `link-${index}-text`, parent: `link-${index}`, node: 'TEXT', selector: navButton(index), bind: ['text'], when: isDesktop },
      ]),
      { ...classFrame('actions', 'root', '.muxui-header-nav > .muxui-header-nav__actions', { bind: ['gap'], align: 'CENTER', when: isDesktop }), name: 'Actions' },
      { id: 'action', parent: 'actions', name: 'muxui-button', node: 'INSTANCE', of: 'button/Button', values: { Kind: 'primary', Size: 'md' }, selector: '.muxui-header-nav > .muxui-header-nav__actions > .muxui-button', bind: [], modes: [{ collection: 'Icon colour', mode: 'Primary' }], when: isDesktop },
      // The drawer trigger, an IconButton drawn as frames; its menu glyph is a Foundations helper the generator does not plan.
      ...iconButtonFrames('menu', 'root', '.muxui-header-nav__mobile-trigger', { when: (variant) => !isDesktop(variant) }),
    ],
    preview: ['variant=inverse,layout=desktop,state=default', 'variant=background,layout=desktop,state=default', 'variant=inverse,layout=desktop,state=hovered', 'variant=inverse,layout=mobile,state=closed'],
    notes: [
      'The fixture is HeaderNav.Root with a logo, three links (the first current), and a primary Sign in Button in the Primary icon colour mode; mobile replaces the links and actions with the drawer trigger.',
      'Hover and focus land on the second link; current moves the current page to it.',
      'The drawer opens only from its trigger, which no prop sets, so open draws it closed, and close-hovered and close-focus-visible hover and focus the drawer trigger, since the close button is inside the closed drawer. The library\'s close icon is a Foundations helper.',
      'The header fills its container; the component takes the library\'s 960px preview width.',
    ],
  }],
};
