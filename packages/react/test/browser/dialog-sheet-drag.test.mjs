import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { browserEngines } from './harness.mjs';
import { changes, duringEntry, flick, openSheet, reach, readSheet, slowDrag, VIEWPORT, waitForClosed, waitForFocus, waitForRest, withSheet } from './dialog-sheet-probes.mjs';

// Cross-engine proof that Dialog's sheet closes like a Dialog and drags to dismiss: Escape and an outside press
// close it, focus stays inside it, its content scrolls without moving it, drags from the grip and the title follow
// the distance and speed thresholds, a press on the grip keeps a field's focus and selection, a touch drag works,
// an owner that rejects the close keeps it open at rest, and a sheet that cannot be dismissed has no grip and no drag.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a Dialog presented as a sheet rests on the bottom edge, drags to dismiss, and keeps the Dialog contract in ${engine}`, { timeout: 300_000 }, async (t) => {
    await withSheet(engine, async ({ withPage }) => {
      await t.test('Escape and an outside press close the sheet as they close a Dialog, and the sheet slides out without fading', () => withPage({}, async (page) => {
        await openSheet(page);
        const exit = await recordFrames(page, () => {
          const panel = document.querySelector('.muxui-dialog');
          if (!panel) return null;
          return { y: Number.parseFloat(getComputedStyle(panel).getPropertyValue('--muxui-modal-y')) || 0, opacity: Number(getComputedStyle(panel).opacity), backdrop: Number(getComputedStyle(panel.closest('.muxui-dialog__backdrop')).opacity) };
        });
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        const frames = await exit.stop();
        assert.ok(frames.some(({ y }) => y > 40), `the sheet slides down to leave: ${JSON.stringify(frames.slice(-4))}`);
        assert.ok(frames.every(({ opacity, backdrop }) => opacity === 1 && backdrop === 1), 'neither the sheet nor its backdrop fades');
        await waitForFocus(page, 'trigger');

        await openSheet(page);
        const { top } = await readSheet(page);
        await page.mouse.click(VIEWPORT.width / 2, top / 2);
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
        assert.deepEqual(await changes(page), [true, false, true, false]);
      }));

      await t.test('Tab and Shift+Tab keep focus inside the sheet', () => withPage({}, async (page) => {
        await openSheet(page);
        for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
          await page.keyboard.press(key);
          assert.equal((await readSheet(page)).focusInside, true, `${key} keeps focus inside the sheet`);
        }
        // The close button takes a keyboard focus ring.
        await page.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const ring = await page.locator('.muxui-dialog__close').evaluate((node) => ({ focused: node === document.activeElement, shadow: getComputedStyle(node.querySelector('.muxui-icon-button__icon')).boxShadow }));
        assert.equal(ring.focused, true);
        assert.notEqual(ring.shadow, 'none', `the focused close button's circle shows a ring: ${JSON.stringify(ring)}`);
      }));

      await t.test('the sheet scrolls as one under its grip and close button, and a drag across the content moves neither the sheet nor its state', () => withPage({}, async (page) => {
        await openSheet(page);
        const touchAction = await page.evaluate(() => Object.fromEntries(['grip', 'title', 'description', 'content']
          .map((part) => [part, getComputedStyle(document.querySelector(`.muxui-dialog__${part}`)).touchAction])));
        assert.deepEqual(touchAction, { grip: 'pinch-zoom', title: 'pinch-zoom', description: 'auto', content: 'auto' }, 'a touch on the grip or title drags the sheet, while the description and content keep their touch scrolling');
        const before = await readSheet(page);
        const close = await reach(page, '.muxui-dialog__close');
        const titleTop = await page.locator('.muxui-dialog__title').evaluate((node) => node.getBoundingClientRect().top);
        await page.locator('.muxui-dialog__content').hover();
        await page.mouse.wheel(0, 400);
        await page.waitForFunction(() => document.querySelector('.muxui-dialog').scrollTop > 0);
        const after = await readSheet(page);
        assert.deepEqual([after.top, after.y], [before.top, 0], 'scrolling leaves the sheet where it is');
        assert.ok(await page.locator('.muxui-dialog__title').evaluate((node, top) => node.getBoundingClientRect().top < top, titleTop), 'the title scrolls with the content');
        assert.deepEqual(await reach(page, '.muxui-dialog__close'), close, 'the close button stays at the top, over the grip');
        const grip = await reach(page, '.muxui-dialog__grip');
        assert.ok(grip.top <= close.top && Math.abs(grip.bottom - close.bottom) < 0.5, 'the grip stays at the top too, its band reaching the close button\'s foot');
        // A row in the middle of the scrolled sheet.
        const row = await page.evaluate(() => {
          const rect = document.querySelector('.muxui-dialog').getBoundingClientRect();
          const item = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).closest('li');
          return [...item.parentElement.children].indexOf(item) + 1;
        });
        await slowDrag(page, `#rows li:nth-child(${row})`, 160);
        const dragged = await readSheet(page);
        assert.deepEqual([dragged.top, dragged.y, dragged.dragging], [before.top, 0, false], 'a drag on the content is not a drag of the sheet');
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
      }));

      await t.test('a slow drag from the grip follows the pointer and dismisses past the distance; a short one returns to rest', () => withPage({}, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 40);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'a drag short of the distance keeps the sheet open');
        assert.deepEqual(await changes(page), [true]);

        await slowDrag(page, '.muxui-dialog__grip', 150, { release: false });
        const held = await readSheet(page);
        assert.ok(held.dragging, 'the sheet is marked while the drag holds it');
        assert.ok(Math.abs(held.y - 150) < 2, `the sheet follows the pointer one for one: ${held.y}`);
        await page.mouse.up();
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false], 'the drag dismissal reports the close once');
        await waitForFocus(page, 'trigger');

        // A drag up holds the sheet at rest.
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', -24, { release: false });
        assert.equal((await readSheet(page)).y, 0, 'the sheet never rises above rest');
        await page.mouse.up();
        await waitForRest(page);

        // A release above the window, which some engines never report to the page, leaves the sheet at rest by the next move.
        await slowDrag(page, '.muxui-dialog__grip', 60, { release: false });
        await page.mouse.move(VIEWPORT.width / 2, -40);
        await page.mouse.up();
        await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        assert.deepEqual(await changes(page), [true, false, true]);
      }));

      await t.test('a drag from the title dismisses too, and a press on the grip keeps the focused field and its selection', () => withPage({}, async (page) => {
        await openSheet(page);
        await page.locator('#sheet-field').focus();
        await page.locator('#sheet-field').evaluate((node) => node.setSelectionRange(2, 9));
        await slowDrag(page, '.muxui-dialog__grip', 30);
        await waitForRest(page);
        const field = await page.locator('#sheet-field').evaluate((node) => ({ focused: node === document.activeElement, start: node.selectionStart, end: node.selectionEnd }));
        assert.deepEqual(field, { focused: true, start: 2, end: 9 }, 'the field keeps focus and selection through a drag of the grip');

        // Selecting text in the field with the pointer is not a drag of the sheet.
        await slowDrag(page, '#sheet-field', 60);
        const selecting = await readSheet(page);
        assert.deepEqual([selecting.y, selecting.dragging], [0, false]);

        await slowDrag(page, '.muxui-dialog__title', 150);
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false]);
      }));

      await t.test('a flick dismisses after the flick distance, and a flick shorter than that does not', () => withPage({}, async (page) => {
        await openSheet(page);
        await flick(page, '.muxui-dialog__grip', 10);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'a 10 pixel flick keeps the sheet open');
        await flick(page, '.muxui-dialog__grip', 60);
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false], 'a fast 60 pixel flick dismisses the sheet');
      }));

      await t.test('a press on the grip that does not move while the sheet slides in leaves it open', () => withPage({}, async (page) => {
        const below = await duringEntry(page, 'press');
        assert.ok(below > 96, `the press came while the sheet was still more than the dismiss distance below rest: ${below}`);
        await page.waitForFunction(() => {
          const panel = document.querySelector('.muxui-dialog');
          return !panel || (getComputedStyle(panel).getPropertyValue('--muxui-modal-y') === '' && !panel.hasAttribute('data-muxui-state-dragging'));
        });
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the sheet finished its slide and stayed open');
        assert.deepEqual(await changes(page), [true]);
      }));

      // A real touch, which no page script can fake: the engine pans from any part whose touch-action lets it and then
      // cancels the pointer, so a drag that lasts proves the drag zones keep the gesture.
      await t.test('a touch drag from the grip follows the finger and dismisses, and a touch drag on the content scrolls it', { skip: engine === 'chromium' ? false : 'touch input is sent through the Chrome DevTools Protocol' }, () => withPage({ hasTouch: true }, async (page) => {
        const cdp = await page.context().newCDPSession(page);
        // A finger from the middle of `selector` moved by `dy` in steps 25 ms apart, held still, then lifted; returns the sheet as held.
        const touchDrag = async (selector, dy) => {
          const box = await page.locator(selector).boundingBox();
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          const touch = (type, offset) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + offset, id: 1 }] });
          await touch('touchStart', 0);
          for (let step = 1; step <= 6; step += 1) {
            await touch('touchMove', (dy * step) / 6);
            await page.waitForTimeout(25);
          }
          await page.waitForTimeout(150);
          const held = await readSheet(page);
          await touch('touchEnd');
          return held;
        };
        await openSheet(page);
        const scrolled = await touchDrag('#rows li:nth-child(12)', -160);
        assert.deepEqual([scrolled.y, scrolled.dragging], [0, false], 'a touch drag on the content does not move the sheet');
        assert.ok(await page.locator('.muxui-dialog').evaluate((node) => node.scrollTop > 0), 'the sheet scrolls under the finger');

        const held = await touchDrag('.muxui-dialog__grip', 150);
        assert.ok(held.dragging && Math.abs(held.y - 150) < 2, `the sheet follows the finger one for one: ${JSON.stringify(held)}`);
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false]);
      }));

      await t.test('a short sheet dismisses past half its height', () => withPage({ mode: 'short' }, async (page) => {
        await openSheet(page);
        const { height } = await readSheet(page);
        assert.ok(height < 192, `the short sheet is under 192 pixels tall: ${height}`);
        await slowDrag(page, '.muxui-dialog__grip', Math.round(height / 2) - 12);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'short of half its height, it returns to rest');
        await slowDrag(page, '.muxui-dialog__grip', Math.round(height / 2) + 12);
        await waitForClosed(page);
      }));

      await t.test('an owner that keeps the Dialog open receives the close and the sheet returns to rest', () => withPage({ mode: 'rejected' }, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 180);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the sheet stays open');
        assert.deepEqual(await changes(page), [true, false], 'the drag reported the close request');
        assert.equal((await readSheet(page)).focusInside, true);
      }));

      await t.test('a sheet that is not dismissable has no grip, no close button and no drag, and its close-slot button still closes it', () => withPage({ mode: 'locked' }, async (page) => {
        await openSheet(page);
        assert.deepEqual([await page.locator('.muxui-dialog__grip').count(), await page.locator('.muxui-dialog__close').count()], [0, 0]);
        await page.keyboard.press('Escape');
        const { top } = await readSheet(page);
        await page.mouse.click(VIEWPORT.width / 2, top / 2);
        await slowDrag(page, '.muxui-dialog__title', 200);
        const locked = await readSheet(page);
        assert.deepEqual([locked.y, locked.dragging], [0, false], 'the title does not drag the sheet');
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'Escape, an outside press and a drag leave it open');
        await page.locator('#done').click();
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
      }));
    });
  });
}
