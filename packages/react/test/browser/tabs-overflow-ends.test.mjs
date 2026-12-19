import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { OVERFLOW_ROWS, OverflowEndsFixture } from '../fixtures/tabs-overflow-ends-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// The overflow variant's arrows, for Tabs and TabNav, across, down and right to left. A row that fits has no arrows
// and reserves no room for them; a row that overflows shows an arrow, and clips the tabs under it, only at an end it
// can scroll towards; the arrows overlay the row, so neither hydration nor an arrow appearing moves a tab. One
// server-rendered page is served twice: /static.html without its script, and /overflow-ends.html hydrated.

const ENTRY = '/test/fixtures/tabs-overflow-ends-browser-entry.mjs';

function documentHtml(entry) {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(OverflowEndsFixture)));
  return pageShell({
    attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
    head: '<link rel="stylesheet" href="/generated/styles.css"><style>.muxui-tabs__panels { display: none; } .overflow-ends-vertical .muxui-tabs { block-size: 12rem; }</style>',
    bodyAttributes: 'style="margin: 0; padding: 16px; background: var(--muxui-semantic-surface-canvas)"',
    body,
    entry,
  });
}

// Serialized into the page. Each row's geometry along its scroll axis, in the row's reading direction: `start` is the
// end the row begins at (the right in a right-to-left row), `far` the other one, and every offset is measured inward
// from the rail's matching edge.
function readRow(id) {
  const root = document.getElementById(id);
  const motion = root.querySelector('.muxui-tabs__motion');
  const viewport = motion.querySelector('.muxui-tabs__motion-overflow-viewport');
  const vertical = motion.dataset.muxuiStateOrientation === 'vertical';
  const rtl = !vertical && getComputedStyle(motion).direction === 'rtl';
  const rail = motion.getBoundingClientRect();
  // Physical sides, so a right-to-left row starts at its right.
  const [startSide, farSide] = vertical ? ['top', 'bottom'] : rtl ? ['right', 'left'] : ['left', 'right'];
  const inset = (rect, side) => (side === 'left' || side === 'top' ? rect[side] - rail[side] : rail[side] - rect[side]);
  const tabs = [...motion.querySelectorAll('.muxui-tabs__tab')].map((tab) => tab.getBoundingClientRect());
  const style = getComputedStyle(viewport);
  const clipValues = style.clipPath === 'none' ? [0, 0, 0, 0] : style.clipPath.match(/-?[\d.]+/gu).map(Number);
  const [top, right = top, bottom = top, left = right] = clipValues;
  const clip = { top, right, bottom, left };
  const edges = Object.fromEntries([...motion.querySelectorAll(':scope > .muxui-tabs__motion-edge')].map((edge) => {
    const rect = edge.getBoundingClientRect();
    const side = edge.className.match(/muxui-tabs__motion-edge--(left|right|before|after)/u)[1];
    const physical = { before: 'top', after: 'bottom' }[side] ?? side;
    return [physical === startSide ? 'start' : 'far', {
      visible: getComputedStyle(edge).visibility === 'visible',
      // How far the arrow reaches in from its end of the rail.
      reach: { left: rect.right - rail.left, top: rect.bottom - rail.top, right: rail.right - rect.left, bottom: rail.bottom - rect.top }[physical],
    }];
  }));
  return {
    overflowing: motion.hasAttribute('data-muxui-tabs-overflow'),
    scrollable: (vertical ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth) > 1,
    edges,
    padding: ['top', 'right', 'bottom', 'left'].map((side) => style[`padding-${side}`]),
    listPadding: parseFloat(getComputedStyle(motion.querySelector('.muxui-tabs__list'))[`padding-${startSide}`]),
    clip: { start: clip[startSide], far: clip[farSide] },
    firstTab: inset(tabs[0], startSide),
    lastTab: inset(tabs.at(-1), farSide),
  };
}

// Serialized into the page. Scrolls row `id` by `distance` towards its far end, or to the far end for Infinity, or back
// to its start for 0, and returns each tab's position along the axis just before and just after.
function scrollRow([id, distance]) {
  const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
  const viewport = motion.querySelector('.muxui-tabs__motion-overflow-viewport');
  const vertical = motion.dataset.muxuiStateOrientation === 'vertical';
  const sign = !vertical && getComputedStyle(motion).direction === 'rtl' ? -1 : 1;
  const read = () => [...motion.querySelectorAll('.muxui-tabs__tab')].map((tab) => tab.getBoundingClientRect()[vertical ? 'top' : 'left']);
  const before = read();
  const max = vertical ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth;
  const current = Math.abs(vertical ? viewport.scrollTop : viewport.scrollLeft);
  const target = distance === Infinity ? max : distance === 0 ? 0 : current + distance;
  if (vertical) viewport.scrollTop = target;
  else viewport.scrollLeft = sign * target;
  return { before, after: read() };
}

// Serialized into the page. Each tab's position along row `id`'s axis, as scrollRow reports it.
function tabPositions(id) {
  const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
  const vertical = motion.dataset.muxuiStateOrientation === 'vertical';
  return [...motion.querySelectorAll('.muxui-tabs__tab')].map((tab) => tab.getBoundingClientRect()[vertical ? 'top' : 'left']);
}

// Serialized into the page. Which tab is selected in row `id`, and the page's hash, which a TabNav link navigates.
function activation(id) {
  const tabs = [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)];
  return { selected: tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'), hash: location.hash };
}

// Serialized into the page. The tab of row `id` under a point, by index, with the hash its link goes to.
function tabAt([id, { x, y }]) {
  const tab = document.elementFromPoint(x, y)?.closest('.muxui-tabs__tab');
  return tab && { index: [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)].indexOf(tab), hash: tab.getAttribute('href') };
}

// Whether `after` is the activation of `tab`: Tabs selects it, and a TabNav link navigates to its hash.
const activated = (kind, after, tab) => (kind === 'tabs' ? after.selected === tab.index : after.hash === tab.hash);

const centre = (locator) => locator.evaluate((node) => {
  const rect = node.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
});

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.75, `${message} (${actual}, wanted ${expected})`);
const ends = (page, id) => page.evaluate((id) => {
  const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
  return [motion.hasAttribute('data-muxui-tabs-scroll-before'), motion.hasAttribute('data-muxui-tabs-scroll-after')];
}, id);

for (const engine of browserEngines()) {
  test(`an overflow row reserves no room for arrows it does not show in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: [ENTRY.slice(1)],
      pages: { '/static.html': () => documentHtml(), '/overflow-ends.html': () => documentHtml(ENTRY) },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 422, height: 1600 } });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

      // No script: no arrows and no gutter, so every row starts its first tab at the rail's padding and an overflowing
      // row scrolls natively.
      await page.goto(`${url}/static.html`, { waitUntil: 'load' });
      await page.waitForSelector('.muxui-tabs__motion');
      await awaitFontsAndFrames(page);
      const statics = {};
      for (const { id, count } of OVERFLOW_ROWS) {
        const row = await page.evaluate(readRow, id);
        statics[id] = row;
        assert.deepEqual(Object.keys(row.edges), [], `${id}: no arrows without the script`);
        assert.deepEqual(row.padding, ['0px', '0px', '0px', '0px'], `${id}: no gutter without the script`);
        assert.deepEqual(row.clip, { start: 0, far: 0 }, `${id}: nothing clipped without the script`);
        near(row.firstTab, row.listPadding, `${id}: the first tab starts at the rail's padding without the script`);
        assert.equal(row.scrollable, count > 2, `${id}: ${count > 2 ? 'scrolls natively' : 'fits'}`);
      }

      await page.goto(`${url}/overflow-ends.html`, { waitUntil: 'load' });
      await page.waitForFunction((count) => document.documentElement.dataset.overflowEndsHydrated === 'true'
        && document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, OVERFLOW_ROWS.length);
      await awaitFontsAndFrames(page);

      for (const { id, count, kind, orientation, dir } of OVERFLOW_ROWS) {
        const row = await page.evaluate(readRow, id);
        near(row.firstTab, statics[id].firstTab, `${id}: hydrating leaves the first tab where it was`);
        if (count === 2) {
          assert.equal(row.overflowing, false, `${id}: a row that fits does not overflow`);
          assert.deepEqual(Object.keys(row.edges), [], `${id}: a row that fits has no arrows`);
          assert.deepEqual(row.padding, ['0px', '0px', '0px', '0px'], `${id}: a row that fits has no gutter`);
          assert.deepEqual(row.clip, { start: 0, far: 0 }, `${id}: a row that fits clips nothing`);
          near(row.firstTab, row.listPadding, `${id}: a row that fits starts its first tab at the rail's padding`);
          continue;
        }

        // At its start the row can scroll only towards its far end: that end's arrow shows and clips, the start's does not.
        assert.equal(row.overflowing, true, `${id}: overflows`);
        assert.deepEqual(row.padding, ['0px', '0px', '0px', '0px'], `${id}: the arrows take no layout room`);
        assert.deepEqual([row.edges.start.visible, row.edges.far.visible], [false, true], `${id}: at its start only the far arrow shows`);
        assert.equal(row.clip.start, 0, `${id}: nothing clipped at the start`);
        near(row.clip.far, row.edges.far.reach, `${id}: the far end clips the tabs at its arrow's inner edge`);

        // A scroll moves every tab by exactly its distance, and the start arrow appearing moves none of them.
        const moved = await page.evaluate(scrollRow, [id, 30]);
        moved.after.forEach((position, index) => near(moved.before[index] - position, dir === 'rtl' ? -30 : 30, `${id}: tab ${index} moved with the scroll`));
        await page.waitForFunction((id) => {
          const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
          return motion.hasAttribute('data-muxui-tabs-scroll-before') && motion.hasAttribute('data-muxui-tabs-scroll-after');
        }, id);
        await awaitFontsAndFrames(page);
        const middle = await page.evaluate(readRow, id);
        const vertical = orientation === 'vertical';
        const settled = await page.evaluate(tabPositions, id);
        settled.forEach((position, index) => near(position, moved.after[index], `${id}: tab ${index} stayed put as the start arrow appeared`));
        assert.deepEqual([middle.edges.start.visible, middle.edges.far.visible], [true, true], `${id}: mid-row both arrows show`);
        near(middle.clip.start, middle.edges.start.reach, `${id}: mid-row the start clips at its arrow's inner edge`);
        near(middle.clip.far, middle.edges.far.reach, `${id}: mid-row the far end clips at its arrow's inner edge`);

        // At the far end only the start's arrow shows, and the last tab ends at the rail's padding.
        await page.evaluate(scrollRow, [id, Infinity]);
        await page.waitForFunction(([id, farIsAfter]) => {
          const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
          return !motion.hasAttribute(`data-muxui-tabs-scroll-${farIsAfter ? 'after' : 'before'}`);
        }, [id, dir !== 'rtl']);
        await awaitFontsAndFrames(page);
        const end = await page.evaluate(readRow, id);
        assert.deepEqual([end.edges.start.visible, end.edges.far.visible], [true, false], `${id}: at its far end only the start arrow shows`);
        assert.equal(end.clip.far, 0, `${id}: nothing clipped at the far end`);
        near(end.lastTab, end.listPadding, `${id}: the last tab ends at the rail's padding`);

        // A focused arrow that reaches its end hides, and focus moves to the other arrow.
        await page.evaluate(scrollRow, [id, 0]);
        await page.waitForFunction(([id, startIsBefore]) => !document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-scroll-${startIsBefore ? 'before' : 'after'}`), [id, dir !== 'rtl']);
        const farArrow = `#${id} .muxui-tabs__motion > .muxui-tabs__motion-edge--${vertical ? 'after' : dir === 'rtl' ? 'left' : 'right'}`;
        const startArrow = `#${id} .muxui-tabs__motion > .muxui-tabs__motion-edge--${vertical ? 'before' : dir === 'rtl' ? 'right' : 'left'}`;
        await page.locator(farArrow).focus();
        for (let presses = 0; presses < 6 && (await ends(page, id))[dir === 'rtl' ? 0 : 1]; presses += 1) {
          await page.keyboard.press('Enter');
          await awaitFontsAndFrames(page);
        }
        await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), startArrow);
        assert.equal(await page.locator(startArrow).isVisible(), true, `${id}: the arrow that took focus shows`);
        await page.evaluate(scrollRow, [id, 0]);
        await page.waitForFunction(([id, startIsBefore]) => !document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-scroll-${startIsBefore ? 'before' : 'after'}`), [id, dir !== 'rtl']);

        // Clicking the far arrow until its end is reached hides it under the pointer. The next click there reaches no tab,
        // and none is selected or followed; once the pointer has left and come back, a click activates the tab beneath.
        const spot = await centre(page.locator(farArrow));
        for (let clicks = 0; clicks < 6 && (await ends(page, id))[dir === 'rtl' ? 0 : 1]; clicks += 1) {
          await page.mouse.click(spot.x, spot.y);
          await awaitFontsAndFrames(page);
        }
        const unguarded = await page.evaluate(activation, id);
        await page.mouse.click(spot.x, spot.y);
        await awaitFontsAndFrames(page);
        assert.deepEqual(await page.evaluate(activation, id), unguarded, `${id}: a click where the far arrow hid activates nothing`);
        await page.mouse.move(1, 1);
        await page.mouse.move(spot.x, spot.y);
        const beneath = await page.evaluate(tabAt, [id, spot]);
        assert.ok(beneath && beneath.index > 0, `${id}: a tab lies where the arrow was`);
        await page.mouse.click(spot.x, spot.y);
        await page.waitForFunction(([id, kind, tab]) => {
          const tabs = [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)];
          return kind === 'tabs' ? tabs[tab.index].getAttribute('aria-selected') === 'true' : location.hash === tab.hash;
        }, [id, kind, beneath]);
        assert.ok(activated(kind, await page.evaluate(activation, id), beneath), `${id}: after the pointer left, a click activates the tab beneath`);
        await page.evaluate(scrollRow, [id, 0]);
        await page.waitForFunction(([id, startIsBefore]) => !document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute(`data-muxui-tabs-scroll-${startIsBefore ? 'before' : 'after'}`), [id, dir !== 'rtl']);

        // Each tab the keyboard selects is revealed clear of the arrows. TabNav's links take no arrow keys. The page's
        // locale reads left to right, so ArrowRight moves on in the right-to-left row too.
        if (kind !== 'tabs') continue;
        const key = vertical ? 'ArrowDown' : 'ArrowRight';
        await page.locator(`#${id} .muxui-tabs__tab`).first().focus();
        for (let index = 1; index < count; index += 1) {
          await page.keyboard.press(key);
          await page.waitForFunction(([id, index]) => document.querySelectorAll(`#${id} .muxui-tabs__tab`)[index].getAttribute('aria-selected') === 'true', [id, index]);
          await awaitFontsAndFrames(page);
          const clearance = await page.evaluate(([id, index]) => {
            const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
            const vertical = motion.dataset.muxuiStateOrientation === 'vertical';
            const tab = motion.querySelectorAll('.muxui-tabs__tab')[index].getBoundingClientRect();
            return [...motion.querySelectorAll(':scope > .muxui-tabs__motion-edge')]
              .filter((edge) => getComputedStyle(edge).visibility === 'visible')
              .map((edge) => {
                const arrow = edge.getBoundingClientRect();
                return vertical
                  ? Math.max(arrow.top - tab.bottom, tab.top - arrow.bottom)
                  : Math.max(arrow.left - tab.right, tab.left - arrow.right);
              });
          }, [id, index]);
          assert.ok(clearance.every((gap) => gap >= -0.5), `${id}: selected tab ${index} is clear of the arrows (${clearance})`);
        }
      }
      // A tap where the far arrow has just hidden reaches no tab either; with no pointer resting there, the guard lapses.
      const touch = await browser.newPage({ viewport: { width: 422, height: 1600 }, hasTouch: true });
      touch.on('pageerror', (error) => errors.push(error.message));
      await touch.goto(`${url}/overflow-ends.html`, { waitUntil: 'load' });
      await touch.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, OVERFLOW_ROWS.length);
      await awaitFontsAndFrames(touch);
      for (const { id, kind } of OVERFLOW_ROWS.filter((row) => row.count > 2 && row.orientation === 'horizontal' && !row.dir)) {
        const spot = await centre(touch.locator(`#${id} .muxui-tabs__motion > .muxui-tabs__motion-edge--right`));
        for (let taps = 0; taps < 6 && (await ends(touch, id))[1]; taps += 1) {
          await touch.touchscreen.tap(spot.x, spot.y);
          await awaitFontsAndFrames(touch);
        }
        const unguarded = await touch.evaluate(activation, id);
        await touch.touchscreen.tap(spot.x, spot.y);
        await awaitFontsAndFrames(touch);
        assert.deepEqual(await touch.evaluate(activation, id), unguarded, `${id}: a tap where the far arrow hid activates nothing`);
        await touch.waitForFunction((id) => !document.getElementById(id).querySelector('.muxui-tabs__motion').hasAttribute('data-muxui-tabs-guard-after'), id);
        const beneath = await touch.evaluate(tabAt, [id, spot]);
        await touch.touchscreen.tap(spot.x, spot.y);
        await touch.waitForFunction(([id, kind, tab]) => {
          const tabs = [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)];
          return kind === 'tabs' ? tabs[tab.index].getAttribute('aria-selected') === 'true' : location.hash === tab.hash;
        }, [id, kind, beneath]);
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
