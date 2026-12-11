import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

function TokenFieldTextFixture() {
  const h = React.createElement;
  const [changes, setChanges] = React.useState([]);
  const [tokens, setTokens] = React.useState(['alpha']);
  const [accept, setAccept] = React.useState(true);
  const [ticks, setTicks] = React.useState(0);
  return h('main', null,
    h('form', { id: 'form' },
      h(TokenField, { label: 'Tags', name: 'tags', defaultValue: ['alpha'], placeholder: 'Add tag', onChange: (next) => setChanges((current) => [...current, JSON.stringify(next)]) })),
    h('output', { id: 'changes' }, changes.join(',')),
    h('section', { id: 'controlled', 'data-ticks': ticks },
      // A fresh but equal array on every render must not disturb the field.
      h(TokenField, { label: 'Controlled', value: [...tokens], onChange: (next) => { if (accept) setTokens(next); } }),
      h('button', { type: 'button', id: 'add-gamma', onClick: () => setTokens((current) => [...current, 'gamma']) }, 'Add gamma'),
      h('button', { type: 'button', id: 'reject', onClick: () => setAccept(false) }, 'Reject edits'),
      h('button', { type: 'button', id: 'tick', onClick: () => setTicks((value) => value + 1) }, 'Tick'),
      h('output', { id: 'tokens' }, tokens.join('|'))));
}

const textEntry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { TokenField } from '/src/collections.mjs';
  import '/generated/styles.css';
  ${TokenFieldTextFixture.toString()}
  createRoot(document.getElementById('root')).render(React.createElement(TokenFieldTextFixture));`;
const selectionEntry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { TokenField } from '/src/collections.mjs';
  import '/generated/styles.css';
  createRoot(document.getElementById('root')).render(React.createElement(TokenField, { label: 'Tags', defaultValue: ['alpha', 'beta'] }));`;

// The IME case drives a composition through the Chrome DevTools Protocol, so it runs only when Chromium is among the engines.
const engines = browserEngines();
const chromiumSkip = !engines.includes('chromium') && 'runs in Chromium only, which MUXUI_BROWSER_ENGINES leaves out';

let server;
before(async () => {
  server = await startServer({
    entries: ['src/collections.mjs'],
    pages: {
      '/token-field-text.html': pageShell({ body: '<div id="root"></div>', entry: '/token-field-text-entry.mjs' }),
      '/token-field-selection.html': pageShell({ body: '<div id="root"></div>', entry: '/token-field-selection-entry.mjs' }),
    },
    modules: { '/token-field-text-entry.mjs': textEntry, '/token-field-selection-entry.mjs': selectionEntry },
  });
});
after(async () => {
  await server?.close();
});

test('real browser TokenField keeps typed text, reconciles controlled tokens, and survives IME re-renders', { timeout: 90_000, skip: chromiumSkip }, async () => {
  const { url } = server;
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/token-field-text.html`, { waitUntil: 'load' });
    const field = page.locator('#form [role="textbox"]');
    await field.waitFor();
    await awaitFontsAndFrames(page);
    const controlled = page.locator('#controlled [role="textbox"]');
    const text = (locator) => locator.evaluate((node) => node.textContent.replaceAll('​', ''));
    const formTokens = () => page.evaluate(() => new FormData(document.querySelector('#form')).getAll('tags'));

    await field.click();
    await page.keyboard.press('End');
    await page.keyboard.type('beta');
    assert.equal(await text(field), 'alphabeta');
    assert.equal(await page.locator('#changes').textContent(), '', 'typing text does not change the tokens');
    assert.deepEqual(await formTokens(), ['alpha']);
    for (let index = 0; index < 5; index += 1) await page.keyboard.press('Backspace');
    assert.equal(await text(field), '');
    assert.equal(await page.locator('#changes').textContent(), '[]', 'only the token removal reports a change');
    assert.deepEqual(await formTokens(), []);
    assert.equal(await field.getAttribute('aria-placeholder'), 'Add tag');
    assert.equal(await page.locator('#form .muxui-token-field__placeholder').isVisible(), true);

    // Enter commits the trimmed draft as a token; an empty draft does nothing.
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#changes').textContent(), '[]');
    await page.keyboard.type('  beta ');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#changes').textContent(), '[],["beta"]');
    assert.deepEqual(await page.locator('#form .muxui-token-field__token').allTextContents(), ['beta']);
    assert.equal(await text(field), 'beta', 'the draft is cleared');
    assert.deepEqual(await formTokens(), ['beta']);
    await page.keyboard.type('gamma');
    await page.keyboard.press('Enter');
    assert.deepEqual(await formTokens(), ['beta', 'gamma'], 'the caret stays at the end after a commit');

    await controlled.click();
    await page.keyboard.press('End');
    await page.keyboard.type('draft');
    await page.locator('#add-gamma').click();
    assert.equal(await text(controlled), 'alphagammadraft', 'an outside token change keeps the draft text');
    await page.locator('#reject').click();
    await controlled.click();
    await page.keyboard.press('End');
    for (let index = 0; index < 6; index += 1) await page.keyboard.press('Backspace');
    assert.equal(await page.locator('#tokens').textContent(), 'alpha|gamma');
    assert.equal(await text(controlled), 'alphagamma', 'a rejected token removal restores the controlled tokens');

    // Parent re-renders with an equal array must not end an IME composition.
    await page.keyboard.press('End');
    const client = await page.context().newCDPSession(page);
    await client.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await page.locator('#tick').evaluate((button) => button.click());
    await client.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
    await page.locator('#tick').evaluate((button) => button.click());
    await client.send('Input.insertText', { text: '日本' });
    assert.equal(await page.locator('#controlled').getAttribute('data-ticks'), '2');
    assert.equal(await text(controlled), 'alphagamma日本');

    // An IME consumes Enter to confirm its text: the page sees a composing Enter
    // keydown and no insertParagraph. CDP cannot route Enter through an IME, so the
    // composing keydown is dispatched directly while a CDP composition is open.
    await field.click();
    await page.keyboard.press('End');
    await client.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await field.evaluate((node) => {
      node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true }));
      node.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    });
    assert.deepEqual(await formTokens(), ['beta', 'gamma'], 'Enter mid-composition does not commit');
    await client.send('Input.insertText', { text: '日本' });
    assert.deepEqual(await formTokens(), ['beta', 'gamma'], 'confirming the composition does not commit');
    assert.equal(await text(field), 'betagamma日本');
    await page.keyboard.press('Enter');
    assert.deepEqual(await formTokens(), ['beta', 'gamma', '日本']);
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
  }
});

// The browser's own selection highlight is hidden on a token, so a token inside the text selection draws the selected state
// itself, without moving, and drops it once the selection leaves it. Forced colours are emulated in Chromium only.
for (const engine of engines) {
  test(`real browser TokenField draws a token inside the text selection as selected in ${engine}`, { timeout: 90_000 }, async () => {
    const { url } = server;
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      page.setDefaultTimeout(10_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${url}/token-field-selection.html`, { waitUntil: 'load' });
      const field = page.locator('[role="textbox"]');
      await field.waitFor();
      await awaitFontsAndFrames(page);
      // Each token's selected state, its fill (a colour and the layers over it), and its box.
      const tokens = () => page.locator('.muxui-token-field__token').evaluateAll((nodes) => nodes.map((node) => {
        const style = getComputedStyle(node);
        const { width, height } = node.getBoundingClientRect();
        return { selected: node.hasAttribute('data-muxui-state-selected'), fill: `${style.backgroundColor} ${style.backgroundImage}`, box: `${width}x${height}` };
      }));
      // The selected state follows a selectionchange event, so wait for the expected tokens to carry it.
      const untilSelected = (expected) => page.waitForFunction((want) => JSON.stringify([...document.querySelectorAll('.muxui-token-field__token')].map((node) => node.hasAttribute('data-muxui-state-selected'))) === want, JSON.stringify(expected));

      const rest = await tokens();
      assert.deepEqual(rest.map(({ selected }) => selected), [false, false]);
      assert.equal(rest[0].fill, rest[1].fill, 'unselected tokens share one fill');
      await field.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+ArrowLeft');
      await untilSelected([false, true]);
      await awaitFontsAndFrames(page);
      const selected = await tokens();
      assert.notEqual(selected[1].fill, selected[0].fill, 'the selected token\'s fill differs from the unselected one\'s');
      assert.equal(selected[1].box, rest[1].box, 'the selected token keeps its size');

      await page.keyboard.press('ArrowRight');
      await untilSelected([false, false]);
      await awaitFontsAndFrames(page);
      assert.deepEqual(await tokens(), rest, 'a collapsed selection gives every token its unselected fill again');

      if (engine === 'chromium') {
        await page.emulateMedia({ forcedColors: 'active' });
        await field.click();
        await page.keyboard.press('End');
        await page.keyboard.press('Shift+ArrowLeft');
        await untilSelected([false, true]);
        await awaitFontsAndFrames(page);
        const [highlight, highlightText] = await page.evaluate(() => ['Highlight', 'HighlightText'].map((color) => {
          const probe = document.body.appendChild(document.createElement('span'));
          probe.style.color = color;
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        }));
        const forced = await page.locator('.muxui-token-field__token').nth(1).evaluate((node) => [getComputedStyle(node).backgroundColor, getComputedStyle(node).color]);
        assert.deepEqual(forced, [highlight, highlightText], 'forced colours draw the selected token in Highlight and HighlightText');
      }
      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
    }
  });
}
