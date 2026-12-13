import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A preview card opened by hover, with keyboard focus inside it or inside a preview nested in it, gives way to another
// preview the pointer hovers: that card opens, the focused one closes, and focus goes back to the closed card's trigger
// without reopening it, rather than dropping to the page. Focus outside the card stays where it is; focus in a
// controlled card that refuses the close stays in the card, and is not taken later, once it has moved to the page, by a
// close the card accepts; and a trigger that cannot take focus (disabled, inert or hidden) still opens on its next
// keyboard focus once it can. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.changes = [];
  // ?refuse: the first card is controlled and, while window.refuse is set, ignores a close.
  window.refuse = params.has('refuse');

  function Card({ name, left }) {
    // ?button: the first trigger is a button the page can disable. window.blockFirst makes the first trigger unable to
    // take focus: 'inert' puts it in an inert element, 'hidden' hides it with visibility, and null undoes either.
    const [open, setOpen] = React.useState(false);
    const [disabled, setDisabled] = React.useState(false);
    const [block, setBlock] = React.useState(null);
    const first = name === 'first';
    React.useEffect(() => {
      if (!first) return;
      window.setFirstDisabled = setDisabled;
      window.blockFirst = setBlock;
    }, [first]);
    const controlled = first && params.has('refuse') ? { open } : {};
    const trigger = first && params.has('button')
      ? h('button', { id: 'first-link', type: 'button', disabled }, name)
      : h('a', { id: name + '-link', href: '#' + name }, name);
    return h('div', { inert: block === 'inert', style: { position: 'absolute', left, top: 120, visibility: block === 'hidden' ? 'hidden' : undefined } },
      h(PreviewTrigger, { 'aria-label': name, className: name + '-card', delay: 100, closeDelay: 200, placement: 'bottom-start', ...controlled,
        onOpenChange: (next) => {
          window.changes.push(name + ' ' + next);
          if (next || !window.refuse) setOpen(next);
        },
        trigger },
        h('div', { style: { width: 160 } },
          h('a', { id: name + '-inner', href: '#' + name + '-more' }, name + ' details'),
          h(PreviewTrigger, { 'aria-label': name + ' nested', className: name + '-nested-card', delay: 100, closeDelay: 200, placement: 'end',
            onOpenChange: (next) => window.changes.push(name + '-nested ' + next),
            trigger: h('a', { id: name + '-nested-link', href: '#' + name + '-nested' }, name + ' nested') },
            h('a', { id: name + '-nested-inner', href: '#' + name + '-nested-more' }, 'nested details')))));
  }

  createRoot(document.getElementById('root')).render(h(React.Fragment, null,
    h('button', { id: 'before', type: 'button', style: { position: 'absolute', left: 4, top: 4 } }, 'Before'),
    h(Card, { name: 'first', left: 40 }),
    h(Card, { name: 'second', left: 720 }),
    h('input', { id: 'outside', 'aria-label': 'Outside', style: { position: 'absolute', left: 40, top: 520 } })));
  document.documentElement.dataset.ready = 'true';`;

/** The middle of `selector`. */
async function centre(page, selector) {
  const box = await page.locator(selector).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
const changes = (page) => page.evaluate(() => window.changes);
/** Waits `ms` in page time. */
const pause = (page, ms) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);

/** Moves the pointer from wherever it is onto `selector`, in steps, so the pointer is the last interaction. */
async function hover(page, selector) {
  const { x, y } = await centre(page, selector);
  await page.mouse.move(x, y, { steps: 4 });
}

for (const engine of browserEngines()) {
  test(`a hover swap returns keyboard focus from the closed card to its trigger in ${engine}`, { timeout: 90_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts'],
      pages: { '/swap-focus.html': () => pageShell({ body: '<div id="root"></div>', entry: '/swap-focus-entry.mjs' }) },
      modules: { '/swap-focus-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // WebKit on macOS moves keyboard focus between links and buttons only with Option+Tab, as in the disabled-cooldown test.
      const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      /** Tabs from the button before the cards onto the first trigger. */
      const tabToFirst = async (page) => {
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-link', 'Tab moves focus onto the trigger');
      };
      // Runs one case on its own page, with the first card opened by hover.
      const withFirstOpen = (query, body) => async () => {
        const context = await browser.newContext({ viewport: { width: 1200, height: 600 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${server.url}/swap-focus.html${query}`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await awaitFontsAndFrames(page);
          await page.mouse.move(1100, 560);
          await hover(page, '#first-link');
          await page.locator('.first-card').waitFor({ state: 'visible' });
          await body(page);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };
      /** Tabs onto the first trigger and from it into the card. */
      const tabIntoFirst = async (page) => {
        await tabToFirst(page);
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-inner', 'Tab moves focus into the card');
      };
      /** Hovers the second trigger and waits until its card is open and the first card is gone. */
      const swap = async (page) => {
        await hover(page, '#second-link');
        await page.locator('.second-card').waitFor({ state: 'visible' });
        await page.locator('.first-card').waitFor({ state: 'detached' });
        await pause(page, 400);
      };

      await t.test('focus on a link in the card returns to its trigger', withFirstOpen('', async (page) => {
        await tabIntoFirst(page);
        await swap(page);
        assert.equal(await activeId(page), 'first-link');
        assert.deepEqual(await changes(page), ['first true', 'first false', 'second true'], 'the trigger taking focus does not reopen its card');
      }));

      await t.test('focus on a link in a preview nested in the card returns to the card\'s trigger', withFirstOpen('', async (page) => {
        await tabIntoFirst(page);
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-nested-link');
        await page.locator('.first-nested-card').waitFor({ state: 'visible' });
        await page.keyboard.press(tabKey);
        assert.equal(await activeId(page), 'first-nested-inner', 'Tab moves focus into the nested card');
        await swap(page);
        assert.equal(await activeId(page), 'first-link');
        assert.deepEqual(await changes(page), ['first true', 'first-nested true', 'first false', 'first-nested false', 'second true']);
      }));

      await t.test('focus outside the card stays where it is', withFirstOpen('', async (page) => {
        await page.locator('#outside').focus();
        await swap(page);
        assert.equal(await activeId(page), 'outside');
        assert.deepEqual(await changes(page), ['first true', 'first false', 'second true']);
      }));

      await t.test('focus in a controlled card that refuses the close stays in the card', withFirstOpen('?refuse', async (page) => {
        await tabIntoFirst(page);
        await hover(page, '#second-link');
        await page.locator('.second-card').waitFor({ state: 'visible' });
        await pause(page, 400);
        assert.equal(await page.locator('.first-card').count(), 1, 'the refused card stays open');
        assert.equal(await activeId(page), 'first-inner');
        assert.deepEqual(await changes(page), ['first true', 'first false', 'second true']);
      }));

      // The refused swap's focus return is dropped once the card renders open, so a close accepted later does not take
      // focus from wherever it has gone since.
      await t.test('focus that leaves a card which refused a swap is not taken by its later close', withFirstOpen('?refuse', async (page) => {
        await tabIntoFirst(page);
        await hover(page, '#second-link');
        await page.locator('.second-card').waitFor({ state: 'visible' });
        await pause(page, 400);
        assert.equal(await activeId(page), 'first-inner', 'focus stays in the refused card');
        await page.evaluate(() => { window.refuse = false; });
        // Empty page: focus moves to the page, and the pointer leaving both cards closes them.
        await page.mouse.click(600, 500);
        assert.equal(await activeId(page), 'BODY');
        await page.locator('.first-card').waitFor({ state: 'detached' });
        await pause(page, 400);
        assert.equal(await activeId(page), 'BODY', 'focus stays on the page');
        assert.deepEqual((await changes(page)).filter((change) => change.startsWith('first')), ['first true', 'first false', 'first false']);
      }));

      // A trigger disabled while its card is open cannot take focus back. Returning it anyway would leave the trigger's
      // hook ignoring its next focus, so once enabled again it would not open on keyboard focus.
      await t.test('a trigger that cannot take focus still opens on its next keyboard focus', withFirstOpen('?button', async (page) => {
        await tabIntoFirst(page);
        await page.evaluate(() => window.setFirstDisabled(true));
        await swap(page);
        await page.evaluate(() => window.setFirstDisabled(false));
        await page.mouse.move(1100, 560, { steps: 4 });
        await page.locator('.second-card').waitFor({ state: 'detached' });
        await tabToFirst(page);
        await page.locator('.first-card').waitFor({ state: 'visible' });
        assert.deepEqual(await changes(page), ['first true', 'first false', 'second true', 'second false', 'first true']);
      }));

      for (const block of ['inert', 'hidden']) {
        await t.test(`a trigger made ${block} during the swap still opens on its next keyboard focus`, withFirstOpen('', async (page) => {
          await tabIntoFirst(page);
          await page.evaluate((block) => window.blockFirst(block), block);
          await swap(page);
          await page.evaluate(() => window.blockFirst(null));
          await page.mouse.move(1100, 560, { steps: 4 });
          await page.locator('.second-card').waitFor({ state: 'detached' });
          await tabToFirst(page);
          await page.locator('.first-card').waitFor({ state: 'visible' });
          assert.deepEqual(await changes(page), ['first true', 'first false', 'second true', 'second false', 'first true']);
        }));
      }
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
