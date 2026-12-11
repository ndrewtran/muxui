import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// When a preview card's hold on its close lets go, and what does not count as letting go. A card held by the mouse
// resting on a non-modal Popover opened from it closes after its closeDelay once that pointer leaves the window, or once
// the Popover is removed from under it; another pointer moving elsewhere, or the mouse moving into a frame in the Popover,
// does not release it. A controlled card closed and reopened through its props starts afresh, and an open a consumer applies
// late does not close the preview that opened after it, but the next preview to open closes it. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const CLOSE_DELAY = 400;
// How long the late consumer takes to apply an open state it is told.
const DEFER = 400;

const entry = `import React from 'react';
  import { flushSync } from 'react-dom';
  import { createRoot } from 'react-dom/client';
  import { Popover, PreviewTrigger } from '/src/overlays.ts';
  import { Button } from '/src/button.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.changes = [];
  // The id of the mouse, read from the first event it sends.
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'mouse' && event.isTrusted) window.mouseId ??= event.pointerId;
  }, true);
  function App() {
    const [open, setOpen] = React.useState(false);
    const [late, setLate] = React.useState(false);
    const [notes, setNotes] = React.useState(false);
    React.useEffect(() => {
      window.closeNotes = () => setNotes(false);
      window.closeAndReopen = () => {
        flushSync(() => setOpen(false));
        flushSync(() => setOpen(true));
      };
      document.documentElement.dataset.ready = 'true';
    }, []);
    const change = (name) => (next) => {
      window.changes.push(name + ' ' + next + (document.querySelector('.late-card') ? ' (late open)' : ''));
      if (name === 'team' && params.has('controlled')) setOpen(next);
      // ?closes-at-once: the late consumer applies a close at once, so a close told before its late open is lost.
      if (name === 'late') {
        if (next || !params.has('closes-at-once')) setTimeout(() => setLate(next), ${DEFER});
        else setLate(false);
      }
    };
    return h('div', { id: 'page', style: { position: 'absolute', inset: 0 } },
      h('div', { style: { position: 'absolute', left: 40, top: 40 } },
        h(PreviewTrigger, { 'aria-label': 'Team', className: 'team-card', delay: 50, closeDelay: ${CLOSE_DELAY}, placement: 'bottom-start',
          ...(params.has('controlled') ? { open } : {}), onOpenChange: change('team'), trigger: h('a', { id: 'team-link', href: '#team' }, 'Team') },
          h('p', { style: { margin: 0, width: 160 } }, 'Team members'),
          h(Popover, { 'aria-label': 'Notes', modal: false, placement: 'end', offset: 120, open: notes, onOpenChange: setNotes, trigger: h(Button, { id: 'notes-opener' }, 'Notes') },
            h('p', { id: 'notes-text', style: { margin: 0, width: 200, height: 120 } }, 'Shared notes'),
            h('iframe', { id: 'frame', title: 'Frame', srcDoc: '<p>Framed</p>', style: { display: 'block', width: 200, height: 80 } })))),
      h('div', { style: { position: 'absolute', left: 40, top: 420, display: 'flex', gap: 400 } },
        h(PreviewTrigger, { 'aria-label': 'Late', className: 'late-card', delay: 50, closeDelay: 100, open: late, onOpenChange: change('late'), trigger: h('a', { id: 'late-link', href: '#late' }, 'Late') },
          h('p', { style: { margin: 0, width: 160 } }, 'Late details')),
        h(PreviewTrigger, { 'aria-label': 'Next', className: 'next-card', delay: 50, closeDelay: 100, onOpenChange: change('next'), trigger: h('a', { id: 'next-link', href: '#next' }, 'Next') },
          h('p', { style: { margin: 0, width: 160 } }, 'Next details'))));
  }
  createRoot(document.getElementById('root')).render(h(App));`;

const WAIT = { polling: 50, timeout: 4000 };

let server;
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], modules: { '/entry.mjs': entry }, pages: { '/hold.html': () => pageShell({ body: '<div id="root"></div>', entry: '/entry.mjs' }) } });
});
after(async () => {
  await server?.close();
});

const centre = async (page, selector) => {
  const box = await page.locator(selector).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const hover = async (page, selector) => {
  const { x, y } = await centre(page, selector);
  await page.mouse.move(x, y, { steps: 2 });
};
const changes = (page) => page.evaluate(() => window.changes);
/** Waits `ms` in page time. */
const pause = (page, ms) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);

/** Opens the team card by hovering its trigger, opens the Popover from it, and rests the mouse on the Popover until the card's close is held. */
async function holdOverPopover(page) {
  await hover(page, '#team-link');
  await page.waitForFunction(() => window.changes.includes('team true'), undefined, WAIT);
  await page.locator('#notes-opener').click();
  await page.waitForSelector('#notes-text', WAIT);
  await hover(page, '#notes-text');
  await pause(page, CLOSE_DELAY * 2);
  assert.deepEqual(await changes(page), ['team true'], 'the card is held open');
}

/** Dispatches a pointer event of `type` from `init.pointerId ?? the mouse` on `selector`. */
const dispatchPointer = (page, selector, type, init) => page.evaluate(([selector, type, init]) => {
  document.querySelector(selector).dispatchEvent(new PointerEvent(type, { pointerId: window.mouseId, pointerType: 'mouse', bubbles: true, composed: true, ...init }));
}, [selector, type, init]);

for (const engine of browserEngines()) {
  let browser;
  const withPage = (query, body) => async () => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${server.url}/hold.html${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
      await awaitFontsAndFrames(page);
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  test(`a preview card's held close lets go only when its holder does in ${engine}`, { timeout: 90_000 }, async (t) => {
    await t.test('the mouse leaving the window from the Popover releases the card', withPage('', async (page) => {
      await holdOverPopover(page);
      await dispatchPointer(page, '#notes-text', 'pointerout', { relatedTarget: null });
      await page.waitForFunction(() => window.changes.includes('team false'), undefined, WAIT);
    }));

    // The consumer closes the Popover, which leaves focus on its opener and sends the resting mouse no pointer event.
    await t.test('the Popover removed under the resting mouse releases the card', withPage('', async (page) => {
      await holdOverPopover(page);
      await page.evaluate(() => window.closeNotes());
      await page.waitForFunction(() => !document.querySelector('#notes-text'), undefined, WAIT);
      await page.waitForFunction(() => window.changes.includes('team false'), undefined, WAIT);
    }));

    await t.test('another pointer moving onto the page does not release the card', withPage('', async (page) => {
      await holdOverPopover(page);
      await page.evaluate(() => {
        document.querySelector('#page').dispatchEvent(new PointerEvent('pointerover', { pointerId: window.mouseId + 50, pointerType: 'pen', bubbles: true, composed: true }));
      });
      await pause(page, CLOSE_DELAY * 2);
      assert.deepEqual(await changes(page), ['team true']);
    }));

    // Moving into a frame can send the document a pointerout to nothing, as leaving the window does. Playwright's mouse
    // sends the frame element as relatedTarget, so the event is dispatched.
    await t.test('the mouse moving into a frame in the Popover does not release the card', withPage('', async (page) => {
      await holdOverPopover(page);
      const { x, y } = await centre(page, '#frame');
      await dispatchPointer(page, '#notes-text', 'pointerout', { relatedTarget: null, clientX: x, clientY: y });
      await pause(page, CLOSE_DELAY * 2);
      assert.deepEqual(await changes(page), ['team true']);
    }));

    await t.test('a controlled card closed and reopened within its closeDelay drops the close it was waiting on', withPage('?controlled', async (page) => {
      await hover(page, '#team-link');
      await page.waitForSelector('.team-card', WAIT);
      await page.mouse.move(900, 300, { steps: 2 });
      // Within closeDelay of the pointer leaving, with the close not yet reported.
      const before = await page.evaluate(() => {
        const before = [...window.changes];
        window.closeAndReopen();
        return before;
      });
      assert.deepEqual(before, ['team true'], 'the close was still waiting');
      await pause(page, CLOSE_DELAY * 2);
      assert.deepEqual(await changes(page), ['team true']);
      assert.equal(await page.evaluate(() => document.querySelector('.team-card') !== null), true, 'the reopened card is open');
    }));
  });

  test(`an open a consumer applies late does not close the preview that opened after it in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('the next preview stays open, and the late one is told to close', withPage('', async (page) => {
      await hover(page, '#late-link');
      await page.waitForFunction(() => window.changes.includes('late true'), undefined, WAIT);
      await hover(page, '#next-link');
      await page.waitForFunction(() => window.changes.some((change) => change.startsWith('next true')), undefined, WAIT);
      const opened = await changes(page);
      assert.ok(opened.includes('next true'), `the next preview opened before the late one was applied: ${opened}`);
      await page.waitForFunction(() => window.changes.includes('late false'), undefined, WAIT);
      await pause(page, DEFER * 2);
      assert.deepEqual(await page.evaluate(() => ['late', 'next'].filter((name) => document.querySelector(`.${name}-card`))), ['next']);
      assert.ok(!(await changes(page)).some((change) => change.startsWith('next false')), `${await changes(page)}`);
    }));
  });

  test(`a preview a consumer opens late, after closing it at once, still closes when the next preview opens in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('the late preview closes once another opens', withPage('?closes-at-once', async (page) => {
      await hover(page, '#late-link');
      await page.waitForFunction(() => window.changes.includes('late true'), undefined, WAIT);
      await hover(page, '#next-link');
      await page.waitForFunction(() => window.changes.includes('late false'), undefined, WAIT);
      await page.waitForSelector('.late-card', WAIT);
      assert.deepEqual(await page.evaluate(() => ['late', 'next'].filter((name) => document.querySelector(`.${name}-card`))), ['late', 'next'], 'the late open closed nothing');
      await hover(page, '#team-link');
      await page.waitForFunction(() => window.changes.some((change) => change.startsWith('team true')), undefined, WAIT);
      await page.waitForFunction(() => !document.querySelector('.late-card'), undefined, WAIT);
    }));
  });

  after(async () => {
    await browser?.close();
  });
}
