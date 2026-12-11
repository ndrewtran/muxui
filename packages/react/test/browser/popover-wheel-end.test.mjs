import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { browserEngines, launchBrowser, startServer } from './harness.mjs';
import { ENTRY, WAIT, documentHtml, openPopover as openPopoverAt } from './overlay-tab-stop-support.mjs';

// A wheel gesture that starts at the end of a scrolling non-modal Popover stays in it. Firefox passes such a gesture to
// the page despite overscroll containment, and React Aria then closes the Popover. A wheel the surface or a scroller
// inside it can still take, and a zoom gesture, pass. Runs in every engine named by MUXUI_BROWSER_ENGINES (see
// harness.mjs).

let server;
before(async () => {
  server = await startServer({ entries: [ENTRY], pages: { '/tab-stop.html': documentHtml } });
});
after(async () => {
  await server?.close();
});

/** Scrolls `selector` to its end at once and waits until it rests there. */
async function scrollToEnd(page, selector) {
  await page.evaluate((selector) => {
    const element = document.querySelector(selector);
    element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
  }, selector);
  await page.waitForFunction((selector) => {
    const element = document.querySelector(selector);
    return element.scrollTop >= element.scrollHeight - element.clientHeight - 2;
  }, selector, WAIT);
}

/** Records each wheel event as it reaches the window: where it went down (the inner region or the rest of the surface) and defaultPrevented. */
const recordWheels = (page) => page.evaluate(() => {
  window.wheels = [];
  window.addEventListener('wheel', (event) => {
    window.wheels.push({ target: event.target.closest('#inner') ? 'inner' : 'surface', ctrl: event.ctrlKey, prevented: event.defaultPrevented });
  }, { passive: true });
});

/** Waits two frames, by which a scroll chained to the page has started. */
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

for (const engine of browserEngines()) {
  let browser;
  const withPage = async (query, body) => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 300 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await openPopoverAt(page, server.url, query);
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  test(`a wheel that starts at the end of a non-modal Popover stays in it in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('a new gesture at the end leaves the page and the Popover in place, and a wheel back scrolls the surface', () => withPage('content=text', async (page) => {
      await scrollToEnd(page, '.muxui-popover');
      const box = await page.locator('.muxui-popover').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await recordWheels(page);
      await page.mouse.wheel(0, 120);
      await page.waitForFunction(() => window.wheels.length === 1, undefined, WAIT);
      await frames(page);
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page did not scroll');
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open');
      await page.mouse.wheel(0, -120);
      await page.waitForFunction(() => {
        const surface = document.querySelector('.muxui-popover');
        return surface.scrollTop < surface.scrollHeight - surface.clientHeight - 2;
      }, undefined, WAIT);
      assert.deepEqual(await page.evaluate(() => window.wheels), [
        { target: 'surface', ctrl: false, prevented: true },
        { target: 'surface', ctrl: false, prevented: false },
      ]);
    }));

    await t.test('an inner scroller takes a wheel it can, and a zoom gesture passes', () => withPage('content=inner', async (page) => {
      await scrollToEnd(page, '.muxui-popover');
      await recordWheels(page);
      // Untrusted events have no default action, so these show only what the component cancels.
      await page.evaluate(() => {
        const inner = document.querySelector('#inner');
        const wheel = (init) => inner.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true, ...init }));
        wheel({});
        inner.scrollTo({ top: inner.scrollHeight, behavior: 'instant' });
        wheel({});
        wheel({ ctrlKey: true });
      });
      assert.deepEqual(await page.evaluate(() => window.wheels), [
        { target: 'inner', ctrl: false, prevented: false },
        { target: 'inner', ctrl: false, prevented: true },
        { target: 'inner', ctrl: true, prevented: false },
      ]);
    }));
  });

  after(async () => {
    await browser?.close();
  });
}
