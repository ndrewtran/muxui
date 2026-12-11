import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// React Aria stops every key on a trigger whose keydown handler runs unless the handler passes it on. A Popover trigger
// with no handler of its own passes on the keys the Popover does not use, as it would with no handler at all; one with
// the consumer's own onKeyDown leaves the choice to that handler, so a key it does not pass on stops there. Escape still
// closes a non-modal Popover either way. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Popover } from '/src/overlays.ts';
  import { Button } from '/src/button.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.reached = [];
  window.own = [];
  const onKeyDown = params.has('own') ? (event) => window.own.push(event.key) : undefined;
  createRoot(document.getElementById('root')).render(
    h('div', { id: 'around', onKeyDown: (event) => window.reached.push(event.key) },
      h(Popover, { 'aria-label': 'Details', modal: false, trigger: h(Button, { id: 'trigger', onKeyDown }, 'Open details') },
        h('p', null, 'Details'))));
  document.documentElement.dataset.ready = 'true';`;

const WAIT = { polling: 50, timeout: 3000 };

let server;
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], modules: { '/entry.mjs': entry }, pages: { '/keys.html': () => pageShell({ body: '<div id="root"></div>', entry: '/entry.mjs' }) } });
});
after(async () => {
  await server?.close();
});

for (const engine of browserEngines()) {
  let browser;
  const withPage = (query, body) => async () => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 800, height: 400 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${server.url}/keys.html${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
      await awaitFontsAndFrames(page);
      await page.evaluate(() => document.querySelector('#trigger').focus());
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  /** Opens the Popover with Enter, presses `a`, and closes the Popover with Escape on the trigger. */
  const pressKeys = async (page) => {
    await page.keyboard.press('Enter');
    await page.waitForSelector('.muxui-popover', WAIT);
    await page.evaluate(() => document.querySelector('#trigger').focus());
    await page.evaluate(() => { window.reached = []; });
    await page.keyboard.press('a');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.muxui-popover'), undefined, WAIT);
    return page.evaluate(() => ({ reached: window.reached, own: window.own }));
  };

  test(`a Popover trigger passes on the keys it does not use only when it has no handler of its own in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('with no handler of its own, a key the Popover does not use reaches the element around the trigger', withPage('', async (page) => {
      assert.deepEqual(await pressKeys(page), { reached: ['a'], own: [] });
    }));

    await t.test('with the consumer\'s own handler, the key stops at the trigger as React Aria stops it', withPage('?own', async (page) => {
      const { reached, own } = await pressKeys(page);
      assert.deepEqual({ reached, own: own.filter((key) => key !== 'Enter') }, { reached: [], own: ['a', 'Escape'] });
    }));
  });

  after(async () => {
    await browser?.close();
  });
}
