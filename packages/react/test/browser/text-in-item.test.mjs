import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A Text left without a variant and size in a Menu or ListBox item's label takes the item's font size, line height and
// colour, focused and disabled included; an explicit size keeps its role. Expected values are read from the page's
// custom properties. The theme's focused item colour can equal its resting one, and its body text colour an item's,
// so the page gives the three distinct values and each assertion tells them apart. Runs in every engine named by
// MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ListBox, Menu } from '/src/collections.mjs';
import { Text } from '/src/supplemental/text.ts';

const h = React.createElement;
createRoot(document.getElementById('root')).render(h('div', { style: { display: 'flex', gap: '32px', alignItems: 'start' } },
  h(Menu, { 'aria-label': 'Edit' },
    h(Menu.Item, { id: 'rename', 'data-testid': 'rest' }, h(Text, null, 'Rename')),
    h(Menu.Item, { id: 'move', 'data-testid': 'focus' }, h(Text, null, 'Move')),
    h(Menu.Item, { id: 'delete', disabled: true, 'data-testid': 'disabled' }, h(Text, null, 'Delete')),
    h(Menu.Item, { id: 'copy', 'data-testid': 'explicit' }, h(Text, { size: 'md' }, 'Copy'))),
  h(ListBox, { 'aria-label': 'Workspaces' },
    h(ListBox.Item, { id: 'design', 'data-testid': 'rest' }, h(Text, null, 'Design')),
    h(ListBox.Item, { id: 'research', 'data-testid': 'focus' }, h(Text, null, 'Research')),
    h(ListBox.Item, { id: 'archive', disabled: true, 'data-testid': 'disabled' }, h(Text, null, 'Archive')),
    h(ListBox.Item, { id: 'support', 'data-testid': 'explicit' }, h(Text, { size: 'md' }, 'Support')))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root" style="--muxui-item-color: rgb(0, 96, 0); --muxui-item-focus-color: rgb(0, 0, 160); --muxui-semantic-typography-text-color: rgb(160, 0, 0)"></div>',
  entry: '/text-in-item-entry.mjs',
});

// The computed type and colour of an item and its Text, and of the custom properties a probe in the item resolves.
function measure(item) {
  const pick = (node) => {
    const style = getComputedStyle(node);
    return { fontSize: style.fontSize, lineHeight: style.lineHeight, color: style.color };
  };
  const probe = document.createElement('span');
  probe.style.cssText = 'position: absolute; transition: none; font-size: var(--muxui-item-font-size); line-height: var(--muxui-item-line-height); color: var(--muxui-item-color)';
  item.append(probe);
  const resolve = (property) => {
    probe.style.color = `var(${property})`;
    return getComputedStyle(probe).color;
  };
  const tokens = {
    ...pick(probe),
    focusColor: resolve('--muxui-item-focus-color'),
    bodyColor: resolve('--muxui-semantic-typography-text-color'),
    bodyMdFontSize: (probe.style.fontSize = 'var(--muxui-semantic-typography-text-m-font-size)', getComputedStyle(probe).fontSize),
  };
  probe.remove();
  const text = item.querySelector('.muxui-text');
  return { item: pick(item), text: pick(text), className: text.className, tokens };
}

// Waits for the item's colour transition to settle on the expected colour.
async function settles(item, expected) {
  await item.evaluate((node, color) => new Promise((resolve, reject) => {
    const deadline = performance.now() + 5000;
    const step = () => {
      if (getComputedStyle(node.querySelector('.muxui-text')).color === color) resolve();
      else if (performance.now() > deadline) reject(new Error(`the Text colour stayed ${getComputedStyle(node.querySelector('.muxui-text')).color}, not ${color}`));
      else requestAnimationFrame(step);
    };
    step();
  }), expected);
}

for (const engine of browserEngines()) {
  test(`a bare Text in a Menu or ListBox item follows the item in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs', 'src/supplemental/text.ts'],
      pages: { '/text-in-item.html': page },
      modules: { '/text-in-item-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await tab.goto(`${url}/text-in-item.html`, { waitUntil: 'load' });
      await tab.getByRole('listbox').getByTestId('explicit').waitFor();
      await awaitFontsAndFrames(tab);
      // A Menu item takes the focused colour on focus; a ListBox item, which drops it from a focused item the pointer
      // is not over, takes it on hover.
      for (const [collection, role, enter] of [['Menu', 'menu', 'focus'], ['ListBox', 'listbox', 'hover']]) {
        await t.test(`in a ${collection} item`, async () => {
          const items = tab.getByRole(role);
          const rest = await items.getByTestId('rest').evaluate(measure);
          assert.equal(rest.className, 'muxui-text', 'a bare Text sets no role or colour class');
          assert.deepEqual(rest.item, { fontSize: rest.tokens.fontSize, lineHeight: rest.tokens.lineHeight, color: rest.tokens.color }, 'the item resolves its own custom properties');
          assert.deepEqual(rest.text, rest.item, 'the Text takes the item type and colour at rest');

          const focused = items.getByTestId('focus');
          await focused[enter]();
          const { focusColor } = rest.tokens;
          assert.notEqual(focusColor, rest.tokens.color, 'the focused colour differs from the resting one');
          await settles(focused, focusColor);
          const focus = await focused.evaluate(measure);
          assert.equal(focus.text.color, focusColor, 'the Text takes the focused colour');
          assert.equal(focus.text.color, focus.item.color);
          await tab.mouse.move(790, 590);

          const disabled = await items.getByTestId('disabled').evaluate(measure);
          assert.notEqual(disabled.item.color, disabled.tokens.bodyColor, 'the disabled colour differs from body text');
          assert.deepEqual(disabled.text, disabled.item, 'the Text takes the disabled item type and colour');

          const explicit = await items.getByTestId('explicit').evaluate(measure);
          assert.equal(explicit.className, 'muxui-text muxui-text--body-md', 'size="md" keeps body md');
          assert.equal(explicit.text.fontSize, explicit.tokens.bodyMdFontSize);
          assert.equal(explicit.text.color, explicit.tokens.bodyColor, 'and the body colour');
          assert.notEqual(explicit.text.fontSize, explicit.item.fontSize, 'body md differs from the item type on a wide page');
        });
      }
      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
