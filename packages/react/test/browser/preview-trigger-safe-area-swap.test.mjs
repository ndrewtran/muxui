import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A preview opened by keyboard has never had the pointer in its safe area, the hull around its trigger and card. When
// the one pointer move that lands on another trigger inside that hull is also the move that first enters it, the other
// preview opens and closes this one, and this one's safe area then asks to keep it open in the same move. That request
// must not take the group back: the hovered card opens, this one closes, and one card is left. Runs in every engine
// named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  window.changes = [];
  const record = (name) => (open) => window.changes.push(name + ' ' + open);
  createRoot(document.getElementById('root')).render(h(React.Fragment, null,
    h('button', { id: 'before', type: 'button', style: { position: 'absolute', left: 4, top: 40 } }, 'Before'),
    // The first card is wide, so the hull's top edge runs from its trigger to the card's far corner, over the second trigger.
    h('div', { style: { position: 'absolute', left: 40, top: 120 } },
      h(PreviewTrigger, { 'aria-label': 'First', className: 'first-card', delay: 100, closeDelay: 200, placement: 'bottom-start', onOpenChange: record('first'),
        trigger: h('a', { id: 'first-link', href: '#first' }, 'First') },
        h('div', { style: { width: 400 } }, h('a', { id: 'first-inner', href: '#first-more' }, 'First details')))),
    h('div', { style: { position: 'absolute', left: 200, top: 122 } },
      h(PreviewTrigger, { 'aria-label': 'Second', className: 'second-card', delay: 100, closeDelay: 200, placement: 'bottom-start', onOpenChange: record('second'),
        trigger: h('a', { id: 'second-link', href: '#second' }, 'Second') },
        h('div', { style: { width: 160 } }, 'Second details')))));
  document.documentElement.dataset.ready = 'true';`;

for (const engine of browserEngines()) {
  test(`a keyboard-opened preview's first safe-area entry does not undo a hover swap in ${engine}`, { timeout: 60_000 }, async () => {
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
      const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(5_000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(`${server.url}/safe-area.html`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
        await awaitFontsAndFrames(page);
        // Opened by keyboard focus on the trigger, then Tab into the card.
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await page.locator('.first-card').waitFor({ state: 'visible' });
        await page.keyboard.press(tabKey);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'first-inner', 'Tab moves focus into the card');
        await page.mouse.move(2, 2);
        // Five moves from the corner: the last, onto the second trigger, is the first inside the first card's hull.
        const box = await page.locator('#second-link').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
        await page.locator('.second-card').waitFor({ state: 'visible' });
        await page.locator('.first-card').waitFor({ state: 'detached' });
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));
        assert.equal(await page.locator('.muxui-preview-trigger').count(), 1, 'one card is left');
        assert.deepEqual(await page.evaluate(() => window.changes), ['first true', 'first false', 'second true']);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
