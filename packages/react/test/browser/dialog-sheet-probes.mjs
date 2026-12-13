import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { DialogSheetFixture } from '../fixtures/dialog-sheet-fixture.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer, withDeadline } from './harness.mjs';

// The page and the in-page readers that the dialog-sheet-*.test.mjs files share, and their start-up. Each test
// file picks its own engines.

export const VIEWPORT = { width: 390, height: 700 };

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
export const readSheet = (page) => page.evaluate(() => {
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
    reduced: panel.hasAttribute('data-muxui-motion-reduced'),
    focusInside: panel.contains(document.activeElement),
  };
});
export const changes = (page) => page.evaluate(() => window.__muxuiSheetChanges ?? []);
// React Aria returns focus to the trigger a frame after the sheet unmounts.
export const waitForFocus = (page, id) => page.waitForFunction((target) => document.activeElement?.id === target, id);

// At rest: the panel carries no travel and no drag.
export async function waitForRest(page, timeout) {
  await page.waitForFunction(() => {
    const panel = document.querySelector('.muxui-dialog');
    return Boolean(panel) && getComputedStyle(panel).getPropertyValue('--muxui-modal-y') === '' && !panel.hasAttribute('data-muxui-state-dragging');
  }, undefined, timeout ? { timeout } : undefined);
}

export async function openSheet(page) {
  await page.locator('#trigger').click();
  await page.locator('.muxui-dialog').waitFor();
  await waitForRest(page);
}

// Every backdrop gone. A count, not a strict locator: while a Dialog opened inside the sheet closes with it, two backdrops
// are on the page for a moment, and a strict locator fails on two.
export const waitForClosed = (page) => page.waitForFunction(() => document.querySelectorAll('.muxui-dialog__backdrop').length === 0);

// How far the nested Popover sits from its trigger, on whichever side of it the Popover is, and how far its top is below
// the trigger's top, once the Popover has held still for five frames.
export const popoverGap = (page) => withDeadline(page.evaluate(async () => {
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
}), 10_000, 'the nested Popover holding still');

// Counts the resize events the page itself hears, from before any page script runs.
export const countResizes = () => {
  window.__muxuiResizes = { window: 0, viewport: 0 };
  window.addEventListener('resize', () => { window.__muxuiResizes.window += 1; });
  window.visualViewport?.addEventListener('resize', () => { window.__muxuiResizes.viewport += 1; });
};

export const LONG_TITLE = 'Choose the filters, the sorting, the grouping and the columns that every saved list in this workspace shows to the people who open it';

// A point low on the part of the title in view, under the top band, so a drag up from it stays inside the window.
export const titlePoint = (page) => page.evaluate(() => {
  const title = document.querySelector('.muxui-dialog__title').getBoundingClientRect();
  const band = document.querySelector('.muxui-dialog__grip').getBoundingClientRect();
  const panel = document.querySelector('.muxui-dialog').getBoundingClientRect();
  return { x: title.left + title.width / 2, y: Math.max(band.bottom + 12, Math.min(title.bottom, panel.bottom, window.innerHeight) - 12) };
});

// Where a part of the sheet is, whether it lies inside the panel's box, and whether a press at its middle reaches it.
export const reach = (page, selector) => page.locator(selector).evaluate((node) => {
  const rect = node.getBoundingClientRect();
  const panel = node.closest('.muxui-dialog').getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, inPanel: rect.top >= panel.top - 0.5 && rect.bottom <= panel.bottom + 0.5, hit: node.contains(hit) };
});

// Opens the sheet from its trigger, holds its slide 60 ms in, runs the named step on the page and lets the slide go on;
// returns how far below rest the sheet was when the step ran. `press` presses the grip and lets go without moving;
// `nested` opens the nested Popover, and the slide stays held until the Popover is placed.
// The sheet's spring reads performance.now(), so the page's clock is held from before the click: the sheet is where
// 60 ms of its spring put it however slow the machine is. Once let go, the clock runs on from where it was held,
// so the rest of the slide plays out in full.
export const duringEntry = (page, step) => withDeadline(page.evaluate(async (name) => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const real = () => Performance.prototype.now.call(performance);
  // Kept on the page, so a second entry on it starts from the clock the first one left.
  const clock = (window.__muxuiEntryClock ??= { held: null, offset: 0 });
  performance.now = () => clock.held ?? real() - clock.offset;
  clock.held = performance.now();
  try {
    document.querySelector('#trigger').click();
    let panel = null;
    while (!(panel = document.querySelector('.muxui-dialog'))) await frame();
    clock.held += 60;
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
    if (name === 'nested') {
      document.querySelector('#nested-trigger').click();
      for (let frames = 0; !document.querySelector('.muxui-popover') && frames < 240; frames += 1) await frame();
      await frame();
      await frame();
    }
    return y;
  } finally {
    clock.offset = real() - clock.held;
    clock.held = null;
  }
}, step), 15_000, `the sheet's entry with the ${step} step`);

// A mouse drag from the middle of `selector` down by `dy`, in steps 25 ms apart and held still before the release, so
// it reads as slow however busy the runner is.
export async function slowDrag(page, selector, dy, { release = true } = {}) {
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
export async function openInner(page) {
  await openSheet(page);
  await slowDrag(page, '.muxui-dialog__grip', 40);
  await waitForRest(page);
  await page.locator('#inner-trigger').click();
  await page.locator('#inner-body').waitFor();
  return withDeadline(page.evaluate(async () => {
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
  }), 15_000, 'the inner Dialog holding still');
}

// The size of the overlay that `selector` names, once it has held still for five frames, its distance from the
// trigger it opened from, on whichever side it is, and the trigger's width.
export const settledBox = (page, selector, trigger) => withDeadline(page.evaluate(async ({ selector: target, trigger: from }) => {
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
}, { selector, trigger }), 20_000, `${selector} holding still`);

// A flick of a touch pointer, dispatched within one task a few milliseconds apart by the page's own clock, so its
// speed does not depend on round trips to the browser. The pointer is synthetic, so the sheet cannot capture it.
export const flick = (page, selector, dy) => page.evaluate(({ selector: target, distance }) => {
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
export const paintsOf = (page) => page.evaluate(() => {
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
export const tokenColour = (page, name) => page.evaluate((token) => {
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
export const readClose = (page, radius) => withDeadline(page.evaluate(async (value) => {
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
}, radius), 5000, 'two frames before reading the close button');

// The circle's fill and transition, read once its fill has settled on `colour` when one is given.
export const circleFill = async (page, colour) => {
  if (colour) {
    await page.waitForFunction((expected) => {
      const icon = document.querySelector('.muxui-dialog__close .muxui-icon-button__icon');
      return Boolean(icon) && getComputedStyle(icon).backgroundColor === expected;
    }, colour);
  }
  return page.locator('.muxui-dialog__close .muxui-icon-button__icon').evaluate((node) => ({ fill: getComputedStyle(node).backgroundColor, transition: getComputedStyle(node).transitionDuration }));
};

// The contrast of the close button's X with its circle, as the circle's fill paints over the panel.
export const xOnCircle = (page) => page.evaluate(() => {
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

/**
 * Starts a server and a browser for one sheet test and runs `run` with `withPage`, which opens the fixture page in a
 * context of its own, runs a step on it, and fails on any error the page logged.
 */
export async function withSheet(engine, run) {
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

    await run({ withPage });
  } finally {
    await browser?.close();
    await server.close();
  }
}
