import assert from 'node:assert/strict';
import { renderToString } from 'react-dom/server';
import { fixture } from '../fixtures/calendar-height-motion-browser-entry.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer, withDeadline } from './harness.mjs';

// The calendar height page and readers that the calendar-height-motion-*.test.mjs files share, and the check each runs for
// its kinds of calendar.

function geometry(page) {
  return page.locator('.muxui-calendar__grid').evaluate((grid) => {
    const body = grid.parentElement;
    const calendar = body.parentElement;
    return {
      body: body.getBoundingClientRect().height,
      grid: grid.getBoundingClientRect().height,
      calendar: calendar.getBoundingClientRect().height,
      popup: calendar.closest('.muxui-date-popover')?.getBoundingClientRect().height,
      height: body.style.height,
      overflow: calendar.style.overflow,
      transform: getComputedStyle(grid).transform,
      rows: grid.querySelectorAll('tbody tr').length,
    };
  });
}

async function settled(page, previous) {
  await withDeadline(page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))), 5000, 'two frames after the calendar changed');
  if (previous) {
    const samples = await withDeadline(page.locator('.muxui-calendar__grid').evaluate(async (grid) => {
      const samples = [];
      while (grid.parentElement.style.height) {
        samples.push(grid.parentElement.getBoundingClientRect().height);
        await new Promise(requestAnimationFrame);
      }
      return samples;
    }), 10_000, "the calendar's height spring settling");
    const target = (await geometry(page)).grid;
    assert.ok(samples.every((height) => height >= Math.min(previous.body, target) - 0.5 && height <= Math.max(previous.body, target) + 0.5), 'spring settles without height overshoot');
  }
  await page.waitForFunction(() => !document.querySelector('.muxui-calendar__grid').parentElement.style.height);
  const result = await geometry(page);
  assert.ok(Math.abs(result.body - result.grid) < 1, `body returns to natural grid height: ${JSON.stringify(result)}`);
  assert.equal(result.overflow, '', 'temporary clipping is removed');
  assert.equal(result.transform, 'none', 'dates are never scaled');
  return result;
}

async function navigate(page, direction) {
  await page.locator(`.muxui-calendar__${direction}`).click();
}

// Records every frame from before the click: a stalled runner can finish the spring between polls, but not between frames.
async function recordFrames(page, previous, growing) {
  await page.evaluate(({ previous, growing }) => {
    const recorder = { frames: [], stopped: false };
    const record = () => {
      const grid = document.querySelector('.muxui-calendar__grid');
      const body = grid.parentElement;
      const calendar = body.parentElement;
      const height = body.getBoundingClientRect().height;
      const target = grid.getBoundingClientRect().height;
      recorder.frames.push({
        body: height,
        calendar: calendar.getBoundingClientRect().height,
        popup: calendar.closest('.muxui-date-popover')?.getBoundingClientRect().height,
        overflow: calendar.style.overflow,
        midFlight: Boolean(body.style.height) && (growing
          ? height > previous + 1 && height < target - 1
          : height < previous - 1 && height > target + 1),
      });
      if (!recorder.stopped) requestAnimationFrame(record);
    };
    window.heightRecorder = recorder;
    record();
  }, { previous: previous.body, growing });
}

async function inFlight(page, previous) {
  const frames = await page.evaluate(() => {
    window.heightRecorder.stopped = true;
    return window.heightRecorder.frames;
  });
  const midFlight = frames.filter((frame) => frame.midFlight);
  assert.ok(midFlight.length > 0, 'month height passes through intermediate heights');
  for (const frame of midFlight) {
    assert.equal(frame.overflow, 'clip');
    const change = frame.body - previous.body;
    assert.ok(Math.abs((frame.calendar - previous.calendar) - change) < 1, 'visible calendar border follows body height');
    if (previous.popup) assert.ok(Math.abs((frame.popup - previous.popup) - change) < 1, 'visible popup border follows calendar height');
  }
}

// An interruption must land mid-motion, which the 600ms spring can finish before a stalled runner gets there, so it
// runs slowed. The slowed spring outlasts any wait below, so a growth that ends inside one was cut by the interruption.
const SLOWED_RESIZE = '30s';
const INTERRUPTION_WAIT = 5_000;

async function growUntilMidFlight(page, previous) {
  const slow = (on) => page.evaluate(({ on, duration }) => {
    const style = document.documentElement.style;
    if (on) style.setProperty('--muxui-semantic-motion-content-resize-duration', duration);
    else style.removeProperty('--muxui-semantic-motion-content-resize-duration');
  }, { on, duration: SLOWED_RESIZE });
  await slow(true);
  await recordFrames(page, previous, true);
  await navigate(page, 'next');
  await page.waitForFunction(() => window.heightRecorder.frames.some((frame) => frame.midFlight));
  await slow(false);
  await inFlight(page, previous);
}

function documentHtml(kind) {
  return pageShell({ attributes: 'data-muxui-motion="full" data-muxui-color-scheme="light"', head: '<link rel="stylesheet" href="/packages/react/generated/styles.css">', bodyAttributes: `data-kind="${kind}" style="margin:80px;background:var(--muxui-semantic-surface-canvas)"`, body: `<div id="root">${renderToString(fixture(kind))}</div>`, entry: '/packages/react/test/fixtures/calendar-height-motion-browser-entry.mjs' });
}

/** Opens each of `kinds` (calendar, range, picker, range-picker) and checks its month height motion. */
export async function checkKinds(kinds) {
  const { url, close } = await startServer({
    root: 'repository',
    entries: ['packages/react/test/fixtures/calendar-height-motion-browser-entry.mjs'],
    pages: Object.fromEntries(['calendar', 'range', 'picker', 'range-picker'].map((kind) => [`/calendar-height/${kind}`, () => documentHtml(kind)])),
  });
  let browser;
  try {
    browser = await launchBrowser();
    for (const kind of kinds) {
      const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, locale: 'en-US', reducedMotion: 'no-preference' });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${url}/calendar-height/${kind}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.muxuiCalendarHeightHydrated === 'true')
        .catch((error) => assert.fail(`${kind}: the fixture did not hydrate: ${error.message}; page errors: ${errors.join(' | ')}`));
      await awaitFontsAndFrames(page);
      if (kind === 'range-picker') await page.evaluate(() => { document.body.style.marginTop = '600px'; });
      if (kind.includes('picker')) {
        await page.locator('.muxui-date-trigger').click();
        await page.locator('.muxui-calendar__grid').waitFor();
        await page.waitForFunction(() => document.querySelector('.muxui-date-popover').getAnimations().every((animation) => animation.playState === 'finished'));
        assert.match(await page.locator('.muxui-date-popover').getAttribute('data-muxui-state-placement'), kind === 'range-picker' ? /top/u : /bottom/u);
      }
      if (kind === 'calendar') {
        await page.evaluate(() => document.documentElement.style.setProperty('--muxui-semantic-motion-content-resize-transition-spring-visual-duration', '2s'));
      }
      const initial = await settled(page);
      assert.equal(initial.rows, 4, `${kind}: February has four rows and no initial height animation`);
      const firstResizeStarted = kind === 'calendar' ? Date.now() : null;
      await recordFrames(page, initial, true);
      await navigate(page, 'next');
      const march = await settled(page, initial);
      if (firstResizeStarted !== null) {
        assert.ok(Date.now() - firstResizeStarted > 2_000, 'calendar resize runs the spring at its overridden visual duration');
      }
      await inFlight(page, initial);
      assert.equal(march.rows, 5);
      assert.ok(march.calendar > initial.calendar);
      await navigate(page, 'next');
      assert.equal((await geometry(page)).height, '', 'same-height months do not animate');
      const april = await settled(page);
      await recordFrames(page, april, true);
      await navigate(page, 'next');
      const may = await settled(page, april);
      await inFlight(page, april);
      assert.equal(may.rows, 6);
      await recordFrames(page, may, false);
      await navigate(page, 'previous');
      await settled(page, may);
      await inFlight(page, may);

      // Redirect an active growth back toward the smaller month.
      await growUntilMidFlight(page, april);
      const beforeRedirect = await geometry(page);
      await page.locator('.muxui-calendar__previous').evaluate((button) => button.click());
      const redirected = await geometry(page);
      assert.ok(Math.abs(redirected.body - beforeRedirect.body) < 8, 'rapid navigation starts at the visible height');
      await settled(page);
      assert.ok(Math.abs((await geometry(page)).body - april.body) < 1);

      // A nested trigger scope must also reach portaled popup calendars.
      await growUntilMidFlight(page, april);
      await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
      await page.waitForFunction(() => !document.querySelector('.muxui-calendar__grid').parentElement.style.height, undefined, { timeout: INTERRUPTION_WAIT });
      assert.equal((await settled(page)).rows, 6);
      await navigate(page, 'previous');
      assert.equal((await geometry(page)).height, '');
      await page.evaluate(() => document.getElementById('root').removeAttribute('data-muxui-motion'));
      assert.equal((await geometry(page)).height, '', 'restoring motion does not replay height changes');
      await growUntilMidFlight(page, april);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForFunction(() => !document.querySelector('.muxui-calendar__grid').parentElement.style.height, undefined, { timeout: INTERRUPTION_WAIT });
      await navigate(page, 'previous');
      assert.equal((await geometry(page)).height, '', 'system reduced motion changes height immediately');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
      await navigate(page, 'next');
      assert.equal((await geometry(page)).height, '', 'a reduced scope also changes the month without animating');
      await page.evaluate(() => document.getElementById('root').removeAttribute('data-muxui-motion'));

      for (const theme of ['light', 'dark']) {
        await page.evaluate((theme) => document.documentElement.setAttribute('data-muxui-color-scheme', theme), theme);
        await page.locator('.muxui-calendar, .muxui-range-calendar').screenshot({ path: `/tmp/muxui-calendar-height-${kind}-${theme}.png` });
      }
      await page.locator('.muxui-calendar__next').focus();
      await page.keyboard.press('Enter');
      await settled(page);
      assert.equal(await page.locator('.muxui-calendar__next').evaluate((button) => document.activeElement === button), true, 'keyboard navigation keeps focus');
      if (kind.includes('picker')) {
        await page.keyboard.press('Escape');
        await page.locator('.muxui-date-popover').waitFor({ state: 'detached' });
        // RAC restores trigger focus in the frame after the popup unmounts, not when its node detaches.
        await page.waitForFunction(() => document.activeElement?.matches('.muxui-date-trigger'));
        await page.locator('.muxui-date-trigger').click();
        await page.locator('.muxui-calendar__grid').waitFor();
      }
      await page.locator('.muxui-calendar__previous').evaluate((button) => button.click());
      await page.waitForFunction(() => document.querySelector('.muxui-calendar__grid').parentElement.style.height);
      await page.evaluate(() => {
        window.removedCalendarBody = document.querySelector('.muxui-calendar__grid').parentElement;
        window.unmountCalendar();
      });
      // Outlast the height animation to prove unmount stopped it; there is no event to wait for.
      await page.waitForTimeout(650);
      assert.equal(await page.evaluate(() => window.removedCalendarBody.style.height), '', 'unmount stops all later height writes');
      assert.deepEqual(errors, [], `${kind}: no hydration, observer, or runtime errors`);
      await page.close();
    }
  } finally {
    await browser?.close();
    await close();
  }
}
