import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A page scroll leaves a preview card open while keyboard focus is in it: the card moves with the page, and moving
// focus to a control under a sticky header makes the browser scroll the page itself. Escape and focus leaving still
// close the card, as do a page scroll without keyboard focus in it and a scroller that holds its trigger but not the
// card. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const CLOSE_DELAY = 200;
const HEADER = 120;

// The trigger sits low in the window, in a scroller of its own, so the card flips above it and its first control starts
// under the sticky header. window.changes has each open change, and window.scrolls counts the page's scroll events.
const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  window.changes = [];
  window.scrolls = 0;
  document.addEventListener('scroll', () => { window.scrolls += 1; });
  function App() {
    React.useEffect(() => { document.documentElement.dataset.ready = 'true'; }, []);
    return h('main', { style: { height: 2400 } },
      h('header', { style: { position: 'sticky', top: 0, height: ${HEADER}, zIndex: 1, background: 'Canvas' } }, 'Header'),
      h('div', { id: 'scroller', style: { position: 'absolute', top: 1000, left: 40, width: 400, height: 80, overflow: 'auto' } },
        h('div', { style: { height: 400, paddingTop: 20 } },
          h('button', { id: 'before', type: 'button', tabIndex: 0 }, 'Before'),
          h(PreviewTrigger, { 'aria-label': 'Report', delay: 50, closeDelay: ${CLOSE_DELAY}, placement: 'bottom-start', onOpenChange: (open) => window.changes.push(open),
            trigger: h('a', { id: 'trigger', href: '#report' }, 'Report') },
            h('div', { style: { width: 240, height: 340 } },
              h('button', { id: 'inside', type: 'button', tabIndex: 0 }, 'Follow'))),
          h('button', { id: 'after', type: 'button', tabIndex: 0 }, 'After'))));
  }
  createRoot(document.getElementById('root')).render(h(App));`;

const WAIT = { polling: 50, timeout: 4000 };

let server;
before(async () => {
  server = await startServer({
    entries: ['src/overlays.ts'],
    modules: { '/entry.mjs': entry },
    pages: { '/preview.html': () => pageShell({ head: `<style>html { scroll-padding-block: ${HEADER}px 0; } body { margin: 0; }</style>`, body: '<div id="root"></div>', entry: '/entry.mjs' }) },
  });
});
after(async () => {
  await server?.close();
});

const waitForFocus = (page, id) => page.waitForFunction((id) => document.activeElement?.id === id, id, WAIT);
const waitForClosed = (page) => page.waitForFunction(() => window.changes.at(-1) === false && !document.querySelector('.muxui-preview-trigger'), undefined, WAIT);

async function waitForOpenCard(page) {
  await page.waitForFunction(() => {
    const card = document.querySelector('.muxui-preview-trigger');
    return card && getComputedStyle(card).opacity === '1' && card.getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running');
  }, undefined, WAIT);
}

/** Scrolls the page by `top` and waits for its scroll event. */
async function scrollPage(page, top) {
  const scrolls = await page.evaluate((top) => {
    const { scrolls } = window;
    window.scrollBy(0, top);
    return scrolls;
  }, top);
  await page.waitForFunction((scrolls) => window.scrolls > scrolls, scrolls, WAIT);
}

/** Asserts that the card outlasts its close delay, by a wide margin, with focus still on `id`. */
async function assertStaysOpen(page, id, when) {
  await page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), CLOSE_DELAY + 300);
  assert.deepEqual(await page.evaluate(() => ({
    open: document.querySelector('.muxui-preview-trigger') !== null,
    changes: window.changes,
    focus: document.activeElement?.id,
  })), { open: true, changes: [true], focus: id }, when);
}

for (const engine of browserEngines()) {
  // WebKit on macOS moves focus to links and buttons only with Option+Tab.
  const tab = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';

  test(`a preview card and a scroll in ${engine}`, { timeout: 60_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    t.after(() => browser.close());
    const withPage = (body) => async () => {
      const context = await browser.newContext({ viewport: { width: 800, height: 500 } });
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(`${server.url}/preview.html`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
        await awaitFontsAndFrames(page);
        await scrollPage(page, 580);
        await body(page);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    };

    /** Opens the card from the keyboard and tabs to its first control, which scrolls the page to clear the sticky header. */
    const tabIntoCard = async (page) => {
      await page.evaluate(() => document.querySelector('#before').focus({ preventScroll: true }));
      await page.keyboard.press(tab);
      await waitForFocus(page, 'trigger');
      await waitForOpenCard(page);
      const { bottom, scrolls } = await page.evaluate(() => ({ bottom: document.querySelector('#inside').getBoundingClientRect().bottom, scrolls: window.scrolls }));
      assert.ok(bottom < HEADER, `the control starts under the header (its bottom is at ${bottom})`);
      await page.keyboard.press(tab);
      await waitForFocus(page, 'inside');
      await page.waitForFunction((scrolls) => window.scrolls > scrolls, scrolls, WAIT);
    };

    await t.test('focus moving to a control under the header scrolls the page and keeps the card, which Escape then closes', withPage(async (page) => {
      await tabIntoCard(page);
      await assertStaysOpen(page, 'inside', 'after the focus scroll');
      await scrollPage(page, -30);
      await assertStaysOpen(page, 'inside', 'after another page scroll');
      await page.keyboard.press('Escape');
      await waitForClosed(page);
      await waitForFocus(page, 'trigger');
    }));

    await t.test('tabbing out of the card after a page scroll closes it', withPage(async (page) => {
      await tabIntoCard(page);
      await assertStaysOpen(page, 'inside', 'after the focus scroll');
      await page.keyboard.press(tab);
      await waitForClosed(page);
    }));

    await t.test('a scroll in a scroller that holds the trigger but not the card closes it', withPage(async (page) => {
      await tabIntoCard(page);
      await assertStaysOpen(page, 'inside', 'before the scroller moves');
      await page.evaluate(() => document.querySelector('#scroller').scrollBy(0, 10));
      await waitForClosed(page);
    }));

    await t.test('a page scroll closes a card opened by hover, with focus on the page or put in the card by a pointer', withPage(async (page) => {
      const hover = async () => {
        await page.mouse.move(700, 480);
        await page.locator('#trigger').hover();
        await waitForOpenCard(page);
      };
      await hover();
      await scrollPage(page, 100);
      await waitForClosed(page);
      await scrollPage(page, -100);
      await hover();
      await page.locator('#inside').click();
      assert.equal(await page.evaluate(() => document.querySelector('.muxui-preview-trigger').contains(document.activeElement)), true, 'the click moved focus into the card');
      await scrollPage(page, -30);
      await waitForClosed(page);
    }));
  });
}
