import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A preview card opened by hover, with keyboard focus inside it or inside a preview nested in it, gives way to another
// preview the pointer hovers: that card opens, the focused one closes, and focus goes back to the closed card's trigger
// without reopening it, rather than dropping to the page. Runs in every engine named by MUXUI_BROWSER_ENGINES (see
// harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  window.changes = [];
  const record = (name) => (open) => window.changes.push(name + ' ' + open);

  function Card({ name, left }) {
    return h('div', { style: { position: 'absolute', left, top: 120 } },
      h(PreviewTrigger, { 'aria-label': name, className: name + '-card', delay: 100, closeDelay: 200, placement: 'bottom-start',
        onOpenChange: record(name), trigger: h('a', { id: name + '-link', href: '#' + name }, name) },
        h('div', { style: { width: 160 } },
          h('a', { id: name + '-inner', href: '#' + name + '-more' }, name + ' details'),
          h(PreviewTrigger, { 'aria-label': name + ' nested', className: name + '-nested-card', delay: 100, closeDelay: 200, placement: 'end',
            onOpenChange: record(name + '-nested'), trigger: h('a', { id: name + '-nested-link', href: '#' + name + '-nested' }, name + ' nested') },
            h('a', { id: name + '-nested-inner', href: '#' + name + '-nested-more' }, 'nested details')))));
  }

  createRoot(document.getElementById('root')).render(h(React.Fragment, null,
    h(Card, { name: 'first', left: 40 }),
    h(Card, { name: 'second', left: 720 })));
  document.documentElement.dataset.ready = 'true';`;

/** The middle of `selector`. */
async function centre(page, selector) {
  const box = await page.locator(selector).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
/** Waits `ms` in page time. */
const pause = (page, ms) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);

for (const engine of browserEngines()) {
  test(`a preview closed by a hover swap returns keyboard focus to its trigger in ${engine}`, { timeout: 60_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts'],
      pages: { '/swap-focus.html': () => pageShell({ body: '<div id="root"></div>', entry: '/swap-focus-entry.mjs' }) },
      modules: { '/swap-focus-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // WebKit on macOS moves keyboard focus between links only with Option+Tab, as in the disabled-cooldown test.
      const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      // Runs one case on its own page: the first card opened by hover, then Tab onto its trigger and into the card.
      const withFocusInFirst = (body) => async () => {
        const context = await browser.newContext({ viewport: { width: 1200, height: 600 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${server.url}/swap-focus.html`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await awaitFontsAndFrames(page);
          await page.mouse.move(1100, 560);
          const first = await centre(page, '#first-link');
          await page.mouse.move(first.x, first.y, { steps: 4 });
          await page.locator('.first-card').waitFor({ state: 'visible' });
          await page.keyboard.press(tabKey);
          assert.equal(await activeId(page), 'first-link', 'Tab moves focus onto the trigger');
          await page.keyboard.press(tabKey);
          assert.equal(await activeId(page), 'first-inner', 'Tab moves focus into the card');
          await body(page, tabKey);
          // Away from the first card, onto the second trigger, in steps, so the pointer is the last interaction.
          const second = await centre(page, '#second-link');
          await page.mouse.move(second.x, second.y, { steps: 4 });
          await page.locator('.second-card').waitFor({ state: 'visible' });
          await page.locator('.first-card').waitFor({ state: 'detached' });
          await pause(page, 400);
          assert.equal(await activeId(page), 'first-link', 'focus returns to the closed card\'s trigger');
          assert.equal(await page.locator('.first-card').count(), 0, 'the trigger taking focus does not reopen its card');
          assert.equal(await page.locator('.second-card').count(), 1, 'the hovered card stays open');
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };

      await t.test('focus on a link in the card', withFocusInFirst(async () => {}));

      await t.test('focus on a link in a preview nested in the card', withFocusInFirst(async (page, tabKey) => {
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-nested-link');
        await page.locator('.first-nested-card').waitFor({ state: 'visible' });
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-nested-inner', 'Tab moves focus into the nested card');
      }));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
