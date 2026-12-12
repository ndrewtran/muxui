import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines } from './harness.mjs';
import { changes, LONG_TITLE, openSheet, popoverGap, reach, readSheet, slowDrag, titlePoint, VIEWPORT, waitForClosed, waitForRest, withSheet } from './dialog-sheet-probes.mjs';

// Cross-engine proof that Dialog's sheet follows its viewport: a narrower or resized window or a held drag that
// loses dismissal ends the drag at rest, a header that outgrows the sheet scrolls the content, a small viewport
// keeps the actions and the close button in reach, and a smaller visual viewport (an on-screen keyboard) lifts it.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a Dialog presented as a sheet follows its viewport and ends a drag when it changes in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withSheet(engine, async ({ withPage }) => {
      await t.test('narrowing the window during a drag ends the drag, so the rewrapped sheet neither trails the pointer nor dismisses', () => withPage({ wordy: true }, async (page) => {
        await openSheet(page);
        const grip = await page.locator('.muxui-dialog__grip').boundingBox();
        const x = grip.x + grip.width / 2;
        const y = grip.y + grip.height / 2;
        await slowDrag(page, '.muxui-dialog__grip', 60, { release: false });
        await page.setViewportSize({ width: 270, height: VIEWPORT.height });
        await waitForRest(page, 3_000).catch(() => {});
        const ended = await readSheet(page);
        assert.deepEqual([ended.y, ended.dragging], [0, false], 'the narrowing ended the drag and the sheet settled');
        await page.mouse.move(x, y + 260, { steps: 4 });
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the rest of the gesture does not dismiss the sheet');
        assert.deepEqual(await changes(page), [true]);
      }));

      await t.test('a drag up from the title of a sheet whose header outgrows it scrolls the content, and the sheet stays at rest', () => withPage({ viewport: { width: 320, height: 230 } }, async (page) => {
        await page.evaluate((title) => window.__muxuiSheet.setProps({ title }), LONG_TITLE);
        await openSheet(page);
        const point = await titlePoint(page);
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        for (let step = 1; step <= 6; step += 1) {
          await page.mouse.move(point.x, point.y - step * 20);
          await page.waitForTimeout(25);
        }
        const held = await readSheet(page);
        await page.mouse.up();
        const scrolled = await page.locator('.muxui-dialog').evaluate((node) => node.scrollTop);
        assert.ok(scrolled >= 100, `the drag up scrolled the content: ${scrolled}`);
        assert.equal(held.y, 0, 'the sheet itself stayed at rest');
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
      }));

      await t.test('a finger drawn up from that title scrolls the content too', { skip: engine === 'chromium' ? false : 'touch input is sent through the Chrome DevTools Protocol' }, () => withPage({ viewport: { width: 320, height: 230 }, hasTouch: true }, async (page) => {
        await page.evaluate((title) => window.__muxuiSheet.setProps({ title }), LONG_TITLE);
        await openSheet(page);
        const point = await titlePoint(page);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: point.x, y: point.y + dy, id: 1 }] });
        await touch('touchStart', 0);
        for (let step = 1; step <= 6; step += 1) {
          await touch('touchMove', -step * 20);
          await page.waitForTimeout(25);
        }
        await touch('touchEnd');
        const scrolled = await page.locator('.muxui-dialog').evaluate((node) => node.scrollTop);
        assert.ok(scrolled >= 100, `the finger scrolled the content: ${scrolled}`);
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
      }));

      await t.test('in a 320 by 230 viewport a wrapped description scrolls with the content, and the actions and the close button stay in reach', async () => {
        const small = { width: 320, height: 230 };
        // The action is the only way out of a sheet that is not dismissable.
        await withPage({ mode: 'locked', wordy: true, viewport: small }, async (page) => {
          await openSheet(page);
          const done = await reach(page, '#done');
          assert.ok(done.bottom <= small.height + 0.5 && done.inPanel && done.hit, `the action is in view and takes a press: ${JSON.stringify(done)}`);
          const titleTop = () => page.locator('.muxui-dialog__title').evaluate((node) => node.getBoundingClientRect().top);
          const before = await titleTop();
          await page.locator('.muxui-dialog__description').hover();
          await page.mouse.wheel(0, 120);
          await page.waitForFunction((top) => document.querySelector('.muxui-dialog__title')?.getBoundingClientRect().top < top - 20, before, { timeout: 3_000 });
          assert.deepEqual(await reach(page, '#done'), done, 'the action stays put while the title and description scroll');
          await page.locator('#done').click();
          await waitForClosed(page);
        });
        await withPage({ wordy: true, viewport: small }, async (page) => {
          await openSheet(page);
          const close = await reach(page, '.muxui-dialog__close');
          assert.ok(close.top >= 0 && close.bottom <= small.height && close.inPanel && close.hit, `the close button is in view and takes a press: ${JSON.stringify(close)}`);
          await page.locator('.muxui-dialog__description').hover();
          await page.mouse.wheel(0, 120);
          await page.waitForFunction(() => document.querySelector('.muxui-dialog')?.scrollTop > 0, undefined, { timeout: 3_000 });
          assert.deepEqual(await reach(page, '.muxui-dialog__close'), close, 'the close button stays put while the header scrolls');
        });
      });

      await t.test('a held drag ends at rest when the Dialog stops being dismissable, and a change of presentation leaves no motion behind', () => withPage({}, async (page) => {
        await openSheet(page);
        const grip = await page.locator('.muxui-dialog__grip').boundingBox();
        const x = grip.x + grip.width / 2;
        const y = grip.y + grip.height / 2;
        await slowDrag(page, '.muxui-dialog__grip', 120, { release: false });
        await page.evaluate(() => window.__muxuiSheet.setProps({ dismissable: false }));
        await page.mouse.move(x, y + 190, { steps: 3 });
        await waitForRest(page, 3_000).catch(() => {});
        const held = await readSheet(page);
        assert.deepEqual([held.y, held.dragging], [0, false], 'the drag ended and the sheet returned to rest');
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        assert.deepEqual(await changes(page), [true]);

        await page.evaluate(() => window.__muxuiSheet.setProps({ dismissable: true }));
        await page.locator('.muxui-dialog__grip').waitFor();
        await slowDrag(page, '.muxui-dialog__grip', 130, { release: false });
        await page.evaluate(() => { window.__muxuiPanel = document.querySelector('.muxui-dialog'); });
        await page.evaluate(() => window.__muxuiSheet.setProps({ presentation: 'center' }));
        await page.mouse.up();
        // The centred Dialog's own motion hands the panel back to its stylesheet when it settles.
        // The panel can be briefly absent while the presentation swaps; a predicate that threw would fail at once.
        await page.waitForFunction(() => {
          const panel = document.querySelector('.muxui-dialog');
          return panel?.dataset.muxuiPresentation === 'center' && panel.style.opacity === '';
        });
        const centred = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          const rect = panel.getBoundingClientRect();
          return { y: getComputedStyle(panel).getPropertyValue('--muxui-modal-y'), middle: rect.top + rect.height / 2 };
        });
        assert.ok(centred.y === '' && Math.abs(centred.middle - VIEWPORT.height / 2) < 1, `the Dialog settles in the middle: ${JSON.stringify(centred)}`);
        assert.equal(await page.evaluate(() => document.querySelector('.muxui-dialog') === window.__muxuiPanel), true, 'the panel and its content stay mounted through the change');

        // Back to a sheet while the centred Dialog is still fading in, the sheet keeps none of that fade.
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        await page.evaluate(async () => {
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
          document.querySelector('#trigger').click();
          while (!document.querySelector('.muxui-dialog')) await frame();
          await frame();
          window.__muxuiSheet.setProps({ presentation: 'sheet' });
        });
        await waitForRest(page);
        const sheet = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          return { opacity: getComputedStyle(panel).opacity, scale: panel.style.getPropertyValue('--muxui-modal-scale'), bottom: Math.round(panel.getBoundingClientRect().bottom) };
        });
        assert.deepEqual(sheet, { opacity: '1', scale: '', bottom: VIEWPORT.height }, 'the sheet rests opaque on the bottom edge');
      }));

      await t.test('a smaller or scrolled visual viewport, as an on-screen keyboard leaves, lifts the sheet onto its bottom edge, and a change during a drag ends the drag', async () => {
        // A stand-in for window.visualViewport whose height and scroll the test sets, installed before any page script reads it.
        const initScript = () => {
          const viewport = new EventTarget();
          let height = null;
          let offsetTop = 0;
          let scale = 1;
          Object.defineProperties(viewport, {
            width: { get: () => document.documentElement.clientWidth },
            height: { get: () => height ?? document.documentElement.clientHeight },
            offsetTop: { get: () => offsetTop },
            offsetLeft: { get: () => 0 },
            pageTop: { get: () => offsetTop },
            pageLeft: { get: () => 0 },
            scale: { get: () => scale },
          });
          Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
          // A scroll of the visible viewport down the page with no change of size.
          window.__muxuiScrollViewport = (top) => {
            offsetTop = top;
            viewport.dispatchEvent(new Event('scroll'));
          };
          window.__muxuiSetViewport = (next) => {
            height = next.height ?? null;
            offsetTop = next.offsetTop ?? 0;
            scale = next.scale ?? 1;
            viewport.dispatchEvent(new Event('resize'));
            viewport.dispatchEvent(new Event('scroll'));
          };
        };
        await withPage({ initScript }, async (page) => {
          const bottomAt = async (value) => {
            await page.waitForFunction((target) => Math.abs(document.querySelector('.muxui-dialog')?.getBoundingClientRect().bottom - target) < 1, value, { timeout: 3_000 }).catch(() => {});
            const { bottom } = await readSheet(page);
            assert.ok(Math.abs(bottom - value) < 1, `the sheet rests on the visible viewport's bottom edge at ${value}: ${bottom}`);
          };
          await openSheet(page);
          await page.evaluate(() => window.__muxuiSetViewport({ height: 400 }));
          await bottomAt(400);
          const lifted = await readSheet(page);
          assert.ok(lifted.top >= 0 && lifted.height <= 400 - 20, `the sheet fits above the keyboard: ${JSON.stringify(lifted)}`);
          assert.equal(await page.locator('.muxui-dialog__title').isVisible(), true);
          // The visible viewport scrolled 90 pixels down the page, as a keyboard can leave it: the sheet rests on its bottom edge.
          await page.evaluate(() => window.__muxuiSetViewport({ height: 400, offsetTop: 90 }));
          await bottomAt(490);
          assert.ok((await readSheet(page)).top >= 90, 'the sheet stays inside the visible viewport');
          await page.evaluate(() => window.__muxuiSetViewport({}));
          await bottomAt(VIEWPORT.height);
          // Pinch-zoomed and panned down the page: React Aria holds the viewport height while zoomed, so the sheet holds its place.
          await page.evaluate(() => window.__muxuiSetViewport({ height: 350, offsetTop: 300, scale: 2 }));
          await awaitFontsAndFrames(page);
          await bottomAt(VIEWPORT.height);
          await page.evaluate(() => window.__muxuiSetViewport({}));
          await bottomAt(VIEWPORT.height);
          // A scroll alone, with a Popover open in the sheet: the Popover moves with its trigger.
          await page.locator('#nested-trigger').click();
          await page.locator('.muxui-popover').waitFor();
          await awaitFontsAndFrames(page);
          const unscrolled = await popoverGap(page);
          await page.evaluate(() => window.__muxuiScrollViewport(90));
          await bottomAt(VIEWPORT.height + 90);
          await awaitFontsAndFrames(page);
          const scrolled = await popoverGap(page);
          assert.ok(Math.abs(scrolled.offset - unscrolled.offset) < 1, `the Popover moved with its trigger: ${unscrolled.offset} then ${scrolled.offset} below its top`);
          await page.keyboard.press('Escape');
          await page.locator('.muxui-popover').waitFor({ state: 'detached' });
          await page.evaluate(() => window.__muxuiScrollViewport(0));

          // The keyboard comes up during a drag: the drag ends and the sheet settles above the keyboard, so it never trails the pointer.
          await slowDrag(page, '.muxui-dialog__grip', 80, { release: false });
          await page.evaluate(() => window.__muxuiSetViewport({ height: 400 }));
          await waitForRest(page, 3_000).catch(() => {});
          const ended = await readSheet(page);
          assert.deepEqual([ended.y, ended.dragging], [0, false], 'the change ended the drag and the sheet settled');
          await bottomAt(400);
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 10, { steps: 3 });
          const after = await readSheet(page);
          assert.deepEqual([after.y, after.dragging], [0, false], 'the pointer no longer moves the sheet');
          await page.mouse.up();
          assert.equal(await page.locator('.muxui-dialog').count(), 1);
          assert.deepEqual(await changes(page), [true]);
        });
      });

      await t.test('a resize of the window during a drag ends the drag, and the sheet settles on the new bottom edge', () => withPage({}, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 80, { release: false });
        await page.setViewportSize({ width: VIEWPORT.width, height: 400 });
        await waitForRest(page, 3_000).catch(() => {});
        const ended = await readSheet(page);
        assert.deepEqual([ended.y, ended.dragging], [0, false], 'the resize ended the drag and the sheet settled');
        await page.waitForFunction(() => Math.abs(document.querySelector('.muxui-dialog')?.getBoundingClientRect().bottom - 400) < 1, undefined, { timeout: 3_000 });
        await page.mouse.move(VIEWPORT.width / 2, 390, { steps: 3 });
        assert.equal((await readSheet(page)).dragging, false, 'the pointer no longer moves the sheet');
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        assert.deepEqual(await changes(page), [true]);
      }));
    });
  });
}
