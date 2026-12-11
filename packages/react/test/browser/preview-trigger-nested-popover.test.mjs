import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A non-modal Popover opened from inside a preview card keeps the card open while the mouse is over it, though focus
// stays on its opener in the card and the Popover sits outside the card's safe area. Once the mouse leaves for the page,
// the card closes after its closeDelay, counted from then. Escape closes the Popover first and then the card, and a
// touch over the Popover holds nothing. Timing is read from page-time marks. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

const CLOSE_DELAY = 500;
// A timer never fires early, but clocks are coarse; LATE allows for a busy runner after the delay. A held card never
// closes, so the bound on a close that comes is loose: it fails only a card held well past its delay, not a slow runner.
const EARLY = 20;
const LATE = 250;
const HELD = 2000;

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Popover, PreviewTrigger } from '/src/overlays.ts';
  import { Button } from '/src/button.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.changes = [];
  window.marks = [];
  const mark = (label) => window.marks.push([label, performance.now()]);
  // Marks the mouse reaching the Popover's text or the page, in capture so the mark precedes React's handling.
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const place = event.target.closest?.('#notes-text') ? 'notes' : event.target.closest?.('#page') ? 'page' : null;
    if (place) mark('over ' + place);
  }, true);
  function App() {
    const [open, setOpen] = React.useState(false);
    React.useEffect(() => {
      window.setOpen = setOpen;
      document.documentElement.dataset.ready = 'true';
    }, []);
    const onOpenChange = (next) => {
      window.changes.push('card ' + next);
      mark('card ' + next);
      if (params.has('controlled')) setOpen(next);
    };
    return h('div', { id: 'page', style: { position: 'absolute', inset: 0 } },
      h('div', { style: { position: 'absolute', left: 40, top: 40 } },
        h(PreviewTrigger, { 'aria-label': 'Team', className: 'team-card', delay: 50, closeDelay: ${CLOSE_DELAY}, placement: 'bottom-start',
          ...(params.has('controlled') ? { open } : {}), onOpenChange, trigger: h('a', { id: 'team-link', href: '#team' }, 'Team') },
          h('p', { style: { margin: 0, width: 160 } }, 'Team members'),
          h(Popover, { 'aria-label': 'Notes', modal: false, placement: 'end', offset: 120, onOpenChange: (next) => mark('notes ' + next),
            trigger: h(Button, { id: 'notes-opener' }, 'Notes') },
            h('p', { id: 'notes-text', style: { margin: 0, width: 200, height: 120 } }, 'Shared notes for the team')))));
  }
  createRoot(document.getElementById('root')).render(h(App));`;

const WAIT = { polling: 50, timeout: 4000 };

let server;
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], modules: { '/entry.mjs': entry }, pages: { '/nested.html': () => pageShell({ body: '<div id="root"></div>', entry: '/entry.mjs' }) } });
});
after(async () => {
  await server?.close();
});

const centre = async (page, selector) => {
  const box = await page.locator(selector).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const markAt = (page, label) => page.evaluate((label) => window.marks.findLast(([name]) => name === label)?.[1], label);
const cardOpen = (page) => page.evaluate(() => document.querySelector('.team-card') !== null);
const notesOpen = (page) => page.evaluate(() => document.querySelector('#notes-text') !== null);
/** Waits `ms` in page time. */
const pause = (page, ms) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);

/**
 * Opens the card by hovering its trigger, opens the Popover from the card with a click, and moves the mouse onto the
 * Popover's text, beyond the card, where it rests for two close delays.
 */
async function holdOverPopover(page) {
  const link = await centre(page, '#team-link');
  await page.mouse.move(link.x, link.y, { steps: 2 });
  await page.waitForFunction(() => window.changes.includes('card true'), undefined, WAIT);
  await page.locator('#notes-opener').click();
  await page.waitForSelector('#notes-text', WAIT);
  const text = await centre(page, '#notes-text');
  await page.mouse.move(text.x, text.y, { steps: 4 });
  await page.waitForFunction(() => window.marks.some(([name]) => name === 'over notes'), undefined, WAIT);
  await pause(page, CLOSE_DELAY * 2);
}

for (const engine of browserEngines()) {
  let browser;
  const withPage = (query, body) => async () => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${server.url}/nested.html${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
      await awaitFontsAndFrames(page);
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  test(`a non-modal Popover opened from a preview card holds the card while the mouse is over it in ${engine}`, { timeout: 90_000 }, async (t) => {
    await t.test('the card stays open under the mouse, and closes its closeDelay after the mouse leaves for the page', withPage('', async (page) => {
      await holdOverPopover(page);
      assert.deepEqual({ card: await cardOpen(page), notes: await notesOpen(page) }, { card: true, notes: true }, `${await page.evaluate(() => window.changes)}`);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'notes-opener', 'focus stayed on the opener in the card');
      await page.mouse.move(900, 560, { steps: 4 });
      await page.waitForFunction(() => window.changes.includes('card false'), undefined, WAIT);
      const waited = (await markAt(page, 'card false')) - (await markAt(page, 'over page'));
      assert.ok(waited >= CLOSE_DELAY - EARLY && waited <= CLOSE_DELAY + HELD, `the card closed ${Math.round(waited)}ms after the mouse left, not about ${CLOSE_DELAY}ms`);
    }));

    await t.test('Escape closes the Popover and leaves the card, and a second Escape closes the card', withPage('', async (page) => {
      await holdOverPopover(page);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('#notes-text'), undefined, WAIT);
      await pause(page, CLOSE_DELAY + 200);
      assert.equal(await cardOpen(page), true, 'the first Escape left the card open');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.changes.includes('card false'), undefined, WAIT);
    }));

    await t.test('a controlled card closed and reopened while held stays open', withPage('?controlled', async (page) => {
      await holdOverPopover(page);
      await page.evaluate(() => window.setOpen(false));
      await page.waitForFunction(() => !document.querySelector('.team-card'), undefined, WAIT);
      await page.evaluate(() => window.setOpen(true));
      await page.waitForSelector('.team-card', WAIT);
      await pause(page, CLOSE_DELAY + 700);
      assert.equal(await cardOpen(page), true, `${await page.evaluate(() => window.changes)}`);
      assert.deepEqual(await page.evaluate(() => window.changes), ['card true']);
    }));

    // Touch leaves a sticky hover behind in WebKit; a touch over the Popover is not the mouse resting on it. The mouse
    // case shows the same steps hold the card when the pointer is a mouse.
    for (const pointerType of ['touch', 'mouse']) {
      await t.test(`a ${pointerType} pointer arriving over the Popover after the mouse left ${pointerType === 'touch' ? 'does not hold' : 'holds'} the card`, withPage('', async (page) => {
        await holdOverPopover(page);
        await page.mouse.move(900, 560, { steps: 4 });
        await page.evaluate((pointerType) => {
          const text = document.querySelector('#notes-text');
          text.dispatchEvent(new PointerEvent('pointerover', { pointerType, bubbles: true, composed: true }));
        }, pointerType);
        await pause(page, CLOSE_DELAY + LATE);
        assert.deepEqual(await page.evaluate(() => window.changes), pointerType === 'mouse' ? ['card true'] : ['card true', 'card false']);
      }));
    }
  });

  after(async () => {
    await browser?.close();
  });
}
