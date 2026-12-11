import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { assertSwapPaints } from './preview-swap-paints.mjs';
import { activeId, assertAfter, assertCardStays, CARD, CLOSE_DELAY, hopWarm, hoverOpen, marksText, NESTED, openChanges, PAGE_TOOLTIP, pauseClock, pointerTo, POSTER, POSTER_DELAY, resetMarks, tabTo, TOOLTIP, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// PreviewTrigger previews behave as one group while overlays open inside them: a controlled card reports only its
// real open and close changes, opening one preview closes the other, never two at once, and right after one has
// been open the next opens without its delay; a preview opened inside a card leaves that card open, a Tooltip
// elsewhere on the page closes no card, and a preview waiting out its delay is cancelled when another opens.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  // WebKit on macOS moves keyboard focus between links only with Option+Tab; WebKit on Linux, as in CI, takes a plain
  // Tab. The same platform rule as reachableStops in pattern-probes.mjs.
  const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';

  test(`an overlay opened inside a PreviewTrigger leaves it open in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      await t.test('a controlled card stays open over a tooltip and reports only real changes', () => withPage('?controlled', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#avatar-ada');
        await assertCardStays(page, 200, 'the controlled card stays open with the pointer on a link inside it');
        await page.locator(TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the controlled card stays open while its tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);

        // With the pointer still on the card, Escape from inside it closes it.
        await pointerTo(page, '#team-text');
        await page.locator(TOOLTIP).waitFor({ state: 'detached' });
        await page.locator('#avatar-grace').focus();
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('the pointer from one preview link to the next closes the first card and opens the next without its delay', () => withPage('', async (page) => {
        // Cold, the poster preview waits its long delay.
        await page.mouse.click(880, 680);
        await resetMarks(page);
        await pointerTo(page, '#poster-link');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await assertAfter(page, 'over poster-link', 'poster true', POSTER_DELAY, 'a cold preview waits its delay');

        // Onto the team link: the poster card closes as soon as the team preview starts opening, which it does warm.
        await pauseClock(page);
        await hopWarm(page, '#preview-link', ['poster false', 'team true'], 'the poster card closes and the team card opens at once');
        await page.locator(CARD).waitFor({ state: 'visible' });
        await page.locator(POSTER).waitFor({ state: 'detached' });
        await assertSwapPaints(page, 'poster', 'team', 'the poster card is gone when the team card is painted');

        // And back again: the team card closes and the poster opens at once. The swap skips the exit animation, so no
        // closing team card lingers. Past the team card's closeDelay it has not come back: a guard, as this fixture never
        // reproduced a card coming back; preview-trigger-warm-swap.test.mjs proves that case.
        await hopWarm(page, '#poster-link', ['team false', 'poster true'], 'the team card closes and the poster card opens at once');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await page.locator(CARD).waitFor({ state: 'detached' });
        await page.clock.runFor(CLOSE_DELAY + 300);
        await assertSwapPaints(page, 'team', 'poster', 'the team card is gone when the poster card is painted, and stays gone');
        assert.deepEqual(await openChanges(page), [true, false]);
        assert.deepEqual(await page.evaluate(() => window.posterChanges), [true, false, true]);
        assert.equal(await page.evaluate(() => window.maxOpen), 1, 'two previews are never open at once');
      }, { clock: true }));

      await t.test('a preview opened inside a card leaves the card open', () => withPage('', async (page) => {
        await page.mouse.move(880, 680);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator(CARD).waitFor({ state: 'visible' });
        await tabTo(page, tabKey, 'nested-link');
        await page.locator(NESTED).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the outer card stays open under the nested preview');
        assert.ok(await page.locator(NESTED).isVisible(), 'the nested preview stays open');
        assert.deepEqual(await openChanges(page), [true]);
      }));

      await t.test('a Tooltip elsewhere on the page closes no card that holds focus', () => withPage('', async (page) => {
        // Focus in the card, pointer onto the page Tooltip's trigger.
        await page.mouse.move(880, 680);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator(CARD).waitFor({ state: 'visible' });
        await tabTo(page, tabKey, 'card-menu');
        await pointerTo(page, '#page-help');
        await page.locator(PAGE_TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card holding focus stays open while a page Tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);
      }));

      await t.test('a Tooltip elsewhere on the page closes no card that holds the pointer', () => withPage('', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#team-text');
        await page.locator('#after').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'page-help');
        await page.locator(PAGE_TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card holding the pointer stays open while a page Tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);
      }));
      await t.test('a preview waiting out its delay is cancelled when another preview opens', () => withPage('', async (page) => {
        await page.mouse.click(880, 680);
        // The page clock is paused from the hover, and only steps by the team preview's own delay until it has opened, so
        // the poster's longer delay is still pending then, however long the driver takes.
        await pauseClock(page);
        await resetMarks(page);
        await pointerTo(page, '#poster-link');
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'preview-link');
        await page.clock.runFor(100);
        await page.locator(CARD).waitFor({ state: 'visible' });
        assert.deepEqual(await openChanges(page), [true], 'the team preview opened while the poster was pending');
        assert.ok(await page.evaluate(() => window.marks.findIndex(([label]) => label === 'over poster-link') >= 0), `the poster link was hovered (marks ${await marksText(page)})`);
        // Past the poster's delay in page time, counted from its hover.
        await page.clock.runFor(POSTER_DELAY + 300);
        assert.equal(await page.locator(POSTER).count(), 0, 'the pending poster preview never opens');
        assert.ok(await page.locator(CARD).isVisible(), 'the team card stays open');
        assert.deepEqual(await page.evaluate(() => window.posterChanges), []);
        assert.equal(await page.evaluate(() => window.maxOpen), 1);
      }, { clock: true }));

      await t.test('the previews stay warm while one of them is open', () => withPage('', async (page) => {
        await page.mouse.click(880, 680);
        await pointerTo(page, '#poster-link');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await pauseClock(page);
        await hopWarm(page, '#preview-link', ['team true'], 'the hop to the team card is warm');
        await page.locator(CARD).waitFor({ state: 'visible' });
        // Rest on the team card well past the cooldown: the open card keeps the previews warm, so the hop back is too.
        await page.clock.runFor(1000);
        await hopWarm(page, '#poster-link', ['poster true'], 'the hop back is warm');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        assert.equal(await page.evaluate(() => window.maxOpen), 1);
      }, { clock: true }));
    });
  });
}
