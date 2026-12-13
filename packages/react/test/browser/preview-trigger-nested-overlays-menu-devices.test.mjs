import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { assertAfter, assertCardStays, CARD, CLOSE_DELAY, MENU, openChanges, resetMarks, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// A Menu item chosen inside a PreviewTrigger's card with a pen or a touch, the devices a test reaches only through
// Chromium's DevTools protocol. A pen hovers, as a mouse does, so focus it moves into the closing card does not keep it
// open; a touch leaves no pointer to come back, so focus still does.
// Runs in Chromium when MUXUI_BROWSER_ENGINES names it (see harness.mjs).

for (const engine of browserEngines().filter((name) => name === 'chromium')) {
  test(`a Menu item chosen inside a PreviewTrigger with a pen or a touch in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      // The pen's pointer events go through the DevTools protocol.
      await t.test('a Menu item chosen with a pen beyond the card lets the card close once the pen leaves', () => withPage('', async (page) => {
        const cdp = await page.context().newCDPSession(page);
        let at = { x: 0, y: 0 };
        const pen = (type, x, y, button = 'none') => cdp.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: button === 'none' ? 0 : 1, pointerType: 'pen' });
        const move = async (x, y, steps = 4) => {
          const from = at;
          for (let step = 1; step <= steps; step += 1) await pen('mouseMoved', from.x + ((x - from.x) * step) / steps, from.y + ((y - from.y) * step) / steps);
          at = { x, y };
        };
        const click = async () => {
          await pen('mousePressed', at.x, at.y, 'left');
          await pen('mouseReleased', at.x, at.y, 'left');
        };
        const centre = async (target) => {
          const box = await (typeof target === 'string' ? page.locator(target) : target).boundingBox();
          return [box.x + box.width / 2, box.y + box.height / 2];
        };
        await page.evaluate(() => document.addEventListener('pointerdown', (event) => { window.pressedType = event.pointerType; }, true));
        await move(880, 680, 1);
        await click();
        await move(...await centre('#preview-link'));
        await page.locator(CARD).waitFor({ state: 'visible' });
        await move(...await centre('#card-menu'));
        await click();
        await page.locator(MENU).waitFor({ state: 'visible' });
        const card = await page.locator(CARD).boundingBox();
        const item = await page.getByRole('menuitem', { name: 'Mute' }).boundingBox();
        const y = item.y + item.height - 4;
        assert.ok(y > card.y + card.height + 8, 'the Mute item reaches beyond the card\'s safe area');
        await move(item.x + item.width / 2, y);
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with the pen on its Menu');

        await resetMarks(page);
        await page.evaluate(() => document.addEventListener('pointerdown', () => window.mark('chose'), { capture: true, once: true }));
        await click();
        await page.locator(MENU).waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => window.pressedType), 'pen');
        await move(880, 680);
        await page.locator(CARD).waitFor({ state: 'detached', timeout: CLOSE_DELAY + 2_000 });
        await assertAfter(page, 'chose', 'team false', CLOSE_DELAY, 'the card waits its closeDelay after the item is chosen');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      // A held touch goes through the DevTools protocol; Playwright's touchscreen only taps.
      await t.test('a Menu item tapped in a card opened by long press leaves the card open', () => withPage('', async (page) => {
        const tapAt = async (target) => {
          const box = await (typeof target === 'string' ? page.locator(target) : target).boundingBox();
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        };
        const link = await page.locator('#preview-link').boundingBox();
        const point = { x: link.x + link.width / 2, y: link.y + link.height / 2 };
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await page.locator(CARD).waitFor({ state: 'visible' });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForFunction(() => document.activeElement?.closest('.team-card'));

        await tapAt('#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        // Focus in the Menu left the card, which asked it to close; the Menu holds that close.
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with focus in its Menu');
        await tapAt(page.getByRole('menuitem', { name: 'Mute' }));
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'a tapped item closes the Menu and leaves the card open, with focus back in it');
        assert.deepEqual(await openChanges(page), [true]);
      }, { hasTouch: true }));
    });
  });
}
