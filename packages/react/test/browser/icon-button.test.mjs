import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { IconButtonFixture } from '../fixtures/icon-button-fixture.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

test('IconButton hydrates, activates by keyboard, preserves pending focus/name/size, and submits forms', { timeout: 90_000 }, async () => {
  const html = pageShell({ body: `<div id="root">${renderToString(React.createElement(IconButtonFixture))}</div>`, entry: '/packages/react/test/fixtures/icon-button-browser-entry.mjs' });
  const { url, close } = await startServer({ root: 'repository', entries: ['packages/react/test/fixtures/icon-button-browser-entry.mjs'], pages: { '/icon-button.html': html } });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/icon-button.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready);
    await awaitFontsAndFrames(page);
    assert.equal(await page.locator('html').getAttribute('data-ready'), 'BUTTON');
    const action = page.getByRole('button', { name: 'Close panel', exact: true });
    await action.focus();
    await action.press('Enter');
    await action.press(' ');
    assert.equal(await page.locator('#count').textContent(), '2');
    const before = await action.boundingBox();
    await page.locator('#toggle-pending').click();
    await action.focus();
    await action.press('Enter');
    await action.press(' ');
    assert.equal(await page.locator('#count').textContent(), '2');
    assert.equal(await action.evaluate((node) => document.activeElement === node), true);
    const after = await action.boundingBox();
    assert.equal(after.width, before.width); assert.equal(after.height, before.height);
    assert.equal(await action.getAttribute('aria-busy'), 'true');
    assert.equal(await page.getByRole('button', { name: 'External label', exact: true }).count(), 1);
    assert.equal(await page.locator('#disabled').isDisabled(), true);
    await page.locator('#disabled').click({ force: true });
    assert.equal(await page.locator('#count').textContent(), '2');
    await page.locator('#toggle-pending').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#labelled').evaluate((node) => document.activeElement === node), true);
    for (const mode of ['light', 'dark']) {
      await page.locator('html').evaluate((node, value) => node.setAttribute('data-muxui-color-scheme', value), mode);
      const widths = [];
      for (const size of ['sm', 'md', 'lg']) {
        const box = await page.locator(`#size-${size}`).boundingBox();
        const buttonMinimum = await page.locator(`#button-${size}`).evaluate((node) => parseFloat(getComputedStyle(node).minHeight));
        assert.equal(box.width, box.height, `${mode}/${size} must be square`);
        assert.ok(box.width >= 24, `${mode}/${size} target is too small`);
        assert.equal(box.height, buttonMinimum, `${mode}/${size} follows Button minimum size`);
        widths.push(box.width);
      }
      assert.ok(widths[0] < widths[1] && widths[1] < widths[2]);
    }
    // The pending spinner runs Button's animations; both reduced-motion routes stop them.
    const spinnerAnimations = () => action.evaluate((node) => ['.muxui-button__spinner', '.muxui-button__spinner-arc'].map((part) => getComputedStyle(node.querySelector(part)).animationName));
    assert.deepEqual(await spinnerAnimations(), ['muxui-button-spinner-rotate', 'muxui-button-spinner-dash']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.deepEqual(await spinnerAnimations(), ['none', 'none']);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('html').evaluate((node) => node.setAttribute('data-muxui-motion', 'reduced'));
    assert.deepEqual(await spinnerAnimations(), ['none', 'none']);
    await page.locator('html').evaluate((node) => node.removeAttribute('data-muxui-motion'));
    assert.deepEqual(await spinnerAnimations(), ['muxui-button-spinner-rotate', 'muxui-button-spinner-dash']);
    // A pending IconButton in a Popover or Dialog opened from a reduced-motion scope stops too: the portalled panel is outside
    // that scope and carries the marker the overlay reflects.
    for (const [trigger, panel, marker] of [['#open-popover', '#popover-pending', 'data-muxui-motion-reduced'], ['#open-dialog', '#dialog-pending', 'data-muxui-dialog-reduced']]) {
      await page.locator(trigger).click();
      const pending = page.locator(panel);
      await pending.waitFor();
      assert.equal(await pending.evaluate((node) => node.closest("[data-muxui-motion='reduced']")), null, `${panel} is portalled out of the scope`);
      await page.waitForFunction(([name, id]) => document.querySelector(id).closest(`[${name}]`), [marker, panel]);
      assert.deepEqual(await pending.evaluate((node) => ['.muxui-button__spinner', '.muxui-button__spinner-arc'].map((part) => getComputedStyle(node.querySelector(part)).animationName)), ['none', 'none'], `${panel} spinner is still`);
      await page.keyboard.press('Escape');
      await pending.waitFor({ state: 'detached' });
    }
    await page.getByRole('button', { name: 'Save form', exact: true }).click();
    assert.equal(await page.locator('#submitted').textContent(), 'save');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});
