import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { browserEngines } from './harness.mjs';
import { pollUntil } from './grid-list-probes.mjs';
import { DRAWERS, VIEWPORT, drag, readDrawer, withDrawers } from './navigation-drawer-fixture.mjs';

// Cross-engine proof for the phone drawers of Sidebar and HeaderNav: each slides from its edge on the modal motion while
// its scrim, a layer of its own, fades; a drag towards the edge closes it past the sheet's distance and otherwise
// returns it, without activating the link or button it started on; and reduced motion places it at once while the
// drag still works. Gestures beyond the plain drag are in navigation-drawer-gestures; focus, Escape and the layout
// handoff are covered by sidebar-rail-drawer-motion and header-nav.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

// Whether the recorded frames move the `keys` in (direction 1) or out (-1) over several frames clear of both ends, each
// no further back than the last, rather than jumping. Several, not one in a narrow window: a slow runner can stall a
// frame for hundreds of milliseconds and skip part of the way.
function movesThrough(frames, keys, direction) {
  const midway = frames.filter((frame) => keys.every((key) => frame[key] > 0.05 && frame[key] < 0.95));
  return midway.length >= 3 && midway.every((frame, index) => index === 0 || keys.every((key) => (frame[key] - midway[index - 1][key]) * direction >= 0));
}

for (const engine of browserEngines()) {
  test(`the Sidebar and HeaderNav phone drawers slide, fade their scrim, and drag closed in ${engine}`, { timeout: 120_000 }, (t) => withDrawers(engine, async ({ withTab, settled, gone }) => {
      for (const [name, selectors] of Object.entries(DRAWERS)) {
        await t.test(`${name}: the drawer slides in from its edge as its scrim fades in, and back out as the scrim fades out`, () => withTab(`drawer=${name}&slow`, async (tab) => {
          const opening = await recordFrames(tab, readDrawer, selectors);
          await tab.locator(selectors.trigger).click();
          await settled(tab, selectors, `${engine}: the ${name} drawer comes to rest`);
          const entry = await opening.stop();
          assert.ok(entry[0].shown < 0.2 && entry[0].scrim < 0.2, `${engine}: the first frame is off the edge with the scrim clear: ${JSON.stringify(entry[0])}`);
          assert.ok(movesThrough(entry, ['shown'], 1), `${engine}: the drawer slides in over several frames: ${JSON.stringify(entry.map(({ shown }) => shown))}`);
          assert.ok(movesThrough(entry, ['scrim'], 1), `${engine}: the scrim fades in over several frames: ${JSON.stringify(entry.map(({ scrim }) => scrim))}`);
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
          assert.ok(movesThrough(exit, ['shown', 'scrim'], -1), `${engine}: the drawer slides out as its scrim fades, over several frames: ${JSON.stringify(exit.map(({ shown, scrim }) => [shown, scrim]))}`);
          assert.ok(exit.at(-1).shown < 0.05 && exit.at(-1).scrim < 0.05, `${engine}: the last frame before it unmounts is off the edge with the scrim clear: ${JSON.stringify(exit.at(-1))}`);
          await pollUntil(tab, (trigger) => document.activeElement === document.querySelector(trigger), selectors.trigger, { message: `${engine}: focus returns to the menu button` });
        }));
      }

      await t.test('sidebar: a right-to-left drawer slides from the right edge', () => withTab('drawer=sidebar&slow&rtl', async (tab) => {
        const opening = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
        await tab.locator(DRAWERS.sidebar.trigger).click();
        await settled(tab, DRAWERS.sidebar, `${engine}: the drawer comes to rest`);
        const entry = await opening.stop();
        assert.ok(entry[0].shown < 0.2 && movesThrough(entry, ['shown'], 1), `${engine}: it enters from the right: ${JSON.stringify(entry.map(({ shown }) => shown))}`);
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
  }));
}
