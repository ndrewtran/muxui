import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { contrastRatio } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A non-modal Popover whose content scrolls and holds nothing Tab can reach is itself a Tab stop with an inset focus
// ring in its own text colour, so the keyboard can reach it and scroll it; it stops being one when the content fits or
// gains a control Tab reaches. A modal Popover is left as it was. Runs in every engine named by MUXUI_BROWSER_ENGINES
// (see harness.mjs).

const ENTRY = 'test/fixtures/overlay-tab-stop-browser-entry.mjs';
// ?scheme=dark puts the page in the dark scheme, the library's way, on the root.
const documentHtml = (url) => pageShell({ attributes: url.searchParams.get('scheme') === 'dark' ? 'data-muxui-color-scheme="dark"' : '', bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas);"', body: '<div id="root"></div>', entry: `/${ENTRY}` });
// The default polling is once per animation frame; these waits poll on a timer instead.
const WAIT = { polling: 50, timeout: 3000 };

let server;
before(async () => {
  server = await startServer({ entries: [ENTRY], pages: { '/tab-stop.html': documentHtml } });
});
after(async () => {
  await server?.close();
});

/**
 * Loads the fixture with `query`, scrolls the page to `pageScroll` while the Popover is closed (React Aria closes an open
 * non-modal one when the page scrolls), opens the Popover from the keyboard, and resolves once its entry has settled.
 */
async function openPopover(page, query = '', pageScroll = 0) {
  await page.goto(`${server.url}/tab-stop.html?${query}`, { waitUntil: 'load' });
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
async function reopen(page) {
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

const waitForTabIndex = (page, value) => page.waitForFunction((expected) => document.querySelector('.muxui-popover')?.getAttribute('tabindex') === expected, value, WAIT);

/** The surface's tab index, focus, overflow, outline and text colour, and the system Highlight, read in one pass. */
function readSurface(page) {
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

/** Presses Tab, at most three times, until the surface has focus, with the Popover still open. */
async function tabToSurface(page) {
  for (let press = 0; press < 3; press += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.classList.contains('muxui-popover'))) return;
  }
  const where = await page.evaluate(() => `${document.activeElement?.tagName}#${document.activeElement?.id}`);
  throw new Error(`three presses of Tab never reached the surface; focus is on ${where}`);
}

/**
 * The ring and the surface below it as painted: the page's, the surface's and the outline's colours composited through a
 * canvas over white, so every engine resolves colour functions alike. Also the outline style and the positioner's scheme.
 */
function readRingPaint(page) {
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

const scrollTop = (page) => page.evaluate(() => document.querySelector('.muxui-popover').scrollTop);

/** Marks the surface as scrolling from each scroll event until scrollend, which all three engines fire. */
function trackSurfaceScrolling(page) {
  return page.evaluate(() => {
    const surface = document.querySelector('.muxui-popover');
    window.surfaceScrolling = false;
    surface.addEventListener('scroll', () => { window.surfaceScrolling = true; });
    surface.addEventListener('scrollend', () => { window.surfaceScrolling = false; });
  });
}

const waitForScrollSettled = (page) => page.waitForFunction(() => !window.surfaceScrolling, undefined, WAIT);

/**
 * Waits until the surface rests at its `start` or `end` with its scroll settled, or is gone, so a key that leaked to the
 * page and closed the Popover fails on the assertions that follow rather than on a timeout. Needs trackSurfaceScrolling.
 * The end allows the same 2px as the component, which a zoomed surface can rest short of its range by.
 */
const waitForSurfaceAt = (page, edge) => page.waitForFunction((at) => {
  const surface = document.querySelector('.muxui-popover');
  if (!surface) return true;
  const there = at === 'start' ? surface.scrollTop === 0 : surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 2;
  return there && !window.surfaceScrolling;
}, edge, WAIT);

/**
 * Records each keydown but a modifier's own as it reaches the window: the key with its modifiers in Playwright's form
 * (Control+End, Shift+Space), its target (the surface or an id) and defaultPrevented.
 */
function recordKeys(page) {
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

/**
 * Dispatches an untrusted keydown for each of `keys` (Playwright's form) on the surface. Such an event has no default
 * action, so it shows whether the component cancels a browser shortcut without the browser going back or switching tabs.
 */
function dispatchKeys(page, keys) {
  return page.evaluate((combos) => {
    const surface = document.querySelector('.muxui-popover');
    for (const combo of combos) {
      const parts = combo.split('+');
      const key = parts.pop();
      surface.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: parts.includes('Control'), altKey: parts.includes('Alt'), metaKey: parts.includes('Meta'), shiftKey: parts.includes('Shift') }));
    }
  }, keys);
}

const readKeys = (page) => page.evaluate(() => window.keys);

for (const engine of browserEngines()) {
  let browser;
  // Runs one case on its own 1000x300 page, asserts the page logged no errors, and closes the page's context.
  const withPage = async (body, options = {}) => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 300 }, ...options });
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

  test(`a scrolling text-only non-modal Popover is a Tab stop the keyboard can scroll in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('the surface is a named Tab stop that Page Down, End and Home scroll', () => withPage(async (page) => {
      await openPopover(page);
      await waitForTabIndex(page, '0');
      assert.equal(await page.getByRole('dialog', { name: 'Details' }).count(), 1, 'the surface is a dialog named Details');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'trigger', 'opening leaves focus on the trigger');

      await tabToSurface(page);
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open');

      await trackSurfaceScrolling(page);
      await page.keyboard.press('PageDown');
      await page.keyboard.press('End');
      await page.waitForFunction(() => {
        const surface = document.querySelector('.muxui-popover');
        return surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 1;
      }, undefined, WAIT);
      await page.keyboard.press('PageDown');
      await page.keyboard.press('PageDown');
      // Keyboard scrolls are animated, and scrollTop reaches the end a frame or two before End's animation finishes.
      // Chromium drops a Home pressed in that gap, so Home waits for scrollend.
      await waitForScrollSettled(page);
      // Home orders the read after anything the presses past the end could have chained to the page.
      await page.keyboard.press('Home');
      await page.waitForFunction(() => document.querySelector('.muxui-popover').scrollTop === 0, undefined, WAIT);
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page did not scroll');
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open at the end');

      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.muxui-popover') && document.activeElement?.id === 'trigger', undefined, WAIT);

      await reopen(page);
      await waitForTabIndex(page, '0');
      await page.evaluate(() => window.setModal(true));
      await waitForTabIndex(page, '-1');
    }));

    await t.test('a modal Popover keeps its surface out of the Tab order and shows no ring on its mount focus', () => withPage(async (page) => {
      await openPopover(page, 'modal=true');
      const surface = await readSurface(page);
      assert.deepEqual({ tabIndex: surface.tabIndex, focused: surface.focused, overflows: surface.overflows, outline: surface.outline.style },
        { tabIndex: '-1', focused: true, overflows: true, outline: 'none' });
    }));
  });

  test(`a scroll key at either end of a focused non-modal Popover surface does not scroll the page in ${engine}`, { timeout: 60_000 }, async (t) => {
    // 2px short of the range, where a surface at a fractional zoom can rest at its end; the exact end is covered below.
    await t.test('Space and Arrow Down 2px from the bottom stay in the surface', () => withPage(async (page) => {
      await openPopover(page);
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      await trackSurfaceScrolling(page);
      await page.keyboard.press('End');
      await waitForSurfaceAt(page, 'end');
      await page.evaluate(() => {
        const surface = document.querySelector('.muxui-popover');
        surface.scrollTo({ top: surface.scrollHeight - surface.clientHeight - 2, behavior: 'instant' });
      });
      await page.waitForFunction(() => {
        const surface = document.querySelector('.muxui-popover');
        return surface.scrollTop === surface.scrollHeight - surface.clientHeight - 2 && !window.surfaceScrolling;
      }, undefined, WAIT);
      await recordKeys(page);
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowDown');
      // Home scrolls the surface back, which orders the read after anything the presses at the end chained to the page.
      await page.keyboard.press('Home');
      await waitForSurfaceAt(page, 'start');
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page did not scroll');
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open');
      assert.deepEqual(await readKeys(page), [
        { key: 'Space', target: 'surface', prevented: true },
        { key: 'ArrowDown', target: 'surface', prevented: true },
        { key: 'Home', target: 'surface', prevented: false },
      ]);
    }));

    await t.test('Page Up, Shift+Space and Arrow Up at the top stay in the surface', () => withPage(async (page) => {
      await openPopover(page, '', 400);
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      assert.equal(await page.evaluate(() => window.scrollY), 400, 'opening and Tab left the page where it was');
      await trackSurfaceScrolling(page);
      await recordKeys(page);
      await page.keyboard.press('PageUp');
      await page.keyboard.press('Shift+Space');
      await page.keyboard.press('ArrowUp');
      // End scrolls the surface down, which orders the read after anything the presses at the top chained to the page.
      await page.keyboard.press('End');
      await waitForSurfaceAt(page, 'end');
      assert.equal(await page.evaluate(() => window.scrollY), 400, 'the page did not scroll');
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open');
      assert.deepEqual(await readKeys(page), [
        { key: 'PageUp', target: 'surface', prevented: true },
        { key: 'Shift+Space', target: 'surface', prevented: true },
        { key: 'ArrowUp', target: 'surface', prevented: true },
        { key: 'End', target: 'surface', prevented: false },
      ]);
    }));

    // Cmd+Down and Option+Down are macOS's, Control+End the other platforms'; each is pressed on every platform, and the
    // assertions hold whichever of them the platform scrolls with. History and tab shortcuts pass.
    await t.test('modified scroll keys at the bottom stay in the surface, and other shortcuts pass', () => withPage(async (page) => {
      await openPopover(page);
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      await trackSurfaceScrolling(page);
      await page.keyboard.press('End');
      await waitForSurfaceAt(page, 'end');
      await recordKeys(page);
      await page.keyboard.press('Meta+ArrowDown');
      await page.keyboard.press('Alt+ArrowDown');
      await page.keyboard.press('Control+End');
      await dispatchKeys(page, ['Alt+ArrowLeft', 'Alt+ArrowRight', 'Control+PageDown']);
      await page.keyboard.press('Home');
      await waitForSurfaceAt(page, 'start');
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page did not scroll');
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open');
      assert.deepEqual(await readKeys(page), [
        { key: 'Meta+ArrowDown', target: 'surface', prevented: true },
        { key: 'Alt+ArrowDown', target: 'surface', prevented: true },
        { key: 'Control+End', target: 'surface', prevented: true },
        { key: 'Alt+ArrowLeft', target: 'surface', prevented: false },
        { key: 'Alt+ArrowRight', target: 'surface', prevented: false },
        { key: 'Control+PageDown', target: 'surface', prevented: false },
        { key: 'Home', target: 'surface', prevented: false },
      ]);
    }));

    await t.test('modified scroll keys at the top stay in the surface, and other shortcuts pass', () => withPage(async (page) => {
      await openPopover(page, '', 400);
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      await trackSurfaceScrolling(page);
      await recordKeys(page);
      await page.keyboard.press('Meta+ArrowUp');
      await page.keyboard.press('Alt+ArrowUp');
      await page.keyboard.press('Control+Home');
      await dispatchKeys(page, ['Alt+Home', 'Control+PageUp', 'Meta+Shift+Space']);
      await page.keyboard.press('End');
      await waitForSurfaceAt(page, 'end');
      assert.equal(await page.evaluate(() => window.scrollY), 400, 'the page did not scroll');
      assert.equal(await page.locator('#trigger').getAttribute('aria-expanded'), 'true', 'the Popover is still open');
      assert.deepEqual(await readKeys(page), [
        { key: 'Meta+ArrowUp', target: 'surface', prevented: true },
        { key: 'Alt+ArrowUp', target: 'surface', prevented: true },
        { key: 'Control+Home', target: 'surface', prevented: true },
        { key: 'Alt+Home', target: 'surface', prevented: false },
        { key: 'Control+PageUp', target: 'surface', prevented: false },
        { key: 'Meta+Shift+Space', target: 'surface', prevented: false },
        { key: 'End', target: 'surface', prevented: false },
      ]);
    }));

    await t.test('a textarea inside the surface keeps its keys at either end', () => withPage(async (page) => {
      await openPopover(page, 'content=textarea');
      await waitForTabIndex(page, '-1');
      await page.evaluate(() => document.querySelector('#note').focus());
      // Records where the surface rests as each Space goes down, so a key pressed away from an edge, where the surface's
      // handler has nothing to cancel, fails rather than passes.
      await page.evaluate(() => {
        window.edges = [];
        window.addEventListener('keydown', (event) => {
          if (event.key !== ' ') return;
          const surface = document.querySelector('.muxui-popover');
          const end = surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 2;
          window.edges.push(surface.scrollTop === 0 ? 'start' : end ? 'end' : surface.scrollTop);
        });
      });
      // The browser scrolls a typed character's caret into view after the key, Firefox at its next frame, and that undoes
      // a scroll made before it, so each scroll first waits two frames.
      const scrollSurfaceTo = async (edge) => {
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.evaluate((at) => {
          const surface = document.querySelector('.muxui-popover');
          surface.scrollTo({ top: at === 'start' ? 0 : surface.scrollHeight, behavior: 'instant' });
        }, edge);
        await page.waitForFunction((at) => {
          const surface = document.querySelector('.muxui-popover');
          return at === 'start' ? surface.scrollTop === 0 : surface.scrollTop >= surface.scrollHeight - surface.clientHeight - 2;
        }, edge, WAIT);
      };
      await recordKeys(page);
      await scrollSurfaceTo('end');
      await page.keyboard.press('Space');
      await scrollSurfaceTo('start');
      await page.keyboard.press('Shift+Space');
      await page.waitForFunction(() => window.keys.length === 2, undefined, WAIT);
      assert.deepEqual(await page.evaluate(() => window.edges), ['end', 'start'], 'each Space went down with the surface at an edge');
      assert.deepEqual(await readKeys(page), [
        { key: 'Space', target: 'note', prevented: false },
        { key: 'Shift+Space', target: 'note', prevented: false },
      ]);
      assert.equal(await page.evaluate(() => document.querySelector('#note').value), '  ', 'both spaces were typed');
    }));
  });

  test(`the Tab stop follows the Popover's content in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('content that comes to fit drops the stop and keeps focus and its ring', () => withPage(async (page) => {
      await openPopover(page, 'content=text-short');
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      // A window tall enough for the whole content, measured rather than guessed.
      const height = await page.evaluate(() => {
        const surface = document.querySelector('.muxui-popover');
        return Math.ceil(surface.getBoundingClientRect().top + surface.scrollHeight + surface.offsetHeight - surface.clientHeight + 64);
      });
      await page.setViewportSize({ width: 1000, height });
      await waitForTabIndex(page, '-1');
      const surface = await readSurface(page);
      assert.deepEqual({ focused: surface.focused, overflows: surface.overflows, style: surface.outline.style, width: surface.outline.width },
        { focused: true, overflows: false, style: 'solid', width: '2px' });
    }));

    await t.test('a link Tab can reach keeps the surface out of the Tab order', () => withPage(async (page) => {
      await openPopover(page, 'content=link');
      const surface = await readSurface(page);
      assert.deepEqual({ tabIndex: surface.tabIndex, overflows: surface.overflows }, { tabIndex: '-1', overflows: true });
      // Without its href the link is no longer tabbable, which proves the stop was measured and not just left unset.
      await page.evaluate(() => document.querySelector('#link').removeAttribute('href'));
      await waitForTabIndex(page, '0');
    }));

    await t.test('disabled and tabIndex -1 content keeps the stop until a control becomes tabbable', () => withPage(async (page) => {
      await openPopover(page, 'content=disabled');
      await waitForTabIndex(page, '0');
      await page.evaluate(() => document.querySelector('#disabled-button').disabled = false);
      await waitForTabIndex(page, '-1');
      await page.evaluate(() => document.querySelector('#disabled-button').disabled = true);
      await waitForTabIndex(page, '0');
    }));
  });

  test(`a focused non-modal Popover surface shows an inset focus ring in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('keyboard focus draws a 2px ring 4px inside the surface in its text colour', () => withPage(async (page) => {
      await openPopover(page);
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      const surface = await readSurface(page);
      assert.deepEqual(surface.outline, { style: 'solid', width: '2px', offset: '-4px', color: surface.text });
    }));

    // The strong surface is inverted against its page and a scheme-scoped one is that scheme's popup surface, so each
    // pairs the ring with a different ground; 1.4.11 asks 3:1 of the ring against what it sits on.
    await t.test('the ring reaches 3:1 against the surface, unscoped and scheme-scoped, in light and dark', async () => {
      const unscoped = {};
      for (const scheme of ['light', 'dark']) {
        for (const colorScheme of [null, scheme]) {
          await withPage(async (page) => {
            await openPopover(page, `scheme=${scheme}${colorScheme ? `&colorScheme=${colorScheme}` : ''}`);
            await waitForTabIndex(page, '0');
            await tabToSurface(page);
            const paint = await readRingPaint(page);
            const ratio = contrastRatio(paint.ring, paint.surface);
            const label = `${scheme} page, ${colorScheme ? `${colorScheme}-scoped` : 'unscoped'} Popover`;
            assert.deepEqual({ style: paint.style, scheme: paint.scheme }, { style: 'solid', scheme: colorScheme }, label);
            assert.ok(ratio >= 3, `${label}: the ring is ${ratio.toFixed(2)}:1 against the surface`);
            if (!colorScheme) unscoped[scheme] = paint.surface;
          });
        }
      }
      // Proves the dark page took effect: the strong surface inverts with its page.
      assert.notDeepEqual(unscoped.dark, unscoped.light, 'the strong surface differs between the light and dark page');
    });

    await t.test('a pointer press on the text draws no ring', () => withPage(async (page) => {
      await openPopover(page);
      await waitForTabIndex(page, '0');
      await page.locator('.muxui-popover p').nth(1).click();
      const surface = await readSurface(page);
      assert.deepEqual({ focused: surface.focused, focusVisible: surface.focusVisible, style: surface.outline.style }, { focused: true, focusVisible: false, style: 'none' });
    }));

    await t.test('the ring is Highlight under forced colours', { skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, () => withPage(async (page) => {
      await openPopover(page);
      await waitForTabIndex(page, '0');
      await tabToSurface(page);
      const surface = await readSurface(page);
      assert.deepEqual({ style: surface.outline.style, width: surface.outline.width, color: surface.outline.color }, { style: 'solid', width: '2px', color: surface.highlight });
    }, { forcedColors: 'active' }));
  });

  after(async () => {
    await browser?.close();
  });
}
