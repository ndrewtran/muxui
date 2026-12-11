import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { activeId, assertAfter, assertCardStays, CARD, clickAt, CLOSE_DELAY, hoverOpen, MENU, openChanges, pointerAway, pointerIntoMenuBeyondCard, pointerTo, resetMarks, tabTo, TOOLTIP, TOOLTIP_DELAY, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// An overlay opened from inside a PreviewTrigger's preview does not close it: a preview card holding links with
// tooltips stays open while the pointer rests on a link and its tooltip shows, and while keyboard focus moves onto the
// links; a Menu opened from the card closes first on Escape or a chosen item and leaves the card open. The card closes
// after its closeDelay once the pointer and focus have both left, and Escape still closes it.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  // WebKit on macOS moves keyboard focus between links only with Option+Tab; WebKit on Linux, as in CI, takes a plain
  // Tab. The same platform rule as reachableStops in pattern-probes.mjs.
  const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';

  test(`an overlay opened inside a PreviewTrigger leaves it open in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      await t.test('the pointer on a link with a tooltip keeps the card open, and leaving closes it after its delay', () => withPage('', async (page) => {
        await hoverOpen(page);
        await resetMarks(page);
        await pointerTo(page, '#avatar-ada');
        await assertCardStays(page, 100, 'the card stays open with the pointer on a link inside it');
        await page.locator(TOOLTIP).waitFor({ state: 'visible' });
        // The card does not warm up the tooltips: the inner tooltip waits for its own delay.
        await assertAfter(page, 'over avatar-ada', 'tooltip ada true', TOOLTIP_DELAY, 'the tooltip waits for its delay');
        assert.match(await page.locator(TOOLTIP).textContent(), /ada profile/);
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open while its tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);

        await resetMarks(page);
        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached' });
        // Counted from the pointer leaving the card, which is at or before the moment it leaves the safe area.
        await assertAfter(page, 'team pointer left', 'team false', CLOSE_DELAY, 'the card waits its closeDelay after the pointer leaves');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('Tab onto a link with a tooltip keeps the card open and focus in it; Escape closes the tooltip, then the card', () => withPage('', async (page) => {
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'preview-link');
        await page.locator(CARD).waitFor({ state: 'visible' });
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'avatar-ada');
        await assertCardStays(page, 100, 'the card stays open with focus on a link inside it');
        assert.equal(await activeId(page), 'avatar-ada', 'focus stays on the link in the card');
        await page.locator(TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with focus on its link');
        assert.equal(await activeId(page), 'avatar-ada', 'focus stays in the card');

        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'avatar-grace');
        await page.waitForFunction(() => document.querySelector('.muxui-tooltip:not(.page-tooltip)')?.textContent.includes('grace profile'));
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open as focus moves between its links');
        assert.deepEqual(await openChanges(page), [true]);

        // The tooltip takes the first Escape; the card takes the next and returns focus to its trigger.
        await page.keyboard.press('Escape');
        await page.locator(TOOLTIP).waitFor({ state: 'detached' });
        await assertCardStays(page, 50, 'Escape closes the tooltip first');
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'preview-link');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('a Menu opened with the pointer keeps the card open while the pointer is on the Menu beyond it', () => withPage('', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await pointerIntoMenuBeyondCard(page);
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with the pointer on its Menu');

        await page.keyboard.press('Escape');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'Escape closes the Menu and leaves the card open, with focus back in it');

        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await pointerIntoMenuBeyondCard(page);
        await clickAt(page, page.getByRole('menuitem', { name: 'Mute' }));
        await page.locator(MENU).waitFor({ state: 'detached' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'choosing an item closes the Menu and leaves the card open');
        assert.deepEqual(await openChanges(page), [true]);

        // With the pointer away and focus moved out, the card closes after its delay. Whichever leaves the card first may
        // be what asks for the close, so the delay counts from the first departure.
        await resetMarks(page);
        await pointerAway(page);
        await page.locator('#after').focus();
        await page.locator(CARD).waitFor({ state: 'detached' });
        await assertAfter(page, ['team pointer left', 'team focus left'], 'team false', CLOSE_DELAY, 'the card waits its closeDelay after the pointer and focus leave');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('a Menu opened with the keyboard keeps the card open with the pointer away', () => withPage('', async (page) => {
        await page.mouse.move(880, 680);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator(CARD).waitFor({ state: 'visible' });
        await tabTo(page, tabKey, 'card-menu');
        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.activeElement?.closest('.muxui-menu__popup'));
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with focus in its Menu');

        await page.keyboard.press('Escape');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'Escape closes the Menu and leaves the card open, with focus back in it');

        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.activeElement?.closest('.muxui-menu__popup'));
        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'choosing an item closes the Menu and leaves the card open');
        assert.deepEqual(await openChanges(page), [true]);

        // Escape from the card's own control closes the card and returns focus to its trigger.
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'preview-link');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));
    });
  });
}
