import assert from 'node:assert/strict';
import test from 'node:test';
import { OVERFLOW_ROWS } from '../fixtures/tabs-overflow-ends-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, startServer } from './harness.mjs';
import { ENTRY, activated, activation, centre, documentHtml, scrollRow, tabAt } from './tabs-overflow-support.mjs';

// An overflow arrow pressed until its end is reached hides under the pointer. The next press there must not select
// the tab beneath (Tabs) or follow its link (TabNav): the arrow stays an invisible hit target, hidden from assistive
// technology, for 500ms, restarted by each press it takes, or until the pointer leaves it. An end reached by the
// keyboard or a wheel leaves no guard.
//
// Timing: the page stamps when each guard arms and when each press lands (performance.now()), and an assertion about
// the 500ms is made only when the presses landed inside the window it needs. A press that lands too late on a slow
// runner retries the sequence, so the run never depends on how fast the runner is. A fake clock is no help here:
// under Playwright's clock WebKit delivers scroll and resize work late, and a late reveal scrolls the row away.

const OVERFLOWING = OVERFLOW_ROWS.filter(({ count }) => count > 2);
const GUARD_MS = 500;
// The margin each timing check keeps from the 500ms edge, so a timer firing a little late cannot decide it.
const MARGIN = 60;
const ATTEMPTS = 3;

/** The far end of a row from its start, and the selector of its arrow. */
function farEnd({ id, orientation, dir }) {
  const end = dir === 'rtl' ? 'before' : 'after';
  const side = orientation === 'vertical' ? end : dir === 'rtl' ? 'left' : 'right';
  return { end, arrow: `#${id} .muxui-tabs__motion > .muxui-tabs__motion-edge--${side}` };
}

// Serialized into the page, once. Stamps each guard's arming and each press, by performance.now().
function stampGuards() {
  window.__guard = { armed: {}, presses: [] };
  const observer = new MutationObserver((records) => {
    for (const { target, attributeName } of records) {
      if (!attributeName.startsWith('data-muxui-tabs-guard-')) continue;
      const key = `${target.closest('[id]').id} ${attributeName.slice('data-muxui-tabs-guard-'.length)}`;
      if (target.hasAttribute(attributeName)) window.__guard.armed[key] = performance.now();
      else delete window.__guard.armed[key];
    }
  });
  for (const motion of document.querySelectorAll('.muxui-tabs__motion')) observer.observe(motion, { attributes: true });
  document.addEventListener('pointerdown', () => window.__guard.presses.push(performance.now()), true);
}

// Serialized into the page. Row `id`'s guard at its far `end`, now: when it armed (null when it is off), the last
// press, the time, and whether the arrow is hidden from assistive technology.
function guardState([id, end, arrow]) {
  return {
    armed: window.__guard.armed[`${id} ${end}`] ?? null,
    press: window.__guard.presses.at(-1) ?? null,
    now: performance.now(),
    ariaHidden: document.querySelector(arrow).getAttribute('aria-hidden'),
  };
}

// Serialized into the page. Whether row `id` has scrolled to its far end, read from the viewport itself.
function atEnd(id) {
  const viewport = document.getElementById(id).querySelector('.muxui-tabs__motion-overflow-viewport');
  const vertical = viewport.parentElement.dataset.muxuiStateOrientation === 'vertical';
  const max = vertical ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth;
  return Math.abs(vertical ? viewport.scrollTop : viewport.scrollLeft) >= max - 1;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
const guarded = (page, id, end) => page.evaluate(([id, end]) => document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-guard-${end}`), [id, end]);
const unguardedAt = ([id, end]) => !document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-guard-${end}`);
const isActivated = ([id, kind, tab]) => {
  const tabs = [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)];
  return kind === 'tabs' ? tabs[tab.index].getAttribute('aria-selected') === 'true' : location.hash === tab.hash;
};

/** Scrolls row `id` back to its start and waits until its far arrow is shown and enabled, with no guard. */
async function toStart(page, row) {
  await page.evaluate(scrollRow, [row.id, 0]);
  await page.waitForFunction(([id, selector]) => {
    const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
    return !motion.matches('[data-muxui-tabs-guard-before], [data-muxui-tabs-guard-after]') && !document.querySelector(selector).disabled
      && getComputedStyle(document.querySelector(selector)).visibility === 'visible';
  }, [row.id, farEnd(row).arrow]);
  await awaitFontsAndFrames(page);
}

/** Presses row `id`'s far arrow with `press` until its end is reached and its guard arms; returns the arrow's spot. */
async function pressToEnd(page, row, press) {
  const { end, arrow } = farEnd(row);
  const spot = await centre(page.locator(arrow));
  for (let presses = 0; presses < 6 && !(await page.evaluate(atEnd, row.id)); presses += 1) {
    await page.waitForFunction((selector) => !document.querySelector(selector).disabled, arrow);
    await press(spot);
    await awaitFontsAndFrames(page);
  }
  await page.waitForFunction(([id, end]) => document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-guard-${end}`), [row.id, end]);
  return spot;
}

/**
 * Runs `sequence` until it completes inside its timing windows: it returns false when a press landed too late to show
 * anything, and the row is reset and the sequence run again, up to ATTEMPTS times.
 */
async function withinWindows(page, row, what, sequence) {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    await toStart(page, row);
    if (await sequence()) return;
    await page.mouse.move(1, 1);
  }
  assert.fail(`${row.id}: ${what}: the runner never pressed inside the guard's 500ms in ${ATTEMPTS} attempts`);
}

for (const engine of browserEngines()) {
  test(`a press where an overflow arrow just hid reaches no tab in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({ entries: [ENTRY.slice(1)], pages: { '/overflow-ends.html': () => documentHtml(ENTRY) } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 422, height: 1600 }, hasTouch: true });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${url}/overflow-ends.html`, { waitUntil: 'load' });
      await page.waitForFunction((count) => document.documentElement.dataset.overflowEndsHydrated === 'true'
        && document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, OVERFLOW_ROWS.length);
      await awaitFontsAndFrames(page);
      await page.evaluate(stampGuards);

      for (const row of OVERFLOWING) {
        const { id, kind } = row;
        const { end, arrow } = farEnd(row);
        const state = () => page.evaluate(guardState, [id, end, arrow]);
        const click = (spot) => page.mouse.click(spot.x, spot.y);
        const name = await page.locator(arrow).getAttribute('aria-label');

        // A click where the arrow hid activates nothing, and the arrow is out of the accessibility tree meanwhile. A
        // second click restarts the 500ms; once it lapses, with the mouse still there, a click reaches the tab beneath.
        await withinWindows(page, row, 'clicks', async () => {
          const spot = await pressToEnd(page, row, click);
          const armed = await state();
          if (armed.armed === null) return false;
          assert.equal(armed.ariaHidden, 'true', `${id}: the guarded arrow is hidden from assistive technology`);
          const snapshot = await page.locator(`#${id}`).ariaSnapshot();
          const unguarded = await page.evaluate(activation, id);
          await click(spot);
          const first = await state();
          if (first.press - armed.armed > GUARD_MS - MARGIN) return false;
          assert.ok(!snapshot.includes(name), `${id}: the guarded arrow is not in the accessibility tree`);
          assert.deepEqual(await page.evaluate(activation, id), unguarded, `${id}: a click where the far arrow hid activates nothing`);
          // The second click lands well into the first 500ms, so a check past that first 500ms shows the restart.
          await sleep(armed.armed + 250 - (await state()).now);
          await click(spot);
          const second = await state();
          if (second.press - first.press > GUARD_MS - MARGIN || second.press - armed.armed > GUARD_MS - MARGIN) return false;
          assert.deepEqual(await page.evaluate(activation, id), unguarded, `${id}: a quick second click is swallowed too`);
          await sleep(armed.armed + GUARD_MS + MARGIN - second.now);
          const restarted = await state();
          if (restarted.now - second.press > GUARD_MS - MARGIN) return false;
          assert.notEqual(restarted.armed, null, `${id}: past the first 500ms the second click's restart holds the guard`);
          await page.waitForFunction(unguardedAt, [id, end]);
          const lapsed = await state();
          assert.ok(lapsed.now - second.press >= GUARD_MS - 1, `${id}: the guard lapses 500ms after the last swallowed click, not before (${lapsed.now - second.press}ms)`);
          assert.equal(lapsed.ariaHidden, null, `${id}: a lapsed guard returns the arrow to the accessibility tree`);
          const beneath = await page.evaluate(tabAt, [id, spot]);
          assert.ok(beneath && beneath.index > 0, `${id}: a tab lies where the arrow was`);
          await click(spot);
          await page.waitForFunction(isActivated, [id, kind, beneath]);
          assert.ok(activated(kind, await page.evaluate(activation, id), beneath), `${id}: a click after the guard lapsed activates the tab beneath`);
          return true;
        });

        // The pointer leaving the arrow lifts the guard at once; back again, a click activates the tab beneath.
        await toStart(page, row);
        const spot = await pressToEnd(page, row, click);
        await page.mouse.move(1, 1);
        assert.equal(await guarded(page, id, end), false, `${id}: leaving the arrow lifts the guard`);
        await page.mouse.move(spot.x, spot.y);
        const beneath = await page.evaluate(tabAt, [id, spot]);
        await page.evaluate(() => { location.hash = ''; });
        await click(spot);
        await page.waitForFunction(isActivated, [id, kind, beneath]);

        // After an arrow press that stops short of the end, an end reached by the keyboard or a wheel leaves no guard.
        await toStart(page, row);
        await click(await centre(page.locator(arrow)));
        await page.waitForFunction(([id, end]) => document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-scroll-${end === 'after' ? 'before' : 'after'}`), [id, end]);
        const reached = ([id, end]) => !document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-scroll-${end}`);
        if (kind === 'tabs') {
          await page.locator(`#${id} .muxui-tabs__tab`).first().focus();
          await page.keyboard.press('End');
          await page.waitForFunction(reached, [id, end]);
          await awaitFontsAndFrames(page);
          assert.equal(await guarded(page, id, end), false, `${id}: an end reached by the keyboard leaves no guard`);
          await toStart(page, row);
          await click(await centre(page.locator(arrow)));
        }
        const middle = await centre(page.locator(`#${id} .muxui-tabs__motion-overflow-viewport`));
        await page.mouse.move(middle.x, middle.y);
        const vertical = row.orientation === 'vertical';
        for (let turns = 0; turns < 10 && !(await page.evaluate(reached, [id, end])); turns += 1) {
          await page.mouse.wheel(vertical ? 0 : (row.dir === 'rtl' ? -400 : 400), vertical ? 400 : 0);
          await awaitFontsAndFrames(page);
        }
        await page.waitForFunction(reached, [id, end]);
        await awaitFontsAndFrames(page);
        assert.equal(await guarded(page, id, end), false, `${id}: an end reached by a wheel leaves no guard`);

        // A tap is guarded the same way, and the guard lapses 500ms after it.
        if (row.orientation === 'horizontal' && !row.dir) {
          await withinWindows(page, row, 'taps', async () => {
            const tap = (point) => page.touchscreen.tap(point.x, point.y);
            const tapSpot = await pressToEnd(page, row, tap);
            const armed = await state();
            await page.evaluate(() => { location.hash = ''; });
            const before = await page.evaluate(activation, id);
            await tap(tapSpot);
            const tapped = await state();
            if (armed.armed === null || tapped.press - armed.armed > GUARD_MS - MARGIN) return false;
            assert.deepEqual(await page.evaluate(activation, id), before, `${id}: a tap where the far arrow hid activates nothing`);
            await page.waitForFunction(unguardedAt, [id, end]);
            const tabBeneath = await page.evaluate(tabAt, [id, tapSpot]);
            await tap(tapSpot);
            await page.waitForFunction(isActivated, [id, kind, tabBeneath]);
            return true;
          });
        }
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
