import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// An AlertDialog and a CommandPalette end their entry fully shown, on a device with touch points as without: React Aria
// hides a modal with inline styles until it is ready, which on a touch device is frames later, and the motion must not
// keep those styles as the ones it settles back to. Each opening leaves no inline opacity, clip, clip-path or mask on the
// popup or the backdrop. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AlertDialog } from '/src/supplemental/alert-dialog.ts';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
const kind = new URLSearchParams(location.search).get('kind');
const overlays = {
  alert: () => h(AlertDialog.Root, null,
    h(AlertDialog.Trigger, { id: 'trigger' }, 'Delete item'),
    h(AlertDialog.Backdrop, null, h(AlertDialog.Popup, null, h(AlertDialog.Content, null,
      h(AlertDialog.Title, null, 'Delete item?'),
      h(AlertDialog.Description, null, 'This cannot be undone.'),
      h(AlertDialog.Actions, null, h(AlertDialog.Close, { id: 'close' }, 'Cancel')))))),
  palette: () => h(CommandPalette.Root, null,
    h(CommandPalette.Trigger, { id: 'trigger' }, 'Commands'),
    h(CommandPalette.Backdrop, { scrim: true }, h(CommandPalette.Popup, null,
      h(CommandPalette.Title, null, 'Commands'),
      h(CommandPalette.Close, { id: 'close' }),
      h(CommandPalette.Content, null,
        h(CommandPalette.SearchField, null, h(CommandPalette.Input, { placeholder: 'Search commands' })),
        h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'alpha', title: 'Alpha' })))))),
};
createRoot(document.getElementById('root')).render(overlays[kind]());
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/overlay-motion-settling-entry.mjs',
});

const modals = {
  alert: { popup: '.muxui-alert-dialog__popup', backdrop: '.muxui-alert-dialog__backdrop' },
  palette: { popup: '.muxui-command-palette__popup', backdrop: '.muxui-command-palette__backdrop' },
};

// The computed opacity and the inline styles React Aria uses to hide an overlay that is not ready yet, once the
// transitions still running on the nodes have ended (an entry can start only when React Aria shows the overlay).
const readSettled = async (selectors) => {
  const running = selectors.flatMap((selector) => document.querySelector(selector)?.getAnimations() ?? []);
  await Promise.race([Promise.all(running.map((animation) => animation.finished.catch(() => undefined))), new Promise((resolve) => setTimeout(resolve, 3000))]);
  return Object.fromEntries(selectors.map((selector) => {
    const node = document.querySelector(selector);
    if (!node) return [selector, null];
    const inline = (property) => node.style.getPropertyValue(property);
    return [selector, {
      opacity: getComputedStyle(node).opacity,
      inline: { opacity: inline('opacity'), clip: inline('clip'), clipPath: inline('clip-path'), mask: inline('mask-image') || inline('-webkit-mask-image') },
    }];
  }));
};
const settled = { opacity: '1', inline: { opacity: '', clip: '', clipPath: '', mask: '' } };

async function withPage(engine, run) {
  const { url, close } = await startServer({
    entries: ['src/supplemental/alert-dialog.ts', 'src/supplemental/command-palette.ts'],
    pages: { '/overlay.html': page },
    modules: { '/overlay-motion-settling-entry.mjs': entry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const visit = async (context, kind) => {
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/overlay.html?kind=${kind}`, { waitUntil: 'load' });
      await tab.locator('#trigger').waitFor({ timeout: 15_000 });
      await awaitFontsAndFrames(tab);
      return { tab, errors };
    };
    await run(browser, visit);
  } finally {
    await browser?.close();
    await close();
  }
}

for (const engine of browserEngines()) {
  test(`AlertDialog and CommandPalette end their entry fully shown, with touch and without, in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPage(engine, async (browser, visit) => {
      for (const hasTouch of [false, true]) {
        const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US', hasTouch });
        // Firefox and WebKit report no touch points under hasTouch, and the touch points are all React Aria reads here.
        if (hasTouch) await context.addInitScript(() => {
          if (navigator.maxTouchPoints === 0) Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 1 });
        });
        try {
          for (const [kind, { popup, backdrop }] of Object.entries(modals)) {
            await t.test(`${kind}${hasTouch ? ' with touch' : ''}`, async () => {
              const { tab, errors } = await visit(context, kind);
              const touchPoints = await tab.evaluate(() => navigator.maxTouchPoints);
              if (hasTouch) assert.ok(touchPoints > 0, `${engine}: the touch context reports touch points`);
              // The second opening reuses nothing of the first; both must end shown.
              for (const opening of ['first', 'second']) {
                const label = `${engine}, ${kind}${hasTouch ? ' with touch' : ''}, ${opening} opening`;
                await tab.locator('#trigger').click();
                await tab.locator(popup).waitFor({ timeout: 5000 });
                // React Aria holds a touch device's modal hidden for up to 600 ms while an input takes focus; read after that.
                await tab.waitForTimeout(1000);
                const read = await tab.evaluate(readSettled, [popup, backdrop]);
                assert.deepEqual(read[popup], settled, `${label}: the popup ends its entry fully shown with no hiding style left`);
                assert.deepEqual(read[backdrop], settled, `${label}: the backdrop ends its entry fully shown with no hiding style left`);
                await tab.locator('#close').click();
                await tab.locator(backdrop).waitFor({ state: 'detached', timeout: 5000 });
              }
              assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
              await tab.close();
            });
          }
        } finally {
          await context.close();
        }
      }
    });
  });
}
