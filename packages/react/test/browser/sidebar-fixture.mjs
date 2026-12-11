import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';

// The Sidebar pages and in-page readers that several sidebar-*.test.mjs files share, and the start-up of the folding
// rail's tests. Each test file picks its own engines.

export const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Sidebar } from '/src/supplemental/sidebar.ts';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
const Icon = ({ className }) => h('svg', { className, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }));
window.__changes = [];
window.__vetoed = [];
window.__actions = [];
// A control outside Sidebar that handles the fold chord itself, with and without stopping its propagation.
const veto = (id, stop) => h('button', { type: 'button', id, onKeyDown: (event) => {
  if (event.key.toLowerCase() !== 'b' || !(event.metaKey || event.ctrlKey)) return;
  window.__vetoed.push(event.nativeEvent.defaultPrevented);
  event.preventDefault();
  if (stop) event.stopPropagation();
} }, id);

function Shell() {
  const [mounted, setMounted] = React.useState(true);
  const [folded, setFolded] = React.useState(params.get('folded') === '1');
  const controlled = params.get('mode') === 'controlled';
  const [shortcut, setShortcut] = React.useState('b');
  window.__setShortcut = setShortcut;
  const provider = {
    shortcut: params.get('shortcut') === 'none' ? undefined : shortcut,
    ...(controlled
      ? {
        collapsed: folded,
        // A parent may apply the change late (delay) or never (reject).
        onCollapsedChange: (next) => {
          window.__changes.push(next);
          if (params.get('reject') === '1') return;
          const delay = Number(params.get('delay') ?? 0);
          if (delay > 0) setTimeout(() => setFolded(next), delay); else setFolded(next);
        },
      }
      : { defaultCollapsed: folded, onCollapsedChange: (next) => window.__changes.push(next) }),
  };
  window.__fold = setFolded;
  const shell = h('div', { className: 'shell' },
    h(Sidebar.Root, { 'aria-label': 'Workspace' },
      h(Sidebar.Header, null,
        h('button', { type: 'button', className: 'switcher' }, h('span', { className: 'tile', 'aria-hidden': true }, 'S'), 'Sample workspace'),
        h(Sidebar.Search)),
      h(Sidebar.NavList, { 'aria-label': 'Workspace' },
        h(Sidebar.NavItem, { href: '#home', icon: Icon }, 'Home'),
        h(Sidebar.NavItem, { href: '#inbox', icon: Icon, badge: '3' }, 'Inbox'),
        h(Sidebar.NavItem, { href: '#docs' }, 'Docs'),
        h(Sidebar.NavItem, { href: '#wiki' }, h('span', null, 'Wiki')),
        h(Sidebar.NavItem, { href: '#raw' }, h('svg', { role: 'img', 'aria-label': 'Raw', width: 1, height: 1 })),
        h(Sidebar.Section, { label: 'Projects' },
          h(Sidebar.NavItem, { href: '#overview', icon: Icon, badge: '12', current: true }, 'Overview'),
          h(Sidebar.NavItem, { icon: Icon, items: [{ href: '#now', label: 'Now' }, { href: '#next', label: 'Next' }] }, 'Roadmap'))),
      h(Sidebar.FeatureCard, { title: 'Try Scale', description: 'Explore tokens', onDismiss: () => {} }),
      h(Sidebar.AccountCard, { name: 'Sample user', email: 'sample@example.com' }, h(Sidebar.AccountMenu, { items: ['Profile', 'Sign out'] }))),
    h('main', { className: 'main' },
      params.get('toggle') !== 'none' && h(Sidebar.Toggle, { size: 'sm', disabled: params.get('toggle') === 'disabled' }),
      veto('veto', true),
      veto('veto-soft', false),
      h('input', { id: 'field', 'aria-label': 'Notes' }),
      h('div', { id: 'editor', contentEditable: true, role: 'textbox', 'aria-label': 'Editor', suppressContentEditableWarning: true }, 'Draft'),
      h('button', { type: 'button', id: 'external', onClick: () => setFolded((value) => !value) }, 'Set folded'),
      h('button', { type: 'button', id: 'unmount', onClick: () => setMounted(false) }, 'Unmount')));
  // A second Provider with the same shortcut, mounted after the first.
  const second = params.get('providers') === '2' && h(Sidebar.Provider, { shortcut: 'b' },
    h(Sidebar.Root, { 'aria-label': 'Second' }, h(Sidebar.NavList, { 'aria-label': 'Second links' }, h(Sidebar.NavItem, { href: '#second', icon: Icon }, 'Second'))),
    h(Sidebar.Toggle, { 'aria-label': 'Toggle second' }));
  return h(React.Fragment, null, h('button', { id: 'before', tabIndex: 0 }, 'Before'), mounted ? h(Sidebar.Provider, provider, shell) : null, second);
}
// A column and a drawer that consumer CSS swaps by container width, as a responsive shell does. With ?fold, a Toggle
// folds the column and the drawer holds a Search field, which shows as a button only when folded.
const pages = () => h(Sidebar.NavList, { 'aria-label': 'Pages' },
  h(Sidebar.NavItem, { href: '#home', icon: Icon }, 'Home'),
  h(Sidebar.NavItem, { href: '#overview', icon: Icon, current: true }, 'Overview'));
// The workspace switcher: a Menu inside the drawer, whose popover is a second overlay to close with it.
const switcher = h(Menu.Root, null, h(Menu.Trigger, null, 'Workspaces'), h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Workspace list', items: ['Sample workspace', 'Example team'] })));
function Responsive() {
  return h(Sidebar.Provider, null,
    h('div', { className: 'rwd-frame' }, h('div', { className: 'rwd' },
      h('div', { className: 'rwd-mobile' }, h(Sidebar.MobileTrigger, { logo: 'Mux' }, h(React.Fragment, null, switcher, params.has('fold') && h(Sidebar.Search), pages()))),
      h(Sidebar.Root, { className: 'rwd-column', 'aria-label': 'Workspace' },
        params.has('autofocus') && h('input', { id: 'root-input', 'aria-label': 'Filter', autoFocus: true }),
        pages()))),
    params.has('fold') && h(Sidebar.Toggle),
    h('button', { type: 'button', id: 'outside' }, 'Outside'));
}
// The account card at the foot of the column, whose options button opens the account menu.
// Radios, a disabled fieldset and a positive tabindex around the card: the real Tab order is not the DOM order.
// WebKit on macOS skips plain buttons in sequential navigation, so the plain ones carry an explicit tabindex.
const radios = (name, checked) => h('div', null, [0, 1, 2].map((index) => h('input', { key: index, type: 'radio', name, id: name + index, 'aria-label': name + ' ' + index, tabIndex: 0, defaultChecked: index === checked })));
const around = {
  fieldset: { after: [h('fieldset', { key: 'fieldset', disabled: true }, h('button', { type: 'button', id: 'trapped', tabIndex: 0 }, 'Trapped')), h('button', { key: 'after', type: 'button', id: 'after-fieldset', tabIndex: 0 }, 'After fieldset')] },
  positive: { after: [h('button', { key: 'positive', type: 'button', id: 'positive', tabIndex: 1 }, 'Positive')] },
  radios: { before: [radios('rb', 0)], after: [radios('ra', 1)] },
}[params.get('around')] ?? {};
function Account() {
  return h(Sidebar.Provider, { shortcut: 'b' },
    h('div', { className: 'shell' },
      h(Sidebar.Root, { 'aria-label': 'Account' },
        h(Sidebar.NavList, { 'aria-label': 'Account pages' }, h(Sidebar.NavItem, { href: '#home', icon: Icon }, 'Home')),
        around.before,
        h(Sidebar.AccountCard, { name: 'Sample user', email: 'sample@example.com' },
          params.get('menu') === 'none'
            ? h('span', null, 'Not a menu')
            : h(Sidebar.AccountMenu, { onAction: (item) => window.__actions.push(item.id) },
              h(Menu.Item, { id: 'profile' }, 'Profile'),
              h(Menu.Separator),
              h(Menu.Item, { id: 'sign-out' }, 'Sign out')))),
      h('main', { className: 'main' }, around.after, h(Sidebar.Toggle), h('button', { type: 'button', id: 'outside' }, 'Outside'))));
}
createRoot(document.getElementById('root')).render(h({ rwd: Responsive, account: Account }[params.get('layout')] ?? Shell));
// An editable control inside a shadow root: the document only sees its host.
const host = document.createElement('div');
host.id = 'shadow-host';
document.body.append(host);
host.attachShadow({ mode: 'open' }).innerHTML = '<input aria-label="Shadow notes">';
`;

const css = `
.shell { display: flex; block-size: 40rem; overflow: hidden; border: 1px solid var(--muxui-semantic-border-default); }
.main { display: flex; flex-direction: column; align-items: flex-start; flex: 1; min-inline-size: 0; gap: 8px; padding: 12px; }
.switcher { display: flex; align-items: center; gap: 8px; inline-size: 100%; padding: 4px; border: 0; background: transparent; color: inherit; }
.tile { display: grid; place-items: center; flex: none; inline-size: 2rem; block-size: 2rem; border-radius: 6px; background: var(--muxui-semantic-surface-track); }
.muxui-sidebar .muxui-sidebar__account-card { margin-block-start: auto; }
.rwd-frame { container-type: inline-size; }
.rwd { display: flex; block-size: 24rem; }
.rwd-column { display: none; }
@container (min-width: 40rem) { .rwd-mobile { display: none; } .rwd-column { display: flex; } }
@keyframes rwd-slow-exit { from { opacity: 1; } to { opacity: 0; } }
html[data-slow-exit] .muxui-sidebar__mobile-overlay[data-muxui-state-exiting] { animation: rwd-slow-exit 600ms linear forwards; }
`;

export const page = (url) => pageShell({
  attributes: `data-muxui-color-scheme="${url.searchParams.get('scheme') === 'dark' ? 'dark' : 'light'}"${url.searchParams.get('motion') === 'reduced' ? ' data-muxui-motion="reduced"' : ''}${url.searchParams.has('slowexit') ? ' data-slow-exit' : ''}`,
  head: `<link rel="stylesheet" href="/generated/styles.css"><style>${css}</style>`,
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/sidebar-entry.mjs',
});

/** Rail geometry, state, and the Toggle contract; runs in the page. */
export function readSidebar() {
  const root = document.querySelector('aside');
  const toggle = document.querySelector('.muxui-sidebar__toggle');
  const probe = document.createElement('div');
  probe.style.inlineSize = 'var(--muxui-component-sidebar-rail-size)';
  root.append(probe);
  const railContent = probe.getBoundingClientRect().width;
  probe.remove();
  const border = parseFloat(getComputedStyle(root).borderRightWidth);
  const overflowing = [...root.querySelectorAll('.muxui-sidebar__header, .muxui-sidebar__nav-list, .muxui-sidebar__account-card, .muxui-sidebar__nav-link, .muxui-sidebar__search-button')]
    .filter((node) => node.getClientRects().length > 0 && node.getBoundingClientRect().right > root.getBoundingClientRect().right + 0.5)
    .map((node) => node.className);
  return {
    collapsed: root.hasAttribute('data-muxui-collapsed'),
    width: root.getBoundingClientRect().width,
    railWidth: railContent + border,
    id: root.id,
    expanded: toggle.getAttribute('aria-expanded'),
    controls: toggle.getAttribute('aria-controls'),
    toggleName: toggle.getAttribute('aria-label'),
    rootOverflow: root.scrollWidth - root.clientWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    overflowing,
    transition: getComputedStyle(root).transitionDuration,
  };
}

/** Visible box of a node, or null when it has no layout box or is hidden; runs in the page. */
export function boxOf(selector) {
  const node = document.querySelector(selector);
  if (!node || node.getClientRects().length === 0 || getComputedStyle(node).visibility === 'hidden') return null;
  const { left, top, width, height } = node.getBoundingClientRect();
  return { left, top, width, height };
}

/** WCAG contrast of a node's text or icon color against the background painted behind it; runs in the page, where canvas resolves any CSS color. */
export function contrastOf({ selector, color, behind = selector }) {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pixel = (...layers) => {
    context.clearRect(0, 0, 1, 1);
    for (const css of layers) {
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
    }
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  const luminance = ([r, g, b]) => {
    const [red, green, blue] = [r, g, b].map((value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const element = document.querySelector(selector);
  // Stack the backgrounds behind the node (or the `behind` node), nearest on top, down to the first opaque one: a hovered link tints what is under it.
  const layers = [];
  for (let node = document.querySelector(behind); node; node = node.parentElement) {
    const paint = getComputedStyle(node).backgroundColor;
    const alpha = pixel(paint)[3];
    if (alpha > 0) layers.unshift(paint);
    if (alpha === 255) break;
  }
  const [high, low] = [luminance(pixel(color ?? getComputedStyle(element).color)), luminance(pixel(...layers))].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/**
 * Clicks `selector` to fold or unfold Root and returns Root's width before, through and after the fold. Root's own
 * transitions are held and stepped through their time instead of sampled on real frames, so a slow machine reads the
 * same widths; with no transition, only the widths before and after. Runs in the page.
 */
export async function sampleWidths(selector) {
  const root = document.querySelector('aside');
  const folded = root.hasAttribute('data-muxui-collapsed');
  const widths = [root.getBoundingClientRect().width];
  document.querySelector(selector).click();
  while (root.hasAttribute('data-muxui-collapsed') === folded) await new Promise((resolve) => requestAnimationFrame(resolve));
  // Reading the animations flushes style, which starts the transition from the width read above.
  const animations = root.getAnimations();
  for (const animation of animations) animation.pause();
  for (let step = 0; animations.length > 0 && step <= 10; step += 1) {
    for (const animation of animations) animation.currentTime = (step / 10) * animation.effect.getComputedTiming().endTime;
    widths.push(root.getBoundingClientRect().width);
  }
  for (const animation of animations) animation.finish();
  widths.push(root.getBoundingClientRect().width);
  return widths;
}

/**
 * Starts a server and a browser for one folding-rail test and runs `run` with the page helpers: `open` loads the
 * rail page in a context of its own, `read` reads its geometry and state, `settled` waits until a fold has finished,
 * and the rest focus by keyboard, pick the platform's fold chord, and ask what holds focus.
 */
export async function withRail(engine, run) {
  const { url, close } = await startServer({
    entries: ['src/supplemental/sidebar.ts', 'src/collections.mjs'],
    pages: { '/sidebar.html': page },
    modules: { '/sidebar-entry.mjs': entry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    await warmUpServer(browser, `${url}/sidebar.html`, 'aside');
    const open = async (query = '', options = {}) => {
      const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US', ...options });
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await tab.goto(`${url}/sidebar.html${query}`, { waitUntil: 'load' });
      await tab.locator(query.includes('layout=rwd') ? '.rwd' : 'aside').first().waitFor({ timeout: 15_000 });
      await awaitFontsAndFrames(tab);
      return { tab, context, errors };
    };
    const read = (tab) => tab.evaluate(readSidebar);
    const settled = (tab, collapsed, message) => pollUntil(tab, ({ collapsed }) => {
      const root = document.querySelector('aside');
      const probe = document.createElement('div');
      probe.style.inlineSize = 'var(--muxui-component-sidebar-rail-size)';
      root.append(probe);
      const rail = probe.getBoundingClientRect().width + parseFloat(getComputedStyle(root).borderRightWidth);
      probe.remove();
      const width = root.getBoundingClientRect().width;
      // Settled once the fold clock has run out too: text keeps its place until then.
      const moving = root.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running');
      return root.hasAttribute('data-muxui-collapsed') === collapsed && (collapsed ? Math.abs(width - rail) < 0.5 : width > 200) && !moving;
    }, { collapsed }, { message, report: () => document.querySelector('aside').getBoundingClientRect().width });
    // A key press makes RAC treat the next focus as keyboard focus, which is what shows tooltips.
    const focusByKeyboard = async (tab, selector) => { await tab.keyboard.press('Escape'); await tab.locator(selector).focus(); };
    const chordOf = async (tab) => ((await tab.evaluate(() => /mac|iphone|ipad|ipod/iu.test(navigator.userAgentData?.platform ?? navigator.platform))) ? 'Meta+b' : 'Control+b');
    const hasFocus = (tab, selector) => tab.evaluate((selector) => document.activeElement === document.querySelector(selector), selector);

    await run({ open, read, settled, focusByKeyboard, chordOf, hasFocus });
  } finally {
    await browser?.close();
    await close();
  }
}
