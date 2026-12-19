import assert from 'node:assert/strict';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';

// The phone-drawer pages, readers and gestures that navigation-drawer-*.test.mjs share. Each test file picks its engines.

export const VIEWPORT = { width: 390, height: 700 };

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Sidebar } from '/src/supplemental/sidebar.ts';
import { HeaderNav } from '/src/supplemental/header-nav.ts';
import { Slider } from '/src/slider.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
// ?many gives a drawer more links than fit, so its content scrolls; ?controls puts a Slider and a text field in Sidebar's,
// and ?chips a row of chips that scrolls sideways: ?chips=hidden inside a hidden wrapper, ?chips=wrapped wrapping so it
// fits until the class goes. ?wide makes Sidebar's navigation list a few pixels too wide for its drawer.
const more = (kind) => params.has('many') ? Array.from({ length: 30 }, (_, index) => kind === 'item'
  ? h(Sidebar.NavItem, { key: index, href: '#more-' + index }, 'More ' + index)
  : h(HeaderNav.NavButton, { key: index, href: '#more-' + index }, 'More ' + index)) : [];
const controls = params.has('controls') && h('div', { className: 'controls' },
  h(Slider, { label: 'Volume', defaultValue: 80, minValue: 0, maxValue: 100 }),
  h('input', { id: 'field', 'aria-label': 'Notes', defaultValue: 'Some text to select inside the drawer' }));
const chipRow = params.has('chips') && h('div', { className: params.get('chips') === 'wrapped' ? 'chips wrapped' : 'chips' }, Array.from({ length: 12 }, (_, index) => h('span', { key: index }, 'Chip ' + index)));
const chips = params.get('chips') === 'hidden' ? h('div', { className: 'chips-wrapper', hidden: true }, chipRow) : chipRow;
const sidebar = h(Sidebar.Provider, null, h(Sidebar.MobileTrigger, { logo: 'Mux' }, controls, chips,
  h(Sidebar.NavList, { 'aria-label': 'Pages' },
    h(Sidebar.NavItem, { href: '#home' }, 'Home'),
    h(Sidebar.NavItem, { href: '#inbox' }, 'Inbox'),
    h(Sidebar.NavItem, { href: '#roadmap', items: [{ href: '#now', label: 'Now' }] }, 'Roadmap'),
    ...more('item'))));
const header = h(HeaderNav.Root, null, h(HeaderNav.Logo, { href: '#logo' }, 'Mux'),
  h(HeaderNav.MobileTrigger, null, h(HeaderNav.NavButton, { href: '#docs' }, 'Docs'), h(HeaderNav.NavButton, { href: '#components' }, 'Components'), ...more('button')));
createRoot(document.getElementById('root')).render(params.get('drawer') === 'header' ? header : sidebar);
`;

// ?slow stretches the modal motion so mid-flight frames are many and certain on any machine.
const css = `
.controls { display: grid; gap: 12px; padding: 0 16px 12px; }
.chips { display: flex; gap: 8px; overflow-x: auto; padding: 0 16px 12px; }
.chips.wrapped { flex-wrap: wrap; }
html[data-wide] .muxui-sidebar__nav-list > :first-child { min-inline-size: calc(100% + 6px); }
.chips > span { flex: none; padding: 6px 12px; border-radius: 16px; background: var(--muxui-semantic-surface-track); white-space: nowrap; }
html[data-slow] body {
  --muxui-semantic-motion-modal-transition-duration: 1200ms;
  --muxui-semantic-motion-modal-transition-spring-visual-duration: 1200ms;
  --muxui-semantic-motion-modal-dismiss-transition-duration: 1200ms;
}
`;

const page = (url) => pageShell({
  attributes: [
    `data-muxui-color-scheme="${url.searchParams.get('scheme') === 'dark' ? 'dark' : 'light'}"`,
    // ?motion=system leaves the attribute off, so only the system setting decides.
    url.searchParams.get('motion') === 'system' ? '' : `data-muxui-motion="${url.searchParams.get('motion') === 'reduced' ? 'reduced' : 'full'}"`,
    url.searchParams.has('slow') ? 'data-slow' : '',
    url.searchParams.has('wide') ? 'data-wide' : '',
    url.searchParams.has('rtl') ? 'dir="rtl"' : '',
  ].filter(Boolean).join(' '),
  head: `<link rel="stylesheet" href="/generated/styles.css"><style>${css}</style>`,
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/drawer-entry.mjs',
});

export const DRAWERS = {
  sidebar: { overlay: '.muxui-sidebar__mobile-overlay', panel: '.muxui-sidebar__mobile-drawer', trigger: '.muxui-sidebar__mobile-trigger' },
  header: { overlay: '.muxui-header-nav__mobile-overlay', panel: '.muxui-header-nav__mobile-drawer', trigger: '.muxui-header-nav__mobile-trigger' },
};

// Where the panel is, as the share of its size it is in from its edge (1 in place, 0 off), and the scrim's opacity.
export function readDrawer(selectors) {
  const overlay = document.querySelector(selectors.overlay);
  const panel = document.querySelector(selectors.panel);
  if (!overlay || !panel) return null;
  const rect = panel.getBoundingClientRect();
  const header = selectors.panel.includes('header-nav');
  const rtl = getComputedStyle(panel).direction === 'rtl';
  const shown = header ? rect.bottom / rect.height : rtl ? (innerWidth - rect.left) / rect.width : rect.right / rect.width;
  return {
    shown: Math.round(shown * 1000) / 1000,
    scrim: Number(getComputedStyle(overlay, '::before').opacity),
    dragging: panel.hasAttribute('data-muxui-state-dragging'),
  };
}

// Presses at `from` (a selector, or a point), moves `by` pixels in small steps, and releases unless told not to. A
// selector is pressed near the far side of the element from where the move heads, so the pointer stays in the viewport:
// Firefox reports a mouse outside it with no buttons held.
export async function drag(tab, from, by, { release = true } = {}) {
  const start = await tab.locator(from).evaluate((node, by) => {
    const rect = node.getBoundingClientRect();
    const inset = Math.min(24, rect.width / 2);
    return { x: (by.x ?? 0) < 0 ? rect.right - inset : rect.left + inset, y: (by.y ?? 0) < 0 ? rect.bottom - 4 : rect.top + rect.height / 2 };
  }, by);
  await tab.mouse.move(start.x, start.y);
  await tab.mouse.down();
  const steps = Math.max(4, Math.round(Math.hypot(by.x ?? 0, by.y ?? 0) / 8));
  for (let step = 1; step <= steps; step += 1) {
    await tab.mouse.move(start.x + ((by.x ?? 0) * step) / steps, start.y + ((by.y ?? 0) * step) / steps);
    // A slow drag: no flick.
    await tab.waitForTimeout(16);
  }
  await tab.waitForTimeout(150);
  if (release) await tab.mouse.up();
}


/**
 * Serves the drawer page for one engine and hands `run` a tab opener and two waits: `settled` (open, at rest, not
 * dragged) and `gone` (unmounted).
 */
export async function withDrawers(engine, run) {
  const { url, close } = await startServer({
    entries: ['src/supplemental/sidebar.ts', 'src/supplemental/header-nav.ts', 'src/slider.ts'],
    pages: { '/drawer.html': page },
    modules: { '/drawer-entry.mjs': entry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    await warmUpServer(browser, `${url}/drawer.html`, DRAWERS.sidebar.trigger);
    const withTab = async (query, body, options = {}) => {
      const context = await browser.newContext({ viewport: VIEWPORT, locale: 'en-US', ...options });
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      try {
        await tab.goto(`${url}/drawer.html?${query}`, { waitUntil: 'load' });
        await tab.locator('.muxui-sidebar__mobile-trigger, .muxui-header-nav__mobile-trigger').waitFor();
        await awaitFontsAndFrames(tab);
        await body(tab, context);
        assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
      } finally {
        await context.close();
      }
    };
    const settled = (tab, selectors, message) => pollUntil(tab, (selectors) => {
      const overlay = document.querySelector(selectors.overlay);
      const panel = document.querySelector(selectors.panel);
      return Boolean(overlay && panel) && !overlay.style.getPropertyValue('--muxui-navigation-drawer-shown') && !panel.hasAttribute('data-muxui-state-dragging');
    }, selectors, { message, timeout: 5000 });
    const gone = (tab, selectors) => tab.locator(selectors.overlay).waitFor({ state: 'detached', timeout: 5000 });
    await run({ withTab, settled, gone });
  } finally {
    await browser?.close();
    await close();
  }
}
