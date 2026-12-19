import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';

// Cross-engine proof for the phone drawers of Sidebar and HeaderNav: each slides from its edge on the modal motion while
// its scrim, a layer of its own, fades; a drag towards the edge closes it past the sheet's distance and otherwise
// returns it, without activating the link or button it started on; and reduced motion places it at once while the
// drag still works. Focus, Escape and the layout handoff are covered by sidebar-rail-drawer-motion and header-nav.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const VIEWPORT = { width: 390, height: 700 };

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Sidebar } from '/src/supplemental/sidebar.ts';
import { HeaderNav } from '/src/supplemental/header-nav.ts';

const h = React.createElement;
const sidebar = h(Sidebar.Provider, null, h(Sidebar.MobileTrigger, { logo: 'Mux' },
  h(Sidebar.NavList, { 'aria-label': 'Pages' },
    h(Sidebar.NavItem, { href: '#home' }, 'Home'),
    h(Sidebar.NavItem, { href: '#inbox' }, 'Inbox'),
    h(Sidebar.NavItem, { href: '#roadmap', items: [{ href: '#now', label: 'Now' }] }, 'Roadmap'))));
const params = new URLSearchParams(location.search);
// ?many gives the HeaderNav drawer more links than fit, so its content scrolls.
const extra = params.has('many') ? Array.from({ length: 30 }, (_, index) => h(HeaderNav.NavButton, { key: index, href: '#more-' + index }, 'More ' + index)) : [];
const header = h(HeaderNav.Root, null, h(HeaderNav.Logo, { href: '#logo' }, 'Mux'),
  h(HeaderNav.MobileTrigger, null, h(HeaderNav.NavButton, { href: '#docs' }, 'Docs'), h(HeaderNav.NavButton, { href: '#components' }, 'Components'), ...extra));
createRoot(document.getElementById('root')).render(params.get('drawer') === 'header' ? header : sidebar);
`;

// ?slow stretches the modal motion so mid-flight frames are many and certain on any machine.
const css = `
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
    url.searchParams.has('rtl') ? 'dir="rtl"' : '',
  ].filter(Boolean).join(' '),
  head: `<link rel="stylesheet" href="/generated/styles.css"><style>${css}</style>`,
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/drawer-entry.mjs',
});

const DRAWERS = {
  sidebar: { overlay: '.muxui-sidebar__mobile-overlay', panel: '.muxui-sidebar__mobile-drawer', trigger: '.muxui-sidebar__mobile-trigger' },
  header: { overlay: '.muxui-header-nav__mobile-overlay', panel: '.muxui-header-nav__mobile-drawer', trigger: '.muxui-header-nav__mobile-trigger' },
};

// Where the panel is, as the share of its size it is in from its edge (1 in place, 0 off), and the scrim's opacity.
function readDrawer(selectors) {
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
async function drag(tab, from, by, { release = true } = {}) {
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

for (const engine of browserEngines()) {
  test(`the Sidebar and HeaderNav phone drawers slide, fade their scrim, and drag closed in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/supplemental/header-nav.ts'],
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
          await body(tab);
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

      for (const [name, selectors] of Object.entries(DRAWERS)) {
        await t.test(`${name}: the drawer slides in from its edge as its scrim fades in, and back out as the scrim fades out`, () => withTab(`drawer=${name}&slow`, async (tab) => {
          const opening = await recordFrames(tab, readDrawer, selectors);
          await tab.locator(selectors.trigger).click();
          await settled(tab, selectors, `${engine}: the ${name} drawer comes to rest`);
          const entry = await opening.stop();
          assert.ok(entry[0].shown < 0.2 && entry[0].scrim < 0.2, `${engine}: the first frame is off the edge with the scrim clear: ${JSON.stringify(entry[0])}`);
          assert.ok(entry.some(({ shown }) => shown > 0.3 && shown < 0.7), `${engine}: the drawer passes through mid-slide: ${JSON.stringify(entry.map(({ shown }) => shown))}`);
          assert.ok(entry.some(({ scrim }) => scrim > 0.3 && scrim < 0.7), `${engine}: the scrim passes through mid-fade`);
          assert.ok(entry.every(({ shown }) => shown <= 1.001), `${engine}: the drawer never passes its place`);
          assert.deepEqual(await tab.evaluate(readDrawer, selectors), { shown: 1, scrim: 1, dragging: false }, `${engine}: at rest the drawer is in place with its full scrim`);

          // The scrim is the overlay's own layer, in the scrim token's colour, and the overlay paints none itself.
          const paint = await tab.locator(selectors.overlay).evaluate((overlay) => {
            const probe = document.createElement('div');
            probe.style.backgroundColor = 'var(--muxui-semantic-overlay-scrim)';
            overlay.append(probe);
            const token = getComputedStyle(probe).backgroundColor;
            probe.remove();
            return { overlay: getComputedStyle(overlay).backgroundColor, scrim: getComputedStyle(overlay, '::before').backgroundColor, token };
          });
          assert.equal(paint.scrim, paint.token, `${engine}: the scrim keeps the scrim colour at rest`);
          assert.match(paint.overlay, /^(transparent|rgba\(0, 0, 0, 0\))$/u, `${engine}: the overlay itself is clear: ${paint.overlay}`);

          const closing = await recordFrames(tab, readDrawer, selectors);
          await tab.keyboard.press('Escape');
          await gone(tab, selectors);
          const exit = await closing.stop();
          assert.ok(exit.some(({ shown, scrim }) => shown > 0.2 && shown < 0.8 && scrim > 0.2 && scrim < 0.8), `${engine}: the drawer slides out as its scrim fades: ${JSON.stringify(exit.map(({ shown }) => shown))}`);
          assert.ok(exit.at(-1).shown < 0.05 && exit.at(-1).scrim < 0.05, `${engine}: the last frame before it unmounts is off the edge with the scrim clear: ${JSON.stringify(exit.at(-1))}`);
          await pollUntil(tab, (trigger) => document.activeElement === document.querySelector(trigger), selectors.trigger, { message: `${engine}: focus returns to the menu button` });
        }));
      }

      await t.test('sidebar: a right-to-left drawer slides from the right edge', () => withTab('drawer=sidebar&slow&rtl', async (tab) => {
        const opening = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
        await tab.locator(DRAWERS.sidebar.trigger).click();
        await settled(tab, DRAWERS.sidebar, `${engine}: the drawer comes to rest`);
        const entry = await opening.stop();
        assert.ok(entry[0].shown < 0.2 && entry.some(({ shown }) => shown > 0.3 && shown < 0.7), `${engine}: it enters from the right: ${JSON.stringify(entry.map(({ shown }) => shown))}`);
        const right = await tab.locator(DRAWERS.sidebar.panel).evaluate((node) => Math.round(node.getBoundingClientRect().right));
        assert.equal(right, VIEWPORT.width, `${engine}: it rests against the right edge`);
        await drag(tab, '.muxui-sidebar__mobile-dialog a[href="#home"]', { x: 150 });
        await gone(tab, DRAWERS.sidebar);
      }));

      await t.test('sidebar: a drag towards the edge follows the pointer, closes past the distance and returns short of it, without following the link it began on', () => withTab('drawer=sidebar', async (tab) => {
        await tab.locator(DRAWERS.sidebar.trigger).click();
        await settled(tab, DRAWERS.sidebar, `${engine}: the drawer opens`);
        const touchAction = await tab.evaluate(() => ['.muxui-sidebar__mobile-drawer', '.muxui-sidebar__mobile-dialog a[href="#inbox"]', '.muxui-sidebar__nav-toggle']
          .map((selector) => getComputedStyle(document.querySelector(selector)).touchAction));
        assert.deepEqual(touchAction, ['pan-y pinch-zoom', 'pan-y pinch-zoom', 'pan-y pinch-zoom'], `${engine}: the drawer and everything in it leave sideways moves to the drag and keep vertical scrolling and zoom`);
        const dragStart = await tab.locator('.muxui-sidebar__mobile-dialog a[href="#inbox"]').evaluate((link) => {
          const event = new DragEvent('dragstart', { bubbles: true, cancelable: true });
          link.dispatchEvent(event);
          return event.defaultPrevented;
        });
        assert.equal(dragStart, true, `${engine}: a press on a link in the drawer never starts the browser's drag of it`);

        // Short of the distance it springs back, and neither the link nor the group toggle it started on acts.
        await drag(tab, '.muxui-sidebar__mobile-dialog a[href="#inbox"]', { x: -40 });
        await settled(tab, DRAWERS.sidebar, `${engine}: a short drag returns the drawer to its place`);
        await drag(tab, '.muxui-sidebar__nav-toggle', { x: -40 });
        await settled(tab, DRAWERS.sidebar, `${engine}: a short drag from the group toggle returns too`);
        assert.equal(await tab.locator('.muxui-sidebar__nav-toggle').getAttribute('aria-expanded'), 'false', `${engine}: the toggle a drag started on did not open its group`);
        // A drag across the axis is not the drawer's.
        await drag(tab, '.muxui-sidebar__mobile-dialog a[href="#home"]', { x: -6, y: 60 });
        assert.deepEqual(await tab.evaluate(readDrawer, DRAWERS.sidebar), { shown: 1, scrim: 1, dragging: false }, `${engine}: a vertical move leaves the drawer in place`);

        // Held mid-drag it follows the pointer one for one, and its scrim with it.
        await drag(tab, '.muxui-sidebar__mobile-dialog a[href="#inbox"]', { x: -140 }, { release: false });
        const held = await tab.evaluate(readDrawer, DRAWERS.sidebar);
        const width = await tab.locator(DRAWERS.sidebar.panel).evaluate((node) => node.offsetWidth);
        assert.ok(held.dragging, `${engine}: the drawer is marked while the drag holds it`);
        assert.ok(Math.abs(held.shown - (1 - 140 / width)) < 0.02, `${engine}: the drawer follows the pointer: ${JSON.stringify(held)}`);
        assert.ok(Math.abs(held.scrim - held.shown) < 0.02, `${engine}: the scrim fades with the drag`);
        await tab.mouse.up();
        await gone(tab, DRAWERS.sidebar);
        assert.equal(await tab.evaluate(() => location.hash), '', `${engine}: no link a drag started on was followed`);
      }));

      await t.test('header: a drag up follows the pointer, closes past the distance and returns short of it; overflowing links keep their touch scroll', () => withTab('drawer=header', async (tab) => {
        await tab.locator(DRAWERS.header.trigger).click();
        await settled(tab, DRAWERS.header, `${engine}: the drawer opens`);
        const parts = ['.muxui-header-nav__mobile-drawer', '.muxui-header-nav__mobile-dialog a[href="#docs"]', '.muxui-header-nav__mobile-close-row', '.muxui-header-nav__mobile-close-btn'];
        const touchAction = (tab) => tab.evaluate((parts) => parts.map((selector) => getComputedStyle(document.querySelector(selector)).touchAction), parts);
        assert.deepEqual(await touchAction(tab), ['pan-x pinch-zoom', 'pan-x pinch-zoom', 'pinch-zoom', 'pinch-zoom'], `${engine}: while its links fit, the drawer takes vertical moves for the drag`);

        // A sideways move is not the drawer's.
        await drag(tab, '.muxui-header-nav__mobile-dialog a[href="#docs"]', { x: 60, y: -6 });
        assert.deepEqual(await tab.evaluate(readDrawer, DRAWERS.header), { shown: 1, scrim: 1, dragging: false }, `${engine}: a sideways move leaves the drawer in place`);
        // Released on the link it pressed, that move was a click, which a mouse may make; only drags must not follow.
        await tab.evaluate(() => history.replaceState(null, '', location.pathname + location.search));
        // Short of the distance, from the close button, it returns, and the button does not close the drawer.
        await drag(tab, '.muxui-header-nav__mobile-close-btn', { y: -20 });
        await settled(tab, DRAWERS.header, `${engine}: a short drag returns the drawer to its place`);
        await drag(tab, '.muxui-header-nav__mobile-dialog a[href="#components"]', { y: -110 }, { release: false });
        const held = await tab.evaluate(readDrawer, DRAWERS.header);
        const height = await tab.locator(DRAWERS.header.panel).evaluate((node) => node.offsetHeight);
        assert.ok(held.dragging && Math.abs(held.shown - Math.max(0, 1 - 110 / height)) < 0.02, `${engine}: the drawer follows the pointer up: ${JSON.stringify(held)}`);
        await tab.mouse.up();
        await gone(tab, DRAWERS.header);
        assert.equal(await tab.evaluate(() => location.hash), '', `${engine}: nothing a drag started on was followed`);
      }));

      await t.test('header: a drawer whose links overflow leaves vertical touch moves to its scroll, except on its close row', () => withTab('drawer=header&many', async (tab) => {
        await tab.locator(DRAWERS.header.trigger).click();
        await settled(tab, DRAWERS.header, `${engine}: the drawer opens`);
        const touchAction = await tab.evaluate(() => ['.muxui-header-nav__mobile-drawer', '.muxui-header-nav__mobile-dialog a[href="#docs"]', '.muxui-header-nav__mobile-close-row']
          .map((selector) => getComputedStyle(document.querySelector(selector)).touchAction));
        assert.deepEqual(touchAction, ['pan-y pinch-zoom', 'pan-y pinch-zoom', 'pinch-zoom'], `${engine}: the overflowing links scroll by touch`);
      }));

      for (const [name, selectors] of Object.entries(DRAWERS)) {
        await t.test(`${name}: under reduced motion the drawer opens and closes at once, and a drag still closes it`, () => withTab(`drawer=${name}&motion=reduced&slow`, async (tab) => {
          const opening = await recordFrames(tab, readDrawer, selectors);
          await tab.locator(selectors.trigger).click();
          await settled(tab, selectors, `${engine}: the drawer opens`);
          await tab.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const entry = await opening.stop();
          assert.ok(entry.length > 0 && entry.every(({ shown, scrim }) => shown === 1 && scrim === 1), `${engine}: every frame is in place: ${JSON.stringify(entry.slice(0, 4))}`);

          const closing = await recordFrames(tab, readDrawer, selectors);
          await tab.keyboard.press('Escape');
          await gone(tab, selectors);
          const exit = await closing.stop();
          assert.ok(exit.every(({ shown, scrim }) => (shown === 1 && scrim === 1) || (shown < 0.05 && scrim < 0.05)), `${engine}: the drawer leaves without a mid-slide frame: ${JSON.stringify(exit)}`);

          await tab.locator(selectors.trigger).click();
          await settled(tab, selectors, `${engine}: the drawer opens again`);
          const from = name === 'header' ? '.muxui-header-nav__mobile-dialog a[href="#components"]' : '.muxui-sidebar__mobile-dialog a[href="#inbox"]';
          await drag(tab, from, name === 'header' ? { y: -110 } : { x: -140 }, { release: false });
          assert.ok((await tab.evaluate(readDrawer, selectors)).shown < 0.8, `${engine}: the drawer still follows a drag`);
          const released = await recordFrames(tab, readDrawer, selectors);
          await tab.mouse.up();
          await gone(tab, selectors);
          const after = await released.stop();
          assert.ok(after.every(({ shown }) => shown < 0.8 || shown === 1), `${engine}: the release closes it at once: ${JSON.stringify(after)}`);
        }));
      }

      await t.test('sidebar: the system reduced-motion setting alone opens and closes the drawer at once', () => withTab('drawer=sidebar&motion=system&slow', async (tab) => {
        assert.equal(await tab.evaluate(() => document.documentElement.hasAttribute('data-muxui-motion')), false, `${engine}: the page sets no motion preference`);
        const opening = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
        await tab.locator(DRAWERS.sidebar.trigger).click();
        await settled(tab, DRAWERS.sidebar, `${engine}: the drawer opens`);
        await tab.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const entry = await opening.stop();
        assert.ok(entry.length > 0 && entry.every(({ shown, scrim }) => shown === 1 && scrim === 1), `${engine}: every frame is in place: ${JSON.stringify(entry.slice(0, 4))}`);
        const closing = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
        await tab.keyboard.press('Escape');
        await gone(tab, DRAWERS.sidebar);
        const exit = await closing.stop();
        assert.ok(exit.every(({ shown, scrim }) => (shown === 1 && scrim === 1) || (shown < 0.05 && scrim < 0.05)), `${engine}: the drawer leaves without a mid-slide frame: ${JSON.stringify(exit)}`);
      }, { reducedMotion: 'reduce' }));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
