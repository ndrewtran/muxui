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

test('Tree trailing content lines up across rows, stays out of the row name, and never takes focus or a press', { timeout: 90_000 }, async () => {
  const { url, close } = await startServer({
    root: 'repository',
    entries: ['packages/react/test/fixtures/tree-trailing-browser-entry.mjs'],
    pages: { '/tree-trailing.html': page },
  });
  let browser;
  try {
    browser = await launchBrowser();
    const tab = await browser.newPage({ viewport: { width: 640, height: 640 } });
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await tab.goto(`${url}/tree-trailing.html`, { waitUntil: 'load' });
    await tab.locator('#slot-button').waitFor();
    await awaitFontsAndFrames(tab);
    assert.deepEqual(errors, [], errors.join('\n'));

    const fixture = tab.locator('#trailing-fixture');
    const state = async () => ({
      actions: await fixture.getAttribute('data-actions'),
      selected: await fixture.getAttribute('data-selected-ids'),
      expanded: await fixture.getAttribute('data-expanded-ids'),
    });
    const focused = () => tab.evaluate(() => ({ id: document.activeElement?.id, role: document.activeElement?.getAttribute('role'), name: document.activeElement?.getAttribute('aria-label') }));
    const tree = tab.getByRole('treegrid', { name: 'Folders', exact: true });

    // One slot per row renderTrailing gives content, each ending at the same inline edge whatever its depth or label. An
    // item's own trailing field is consumer data and renders nothing.
    const slots = tree.locator('.muxui-tree__trailing');
    const edges = await slots.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().right)));
    assert.equal(edges.length, 4);
    assert.equal(new Set(edges).size, 1, JSON.stringify(edges));
    assert.equal(await tab.locator('[role="row"][aria-label="No count"] .muxui-tree__trailing').count(), 0);

    // Every slot is inert and hidden from assistive technology, and the row is named by its textValue alone.
    assert.deepEqual(await slots.evaluateAll((nodes) => nodes.map((node) => [node.inert, node.getAttribute('aria-hidden')])), Array(4).fill([true, 'true']));
    assert.equal(await tab.getByRole('row', { name: 'Reading, 12 tabs', exact: true }).count(), 1);
    assert.equal(await tab.getByRole('row', { name: 'Essays with a longer name', exact: true }).count(), 1);
    assert.equal(await tab.getByRole('row', { name: 'Papers', exact: true }).count(), 1);

    // A control put in the slot anyway takes no focus, from script, the Right arrow or Tab.
    await tab.evaluate(() => document.getElementById('slot-button')?.focus());
    assert.notEqual((await focused()).id, 'slot-button');
    await tab.getByRole('row', { name: 'Papers', exact: true }).focus();
    await tab.keyboard.press('ArrowRight');
    const afterArrow = await focused();
    assert.deepEqual([afterArrow.role, afterArrow.name], ['row', 'Papers']);
    await tab.keyboard.press('Tab');
    assert.notEqual((await focused()).id, 'slot-button');

    // A click on the slot is a click on the row: with onAction set and nothing selected it runs the row's action.
    const box = await tab.locator('#slot-button').boundingBox();
    await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await tab.waitForFunction(() => document.querySelector('#trailing-fixture')?.dataset.actions === 'papers');
    assert.deepEqual(await state(), { actions: 'papers', selected: '', expanded: 'reading' });

    // Under forced colours a plain count takes its row's text colour, so a selected row's count is HighlightText on Highlight.
    // With onAction set and nothing selected a click runs the action, so Space selects the row.
    await tab.getByRole('row', { name: 'Archive, 128 tabs', exact: true }).focus();
    await tab.keyboard.press('Space');
    await tab.waitForFunction(() => document.querySelector('#trailing-fixture')?.dataset.selectedIds === 'archive');
    await tab.emulateMedia({ forcedColors: 'active' });
    const [row, count] = await tab.getByRole('row', { name: 'Archive, 128 tabs', exact: true }).evaluate((node) => [getComputedStyle(node).color, getComputedStyle(node.querySelector('.muxui-badge')).color]);
    const highlightText = await tab.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'HighlightText';
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    assert.equal(row, highlightText);
    assert.equal(count, row);
    await tab.emulateMedia({ forcedColors: 'none' });
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});
