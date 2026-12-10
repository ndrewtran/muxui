import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A preview that is already open keeps the transition it opened with when it is asked to open again: the pointer back
// on its trigger from the gap below it or from the card, or keyboard focus arriving on the trigger. Only a warm swap,
// a preview that starts to open while another was just open, opens with no transition. The triggers sit well below
// the top of the page, where no engine restarts a hover on its own. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  // Each request a trigger makes to open, in order: the pointer coming onto it from outside, or focus arriving on it.
  window.requests = [];
  document.addEventListener('pointerover', (event) => {
    const link = event.target.closest?.('a[id]');
    if (link && !link.contains(event.relatedTarget)) window.requests.push('pointer ' + link.id);
  }, true);
  document.addEventListener('focusin', (event) => {
    if (event.target.matches('a[id]')) window.requests.push('focus ' + event.target.id);
  }, true);

  function Card({ name, left }) {
    return h('div', { style: { position: 'absolute', left, top: 320 } },
      h(PreviewTrigger, { 'aria-label': name, className: name + '-card', delay: 100, closeDelay: 300, placement: 'bottom-start',
        trigger: h('a', { id: name + '-link', href: '#' + name }, name) },
        h('div', { style: { width: 160, height: 40 } }, name + ' details')));
  }

  createRoot(document.getElementById('root')).render(h(React.Fragment, null,
    h('button', { id: 'before', type: 'button', style: { position: 'absolute', left: 40, top: 320 } }, 'Before'),
    h(Card, { name: 'first', left: 240 }),
    h(Card, { name: 'second', left: 720 })));
  document.documentElement.dataset.ready = 'true';`;

/** The middle of `selector`, and its bottom edge. */
async function boxOf(page, selector) {
  const box = await page.locator(selector).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, bottom: box.y + box.height };
}

/** Waits until the triggers have made `count` requests to open, then two frames, so React has rendered each one. */
async function settleAfterRequests(page, count) {
  await page.waitForFunction((count) => window.requests.length >= count, count);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** The card's inline and computed transition durations. */
const transitionOf = (page, name) => page.locator(`.${name}-card`).evaluate((card) => ({ inline: card.style.transitionDuration, computed: getComputedStyle(card).transitionDuration }));

/** Asserts the card is open and keeps the transition it opened with: none set inline, and a computed one above zero. */
async function expectAnimated(page, name, when) {
  assert.equal(await page.locator(`.${name}-card`).count(), 1, `the ${name} card is open ${when}`);
  const transition = await transitionOf(page, name);
  const requests = await page.evaluate(() => window.requests.join(', '));
  assert.equal(transition.inline, '', `the ${name} card has no inline transition-duration ${when} (${JSON.stringify(transition)}; requests ${requests})`);
  assert.doesNotMatch(transition.computed, /^0s(?:, 0s)*$/u, `the ${name} card keeps a transition ${when} (${JSON.stringify(transition)})`);
}

for (const engine of browserEngines()) {
  test(`an open preview asked to open again keeps its transition in ${engine}`, { timeout: 60_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts'],
      pages: { '/keep-open.html': () => pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', body: '<div id="root"></div>', entry: '/keep-open-entry.mjs' }) },
      modules: { '/keep-open-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // WebKit on macOS moves keyboard focus between links only with Option+Tab, as in the disabled-cooldown test.
      const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      // Runs one case on its own page, so the preview group starts cold, with the first card opened by a hover.
      const withOpenFirst = (body) => async () => {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${server.url}/keep-open.html`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await awaitFontsAndFrames(page);
          await page.mouse.move(1400, 880);
          const link = await boxOf(page, '#first-link');
          await page.mouse.move(link.x, link.y, { steps: 4 });
          await page.locator('.first-card').waitFor({ state: 'visible' });
          await settleAfterRequests(page, 1);
          await expectAnimated(page, 'first', 'after a cold open');
          await body(page, link);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };

      await t.test('the pointer moves off the trigger toward the card and back', withOpenFirst(async (page, link) => {
        // Inside the 8px gap between the trigger and the card, so on neither.
        await page.mouse.move(link.x, link.bottom + 4);
        await page.mouse.move(link.x, link.y);
        await settleAfterRequests(page, 2);
        await expectAnimated(page, 'first', 'after the pointer comes back onto the trigger');
      }));

      await t.test('the pointer moves onto the card and back onto the trigger', withOpenFirst(async (page, link) => {
        const card = await boxOf(page, '.first-card');
        await page.mouse.move(card.x, card.y, { steps: 4 });
        await page.mouse.move(link.x, link.y, { steps: 4 });
        await settleAfterRequests(page, 2);
        await expectAnimated(page, 'first', 'after the pointer comes back from the card');
      }));

      await t.test('keyboard focus arrives on the trigger of a preview open from hover', withOpenFirst(async (page) => {
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        await settleAfterRequests(page, 2);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'first-link', 'Tab moves focus onto the trigger');
        await expectAnimated(page, 'first', 'after keyboard focus arrives on its trigger');
      }));

      await t.test('a warm swap opens the next preview with no transition', withOpenFirst(async (page) => {
        // Straight onto the second trigger in one event, while the first card is open and the group warm.
        const second = await boxOf(page, '#second-link');
        await page.mouse.move(second.x, second.y);
        await page.locator('.second-card').waitFor({ state: 'visible' });
        await page.locator('.first-card').waitFor({ state: 'detached' });
        assert.equal((await transitionOf(page, 'second')).inline, '0s', 'the card a warm swap opens has no transition');
      }));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
