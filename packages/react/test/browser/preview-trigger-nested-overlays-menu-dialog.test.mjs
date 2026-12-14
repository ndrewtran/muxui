import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { CARD, clickAt, CLOSE_DELAY, hoverOpen, marksText, MENU, withPreviews } from './preview-trigger-nested-overlays-fixture.mjs';

// A controlled PreviewTrigger's card holding a Menu whose Report item closes the card itself and opens a modal Dialog
// outside it, in the same handler. The card closes and stays closed, and the Dialog takes focus. Runs in every engine
// named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const OPEN_MENU = `${MENU}:not([data-muxui-state-exiting])`;
const DIALOG = '.report-dialog';

const listMounts = (page) => page.evaluate(() => window.listMounts);

/** Asserts the card is gone and stays gone past its closeDelay, never opening again, with focus in the Dialog. */
async function assertClosedForDialog(page) {
  await page.locator(DIALOG).waitFor({ state: 'visible' });
  await page.locator(CARD).waitFor({ state: 'detached', timeout: CLOSE_DELAY + 2_000 });
  await page.waitForTimeout(CLOSE_DELAY + 200);
  assert.equal(await page.locator(CARD).count(), 0, `the card stays closed (marks ${await marksText(page)})`);
  const reopened = await page.evaluate(() => {
    const action = window.marks.findIndex(([label]) => label === 'action Report');
    return action < 0 || window.marks.some(([label], index) => index > action && label === 'team true');
  });
  assert.equal(reopened, false, `the card never asks to open again after the choice (marks ${await marksText(page)})`);
  assert.equal(await page.locator(MENU).count(), 0, 'the Menu is gone');
  assert.ok(await page.evaluate(() => Boolean(document.activeElement?.closest('.report-dialog'))), `the Dialog has focus, not ${await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName)}`);
}

for (const engine of browserEngines()) {
  test(`a Menu item that closes its PreviewTrigger card and opens a Dialog leaves the card closed in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPreviews(engine, async ({ withPage }) => {
      await t.test('chosen with the mouse', () => withPage('?controlled&report', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(OPEN_MENU).waitFor({ state: 'visible' });
        assert.equal(await listMounts(page), 1, 'a first opening mounts its list once');
        await clickAt(page, page.getByRole('menuitem', { name: 'Report' }));
        await assertClosedForDialog(page);
      }));

      await t.test('chosen with Enter', () => withPage('?controlled&report', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(OPEN_MENU).waitFor({ state: 'visible' });
        await page.keyboard.press('End');
        await page.waitForFunction(() => document.activeElement?.textContent === 'Report');
        await page.keyboard.press('Enter');
        await assertClosedForDialog(page);
      }));

      // A list that has fully unmounted mounts once on its next opening too.
      await t.test('each opening mounts the list once', () => withPage('?controlled&report', async (page) => {
        await hoverOpen(page);
        for (const expected of [1, 2]) {
          await clickAt(page, '#card-menu');
          await page.locator(OPEN_MENU).waitFor({ state: 'visible' });
          await page.locator(`${MENU} [role=menuitem]`).first().waitFor();
          assert.equal(await listMounts(page), expected, `opening ${expected} mounts the list once`);
          await page.keyboard.press('Escape');
          await page.locator(MENU).waitFor({ state: 'detached' });
        }
      }));
    });
  });
}
