import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserEngines } from './harness.mjs';
import { orderRunTest, withPage } from './toast-support.mjs';

// Toast's queue and region, in every engine MUXUI_BROWSER_ENGINES names: a survivor keeps its element and ring while
// another toast leaves and one arrives; with one toast visible, toasts keep their order through adds, removals, overflow
// and exits; and F6 reaches the region whenever a toast shows. The same run with three visible is in
// toast-queue-overflow.test.mjs; the look, the ring and its pauses are in toast-status.test.mjs.

for (const engine of browserEngines()) {
  test(`a toast leaving while another arrives keeps a surviving toast in place, and its ring running, in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      // Newest first: Third, Second, First. Third and First leave together while Fourth arrives; Second survives.
      await tab.evaluate(() => {
        window.keys = Object.fromEntries(['First', 'Second', 'Third'].map((message) => [message, window.toast.add(message, { duration: 600_000 })]));
      });
      await tab.waitForFunction(() => document.querySelectorAll('.muxui-toast:not([data-muxui-toast-paused])').length === 3);
      const survivor = () => [...document.querySelectorAll('.muxui-toast')].find((node) => node.textContent.includes('Second'));
      await tab.waitForFunction((find) => Number(new Function(`return (${find})`)()().querySelector('.muxui-toast__time-arc').getAnimations()[0].currentTime) > 300, survivor.toString());
      const result = await tab.evaluate(async (find) => {
        const node = new Function(`return (${find})`)()();
        const [animation] = node.querySelector('.muxui-toast__time-arc').getAnimations();
        let moved = false;
        new MutationObserver((records) => {
          if (records.some((record) => [...record.removedNodes].some((removed) => removed === node || removed.contains(node)))) moved = true;
        }).observe(document.body, { childList: true, subtree: true });
        const before = Number(animation.currentTime);
        window.toast.remove(window.keys.Third);
        window.toast.remove(window.keys.First);
        window.toast.add('Fourth', { duration: 600_000 });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const [now] = node.querySelector('.muxui-toast__time-arc').getAnimations();
        return {
          before,
          after: Number(now.currentTime),
          same: now === animation,
          moved,
          order: [...document.querySelectorAll('.muxui-toast')].map((each) => `${each.querySelector('.muxui-toast__message').textContent}${each.hasAttribute('data-muxui-toast-exiting') ? ' leaving' : ''}`),
        };
      }, survivor.toString());
      assert.equal(result.moved, false, 'the surviving toast is not moved');
      assert.equal(result.same, true, 'its ring keeps the same animation');
      assert.ok(result.after >= result.before, `its ring goes on: ${result.before} then ${result.after}`);
      assert.deepEqual(result.order, ['Fourth', 'Third leaving', 'Second', 'First leaving']);
    });
  });

  test(`F6 moves focus to the toast region whenever a toast shows, also after the list empties and fills again in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      for (const round of ['first', 'second']) {
        await tab.locator('#outside').focus();
        const key = await tab.evaluate((message) => window.toast.add(message, { duration: 0 }), round);
        await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'));
        assert.equal(await tab.evaluate(() => document.querySelector('.muxui-toast__region').getAttribute('aria-label')), 'Notifications', `${round}: the region is named while it shows a toast`);
        await tab.keyboard.press('F6');
        await tab.waitForFunction(() => document.activeElement?.closest('.muxui-toast__region'));
        // Empty the list: the region and its landmark go with the last toast, and while it leaves it keeps its name.
        await tab.locator('#outside').focus();
        await tab.evaluate((key) => window.toast.remove(key), key);
        const leaving = await tab.evaluate(() => document.querySelector('.muxui-toast__region')?.getAttribute('aria-label') ?? null);
        assert.ok(leaving === null || leaving === 'Notifications', `${round}: a region with a node keeps its name (${leaving})`);
        await tab.waitForFunction(() => !document.querySelector('.muxui-toast') && !document.querySelector('.muxui-toast__region'));
      }
    });
  });

  test(`F6 still reaches the region after the last toast leaves while the region has focus, or while it exits, in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      const reachByF6 = async (label) => {
        await tab.locator('#outside').focus();
        const key = await tab.evaluate((message) => window.toast.add(message, { duration: 0 }), label);
        await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'));
        await tab.keyboard.press('F6');
        await tab.waitForFunction(() => document.activeElement?.closest('.muxui-toast__region'), undefined, { timeout: 5_000 });
        return key;
      };
      // A: focus is in the region when the app removes the last toast.
      const first = await reachByF6('A');
      await tab.evaluate((key) => window.toast.remove(key), first);
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      // B: F6 lands while the last toast is leaving.
      await tab.locator('#outside').focus();
      const second = await tab.evaluate(() => window.toast.add('B', { duration: 0 }));
      await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'));
      await tab.evaluate((key) => window.toast.remove(key), second);
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-exiting]'));
      await tab.keyboard.press('F6');
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      // After both, a new toast is reached by F6 again.
      await reachByF6('After');
    });
  });

  orderRunTest(engine, 1);
}
