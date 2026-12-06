import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { TreeTrailingFixture } from '../fixtures/tree-trailing-fixture.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

const page = () => pageShell({
  head: '<style>body { margin: 0; padding: 24px; } .muxui-tree { width: 320px; }</style>',
  body: renderToString(React.createElement('div', { id: 'root' }, React.createElement(TreeTrailingFixture))),
  entry: '/packages/react/test/fixtures/tree-trailing-browser-entry.mjs',
});

test('Tree trailing content lines up across rows, stays out of the row name, and its action leaves the row alone', { timeout: 90_000 }, async () => {
  const { url, close } = await startServer({
    root: 'repository',
    entries: ['packages/react/test/fixtures/tree-trailing-browser-entry.mjs'],
    pages: { '/tree-trailing.html': page },
  });
  let browser;
  try {
    browser = await launchBrowser();
    const tab = await browser.newPage({ viewport: { width: 640, height: 480 } });
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await tab.goto(`${url}/tree-trailing.html`, { waitUntil: 'load' });
    await tab.locator('#row-action').waitFor();
    await awaitFontsAndFrames(tab);
    assert.deepEqual(errors, [], errors.join('\n'));

    // One trailing slot per row that has one, each ending at the same inline edge whatever its depth or label.
    const edges = await tab.locator('.muxui-tree__trailing').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().right)));
    assert.equal(edges.length, 4);
    assert.equal(new Set(edges).size, 1, JSON.stringify(edges));
    assert.equal(await tab.locator('[role="row"][aria-label="No count"] .muxui-tree__trailing').count(), 0);

    // The row is named by its textValue, not by the count beside the label.
    assert.equal(await tab.getByRole('row', { name: 'Reading, 12 tabs', exact: true }).count(), 1);
    assert.equal(await tab.getByRole('row', { name: 'Archive', exact: true }).count(), 1);

    // Pressing the action runs it, and neither selects the row nor collapses its parent.
    const fixture = tab.locator('#trailing-fixture');
    await tab.locator('#row-action').click();
    await tab.waitForFunction(() => document.querySelector('#trailing-fixture')?.dataset.presses === '1');
    assert.equal(await fixture.getAttribute('data-selected-ids'), '');
    assert.equal(await fixture.getAttribute('data-expanded-ids'), 'reading');

    // From its row, the Right arrow reaches the action, and Enter on it runs the action and leaves the selection alone.
    await tab.getByRole('row', { name: 'Papers', exact: true }).focus();
    await tab.keyboard.press('ArrowRight');
    assert.equal(await tab.evaluate(() => document.activeElement?.id), 'row-action');
    await tab.keyboard.press('Enter');
    await tab.waitForFunction(() => document.querySelector('#trailing-fixture')?.dataset.presses === '2');
    assert.equal(await fixture.getAttribute('data-selected-ids'), '');
  } finally {
    await browser?.close();
    await close();
  }
});
