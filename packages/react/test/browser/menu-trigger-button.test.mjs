import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Menu.Trigger renders as the Button of the same variant, size and state, and an icon-only Menu.Trigger as the IconButton:
// each pair below lays out the same box, radius, colours, border and keyboard focus ring, and an icon-only trigger is square
// at every size. An icon-only trigger still opens its menu by pointer and keyboard. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { IconButton } from '/src/supplemental/icon-button.ts';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
const icon = () => h('svg', { viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': 'true' }, h('circle', { cx: 3, cy: 8, r: 1.5 }), h('circle', { cx: 8, cy: 8, r: 1.5 }), h('circle', { cx: 13, cy: 8, r: 1.5 }));
const list = h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions' }, h(Menu.Item, { id: 'copy' }, 'Copy')));
const rows = [];
for (const variant of ['neutral', 'ghost']) {
  for (const size of ['xs', 'sm', 'md', 'lg']) {
    for (const state of ['rest', 'disabled', 'pending']) {
      const props = { variant, size, disabled: state === 'disabled', pending: state === 'pending' };
      const id = [variant, size, state].join('-');
      rows.push(h('div', { key: id, style: { display: 'flex', gap: 16, alignItems: 'center', marginBottom: 8 } },
        h(Button, { ...props, id: 'button-' + id }, 'Actions'),
        h(Menu.Root, null, h(Menu.Trigger, { ...props, id: 'trigger-' + id }, 'Actions'), list),
        h(IconButton, { ...props, id: 'icon-button-' + id, 'aria-label': 'Actions' }, icon()),
        h(Menu.Root, null, h(Menu.Trigger, { ...props, iconOnly: true, id: 'icon-trigger-' + id, 'aria-label': 'Actions' }, icon()), list)));
    }
  }
}
createRoot(document.getElementById('root')).render(h('div', { id: 'ready' }, rows));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/menu-trigger-entry.mjs',
});

// The painted box of an element, read once its transitions have finished.
const look = (locator) => locator.evaluate(async (node) => {
  await Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
  const { width, height } = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  // Firefox lays a box out to within a layout unit of where it sits on the row, so sizes compare to the hundredth.
  const round = (value) => Math.round(value * 100) / 100;
  return {
    width: round(width), height: round(height),
    radius: style.borderRadius, background: style.backgroundColor, color: style.color,
    outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`, shadow: style.boxShadow, opacity: style.opacity,
  };
});

for (const engine of browserEngines()) {
  test(`Menu.Trigger looks like Button and IconButton in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/button.ts', 'src/collections.mjs', 'src/supplemental/icon-button.ts'],
      pages: { '/menu-trigger.html': page },
      modules: { '/menu-trigger-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 1400 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/menu-trigger.html`, { waitUntil: 'load' });
      await tab.locator('#ready').waitFor();
      await awaitFontsAndFrames(tab);

      await t.test('each trigger matches its Button at rest, disabled and pending, and an icon-only one is square', async () => {
        for (const variant of ['neutral', 'ghost']) {
          for (const size of ['xs', 'sm', 'md', 'lg']) {
            for (const state of ['rest', 'disabled', 'pending']) {
              const id = [variant, size, state].join('-');
              const trigger = await look(tab.locator(`#trigger-${id}`));
              const iconTrigger = await look(tab.locator(`#icon-trigger-${id}`));
              assert.deepEqual(trigger, await look(tab.locator(`#button-${id}`)), `${id}: Menu.Trigger and Button`);
              assert.deepEqual(iconTrigger, await look(tab.locator(`#icon-button-${id}`)), `${id}: icon-only Menu.Trigger and IconButton`);
              assert.equal(iconTrigger.width, iconTrigger.height, `${id}: an icon-only trigger is square`);
              if (state === 'rest') t.diagnostic(`${id}: text ${trigger.width}x${trigger.height}, icon ${iconTrigger.width}x${iconTrigger.height}, radius ${trigger.radius}, background ${trigger.background}, colour ${trigger.color}, outline ${trigger.outline}`);
            }
          }
        }
      });

      await t.test('keyboard focus draws the Button ring on each trigger', async () => {
        // A Tab puts the page in keyboard modality, so a scripted focus then shows the ring.
        await tab.keyboard.press('Tab');
        for (const size of ['xs', 'sm', 'md', 'lg']) {
          const id = `neutral-${size}-rest`;
          const ring = async (selector) => {
            await tab.locator(selector).focus();
            return look(tab.locator(selector));
          };
          const button = await ring(`#button-${id}`);
          assert.notEqual(button.shadow, 'none', `${id}: the Button shows its ring`);
          assert.deepEqual(await ring(`#trigger-${id}`), button, `${id}: Menu.Trigger focus`);
          assert.deepEqual(await ring(`#icon-trigger-${id}`), await ring(`#icon-button-${id}`), `${id}: icon-only Menu.Trigger focus`);
          if (size === 'md') t.diagnostic(`${id} focus ring: ${button.shadow}`);
        }
      });

      await t.test('an icon-only trigger opens its menu by pointer and by keyboard', async () => {
        const trigger = tab.locator('#icon-trigger-ghost-md-rest');
        const menu = tab.locator('[role="menu"]');
        await trigger.click();
        await menu.waitFor({ timeout: 5000 });
        assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
        await tab.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached', timeout: 5000 });
        // React Aria restores focus a frame after the menu unmounts, so wait for it instead of reading when the menu detaches.
        await tab.waitForFunction((node) => document.activeElement === node, await trigger.elementHandle(), { timeout: 5000 }).catch(() => {});
        assert.ok(await trigger.evaluate((node) => node === document.activeElement), 'Escape returns focus to the trigger');
        await tab.keyboard.press('Enter');
        await menu.waitFor({ timeout: 5000 });
        assert.equal(await trigger.getAttribute('aria-haspopup'), 'true');
        await tab.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached', timeout: 5000 });
      });

      await t.test('a pending trigger does not open its menu', async () => {
        // A pending Button is aria-disabled, so the click is forced past Playwright's enabled check.
        for (const selector of ['#trigger-neutral-md-pending', '#icon-trigger-neutral-md-pending']) {
          await tab.locator(selector).click({ force: true });
          await tab.keyboard.press('Enter');
        }
        await awaitFontsAndFrames(tab);
        assert.equal(await tab.locator('[role="menu"]').count(), 0);
      });
      assert.deepEqual(errors, []);
      await tab.close();
    } finally {
      await browser?.close();
      await close();
    }
  });
}
