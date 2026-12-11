import assert from 'node:assert/strict';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer, withDeadline } from './harness.mjs';
import { pollUntil, settleMotion, warmUpServer } from './grid-list-probes.mjs';

// The fixture and the start-up that the virtualizer-grid-*.test.mjs files share. Each test file picks its own engines.
//
// Cross-engine proof for <Virtualizer layout="grid"> around a GridList of
// poster-like cards: 1,003 items with a 2:3 placeholder image, titles from one to
// twelve words, a nested Mux Link and Button, and three disabled items (5, 12 and
// 700). No column count the cases use divides 1,003, so the last grid row is
// always partial. The `count` option also loads 1 or 7 cards, a collection
// smaller than its column count.
//
// The fixture loads with a JSON `config`, in a `bounded` scroller (the GridList
// has a block size) or an unbounded `page` variant that the window scrolls.

export const COUNT = 1003;
export const DISABLED = [5, 12, 700];

const entry = `
import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { GridList, Virtualizer } from '/src/collections.mjs';
import { Button } from '/src/button.ts';
import { Link } from '/src/components.ts';

const h = React.createElement;
const { mode = 'bounded', hydrate = false, count = ${COUNT}, initial = count, height = 560, selectionMode = 'single', controlled = false, withAction = false, disabled = ${JSON.stringify(DISABLED)}, className, options = {} } = JSON.parse(new URLSearchParams(location.search).get('config') ?? '{}');
const disabledIds = new Set(disabled.map(String));
const words = ['Midnight', 'Harbour', 'Signal', 'Paper', 'Lantern', 'Orchard', 'Static', 'Meridian', 'Cinder', 'Atlas'];
const wordCounts = [1, 2, 4, 3, 7, 2, 12];
const title = (index) => Array.from({ length: wordCounts[index % wordCounts.length] }, (_, offset) => words[(index + offset * 3) % words.length]).join(' ') + ' ' + index;

window.__events = [];
const log = (...entry) => window.__events.push(entry);
const grid = () => document.querySelector('[role="grid"]');
// The rect rows are scrolled through: the scroller's, or the window's clipped by the grid.
const viewport = () => {
  const root = grid();
  const box = root.getBoundingClientRect();
  if (mode === 'bounded') return { top: box.top + root.clientTop, bottom: box.top + root.clientTop + root.clientHeight };
  return { top: Math.max(0, box.top), bottom: Math.min(innerHeight, box.bottom) };
};

// Names the focused card, plus the nested control when focus is inside one.
window.__focus = () => {
  const node = document.activeElement;
  const row = node?.closest?.('[role="row"]');
  if (!row) return node?.id || node?.tagName?.toLowerCase() || 'none';
  const card = row.querySelector('[data-card]')?.dataset.card;
  return node === row ? card : card + ':' + node.tagName.toLowerCase();
};
window.__selected = () => [...document.querySelectorAll('[role="row"][aria-selected="true"]')].map((row) => row.querySelector('[data-card]').dataset.card);
window.__scrollTo = (target) => {
  const root = grid();
  if (mode === 'bounded') root.scrollTop = target === 'end' ? root.scrollHeight : target * (root.scrollHeight - root.clientHeight);
  else window.scrollTo(0, target === 'end' ? document.scrollingElement.scrollHeight : target * (document.scrollingElement.scrollHeight - innerHeight));
};
window.__atEnd = () => {
  const root = grid();
  return mode === 'bounded' ? root.scrollTop + root.clientHeight >= root.scrollHeight - 1 : scrollY + innerHeight >= document.scrollingElement.scrollHeight - 1;
};
window.__scrollPosition = () => (mode === 'bounded' ? grid().scrollTop : scrollY);
window.__scrollBy = (pixels) => (mode === 'bounded' ? grid().scrollBy(0, pixels) : window.scrollBy(0, pixels));
// Whether the focused card sits fully inside the viewport.
window.__focusInView = () => {
  const row = document.activeElement?.closest('[role="row"]');
  if (!row) return false;
  const view = window.__snapshot().view;
  const box = row.getBoundingClientRect();
  return box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
};
window.__snapshot = () => ({
  view: viewport(),
  rows: [...document.querySelectorAll('[role="row"]')].map((row) => {
    const box = row.getBoundingClientRect();
    return { index: Number(row.getAttribute('aria-rowindex')) - 1, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  }),
  root: (() => {
    const root = grid();
    const box = root.getBoundingClientRect();
    const styles = getComputedStyle(root);
    return {
      left: box.left + root.clientLeft, right: box.left + root.clientLeft + root.clientWidth,
      scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, scrollHeight: root.scrollHeight, clientHeight: root.clientHeight,
      columnGap: parseFloat(styles.columnGap), rowGap: parseFloat(styles.rowGap), padding: styles.padding,
    };
  })(),
  page: { scrollWidth: document.scrollingElement.scrollWidth, innerWidth },
});
// Parts of every mounted card that spill outside it.
window.__clipping = () => [...document.querySelectorAll('[role="row"]')].flatMap((row) => {
  const box = row.getBoundingClientRect();
  const problems = [];
  for (const part of row.querySelectorAll('[data-poster], [data-card], a, button')) {
    const rect = part.getBoundingClientRect();
    if (rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5 || rect.left < box.left - 0.5 || rect.right > box.right + 0.5) problems.push(row.getAttribute('aria-rowindex') + ' ' + (part.dataset.card ?? part.dataset.poster ?? part.tagName));
  }
  // The card fills the box RAC positioned for it: the row's full height and the column's width.
  const wrapper = row.parentElement.getBoundingClientRect();
  if (Math.abs(wrapper.width - box.width) > 1 || Math.abs(wrapper.height - box.height) > 1.5) problems.push(row.getAttribute('aria-rowindex') + ' card ' + box.width + 'x' + box.height + ' in box ' + wrapper.width + 'x' + wrapper.height);
  if (row.scrollHeight > row.clientHeight + 1) problems.push(row.getAttribute('aria-rowindex') + ' scrollHeight ' + row.scrollHeight + ' > ' + row.clientHeight);
  if (row.scrollWidth > row.clientWidth + 1) problems.push(row.getAttribute('aria-rowindex') + ' scrollWidth ' + row.scrollWidth + ' > ' + row.clientWidth);
  return problems;
});
// The longest vertical stretch of the viewport, down each column's center, that is not on a card:
// by mounted card rects, or by elementFromPoint (RAC disables pointer events while scrolling).
// The last grid row can be partial, so its whole height counts as covered in every column,
// and a collection shorter than the viewport leaves the space below its last row empty.
window.__blank = (hitTest) => {
  const view = viewport();
  const cards = [...document.querySelectorAll('[role="row"]')].map((row) => ({ index: Number(row.getAttribute('aria-rowindex')) - 1, box: row.getBoundingClientRect() }));
  const boxes = cards.map(({ box }) => box);
  const centers = new Map(boxes.map((box) => [Math.round(box.left), box.left + box.width / 2]));
  const lastRow = cards.find(({ index }) => index === window.__shownCount - 1)?.box;
  const onCard = (x, y) => (lastRow && y >= lastRow.top && y <= lastRow.bottom) || (hitTest
    ? Boolean(document.elementFromPoint(x, y)?.closest('[role="row"]'))
    : boxes.some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom));
  let longest = 0;
  for (const x of centers.values()) {
    let run = 0;
    for (let y = view.top + 1; y < Math.min(view.bottom, lastRow?.bottom ?? Infinity) - 1; y += 4) {
      run = onCard(x, y) ? 0 : run + 4;
      longest = Math.max(longest, run);
    }
  }
  return { longest, columns: centers.size, rowGap: parseFloat(getComputedStyle(grid()).rowGap), hittable: getComputedStyle(grid().firstElementChild).pointerEvents !== 'none' };
};
// Resolves once the scroll position, the scroll extents, and the mounted row keys have not changed for six frames in a
// row, or for five timer readings 50 ms apart, so a page that stops producing frames still settles (#588). A timer
// reading counts only once no frame has arrived for 250 ms, and a frame restarts the timer count, so slow frames settle
// by the frame rule. A browser runs a late interval once, not once per missed turn, so a stalled main thread does not
// count as quiet. A reading that differs restarts both counts. It rejects after giveUp ms, checked on the timer too,
// with what kept changing; window.__settleProgress holds the latest readings for the Node side to report.
window.__settled = ({ giveUp = 6000 } = {}) => new Promise((resolve, reject) => {
  const stableFrames = 6;
  const stableTicks = 5;
  const started = performance.now();
  let last = null;
  let stable = 0;
  let ticks = 0;
  let unchangedSince = started;
  let frames = 0;
  let lastFrame = null;
  let done = false;
  const sample = () => JSON.stringify({
    scrollTop: [grid().scrollTop, scrollY],
    scrollHeight: [grid().scrollHeight, document.scrollingElement.scrollHeight],
    rows: [...document.querySelectorAll('[role="row"]')].map((row) => row.getAttribute('data-key')),
  });
  const read = (fromFrame) => {
    const now = performance.now();
    const current = sample();
    if (current !== last) { last = current; stable = 0; ticks = 0; unchangedSince = now; }
    else if (fromFrame) stable += 1;
    else if (lastFrame === null || now - lastFrame > 250) ticks += 1;
    if (fromFrame) { frames += 1; lastFrame = now; ticks = 0; }
    const progress = { frames, stable, ticks, msSinceFrame: lastFrame === null ? null : Math.round(now - lastFrame), msUnchanged: Math.round(now - unchangedSince), last: current.slice(0, 300) };
    window.__settleProgress = progress;
    if (stable >= stableFrames || ticks >= stableTicks) finish();
    else if (now - started > giveUp) finish(new Error('the grid never settled in ' + giveUp + ' ms: ' + JSON.stringify(progress)));
  };
  const timer = setInterval(() => read(false), 50);
  const finish = (error) => {
    done = true;
    clearInterval(timer);
    if (error) reject(error); else resolve();
  };
  const tick = () => {
    if (done) return;
    read(true);
    if (!done) requestAnimationFrame(tick);
  };
  read(false);
  requestAnimationFrame(tick);
});
// Samples the scroll position every frame for a while. min is the lowest position seen once
// the view first reached the from position, or null if it never did, so it shows whether a scroll was undone.
// A timer ends the watch, so it ends on time if frames stop; frames counts the animation frames seen, and a
// caller fails a watch that saw too few ("no frames during the watch"), since it then watched nothing.
window.__watchScroll = (from, milliseconds) => new Promise((resolve) => {
  let min = null;
  let frames = 0;
  let done = false;
  const sample = () => {
    const position = window.__scrollPosition();
    if (position >= from || min !== null) min = Math.min(min ?? position, position);
  };
  const tick = () => {
    if (done) return;
    frames += 1;
    sample();
    requestAnimationFrame(tick);
  };
  setTimeout(() => { done = true; resolve({ min, frames }); }, milliseconds);
  sample();
  requestAnimationFrame(tick);
});

const cards = Array.from({ length: count }, (_, index) => {
  const id = String(index);
  return h(GridList.Item, { key: id, id, textValue: title(index), disabled: disabledIds.has(id) },
    h('div', { 'data-poster': id, style: { inlineSize: '100%', aspectRatio: '2 / 3', borderRadius: 4, background: 'linear-gradient(135deg, #8cacb6, #3e3936)' } }),
    h('strong', { 'data-card': id }, title(index)),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
      h(Link, { href: '#' + id, onActivate: () => log('link', id) }, 'Open'),
      h(Button, { onActivate: () => log('button', id) }, 'Act')));
});

function Fixture() {
  const [selected, setSelected] = React.useState([]);
  window.__setSelected = setSelected;
  const [shown, setShown] = React.useState(initial);
  window.__show = setShown;
  window.__shownCount = shown;
  const list = h(GridList, {
    'aria-label': 'Posters', layout: 'grid', selectionMode, className,
    style: mode === 'bounded' ? { blockSize: height } : undefined,
    onSelectionChange: (next) => { log('selection', next === 'all' ? 'all' : next.join(',')); setSelected(next); },
    ...(controlled ? { selectedIds: selected } : {}),
    ...(withAction ? { onAction: (item) => log('action', item.id) } : {}),
  }, cards.slice(0, shown));
  return h(Virtualizer, { layout: 'grid', ...options }, list);
}
const container = document.getElementById('root');
if (hydrate) {
  // Server HTML first, as a server render would send it, then hydrate over it.
  container.innerHTML = renderToString(h(Fixture));
  window.__serverRows = container.querySelectorAll('[role="row"]').length;
  hydrateRoot(container, h(Fixture));
} else {
  createRoot(container).render(h(Fixture));
}
`;

const page = (url) => {
  const params = url.searchParams;
  const dark = params.get('scheme') === 'dark';
  return pageShell({
    // data-muxui-responsive makes the spacing tokens, and so the GridList gap, fluid in the viewport width.
    attributes: `data-muxui-color-scheme="${dark ? 'dark' : 'light'}" data-muxui-motion="full"${params.get('responsive') ? ' data-muxui-responsive' : ''}${params.get('dir') === 'rtl' ? ' dir="rtl" lang="ar"' : ''}`,
    head: '<link rel="stylesheet" href="/generated/styles.css"><style>.wide-gap { column-gap: 40px; row-gap: 12px; } body { background: var(--muxui-semantic-surface-canvas); }</style>',
    bodyAttributes: 'style="margin: 16px"',
    // WebKit on macOS skips plain buttons in sequential navigation; RAC controls carry tabindex.
    body: '<button id="before" tabindex="0">Before</button><div id="frame"><div id="root"></div></div><button id="after" tabindex="0">After</button>',
    entry: '/virtualizer-grid-entry.mjs',
  });
};

// Geometry derived from a __snapshot(): columns are the distinct item positions, grid rows
// group items by index, and a row is visible once it overlaps the viewport.
export function analyze({ view, rows }, overscan = 2) {
  const columns = new Set(rows.map((row) => Math.round(row.left))).size;
  const gridRow = (row) => Math.floor(row.index / columns);
  const visible = rows.filter((row) => row.bottom > view.top + 1 && row.top < view.bottom - 1);
  const visibleRows = new Set(visible.map(gridRow)).size;
  return { columns, mounted: rows.length, visibleItems: visible.length, visibleRows, overscan, gridRow };
}

/**
 * Starts a server and a browser for one Virtualizer grid test and runs `run` with `driver`, which opens a context
 * in a locale and size and returns the page helpers, and a left-to-right and a right-to-left driver. After `run`,
 * the page must have logged no errors; benign ResizeObserver loop reports of the unbounded variant are noted.
 */
export async function withGrid(engine, t, run) {
  const { url, close } = await startServer({
    entries: ['src/collections.mjs', 'src/button.ts', 'src/components.ts'],
    pages: { '/virtualizer-grid.html': page },
    modules: { '/virtualizer-grid-entry.mjs': entry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    await warmUpServer(browser, `${url}/virtualizer-grid.html?config=${encodeURIComponent('{"options":{"minItemWidth":180}}')}`, '[role="grid"] [role="row"]');
    const errors = [];
    const observerLoops = [];
    // Arabic locales make React Aria resolve right-to-left; the page sets dir to match.
    const driver = async (locale, dir, size = { width: 900, height: 700 }) => {
      const context = await browser.newContext({ locale, viewport: size });
      const tab = await context.newPage();
      // React Aria's unbounded virtualizer resizes its own observed GridList from a ResizeObserver
      // callback, which WebKit reports as a window error when the container width changes. Plain
      // React Aria raises it too and nothing breaks, so only that page-mode report is tolerated.
      const benignLoop = /^ResizeObserver loop completed with undelivered notifications\.$/u;
      tab.on('pageerror', (error) => (api.mode === 'page' && benignLoop.test(error.message) ? observerLoops : errors).push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      const api = {
        tab,
        mode: 'bounded',
        async open(config = {}, { scheme = 'light', responsive = false } = {}) {
          api.mode = config.mode ?? 'bounded';
          await tab.setViewportSize(size);
          await tab.goto(`${url}/virtualizer-grid.html?dir=${dir}&scheme=${scheme}&responsive=${responsive ? 1 : ''}&config=${encodeURIComponent(JSON.stringify(config))}`, { waitUntil: 'load' });
          await tab.locator('[role="grid"] [role="row"]').first().waitFor({ timeout: 15_000 }).catch((error) => assert.fail(`no card rendered: ${error.message.split('\n')[0]}; page errors ${JSON.stringify(errors)}`));
          await tab.locator('[data-muxui-grid-list-motion-ready]').waitFor();
          await awaitFontsAndFrames(tab);
          // A pointer left over from an earlier case would hover a card after reflow. Firefox
          // does hover it before this move, so the hover layer is fading out when the grid settles.
          await tab.mouse.move(0, 0);
          await api.settle();
          await settleMotion(api.root());
        },
        // The page side always ends (see window.__settled); the deadline covers a page that stops running script.
        async settle() {
          try {
            await withDeadline(tab.evaluate(() => window.__settled()), 10_000, 'window.__settled (the grid settling)');
          } catch (error) {
            if (!/did not finish within/u.test(error.message)) throw error;
            const progress = await withDeadline(tab.evaluate(() => window.__settleProgress), 1000, 'reading window.__settleProgress').catch((reason) => reason.message);
            assert.fail(`${error.message}; the page last read ${JSON.stringify(progress)}`);
          }
        },
        snapshot: () => tab.evaluate(() => window.__snapshot()),
        async analysis(overscan) { return analyze(await api.snapshot(), overscan); },
        root: () => tab.locator('[role="grid"]'),
        card: (id) => tab.locator(`[data-card="${id}"]`),
        row: (id) => tab.locator(`[role="row"]:has([data-card="${id}"])`),
        events: () => tab.evaluate(() => window.__events),
        resetEvents: () => tab.evaluate(() => { window.__events.length = 0; }),
        selected: () => tab.evaluate(() => window.__selected()),
        focused: () => tab.evaluate(() => window.__focus()),
        expectFocus: (expected, message = 'focus') => pollUntil(tab, (value) => window.__focus() === value, expected, {
          message: `${message}: focus reaches ${expected}`,
          report: () => ({ focus: window.__focus(), scroll: window.__scrollPosition() }),
        }),
        async press(keys) {
          for (const [key, destination] of keys) {
            await tab.keyboard.press(key);
            await api.expectFocus(destination, `${key} moves focus to ${destination}`);
          }
        },
        // Tab from the control before the grid lands on the first card.
        async enter() {
          await tab.locator('#before').focus();
          await tab.keyboard.press('Tab');
          await api.expectFocus('0', 'Tab enters the grid on its first card');
        },
        // Scrolls to a fraction of the range, or the true end, which keeps growing until row measurements settle.
        // A wheel event first ends any focus reveal window left by a key press, as a user's own scroll would.
        async scrollTo(target) {
          await tab.evaluate(() => document.dispatchEvent(new WheelEvent('wheel', { bubbles: true })));
          for (let attempt = 0; attempt < 8; attempt++) {
            await tab.evaluate((value) => window.__scrollTo(value), target);
            await api.settle();
            if (target !== 'end' || await tab.evaluate(() => window.__atEnd())) return;
          }
          assert.fail(`the end of the grid never settled: ${JSON.stringify(await api.snapshot().then(({ root }) => ({ scrollHeight: root.scrollHeight, clientHeight: root.clientHeight })))} at ${await tab.evaluate(() => window.__scrollPosition())}`);
        },
        // Waits for the focused card to scroll fully into the viewport.
        expectFocusInView: (message) => pollUntil(tab, () => window.__focusInView(), undefined, {
          message: `${message}: the focused card is within the viewport`,
          report: () => ({ row: document.activeElement.closest('[role="row"]')?.getBoundingClientRect().toJSON(), view: window.__snapshot().view, scroll: window.__scrollPosition() }),
        }),
        // No stretch of the viewport longer than a row gap lacks a card, down any column's center.
        // `hit` waits for scrolling to end, then proves it with elementFromPoint. RAC turns pointer
        // events off while it scrolls, which blinds elementFromPoint, so the hit test must run in the
        // same page task that sees scrolling has ended: a scroll that restarts between two round
        // trips on a stalled runner would otherwise read as a viewport with no card.
        async expectNoBlank(message, { hit = false } = {}) {
          let reading;
          if (hit) {
            await api.settle();
            const handle = await tab.waitForFunction(() => (window.__blank(false).hittable ? window.__blank(true) : null), undefined, { timeout: 3000 }).catch(async (error) => {
              if (error.name !== 'TimeoutError') throw error;
              assert.fail(`${message}: scrolling did not end within 3000ms; the page held ${JSON.stringify(await tab.evaluate(() => window.__blank(false)))}`);
            });
            reading = await handle.jsonValue();
            await handle.dispose();
          } else {
            reading = await tab.evaluate(() => window.__blank(false));
          }
          const { longest, rowGap } = reading;
          assert.ok(longest <= rowGap + 8, `${message}: a ${longest}px stretch of the viewport holds no card (row gap ${rowGap}px)`);
        },
        async expectTidy(message) {
          assert.deepEqual(await tab.evaluate(() => window.__clipping()), [], `${message}: card content stays inside its card`);
          const { root, page: pageSize } = await api.snapshot();
          assert.ok(root.scrollWidth <= root.clientWidth, `${message}: the grid never overflows horizontally (${root.scrollWidth} > ${root.clientWidth})`);
          assert.ok(pageSize.scrollWidth <= pageSize.innerWidth, `${message}: the page never overflows horizontally (${pageSize.scrollWidth} > ${pageSize.innerWidth})`);
        },
      };
      return api;
    };
    const ltr = await driver('en-US', 'ltr');
    const rtl = await driver('ar-EG', 'rtl');

    await run({ driver, ltr, rtl });

    if (observerLoops.length > 0) t.diagnostic(`${engine} reported ${observerLoops.length} benign ResizeObserver loop errors in the unbounded variant`);
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
}
