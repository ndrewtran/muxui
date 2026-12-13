import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A Menu pressed open again while it is still exiting from a chosen item takes focus, as one opened from closed does, so
// the arrow keys move through it. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
window.actions = [];
createRoot(document.getElementById('root')).render(h('div', { id: 'ready' },
  h(Menu.Root, null,
    h(Menu.Trigger, { id: 'trigger' }, 'Actions'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions', items: ['Follow', 'Mute'], onAction: (item) => window.actions.push(item.label) })))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  // The Menu takes a second to exit, so the press lands inside its exit.
  head: '<link rel="stylesheet" href="/generated/styles.css"><style>.muxui-menu__popup { --muxui-semantic-motion-dismiss-transition-duration: 1000ms; }</style>',
  bodyAttributes: 'style="margin: 16px"',
  body: '<div id="root"></div>',
  entry: '/menu-reopen-entry.mjs',
});

const POPUP = '.muxui-menu__popup';

for (const engine of browserEngines()) {
  test(`a Menu pressed open again as it exits takes focus in ${engine}`, { timeout: 120_000 }, async () => {
    const server = await startServer({ entries: ['src/collections.mjs'], pages: { '/menu-reopen.html': page }, modules: { '/menu-reopen-entry.mjs': entry } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage();
      tab.setDefaultTimeout(5_000);
      await tab.goto(`${server.url}/menu-reopen.html`, { waitUntil: 'load' });
      await tab.locator('#ready').waitFor();
      await awaitFontsAndFrames(tab);
      const press = async (locator) => {
        const box = await locator.boundingBox();
        await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await tab.mouse.down();
        await tab.mouse.up();
      };

      await press(tab.locator('#trigger'));
      await tab.locator(`${POPUP}:not([data-muxui-state-exiting])`).waitFor();
      await press(tab.getByRole('menuitem', { name: 'Follow' }));
      // Marked in the page as the trigger is pressed, so the press provably lands while the Menu exits.
      await tab.evaluate(() => document.addEventListener('pointerdown', () => {
        window.exitingAtPress = Boolean(document.querySelector('.muxui-menu__popup[data-muxui-state-exiting]'));
      }, { capture: true, once: true }));
      await press(tab.locator('#trigger'));
      assert.equal(await tab.evaluate(() => window.exitingAtPress), true, 'the trigger is pressed while the Menu exits');
      await tab.locator(`${POPUP}:not([data-muxui-state-exiting])`).waitFor();
      await tab.waitForFunction(() => document.activeElement?.closest('.muxui-menu__popup'));

      await tab.keyboard.press('ArrowDown');
      await tab.waitForFunction(() => document.activeElement?.textContent === 'Follow');
      await tab.keyboard.press('ArrowDown');
      await tab.waitForFunction(() => document.activeElement?.textContent === 'Mute');
      await tab.keyboard.press('Enter');
      await tab.locator(POPUP).waitFor({ state: 'detached' });
      assert.deepEqual(await tab.evaluate(() => window.actions), ['Follow', 'Mute']);
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
