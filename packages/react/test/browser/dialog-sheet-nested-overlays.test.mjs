import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines } from './harness.mjs';
import { waitOutDialogRefocus } from './dialog-refocus.mjs';
import { countResizes, duringEntry, openInner, openSheet, popoverGap, readSheet, settledBox, slowDrag, waitForClosed, waitForFocus, waitForRest, withSheet } from './dialog-sheet-probes.mjs';

// Cross-engine proof for overlays inside Dialog's sheet: a nested Popover sits above it and closes first, follows
// its trigger while the sheet slides, the page hears no resize, a nested Dialog rests where one from the page does,
// and a Tooltip, a Popover and a Select list keep the size and place they have in a centred Dialog.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`overlays inside a Dialog presented as a sheet sit above it and keep their size and place in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withSheet(engine, async ({ withPage }) => {
      await t.test('a Popover opened inside the sheet sits above it and closes first', () => withPage({}, async (page) => {
        await openSheet(page);
        await waitOutDialogRefocus(page);
        await page.locator('#nested-trigger').click();
        const popover = page.locator('.muxui-popover');
        await popover.waitFor();
        assert.equal(await popover.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
        }), true, 'the Popover paints above the sheet');
        await page.keyboard.press('Escape');
        await popover.waitFor({ state: 'detached' });
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the first Escape closes only the Popover');
        await waitForFocus(page, 'nested-trigger');
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
      }));

      await t.test('a Popover opened while the sheet slides in follows its trigger to rest', () => withPage({}, async (page) => {
        const below = await duringEntry(page, 'nested');
        assert.ok(below > 100, `the Popover opened while the sheet was still well short of rest, far more than the 24 pixels the follow check allows: ${below}`);
        await page.locator('.muxui-popover').waitFor();
        await waitForRest(page);
        await awaitFontsAndFrames(page);
        const { gap } = await popoverGap(page);
        assert.ok(gap >= 0 && gap < 24, `the Popover sits against its trigger once the sheet rests: ${gap} pixels apart`);
        // React Aria keeps the press away from the sheet while the Popover is open and closes the Popover on it, so no
        // drag can move the sheet under an open Popover.
        const grip = await page.locator('.muxui-dialog__grip').boundingBox();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await page.mouse.down();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 60, { steps: 3 });
        assert.equal((await readSheet(page)).dragging, false, 'the press on the grip starts no drag while the Popover is open');
        await page.mouse.up();
        await page.locator('.muxui-popover').waitFor({ state: 'detached' });
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the press closed only the Popover');
      }));

      await t.test('a sheet sends the page no resize as it slides in, is dragged, settles and leaves, with or without a nested Popover, which still follows its trigger', () => withPage({ initScript: countResizes }, async (page) => {
        const resizes = () => page.evaluate(() => window.__muxuiResizes);
        // Counted from here, so only what follows the press on the trigger counts.
        await page.evaluate(() => { window.__muxuiResizes = { window: 0, viewport: 0 }; });
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 40);
        await waitForRest(page);
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        assert.deepEqual(await resizes(), { window: 0, viewport: 0 }, 'a sheet with nothing open inside it');
        await waitForFocus(page, 'trigger');
        const below = await duringEntry(page, 'nested');
        assert.ok(below > 100, `the Popover opened while the sheet was still well short of rest, far more than the 24 pixels the follow check allows: ${below}`);
        await page.locator('.muxui-popover').waitFor();
        await waitForRest(page);
        await awaitFontsAndFrames(page);
        const { gap } = await popoverGap(page);
        assert.ok(gap >= 0 && gap < 24, `the Popover sits against its trigger once the sheet rests: ${gap} pixels apart`);
        await page.keyboard.press('Escape');
        await page.locator('.muxui-popover').waitFor({ state: 'detached' });
        await page.locator('.muxui-dialog__close').click();
        await waitForClosed(page);
        assert.deepEqual(await resizes(), { window: 0, viewport: 0 }, 'a sheet with a Popover open inside it');
      }));

      await t.test('a Dialog opened inside the sheet covers the page and rests where one opened from the page does, and keeps still as the sheet leaves under it', async () => {
        await withPage({}, async (page) => {
          await page.evaluate(() => window.__muxuiSheet.setProps({ inner: 'center' }));
          const placed = await openInner(page);
          assert.deepEqual(placed.backdrop, [0, 0, ...placed.view], 'the inner backdrop covers the page');
          assert.ok(placed.centre.every((delta) => Math.abs(delta) <= 1), `the inner Dialog sits in the middle of the page: ${placed.centre}`);
          assert.equal(placed.above, true, 'the inner Dialog paints above the sheet');
          // The owner closes the sheet while the inner Dialog is open: the sheet slides out, and the inner Dialog takes
          // none of its travel.
          const drift = await page.evaluate(async () => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const panel = document.querySelector('#inner-body').closest('.muxui-dialog');
            const sheet = document.querySelector('.muxui-dialog');
            const start = panel.getBoundingClientRect().top;
            let most = 0;
            let travelled = 0;
            window.__muxuiSheet.setOpen(false);
            for (let frames = 0; frames < 20; frames += 1) {
              await frame();
              if (!panel.isConnected) break;
              most = Math.max(most, Math.abs(panel.getBoundingClientRect().top - start));
              travelled = Math.max(travelled, Number.parseFloat(getComputedStyle(sheet).getPropertyValue('--muxui-modal-y')) || 0);
            }
            return { most, travelled };
          });
          assert.ok(drift.travelled > 40, `the sheet slid out while the inner Dialog was open: ${drift.travelled}`);
          assert.ok(drift.most <= 1, `the inner Dialog kept still as the sheet left: ${drift.most} pixels`);
          await waitForClosed(page);
        });
        await withPage({}, async (page) => {
          await page.evaluate(() => window.__muxuiSheet.setProps({ inner: 'sheet' }));
          const placed = await openInner(page);
          assert.deepEqual(placed.backdrop, [0, 0, ...placed.view], 'the inner backdrop covers the page');
          assert.ok(placed.edges.every((delta) => Math.abs(delta) <= 1), `the inner sheet rests on the bottom edge as the sheet does: ${placed.edges}`);
          assert.equal(placed.above, true, 'the inner sheet paints above the sheet');
          await page.keyboard.press('Escape');
          await page.locator('#inner-body').waitFor({ state: 'detached' });
          assert.equal(await page.locator('.muxui-dialog').count(), 1, 'Escape closes only the inner sheet');
          await waitForFocus(page, 'inner-trigger');
        });
      });

      await t.test('a Tooltip, a Popover and a Select list inside the sheet keep the size and place they have in a centred Dialog, in either direction, and the layer they portal into takes no press', async () => {
        for (const dir of ['ltr', 'rtl']) {
          const seen = {};
          for (const presentation of ['center', 'sheet']) {
            await withPage({ dir }, async (page) => {
              await page.evaluate((next) => window.__muxuiSheet.setProps({ overlays: true, presentation: next }), presentation);
              await openSheet(page);
              await page.locator('#tip-trigger').hover();
              const tooltip = await settledBox(page, '.muxui-tooltip', '#tip-trigger');
              await page.mouse.move(1, 1);
              await page.locator('.muxui-tooltip').waitFor({ state: 'detached' });
              await page.locator('#note-trigger').click();
              const popover = await settledBox(page, '.muxui-popover:has(#note-text)', '#note-trigger');
              await page.keyboard.press('Escape');
              await page.locator('#note-text').waitFor({ state: 'detached' });
              await page.locator('.muxui-select__trigger').click();
              const list = await settledBox(page, '.muxui-select__popup', '.muxui-select__trigger');
              await page.keyboard.press('Escape');
              await page.locator('.muxui-select__popup').waitFor({ state: 'detached' });
              seen[presentation] = { tooltip, popover, list };
              if (presentation !== 'sheet') return;
              // The layer spans the page along the sheet's bottom edge and takes no room, so a press there reaches the sheet.
              const layer = await page.evaluate(() => {
                const box = document.querySelector('.muxui-dialog__layer').getBoundingClientRect();
                const panel = document.querySelector('.muxui-dialog');
                const hits = [0.1, 0.5, 0.9].map((share) => panel.contains(document.elementFromPoint(window.innerWidth * share, window.innerHeight - 2)));
                return { height: box.height, hits };
              });
              assert.equal(layer.height, 0, `in ${dir} the layer takes no room`);
              assert.deepEqual(layer.hits, [true, true, true], `in ${dir} a press along the sheet's bottom edge reaches the sheet`);
            });
          }
          const { center, sheet } = seen;
          for (const part of ['tooltip', 'popover']) {
            for (const measure of ['width', 'height', 'gap']) {
              assert.ok(Math.abs(sheet[part][measure] - center[part][measure]) <= 1, `in ${dir} the ${part}'s ${measure} is ${sheet[part][measure]} in the sheet and ${center[part][measure]} in a centred Dialog`);
            }
          }
          for (const [presentation, { list }] of Object.entries(seen)) {
            assert.ok(Math.abs(list.width - list.anchorWidth) <= 1, `in ${dir} the Select list is ${list.width} wide under a ${list.anchorWidth} field in the ${presentation} presentation`);
          }
        }
      });
    });
  });
}
