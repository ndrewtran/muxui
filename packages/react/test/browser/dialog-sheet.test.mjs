import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { DialogSheetFixture } from '../fixtures/dialog-sheet-fixture.mjs';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Cross-engine proof of Dialog's sheet presentation: it rests on the bottom edge and slides in and out without fading,
// it has a visible named close button, Escape and an outside press close it and focus returns to the trigger, focus
// stays inside it, its content scrolls without moving it, drags from the grip and the title follow the distance and
// speed thresholds, a press on the grip keeps a field's focus and selection, an owner that rejects the close keeps it
// open at rest, a sheet that cannot be dismissed has no grip and no drag, a nested Popover closes first, a smaller
// visual viewport (an on-screen keyboard) lifts it, the grip and close button read in light and dark at rest, on hover
// and while pressed, forced colours keep it opaque in system colours, and reduced motion places it at once with no grip
// and no drag. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs). Forced colours can be emulated in
// Chromium only, so that case says so in the others, and no engine here can set the safe-area insets, so their case
// proves only that the stylesheet declares them.

const VIEWPORT = { width: 390, height: 700 };

function documentHtml(url) {
  const mode = url.searchParams.get('mode') ?? 'long';
  const scheme = url.searchParams.get('scheme') ?? 'light';
  const dir = url.searchParams.get('dir') === 'rtl' ? ' dir="rtl"' : '';
  const theme = url.searchParams.get('theme');
  const body = renderToString(React.createElement(DialogSheetFixture, { mode, open: url.searchParams.get('open') === '1', wordy: url.searchParams.get('wordy') === '1', onOpenChange: () => {} }));
  return pageShell({
    attributes: `data-muxui-color-scheme="${scheme}"${dir}${theme ? ` data-muxui-theme="${theme}"` : ''}`,
    head: `<link rel="stylesheet" href="/packages/react/generated/styles.css">${theme ? '<link rel="stylesheet" href="/packages/react/generated/themes.css">' : ''}`,
    bodyAttributes: 'style="margin:0;background:var(--muxui-semantic-surface-canvas);color:var(--muxui-semantic-content-strong)"',
    body: `<div id="root">${body}</div>`,
    entry: '/packages/react/test/fixtures/dialog-sheet-browser-entry.mjs',
  });
}

// What the page shows of the sheet: the panel's box, its travel below rest, and its state.
const readSheet = (page) => page.evaluate(() => {
  const panel = document.querySelector('.muxui-dialog');
  if (!panel) return null;
  const rect = panel.getBoundingClientRect();
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    right: rect.right,
    height: rect.height,
    y: Number.parseFloat(getComputedStyle(panel).getPropertyValue('--muxui-modal-y')) || 0,
    dragging: panel.hasAttribute('data-muxui-state-dragging'),
    reduced: panel.hasAttribute('data-muxui-dialog-reduced'),
    focusInside: panel.contains(document.activeElement),
  };
});
const changes = (page) => page.evaluate(() => window.__muxuiSheetChanges ?? []);
// React Aria returns focus to the trigger a frame after the sheet unmounts.
const waitForFocus = (page, id) => page.waitForFunction((target) => document.activeElement?.id === target, id);

// At rest: the panel carries no travel and no drag.
async function waitForRest(page, timeout) {
  await page.waitForFunction(() => {
    const panel = document.querySelector('.muxui-dialog');
    return Boolean(panel) && getComputedStyle(panel).getPropertyValue('--muxui-modal-y') === '' && !panel.hasAttribute('data-muxui-state-dragging');
  }, undefined, timeout ? { timeout } : undefined);
}

async function openSheet(page) {
  await page.locator('#trigger').click();
  await page.locator('.muxui-dialog').waitFor();
  await waitForRest(page);
}

// Every backdrop gone. A count, not a strict locator: while a Dialog opened inside the sheet closes with it, two backdrops
// are on the page for a moment, and a strict locator fails on two.
const waitForClosed = (page) => page.waitForFunction(() => document.querySelectorAll('.muxui-dialog__backdrop').length === 0);

// How far the nested Popover sits from its trigger, on whichever side of it the Popover is, and how far its top is below
// the trigger's top, once the Popover has held still for five frames.
const popoverGap = (page) => page.evaluate(async () => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const node = document.querySelector('.muxui-popover');
  let last = null;
  for (let still = 0, frames = 0; still < 5 && frames < 120; frames += 1) {
    await frame();
    const top = node.getBoundingClientRect().top;
    still = top === last ? still + 1 : 0;
    last = top;
  }
  const trigger = document.querySelector('#nested-trigger').getBoundingClientRect();
  const popover = node.getBoundingClientRect();
  const above = popover.top + popover.height / 2 < trigger.top + trigger.height / 2;
  return { gap: above ? trigger.top - popover.bottom : popover.top - trigger.bottom, offset: popover.top - trigger.top };
});

// Counts the resize events the page itself hears, from before any page script runs.
const countResizes = () => {
  window.__muxuiResizes = { window: 0, viewport: 0 };
  window.addEventListener('resize', () => { window.__muxuiResizes.window += 1; });
  window.visualViewport?.addEventListener('resize', () => { window.__muxuiResizes.viewport += 1; });
};

const LONG_TITLE = 'Choose the filters, the sorting, the grouping and the columns that every saved list in this workspace shows to the people who open it';

// A point low on the part of the title in view, under the top band, so a drag up from it stays inside the window.
const titlePoint = (page) => page.evaluate(() => {
  const title = document.querySelector('.muxui-dialog__title').getBoundingClientRect();
  const band = document.querySelector('.muxui-dialog__grip').getBoundingClientRect();
  const panel = document.querySelector('.muxui-dialog').getBoundingClientRect();
  return { x: title.left + title.width / 2, y: Math.max(band.bottom + 12, Math.min(title.bottom, panel.bottom, window.innerHeight) - 12) };
});

// Where a part of the sheet is, whether it lies inside the panel's box, and whether a press at its middle reaches it.
const reach = (page, selector) => page.locator(selector).evaluate((node) => {
  const rect = node.getBoundingClientRect();
  const panel = node.closest('.muxui-dialog').getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, inPanel: rect.top >= panel.top - 0.5 && rect.bottom <= panel.bottom + 0.5, hit: node.contains(hit) };
});

// Opens the sheet from its trigger and, two frames into its slide, runs the named step on the page; returns how far
// below rest the sheet was when the step ran. `press` presses the grip and lets go without moving; `nested` opens the
// nested Popover.
const duringEntry = (page, step) => page.evaluate(async (name) => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  document.querySelector('#trigger').click();
  let panel = null;
  while (!(panel = document.querySelector('.muxui-dialog'))) await frame();
  await frame();
  await frame();
  const y = Number.parseFloat(getComputedStyle(panel).getPropertyValue('--muxui-modal-y')) || 0;
  if (name === 'press') {
    const grip = panel.querySelector('.muxui-dialog__grip');
    const rect = grip.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, composed: true, pointerId: 11, pointerType: 'mouse', isPrimary: true, button: 0, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    grip.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: 1 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
  }
  if (name === 'nested') document.querySelector('#nested-trigger').click();
  return y;
}, step);

// A mouse drag from the middle of `selector` down by `dy`, in steps 25 ms apart and held still before the release, so
// it reads as slow however busy the runner is.
async function slowDrag(page, selector, dy, { release = true } = {}) {
  const box = await page.locator(selector).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 6; step += 1) {
    await page.mouse.move(x, y + (dy * step) / 6);
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(150);
  if (release) await page.mouse.up();
}

// Opens the sheet, drags it a little and lets it return to rest, then opens the Dialog inside it; returns where that
// Dialog's panel and backdrop are, against the page and the sheet, once its panel has held still for five frames.
async function openInner(page) {
  await openSheet(page);
  await slowDrag(page, '.muxui-dialog__grip', 40);
  await waitForRest(page);
  await page.locator('#inner-trigger').click();
  await page.locator('#inner-body').waitFor();
  return page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const panel = document.querySelector('#inner-body').closest('.muxui-dialog');
    let last = null;
    for (let still = 0, frames = 0; still < 5 && frames < 240; frames += 1) {
      await frame();
      const { top, left } = panel.getBoundingClientRect();
      still = `${top} ${left}` === last ? still + 1 : 0;
      last = `${top} ${left}`;
    }
    const box = panel.getBoundingClientRect();
    const backdrop = panel.closest('.muxui-dialog__backdrop').getBoundingClientRect();
    const sheet = document.querySelector('.muxui-dialog').getBoundingClientRect();
    return {
      backdrop: [backdrop.left, backdrop.top, backdrop.width, backdrop.height].map(Math.round),
      view: [window.innerWidth, window.innerHeight],
      centre: [box.left + box.width / 2 - window.innerWidth / 2, box.top + box.height / 2 - window.innerHeight / 2],
      edges: [box.left - sheet.left, box.right - sheet.right, box.bottom - sheet.bottom],
      above: panel.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)),
    };
  });
}

// The size of the overlay that `selector` names, once it has held still for five frames, its distance from the
// trigger it opened from, on whichever side it is, and the trigger's width.
const settledBox = (page, selector, trigger) => page.evaluate(async ({ selector: target, trigger: from }) => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  let node = null;
  for (let frames = 0; !(node = document.querySelector(target)) && frames < 240; frames += 1) await frame();
  let last = null;
  for (let still = 0, frames = 0; still < 5 && frames < 240; frames += 1) {
    await frame();
    const { left, top, width, height } = node.getBoundingClientRect();
    still = `${left} ${top} ${width} ${height}` === last ? still + 1 : 0;
    last = `${left} ${top} ${width} ${height}`;
  }
  const box = node.getBoundingClientRect();
  const anchor = document.querySelector(from).getBoundingClientRect();
  return { width: box.width, height: box.height, gap: box.top >= anchor.bottom ? box.top - anchor.bottom : anchor.top - box.bottom, anchorWidth: anchor.width };
}, { selector, trigger });

// A flick of a touch pointer, dispatched within one task a few milliseconds apart by the page's own clock, so its
// speed does not depend on round trips to the browser. The pointer is synthetic, so the sheet cannot capture it.
const flick = (page, selector, dy) => page.evaluate(({ selector: target, distance }) => {
  const node = document.querySelector(target);
  const rect = node.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const pause = (ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      // Wait without yielding, so no other task runs between the events.
    }
  };
  const fire = (type, clientY) => node.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true,
    button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY,
  }));
  fire('pointerdown', y);
  for (let step = 1; step <= 4; step += 1) {
    pause(3);
    fire('pointermove', y + (distance * step) / 4);
  }
  pause(3);
  fire('pointerup', y + distance);
}, { selector, distance: dy });

// The contrast of the sheet's grip, title and close button with its surface, after the grip's colour settles.
const paintsOf = (page) => page.evaluate(() => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const rgb = (colour) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = '#000';
    context.fillStyle = colour;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  const luminance = ([r, g, b]) => {
    const [red, green, blue] = [r, g, b].map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const ratio = (first, second) => {
    const [high, low] = [luminance(rgb(first)), luminance(rgb(second))].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  };
  const panel = document.querySelector('.muxui-dialog');
  const surface = getComputedStyle(panel).backgroundColor;
  const grip = document.querySelector('.muxui-dialog__grip');
  return {
    grip: ratio(getComputedStyle(grip, '::before').backgroundColor, surface),
    title: ratio(getComputedStyle(document.querySelector('.muxui-dialog__title')).color, surface),
    close: ratio(getComputedStyle(document.querySelector('.muxui-dialog__close')).color, surface),
  };
});

// The colour a token resolves to inside the sheet, as the grip's bar would paint it.
const tokenColour = (page, name) => page.evaluate((token) => {
  const probe = document.createElement('div');
  probe.style.backgroundColor = `var(${token})`;
  document.querySelector('.muxui-dialog').append(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}, name);

// The close button's parts against the sheet, with `radius` set as the sheet's overlay radius first: the 44 pixel target,
// the circle inside it, its X, the focus ring the circle draws (its box and points around it), the grip and the middle
// of its bar, the panel's scroll-padding, and the panel's padding box, which clips what scrolls, with its top corners'
// radii. Distances run from the panel's top and from its logical end.
const readClose = (page, radius) => page.evaluate(async (value) => {
  const panel = document.querySelector('.muxui-dialog');
  if (value) panel.style.setProperty('--muxui-semantic-shape-overlay-radius', value);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const style = getComputedStyle(panel);
  const rtl = style.direction === 'rtl';
  const box = panel.getBoundingClientRect();
  const clip = { left: box.left + panel.clientLeft, top: box.top + panel.clientTop, right: box.left + panel.clientLeft + panel.clientWidth, bottom: box.top + panel.clientTop + panel.clientHeight };
  const inner = (name) => Number.parseFloat(style[name]) - panel.clientTop;
  const corners = { left: inner('borderTopLeftRadius'), right: inner('borderTopRightRadius') };
  // Whether a point lies inside the padding box with its rounded top corners.
  const inside = ([x, y]) => {
    if (x < clip.left - 0.01 || x > clip.right + 0.01 || y < clip.top - 0.01 || y > clip.bottom + 0.01) return false;
    for (const [side, r] of Object.entries(corners)) {
      const cx = side === 'left' ? clip.left + r : clip.right - r;
      const cy = clip.top + r;
      const inCorner = (side === 'left' ? x < cx : x > cx) && y < cy;
      if (inCorner && Math.hypot(x - cx, y - cy) > r + 0.01) return false;
    }
    return true;
  };
  const target = panel.querySelector('.muxui-dialog__close');
  const circle = target.querySelector('.muxui-icon-button__icon');
  const t = target.getBoundingClientRect();
  const c = circle.getBoundingClientRect();
  const x = target.querySelector('.muxui-dialog__close-icon').getBoundingClientRect();
  const grip = panel.querySelector('.muxui-dialog__grip');
  const g = grip.getBoundingClientRect();
  const gripStyle = getComputedStyle(grip);
  const contentTop = g.top + Number.parseFloat(gripStyle.paddingTop);
  const contentBottom = g.bottom - Number.parseFloat(gripStyle.paddingBottom);
  // The ring is the circle's widest box-shadow spread, drawn around its rounded box.
  const spreads = [...getComputedStyle(circle).boxShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/gu)].map((match) => Number(match[4]));
  const spread = Math.max(0, ...spreads);
  const centre = [c.left + c.width / 2, c.top + c.height / 2];
  const ringRadius = c.width / 2 + spread;
  const ringPoints = Array.from({ length: 72 }, (_, step) => [centre[0] + ringRadius * Math.cos((step * Math.PI) / 36), centre[1] + ringRadius * Math.sin((step * Math.PI) / 36)]);
  const fromEnd = (rect) => (rtl ? rect.left - clip.left : clip.right - rect.right);
  const sizer = document.createElement('div');
  sizer.style.cssText = 'position:absolute;inline-size:var(--muxui-semantic-control-size-sm)';
  panel.append(sizer);
  const probe = sizer.getBoundingClientRect();
  sizer.remove();
  return {
    radius: Number.parseFloat(style.borderTopRightRadius),
    target: { width: t.width, height: t.height, top: t.top - clip.top, end: fromEnd(t) },
    circle: { width: c.width, height: c.height, top: c.top - clip.top, end: fromEnd(c), centre: centre[1] - clip.top, offset: [c.left + c.width / 2 - (t.left + t.width / 2), c.top + c.height / 2 - (t.top + t.height / 2)] },
    circleClear: [[c.left, c.top], [c.right, c.top], [c.left, c.bottom], [c.right, c.bottom]].every(inside),
    x: [x.width, x.height],
    ring: { spread, box: { top: c.top - spread - clip.top, end: fromEnd(c) - spread }, inBox: c.top - spread >= clip.top && c.left - spread >= clip.left && c.right + spread <= clip.right, clear: ringPoints.every(inside) },
    band: g.height,
    bar: (contentTop + contentBottom) / 2 - clip.top,
    scrollPadding: Number.parseFloat(style.scrollPaddingBlockStart),
    targetShadow: getComputedStyle(target).boxShadow,
    small: probe.width,
  };
}, radius);

// The circle's fill and transition, read once its fill has settled on `colour` when one is given.
const circleFill = async (page, colour) => {
  if (colour) await page.waitForFunction((expected) => getComputedStyle(document.querySelector('.muxui-dialog__close .muxui-icon-button__icon')).backgroundColor === expected, colour);
  return page.locator('.muxui-dialog__close .muxui-icon-button__icon').evaluate((node) => ({ fill: getComputedStyle(node).backgroundColor, transition: getComputedStyle(node).transitionDuration }));
};

// The contrast of the close button's X with its circle, as the circle's fill paints over the panel.
const xOnCircle = (page) => page.evaluate(() => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  // The pixel that `colours`, painted in order onto black, leave.
  const paint = (...colours) => {
    context.clearRect(0, 0, 1, 1);
    for (const colour of ['#000', ...colours]) {
      context.fillStyle = '#000';
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
    }
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  const luminance = ([r, g, b]) => {
    const [red, green, blue] = [r, g, b].map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const close = document.querySelector('.muxui-dialog__close');
  const surface = getComputedStyle(close.closest('.muxui-dialog')).backgroundColor;
  const fill = paint(surface, getComputedStyle(close.querySelector('.muxui-icon-button__icon')).backgroundColor);
  const x = paint(surface, getComputedStyle(close.querySelector('.muxui-icon-button__icon')).backgroundColor, getComputedStyle(close.querySelector('.muxui-dialog__close-icon')).color);
  const [high, low] = [luminance(fill), luminance(x)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
});

for (const engine of browserEngines()) {
  test(`a Dialog presented as a sheet rests on the bottom edge, drags to dismiss, and keeps the Dialog contract in ${engine}`, { timeout: 300_000 }, async (t) => {
    const server = await startServer({ root: 'repository', entries: ['packages/react/test/fixtures/dialog-sheet-browser-entry.mjs'], pages: { '/dialog-sheet.html': documentHtml } });
    let browser;
    try {
      browser = await launchBrowser(engine);

      // Opens the fixture page in a context of its own and returns it with the errors it logged.
      const openPage = async ({ mode = 'long', scheme = 'light', theme, dir = 'ltr', wordy = false, viewport = VIEWPORT, reducedMotion = 'no-preference', forcedColors, hasTouch = false, initScript } = {}) => {
        const context = await browser.newContext({ viewport, reducedMotion, hasTouch, ...(forcedColors && { forcedColors }) });
        if (initScript) await context.addInitScript(initScript);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text());
        });
        await page.goto(`${server.url}/dialog-sheet.html?${new URLSearchParams({ mode, scheme, dir, ...(theme && { theme }), ...(wordy && { wordy: '1' }) })}`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.documentElement.dataset.muxuiSheetHydrated === 'true');
        await awaitFontsAndFrames(page);
        return { context, page, errors };
      };
      const withPage = async (options, run) => {
        const { context, page, errors } = await openPage(options);
        try {
          await run(page);
          assert.deepEqual(errors, [], errors.join(' | '));
        } finally {
          await context.close();
        }
      };

      await t.test('server markup holds only the trigger, and the sheet opens after hydration on the bottom edge, sliding up without fading', () => withPage({}, async (page) => {
        assert.equal(await page.locator('.muxui-dialog').count(), 0, 'no sheet in the server markup or before opening');
        const entry = await recordFrames(page, () => {
          const panel = document.querySelector('.muxui-dialog');
          const backdrop = document.querySelector('.muxui-dialog__backdrop');
          if (!panel || !backdrop) return null;
          let opacity = 1;
          for (let node = panel; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
          return { y: Number.parseFloat(getComputedStyle(panel).getPropertyValue('--muxui-modal-y')) || 0, opacity };
        });
        await openSheet(page);
        const frames = await entry.stop();
        assert.ok(frames.some(({ y }) => y > 40), `the sheet starts below rest: ${JSON.stringify(frames.slice(0, 4))}`);
        assert.ok(frames.every(({ opacity }) => opacity === 1), 'the sheet and its backdrop never fade while it slides');
        const sheet = await readSheet(page);
        assert.ok(Math.abs(sheet.bottom - VIEWPORT.height) < 1, `the sheet rests on the bottom edge: ${JSON.stringify(sheet)}`);
        assert.ok(sheet.left <= 0.5 && sheet.right >= VIEWPORT.width - 0.5, 'a phone-width sheet spans the viewport');
        assert.ok(sheet.top >= 20, 'the tallest sheet leaves a strip of backdrop above it');
        const shape = await page.locator('.muxui-dialog').evaluate((node) => {
          const style = getComputedStyle(node);
          return { start: Number.parseFloat(style.borderTopLeftRadius), end: Number.parseFloat(style.borderBottomLeftRadius), presentation: node.dataset.muxuiPresentation, backdrop: node.closest('.muxui-dialog__backdrop').dataset.muxuiPresentation };
        });
        assert.ok(shape.start > 0 && shape.end === 0, 'only the top corners are rounded');
        assert.deepEqual([shape.presentation, shape.backdrop], ['sheet', 'sheet'], 'the panel and the backdrop reflect the presentation');
        assert.equal(sheet.focusInside, true, 'opening moves focus into the sheet');
        const grip = await page.locator('.muxui-dialog__grip').evaluate((node) => ({ hidden: node.getAttribute('aria-hidden'), tabIndex: node.tabIndex, height: node.getBoundingClientRect().height }));
        assert.deepEqual([grip.hidden, grip.tabIndex], ['true', -1], 'the grip is hidden from assistive technology and takes no focus');
        assert.ok(grip.height >= 24, 'the grip is a row of its own');
        assert.equal(await page.getByRole('dialog', { name: 'Filters' }).count(), 1, 'the sheet is a dialog named by its title');
      }));

      await t.test('a visible, named close button closes the sheet and returns focus to the trigger', () => withPage({}, async (page) => {
        await openSheet(page);
        const close = page.getByRole('button', { name: 'Close dialog' });
        const shown = await close.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return { width: rect.width, height: rect.height, inside: rect.top >= 0 && rect.bottom <= innerHeight, onTop: node.contains(hit), inPanel: node.closest('.muxui-dialog') !== null };
        });
        assert.ok(shown.width >= 24 && shown.height >= 24 && shown.inside && shown.onTop && shown.inPanel, `the close button is visible and reachable: ${JSON.stringify(shown)}`);
        await close.hover();
        assert.equal(await close.getAttribute('data-muxui-state-hovered'), 'true', 'the close button shows hover');
        await page.mouse.down();
        assert.equal(await close.getAttribute('data-muxui-state-pressed'), 'true', 'the close button shows its press');
        await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'a press released off the close button keeps the sheet open');
        await close.click();
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
        assert.equal((await changes(page)).at(-1), false);
      }));

      for (const dir of ['ltr', 'rtl']) {
        await t.test(`in ${dir}, at a 1rem, 2rem and 3rem radius the close button is a small circle centred in its 44 pixel target, clear of the corner, with an unclipped ring, a 24 pixel X and the grip's bar level with it`, (st) => withPage({ dir }, async (page) => {
          await openSheet(page);
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          // A keyboard focus, so the circle draws its ring.
          await page.getByRole('button', { name: 'Close dialog' }).focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          for (const radius of ['1rem', '2rem', '3rem']) {
            const close = await readClose(page, radius);
            st.diagnostic(`${dir} ${radius}: ${JSON.stringify(close)}`);
            const at = `${radius}: ${JSON.stringify(close)}`;
            assert.deepEqual([close.target.width, close.target.height].map(Math.round), [44, 44], `the target is 44 by 44 at ${at}`);
            assert.ok(Math.abs(close.circle.width - close.small) < 0.1 && Math.abs(close.circle.height - close.small) < 0.1, `the circle is the small control size at ${at}`);
            assert.ok(close.circle.offset.every((offset) => Math.abs(offset) < 0.1), `the circle is centred in the target at ${at}`);
            assert.ok(Math.abs(close.circle.top - close.circle.end) < 0.1, `the circle is inset as far from the top as from the logical end at ${at}`);
            assert.ok(close.circle.top >= close.radius * (1 - Math.SQRT1_2), `the circle's inset clears the radius at ${at}`);
            assert.equal(close.circleClear, true, `the circle's box clears the corner curve at ${at}`);
            assert.ok(close.ring.spread >= 4, `the circle draws the focus ring at ${at}`);
            assert.equal(close.targetShadow, 'none', `the target draws no ring of its own at ${at}`);
            assert.equal(close.ring.inBox, true, `the ring's whole box is inside the panel's clip at ${at}`);
            assert.equal(close.ring.clear, true, `the ring clears the corner curve at ${at}`);
            assert.deepEqual(close.x, [24, 24], `the X is 24 pixels at ${at}`);
            assert.ok(Math.abs(close.bar - close.circle.centre) < 0.5, `the grip's bar is level with the circle's centre at ${at}`);
            assert.ok(Math.abs(close.band - (close.target.top + close.target.height)) < 0.5, `the band reaches the target's foot at ${at}`);
            assert.ok(Math.abs(close.scrollPadding - close.band) < 0.5, `the scroll padding is the band's height at ${at}`);
          }
        }));
      }

      for (const scheme of ['light', 'dark']) {
        await t.test(`in ${scheme}, the close circle rests on the neutral action fill, takes the neutral pressed fill on hover and the pressed surface on a press, and the target stays clear`, () => withPage({ scheme }, async (page) => {
          await openSheet(page);
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          const fills = {
            rest: await tokenColour(page, '--muxui-semantic-action-neutral-background'),
            hover: await tokenColour(page, '--muxui-semantic-action-neutral-background-pressed'),
            pressed: await tokenColour(page, '--muxui-semantic-surface-pressed'),
          };
          assert.equal(new Set(Object.values(fills)).size, 3, `the three fills differ: ${JSON.stringify(fills)}`);
          const close = page.locator('.muxui-dialog__close');
          const targetFill = () => close.evaluate((node) => getComputedStyle(node).backgroundColor);
          assert.equal(await close.evaluate((node) => getComputedStyle(node).borderTopLeftRadius), '0px', 'the target is square, so a press in its corners reaches it');
          assert.equal((await circleFill(page, fills.rest)).fill, fills.rest);
          assert.equal(await targetFill(), 'rgba(0, 0, 0, 0)', 'the target is clear at rest');
          await close.hover();
          assert.equal((await circleFill(page, fills.hover)).fill, fills.hover);
          assert.equal(await targetFill(), 'rgba(0, 0, 0, 0)', 'the target is clear on hover');
          await page.mouse.down();
          assert.equal((await circleFill(page, fills.pressed)).fill, fills.pressed);
          assert.equal(await targetFill(), 'rgba(0, 0, 0, 0)', 'the target is clear while pressed');
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          await page.mouse.up();
          assert.equal(await page.locator('.muxui-dialog').count(), 1);
        }));
      }

      for (const theme of [undefined, 'standard-harbour']) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`in ${scheme}${theme ? ` with ${theme}` : ''}, the close button's X has 3:1 with its circle at rest, on hover and while pressed`, (st) => withPage({ scheme, theme }, async (page) => {
            await openSheet(page);
            await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
            const fills = [
              ['rest', '--muxui-semantic-action-neutral-background'],
              ['hover', '--muxui-semantic-action-neutral-background-pressed'],
              ['pressed', '--muxui-semantic-surface-pressed'],
            ];
            const ratios = {};
            for (const [state, token] of fills) {
              if (state === 'hover') await page.locator('.muxui-dialog__close').hover();
              if (state === 'pressed') await page.mouse.down();
              await circleFill(page, await tokenColour(page, token));
              ratios[state] = await xOnCircle(page);
            }
            await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
            await page.mouse.up();
            st.diagnostic(`${scheme} ${theme ?? 'default'}: ${JSON.stringify(ratios)}`);
            for (const [state, ratio] of Object.entries(ratios)) assert.ok(ratio >= 3, `the X has 3:1 with the circle ${state === 'rest' ? 'at rest' : state === 'hover' ? 'on hover' : 'while pressed'}: ${JSON.stringify(ratios)}`);
          }));
        }
      }

      await t.test('the close circle changes its fill with a transition, and at once under reduced motion from the media query or a reduced ancestor', async () => {
        await withPage({}, async (page) => {
          await openSheet(page);
          assert.notEqual((await circleFill(page)).transition, '0s', 'full motion eases the fill');
        });
        await withPage({ reducedMotion: 'reduce' }, async (page) => {
          await page.locator('#trigger').click();
          await page.locator('.muxui-dialog').waitFor();
          assert.equal((await circleFill(page)).transition, '0s', 'the media query drops the transition');
        });
        await withPage({}, async (page) => {
          await page.locator('#sheet-scope').evaluate((node) => node.setAttribute('data-muxui-motion', 'reduced'));
          await openSheet(page);
          assert.equal(await page.locator('.muxui-dialog').evaluate((node) => node.hasAttribute('data-muxui-dialog-reduced')), true);
          assert.equal((await circleFill(page)).transition, '0s', 'a reduced ancestor drops the transition');
        });
      });

      await t.test('a centred Dialog keeps its own close button: a 32 pixel ghost button with a 16 pixel X, no circle, and the ring on the button', () => withPage({}, async (page) => {
        await page.evaluate(() => window.__muxuiSheet.setProps({ presentation: 'center' }));
        await page.locator('#trigger').click();
        await page.locator('.muxui-dialog').waitFor();
        await page.mouse.move(4, 4);
        await page.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const modal = await page.locator('.muxui-dialog__close').evaluate((node) => {
          // Layout sizes, which the panel's entry scale does not change.
          const icon = node.querySelector('.muxui-icon-button__icon');
          const x = getComputedStyle(node.querySelector('.muxui-dialog__close-icon'));
          return {
            presentation: node.closest('.muxui-dialog').dataset.muxuiPresentation,
            target: [node.offsetWidth, node.offsetHeight],
            x: [x.width, x.height],
            icon: { fill: getComputedStyle(icon).backgroundColor, radius: getComputedStyle(icon).borderTopLeftRadius, shadow: getComputedStyle(icon).boxShadow },
            ring: getComputedStyle(node).boxShadow,
            colour: getComputedStyle(node).color,
          };
        });
        const grey = await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.color = 'var(--muxui-semantic-color-neutral-default-60)';
          document.querySelector('.muxui-dialog').append(probe);
          const colour = getComputedStyle(probe).color;
          probe.remove();
          return colour;
        });
        assert.deepEqual({ ...modal, ring: undefined }, { presentation: 'center', target: [32, 32], x: ['16px', '16px'], icon: { fill: 'rgba(0, 0, 0, 0)', radius: '0px', shadow: 'none' }, ring: undefined, colour: grey });
        assert.notEqual(modal.ring, 'none', 'the button itself draws the focus ring');
      }));

      await t.test('Escape and an outside press close the sheet as they close a Dialog, and the sheet slides out without fading', () => withPage({}, async (page) => {
        await openSheet(page);
        const exit = await recordFrames(page, () => {
          const panel = document.querySelector('.muxui-dialog');
          if (!panel) return null;
          return { y: Number.parseFloat(getComputedStyle(panel).getPropertyValue('--muxui-modal-y')) || 0, opacity: Number(getComputedStyle(panel).opacity), backdrop: Number(getComputedStyle(panel.closest('.muxui-dialog__backdrop')).opacity) };
        });
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        const frames = await exit.stop();
        assert.ok(frames.some(({ y }) => y > 40), `the sheet slides down to leave: ${JSON.stringify(frames.slice(-4))}`);
        assert.ok(frames.every(({ opacity, backdrop }) => opacity === 1 && backdrop === 1), 'neither the sheet nor its backdrop fades');
        await waitForFocus(page, 'trigger');

        await openSheet(page);
        const { top } = await readSheet(page);
        await page.mouse.click(VIEWPORT.width / 2, top / 2);
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
        assert.deepEqual(await changes(page), [true, false, true, false]);
      }));

      await t.test('Tab and Shift+Tab keep focus inside the sheet', () => withPage({}, async (page) => {
        await openSheet(page);
        for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
          await page.keyboard.press(key);
          assert.equal((await readSheet(page)).focusInside, true, `${key} keeps focus inside the sheet`);
        }
        // The close button takes a keyboard focus ring.
        await page.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const ring = await page.locator('.muxui-dialog__close').evaluate((node) => ({ focused: node === document.activeElement, shadow: getComputedStyle(node.querySelector('.muxui-icon-button__icon')).boxShadow }));
        assert.equal(ring.focused, true);
        assert.notEqual(ring.shadow, 'none', `the focused close button's circle shows a ring: ${JSON.stringify(ring)}`);
      }));

      await t.test('the sheet scrolls as one under its grip and close button, and a drag across the content moves neither the sheet nor its state', () => withPage({}, async (page) => {
        await openSheet(page);
        const touchAction = await page.evaluate(() => Object.fromEntries(['grip', 'title', 'description', 'content']
          .map((part) => [part, getComputedStyle(document.querySelector(`.muxui-dialog__${part}`)).touchAction])));
        assert.deepEqual(touchAction, { grip: 'pinch-zoom', title: 'pinch-zoom', description: 'auto', content: 'auto' }, 'a touch on the grip or title drags the sheet, while the description and content keep their touch scrolling');
        const before = await readSheet(page);
        const close = await reach(page, '.muxui-dialog__close');
        const titleTop = await page.locator('.muxui-dialog__title').evaluate((node) => node.getBoundingClientRect().top);
        await page.locator('.muxui-dialog__content').hover();
        await page.mouse.wheel(0, 400);
        await page.waitForFunction(() => document.querySelector('.muxui-dialog').scrollTop > 0);
        const after = await readSheet(page);
        assert.deepEqual([after.top, after.y], [before.top, 0], 'scrolling leaves the sheet where it is');
        assert.ok(await page.locator('.muxui-dialog__title').evaluate((node, top) => node.getBoundingClientRect().top < top, titleTop), 'the title scrolls with the content');
        assert.deepEqual(await reach(page, '.muxui-dialog__close'), close, 'the close button stays at the top, over the grip');
        const grip = await reach(page, '.muxui-dialog__grip');
        assert.ok(grip.top <= close.top && Math.abs(grip.bottom - close.bottom) < 0.5, 'the grip stays at the top too, its band reaching the close button\'s foot');
        // A row in the middle of the scrolled sheet.
        const row = await page.evaluate(() => {
          const rect = document.querySelector('.muxui-dialog').getBoundingClientRect();
          const item = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).closest('li');
          return [...item.parentElement.children].indexOf(item) + 1;
        });
        await slowDrag(page, `#rows li:nth-child(${row})`, 160);
        const dragged = await readSheet(page);
        assert.deepEqual([dragged.top, dragged.y, dragged.dragging], [before.top, 0, false], 'a drag on the content is not a drag of the sheet');
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
      }));

      await t.test('a slow drag from the grip follows the pointer and dismisses past the distance; a short one returns to rest', () => withPage({}, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 40);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'a drag short of the distance keeps the sheet open');
        assert.deepEqual(await changes(page), [true]);

        await slowDrag(page, '.muxui-dialog__grip', 150, { release: false });
        const held = await readSheet(page);
        assert.ok(held.dragging, 'the sheet is marked while the drag holds it');
        assert.ok(Math.abs(held.y - 150) < 2, `the sheet follows the pointer one for one: ${held.y}`);
        await page.mouse.up();
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false], 'the drag dismissal reports the close once');
        await waitForFocus(page, 'trigger');

        // A drag up holds the sheet at rest.
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', -24, { release: false });
        assert.equal((await readSheet(page)).y, 0, 'the sheet never rises above rest');
        await page.mouse.up();
        await waitForRest(page);

        // A release above the window, which some engines never report to the page, leaves the sheet at rest by the next move.
        await slowDrag(page, '.muxui-dialog__grip', 60, { release: false });
        await page.mouse.move(VIEWPORT.width / 2, -40);
        await page.mouse.up();
        await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        assert.deepEqual(await changes(page), [true, false, true]);
      }));

      await t.test('a drag from the title dismisses too, and a press on the grip keeps the focused field and its selection', () => withPage({}, async (page) => {
        await openSheet(page);
        await page.locator('#sheet-field').focus();
        await page.locator('#sheet-field').evaluate((node) => node.setSelectionRange(2, 9));
        await slowDrag(page, '.muxui-dialog__grip', 30);
        await waitForRest(page);
        const field = await page.locator('#sheet-field').evaluate((node) => ({ focused: node === document.activeElement, start: node.selectionStart, end: node.selectionEnd }));
        assert.deepEqual(field, { focused: true, start: 2, end: 9 }, 'the field keeps focus and selection through a drag of the grip');

        // Selecting text in the field with the pointer is not a drag of the sheet.
        await slowDrag(page, '#sheet-field', 60);
        const selecting = await readSheet(page);
        assert.deepEqual([selecting.y, selecting.dragging], [0, false]);

        await slowDrag(page, '.muxui-dialog__title', 150);
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false]);
      }));

      await t.test('a flick dismisses after the flick distance, and a flick shorter than that does not', () => withPage({}, async (page) => {
        await openSheet(page);
        await flick(page, '.muxui-dialog__grip', 10);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'a 10 pixel flick keeps the sheet open');
        await flick(page, '.muxui-dialog__grip', 60);
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false], 'a fast 60 pixel flick dismisses the sheet');
      }));

      await t.test('a press on the grip that does not move while the sheet slides in leaves it open', () => withPage({}, async (page) => {
        const below = await duringEntry(page, 'press');
        assert.ok(below > 96, `the press came while the sheet was still more than the dismiss distance below rest: ${below}`);
        await page.waitForFunction(() => {
          const panel = document.querySelector('.muxui-dialog');
          return !panel || (getComputedStyle(panel).getPropertyValue('--muxui-modal-y') === '' && !panel.hasAttribute('data-muxui-state-dragging'));
        });
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the sheet finished its slide and stayed open');
        assert.deepEqual(await changes(page), [true]);
      }));

      // A real touch, which no page script can fake: the engine pans from any part whose touch-action lets it and then
      // cancels the pointer, so a drag that lasts proves the drag zones keep the gesture.
      await t.test('a touch drag from the grip follows the finger and dismisses, and a touch drag on the content scrolls it', { skip: engine === 'chromium' ? false : 'touch input is sent through the Chrome DevTools Protocol' }, () => withPage({ hasTouch: true }, async (page) => {
        const cdp = await page.context().newCDPSession(page);
        // A finger from the middle of `selector` moved by `dy` in steps 25 ms apart, held still, then lifted; returns the sheet as held.
        const touchDrag = async (selector, dy) => {
          const box = await page.locator(selector).boundingBox();
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          const touch = (type, offset) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + offset, id: 1 }] });
          await touch('touchStart', 0);
          for (let step = 1; step <= 6; step += 1) {
            await touch('touchMove', (dy * step) / 6);
            await page.waitForTimeout(25);
          }
          await page.waitForTimeout(150);
          const held = await readSheet(page);
          await touch('touchEnd');
          return held;
        };
        await openSheet(page);
        const scrolled = await touchDrag('#rows li:nth-child(12)', -160);
        assert.deepEqual([scrolled.y, scrolled.dragging], [0, false], 'a touch drag on the content does not move the sheet');
        assert.ok(await page.locator('.muxui-dialog').evaluate((node) => node.scrollTop > 0), 'the sheet scrolls under the finger');

        const held = await touchDrag('.muxui-dialog__grip', 150);
        assert.ok(held.dragging && Math.abs(held.y - 150) < 2, `the sheet follows the finger one for one: ${JSON.stringify(held)}`);
        await waitForClosed(page);
        assert.deepEqual(await changes(page), [true, false]);
      }));

      await t.test('a short sheet dismisses past half its height', () => withPage({ mode: 'short' }, async (page) => {
        await openSheet(page);
        const { height } = await readSheet(page);
        assert.ok(height < 192, `the short sheet is under 192 pixels tall: ${height}`);
        await slowDrag(page, '.muxui-dialog__grip', Math.round(height / 2) - 12);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'short of half its height, it returns to rest');
        await slowDrag(page, '.muxui-dialog__grip', Math.round(height / 2) + 12);
        await waitForClosed(page);
      }));

      await t.test('an owner that keeps the Dialog open receives the close and the sheet returns to rest', () => withPage({ mode: 'rejected' }, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 180);
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the sheet stays open');
        assert.deepEqual(await changes(page), [true, false], 'the drag reported the close request');
        assert.equal((await readSheet(page)).focusInside, true);
      }));

      await t.test('a sheet that is not dismissable has no grip, no close button and no drag, and its close-slot button still closes it', () => withPage({ mode: 'locked' }, async (page) => {
        await openSheet(page);
        assert.deepEqual([await page.locator('.muxui-dialog__grip').count(), await page.locator('.muxui-dialog__close').count()], [0, 0]);
        await page.keyboard.press('Escape');
        const { top } = await readSheet(page);
        await page.mouse.click(VIEWPORT.width / 2, top / 2);
        await slowDrag(page, '.muxui-dialog__title', 200);
        const locked = await readSheet(page);
        assert.deepEqual([locked.y, locked.dragging], [0, false], 'the title does not drag the sheet');
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'Escape, an outside press and a drag leave it open');
        await page.locator('#done').click();
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
      }));

      await t.test('a Popover opened inside the sheet sits above it and closes first', () => withPage({}, async (page) => {
        await openSheet(page);
        await page.locator('#nested-trigger').click();
        const popover = page.locator('.muxui-popover');
        await popover.waitFor();
        assert.equal(await popover.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
        }), true, 'the Popover paints above the sheet');
        await page.keyboard.press('Escape');
        await popover.waitFor({ state: 'detached' });
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the first Escape closes only the Popover');
        await waitForFocus(page, 'nested-trigger');
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
      }));

      await t.test('a Popover opened while the sheet slides in follows its trigger to rest', () => withPage({}, async (page) => {
        const below = await duringEntry(page, 'nested');
        assert.ok(below > 40, `the Popover opened while the sheet was still sliding: ${below}`);
        await page.locator('.muxui-popover').waitFor();
        await waitForRest(page);
        await awaitFontsAndFrames(page);
        const { gap } = await popoverGap(page);
        assert.ok(gap >= 0 && gap < 24, `the Popover sits against its trigger once the sheet rests: ${gap} pixels apart`);
        // React Aria keeps the press away from the sheet while the Popover is open and closes the Popover on it, so no
        // drag can move the sheet under an open Popover.
        const grip = await page.locator('.muxui-dialog__grip').boundingBox();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await page.mouse.down();
        await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 60, { steps: 3 });
        assert.equal((await readSheet(page)).dragging, false, 'the press on the grip starts no drag while the Popover is open');
        await page.mouse.up();
        await page.locator('.muxui-popover').waitFor({ state: 'detached' });
        await waitForRest(page);
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the press closed only the Popover');
      }));

      await t.test('a sheet sends the page no resize as it slides in, is dragged, settles and leaves, with or without a nested Popover, which still follows its trigger', () => withPage({ initScript: countResizes }, async (page) => {
        const resizes = () => page.evaluate(() => window.__muxuiResizes);
        // Counted from here, so only what follows the press on the trigger counts.
        await page.evaluate(() => { window.__muxuiResizes = { window: 0, viewport: 0 }; });
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 40);
        await waitForRest(page);
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        assert.deepEqual(await resizes(), { window: 0, viewport: 0 }, 'a sheet with nothing open inside it');
        await waitForFocus(page, 'trigger');
        const below = await duringEntry(page, 'nested');
        assert.ok(below > 40, `the Popover opened while the sheet was still sliding: ${below}`);
        await page.locator('.muxui-popover').waitFor();
        await waitForRest(page);
        await awaitFontsAndFrames(page);
        const { gap } = await popoverGap(page);
        assert.ok(gap >= 0 && gap < 24, `the Popover sits against its trigger once the sheet rests: ${gap} pixels apart`);
        await page.keyboard.press('Escape');
        await page.locator('.muxui-popover').waitFor({ state: 'detached' });
        await page.locator('.muxui-dialog__close').click();
        await waitForClosed(page);
        assert.deepEqual(await resizes(), { window: 0, viewport: 0 }, 'a sheet with a Popover open inside it');
      }));

      await t.test('a Dialog opened inside the sheet covers the page and rests where one opened from the page does, and keeps still as the sheet leaves under it', async () => {
        await withPage({}, async (page) => {
          await page.evaluate(() => window.__muxuiSheet.setProps({ inner: 'center' }));
          const placed = await openInner(page);
          assert.deepEqual(placed.backdrop, [0, 0, ...placed.view], 'the inner backdrop covers the page');
          assert.ok(placed.centre.every((delta) => Math.abs(delta) <= 1), `the inner Dialog sits in the middle of the page: ${placed.centre}`);
          assert.equal(placed.above, true, 'the inner Dialog paints above the sheet');
          // The owner closes the sheet while the inner Dialog is open: the sheet slides out, and the inner Dialog takes
          // none of its travel.
          const drift = await page.evaluate(async () => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const panel = document.querySelector('#inner-body').closest('.muxui-dialog');
            const sheet = document.querySelector('.muxui-dialog');
            const start = panel.getBoundingClientRect().top;
            let most = 0;
            let travelled = 0;
            window.__muxuiSheet.setOpen(false);
            for (let frames = 0; frames < 20; frames += 1) {
              await frame();
              if (!panel.isConnected) break;
              most = Math.max(most, Math.abs(panel.getBoundingClientRect().top - start));
              travelled = Math.max(travelled, Number.parseFloat(getComputedStyle(sheet).getPropertyValue('--muxui-modal-y')) || 0);
            }
            return { most, travelled };
          });
          assert.ok(drift.travelled > 40, `the sheet slid out while the inner Dialog was open: ${drift.travelled}`);
          assert.ok(drift.most <= 1, `the inner Dialog kept still as the sheet left: ${drift.most} pixels`);
          await waitForClosed(page);
        });
        await withPage({}, async (page) => {
          await page.evaluate(() => window.__muxuiSheet.setProps({ inner: 'sheet' }));
          const placed = await openInner(page);
          assert.deepEqual(placed.backdrop, [0, 0, ...placed.view], 'the inner backdrop covers the page');
          assert.ok(placed.edges.every((delta) => Math.abs(delta) <= 1), `the inner sheet rests on the bottom edge as the sheet does: ${placed.edges}`);
          assert.equal(placed.above, true, 'the inner sheet paints above the sheet');
          await page.keyboard.press('Escape');
          await page.locator('#inner-body').waitFor({ state: 'detached' });
          assert.equal(await page.locator('.muxui-dialog').count(), 1, 'Escape closes only the inner sheet');
          await waitForFocus(page, 'inner-trigger');
        });
      });

      await t.test('a Tooltip, a Popover and a Select list inside the sheet keep the size and place they have in a centred Dialog, in either direction, and the layer they portal into takes no press', async () => {
        for (const dir of ['ltr', 'rtl']) {
          const seen = {};
          for (const presentation of ['center', 'sheet']) {
            await withPage({ dir }, async (page) => {
              await page.evaluate((next) => window.__muxuiSheet.setProps({ overlays: true, presentation: next }), presentation);
              await openSheet(page);
              await page.locator('#tip-trigger').hover();
              const tooltip = await settledBox(page, '.muxui-tooltip', '#tip-trigger');
              await page.mouse.move(1, 1);
              await page.locator('.muxui-tooltip').waitFor({ state: 'detached' });
              await page.locator('#note-trigger').click();
              const popover = await settledBox(page, '.muxui-popover:has(#note-text)', '#note-trigger');
              await page.keyboard.press('Escape');
              await page.locator('#note-text').waitFor({ state: 'detached' });
              await page.locator('.muxui-select__trigger').click();
              const list = await settledBox(page, '.muxui-select__popup', '.muxui-select__trigger');
              await page.keyboard.press('Escape');
              await page.locator('.muxui-select__popup').waitFor({ state: 'detached' });
              seen[presentation] = { tooltip, popover, list };
              if (presentation !== 'sheet') return;
              // The layer spans the page along the sheet's bottom edge and takes no room, so a press there reaches the sheet.
              const layer = await page.evaluate(() => {
                const box = document.querySelector('.muxui-dialog__layer').getBoundingClientRect();
                const panel = document.querySelector('.muxui-dialog');
                const hits = [0.1, 0.5, 0.9].map((share) => panel.contains(document.elementFromPoint(window.innerWidth * share, window.innerHeight - 2)));
                return { height: box.height, hits };
              });
              assert.equal(layer.height, 0, `in ${dir} the layer takes no room`);
              assert.deepEqual(layer.hits, [true, true, true], `in ${dir} a press along the sheet's bottom edge reaches the sheet`);
            });
          }
          const { center, sheet } = seen;
          for (const part of ['tooltip', 'popover']) {
            for (const measure of ['width', 'height', 'gap']) {
              assert.ok(Math.abs(sheet[part][measure] - center[part][measure]) <= 1, `in ${dir} the ${part}'s ${measure} is ${sheet[part][measure]} in the sheet and ${center[part][measure]} in a centred Dialog`);
            }
          }
          for (const [presentation, { list }] of Object.entries(seen)) {
            assert.ok(Math.abs(list.width - list.anchorWidth) <= 1, `in ${dir} the Select list is ${list.width} wide under a ${list.anchorWidth} field in the ${presentation} presentation`);
          }
        }
      });

      await t.test('narrowing the window during a drag ends the drag, so the rewrapped sheet neither trails the pointer nor dismisses', () => withPage({ wordy: true }, async (page) => {
        await openSheet(page);
        const grip = await page.locator('.muxui-dialog__grip').boundingBox();
        const x = grip.x + grip.width / 2;
        const y = grip.y + grip.height / 2;
        await slowDrag(page, '.muxui-dialog__grip', 60, { release: false });
        await page.setViewportSize({ width: 270, height: VIEWPORT.height });
        await waitForRest(page, 3_000).catch(() => {});
        const ended = await readSheet(page);
        assert.deepEqual([ended.y, ended.dragging], [0, false], 'the narrowing ended the drag and the sheet settled');
        await page.mouse.move(x, y + 260, { steps: 4 });
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the rest of the gesture does not dismiss the sheet');
        assert.deepEqual(await changes(page), [true]);
      }));

      await t.test('a drag up from the title of a sheet whose header outgrows it scrolls the content, and the sheet stays at rest', () => withPage({ viewport: { width: 320, height: 230 } }, async (page) => {
        await page.evaluate((title) => window.__muxuiSheet.setProps({ title }), LONG_TITLE);
        await openSheet(page);
        const point = await titlePoint(page);
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        for (let step = 1; step <= 6; step += 1) {
          await page.mouse.move(point.x, point.y - step * 20);
          await page.waitForTimeout(25);
        }
        const held = await readSheet(page);
        await page.mouse.up();
        const scrolled = await page.locator('.muxui-dialog').evaluate((node) => node.scrollTop);
        assert.ok(scrolled >= 100, `the drag up scrolled the content: ${scrolled}`);
        assert.equal(held.y, 0, 'the sheet itself stayed at rest');
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
      }));

      await t.test('a finger drawn up from that title scrolls the content too', { skip: engine === 'chromium' ? false : 'touch input is sent through the Chrome DevTools Protocol' }, () => withPage({ viewport: { width: 320, height: 230 }, hasTouch: true }, async (page) => {
        await page.evaluate((title) => window.__muxuiSheet.setProps({ title }), LONG_TITLE);
        await openSheet(page);
        const point = await titlePoint(page);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: point.x, y: point.y + dy, id: 1 }] });
        await touch('touchStart', 0);
        for (let step = 1; step <= 6; step += 1) {
          await touch('touchMove', -step * 20);
          await page.waitForTimeout(25);
        }
        await touch('touchEnd');
        const scrolled = await page.locator('.muxui-dialog').evaluate((node) => node.scrollTop);
        assert.ok(scrolled >= 100, `the finger scrolled the content: ${scrolled}`);
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
      }));

      await t.test('in a 320 by 230 viewport a wrapped description scrolls with the content, and the actions and the close button stay in reach', async () => {
        const small = { width: 320, height: 230 };
        // The action is the only way out of a sheet that is not dismissable.
        await withPage({ mode: 'locked', wordy: true, viewport: small }, async (page) => {
          await openSheet(page);
          const done = await reach(page, '#done');
          assert.ok(done.bottom <= small.height + 0.5 && done.inPanel && done.hit, `the action is in view and takes a press: ${JSON.stringify(done)}`);
          const titleTop = () => page.locator('.muxui-dialog__title').evaluate((node) => node.getBoundingClientRect().top);
          const before = await titleTop();
          await page.locator('.muxui-dialog__description').hover();
          await page.mouse.wheel(0, 120);
          await page.waitForFunction((top) => document.querySelector('.muxui-dialog__title').getBoundingClientRect().top < top - 20, before, { timeout: 3_000 });
          assert.deepEqual(await reach(page, '#done'), done, 'the action stays put while the title and description scroll');
          await page.locator('#done').click();
          await waitForClosed(page);
        });
        await withPage({ wordy: true, viewport: small }, async (page) => {
          await openSheet(page);
          const close = await reach(page, '.muxui-dialog__close');
          assert.ok(close.top >= 0 && close.bottom <= small.height && close.inPanel && close.hit, `the close button is in view and takes a press: ${JSON.stringify(close)}`);
          await page.locator('.muxui-dialog__description').hover();
          await page.mouse.wheel(0, 120);
          await page.waitForFunction(() => document.querySelector('.muxui-dialog').scrollTop > 0, undefined, { timeout: 3_000 });
          assert.deepEqual(await reach(page, '.muxui-dialog__close'), close, 'the close button stays put while the header scrolls');
        });
      });

      await t.test('a held drag ends at rest when the Dialog stops being dismissable, and a change of presentation leaves no motion behind', () => withPage({}, async (page) => {
        await openSheet(page);
        const grip = await page.locator('.muxui-dialog__grip').boundingBox();
        const x = grip.x + grip.width / 2;
        const y = grip.y + grip.height / 2;
        await slowDrag(page, '.muxui-dialog__grip', 120, { release: false });
        await page.evaluate(() => window.__muxuiSheet.setProps({ dismissable: false }));
        await page.mouse.move(x, y + 190, { steps: 3 });
        await waitForRest(page, 3_000).catch(() => {});
        const held = await readSheet(page);
        assert.deepEqual([held.y, held.dragging], [0, false], 'the drag ended and the sheet returned to rest');
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        assert.deepEqual(await changes(page), [true]);

        await page.evaluate(() => window.__muxuiSheet.setProps({ dismissable: true }));
        await page.locator('.muxui-dialog__grip').waitFor();
        await slowDrag(page, '.muxui-dialog__grip', 130, { release: false });
        await page.evaluate(() => { window.__muxuiPanel = document.querySelector('.muxui-dialog'); });
        await page.evaluate(() => window.__muxuiSheet.setProps({ presentation: 'center' }));
        await page.mouse.up();
        // The centred Dialog's own motion hands the panel back to its stylesheet when it settles.
        await page.waitForFunction(() => {
          const panel = document.querySelector('.muxui-dialog');
          return panel.dataset.muxuiPresentation === 'center' && panel.style.opacity === '';
        });
        const centred = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          const rect = panel.getBoundingClientRect();
          return { y: getComputedStyle(panel).getPropertyValue('--muxui-modal-y'), middle: rect.top + rect.height / 2 };
        });
        assert.ok(centred.y === '' && Math.abs(centred.middle - VIEWPORT.height / 2) < 1, `the Dialog settles in the middle: ${JSON.stringify(centred)}`);
        assert.equal(await page.evaluate(() => document.querySelector('.muxui-dialog') === window.__muxuiPanel), true, 'the panel and its content stay mounted through the change');

        // Back to a sheet while the centred Dialog is still fading in, the sheet keeps none of that fade.
        await page.keyboard.press('Escape');
        await waitForClosed(page);
        await page.evaluate(async () => {
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
          document.querySelector('#trigger').click();
          while (!document.querySelector('.muxui-dialog')) await frame();
          await frame();
          window.__muxuiSheet.setProps({ presentation: 'sheet' });
        });
        await waitForRest(page);
        const sheet = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          return { opacity: getComputedStyle(panel).opacity, scale: panel.style.getPropertyValue('--muxui-modal-scale'), bottom: Math.round(panel.getBoundingClientRect().bottom) };
        });
        assert.deepEqual(sheet, { opacity: '1', scale: '', bottom: VIEWPORT.height }, 'the sheet rests opaque on the bottom edge');
      }));

      await t.test('a smaller or scrolled visual viewport, as an on-screen keyboard leaves, lifts the sheet onto its bottom edge, and a change during a drag ends the drag', async () => {
        // A stand-in for window.visualViewport whose height and scroll the test sets, installed before any page script reads it.
        const initScript = () => {
          const viewport = new EventTarget();
          let height = null;
          let offsetTop = 0;
          let scale = 1;
          Object.defineProperties(viewport, {
            width: { get: () => document.documentElement.clientWidth },
            height: { get: () => height ?? document.documentElement.clientHeight },
            offsetTop: { get: () => offsetTop },
            offsetLeft: { get: () => 0 },
            pageTop: { get: () => offsetTop },
            pageLeft: { get: () => 0 },
            scale: { get: () => scale },
          });
          Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
          // A scroll of the visible viewport down the page with no change of size.
          window.__muxuiScrollViewport = (top) => {
            offsetTop = top;
            viewport.dispatchEvent(new Event('scroll'));
          };
          window.__muxuiSetViewport = (next) => {
            height = next.height ?? null;
            offsetTop = next.offsetTop ?? 0;
            scale = next.scale ?? 1;
            viewport.dispatchEvent(new Event('resize'));
            viewport.dispatchEvent(new Event('scroll'));
          };
        };
        await withPage({ initScript }, async (page) => {
          const bottomAt = async (value) => {
            await page.waitForFunction((target) => Math.abs(document.querySelector('.muxui-dialog').getBoundingClientRect().bottom - target) < 1, value, { timeout: 3_000 }).catch(() => {});
            const { bottom } = await readSheet(page);
            assert.ok(Math.abs(bottom - value) < 1, `the sheet rests on the visible viewport's bottom edge at ${value}: ${bottom}`);
          };
          await openSheet(page);
          await page.evaluate(() => window.__muxuiSetViewport({ height: 400 }));
          await bottomAt(400);
          const lifted = await readSheet(page);
          assert.ok(lifted.top >= 0 && lifted.height <= 400 - 20, `the sheet fits above the keyboard: ${JSON.stringify(lifted)}`);
          assert.equal(await page.locator('.muxui-dialog__title').isVisible(), true);
          // The visible viewport scrolled 90 pixels down the page, as a keyboard can leave it: the sheet rests on its bottom edge.
          await page.evaluate(() => window.__muxuiSetViewport({ height: 400, offsetTop: 90 }));
          await bottomAt(490);
          assert.ok((await readSheet(page)).top >= 90, 'the sheet stays inside the visible viewport');
          await page.evaluate(() => window.__muxuiSetViewport({}));
          await bottomAt(VIEWPORT.height);
          // Pinch-zoomed and panned down the page: React Aria holds the viewport height while zoomed, so the sheet holds its place.
          await page.evaluate(() => window.__muxuiSetViewport({ height: 350, offsetTop: 300, scale: 2 }));
          await awaitFontsAndFrames(page);
          await bottomAt(VIEWPORT.height);
          await page.evaluate(() => window.__muxuiSetViewport({}));
          await bottomAt(VIEWPORT.height);
          // A scroll alone, with a Popover open in the sheet: the Popover moves with its trigger.
          await page.locator('#nested-trigger').click();
          await page.locator('.muxui-popover').waitFor();
          await awaitFontsAndFrames(page);
          const unscrolled = await popoverGap(page);
          await page.evaluate(() => window.__muxuiScrollViewport(90));
          await bottomAt(VIEWPORT.height + 90);
          await awaitFontsAndFrames(page);
          const scrolled = await popoverGap(page);
          assert.ok(Math.abs(scrolled.offset - unscrolled.offset) < 1, `the Popover moved with its trigger: ${unscrolled.offset} then ${scrolled.offset} below its top`);
          await page.keyboard.press('Escape');
          await page.locator('.muxui-popover').waitFor({ state: 'detached' });
          await page.evaluate(() => window.__muxuiScrollViewport(0));

          // The keyboard comes up during a drag: the drag ends and the sheet settles above the keyboard, so it never trails the pointer.
          await slowDrag(page, '.muxui-dialog__grip', 80, { release: false });
          await page.evaluate(() => window.__muxuiSetViewport({ height: 400 }));
          await waitForRest(page, 3_000).catch(() => {});
          const ended = await readSheet(page);
          assert.deepEqual([ended.y, ended.dragging], [0, false], 'the change ended the drag and the sheet settled');
          await bottomAt(400);
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 10, { steps: 3 });
          const after = await readSheet(page);
          assert.deepEqual([after.y, after.dragging], [0, false], 'the pointer no longer moves the sheet');
          await page.mouse.up();
          assert.equal(await page.locator('.muxui-dialog').count(), 1);
          assert.deepEqual(await changes(page), [true]);
        });
      });

      await t.test('a resize of the window during a drag ends the drag, and the sheet settles on the new bottom edge', () => withPage({}, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 80, { release: false });
        await page.setViewportSize({ width: VIEWPORT.width, height: 400 });
        await waitForRest(page, 3_000).catch(() => {});
        const ended = await readSheet(page);
        assert.deepEqual([ended.y, ended.dragging], [0, false], 'the resize ended the drag and the sheet settled');
        await page.waitForFunction(() => Math.abs(document.querySelector('.muxui-dialog').getBoundingClientRect().bottom - 400) < 1, undefined, { timeout: 3_000 });
        await page.mouse.move(VIEWPORT.width / 2, 390, { steps: 3 });
        assert.equal((await readSheet(page)).dragging, false, 'the pointer no longer moves the sheet');
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        assert.deepEqual(await changes(page), [true]);
      }));

      for (const dir of ['ltr', 'rtl']) {
        await t.test(`in ${dir} with a 12 pixel root font, the close button stays a 44 pixel target inside the panel and the top band reaches its foot`, () => withPage({ dir }, async (page) => {
          await page.evaluate(() => { document.documentElement.style.fontSize = '12px'; });
          await openSheet(page);
          const close = await readClose(page);
          assert.deepEqual([close.target.width, close.target.height].map(Math.round), [44, 44], 'the target keeps 44 pixels');
          assert.ok(close.target.top >= 0 && close.target.end >= 0, `the target stays inside the panel: ${JSON.stringify(close.target)}`);
          assert.ok(Math.abs(close.band - (close.target.top + close.target.height)) < 0.5, `the band reaches the target's foot: ${close.band}`);
        }));
      }

      for (const dir of ['ltr', 'rtl']) {
        await t.test(`in ${dir}, the close button is a 44 pixel target at the logical end, clear of the title, and each safe-area inset pads its own side`, () => withPage({ dir }, async (page) => {
          await openSheet(page);
          const geometry = () => page.evaluate(() => {
            const panel = document.querySelector('.muxui-dialog');
            const close = panel.querySelector('.muxui-dialog__close').getBoundingClientRect();
            const title = panel.querySelector('.muxui-dialog__title');
            const range = document.createRange();
            range.selectNodeContents(title);
            const text = range.getBoundingClientRect();
            const box = panel.getBoundingClientRect();
            const side = (node, name) => Number.parseFloat(getComputedStyle(node).getPropertyValue(`padding-${name}`));
            return {
              close: { width: close.width, height: close.height, left: close.left - box.left, right: box.right - close.right },
              overlaps: close.left < text.right && close.right > text.left && close.top < text.bottom && close.bottom > text.top,
              middle: box.width / 2,
              // How far the title's text box sits from each side of the panel.
              titleLeft: side(panel, 'left') + side(title, 'left'),
              titleRight: side(panel, 'right') + side(title, 'right'),
            };
          });
          const plain = await geometry();
          assert.deepEqual([Math.round(plain.close.width), Math.round(plain.close.height)], [44, 44], 'the close button is a 44 by 44 target');
          const end = dir === 'rtl' ? plain.close.left : plain.close.right;
          assert.ok(end < plain.middle - 22, `the close button sits at the logical end: ${JSON.stringify(plain.close)}`);
          assert.equal(plain.overlaps, false, 'the close button leaves the title clear');
          // Chromium alone can stand in safe-area insets: a 60 pixel inset on the left, as on a phone held sideways, and a home indicator.
          if (engine !== 'chromium') return;
          await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 34, left: 60 } });
          const inset = await geometry();
          assert.ok(inset.titleLeft >= 60 && inset.titleRight < 60, `the left inset pads the left and only the left: ${inset.titleLeft} left, ${inset.titleRight} right`);
          assert.equal(inset.overlaps, false, 'the close button still leaves the title clear');
          if (dir === 'rtl') assert.ok(inset.close.left >= 60, `the close button clears the left inset: ${inset.close.left}`);
          const bottom = await page.evaluate(() => {
            const panel = document.querySelector('.muxui-dialog');
            panel.scrollTop = panel.scrollHeight;
            for (const node of panel.querySelectorAll('.muxui-dialog__content')) node.scrollTop = node.scrollHeight;
            const last = document.querySelector('#rows li:last-child').getBoundingClientRect();
            return panel.getBoundingClientRect().bottom - last.bottom;
          });
          assert.ok(bottom >= 34, `the bottom inset pads the end of the sheet: ${bottom}`);
        }));
      }

      // No engine here can set env(safe-area-inset-*), so this proves only that the shipped stylesheet declares them.
      await t.test('the shipped stylesheet bounds the sheet by the visual viewport and pads it by every safe-area inset', () => withPage({}, async (page) => {
        const declarations = await page.evaluate(() => {
          const texts = [];
          const walk = (rules) => {
            for (const rule of rules) {
              if (rule.cssRules) walk(rule.cssRules);
              if (rule.selectorText?.includes('data-muxui-presentation="sheet"')) texts.push(rule.style.cssText);
            }
          };
          for (const sheet of document.styleSheets) walk(sheet.cssRules);
          return texts.join(' ');
        });
        for (const side of ['top', 'right', 'bottom', 'left']) assert.match(declarations, new RegExp(`env\\(safe-area-inset-${side}`, 'u'), `the sheet reads safe-area-inset-${side}`);
        assert.match(declarations, /var\(--visual-viewport-height/u, 'the sheet reads the visual viewport height');
      }));

      for (const scheme of ['light', 'dark']) {
        await t.test(`in ${scheme}, the grip reads at rest, on hover and while dragging, and the title and close button read`, () => withPage({ scheme }, async (page) => {
          await openSheet(page);
          // The press on the trigger leaves the pointer where the grip now is, and some engines hover it without a move.
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          const faint = await tokenColour(page, '--muxui-semantic-content-faint');
          await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, faint);
          const rest = await paintsOf(page);
          // The backdrop's scrim fade can end a frame after the sheet settles, so the scrim is awaited.
          const scrim = await tokenColour(page, '--muxui-semantic-overlay-scrim');
          await page.waitForFunction((colour) => {
            const backdrop = getComputedStyle(document.querySelector('.muxui-dialog__backdrop'));
            return backdrop.backgroundColor === colour && backdrop.opacity === '1';
          }, scrim);
          assert.ok(rest.grip >= 3, `the resting grip has 3:1 with the sheet: ${rest.grip}`);
          assert.ok(rest.close >= 3, `the close icon has 3:1 with the sheet: ${rest.close}`);
          assert.ok(rest.title >= 4.5, `the title has 4.5:1 with the sheet: ${rest.title}`);
          await page.locator('.muxui-dialog__grip').hover();
          const hover = await tokenColour(page, '--muxui-semantic-content-muted');
          await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, hover);
          assert.ok((await paintsOf(page)).grip >= 3, 'the hovered grip has 3:1 with the sheet');
          await page.mouse.down();
          await page.mouse.move(VIEWPORT.width / 2, (await page.locator('.muxui-dialog__grip').boundingBox()).y + 40, { steps: 2 });
          const pressed = await tokenColour(page, '--muxui-semantic-content-default');
          await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, pressed);
          assert.notEqual(pressed, hover, 'dragging reads apart from hover');
          assert.ok((await paintsOf(page)).grip >= 3, 'the dragged grip has 3:1 with the sheet');
          // Held still past the speed window, the release is slow and short of the distance, so the sheet stays.
          await page.waitForTimeout(150);
          await page.mouse.up();
          await waitForRest(page);
        }));
      }

      await t.test('under forced colours the sheet stays opaque in system colours, and its grip and close button follow them', { skip: engine === 'chromium' ? false : 'forced colours are emulated in Chromium only' }, () => withPage({ forcedColors: 'active' }, async (page) => {
        await openSheet(page);
        // The sheet slides in under the pointer that pressed the trigger, so the pointer leaves the grip first.
        await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
        await page.waitForFunction(() => !document.querySelector('.muxui-dialog__grip').matches(':hover'));
        const forced = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          let opacity = 1;
          for (let node = panel; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
          const system = (name, property = 'color') => {
            const probe = document.createElement('div');
            probe.style.setProperty(property, name);
            probe.style.forcedColorAdjust = 'none';
            document.body.append(probe);
            const value = getComputedStyle(probe).getPropertyValue(property);
            probe.remove();
            return value;
          };
          return {
            opacity,
            scrim: getComputedStyle(panel.closest('.muxui-dialog__backdrop')).backgroundColor,
            surface: getComputedStyle(panel).backgroundColor,
            canvas: system('Canvas', 'background-color'),
            grip: getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor,
            canvasText: system('CanvasText'),
            close: getComputedStyle(document.querySelector('.muxui-dialog__close')).color,
            buttonText: system('ButtonText'),
            buttonFace: system('ButtonFace', 'background-color'),
            highlight: system('Highlight'),
          };
        });
        assert.equal(forced.opacity, 1, 'the sheet and its backdrop keep full opacity');
        assert.notEqual(forced.scrim, 'rgba(0, 0, 0, 0)', `the backdrop still dims the page: ${forced.scrim}`);
        assert.equal(forced.surface, forced.canvas, 'the sheet is Canvas');
        assert.equal(forced.grip, forced.canvasText, 'the grip is CanvasText');
        assert.equal(forced.close, forced.buttonText, 'the close icon is ButtonText');
        await page.locator('.muxui-dialog__grip').hover();
        await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, forced.highlight);
        await page.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const ring = await page.locator('.muxui-dialog__close').evaluate((node) => {
          const circle = getComputedStyle(node.querySelector('.muxui-icon-button__icon'));
          return { target: getComputedStyle(node).outlineStyle, style: circle.outlineStyle, width: Number.parseFloat(circle.outlineWidth), colour: circle.outlineColor, offset: Number.parseFloat(circle.outlineOffset), edge: circle.borderTopColor, fill: circle.backgroundColor };
        });
        assert.equal(ring.target, 'none', 'the target draws no outline of its own');
        assert.ok(ring.style === 'solid' && ring.width >= 2 && ring.colour === forced.highlight, `the focused close button's circle shows a system outline: ${JSON.stringify(ring)}`);
        assert.deepEqual([ring.edge, ring.fill], [forced.buttonText, forced.buttonFace], 'the circle is a ButtonText edge on ButtonFace');
        // The outline sits outside the circle by its offset and width; that box stays inside the panel's clip.
        const close = await readClose(page);
        const extent = ring.offset + ring.width;
        assert.ok(close.circle.top - extent >= 0 && close.circle.end - extent >= 0, `the system outline is not clipped: ${JSON.stringify(close.circle)}`);
      }));

      await t.test('reduced motion places the sheet at once with no grip bar and no fade, and turns the drag off', () => withPage({ reducedMotion: 'reduce' }, async (page) => {
        await page.locator('#trigger').click();
        await page.locator('.muxui-dialog').waitFor();
        const placed = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          const backdrop = panel.closest('.muxui-dialog__backdrop');
          return {
            y: getComputedStyle(panel).getPropertyValue('--muxui-modal-y'),
            reduced: panel.hasAttribute('data-muxui-dialog-reduced'),
            grip: getComputedStyle(panel.querySelector('.muxui-dialog__grip'), '::before').display,
            transition: getComputedStyle(backdrop).transitionDuration,
          };
        });
        assert.deepEqual(placed, { y: '', reduced: true, grip: 'none', transition: '0s' }, 'the sheet is at rest at once, with no grip bar and no backdrop fade');
        await slowDrag(page, '.muxui-dialog__title', 200);
        const sheet = await readSheet(page);
        assert.deepEqual([sheet.y, sheet.dragging], [0, false], 'the title does not drag the sheet');
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        await page.keyboard.press('Escape');
        await page.locator('.muxui-dialog__backdrop').waitFor({ state: 'detached', timeout: 2_000 });
      }));

      await t.test('a reduction that arrives during a drag ends it and puts the sheet at rest', () => withPage({}, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 120, { release: false });
        assert.equal((await readSheet(page)).dragging, true);
        await page.locator('#sheet-scope').evaluate((node) => node.setAttribute('data-muxui-motion', 'reduced'));
        await waitForRest(page);
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the release after the reduction does not dismiss');
        assert.equal(await page.locator('.muxui-dialog__grip').evaluate((node) => getComputedStyle(node, '::before').display), 'none', 'the grip bar goes with the drag');
        assert.deepEqual(await changes(page), [true]);
      }));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
