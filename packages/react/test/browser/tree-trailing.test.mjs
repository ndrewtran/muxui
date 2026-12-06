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

test('Tree trailing content lines up across rows, stays out of the row name, and its controls leave the row alone', { timeout: 90_000 }, async () => {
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
    await tab.locator('#row-action').waitFor();
    await awaitFontsAndFrames(tab);
    assert.deepEqual(errors, [], errors.join('\n'));

    const fixture = tab.locator('#trailing-fixture');
    const state = async () => ({
      presses: JSON.parse(await fixture.getAttribute('data-presses')),
      actions: await fixture.getAttribute('data-actions'),
      selected: await fixture.getAttribute('data-selected-ids'),
      expanded: await fixture.getAttribute('data-expanded-ids'),
    });
    const waitForPresses = (id, count) => tab.waitForFunction(([key, value]) => (JSON.parse(document.querySelector('#trailing-fixture')?.dataset.presses ?? '{}')[key] ?? 0) === value, [id, count]);
    const focusedId = () => tab.evaluate(() => document.activeElement?.id);
    const tree = tab.getByRole('treegrid', { name: 'Folders', exact: true });

    // One slot per row renderTrailing gives content, each ending at the same inline edge whatever its depth or label. An
    // item's own trailing field is consumer data and renders nothing.
    const edges = await tree.locator('.muxui-tree__trailing').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().right)));
    assert.equal(edges.length, 7);
    assert.equal(new Set(edges).size, 1, JSON.stringify(edges));
    assert.equal(await tab.locator('[role="row"][aria-label="No count"] .muxui-tree__trailing').count(), 0);

    // The row is named by its textValue, not by the count beside the label.
    assert.equal(await tab.getByRole('row', { name: 'Reading, 12 tabs', exact: true }).count(), 1);
    assert.equal(await tab.getByRole('row', { name: 'Essays with a longer name', exact: true }).count(), 1);

    // Pressing a Mux UI action runs it, and neither selects the row nor collapses its parent.
    await tab.locator('#row-action').click();
    await waitForPresses('row-action', 1);
    assert.deepEqual(await state(), { presses: { 'row-action': 1 }, actions: '0', selected: '', expanded: 'reading' });

    // From a leaf, the Right arrow reaches the action, and Enter on it runs the action alone.
    await tab.getByRole('row', { name: 'Papers', exact: true }).focus();
    await tab.keyboard.press('ArrowRight');
    assert.equal(await focusedId(), 'row-action');
    await tab.keyboard.press('Enter');
    await waitForPresses('row-action', 2);
    assert.deepEqual(await state(), { presses: { 'row-action': 2 }, actions: '0', selected: '', expanded: 'reading' });

    // A native button is isolated too: a click, Enter and Space each run it once, and none selects the row or runs its action.
    await tab.locator('#native-action').click();
    await waitForPresses('native-action', 1);
    await tab.getByRole('row', { name: 'Notes', exact: true }).focus();
    await tab.keyboard.press('ArrowRight');
    assert.equal(await focusedId(), 'native-action');
    await tab.keyboard.press('Enter');
    await waitForPresses('native-action', 2);
    await tab.keyboard.press('Space');
    await waitForPresses('native-action', 3);
    assert.deepEqual(await state(), { presses: { 'row-action': 2, 'native-action': 3 }, actions: '0', selected: '', expanded: 'reading' });

    // On a collapsed parent the first Right arrow expands it, and the next reaches its action.
    await tab.getByRole('row', { name: 'Drafts', exact: true }).focus();
    await tab.keyboard.press('ArrowRight');
    await tab.waitForFunction(() => document.querySelector('#trailing-fixture')?.dataset.expandedIds === 'reading,drafts');
    assert.equal(await tab.evaluate(() => document.activeElement?.getAttribute('role')), 'row');
    await tab.keyboard.press('ArrowRight');
    assert.equal(await focusedId(), 'parent-action');
    await tab.keyboard.press('Space');
    await waitForPresses('parent-action', 1);
    assert.deepEqual(await state(), { presses: { 'row-action': 2, 'native-action': 3, 'parent-action': 1 }, actions: '0', selected: '', expanded: 'reading,drafts' });

    // A disabled item's slot, and a disabled Tree's, takes no focus and no press.
    for (const id of ['locked-action', 'disabled-tree-action']) {
      const control = tab.locator(`#${id}`);
      const box = await control.boundingBox();
      await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await tab.evaluate((target) => document.getElementById(target)?.focus(), id);
      assert.notEqual(await focusedId(), id);
    }
    await tab.getByRole('row', { name: 'Notes', exact: true }).focus();
    await tab.keyboard.press('Tab');
    assert.notEqual(await focusedId(), 'locked-action');
    assert.deepEqual((await state()).presses, { 'row-action': 2, 'native-action': 3, 'parent-action': 1 });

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
