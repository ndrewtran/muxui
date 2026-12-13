import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A preview opened by keyboard has never had the pointer in its safe area, the hull around its trigger and card. When
// the one pointer move that lands on another trigger inside that hull is also the move that first enters it, the other
// preview opens and closes this one, and this one's safe area then asks to keep it open in the same move. That request
// must not take the group back: the hovered card opens, this one closes, and one card is left. Only a close another
// preview forces is shielded so: after a controlled card refuses its own close, the pointer coming back and focus
// moving in still keep it open. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.changes = [];
  // ?refuse: the first card is controlled and, while window.refuse is set, ignores a close.
  window.refuse = params.has('refuse');
  const record = (name) => (open) => window.changes.push(name + ' ' + open);
  function First() {
    const [open, setOpen] = React.useState(false);
    const controlled = params.has('refuse') ? { open } : {};
    return h(PreviewTrigger, { 'aria-label': 'First', className: 'first-card', delay: 100, closeDelay: 200, placement: 'bottom-start', ...controlled,
      onOpenChange: (next) => {
        record('first')(next);
        if (next || !window.refuse) setOpen(next);
      },
      trigger: h('a', { id: 'first-link', href: '#first' }, 'First') },
      h('div', { style: { width: 400, height: 80 } }, h('a', { id: 'first-inner', href: '#first-more' }, 'First details')));
  }
  createRoot(document.getElementById('root')).render(h(React.Fragment, null,
    h('button', { id: 'before', type: 'button', style: { position: 'absolute', left: 4, top: 40 } }, 'Before'),
    // The first card is wide, so the hull's top edge runs from its trigger to the card's far corner, over the second trigger.
    h('div', { style: { position: 'absolute', left: 40, top: 120 } }, h(First)),
    h('div', { style: { position: 'absolute', left: 200, top: 122 } },
      h(PreviewTrigger, { 'aria-label': 'Second', className: 'second-card', delay: 100, closeDelay: 200, placement: 'bottom-start', onOpenChange: record('second'),
        trigger: h('a', { id: 'second-link', href: '#second' }, 'Second') },
        h('div', { style: { width: 160 } }, 'Second details')))));
  document.documentElement.dataset.ready = 'true';`;

const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
const changes = (page) => page.evaluate(() => window.changes);
/** Waits `ms` in page time. */
const pause = (page, ms) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);

for (const engine of browserEngines()) {
  test(`a preview's safe area keeps it open, except against a close another preview forces, in ${engine}`, { timeout: 90_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts'],
      pages: { '/safe-area.html': () => pageShell({ body: '<div id="root"></div>', entry: '/safe-area-entry.mjs' }) },
      modules: { '/safe-area-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // WebKit on macOS moves keyboard focus between links and buttons only with Option+Tab, as in the disabled-cooldown test.
      const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      const withPage = (query, body) => async () => {
        const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${server.url}/safe-area.html${query}`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await awaitFontsAndFrames(page);
          await body(page);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };
      /** Hovers the first trigger open, then leaves for the page corner, so the close is asked for and refused. */
      const refuseOnce = async (page) => {
        await page.mouse.move(900, 500);
        const box = await page.locator('#first-link').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
        await page.locator('.first-card').waitFor({ state: 'visible' });
        await page.mouse.move(900, 500, { steps: 4 });
        await page.waitForFunction(() => window.changes.includes('first false'));
        await pause(page, 200);
        assert.equal(await page.locator('.first-card').count(), 1, 'the refused card stays open');
        await page.evaluate(() => { window.refuse = false; });
      };

      await t.test('a hover swap on the move that first enters a keyboard-opened card leaves one card', withPage('', async (page) => {
        // Opened by keyboard focus on the trigger, then Tab into the card.
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator('.first-card').waitFor({ state: 'visible' });
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-inner', 'Tab moves focus into the card');
        await page.mouse.move(2, 2);
        // Five moves from the corner: the last, onto the second trigger, is the first inside the first card's hull.
        const box = await page.locator('#second-link').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
        await page.locator('.second-card').waitFor({ state: 'visible' });
        await page.locator('.first-card').waitFor({ state: 'detached' });
        await pause(page, 400);
        assert.equal(await page.locator('.muxui-preview-trigger').count(), 1, 'one card is left');
        assert.deepEqual(await changes(page), ['first true', 'first false', 'second true']);
      }));

      await t.test('after a refused close, the pointer back on the card within its closeDelay keeps it open', withPage('?refuse', async (page) => {
        await refuseOnce(page);
        const card = await page.locator('.first-card').boundingBox();
        const inside = { x: card.x + 40, y: card.y + 40 };
        await page.mouse.move(inside.x, inside.y, { steps: 6 });
        await pause(page, 50);
        await page.mouse.move(900, 500, { steps: 2 });
        await page.mouse.move(inside.x, inside.y, { steps: 2 });
        await pause(page, 600);
        assert.equal(await page.locator('.first-card').count(), 1, 'the card under the pointer stays open');
        assert.deepEqual(await changes(page), ['first true', 'first false']);
      }));

      await t.test('after a refused close, Tab from the trigger into the card keeps it open with focus inside', withPage('?refuse', async (page) => {
        await refuseOnce(page);
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-link');
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-inner', 'Tab moves focus into the card');
        await pause(page, 600);
        assert.equal(await page.locator('.first-card').count(), 1, 'the card stays open');
        assert.equal(await activeId(page), 'first-inner', 'focus stays in the card');
        assert.deepEqual(await changes(page), ['first true', 'first false']);
      }));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
