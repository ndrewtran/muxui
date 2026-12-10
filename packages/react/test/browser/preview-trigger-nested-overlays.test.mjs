import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// An overlay opened from inside a PreviewTrigger's preview does not close it: a preview card holding links with
// tooltips stays open while the pointer rests on a link and its tooltip shows, and while keyboard focus moves onto the
// links; a Menu opened from the card closes first on Escape or a chosen item and leaves the card open. The card closes
// after its closeDelay once the pointer and focus have both left, Escape still closes it, and a controlled card reports
// only its real open and close changes. The inner tooltip keeps its own hover delay. Previews still behave as one
// group: opening one closes the other, never two at once, and right after one has been open the next opens without its
// delay; a preview opened inside a card leaves that card open, and a Tooltip elsewhere on the page closes no card. Runs
// in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const CLOSE_DELAY = 500;
const TOOLTIP_DELAY = 700;
const POSTER_DELAY = 2400;
// Timing is asserted on page-time marks (see window.mark in the fixture), not on when the test driver gets to look, so
// a slow runner cannot turn a pass into a failure. A timer never fires early, but clocks are coarse: EARLY is the leeway
// on a lower bound. A warm open, and a case that must act before a timer fires, run on Playwright's page clock, paused
// so no page timer fires until the test steps it: a warm open has to happen with no page time passing at all.
const EARLY = 20;
// The page clock starts here when a case installs it, and pauses PAUSE_AFTER later: a fixed time, never read from the
// page, so a slow driver between reading the time and pausing cannot put the pause in the past.
const CLOCK_START = Date.UTC(2026, 0, 1);
const PAUSE_AFTER = 60 * 60 * 1000;

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger, Tooltip } from '/src/overlays.ts';
  import { Menu } from '/src/collections.mjs';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.openChanges = [];
  window.posterChanges = [];
  window.declinedChanges = [];
  // Open and close changes of the team card and its nested preview, in order.
  window.order = [];
  // Page-time marks, in the order they happened. The listeners are capture-phase listeners on document, so they run
  // before React's own handlers on the root: a mark from a pointer or focus event always precedes what React does in
  // that event. They mark the pointer entering an element with an id, focus reaching one, pointer or focus leaving the
  // team card and its trigger, an open or close change, a card exiting or removed, and the nested preview unmounting.
  window.marks = [];
  window.mark = (label) => window.marks.push([label, performance.now()]);
  // The top-level cards painted after each change to the page, recorded when they differ from the last record: a card
  // counts when it is in the page, has a box and is visible. A frame paints the page as some task left it, and a
  // MutationObserver delivery follows every change a task makes, so these records hold every state a frame can paint,
  // however often frames come. A warm swap is proved by these, not by the inline transition the outgoing card leaves with.
  window.paints = [];
  const painted = (name) => {
    const card = document.querySelector('.' + name + '-card');
    return Boolean(card && card.getClientRects().length > 0 && getComputedStyle(card).visibility === 'visible');
  };
  const recordPaint = () => {
    const cards = ['team', 'poster'].filter(painted).join('+') || 'none';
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
  document.addEventListener('focusin', (event) => { if (event.target.id) window.mark('focus ' + event.target.id); }, true);
  const inTeam = (node) => Boolean(node?.closest?.('.team-card, #preview-link'));
  document.addEventListener('pointerout', (event) => { if (inTeam(event.target) && !inTeam(event.relatedTarget)) window.mark('team pointer left'); }, true);
  document.addEventListener('focusout', (event) => { if (inTeam(event.target) && !inTeam(event.relatedTarget)) window.mark('team focus left'); }, true);
  new MutationObserver((records) => {
    for (const name of ['team', 'poster']) {
      if (document.querySelector('.' + name + '-card[data-muxui-state-exiting]')) window.mark(name + ' exiting');
      for (const record of records) {
        for (const node of record.removedNodes) {
          const card = node.matches?.('.' + name + '-card') ? node : node.querySelector?.('.' + name + '-card');
          if (card) window.mark(name + ' removed');
        }
      }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-muxui-state-exiting'] });
  // How many of the two top-level previews are open, and the most ever open at once.
  window.openCount = 0;
  window.maxOpen = 0;
  const track = (changes, name) => (next) => {
    changes.push(next);
    window.mark(name + ' ' + next);
    window.openCount += next ? 1 : -1;
    window.maxOpen = Math.max(window.maxOpen, window.openCount);
  };

  function Card() {
    const [open, setOpen] = React.useState(false);
    const [declinedShown, setDeclinedShown] = React.useState(true);
    window.unmountDeclined = () => setDeclinedShown(false);
    const [nestedShown, setNestedShown] = React.useState(true);
    window.unmountNested = () => {
      window.mark('unmount nested');
      setNestedShown(false);
    };
    // ?controlled: the page closes the team card itself, by another route than the preview's own.
    window.setTeamOpen = setOpen;
    const team = track(window.openChanges, 'team');
    const record = (next) => {
      team(next);
      window.order.push('team ' + next);
    };
    const onOpenChange = (next) => {
      record(next);
      setOpen(next);
    };
    const state = params.has('controlled') ? { open, onOpenChange } : { onOpenChange: record };
    // An explicit tabindex keeps links in WebKit's sequential navigation, which skips them by default on macOS.
    const avatar = (name) => h(Tooltip, { key: name, content: name + ' profile', delay: ${TOOLTIP_DELAY}, onOpenChange: (next) => window.mark('tooltip ' + name + ' ' + next),
      trigger: h('a', { id: 'avatar-' + name, href: '#' + name, tabIndex: 0, style: { display: 'inline-block', padding: 8 } }, name) });
    return h('div', { style: { padding: 40 } },
      h('button', { id: 'before', type: 'button', tabIndex: 0 }, 'Before'),
      h('div', { style: { height: 24 } }),
      // Two adjacent preview links in one row, as a community name beside a poster name.
      h('div', null,
        h(PreviewTrigger, { 'aria-label': 'Team', className: 'team-card', delay: 100, closeDelay: ${CLOSE_DELAY}, placement: 'bottom-start', ...state,
          trigger: h('a', { id: 'preview-link', href: '#team', tabIndex: 0 }, 'Team') },
          h('p', { id: 'team-text' }, 'Team members'),
          h('div', { style: { display: 'flex', gap: 8 } }, avatar('ada'), avatar('grace')),
          // The nested preview sits beside the Menu and opens to its end, clear of the Menu and its trigger.
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
            h(Menu.Root, null,
              h(Menu.Trigger, { id: 'card-menu', tabIndex: 0 }, 'Actions'),
              h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Card actions', items: ['Follow', 'Mute'] }))),
            nestedShown && h(PreviewTrigger, { 'aria-label': 'Ada details', className: 'nested-card', delay: 100, closeDelay: ${CLOSE_DELAY}, placement: 'end',
              onOpenChange: (next) => window.order.push('nested ' + next),
              trigger: h('a', { id: 'nested-link', href: '#ada-details', tabIndex: 0 }, 'Ada details') },
              h('p', { id: 'nested-body', style: { width: 200, height: 120, margin: 0 } }, 'Ada, maintainer')))),
        h('span', null, ' · '),
        h(PreviewTrigger, { 'aria-label': 'Poster', className: 'poster-card', delay: ${POSTER_DELAY}, closeDelay: ${CLOSE_DELAY}, placement: 'bottom-start',
          onOpenChange: track(window.posterChanges, 'poster'), trigger: h('a', { id: 'poster-link', href: '#poster', tabIndex: 0 }, 'Poster') },
          h('p', null, 'Poster details')),
        // ?declined adds a controlled preview that turns down every open, and window.unmountDeclined removes it.
        params.has('declined') && declinedShown && h('span', null, ' · ', h(PreviewTrigger, { 'aria-label': 'Declined', className: 'declined-card', delay: 100,
          closeDelay: ${CLOSE_DELAY}, open: false, onOpenChange: (next) => window.declinedChanges.push(next),
          trigger: h('a', { id: 'declined-link', href: '#declined', tabIndex: 0 }, 'Declined') }, h('p', null, 'Never shown')))),
      h('div', { style: { height: 360 } }),
      h('button', { id: 'after', type: 'button', tabIndex: 0 }, 'After'),
      h(Tooltip, { className: 'page-tooltip', content: 'Page help', delay: 200, trigger: h('button', { id: 'page-help', type: 'button', tabIndex: 0 }, 'Help') }));
  }

  createRoot(document.getElementById('root')).render(h(Card));
  document.documentElement.dataset.ready = 'true';`;

const CARD = '.team-card';
const POSTER = '.poster-card';
const NESTED = '.nested-card';
const TOOLTIP = '.muxui-tooltip:not(.page-tooltip)';
const PAGE_TOOLTIP = '.page-tooltip';
const MENU = '.muxui-menu__popup';

const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
const openChanges = (page) => page.evaluate(() => window.openChanges);

/**
 * Page time from the first mark labelled `from` (or any of `from`, when it is a list) to the first `to` mark after it in
 * the marks' order; null when either is missing.
 */
function between(page, from, to) {
  return page.evaluate(([from, to]) => {
    const labels = [from].flat();
    const start = window.marks.findIndex(([label]) => labels.includes(label));
    const end = start < 0 ? -1 : window.marks.findIndex(([label], index) => index > start && label === to);
    return end < 0 ? null : window.marks[end][1] - window.marks[start][1];
  }, [from, to]);
}

/** The marks so far, for a failure message. */
const marksText = (page) => page.evaluate(() => window.marks.map(([label, time]) => `${label}@${Math.round(time)}`).join(', '));

/** Asserts that `to` came at least `ms` of page time after `from`. */
async function assertAfter(page, from, to, ms, message) {
  const elapsed = await between(page, from, to);
  assert.ok(elapsed !== null && elapsed >= ms - EARLY, `${message} (${from} to ${to}: ${elapsed}ms, at least ${ms}ms; marks ${await marksText(page)})`);
}

/**
 * Pauses the page clock of a case that installed it (see withPage), at a fixed time. Call it once per case, while no
 * timer the case depends on is pending: the pause jumps the clock forward, firing each timer due on the way once.
 */
const pauseClock = (page) => page.clock.pauseAt(CLOCK_START + PAUSE_AFTER);

/**
 * Hops the pointer onto `target` with the page clock paused, and asserts each of `changes` happened after the hover with
 * no page time passing: a warm open or close happens in the hover event itself, so any delay, however short, fails.
 */
async function hopWarm(page, target, changes, message) {
  await resetMarks(page);
  const over = `over ${target.slice(1)}`;
  await hopTo(page, target);
  const missing = await page.evaluate(([over, changes]) => {
    const start = window.marks.findIndex(([label]) => label === over);
    return changes.filter((change) => start < 0 || !window.marks.some(([label], index) => index > start && label === change));
  }, [over, changes]);
  assert.deepEqual(missing, [], `${message}: with no page time passing after ${over} (marks ${await marksText(page)})`);
}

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

const resetMarks = (page) => page.evaluate(() => window.resetMarks());

/** Waits `ms`, then asserts the card is still open. It checks a hold, which only lasts longer when the driver is slow. */
async function assertCardStays(page, ms, message) {
  await page.waitForTimeout(ms);
  assert.equal(await page.locator(CARD).count(), 1, message);
  assert.ok(await page.locator(CARD).isVisible(), message);
}

/** Hovers the trigger and waits for the card. A click on blank page first sets the pointer modality hover opening needs. */
async function hoverOpen(page) {
  await page.mouse.click(880, 680);
  await pointerTo(page, '#preview-link');
  await page.locator(CARD).waitFor({ state: 'visible' });
}

/**
 * Moves the pointer to the middle of `target`, a selector or locator, without scrolling. Firefox fires a scroll event
 * for the scroll into view that Playwright's hover() and click() do, and a page scroll closes an open preview.
 */
async function pointerTo(page, target, steps = 4) {
  const box = await (typeof target === 'string' ? page.locator(target) : target).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
}

/**
 * Moves the pointer from one preview link straight onto another in one event, so the hover that opens the second
 * preview is the same event that takes the pointer off the first: the first card's close always comes from the swap,
 * never from its own closeDelay running out between two driver steps.
 */
const hopTo = (page, target) => pointerTo(page, target, 1);

/** Clicks the middle of `target` without scrolling. */
async function clickAt(page, target) {
  await pointerTo(page, target);
  await page.mouse.down();
  await page.mouse.up();
}

/** Moves the pointer off the card and trigger, onto blank page. */
const pointerAway = (page) => page.mouse.move(880, 680, { steps: 4 });

/** Moves the pointer onto the open Menu where it lies beyond the card, where React Aria counts it as outside the card. */
async function pointerIntoMenuBeyondCard(page) {
  const card = await page.locator(CARD).boundingBox();
  const menu = await page.locator(MENU).boundingBox();
  const y = menu.y + menu.height - 4;
  assert.ok(y > card.y + card.height, 'the Menu reaches beyond the card');
  await page.mouse.move(menu.x + menu.width / 2, y, { steps: 4 });
}

/** Rests the pointer on the open nested card, where it lies beyond the outer card. */
async function pointerOntoNestedBeyondCard(page) {
  const outer = await page.locator(CARD).boundingBox();
  const nested = await page.locator(NESTED).boundingBox();
  const x = Math.max(outer.x + outer.width + 16, nested.x + 16);
  assert.ok(x < nested.x + nested.width - 8, 'the nested card reaches beyond the outer card');
  await page.mouse.move(x, nested.y + nested.height / 2, { steps: 4 });
}

/** Presses `key` until `id` has focus. */
async function tabTo(page, key, id, limit = 10) {
  for (let step = 0; step < limit; step += 1) {
    if (await page.evaluate((expected) => document.activeElement?.id === expected, id)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`${key} never reached #${id}`);
}

for (const engine of browserEngines()) {
  // WebKit on macOS moves keyboard focus between links only with Option+Tab; WebKit on Linux, as in CI, takes a plain
  // Tab. The same platform rule as reachableStops in pattern-probes.mjs.
  const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';

  test(`an overlay opened inside a PreviewTrigger leaves it open in ${engine}`, { timeout: 180_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts', 'src/collections.mjs'],
      pages: { '/preview-nested.html': pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', body: '<div id="root"></div>', entry: '/preview-nested-entry.mjs' }) },
      modules: { '/preview-nested-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // `clock` installs Playwright's page clock before the page loads. It runs at real speed until pauseClock.
      const withPage = async (query, body, { clock = false } = {}) => {
        const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          if (clock) await page.clock.install({ time: CLOCK_START });
          await page.goto(`${server.url}/preview-nested.html${query}`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await page.locator('#preview-link').waitFor();
          await awaitFontsAndFrames(page);
          await body(page);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };

      await t.test('the pointer on a link with a tooltip keeps the card open, and leaving closes it after its delay', () => withPage('', async (page) => {
        await hoverOpen(page);
        await resetMarks(page);
        await pointerTo(page, '#avatar-ada');
        await assertCardStays(page, 100, 'the card stays open with the pointer on a link inside it');
        await page.locator(TOOLTIP).waitFor({ state: 'visible' });
        // The card does not warm up the tooltips: the inner tooltip waits for its own delay.
        await assertAfter(page, 'over avatar-ada', 'tooltip ada true', TOOLTIP_DELAY, 'the tooltip waits for its delay');
        assert.match(await page.locator(TOOLTIP).textContent(), /ada profile/);
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open while its tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);

        await resetMarks(page);
        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached' });
        // Counted from the pointer leaving the card, which is at or before the moment it leaves the safe area.
        await assertAfter(page, 'team pointer left', 'team false', CLOSE_DELAY, 'the card waits its closeDelay after the pointer leaves');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('Tab onto a link with a tooltip keeps the card open and focus in it; Escape closes the tooltip, then the card', () => withPage('', async (page) => {
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'preview-link');
        await page.locator(CARD).waitFor({ state: 'visible' });
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'avatar-ada');
        await assertCardStays(page, 100, 'the card stays open with focus on a link inside it');
        assert.equal(await activeId(page), 'avatar-ada', 'focus stays on the link in the card');
        await page.locator(TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with focus on its link');
        assert.equal(await activeId(page), 'avatar-ada', 'focus stays in the card');

        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'avatar-grace');
        await page.waitForFunction(() => document.querySelector('.muxui-tooltip:not(.page-tooltip)')?.textContent.includes('grace profile'));
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open as focus moves between its links');
        assert.deepEqual(await openChanges(page), [true]);

        // The tooltip takes the first Escape; the card takes the next and returns focus to its trigger.
        await page.keyboard.press('Escape');
        await page.locator(TOOLTIP).waitFor({ state: 'detached' });
        await assertCardStays(page, 50, 'Escape closes the tooltip first');
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'preview-link');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('a Menu opened with the pointer keeps the card open while the pointer is on the Menu beyond it', () => withPage('', async (page) => {
        await hoverOpen(page);
        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await pointerIntoMenuBeyondCard(page);
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with the pointer on its Menu');

        await page.keyboard.press('Escape');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'Escape closes the Menu and leaves the card open, with focus back in it');

        await clickAt(page, '#card-menu');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await pointerIntoMenuBeyondCard(page);
        await clickAt(page, page.getByRole('menuitem', { name: 'Mute' }));
        await page.locator(MENU).waitFor({ state: 'detached' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'choosing an item closes the Menu and leaves the card open');
        assert.deepEqual(await openChanges(page), [true]);

        // With the pointer away and focus moved out, the card closes after its delay. Whichever leaves the card first may
        // be what asks for the close, so the delay counts from the first departure.
        await resetMarks(page);
        await pointerAway(page);
        await page.locator('#after').focus();
        await page.locator(CARD).waitFor({ state: 'detached' });
        await assertAfter(page, ['team pointer left', 'team focus left'], 'team false', CLOSE_DELAY, 'the card waits its closeDelay after the pointer and focus leave');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('a Menu opened with the keyboard keeps the card open with the pointer away', () => withPage('', async (page) => {
        await page.mouse.move(880, 680);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator(CARD).waitFor({ state: 'visible' });
        await tabTo(page, tabKey, 'card-menu');
        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.activeElement?.closest('.muxui-menu__popup'));
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card stays open with focus in its Menu');

        await page.keyboard.press('Escape');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'Escape closes the Menu and leaves the card open, with focus back in it');

        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.activeElement?.closest('.muxui-menu__popup'));
        await page.keyboard.press('Enter');
        await page.locator(MENU).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'card-menu');
        await assertCardStays(page, CLOSE_DELAY + 200, 'choosing an item closes the Menu and leaves the card open');
        assert.deepEqual(await openChanges(page), [true]);

        // Escape from the card's own control closes the card and returns focus to its trigger.
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.id === 'preview-link');
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('a controlled card stays open over a tooltip and reports only real changes', () => withPage('?controlled', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#avatar-ada');
        await assertCardStays(page, 200, 'the controlled card stays open with the pointer on a link inside it');
        await page.locator(TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the controlled card stays open while its tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);

        // With the pointer still on the card, Escape from inside it closes it.
        await pointerTo(page, '#team-text');
        await page.locator(TOOLTIP).waitFor({ state: 'detached' });
        await page.locator('#avatar-grace').focus();
        await page.keyboard.press('Escape');
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.deepEqual(await openChanges(page), [true, false]);
      }));

      await t.test('the pointer from one preview link to the next closes the first card and opens the next without its delay', () => withPage('', async (page) => {
        // Cold, the poster preview waits its long delay.
        await page.mouse.click(880, 680);
        await resetMarks(page);
        await pointerTo(page, '#poster-link');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await assertAfter(page, 'over poster-link', 'poster true', POSTER_DELAY, 'a cold preview waits its delay');

        // Onto the team link: the poster card closes as soon as the team preview starts opening, which it does warm.
        await pauseClock(page);
        await hopWarm(page, '#preview-link', ['poster false', 'team true'], 'the poster card closes and the team card opens at once');
        await page.locator(CARD).waitFor({ state: 'visible' });
        await page.locator(POSTER).waitFor({ state: 'detached' });
        await assertSwapPaints(page, 'poster', 'team', 'the poster card is gone when the team card is painted');

        // And back again: the team card closes and the poster opens at once. The swap skips the exit animation, so no
        // closing team card lingers, and past the team card's closeDelay it has not come back.
        await hopWarm(page, '#poster-link', ['team false', 'poster true'], 'the team card closes and the poster card opens at once');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await page.locator(CARD).waitFor({ state: 'detached' });
        await page.clock.runFor(CLOSE_DELAY + 300);
        await assertSwapPaints(page, 'team', 'poster', 'the team card is gone when the poster card is painted, and stays gone');
        assert.deepEqual(await openChanges(page), [true, false]);
        assert.deepEqual(await page.evaluate(() => window.posterChanges), [true, false, true]);
        assert.equal(await page.evaluate(() => window.maxOpen), 1, 'two previews are never open at once');
      }, { clock: true }));

      await t.test('a preview opened inside a card leaves the card open', () => withPage('', async (page) => {
        await page.mouse.move(880, 680);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator(CARD).waitFor({ state: 'visible' });
        await tabTo(page, tabKey, 'nested-link');
        await page.locator(NESTED).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the outer card stays open under the nested preview');
        assert.ok(await page.locator(NESTED).isVisible(), 'the nested preview stays open');
        assert.deepEqual(await openChanges(page), [true]);
      }));

      await t.test('a Tooltip elsewhere on the page closes no card that holds focus', () => withPage('', async (page) => {
        // Focus in the card, pointer onto the page Tooltip's trigger.
        await page.mouse.move(880, 680);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator(CARD).waitFor({ state: 'visible' });
        await tabTo(page, tabKey, 'card-menu');
        await pointerTo(page, '#page-help');
        await page.locator(PAGE_TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card holding focus stays open while a page Tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);
      }));

      await t.test('a Tooltip elsewhere on the page closes no card that holds the pointer', () => withPage('', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#team-text');
        await page.locator('#after').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'page-help');
        await page.locator(PAGE_TOOLTIP).waitFor({ state: 'visible' });
        await assertCardStays(page, CLOSE_DELAY + 200, 'the card holding the pointer stays open while a page Tooltip shows');
        assert.deepEqual(await openChanges(page), [true]);
      }));
      await t.test('a preview waiting out its delay is cancelled when another preview opens', () => withPage('', async (page) => {
        await page.mouse.click(880, 680);
        // No page time passes from the hover until the team preview has opened, so the poster's delay is still pending
        // then, however long the driver takes.
        await pauseClock(page);
        await resetMarks(page);
        await pointerTo(page, '#poster-link');
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'preview-link');
        await page.clock.runFor(100);
        await page.locator(CARD).waitFor({ state: 'visible' });
        assert.deepEqual(await openChanges(page), [true], 'the team preview opened while the poster was pending');
        assert.ok(await page.evaluate(() => window.marks.findIndex(([label]) => label === 'over poster-link') >= 0), `the poster link was hovered (marks ${await marksText(page)})`);
        // Past the poster's delay in page time, counted from its hover.
        await page.clock.runFor(POSTER_DELAY + 300);
        assert.equal(await page.locator(POSTER).count(), 0, 'the pending poster preview never opens');
        assert.ok(await page.locator(CARD).isVisible(), 'the team card stays open');
        assert.deepEqual(await page.evaluate(() => window.posterChanges), []);
        assert.equal(await page.evaluate(() => window.maxOpen), 1);
      }, { clock: true }));

      await t.test('the previews stay warm while one of them is open', () => withPage('', async (page) => {
        await page.mouse.click(880, 680);
        await pointerTo(page, '#poster-link');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await pauseClock(page);
        await hopWarm(page, '#preview-link', ['team true'], 'the hop to the team card is warm');
        await page.locator(CARD).waitFor({ state: 'visible' });
        // Rest on the team card well past the cooldown: the open card keeps the previews warm, so the hop back is too.
        await page.clock.runFor(1000);
        await hopWarm(page, '#poster-link', ['poster true'], 'the hop back is warm');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        assert.equal(await page.evaluate(() => window.maxOpen), 1);
      }, { clock: true }));

      await t.test('the pointer on a nested card beyond the outer card keeps both open, and the outer closes last', () => withPage('', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#team-text');
        await pointerTo(page, '#nested-link');
        await page.locator(NESTED).waitFor({ state: 'visible' });
        await pointerOntoNestedBeyondCard(page);
        await assertCardStays(page, CLOSE_DELAY + 300, 'the outer card stays open with the pointer on its nested card');
        assert.ok(await page.locator(NESTED).isVisible(), 'the nested card stays open');
        assert.deepEqual(await page.evaluate(() => window.order), ['team true', 'nested true']);

        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.deepEqual(await page.evaluate(() => window.order), ['team true', 'nested true', 'nested false', 'team false']);
      }));

      await t.test('a declined controlled preview that unmounts never hears from a later preview', () => withPage('?declined', async (page) => {
        await page.mouse.click(880, 680);
        await pointerTo(page, '#declined-link');
        await page.waitForFunction(() => window.declinedChanges.length === 1);
        assert.deepEqual(await page.evaluate(() => window.declinedChanges), [true]);
        assert.equal(await page.locator('.declined-card').count(), 0);
        await page.evaluate(() => window.unmountDeclined());
        await page.locator('#declined-link').waitFor({ state: 'detached' });
        await hoverOpen(page);
        await page.waitForTimeout(200);
        assert.deepEqual(await page.evaluate(() => window.declinedChanges), [true]);
      }));
      await t.test('a nested preview removed while open lets the outer card close, and the previews cool down', () => withPage('', async (page) => {
        await hoverOpen(page);
        await pointerTo(page, '#team-text');
        await pointerTo(page, '#nested-link');
        await page.locator(NESTED).waitFor({ state: 'visible' });
        await pointerOntoNestedBeyondCard(page);
        await assertCardStays(page, CLOSE_DELAY + 300, 'the open nested card holds the outer card');
        // The nested preview leaving releases the close it held, so the delay counts from the unmount, marked in the page
        // before it happens.
        await resetMarks(page);
        await page.evaluate(() => window.unmountNested());
        await pointerAway(page);
        await page.locator(CARD).waitFor({ state: 'detached' });
        await assertAfter(page, 'unmount nested', 'team false', CLOSE_DELAY, 'the outer card waits its closeDelay');
        // Past the cooldown; a slow driver only waits longer.
        await page.waitForTimeout(800);
        // Cold again: the poster preview waits its delay.
        await resetMarks(page);
        await pointerTo(page, '#poster-link');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await assertAfter(page, 'over poster-link', 'poster true', POSTER_DELAY, 'an unrelated preview waits its full delay');
      }));

      await t.test('a declined open does not leave the previews warm', () => withPage('?declined', async (page) => {
        await page.mouse.click(880, 680);
        await pointerTo(page, '#declined-link');
        await page.waitForFunction(() => window.declinedChanges.length === 1);
        // The pointer stays on the declined link, so no close is asked for; the decline itself cools the previews.
        await page.waitForTimeout(800);
        // A key press makes the next focus keyboard focus, which opens a preview; Escape does nothing else here.
        await page.keyboard.press('Escape');
        await resetMarks(page);
        await page.locator('#poster-link').focus();
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await assertAfter(page, 'focus poster-link', 'poster true', POSTER_DELAY, 'the poster preview waits its delay');
      }));

      await t.test('a warm swap with focus in the first card leaves no card behind, and later closes animate', () => withPage('?controlled', async (page) => {
        await hoverOpen(page);
        await page.locator('#card-menu').focus();
        await pauseClock(page);
        await hopWarm(page, '#poster-link', ['poster true'], 'the swap is warm');
        await page.locator(POSTER).waitFor({ state: 'visible' });
        await page.locator(CARD).waitFor({ state: 'detached' });
        // A card stuck exiting came back after its closeDelay.
        await page.clock.runFor(CLOSE_DELAY + 100);
        await assertSwapPaints(page, 'team', 'poster', 'the team card is gone when the poster card is painted, and stays gone');
        assert.equal(await page.locator(CARD).count(), 0, 'the team card is gone, not stuck exiting');

        // Back to the team card, warm, then closed by the page, with the clock running again: that close animates its exit.
        await hopWarm(page, '#preview-link', ['team true'], 'the hop back is warm');
        await page.locator(CARD).waitFor({ state: 'visible' });
        await page.clock.resume();
        await page.waitForTimeout(200);
        await resetMarks(page);
        await page.evaluate(() => window.setTeamOpen(false));
        await page.locator(CARD).waitFor({ state: 'detached' });
        assert.ok(await page.evaluate(() => window.marks.some(([label]) => label === 'team exiting')), `the team card played its exit (marks ${await marksText(page)})`);
      }, { clock: true }));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
