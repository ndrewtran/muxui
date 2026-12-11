import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { browserEngines, launchBrowser, startServer } from './harness.mjs';
import { ENTRY, WAIT, documentHtml, openPopover as openPopoverAt, readKeys, recordKeys, waitForSurfaceAt, waitForTabIndex } from './overlay-tab-stop-support.mjs';

// A scroll key that would carry past either end of a scrolling non-modal Popover stays in it, whether the surface or a
// control inside it has focus, and Arrow Left and Right do the same on a surface whose content overflows sideways. A key the
// focused control uses itself, or that an inner scroller can still take, passes. Firefox scrolls the page with such a
// key, which closes the Popover. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

let server;
before(async () => {
  server = await startServer({ entries: [ENTRY], pages: { '/tab-stop.html': documentHtml } });
});
after(async () => {
  await server?.close();
});

const openPopover = (page, query, pageScroll) => openPopoverAt(page, server.url, query, pageScroll);

/** Scrolls `selector` to `top` ('start', 'end' or pixels) at once and waits until it rests there. */
async function scrollTo(page, selector, top) {
  await page.evaluate(([selector, top]) => {
    const element = document.querySelector(selector);
    element.scrollTo({ top: top === 'start' ? 0 : top === 'end' ? element.scrollHeight : top, behavior: 'instant' });
  }, [selector, top]);
  await page.waitForFunction(([selector, top]) => {
    const element = document.querySelector(selector);
    const end = element.scrollHeight - element.clientHeight;
    return top === 'start' ? element.scrollTop === 0 : top === 'end' ? element.scrollTop >= end - 2 : Math.abs(element.scrollTop - top) < 1;
  }, [selector, top], WAIT);
}

/**
 * Marks a scroll running in the surface or anything in it, from each scroll event that moves its target until scrollend,
 * as window.surfaceScrolling. Linux Chromium can fire one more scroll event after scrollend at the offset scrollend
 * reported (observed on an inner scroller after a key scroll), so a scroll event that has not moved its target is ignored.
 */
function trackScrolling(page) {
  return page.evaluate(() => {
    const surface = document.querySelector('.muxui-popover');
    const offsets = new WeakMap();
    const moved = (target) => {
      const last = offsets.get(target);
      offsets.set(target, { left: target.scrollLeft, top: target.scrollTop });
      return last?.left !== target.scrollLeft || last?.top !== target.scrollTop;
    };
    window.surfaceScrolling = false;
    surface.addEventListener('scroll', (event) => { if (moved(event.target)) window.surfaceScrolling = true; }, true);
    surface.addEventListener('scrollend', (event) => {
      moved(event.target);
      window.surfaceScrolling = false;
    }, true);
  });
}

const settled = (page) => page.waitForFunction(() => !window.surfaceScrolling, undefined, WAIT);

/**
 * Dispatches an untrusted keydown, which has no default action, on `selector` and returns whether the component cancelled
 * it. A selector starting `shadow:` is looked up in #shadow-host's shadow root.
 */
const keyPrevented = (page, selector, init) => page.evaluate(([selector, init]) => {
  const node = selector.startsWith('shadow:') ? document.querySelector('#shadow-host').shadowRoot.querySelector(selector.slice(7)) : document.querySelector(selector);
  return !node.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, ...init }));
}, [selector, init]);

const pageScroll = (page) => page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
const expanded = (page) => page.locator('#trigger').getAttribute('aria-expanded');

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

  test(`a scroll key at either end of a non-modal Popover with a control focused inside stays in it in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('scroll keys on a button at the bottom stay in the surface, and Space still presses it', () => withPage(async (page) => {
      await openPopover(page, 'content=button');
      await page.evaluate(() => document.querySelector('#inside').focus());
      await trackScrolling(page);
      await scrollTo(page, '.muxui-popover', 'end');
      await recordKeys(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('PageDown');
      await page.keyboard.press('End');
      await page.keyboard.press('Space');
      // Home scrolls the surface back, which orders the read after anything the presses at the end chained to the page.
      await page.keyboard.press('Home');
      await waitForSurfaceAt(page, 'start');
      assert.deepEqual(await pageScroll(page), { x: 0, y: 0 }, 'the page did not scroll');
      assert.equal(await expanded(page), 'true', 'the Popover is still open');
      assert.equal(await page.evaluate(() => window.presses), 1, 'Space pressed the button');
      assert.deepEqual(await readKeys(page), [
        { key: 'ArrowDown', target: 'inside', prevented: true },
        { key: 'PageDown', target: 'inside', prevented: true },
        { key: 'End', target: 'inside', prevented: true },
        { key: 'Space', target: 'inside', prevented: false },
        { key: 'Home', target: 'inside', prevented: false },
      ]);
    }));

    await t.test('scroll keys on a button at the top stay in the surface', () => withPage(async (page) => {
      await openPopover(page, 'content=button', 400);
      await page.evaluate(() => document.querySelector('#inside').focus({ preventScroll: true }));
      await trackScrolling(page);
      await scrollTo(page, '.muxui-popover', 'start');
      await recordKeys(page);
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('PageUp');
      await page.keyboard.press('Home');
      await page.keyboard.press('End');
      await waitForSurfaceAt(page, 'end');
      assert.deepEqual(await pageScroll(page), { x: 0, y: 400 }, 'the page did not scroll');
      assert.equal(await expanded(page), 'true', 'the Popover is still open');
      assert.deepEqual(await readKeys(page), [
        { key: 'ArrowUp', target: 'inside', prevented: true },
        { key: 'PageUp', target: 'inside', prevented: true },
        { key: 'Home', target: 'inside', prevented: true },
        { key: 'End', target: 'inside', prevented: false },
      ]);
    }));

    await t.test('an inner scroller keeps a key it can still take, and passes none at its end', () => withPage(async (page) => {
      await openPopover(page, 'content=inner');
      await waitForTabIndex(page, '-1');
      await page.evaluate(() => document.querySelector('#inner').focus());
      await trackScrolling(page);
      await scrollTo(page, '.muxui-popover', 'end');
      await recordKeys(page);
      // The inner region starts at its top, so Arrow Down scrolls it and is not the surface's to stop.
      await page.keyboard.press('ArrowDown');
      // WebKit's keyboard scrolling leaves a focused inner scroller alone (observed), so there the key only has to pass.
      if (engine !== 'webkit') await page.waitForFunction(() => document.querySelector('#inner').scrollTop > 0, undefined, WAIT);
      // Chromium drops a key pressed while a keyboard scroll is still animating.
      await settled(page);
      await scrollTo(page, '#inner', 'end');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Home');
      if (engine !== 'webkit') await page.waitForFunction(() => document.querySelector('#inner').scrollTop === 0, undefined, WAIT);
      await settled(page);
      assert.deepEqual(await pageScroll(page), { x: 0, y: 0 }, 'the page did not scroll');
      assert.equal(await expanded(page), 'true', 'the Popover is still open');
      assert.deepEqual(await readKeys(page), [
        { key: 'ArrowDown', target: 'inner', prevented: false },
        { key: 'ArrowDown', target: 'inner', prevented: true },
        { key: 'Home', target: 'inner', prevented: false },
      ]);
    }));

    await t.test('Shift with a key other than Space passes at the end, and Shift+Space at the top stays', () => withPage(async (page) => {
      await openPopover(page, 'content=button');
      await scrollTo(page, '.muxui-popover', 'end');
      const atEnd = {
        arrow: await keyPrevented(page, '#inside', { key: 'ArrowDown', shiftKey: true }),
        end: await keyPrevented(page, '#inside', { key: 'End', shiftKey: true }),
        pageDown: await keyPrevented(page, '#inside', { key: 'PageDown', shiftKey: true }),
      };
      await scrollTo(page, '.muxui-popover', 'start');
      const space = await keyPrevented(page, '.muxui-popover', { key: ' ', shiftKey: true });
      assert.deepEqual({ ...atEnd, space }, { arrow: false, end: false, pageDown: false, space: true });
    }));

    await t.test('a field and a scroller inside a shadow root keep the keys they use', () => withPage(async (page) => {
      await openPopover(page, 'content=shadow');
      await scrollTo(page, '.muxui-popover', 'end');
      assert.deepEqual({
        fieldSpace: await keyPrevented(page, 'shadow:#field', { key: ' ' }),
        fieldArrow: await keyPrevented(page, 'shadow:#field', { key: 'ArrowDown' }),
        scroller: await keyPrevented(page, 'shadow:#scroller', { key: 'ArrowDown' }),
        host: await keyPrevented(page, '#shadow-host', { key: 'ArrowDown' }),
      }, { fieldSpace: false, fieldArrow: false, scroller: false, host: true });
    }));
  });

  test(`Arrow Left and Right on a non-modal Popover whose content overflows sideways stay in it in ${engine}`, { timeout: 60_000 }, async (t) => {
    for (const dir of ['ltr', 'rtl']) {
      await t.test(`${dir}: the clipping surface and an inner scroller at its end keep the keys from the page`, () => withPage(async (page) => {
        await openPopover(page, `content=wide&dir=${dir}`);
        const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
        const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
        // The surface clips what is too wide for it, so neither key can scroll it; both would reach the page.
        await page.evaluate(() => document.querySelector('.muxui-popover').focus());
        await trackScrolling(page);
        await recordKeys(page);
        await page.keyboard.press(back);
        await page.keyboard.press(forward);
        // The inner line scrolls sideways: the key forward scrolls it from its start, and is the surface's to stop only
        // at its end.
        await page.evaluate(() => document.querySelector('#code').focus({ preventScroll: true }));
        await page.keyboard.press(forward);
        if (engine !== 'webkit') await page.waitForFunction(() => document.querySelector('#code').scrollLeft !== 0, undefined, WAIT);
        await settled(page);
        await page.evaluate(() => {
          const code = document.querySelector('#code');
          const range = code.scrollWidth - code.clientWidth;
          code.scrollTo({ left: getComputedStyle(code).direction === 'rtl' ? -range : range, behavior: 'instant' });
        });
        await page.keyboard.press(forward);
        // The key back scrolls the line again, which orders the read after anything the press at the end chained.
        await page.keyboard.press(back);
        await page.waitForFunction((webkit) => {
          const code = document.querySelector('#code');
          return !code || ((webkit || Math.abs(code.scrollLeft) < code.scrollWidth - code.clientWidth - 2) && !window.surfaceScrolling);
        }, engine === 'webkit', WAIT);
        assert.deepEqual(await pageScroll(page), { x: 0, y: 0 }, 'the page did not scroll');
        assert.equal(await expanded(page), 'true', 'the Popover is still open');
        assert.deepEqual(await readKeys(page), [
          { key: back, target: 'surface', prevented: true },
          { key: forward, target: 'surface', prevented: true },
          { key: forward, target: 'code', prevented: false },
          { key: forward, target: 'code', prevented: true },
          { key: back, target: 'code', prevented: false },
        ]);
      }));
    }
  });

  after(async () => {
    await browser?.close();
  });
}
