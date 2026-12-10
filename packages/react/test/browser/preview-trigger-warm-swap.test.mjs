import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A warm swap between previews always finishes removing the card it closes: two preview cards, one above the other,
// whose content loads after opening (a skeleton, then a larger body), stay one card at a time when the pointer moves
// from one trigger straight to the other. No state of the page paints both cards, the card swapped out is never painted
// again, no card is left exiting, and one dialog remains, controlled or uncontrolled, whichever card resizes, with full
// or reduced motion. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const LOAD_DELAY = 200;
// The cards' closeDelay. A card stuck exiting came back about this long after the swap.
const CLOSE_DELAY = 300;
// Page time after the swap by which a stuck card would be back: CLOSE_DELAY plus the interaction transition, with margin.
const SETTLE = CLOSE_DELAY + 800;

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  const controlled = !params.has('uncontrolled');
  // ?resize=outgoing|incoming|both: which card's content loads a larger body after it opens.
  const resize = params.get('resize') ?? 'both';
  window.changes = [];
  // Page-time marks, in the order they happened: the pointer entering an element with an id (a capture-phase listener
  // on document, so it runs before React's handlers for the same event), an open or close change, and a card added to
  // the page, exiting, or removed from it.
  window.marks = [];
  window.mark = (label) => window.marks.push([label, performance.now()]);
  // The cards painted after each change to the page, recorded when they differ from the last record: a card counts when
  // it is in the page, has a box and is visible. A frame paints the page as some task left it, and a MutationObserver
  // delivery follows every change a task makes, so these records hold every state a frame can paint, however often
  // frames come, and no frame callback can miss a short-lived card. The swap is proved by these, not by the inline
  // transition the outgoing card leaves with.
  window.paints = [];
  const painted = (name) => {
    const card = document.querySelector('.' + name + '-card');
    return Boolean(card && card.getClientRects().length > 0 && getComputedStyle(card).visibility === 'visible');
  };
  const recordPaint = () => {
    const cards = ['first', 'second'].filter(painted).join('+') || 'none';
    if (window.paints.at(-1) !== cards) window.paints.push(cards);
  };
  new MutationObserver(recordPaint).observe(document.body, { subtree: true, childList: true, attributes: true });
  let overId;
  window.resetMarks = () => {
    window.marks = [];
    window.paints = [];
    recordPaint();
    overId = undefined;
  };
  // React dispatches onPointerEnter from the pointerout that precedes pointerover, so a crossing is marked at whichever
  // of the two comes first: the pointerout's relatedTarget, or the pointerover's target when the pointer came from
  // outside the document.
  const markOver = (node) => {
    const id = node?.closest?.('[id]')?.id;
    if (id === overId) return;
    overId = id;
    if (id) window.mark('over ' + id);
  };
  document.addEventListener('pointerout', (event) => markOver(event.relatedTarget), true);
  document.addEventListener('pointerover', (event) => markOver(event.target), true);
  new MutationObserver((records) => {
    for (const name of ['first', 'second']) {
      if (document.querySelector('.' + name + '-card[data-muxui-state-exiting]')) window.mark(name + ' exiting');
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.matches?.('.' + name + '-card') || node.querySelector?.('.' + name + '-card')) window.mark(name + ' added');
        }
        for (const node of record.removedNodes) {
          const card = node.matches?.('.' + name + '-card') ? node : node.querySelector?.('.' + name + '-card');
          if (card) window.mark(name + ' removed');
        }
      }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-muxui-state-exiting'] });

  // A skeleton, replaced after ${LOAD_DELAY}ms by a larger body, as content that loads when the card opens.
  function Body({ name, loads }) {
    const [loaded, setLoaded] = React.useState(false);
    React.useEffect(() => {
      if (!loads) return undefined;
      const timer = setTimeout(() => setLoaded(true), ${LOAD_DELAY});
      return () => clearTimeout(timer);
    }, [loads]);
    return loaded
      ? h('div', { style: { width: 280, height: 260 } }, name + ' details')
      : h('div', { style: { width: 160, height: 40 } }, 'Loading');
  }

  function Card({ name, open, setOpen, loads, top }) {
    const onOpenChange = (next) => {
      window.changes.push(name + ' ' + next);
      window.mark(name + ' ' + next);
      if (controlled) setOpen(next);
    };
    return h('div', { style: { position: 'absolute', left: 40, top } },
      h(PreviewTrigger, { 'aria-label': name, className: name + '-card', delay: 100, closeDelay: ${CLOSE_DELAY}, placement: 'bottom-start',
        ...(controlled ? { open } : {}), onOpenChange,
        trigger: h('a', { id: name + '-link', href: '#' + name }, name) }, h(Body, { name, loads })));
  }

  function App() {
    const [openId, setOpenId] = React.useState(null);
    const setter = (name) => (next) => setOpenId((current) => (next ? name : current === name ? null : current));
    return h(React.Fragment, null,
      h(Card, { name: 'first', open: openId === 'first', setOpen: setter('first'), loads: resize !== 'incoming', top: 40 }),
      h(Card, { name: 'second', open: openId === 'second', setOpen: setter('second'), loads: resize !== 'outgoing', top: 420 }));
  }

  createRoot(document.getElementById('root')).render(h(App));
  document.documentElement.dataset.ready = 'true';`;

/** Index order and page time of the marks, for a failure message. */
const marksText = (page) => page.evaluate(() => window.marks.map(([label, time]) => `${label}@${Math.round(time)}`).join(', '));

/**
 * Asserts the paint records since the last resetMarks swap the cards in one step: none paints both, and once the
 * incoming card is painted the outgoing one never is again.
 */
async function assertSwapPaints(page, from, to, message) {
  const paints = await page.evaluate(() => window.paints);
  const both = paints.some((cards) => cards.split('+').length > 1);
  const arrived = paints.indexOf(to);
  const back = arrived >= 0 && paints.slice(arrived).some((cards) => cards.split('+').includes(from));
  assert.ok(arrived >= 0 && !both && !back, `${message} (paints ${paints.join(' > ')}; marks ${await marksText(page)})`);
}

/** Waits until `ms` of page time has passed since the first mark labelled `label`. */
function waitPageTime(page, label, ms) {
  return page.waitForFunction(([label, ms]) => {
    const mark = window.marks.find(([name]) => name === label);
    return mark && performance.now() - mark[1] >= ms;
  }, [label, ms]);
}

/** Whether the first mark labelled `to` comes after the first labelled `from`, in the order they happened. */
const markedAfter = (page, from, to) => page.evaluate(([from, to]) => {
  const start = window.marks.findIndex(([label]) => label === from);
  return start >= 0 && window.marks.findIndex(([label], index) => index > start && label === to) >= 0;
}, [from, to]);

/** Moves the pointer to the middle of `selector` without scrolling. */
async function pointerTo(page, selector, steps = 4) {
  const box = await page.locator(selector).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
}

for (const engine of browserEngines()) {
  test(`a warm swap between previews removes the card it closes in ${engine}`, { timeout: 180_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts'],
      pages: { '/warm-swap.html': (url) => pageShell({ attributes: `data-muxui-color-scheme="light" data-muxui-motion="${url.searchParams.has('reduced') ? 'reduced' : 'full'}"`, body: '<div id="root"></div>', entry: '/warm-swap-entry.mjs' }) },
      modules: { '/warm-swap-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const swap = (query) => async () => {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${server.url}/warm-swap.html${query}`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await awaitFontsAndFrames(page);
          const resize = new URL(page.url()).searchParams.get('resize') ?? 'both';
          await page.mouse.click(1400, 880);
          await pointerTo(page, '#first-link');
          await page.locator('.first-card').waitFor({ state: 'visible' });
          // Rest until the first card's enter has finished and, where it loads, its content has grown.
          await page.waitForTimeout(LOAD_DELAY + 300);
          if (resize !== 'incoming') await page.getByText('first details').waitFor();
          await page.evaluate(() => window.resetMarks());
          // Straight from one trigger to the other in one event: the hover that opens the second card is the event that
          // takes the pointer off the first, so the first closes by the swap, never by its own closeDelay running out
          // between two driver steps.
          await pointerTo(page, '#second-link', 1);
          await page.locator('.second-card').waitFor({ state: 'visible' });
          await page.locator('.first-card').waitFor({ state: 'detached' });
          assert.ok(await markedAfter(page, 'over second-link', 'first false'), `the hover on the second trigger closes the first card (marks ${await marksText(page)})`);
          // Past the incoming card's load, and in page time past where a stuck card came back: no state of the page painted
          // both cards, the page still holds one card and no exiting one.
          if (resize !== 'outgoing') await page.getByText('second details').waitFor();
          await waitPageTime(page, 'over second-link', SETTLE);
          await assertSwapPaints(page, 'first', 'second', 'the card swapped out is gone when the other is painted, and stays gone');
          assert.ok(!(await markedAfter(page, 'first removed', 'first added')), `the card swapped out is never added back (marks ${await marksText(page)})`);
          assert.equal(await page.locator('.first-card').count(), 0, 'the card swapped out stays removed');
          assert.equal(await page.locator('[data-muxui-state-exiting]').count(), 0, 'no card is left exiting');
          assert.equal(await page.getByRole('dialog').count(), 1, 'one dialog remains');
          assert.deepEqual(await page.evaluate(() => window.changes), ['first true', 'first false', 'second true']);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };
      for (const resize of ['both', 'outgoing', 'incoming']) {
        await t.test(`controlled, content resizing on ${resize === 'both' ? 'both cards' : `the ${resize} card`}`, swap(`?resize=${resize}`));
      }
      await t.test('uncontrolled', swap('?uncontrolled'));
      await t.test('controlled, reduced motion', swap('?reduced'));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
