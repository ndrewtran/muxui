import { awaitFontsAndFrames, pageShell } from './harness.mjs';

// Shared by the Popover Tab stop and scroll key tests, which load the overlay-tab-stop fixture.

export const ENTRY = 'test/fixtures/overlay-tab-stop-browser-entry.mjs';
// ?scheme=dark puts the page in the dark scheme, the library's way, on the root.
export const documentHtml = (url) => {
  const attributes = url.searchParams.get('scheme') === 'dark' ? 'data-muxui-color-scheme="dark"' : '';
  return pageShell({ attributes, bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas);"', body: '<div id="root"></div>', entry: `/${ENTRY}` });
};
// The default polling is once per animation frame; these waits poll on a timer instead.
export const WAIT = { polling: 50, timeout: 3000 };

/**
 * Loads the fixture with `query`, scrolls the page to `pageScroll` while the Popover is closed (React Aria closes an open
 * non-modal one when the page scrolls), opens the Popover from the keyboard, and resolves once its entry has settled.
 */
export async function openPopover(page, url, query = '', pageScroll = 0) {
  await page.goto(`${url}/tab-stop.html?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
  await awaitFontsAndFrames(page);
  if (pageScroll) {
    // The scroll event comes a frame after scrollTo; opening before it arrives would let it close the Popover.
    await page.evaluate((top) => new Promise((resolve) => {
      window.addEventListener('scroll', resolve, { once: true });
      window.scrollTo({ top, behavior: 'instant' });
    }), pageScroll);
  }
  await reopen(page);
}

/** Opens the closed Popover with Enter on its trigger and waits for its entry to settle. */
export async function reopen(page) {
  await page.evaluate(() => document.querySelector('#trigger').focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => {
    const node = document.querySelector('.muxui-popover__positioner');
    if (!node || !node.querySelector('.muxui-popover')) return false;
    const style = getComputedStyle(node);
    return Number(style.opacity) >= 0.9999 && /^(?:none|0px(?: 0px)?)$/u.test(style.translate);
  }, undefined, WAIT);
  await awaitFontsAndFrames(page);
}

/** The surface's tab index, focus, overflow, outline and text colour, and the system Highlight, read in one pass. */
export function readSurface(page) {
  return page.evaluate(() => {
    const surface = document.querySelector('.muxui-popover');
    const style = getComputedStyle(surface);
    const probe = surface.parentElement.appendChild(document.createElement('span'));
    probe.style.color = 'Highlight';
    const highlight = getComputedStyle(probe).color;
    probe.remove();
    return {
      tabIndex: surface.getAttribute('tabindex'),
      focused: document.activeElement === surface,
      focusVisible: surface.matches(':focus-visible'),
      overflows: surface.scrollHeight - surface.clientHeight > 1,
      outline: { style: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset, color: style.outlineColor },
      text: style.color,
      highlight,
    };
  });
}

/**
 * The ring and the surface below it as painted: the page's, the surface's and the outline's colours composited through a
 * canvas over white, so every engine resolves colour functions alike. Also the outline style and the positioner's scheme.
 */
export function readRingPaint(page) {
  return page.evaluate(() => {
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const paint = (layers) => {
      for (const color of ['white', ...layers]) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return { r, g, b };
    };
    const surface = document.querySelector('.muxui-popover');
    const style = getComputedStyle(surface);
    const ground = [getComputedStyle(document.body).backgroundColor, style.backgroundColor];
    return {
      style: style.outlineStyle,
      scheme: surface.parentElement.getAttribute('data-muxui-color-scheme'),
      ring: paint([...ground, style.outlineColor]),
      surface: paint(ground),
    };
  });
}

export const waitForTabIndex = (page, value) => page.waitForFunction((expected) => document.querySelector('.muxui-popover')?.getAttribute('tabindex') === expected, value, WAIT);

/** Presses Tab, at most three times, until the surface has focus, with the Popover still open. */
export async function tabToSurface(page) {
  for (let press = 0; press < 3; press += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.classList.contains('muxui-popover'))) return;
  }
  const where = await page.evaluate(() => `${document.activeElement?.tagName}#${document.activeElement?.id}`);
  throw new Error(`three presses of Tab never reached the surface; focus is on ${where}`);
}

/** Marks the surface as scrolling from each scroll event until scrollend, which all three engines fire. */
export function trackSurfaceScrolling(page) {
  return page.evaluate(() => {
    const surface = document.querySelector('.muxui-popover');
    window.surfaceScrolling = false;
    surface.addEventListener('scroll', () => { window.surfaceScrolling = true; });
    surface.addEventListener('scrollend', () => { window.surfaceScrolling = false; });
  });
}

export const waitForScrollSettled = (page) => page.waitForFunction(() => !window.surfaceScrolling, undefined, WAIT);

/**
 * Waits until the surface rests at its `start` or `end` with its scroll settled, or is gone, so a key that leaked to the
 * page and closed the Popover fails on the assertions that follow rather than on a timeout. Needs trackSurfaceScrolling.
 * The end allows the same 2px as the component, which a zoomed surface can rest short of its range by.
 */
export const waitForSurfaceAt = (page, edge) => page.waitForFunction((at) => {
  const surface = document.querySelector('.muxui-popover');
  if (!surface) return true;
  const there = at === 'start' ? surface.scrollTop === 0 : surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 2;
  return there && !window.surfaceScrolling;
}, edge, WAIT);

/**
 * Records each keydown but a modifier's own as it reaches the window: the key with its modifiers in Playwright's form
 * (Control+End, Shift+Space), its target (the surface or an id) and defaultPrevented.
 */
export function recordKeys(page) {
  return page.evaluate(() => {
    window.keys = [];
    window.addEventListener('keydown', (event) => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      const modifiers = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.metaKey && 'Meta', event.shiftKey && 'Shift'];
      const key = [...modifiers, event.key === ' ' ? 'Space' : event.key].filter(Boolean).join('+');
      const target = event.target.classList?.contains('muxui-popover') ? 'surface' : event.target.id;
      window.keys.push({ key, target, prevented: event.defaultPrevented });
    });
  });
}

export const readKeys = (page) => page.evaluate(() => window.keys);
