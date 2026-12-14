import assert from 'node:assert/strict';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';
import { paintRecorder } from './preview-swap-paints.mjs';

// The PreviewTrigger page, its timing and the steps that the preview-trigger-nested-overlays-*.test.mjs files share. Each test file picks
// its own engines.

export const CLOSE_DELAY = 500;
export const TOOLTIP_DELAY = 700;
export const POSTER_DELAY = 2400;
// Timing is asserted on page-time marks (see window.mark in the fixture), not on when the test driver gets to look, so
// a slow runner cannot turn a pass into a failure. A timer never fires early, but clocks are coarse: EARLY is the leeway
// on a lower bound. A warm open, and a case that must act before a timer fires, run on Playwright's page clock, paused
// so no page timer fires until the test steps it: a warm open has to happen before any page timer can fire.
export const EARLY = 20;
// The page clock starts here when a case installs it, and pauses PAUSE_AFTER later: a fixed time, never read from the
// page, so a slow driver between reading the time and pausing cannot put the pause in the past.
export const CLOCK_START = Date.UTC(2026, 0, 1);
export const PAUSE_AFTER = 60 * 60 * 1000;

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Dialog, PreviewTrigger, Tooltip } from '/src/overlays.ts';
  import { Menu } from '/src/collections.mjs';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  // ?slowexit: a Menu takes a second to exit.
  if (params.has('slowexit')) {
    const style = document.createElement('style');
    style.textContent = '.muxui-menu__popup { --muxui-semantic-motion-dismiss-transition-duration: 1000ms; }';
    document.head.append(style);
  }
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
  ${paintRecorder(['team', 'poster'])}
  let overId;
  window.resetMarks = () => {
    window.marks = [];
    window.resetPaints();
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
    // ?status: a chosen Menu item shows a status in the card, beside its text, which renders the card again.
    const [status, setStatus] = React.useState('');
    // ?report: the Menu has a Report item, which closes the card itself, as the page's own close, and opens a modal
    // Dialog outside the card in the same handler.
    const [reportOpen, setReportOpen] = React.useState(false);
    const onAction = params.has('report') ? (item) => {
      if (item.label !== 'Report') return;
      window.mark('action Report');
      setOpen(false);
      setReportOpen(true);
    } : params.has('status') ? (item) => {
      window.mark('action ' + item.label);
      setStatus(item.label + ' done');
    } : undefined;
    // Each time the card's Menu mounts a list.
    window.listMounts = window.listMounts ?? 0;
    const countListMount = React.useCallback((node) => { if (node) window.listMounts += 1; }, []);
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
          h('p', { id: 'team-text' }, 'Team members', status && h('span', { role: 'status', id: 'team-status' }, ' · ' + status)),
          h('div', { style: { display: 'flex', gap: 8 } }, avatar('ada'), avatar('grace')),
          // The nested preview sits beside the Menu and opens to its end, clear of the Menu and its trigger.
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
            h(Menu.Root, null,
              h(Menu.Trigger, { id: 'card-menu', tabIndex: 0 }, 'Actions'),
              h(Menu.Popup, null, h(Menu.List, { ref: countListMount, 'aria-label': 'Card actions', items: params.has('report') ? ['Follow', 'Report'] : ['Follow', 'Mute'], onAction }))),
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
      h(Tooltip, { className: 'page-tooltip', content: 'Page help', delay: 200, trigger: h('button', { id: 'page-help', type: 'button', tabIndex: 0 }, 'Help') }),
      params.has('report') && h(Dialog, { className: 'report-dialog', title: 'Report', open: reportOpen, onOpenChange: setReportOpen },
        h('button', { id: 'report-send', type: 'button' }, 'Send')),
      // ?tall: the page scrolls.
      params.has('tall') && h('div', { style: { height: 2000 } }));
  }

  createRoot(document.getElementById('root')).render(h(Card));
  document.documentElement.dataset.ready = 'true';`;

export const CARD = '.team-card';
export const POSTER = '.poster-card';
export const NESTED = '.nested-card';
export const TOOLTIP = '.muxui-tooltip:not(.page-tooltip)';
export const PAGE_TOOLTIP = '.page-tooltip';
export const MENU = '.muxui-menu__popup';

export const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
export const openChanges = (page) => page.evaluate(() => window.openChanges);

/**
 * Page time from the first mark labelled `from` (or any of `from`, when it is a list) to the first `to` mark after it in
 * the marks' order; null when either is missing.
 */
export function between(page, from, to) {
  return page.evaluate(([from, to]) => {
    const labels = [from].flat();
    const start = window.marks.findIndex(([label]) => labels.includes(label));
    const end = start < 0 ? -1 : window.marks.findIndex(([label], index) => index > start && label === to);
    return end < 0 ? null : window.marks[end][1] - window.marks[start][1];
  }, [from, to]);
}

/** The marks so far, for a failure message. */
export const marksText = (page) => page.evaluate(() => window.marks.map(([label, time]) => `${label}@${Math.round(time)}`).join(', '));

/** Asserts that `to` came at least `ms` of page time after `from`. */
export async function assertAfter(page, from, to, ms, message) {
  const elapsed = await between(page, from, to);
  assert.ok(elapsed !== null && elapsed >= ms - EARLY, `${message} (${from} to ${to}: ${elapsed}ms, at least ${ms}ms; marks ${await marksText(page)})`);
}

/**
 * Pauses the page clock of a case that installed it (see withPage), at a fixed time. Call it once per case, while no
 * timer the case depends on is pending: the pause jumps the clock forward, firing each timer due on the way once.
 */
export const pauseClock = (page) => page.clock.pauseAt(CLOCK_START + PAUSE_AFTER);

/**
 * Hops the pointer onto `target` with the page clock paused, and asserts each of `changes` happened after the hover with
 * the clock still paused: a warm open or close waits on no page timer, zero-delay ones included. It does not rule out a
 * wait on something other than a timer.
 */
export async function hopWarm(page, target, changes, message) {
  await resetMarks(page);
  const over = `over ${target.slice(1)}`;
  await hopTo(page, target);
  const missing = await page.evaluate(([over, changes]) => {
    const start = window.marks.findIndex(([label]) => label === over);
    return changes.filter((change) => start < 0 || !window.marks.some(([label], index) => index > start && label === change));
  }, [over, changes]);
  assert.deepEqual(missing, [], `${message}: with the page clock paused since ${over} (marks ${await marksText(page)})`);
}

export const resetMarks = (page) => page.evaluate(() => window.resetMarks());

/** Waits `ms`, then asserts the card is still open. It checks a hold, which only lasts longer when the driver is slow. */
export async function assertCardStays(page, ms, message) {
  await page.waitForTimeout(ms);
  assert.equal(await page.locator(CARD).count(), 1, message);
  assert.ok(await page.locator(CARD).isVisible(), message);
}

/** Hovers the trigger and waits for the card. A click on blank page first sets the pointer modality hover opening needs. */
export async function hoverOpen(page) {
  await page.mouse.click(880, 680);
  await pointerTo(page, '#preview-link');
  await page.locator(CARD).waitFor({ state: 'visible' });
}

/**
 * Moves the pointer to the middle of `target`, a selector or locator, without scrolling. Firefox fires a scroll event
 * for the scroll into view that Playwright's hover() and click() do, and a page scroll closes an open preview.
 */
export async function pointerTo(page, target, steps = 4) {
  const box = await (typeof target === 'string' ? page.locator(target) : target).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
}

/**
 * Moves the pointer from one preview link straight onto another in one event, so the hover that opens the second
 * preview is the same event that takes the pointer off the first: the first card's close always comes from the swap,
 * never from its own closeDelay running out between two driver steps.
 */
export const hopTo = (page, target) => pointerTo(page, target, 1);

/** Clicks the middle of `target` without scrolling. */
export async function clickAt(page, target) {
  await pointerTo(page, target);
  await page.mouse.down();
  await page.mouse.up();
}

/** Moves the pointer off the card and trigger, onto blank page. */
export const pointerAway = (page) => page.mouse.move(880, 680, { steps: 4 });

/** Moves the pointer onto the open Menu where it lies beyond the card, where React Aria counts it as outside the card. */
export async function pointerIntoMenuBeyondCard(page) {
  const card = await page.locator(CARD).boundingBox();
  const menu = await page.locator(MENU).boundingBox();
  const y = menu.y + menu.height - 4;
  assert.ok(y > card.y + card.height, 'the Menu reaches beyond the card');
  await page.mouse.move(menu.x + menu.width / 2, y, { steps: 4 });
}

/**
 * Rests the pointer on the open Menu's `name` item, at a point React Aria counts outside the card's safe area: more than
 * its 8 pixels of padding below the card, which opens below its trigger.
 */
export async function pointerOntoItemBeyondCard(page, name) {
  const card = await page.locator(CARD).boundingBox();
  const item = await page.getByRole('menuitem', { name }).boundingBox();
  const y = item.y + item.height - 4;
  assert.ok(y > card.y + card.height + 8, `the ${name} item reaches beyond the card's safe area (item ${JSON.stringify(item)}, card ${JSON.stringify(card)})`);
  await page.mouse.move(item.x + item.width / 2, y, { steps: 4 });
}

/** Rests the pointer on the open nested card, where it lies beyond the outer card. */
export async function pointerOntoNestedBeyondCard(page) {
  const outer = await page.locator(CARD).boundingBox();
  const nested = await page.locator(NESTED).boundingBox();
  const x = Math.max(outer.x + outer.width + 16, nested.x + 16);
  assert.ok(x < nested.x + nested.width - 8, 'the nested card reaches beyond the outer card');
  await page.mouse.move(x, nested.y + nested.height / 2, { steps: 4 });
}

/** Presses `key` until `id` has focus. */
export async function tabTo(page, key, id, limit = 10) {
  for (let step = 0; step < limit; step += 1) {
    if (await page.evaluate((expected) => document.activeElement?.id === expected, id)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`${key} never reached #${id}`);
}

/**
 * Starts a server and a browser for one PreviewTrigger test and runs `run` with `withPage`, which opens the page in
 * a context of its own (with Playwright's page clock when `clock` is set), runs a step on it, and fails on any page
 * error.
 */
export async function withPreviews(engine, run) {
  const server = await startServer({
    entries: ['src/overlays.ts', 'src/collections.mjs'],
    pages: { '/preview-nested.html': pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', body: '<div id="root"></div>', entry: '/preview-nested-entry.mjs' }) },
    modules: { '/preview-nested-entry.mjs': entry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    // `clock` installs Playwright's page clock before the page loads. It runs at real speed until pauseClock. `hasTouch`
    // gives the page a touchscreen.
    const withPage = async (query, body, { clock = false, hasTouch = false } = {}) => {
      const context = await browser.newContext({ viewport: { width: 900, height: 700 }, hasTouch });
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

    await run({ withPage });
  } finally {
    await browser?.close();
    await server.close();
  }
}
