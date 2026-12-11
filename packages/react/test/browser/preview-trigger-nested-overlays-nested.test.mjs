import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { assertSwapPaints } from './preview-swap-paints.mjs';
import { assertAfter, assertCardStays, CARD, CLOSE_DELAY, hopWarm, hoverOpen, marksText, NESTED, pauseClock, pointerAway, pointerOntoNestedBeyondCard, pointerTo, POSTER, POSTER_DELAY, resetMarks, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// A PreviewTrigger nested inside another's card: the pointer on the nested card keeps both open and the outer
// closes last, a declined or removed nested preview leaves the group cool and the outer card free to close, and a
// warm swap with focus in the first card leaves no card behind.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`an overlay opened inside a PreviewTrigger leaves it open in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      await t.test('the pointer on a nested card beyond the outer card keeps both open, and the outer closes last', () => withPage('', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#team-text');
        await pointerTo(page, '#nested-link');
        await page.locator(NESTED).waitFor({ state: 'visible' });
        await pointerOntoNestedBeyondCard(page);
        await assertCardStays(page, CLOSE_DELAY + 300, 'the outer card stays open with the pointer on its nested card');
        assert.ok(await page.locator(NESTED).isVisible(), 'the nested card stays open');
        assert.deepEqual(await page.evaluate(() => window.order), ['team true', 'nested true']);

        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.deepEqual(await page.evaluate(() => window.order), ['team true', 'nested true', 'nested false', 'team false']);
      }));

      await t.test('a declined controlled preview that unmounts never hears from a later preview', () => withPage('?declined', async (page) => {
        await page.mouse.click(880, 680);
        await pointerTo(page, '#declined-link');
        await page.waitForFunction(() => window.declinedChanges.length === 1);
        assert.deepEqual(await page.evaluate(() => window.declinedChanges), [true]);
        assert.equal(await page.locator('.declined-card').count(), 0);
        await page.evaluate(() => window.unmountDeclined());
        await page.locator('#declined-link').waitFor({ state: 'detached' });
        await hoverOpen(page);
        await page.waitForTimeout(200);
        assert.deepEqual(await page.evaluate(() => window.declinedChanges), [true]);
      }));
      await t.test('a nested preview removed while open lets the outer card close, and the previews cool down', () => withPage('', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#team-text');
        await pointerTo(page, '#nested-link');
        await page.locator(NESTED).waitFor({ state: 'visible' });
        await pointerOntoNestedBeyondCard(page);
        await assertCardStays(page, CLOSE_DELAY + 300, 'the open nested card holds the outer card');
        // The nested preview leaving releases the close it held, so the delay counts from the unmount, marked in the page
        // before it happens.
        await resetMarks(page);
        await page.evaluate(() => window.unmountNested());
        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached' });
        await assertAfter(page, 'unmount nested', 'team false', CLOSE_DELAY, 'the outer card waits its closeDelay');
        // Past the cooldown; a slow driver only waits longer.
        await page.waitForTimeout(800);
        // Cold again: the poster preview waits its delay.
        await resetMarks(page);
        await pointerTo(page, '#poster-link');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await assertAfter(page, 'over poster-link', 'poster true', POSTER_DELAY, 'an unrelated preview waits its full delay');
      }));

      await t.test('a declined open does not leave the previews warm', () => withPage('?declined', async (page) => {
        await page.mouse.click(880, 680);
        await pointerTo(page, '#declined-link');
        await page.waitForFunction(() => window.declinedChanges.length === 1);
        // The pointer stays on the declined link, so no close is asked for; the decline itself cools the previews.
        await page.waitForTimeout(800);
        // A key press makes the next focus keyboard focus, which opens a preview; Escape does nothing else here.
        await page.keyboard.press('Escape');
        await resetMarks(page);
        await page.locator('#poster-link').focus();
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await assertAfter(page, 'focus poster-link', 'poster true', POSTER_DELAY, 'the poster preview waits its delay');
      }));

      await t.test('a warm swap with focus in the first card leaves no card behind, and later closes animate', () => withPage('?controlled', async (page) => {
        await hoverOpen(page);
        await page.locator('#card-menu').focus();
        await pauseClock(page);
        await hopWarm(page, '#poster-link', ['poster true'], 'the swap is warm');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await page.locator(CARD).waitFor({ state: 'detached' });
        // Past the team card's closeDelay: a guard against a card stuck exiting coming back, which this fixture never
        // reproduced; preview-trigger-warm-swap.test.mjs proves that case.
        await page.clock.runFor(CLOSE_DELAY + 100);
        await assertSwapPaints(page, 'team', 'poster', 'the team card is gone when the poster card is painted, and stays gone');
        assert.equal(await page.locator(CARD).count(), 0, 'the team card is gone, not stuck exiting');

        // Back to the team card, warm, then closed by the page, with the clock running again: that close animates its exit.
        await hopWarm(page, '#preview-link', ['team true'], 'the hop back is warm');
        await page.locator(CARD).waitFor({ state: 'visible' });
        await page.clock.resume();
        await page.waitForTimeout(200);
        await resetMarks(page);
        await page.evaluate(() => window.setTeamOpen(false));
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.ok(await page.evaluate(() => window.marks.some(([label]) => label === 'team exiting')), `the team card played its exit (marks ${await marksText(page)})`);
      }, { clock: true }));
    });
  });
}
