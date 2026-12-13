import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { assertAfter, assertCardStays, CARD, clickAt, CLOSE_DELAY, hoverOpen, marksText, MENU, openChanges, pointerAway, pointerOntoItemBeyondCard, pointerTo, resetMarks, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// A Menu item chosen from inside a PreviewTrigger's card, with the pointer on the Menu where it lies beyond the card.
// The Menu gives focus back to its trigger in the card as it closes. Focus a mouse moved there does not cancel the close
// the pointer asked for when it left the card, as focus a mouse moved does not keep the card open; keyboard focus does.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a Menu item chosen inside a PreviewTrigger leaves it open only for the keyboard in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      // The pointer left the card for the Menu, which asked the card to close and held that close. The Menu gives focus
      // back to its trigger in the card as it closes; focus a mouse moved does not keep the card open, so the close
      // goes ahead once the pointer is away.
      await t.test('a Menu item chosen with the pointer beyond the card lets the card close once the pointer leaves', () => withPage('', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await pointerOntoItemBeyondCard(page, 'Mute');
        // Past closeDelay, so the close the pointer asked for is held by the Menu, not still waiting out its timer.
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with the pointer on its Menu');

        // Marked in the page as the item is pressed, so no close can come before the marks it is measured from.
        await resetMarks(page);
        await page.evaluate(() => document.addEventListener('pointerdown', () => window.mark('chose'), { capture: true, once: true }));
        await page.mouse.down();
        await page.mouse.up();
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await page.evaluate(() => window.mark('pointer away'));
        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached', timeout: CLOSE_DELAY + 2_000 });
        // The held close resumes once the Menu has gone, so it waits closeDelay from the choice at least. It may close
        // before the pointer moves away, and never later than closeDelay after, with leeway for a slow runner.
        await assertAfter(page, 'chose', 'team false', CLOSE_DELAY, 'the card waits its closeDelay after the item is chosen');
        const elapsed = await page.evaluate(() => {
          const time = (label) => window.marks.find(([mark]) => mark === label)?.[1];
          return time('team false') - time('pointer away');
        });
        assert.ok(elapsed <= CLOSE_DELAY + 400, `the card closes within closeDelay of the pointer leaving (${elapsed}ms; marks ${await marksText(page)})`);
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      // Chosen at once, so the close the pointer asked for is usually still waiting out its timer, not held. Either way
      // the pointer back on the card keeps it open.
      await t.test('a Menu item chosen with the pointer beyond the card leaves the card open once the pointer is back on it', () => withPage('', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await pointerOntoItemBeyondCard(page, 'Mute');
        await page.mouse.down();
        await page.mouse.up();
        await page.locator(MENU).waitFor({ state: 'detached' });
        await pointerTo(page, '#team-text');
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with the pointer back on it');
        assert.deepEqual(await openChanges(page), [true]);

        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached', timeout: CLOSE_DELAY + 2_000 });
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('a Menu item chosen with Enter beyond the card leaves the card open with focus in it', () => withPage('', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        // The pointer on the item moves focus to it, so Enter chooses it.
        await pointerOntoItemBeyondCard(page, 'Mute');
        await page.waitForFunction(() => document.activeElement?.closest('[role=menuitem]')?.textContent.includes('Mute'));
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with the pointer on its Menu');

        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'choosing an item with Enter closes the Menu and leaves the card open');
        await pointerAway(page);
        await assertCardStays(page, CLOSE_DELAY + 200, 'keyboard focus in the card keeps it open with the pointer away');
        assert.deepEqual(await openChanges(page), [true]);

        // Escape still closes it.
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.deepEqual(await openChanges(page), [true, false]);
      }));


      // Chromium alone takes a held touch through the DevTools protocol; Playwright's touchscreen only taps.
      if (engine === 'chromium') await t.test('a Menu item tapped in a card opened by long press leaves the card open', () => withPage('', async (page) => {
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
