import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// An AlertDialog and a CommandPalette end their entry fully shown, on a device with touch points as without: React Aria
// hides a modal with inline styles until it is ready, which on a touch device is frames later, and the motion must not
// keep those styles as the ones it settles back to. Each opening leaves no inline opacity, clip, clip-path or mask on the
// popup or the backdrop. Reduced motion turned on while an overlay exits still lets the exit end, so the overlay leaves
// the page: the AlertDialog, CommandPalette (opaque, and translucent, whose backdrop fades its scrim colour) and Dialog
// backdrops (a Dialog centred and as a sheet), the Tooltip, the DatePicker popover, which Motion animates itself, and the
// MultiSelect popup, which exits on CSS keyframes. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Dialog, Tooltip } from '/src/overlays.ts';
import { DatePicker } from '/src/fields.ts';
import { MultiSelect } from '/src/supplemental/multi-select.ts';
import { AlertDialog } from '/src/supplemental/alert-dialog.ts';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
const kind = new URLSearchParams(location.search).get('kind');
// An overlay the test opens and closes through window.__setOpen.
function Controlled({ render }) {
  const [open, setOpen] = React.useState(false);
  window.__setOpen = setOpen;
  return render(open, setOpen);
}
const controlledDialog = (presentation) => () => h(Controlled, { render: (open, setOpen) => h(Dialog, { open, onOpenChange: setOpen, presentation, title: 'Review changes', trigger: h('button', { id: 'trigger', type: 'button' }, 'Open dialog') }, h('p', null, 'Dialog body')) });
const palette = (translucent) => h(CommandPalette.Root, null,
  h(CommandPalette.Trigger, { id: 'trigger' }, 'Commands'),
  h(CommandPalette.Backdrop, { scrim: true }, h(CommandPalette.Popup, { translucent },
    h(CommandPalette.Title, null, 'Commands'),
    h(CommandPalette.Close, { id: 'close' }),
    h(CommandPalette.Content, null,
      h(CommandPalette.SearchField, null, h(CommandPalette.Input, { placeholder: 'Search commands' })),
      h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'alpha', title: 'Alpha' }))))));
const overlays = {
  alert: () => h(AlertDialog.Root, null,
    h(AlertDialog.Trigger, { id: 'trigger' }, 'Delete item'),
    h(AlertDialog.Backdrop, null, h(AlertDialog.Popup, null, h(AlertDialog.Content, null,
      h(AlertDialog.Title, null, 'Delete item?'),
      h(AlertDialog.Description, null, 'This cannot be undone.'),
      h(AlertDialog.Actions, null, h(AlertDialog.Close, { id: 'close' }, 'Cancel')))))),
  palette: () => palette(false),
  translucent: () => palette(true),
  tooltip: () => h(Controlled, { render: (open, setOpen) => h(Tooltip, { open, onOpenChange: setOpen, delay: 0, trigger: h('button', { id: 'trigger', type: 'button' }, 'Info'), content: 'Helpful description' }) }),
  dialog: controlledDialog('center'),
  sheet: controlledDialog('sheet'),
  date: () => h(Controlled, { render: (open, setOpen) => h(DatePicker, { open, onOpenChange: setOpen, label: 'Due date', defaultValue: '2026-08-26' }) }),
  multi: () => h(MultiSelect.Root, { label: 'Fruit', items: [{ id: 'apple', name: 'Apple' }, { id: 'pear', name: 'Pear' }] }, (item) => h(MultiSelect.Item, { id: item.id }, item.name)),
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
// True once every node is in the page, fully opaque, with no hiding style inline and no transition left. React Aria
// reveals a touch device's modal only after its focus hold (600 ms, on timers a slow page runs late), and the popup's
// spring is driven from script, so it shows in no getAnimations(): it is done when the inline opacity it writes is gone.
const isSettled = (selectors) => selectors.every((selector) => {
  const node = document.querySelector(selector);
  if (!node || getComputedStyle(node).opacity !== '1' || node.getAnimations().length > 0) return false;
  return ['opacity', 'clip', 'clip-path', 'mask-image', '-webkit-mask-image'].every((property) => !node.style.getPropertyValue(property));
});

async function withPage(engine, run) {
  const { url, close } = await startServer({
    entries: ['src/overlays.ts', 'src/fields.ts', 'src/supplemental/alert-dialog.ts', 'src/supplemental/command-palette.ts', 'src/supplemental/multi-select.ts'],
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
      await tab.locator('#root > *').first().waitFor({ timeout: 15_000 });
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
                // Waits for the settled state however late React Aria reveals the modal; one that never settles is read
                // once the deadline passes, so the assertions below fail with the styles it kept.
                await tab.waitForFunction(isSettled, [popup, backdrop], { timeout: 10_000 }).catch(() => undefined);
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

  const exitCases = {
    'AlertDialog and CommandPalette backdrops leave': [{ kind: 'alert', node: modals.alert.backdrop }, { kind: 'palette', node: modals.palette.backdrop }, { kind: 'translucent', node: modals.palette.backdrop }],
    'A Tooltip leaves': [{ kind: 'tooltip', node: '.muxui-tooltip' }],
    'A Dialog backdrop, centred and as a sheet, leaves': [{ kind: 'dialog', node: '.muxui-dialog__backdrop' }, { kind: 'sheet', node: '.muxui-dialog__backdrop' }],
    'DatePicker and MultiSelect popovers leave': [{ kind: 'date', node: '.muxui-date-popover' }, { kind: 'multi', node: '.muxui-multi-select__popup' }],
  };
  // How a kind opens and closes: through window.__setOpen, its trigger and #close, or its trigger and Escape.
  const via = { tooltip: 'setter', dialog: 'setter', sheet: 'setter', date: 'setter', alert: 'close', palette: 'close', translucent: 'close', multi: 'escape' };
  const opener = { multi: '.muxui-multi-select__trigger' };
  for (const [subject, cases] of Object.entries(exitCases)) test(`${subject} the page when reduced motion turns on during its exit in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withPage(engine, async (browser, visit) => {
      const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
      try {
        for (const { kind, node } of cases) {
          await t.test(kind, async () => {
            const { tab, errors } = await visit(context, kind);
            const label = `${engine}, ${kind}`;
            // A long exit, so reduced motion surely arrives while it runs.
            await tab.evaluate(() => {
              for (const name of ['modal-dismiss', 'dismiss']) document.documentElement.style.setProperty(`--muxui-semantic-motion-${name}-transition-duration`, '1500ms');
            });
            if (via[kind] === 'setter') await tab.evaluate(() => window.__setOpen(true));
            else await tab.locator(opener[kind] ?? '#trigger').click();
            await tab.locator(node).waitFor({ timeout: 5000 });
            await tab.waitForFunction((selector) => {
              const overlay = document.querySelector(selector);
              return overlay && !overlay.hasAttribute('data-muxui-state-entering') && overlay.getAnimations().length === 0;
            }, node, { timeout: 5000 });
            // One task: start the exit, wait for its transition to run, then turn reduced motion on around the whole page.
            const exiting = await tab.evaluate(async ({ selector, how }) => {
              if (how === 'setter') window.__setOpen(false);
              else if (how === 'close') document.getElementById('close').click();
              else document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
              const deadline = performance.now() + 1000;
              while (performance.now() < deadline) {
                const overlay = document.querySelector(selector);
                if (overlay?.hasAttribute('data-muxui-state-exiting') && overlay.getAnimations().length > 0) {
                  document.documentElement.setAttribute('data-muxui-motion', 'reduced');
                  return true;
                }
                await new Promise((resolve) => requestAnimationFrame(resolve));
              }
              return false;
            }, { selector: node, how: via[kind] });
            assert.equal(exiting, true, `${label}: the exit transition runs before reduced motion turns on`);
            await tab.locator(node).waitFor({ state: 'detached', timeout: 5000 }).catch(async () => {
              const held = await tab.evaluate((selector) => {
                const overlay = document.querySelector(selector);
                return overlay && { attributes: overlay.getAttributeNames(), animations: overlay.getAnimations().map((animation) => animation.playState) };
              }, node);
              assert.fail(`${label}: the overlay stayed in the page after reduced motion turned on during its exit: ${JSON.stringify(held)}`);
            });
            assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
            await tab.close();
          });
        }
      } finally {
        await context.close();
      }
    });
  });
}
