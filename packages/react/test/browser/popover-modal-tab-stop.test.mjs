import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { contrastRatio } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, startServer } from './harness.mjs';
import { ENTRY, WAIT, documentHtml, openPopover as openPopoverAt, readRingPaint, readSurface } from './overlay-tab-stop-support.mjs';

// A modal Popover takes focus on its surface when it opens. When its content scrolls and holds nothing Tab can reach,
// that surface is also a Tab stop (axe's scrollable-region-focusable) and shows the same inset ring as a non-modal one
// when its focus is visible; otherwise its mount focus stays ringless. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

let server;
before(async () => {
  server = await startServer({ entries: [ENTRY], pages: { '/tab-stop.html': documentHtml } });
});
after(async () => {
  await server?.close();
});

const openPopover = (page, query) => openPopoverAt(page, server.url, `modal=true&${query}`);

for (const engine of browserEngines()) {
  let browser;
  const withPage = async (body) => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 300 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  test(`a scrolling text-only modal Popover's surface is a Tab stop with a ring in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('opened from the keyboard, the focused surface is a Tab stop with the inset ring, and Tab keeps it', () => withPage(async (page) => {
      await openPopover(page, 'content=text');
      const surface = await readSurface(page);
      assert.deepEqual({ tabIndex: surface.tabIndex, focused: surface.focused, focusVisible: surface.focusVisible, overflows: surface.overflows },
        { tabIndex: '0', focused: true, focusVisible: true, overflows: true });
      assert.deepEqual(surface.outline, { style: 'solid', width: '2px', offset: '-4px', color: surface.text });
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('muxui-popover')), true, 'Tab stays on the surface');
    }));

    await t.test('the ring reaches 3:1 against the surface on a light and a dark page', async () => {
      for (const scheme of ['light', 'dark']) {
        await withPage(async (page) => {
          await openPopover(page, `content=text&scheme=${scheme}`);
          const paint = await readRingPaint(page);
          const ratio = contrastRatio(paint.ring, paint.surface);
          assert.equal(paint.style, 'solid', `${scheme} page`);
          assert.ok(ratio >= 3, `${scheme} page: the ring is ${ratio.toFixed(2)}:1 against the surface`);
        });
      }
    });

    await t.test('opened by a pointer press, the surface takes focus with no ring', () => withPage(async (page) => {
      await page.goto(`${server.url}/tab-stop.html?modal=true&content=text`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
      await awaitFontsAndFrames(page);
      await page.click('#trigger');
      await page.waitForFunction(() => document.activeElement?.classList.contains('muxui-popover'), undefined, WAIT);
      const surface = await readSurface(page);
      assert.deepEqual({ tabIndex: surface.tabIndex, focusVisible: surface.focusVisible, style: surface.outline.style }, { tabIndex: '0', focusVisible: false, style: 'none' });
    }));

    await t.test('content with a link keeps the surface out of the Tab order and its mount focus ringless', () => withPage(async (page) => {
      await openPopover(page, 'content=link');
      const surface = await readSurface(page);
      assert.deepEqual({ tabIndex: surface.tabIndex, focused: surface.focused, overflows: surface.overflows, style: surface.outline.style },
        { tabIndex: '-1', focused: true, overflows: true, style: 'none' });
    }));
  });

  after(async () => {
    await browser?.close();
  });
}
