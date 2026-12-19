import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { browserEngines } from './harness.mjs';
import { pollUntil } from './grid-list-probes.mjs';
import { DRAWERS, drag, readDrawer, withDrawers } from './navigation-drawer-fixture.mjs';

// Cross-engine proof for what a press does in and around the Sidebar and HeaderNav phone drawers: a tap on the scrim
// closes the drawer and a drag there does not; controls with their own drags keep them; a press that wobbles or moves
// away from the edge stays a click, while the click after a real drag is the drag's; a flick closes; Escape mid-drag
// closes from where the drawer is held; an overflowing HeaderNav keeps its close row, and its drag, in view; and, in
// Chromium, a touch drag closes the drawer while a vertical touch move scrolls it.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

// A point on the scrim, clear of each drawer's panel.
const SCRIM = { sidebar: { x: 360, y: 420 }, header: { x: 200, y: 660 } };
const hash = (tab) => tab.evaluate(() => location.hash);
const clearHash = (tab) => tab.evaluate(() => history.replaceState(null, '', location.pathname + location.search));
const focusVisible = (tab) => tab.evaluate(() => [...document.querySelectorAll(':focus-visible')].map((node) => node.outerHTML.slice(0, 80)));

for (const engine of browserEngines()) {
  test(`presses in and around the Sidebar and HeaderNav phone drawers in ${engine}`, { timeout: 120_000 }, (t) => withDrawers(engine, async ({ withTab, settled, gone }) => {
    const open = async (tab, selectors) => {
      await tab.locator(selectors.trigger).click();
      await settled(tab, selectors, `${engine}: the drawer opens`);
    };
    const stillOpen = async (tab, selectors, message) => {
      await settled(tab, selectors, message);
      assert.deepEqual(await tab.evaluate(readDrawer, selectors), { shown: 1, scrim: 1, dragging: false }, message);
    };

    for (const [name, selectors] of Object.entries(DRAWERS)) {
      await t.test(`${name}: a click on the scrim closes the drawer and returns focus to its button; a drag on the scrim, or one from the drawer onto it, does not`, () => withTab(`drawer=${name}`, async (tab) => {
        const scrim = SCRIM[name];
        // A drag that starts on the scrim.
        await open(tab, selectors);
        await tab.mouse.move(scrim.x, scrim.y);
        await tab.mouse.down();
        await tab.mouse.move(scrim.x - 40, scrim.y - 30, { steps: 6 });
        await tab.mouse.up();
        await stillOpen(tab, selectors, `${engine}: a drag on the scrim leaves the drawer open`);
        // A press on a link that moves away from the edge and ends on the scrim.
        const link = name === 'header' ? '.muxui-header-nav__mobile-dialog a[href="#docs"]' : '.muxui-sidebar__mobile-dialog a[href="#inbox"]';
        const start = await tab.locator(link).evaluate((node) => { const rect = node.getBoundingClientRect(); return { x: rect.left + 24, y: rect.top + rect.height / 2 }; });
        await tab.mouse.move(start.x, start.y);
        await tab.mouse.down();
        await tab.mouse.move(scrim.x, scrim.y, { steps: 10 });
        await tab.mouse.up();
        await stillOpen(tab, selectors, `${engine}: a press from the drawer that ends on the scrim leaves it open`);
        assert.equal(await hash(tab), '', `${engine}: and follows no link`);

        await tab.mouse.click(scrim.x, scrim.y);
        await gone(tab, selectors);
        await pollUntil(tab, (trigger) => document.activeElement === document.querySelector(trigger), selectors.trigger, { message: `${engine}: focus returns to the menu button` });
      }));
    }

    await t.test('sidebar: under reduced motion a click on the scrim closes the drawer at once', () => withTab('drawer=sidebar&motion=reduced&slow', async (tab) => {
      await open(tab, DRAWERS.sidebar);
      const closing = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
      await tab.mouse.click(SCRIM.sidebar.x, SCRIM.sidebar.y);
      await gone(tab, DRAWERS.sidebar);
      const exit = await closing.stop();
      assert.ok(exit.every(({ shown }) => shown === 1 || shown < 0.05), `${engine}: no mid-slide frame: ${JSON.stringify(exit)}`);
    }));

    await t.test('sidebar: a Slider and a text field keep their own drags, and the drawer stays put', () => withTab('drawer=sidebar&controls', async (tab) => {
      await open(tab, DRAWERS.sidebar);
      assert.equal(await tab.locator('.muxui-slider').evaluate((node) => getComputedStyle(node).touchAction), 'none', `${engine}: the Slider keeps its own touch-action inside the drawer`);
      const frames = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
      const before = await tab.locator('.muxui-slider input').inputValue();
      const thumb = await tab.locator('.muxui-slider__thumb').boundingBox();
      await tab.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
      await tab.mouse.down();
      await tab.mouse.move(thumb.x + thumb.width / 2 - 80, thumb.y + thumb.height / 2, { steps: 10 });
      await tab.mouse.up();
      assert.notEqual(await tab.locator('.muxui-slider input').inputValue(), before, `${engine}: the Slider's thumb moved`);
      const field = await tab.locator('#field').boundingBox();
      await tab.mouse.move(field.x + field.width - 16, field.y + field.height / 2);
      await tab.mouse.down();
      await tab.mouse.move(field.x + 24, field.y + field.height / 2, { steps: 10 });
      await tab.mouse.up();
      const selected = await tab.locator('#field').evaluate((node) => node.selectionEnd - node.selectionStart);
      assert.ok(selected > 0, `${engine}: the drag selected text in the field`);
      const seen = await frames.stop();
      assert.ok(seen.every(({ shown, dragging }) => shown === 1 && !dragging), `${engine}: neither drag moved the drawer: ${JSON.stringify(seen.find(({ shown, dragging }) => shown !== 1 || dragging))}`);
    }));

    await t.test('sidebar: a press on a link that moves away from the edge is a click; the click after a drag that moved the drawer is the drag\'s', () => withTab('drawer=sidebar', async (tab) => {
      await open(tab, DRAWERS.sidebar);
      const link = '.muxui-sidebar__mobile-dialog a[href="#inbox"]';
      await drag(tab, link, { x: 12 });
      assert.equal(await hash(tab), '#inbox', `${engine}: a press that wobbles 12 pixels away from the edge follows its link`);
      await clearHash(tab);
      await stillOpen(tab, DRAWERS.sidebar, `${engine}: and does not move the drawer`);

      // After a short drag that returns the drawer, a click that reaches the link (as a delayed iOS click does) is
      // swallowed; the next one, later, is a tap again.
      await drag(tab, link, { x: -40 }, { release: false });
      await tab.mouse.up();
      await tab.locator(link).evaluate((node) => node.click());
      assert.equal(await hash(tab), '', `${engine}: the drag's click does not follow the link`);
      await settled(tab, DRAWERS.sidebar, `${engine}: the drawer returns`);
      await tab.waitForTimeout(400);
      await tab.locator(link).evaluate((node) => node.click());
      assert.equal(await hash(tab), '#inbox', `${engine}: a later click follows it`);
    }));

    // Playwright spends tens of milliseconds a move, so a flick is one small move to start the drag and one jump.
    await t.test('sidebar: a flick towards the edge closes the drawer, leaving no focus ring', () => withTab('drawer=sidebar', async (tab) => {
      await open(tab, DRAWERS.sidebar);
      const box = await tab.locator('.muxui-sidebar__mobile-dialog a[href="#inbox"]').boundingBox();
      const x = box.x + box.width - 24;
      const y = box.y + box.height / 2;
      await tab.mouse.move(x, y);
      await tab.mouse.down();
      for (const dx of [10, 70]) {
        await tab.mouse.move(x - dx, y);
        await tab.waitForTimeout(4);
      }
      await tab.mouse.up();
      await gone(tab, DRAWERS.sidebar);
      await pollUntil(tab, (trigger) => document.activeElement === document.querySelector(trigger), DRAWERS.sidebar.trigger, { message: `${engine}: focus returns to the menu button` });
      assert.deepEqual(await focusVisible(tab), [], `${engine}: after a pointer drag nothing shows a focus ring`);
      assert.equal(await hash(tab), '', `${engine}: no link was followed`);
    }));

    await t.test('sidebar: Escape mid-drag closes the drawer from where it is held, and the later release follows no link', () => withTab('drawer=sidebar&slow', async (tab) => {
      await open(tab, DRAWERS.sidebar);
      await drag(tab, '.muxui-sidebar__mobile-dialog a[href="#inbox"]', { x: -100 }, { release: false });
      const held = (await tab.evaluate(readDrawer, DRAWERS.sidebar)).shown;
      const closing = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
      await tab.keyboard.press('Escape');
      await tab.mouse.up();
      await gone(tab, DRAWERS.sidebar);
      const exit = await closing.stop();
      assert.ok(exit.every(({ shown }) => shown <= held + 0.02), `${engine}: the drawer leaves from where it was held (${held}): ${JSON.stringify(exit.slice(0, 4))}`);
      assert.equal(await hash(tab), '', `${engine}: the release after Escape followed no link`);
    }));

    await t.test('header: an overflowing drawer keeps its close row at the top as it scrolls, and a drag from there still moves and flicks it closed', () => withTab('drawer=header&many', async (tab) => {
      await open(tab, DRAWERS.header);
      const scrolled = await tab.locator(DRAWERS.header.panel).evaluate((panel) => {
        panel.scrollTop = 400;
        const row = panel.querySelector('.muxui-header-nav__mobile-close-row');
        return { scrollTop: panel.scrollTop, rowTop: row.getBoundingClientRect().top - panel.getBoundingClientRect().top, row: getComputedStyle(row).backgroundColor, panel: getComputedStyle(panel).backgroundColor };
      });
      assert.ok(scrolled.scrollTop > 0, `${engine}: the drawer scrolls`);
      assert.ok(Math.abs(scrolled.rowTop) < 1, `${engine}: the close row stays at the top: ${JSON.stringify(scrolled)}`);
      assert.equal(scrolled.row, scrolled.panel, `${engine}: the close row paints the drawer's surface over the links under it`);

      await drag(tab, '.muxui-header-nav__mobile-close-row', { y: -40 }, { release: false });
      const held = await tab.evaluate(readDrawer, DRAWERS.header);
      const height = await tab.locator(DRAWERS.header.panel).evaluate((node) => node.offsetHeight);
      assert.ok(held.dragging && Math.abs(held.shown - (1 - 40 / height)) < 0.02, `${engine}: the drawer follows a drag from the close row: ${JSON.stringify(held)}`);
      await tab.mouse.up();
      await settled(tab, DRAWERS.header, `${engine}: a short drag returns it`);
      const row = await tab.locator('.muxui-header-nav__mobile-close-row').boundingBox();
      const x = row.x + 24;
      const y = row.y + row.height - 4;
      await tab.mouse.move(x, y);
      await tab.mouse.down();
      for (const dy of [10, 60]) {
        await tab.mouse.move(x, y - dy);
        await tab.waitForTimeout(4);
      }
      await tab.mouse.up();
      await gone(tab, DRAWERS.header);
    }));

    await t.test('a panel off its edge casts no shadow along it, and one in place casts its full shadow', () => withTab('drawer=sidebar', async (tab) => {
      await open(tab, DRAWERS.sidebar);
      const shadow = (shown) => tab.evaluate(({ selectors, shown }) => {
        const overlay = document.querySelector(selectors.overlay);
        if (shown === null) overlay.style.removeProperty('--muxui-navigation-drawer-shown');
        else overlay.style.setProperty('--muxui-navigation-drawer-shown', String(shown));
        return getComputedStyle(document.querySelector(selectors.panel)).boxShadow;
      }, { selectors: DRAWERS.sidebar, shown });
      assert.match(await shadow(0), /0px 0px 0px/u, `${engine}: off the edge the shadow has no offset or blur`);
      assert.match(await shadow(null), /4px 0px 24px/u, `${engine}: in place the shadow is whole`);
    }));

    if (engine === 'chromium') {
      // Touch input through the DevTools protocol, which Playwright's mouse cannot stand in for: touch-action decides.
      const touch = async (context, tab) => {
        const cdp = await context.newCDPSession(tab);
        return (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      };

      await t.test('sidebar: a touch drag towards the edge closes the drawer', () => withTab('drawer=sidebar', async (tab, context) => {
        await tab.locator(DRAWERS.sidebar.trigger).tap();
        await settled(tab, DRAWERS.sidebar, `${engine}: the drawer opens`);
        const send = await touch(context, tab);
        const box = await tab.locator('.muxui-sidebar__mobile-dialog a[href="#inbox"]').boundingBox();
        const x = box.x + box.width - 24;
        const y = box.y + box.height / 2;
        await send('touchStart', x, y);
        for (let step = 1; step <= 15; step += 1) {
          await send('touchMove', x - step * 10, y);
          await tab.waitForTimeout(16);
        }
        await tab.waitForTimeout(150);
        await send('touchEnd');
        await gone(tab, DRAWERS.sidebar);
        assert.equal(await hash(tab), '', `${engine}: no link was followed`);
      }, { hasTouch: true }));

      await t.test('sidebar: a vertical touch move scrolls the drawer and never drags it', () => withTab('drawer=sidebar&many', async (tab, context) => {
        await tab.locator(DRAWERS.sidebar.trigger).tap();
        await settled(tab, DRAWERS.sidebar, `${engine}: the drawer opens`);
        const frames = await recordFrames(tab, readDrawer, DRAWERS.sidebar);
        const send = await touch(context, tab);
        await send('touchStart', 140, 560);
        for (let step = 1; step <= 15; step += 1) {
          await send('touchMove', 140 + (step % 2), 560 - step * 20);
          await tab.waitForTimeout(16);
        }
        await send('touchEnd');
        await tab.waitForTimeout(300);
        const seen = await frames.stop();
        // The drawer's navigation list is its scroller.
        assert.ok(await tab.locator(DRAWERS.sidebar.panel).evaluate((node) => [node, ...node.querySelectorAll('*')].some((each) => each.scrollTop > 0)), `${engine}: the drawer's content scrolled`);
        assert.ok(seen.every(({ shown, dragging }) => shown === 1 && !dragging), `${engine}: the drawer never moved`);
      }, { hasTouch: true }));
    }
  }));
}
