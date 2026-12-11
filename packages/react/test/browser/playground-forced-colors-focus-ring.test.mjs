import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer, withDeadline } from './harness.mjs';

// Under forced colours a keyboard-focused Checkbox or Radio draws its ring as a 2px solid system-colour outline 1px
// off the indicator, while the root and the native input draw none. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs) that can emulate forced colours.

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Checkbox } from '/src/components.ts';
  import { RadioGroup } from '/src/collections.mjs';
  import '/generated/styles.css';
  const h = React.createElement;
  createRoot(document.getElementById('root')).render(h('main', null,
    h('div', { 'data-choice': 'Checkbox' }, h(Checkbox, null, 'Email'), h(Checkbox, null, 'SMS')),
    h('div', { 'data-choice': 'Radio' }, h(RadioGroup, { label: 'Size', options: [{ value: 's', label: 'Small' }, { value: 'l', label: 'Large' }] }))));
  document.documentElement.dataset.ready = 'true';`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/components.ts', 'src/collections.mjs'],
    pages: { '/focus-ring.html': pageShell({ attributes: 'data-muxui-color-scheme="light"', body: '<div id="root"></div>', entry: '/focus-ring-entry.mjs' }) },
    modules: { '/focus-ring-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

for (const engine of browserEngines()) {
  test(`keyboard focus on a Checkbox or Radio draws a 2px solid ring 1px off under forced colours in ${engine}`, { skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage();
      await page.emulateMedia({ forcedColors: 'active' });
      await page.goto(`${server.url}/focus-ring.html`, { waitUntil: 'load' });
      await page.locator('html[data-ready="true"] .muxui-radio-group__radio').first().waitFor();
      await awaitFontsAndFrames(page);
      for (const [label, rootSelector, key] of [['Checkbox', '.muxui-checkbox', 'Tab'], ['Radio', '.muxui-radio-group__radio', 'ArrowDown']]) {
        const choices = page.locator(`[data-choice="${label}"] ${rootSelector}`);
        await choices.nth(0).click();
        await page.keyboard.press(key);
        const second = choices.nth(1);
        await withDeadline(second.locator('input').evaluate((input) => new Promise((resolve) => {
          if (document.activeElement === input) resolve();
          else input.addEventListener('focus', () => resolve(), { once: true });
        })), 5_000, `${label} ${key} focus on the next choice`);
        const ring = await second.evaluate(async (node) => {
          const indicator = node.querySelector('.muxui-checkbox__indicator, .muxui-radio-group__indicator');
          await Promise.all(indicator.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
          const style = getComputedStyle(indicator);
          return {
            focusVisible: node.hasAttribute('data-muxui-state-focus-visible'),
            outline: `${style.outlineStyle} ${style.outlineWidth}`,
            offset: style.outlineOffset,
            color: style.outlineColor,
            rootOutline: getComputedStyle(node).outlineStyle,
            inputOutline: getComputedStyle(node.querySelector('input')).outlineStyle,
          };
        });
        assert.ok(ring.focusVisible, `${label} ${key} shows keyboard focus on the next choice`);
        assert.equal(ring.outline, 'solid 2px', `${label} forced-colours ring`);
        assert.equal(ring.offset, '1px', `${label} forced-colours ring gap`);
        assert.ok(!['transparent', 'rgba(0, 0, 0, 0)'].includes(ring.color), `${label} forced-colours ring is visible: ${ring.color}`);
        assert.equal(ring.rootOutline, 'none', `${label} root draws no outline`);
        assert.equal(ring.inputOutline, 'none', `${label} native input draws no outline`);
      }
    } finally {
      await browser.close();
    }
  });
}
