import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A Popover taller than the window holds its surface inside the visible viewport, less containerPadding and its
// offset from the trigger, on whichever side it opens, and its content scrolls inside it; focus that moves below the
// fold scrolls the field into view with room for its focus ring, and a field that has focus stays in view when the
// viewport shrinks. A wheel past the end of a non-modal Popover does not scroll the page. A Popover whose content fits
// keeps its size with no scroll. PreviewTrigger shares the limit. Runs in every engine named by MUXUI_BROWSER_ENGINES
// (see harness.mjs).

const ENTRY = '/test/fixtures/popover-scroll-browser-entry.mjs';
const documentHtml = () => pageShell({ bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas);"', body: '<div id="root"></div>', entry: ENTRY });
// The focus ring's reach outside a control: 2px inner and 2px outer ring.
const RING = 4;
// Sub-pixel layout rounding.
const EPSILON = 0.5;

/** Opens the fixture with `query` and, for a Popover, presses the trigger; resolves once the surface has settled. */
async function open(page, url, query = '') {
  await page.goto(`${url}/popover-scroll.html?${query}`, { waitUntil: 'load' });
  await page.locator('#trigger').waitFor();
  await awaitFontsAndFrames(page);
  const preview = query.includes('kind=preview');
  if (!preview) await page.locator('#trigger').click();
  await page.waitForFunction((isPreview) => {
    const node = document.querySelector(isPreview ? '.muxui-preview-trigger' : '.muxui-popover__positioner');
    if (!node) return false;
    const style = getComputedStyle(node);
    if (isPreview) return !node.hasAttribute('data-muxui-state-entering') && Number(style.opacity) >= 0.9999 && style.transform === 'none';
    return Number(style.opacity) >= 0.9999 && /^(?:none|0px(?: 0px)?)$/u.test(style.translate);
  }, preview, { timeout: 3000 });
  await awaitFontsAndFrames(page);
}

/** The scrolling surface, its scrollport (padding box) and the trigger, in viewport coordinates. */
function measure(page, surfaceSelector = '.muxui-popover') {
  return page.evaluate((selector) => {
    const surface = document.querySelector(selector);
    const rect = surface.getBoundingClientRect();
    const trigger = document.querySelector('#trigger').getBoundingClientRect();
    const top = rect.top + surface.clientTop;
    const left = rect.left + surface.clientLeft;
    return {
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      port: { top, left, bottom: top + surface.clientHeight, right: left + surface.clientWidth },
      scrollHeight: surface.scrollHeight,
      clientHeight: surface.clientHeight,
      scrollTop: surface.scrollTop,
      viewportHeight: window.visualViewport?.height ?? window.innerHeight,
      trigger: { top: trigger.top, bottom: trigger.bottom },
      content: document.querySelector('#form').getBoundingClientRect().height,
      paddingAndBorder: ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'].reduce((sum, name) => sum + parseFloat(getComputedStyle(surface).getPropertyValue(name)), 0),
    };
  }, surfaceSelector);
}

/** Where the focused element, grown by its focus ring, sits against the surface's scrollport. */
function focusedPlacement({ selector, expected, ring }) {
  const active = document.activeElement;
  const surface = document.querySelector(selector);
  const rect = surface.getBoundingClientRect();
  const top = rect.top + surface.clientTop;
  const left = rect.left + surface.clientLeft;
  const port = { top, left, bottom: top + surface.clientHeight, right: left + surface.clientWidth };
  const focused = active.getBoundingClientRect();
  const fits = (low, high, start, end) => start - ring >= low - 0.5 && end + ring <= high + 0.5;
  return {
    matches: active.id === expected || active.getAttribute('name') === expected,
    vertical: fits(port.top, port.bottom, focused.top, focused.bottom),
    horizontal: fits(port.left, port.right, focused.left, focused.right),
    focused: { top: focused.top, bottom: focused.bottom, left: focused.left, right: focused.right },
    port,
  };
}

/**
 * Waits until the surface's scroll offset holds for a few frames. WebKit scrolls a focused element into view a frame
 * after focus moves, and Firefox can scroll to one element and then, a frame later, to the next one focused in the same
 * frame, so a read taken straight after focus moves can be stale.
 */
async function settleScroll(page, surfaceSelector) {
  const scrollTop = () => page.evaluate((selector) => document.querySelector(selector).scrollTop, surfaceSelector);
  let last = await scrollTop();
  for (let frame = 0, still = 0; frame < 120 && still < 4; frame += 1) {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const current = await scrollTop();
    still = current === last ? still + 1 : 0;
    last = current;
  }
}

/** Asserts the focused element, grown by its focus ring, lies inside the surface's scrollport once scrolling settles. */
async function assertFocusedInView(page, id, surfaceSelector, message) {
  await settleScroll(page, surfaceSelector);
  const result = await page.evaluate(focusedPlacement, { selector: surfaceSelector, expected: id, ring: RING });
  assert.ok(result.matches, `${message}: ${id} is focused`);
  assert.ok(result.vertical, `${message}: ${id} and its ring are in view vertically (${JSON.stringify(result)})`);
  assert.ok(result.horizontal, `${message}: ${id} and its ring are in view horizontally (${JSON.stringify(result)})`);
}

/** Tabs from the current focus until `id` is focused. */
async function tabTo(page, id, limit = 40) {
  for (let step = 0; step < limit; step += 1) {
    if (await page.evaluate((expected) => document.activeElement?.id === expected, id)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached #${id}`);
}

for (const engine of browserEngines()) {
  test(`a tall Popover holds within the viewport and scrolls its content in ${engine}`, { timeout: 120_000 }, async (t) => {
    const server = await startServer({ entries: ['test/fixtures/popover-scroll-browser-entry.mjs'], pages: { '/popover-scroll.html': documentHtml } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // Runs one case on its own page at 1000x800, asserts the page logged no errors, and closes the page's context.
      const withPage = async (body, options = {}) => {
        const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, ...options });
        try {
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await body(page);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };

      await t.test('a header Popover with a tall form stays inside the viewport and scrolls to its last field', () => withPage(async (page) => {
        await open(page, server.url);
        const box = await measure(page);
        assert.ok(box.bottom <= box.viewportHeight - 12 + EPSILON, `the surface ends containerPadding above the viewport's bottom (${box.bottom})`);
        assert.ok(box.bottom >= box.viewportHeight - 12 - 1, 'the surface uses the room it has');
        // The bottom-placed surface overlaps its positioner by 1px at the top (popover.css).
        assert.ok(box.top >= box.trigger.bottom + 8 - 1 - EPSILON, `the surface starts its offset below the trigger (${box.top})`);
        assert.ok(box.scrollHeight > box.clientHeight + 100, 'the content scrolls inside the surface');
        assert.equal(box.scrollTop, 0);

        await tabTo(page, 'submit');
        await assertFocusedInView(page, 'submit', '.muxui-popover', 'Tab');
        assert.ok((await measure(page)).scrollTop > 0, 'tabbing scrolled the surface');

        await page.evaluate(() => { document.querySelector('.muxui-popover').scrollTop = 0; document.querySelector('[name="field-1"]').focus(); });
        await settleScroll(page, '.muxui-popover');
        await page.evaluate(() => document.querySelector('[name="field-16"]').focus());
        await assertFocusedInView(page, 'field-16', '.muxui-popover', 'programmatic focus');
        await page.evaluate(() => document.querySelector('[name="field-1"]').focus());
        await assertFocusedInView(page, 'field-1', '.muxui-popover', 'programmatic focus back to the top');
      }));

      await t.test('a Popover that flips above a trigger near the bottom is held on that side', () => withPage(async (page) => {
        await open(page, server.url, 'at=bottom');
        const box = await measure(page);
        assert.ok(box.bottom <= box.trigger.top - 8 + EPSILON, `the surface ends its offset above the trigger (${box.bottom}, trigger ${box.trigger.top})`);
        assert.ok(box.top >= 12 - EPSILON && box.top <= 12 + 1, `the surface starts containerPadding below the viewport's top (${box.top})`);
        assert.ok(box.scrollHeight > box.clientHeight, 'the content scrolls');
        await tabTo(page, 'submit');
        await assertFocusedInView(page, 'submit', '.muxui-popover', 'Tab in a flipped Popover');
      }));

      await t.test('the limit follows offset and containerPadding', () => withPage(async (page) => {
        await open(page, server.url, 'offset=20&padding=40');
        const box = await measure(page);
        assert.ok(box.bottom <= box.viewportHeight - 40 + EPSILON && box.bottom >= box.viewportHeight - 40 - 1, `the surface ends containerPadding above the viewport's bottom (${box.bottom})`);
        assert.ok(box.top >= box.trigger.bottom + 20 - 1 - EPSILON, `the surface starts its offset below the trigger (${box.top})`);
      }));

      await t.test('a viewport that shrinks while a field has focus shrinks the surface and keeps the field in view', () => withPage(async (page) => {
        await open(page, server.url);
        await page.evaluate(() => document.querySelector('[name="field-12"]').focus());
        await assertFocusedInView(page, 'field-12', '.muxui-popover', 'focus before the viewport shrank');
        await page.setViewportSize({ width: 1000, height: 500 });
        await page.waitForFunction(() => document.querySelector('.muxui-popover').getBoundingClientRect().bottom <= (window.visualViewport?.height ?? window.innerHeight) - 12 + 0.5);
        const box = await measure(page);
        assert.equal(box.viewportHeight, 500);
        assert.ok(box.bottom >= 500 - 12 - 1, `the surface uses the smaller room (${box.bottom})`);
        await assertFocusedInView(page, 'field-12', '.muxui-popover', 'the focused field after the viewport shrank');
      }));

      await t.test('under reduced motion the open Popover holds the same limit', () => withPage(async (page) => {
        await open(page, server.url);
        assert.equal(await page.locator('.muxui-popover__positioner').getAttribute('data-muxui-motion-reduced'), '');
        const box = await measure(page);
        assert.ok(box.bottom <= box.viewportHeight - 12 + EPSILON && box.bottom >= box.viewportHeight - 12 - 1, `the surface ends containerPadding above the viewport's bottom (${box.bottom})`);
        assert.ok(box.scrollHeight > box.clientHeight + 100, 'the content is taller than the surface and scrolls');
      }, { reducedMotion: 'reduce' }));

      await t.test('a wheel past the end of a tall non-modal Popover leaves the page and the Popover in place', () => withPage(async (page) => {
        await open(page, server.url, 'modal=false');
        const box = await measure(page);
        await page.mouse.move(box.port.left + 40, box.top + box.height / 2);
        // Each wheel waits until the surface has scrolled further, until it reaches its end.
        const atEnd = () => page.evaluate(() => {
          const surface = document.querySelector('.muxui-popover');
          return surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 1;
        });
        for (let turn = 0; !(await atEnd()); turn += 1) {
          assert.ok(turn < 20, 'the surface reaches its end within 20 wheels');
          const before = (await measure(page)).scrollTop;
          await page.mouse.wheel(0, 600);
          await page.waitForFunction((last) => document.querySelector('.muxui-popover').scrollTop > last, before);
        }
        // One more wheel, past the end. Once the page has the event, any scroll it chains to the page starts by the
        // next frame. This catches a leak in Chromium and WebKit. Firefox keeps this wheel on the Popover within one
        // wheel transaction, so there the check is a smoke check only.
        await page.evaluate(() => {
          window.wheelsPastEnd = 0;
          window.addEventListener('wheel', () => { window.wheelsPastEnd += 1; }, { passive: true });
        });
        await page.mouse.wheel(0, 600);
        await page.waitForFunction(() => window.wheelsPastEnd === 1);
        // Two frames, or half a second where the page makes none.
        await page.evaluate(() => Promise.race([
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          new Promise((resolve) => setTimeout(resolve, 500)),
        ]));
        assert.ok(await atEnd(), 'the surface stays at its end');
        assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page did not scroll');
        assert.equal(await page.locator('.muxui-popover').count(), 1, 'the Popover stays open');
      }));

      await t.test('a Popover whose content fits keeps its size, has no scroll, and leaves its edge rings unclipped', () => withPage(async (page) => {
        await open(page, server.url, 'fields=2');
        const box = await measure(page);
        assert.ok(box.scrollHeight <= box.clientHeight, 'nothing scrolls');
        assert.ok(Math.abs(box.height - (box.content + box.paddingAndBorder)) <= EPSILON, `the surface is its content's height (${box.height} vs ${box.content + box.paddingAndBorder})`);
        assert.ok(box.bottom < box.viewportHeight - 12 - 100, 'the surface stops well short of the limit');
        await tabTo(page, 'submit');
        await assertFocusedInView(page, 'submit', '.muxui-popover', 'last control of a short Popover');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        await assertFocusedInView(page, 'field-1', '.muxui-popover', 'first field of a short Popover');
      }));

      await t.test('a tall PreviewTrigger stays inside the viewport and scrolls', () => withPage(async (page) => {
        await open(page, server.url, 'kind=preview');
        const box = await measure(page, '.muxui-preview-trigger');
        assert.ok(box.bottom <= box.viewportHeight - 12 + EPSILON && box.bottom >= box.viewportHeight - 12 - 1, `the preview ends containerPadding above the viewport's bottom (${box.bottom})`);
        assert.ok(box.scrollHeight > box.clientHeight + 100, 'the content scrolls inside the preview');
        await page.evaluate(() => document.querySelector('#submit').focus());
        await assertFocusedInView(page, 'submit', '.muxui-preview-trigger', 'programmatic focus in a preview');
      }));
    } finally {
      try {
        await browser?.close();
      } finally {
        await server.close();
      }
    }
  });
}
