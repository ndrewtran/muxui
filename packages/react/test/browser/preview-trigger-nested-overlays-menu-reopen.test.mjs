import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { CARD, clickAt, CLOSE_DELAY, hoverOpen, marksText, MENU, openChanges, pointerAway, pointerOntoItemBeyondCard, pointerTo, resetMarks, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// A Menu in a PreviewTrigger's card, chosen from with the mouse and pressed open again while it is still exiting, with a
// page scroll asking the card to close just before or just after that press. The reopened modal Menu makes the card
// inert, which takes its hover and focus away; the card stays open because focus moves into the Menu, a nested overlay,
// as it does when the Menu opens from closed. The Menu takes a second to exit here, so the press lands inside its exit.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const OPEN_MENU = `${MENU}:not([data-muxui-state-exiting])`;

/** Scrolls the page by a pixel, which asks the open card to close after closeDelay, and waits a frame for the scroll event. */
const scrollPage = (page) => page.evaluate(() => {
  window.scrollBy(0, 1);
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
});

const press = async (page) => {
  await page.mouse.down();
  await page.mouse.up();
};

for (const engine of browserEngines()) {
  test(`a Menu pressed open again as it exits keeps its PreviewTrigger card open in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      const paths = [
        ['straight back to the Menu trigger', (page) => pointerTo(page, '#card-menu', 1)],
        // Over the gap below the card where the Menu's other item was, then onto the card.
        ['over the gap the Menu leaves', async (page, gap) => {
          await page.mouse.move(gap.x, gap.y, { steps: 2 });
          await pointerTo(page, '#card-menu', 2);
        }],
      ];
      for (const [path, back] of paths) {
        for (const scrollFirst of [true, false]) {
          await t.test(`a second item chosen lands, with the pointer ${path} and a scroll ${scrollFirst ? 'before' : 'after'} the press`, () => withPage('?controlled&status&tall&slowexit', async (page) => {
            await hoverOpen(page);
            await clickAt(page, '#card-menu');
            await page.locator(OPEN_MENU).waitFor({ state: 'visible' });
            const mute = await page.getByRole('menuitem', { name: 'Mute' }).boundingBox();
            await pointerOntoItemBeyondCard(page, 'Follow');
            await resetMarks(page);
            await page.evaluate(() => document.addEventListener('pointerdown', () => {
              document.addEventListener('pointerdown', () => {
                window.exitingAtPress = Boolean(document.querySelector('.muxui-menu__popup[data-muxui-state-exiting]'));
              }, { capture: true, once: true });
            }, { capture: true, once: true }));
            await press(page);
            await back(page, { x: mute.x + mute.width / 2, y: mute.y + mute.height / 2 });
            if (scrollFirst) await scrollPage(page);
            await press(page);
            if (!scrollFirst) await scrollPage(page);
            assert.equal(await page.evaluate(() => window.exitingAtPress), true, 'the trigger is pressed again while the Menu exits');
            await page.locator('#team-status').filter({ hasText: 'Follow done' }).waitFor();
            await page.locator(OPEN_MENU).waitFor({ state: 'visible' });

            // Past closeDelay from the scroll and the press, the card has not closed with the pointer on its Menu trigger.
            await page.waitForTimeout(CLOSE_DELAY + 200);
            assert.deepEqual(await openChanges(page), [true], `the card stays open (marks ${await marksText(page)})`);
            assert.ok(await page.locator(OPEN_MENU).isVisible(), 'the Menu stays open');

            await pointerOntoItemBeyondCard(page, 'Mute');
            await press(page);
            await page.locator('#team-status').filter({ hasText: 'Mute done' }).waitFor();
            // With the pointer back on the card, it stays open until the pointer leaves.
            await pointerTo(page, '#team-text');
            await page.locator(MENU).waitFor({ state: 'detached' });
            await page.waitForTimeout(CLOSE_DELAY + 200);
            assert.deepEqual(await openChanges(page), [true], `the card stays open with the pointer on it (marks ${await marksText(page)})`);
            await pointerAway(page);
            await page.locator(CARD).waitFor({ state: 'detached', timeout: CLOSE_DELAY + 2_000 });
            assert.deepEqual(await openChanges(page), [true, false]);
          }));
        }
      }
    });
  });
}
