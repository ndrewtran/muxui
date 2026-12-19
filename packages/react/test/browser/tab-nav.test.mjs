import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { TabNavFixture } from '../fixtures/tab-nav-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { assertJumped, assertTravelled, travel } from './hover-layer-probes.mjs';

// TabNav: a nav of links in the Tabs structure, moved by TabsMotion. One server-rendered page is opened twice: without
// its script, for the static first paint, and hydrated, for semantics, routing, motion and overflow.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const STATE_DURATIONS = ['--muxui-semantic-motion-state-duration', '--muxui-semantic-motion-state-transition-duration', '--muxui-semantic-motion-state-transition-spring-visual-duration'];

function documentHtml(entry) {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(TabNavFixture)));
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: '<link rel="stylesheet" href="/generated/styles.css">', bodyAttributes: 'style="margin: 32px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong);"', body, entry });
}

const setStateDuration = (page, duration) => page.evaluate(({ properties, value }) => {
  for (const property of properties) {
    if (value) document.documentElement.style.setProperty(property, value);
    else document.documentElement.style.removeProperty(property);
  }
}, { properties: STATE_DURATIONS, value: duration });

/**
 * Moves TabNav `id` to `value` and samples its indicator every frame until it rests on the new current link: on the
 * label for underline, on the link for the filled variants, along `axis` (left across a row, top down a column).
 */
function slide(page, id, value, axis, onLabel) {
  return page.evaluate(async ({ id, value, axis, onLabel }) => {
    const root = document.getElementById(id);
    const indicator = root.querySelector('.muxui-tabs__motion-underline');
    const read = () => indicator.getBoundingClientRect()[axis];
    const start = read();
    window.__tabNavSet(id, value);
    const samples = [];
    const deadline = performance.now() + 4000;
    while (performance.now() < deadline) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const link = root.querySelector('[aria-current="page"]');
      const end = (onLabel ? link.querySelector('.muxui-tabs__tab-label') : link).getBoundingClientRect()[axis];
      samples.push({ at: read(), end, current: link.textContent });
      if (samples.length > 2 && samples.slice(-2).every((sample) => Math.abs(sample.at - end) < 0.5)) break;
    }
    return { start, samples };
  }, { id, value, axis, onLabel });
}

function assertSlid({ start, samples }, current, message) {
  const last = samples.at(-1);
  assert.equal(last.current, current, `${message}: the new link is current`);
  assert.ok(Math.abs(last.at - last.end) < 0.5, `${message}: the indicator rests on the new link (${last.at} vs ${last.end})`);
  const [low, high] = [Math.min(start, last.end), Math.max(start, last.end)];
  assert.ok(high - low > 8, `${message}: the links are apart`);
  assert.ok(samples.some(({ at }) => at > low + 1 && at < high - 1), `${message}: the indicator passes between the links`);
}

function assertJumpedTo({ start, samples }, current, message) {
  const last = samples.at(-1);
  assert.equal(last.current, current, `${message}: the new link is current`);
  const [low, high] = [Math.min(start, last.end), Math.max(start, last.end)];
  assert.deepEqual(samples.filter(({ at }) => at > low + 0.5 && at < high - 0.5), [], `${message}: no frame between the links`);
}

for (const engine of browserEngines()) {
  test(`TabNav is a nav of links that looks and moves like Tabs in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['test/fixtures/tab-nav-browser-entry.mjs'],
      pages: { '/static.html': () => documentHtml(), '/tab-nav.html': () => documentHtml('/test/fixtures/tab-nav-browser-entry.mjs') },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

      // Static first paint: server markup with no script draws the current link as the selected tab.
      await page.goto(`${url}/static.html`, { waitUntil: 'load' });
      await awaitFontsAndFrames(page);
      const still = await page.evaluate(() => {
        const paint = (id) => {
          const links = [...document.querySelectorAll(`#${id} .muxui-tab-nav__link`)];
          return links.map((link) => {
            const label = getComputedStyle(link.querySelector('.muxui-tabs__tab-label'), '::after');
            const own = getComputedStyle(link, '::after');
            return { current: link.getAttribute('aria-current') === 'page', background: getComputedStyle(link).backgroundColor, labelMark: label.content !== 'none' ? label.backgroundColor : null, ownMark: own.content !== 'none' ? own.backgroundColor : null };
          });
        };
        return { ready: document.querySelectorAll('[data-muxui-tabs-ready]').length, segment: paint('segment'), pill: paint('pill'), overflow: paint('overflow'), underline: paint('underline'), vertical: paint('underline-vertical') };
      });
      assert.equal(still.ready, 0, 'no motion runs without the script');
      for (const variant of ['segment', 'pill', 'overflow']) {
        const fills = still[variant].map(({ current, background }) => [current, background !== 'rgba(0, 0, 0, 0)']);
        assert.deepEqual(fills.filter(([current, filled]) => current !== filled), [], `${variant}: only the current link has the selected fill`);
        assert.equal(fills.filter(([current]) => current).length, 1, `${variant}: one link is current`);
      }
      assert.ok(still.underline[0].labelMark && still.underline[0].labelMark !== 'rgba(0, 0, 0, 0)', 'underline: the current label carries the mark');
      assert.equal(still.underline[1].labelMark, null, 'underline: another label carries none');
      assert.ok(still.vertical[0].ownMark && still.vertical[0].ownMark !== 'rgba(0, 0, 0, 0)', 'vertical underline: the current link carries the mark on its end edge');

      // Hydrated.
      await page.goto(`${url}/tab-nav.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.tabNavHydrated === 'true' && document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === 7);
      await awaitFontsAndFrames(page);
      await page.evaluate(() => { window.__kept = true; });

      // Semantics: a named landmark of links, one current, no tab roles.
      const nav = page.getByRole('navigation', { name: 'underline sections' });
      assert.equal(await nav.count(), 1);
      assert.deepEqual(await nav.getByRole('link').evaluateAll((links) => links.map((link) => [link.getAttribute('href'), link.getAttribute('aria-current')])), [['/underline/queue/open', 'page'], ['/underline/queue/assigned', null], ['/underline/queue/closed', null]]);
      assert.equal(await page.locator('[role="tab"], [role="tablist"], [role="tabpanel"]').count(), 0);

      // Tab moves link to link; an arrow key moves nothing. WebKit reaches links with Alt+Tab.
      const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
      await page.evaluate(() => document.activeElement?.blur());
      const focused = [];
      const rings = [];
      for (let step = 0; step < 4; step += 1) {
        await page.keyboard.press(tab);
        focused.push(await page.evaluate(() => `${document.activeElement.closest('nav')?.id} ${document.activeElement.textContent}`));
        rings.push(await page.evaluate(() => {
          const style = getComputedStyle(document.activeElement);
          return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0 || style.boxShadow !== 'none';
        }));
      }
      assert.deepEqual(focused, ['underline Open', 'underline Assigned to me', 'underline Closed', 'segment Open']);
      // The current link of underline and of segment (the first and the last stop) and the others each show a focus ring.
      assert.deepEqual(rings, [true, true, true, true], 'every focused link shows a ring');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Open', 'arrow keys do not rove');

      // Overflow: the arrows show, and the current link, the last of eight in a narrow row, is scrolled into view on mount.
      // The scroll is animated, so each check waits for it to settle with the link in view.
      const inView = () => page.waitForFunction(() => {
        const viewport = document.querySelector('#overflow .muxui-tabs__motion-overflow-viewport').getBoundingClientRect();
        const link = document.querySelector('#overflow [aria-current="page"]').getBoundingClientRect();
        return link.left >= viewport.left - 1 && link.right <= viewport.right + 1;
      }, null, { timeout: 5000 });
      assert.equal(await page.locator('#overflow .muxui-tabs__motion-edge').count(), 2, 'overflow shows both arrows');
      await inView();

      // Hover: one layer follows the pointer between links.
      await setStateDuration(page, '160ms');
      const hover = { page, layer: '#underline .muxui-tabs__hover', items: '#underline .muxui-tab-nav__link' };
      assertTravelled(await travel(hover, 0, 1), 'underline hover');
      await page.mouse.move(0, 0);

      // Navigation: with MuxProvider's navigate, a click goes through the router and the page stays.
      await page.locator('#underline .muxui-tab-nav__link').nth(2).click();
      await page.waitForFunction(() => document.querySelector('#underline [aria-current="page"]')?.textContent === 'Closed');
      assert.deepEqual(await page.evaluate(() => [window.__tabNavNavigations, location.pathname, window.__kept]), [['/underline/queue/closed'], '/tab-nav.html', true]);
      // Without a provider, a link is an ordinary link.
      await page.locator('#plain .muxui-tab-nav__link').nth(1).click();
      await page.waitForFunction(() => location.hash === '#plain-assigned');
      assert.deepEqual(await page.evaluate(() => window.__tabNavNavigations), ['/underline/queue/closed']);
      await page.mouse.move(0, 0);

      // Motion: a new value slides the indicator, across a row and down a column.
      await setStateDuration(page, '600ms');
      assertSlid(await slide(page, 'underline', 'open', 'left', true), 'Open', 'underline');
      assertSlid(await slide(page, 'segment', 'closed', 'left', false), 'Closed', 'segment');
      assertSlid(await slide(page, 'underline-vertical', 'closed', 'top', true), 'Closed', 'vertical underline');
      assertSlid(await slide(page, 'segment-vertical', 'closed', 'top', false), 'Closed', 'vertical segment');

      // Overflow: a new value scrolls the current link into view.
      await page.evaluate(() => window.__tabNavSet('overflow', 'one'));
      await page.waitForFunction(() => document.querySelector('#overflow [aria-current="page"]')?.textContent === 'One');
      await inView();

      // Reduced motion: the indicator and the hover layer jump.
      await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
      await page.waitForFunction(() => document.querySelector('#underline .muxui-tabs__motion')?.hasAttribute('data-muxui-tabs-reduced') && document.querySelector('#underline .muxui-tabs__hover')?.hasAttribute('data-muxui-hover-reduced'));
      assertJumpedTo(await slide(page, 'underline', 'closed', 'left', true), 'Closed', 'reduced underline');
      assertJumpedTo(await slide(page, 'segment-vertical', 'open', 'top', false), 'Open', 'reduced vertical segment');
      assertJumped(await travel(hover, 0, 1), 'reduced underline hover');
      await setStateDuration(page);

      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
