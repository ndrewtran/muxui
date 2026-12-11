import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { browserEngines, launchBrowser, startServer } from './harness.mjs';
import { ENTRY, WAIT, documentHtml, openPopover as openPopoverAt, waitForTabIndex } from './overlay-tab-stop-support.mjs';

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

/**
 * Dispatches an untrusted wheel event, which has no default action, on `selector` and returns whether the component
 * cancelled it. A selector starting `shadow:` is looked up in #shadow-host's shadow root.
 */
const wheelPrevented = (page, selector, init) => page.evaluate(([selector, init]) => {
  const node = selector.startsWith('shadow:') ? document.querySelector('#shadow-host').shadowRoot.querySelector(selector.slice(7)) : document.querySelector(selector);
  return !node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, ...init }));
}, [selector, init]);

/** The surface's scroll range on each axis. */
const surfaceRange = (page) => page.evaluate(() => {
  const surface = document.querySelector('.muxui-popover');
  return { vertical: surface.scrollHeight - surface.clientHeight, horizontal: surface.scrollWidth - surface.clientWidth };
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

    await t.test('a wheel along an axis the content fits is the page\'s, whatever overflows the other way', () => withPage('content=wide-short', async (page) => {
      const range = await surfaceRange(page);
      assert.ok(range.vertical <= 1 && range.horizontal > 1, `the surface fits its height and clips its width: ${JSON.stringify(range)}`);
      assert.equal(await wheelPrevented(page, '.muxui-popover p', { deltaY: 120 }), false, 'a vertical wheel over content that fits vertically');
    }));

    await t.test('at the end of a tall surface, a sideways, Shift or Cmd wheel passes and a plain one stays', () => withPage('content=text', async (page) => {
      await scrollToEnd(page, '.muxui-popover');
      assert.deepEqual({
        sideways: await wheelPrevented(page, '.muxui-popover p', { deltaX: 120 }),
        shift: await wheelPrevented(page, '.muxui-popover p', { deltaY: 120, shiftKey: true }),
        meta: await wheelPrevented(page, '.muxui-popover p', { deltaY: 120, metaKey: true }),
        plain: await wheelPrevented(page, '.muxui-popover p', { deltaY: 120 }),
      }, { sideways: false, shift: false, meta: false, plain: true });
    }));

    // A trackpad swipe moves on both axes; each axis that moved counts.
    await t.test('a mostly sideways swipe drifting down at the end of a tall surface stays', () => withPage('content=text', async (page) => {
      await scrollToEnd(page, '.muxui-popover');
      assert.equal(await wheelPrevented(page, '.muxui-popover p', { deltaX: 120, deltaY: 20 }), true);
    }));

    await t.test('a mostly downward swipe at the end of the surface passes when an inner scroller can take its sideways part', () => withPage('content=wide', async (page) => {
      await page.evaluate(() => {
        const surface = document.querySelector('.muxui-popover');
        surface.scrollTo({ top: surface.scrollHeight, left: surface.scrollWidth, behavior: 'instant' });
      });
      await page.waitForFunction(() => {
        const surface = document.querySelector('.muxui-popover');
        return surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 2 && surface.scrollLeft >= surface.scrollWidth - surface.clientWidth - 2;
      }, undefined, WAIT);
      assert.ok(await page.evaluate(() => {
        const code = document.querySelector('#code');
        return code.scrollWidth - code.clientWidth > 2 && code.scrollLeft === 0;
      }), 'the inner pre can scroll sideways');
      assert.deepEqual({
        diagonal: await wheelPrevented(page, '#code', { deltaX: 20, deltaY: 120 }),
        down: await wheelPrevented(page, '#code', { deltaY: 120 }),
      }, { diagonal: false, down: true });
    }));

    await t.test('a column-reverse scroller resting at its bottom takes a wheel up, and passes none at its top', () => withPage('content=reverse', async (page) => {
      assert.equal(await page.evaluate(() => document.querySelector('.muxui-popover').scrollTop), 0, 'the surface is at its top');
      const up = await wheelPrevented(page, '#reverse p', { deltaY: -120 });
      await page.evaluate(() => {
        const reverse = document.querySelector('#reverse');
        reverse.scrollTo({ top: -reverse.scrollHeight, behavior: 'instant' });
      });
      await page.waitForFunction(() => {
        const reverse = document.querySelector('#reverse');
        return reverse.scrollTop <= -(reverse.scrollHeight - reverse.clientHeight - 2);
      }, undefined, WAIT);
      assert.deepEqual({ up, atTop: await wheelPrevented(page, '#reverse p', { deltaY: -120 }) }, { up: false, atTop: true });
    }));

    await t.test('a scroller inside a shadow root takes a wheel it can', () => withPage('content=shadow', async (page) => {
      await scrollToEnd(page, '.muxui-popover');
      assert.deepEqual({
        scroller: await wheelPrevented(page, 'shadow:#scroller p', { deltaY: 120 }),
        field: await wheelPrevented(page, 'shadow:#field', { deltaY: 120 }),
      }, { scroller: false, field: true });
    }));

    await t.test('the guard follows the mode while open: a modal surface takes none and keeps its stop', () => withPage('content=text', async (page) => {
      await waitForTabIndex(page, '0');
      await scrollToEnd(page, '.muxui-popover');
      const nonModal = await wheelPrevented(page, '.muxui-popover p', { deltaY: 120 });
      await page.evaluate(() => window.setModal(true));
      await page.waitForSelector('.muxui-popover__positioner[data-muxui-modal="true"] > .muxui-popover[tabindex="0"]', WAIT);
      const modal = await wheelPrevented(page, '.muxui-popover p', { deltaY: 120 });
      await page.evaluate(() => window.setModal(false));
      await page.waitForSelector('.muxui-popover__positioner[data-muxui-modal="false"] > .muxui-popover[tabindex="0"]', WAIT);
      await scrollToEnd(page, '.muxui-popover');
      const back = await wheelPrevented(page, '.muxui-popover p', { deltaY: 120 });
      assert.deepEqual({ nonModal, modal, back }, { nonModal: true, modal: false, back: true });
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover stayed open');
    }));

    await t.test('a shadow root\'s scroller that shows slotted content takes a wheel it can', () => withPage('content=slotted', async (page) => {
      await scrollToEnd(page, '.muxui-popover');
      assert.ok(await page.evaluate(() => {
        const scroller = document.querySelector('#slot-host').shadowRoot.querySelector('#slot-scroller');
        return scroller.scrollHeight - scroller.clientHeight > 2 && scroller.scrollTop === 0;
      }), 'the slot scroller can scroll down');
      assert.equal(await wheelPrevented(page, '#slot-host p', { deltaY: 120 }), false);
    }));
  });

  after(async () => {
    await browser?.close();
  });
}
