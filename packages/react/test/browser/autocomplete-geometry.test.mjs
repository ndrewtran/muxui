import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer, withDeadline } from './harness.mjs';

// Autocomplete's suggestions float below the input at its width, stack above the content that follows without moving
// it, and portal into the nearest Mux UI scope, so a dark or RTL section's popover takes that section's overlay
// background and direction. A large Autocomplete's suggestions take md's Text/S at the large item height. Runs in every
// engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Autocomplete } from '/src/fields.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const scope = (name, attributes, props) => h('section', { 'data-scope': name, ...attributes },
    h(Autocomplete, { label: 'City', items: ['Melbourne', 'Sydney'], ...props }),
    h('p', { 'data-following': true }, 'Following content'));
  createRoot(document.getElementById('root')).render(h('main', null,
    scope('dark', { 'data-muxui-color-scheme': 'dark' }),
    scope('rtl', { 'data-muxui-direction': 'rtl' }),
    scope('lg', {}, { size: 'lg' })));
  document.documentElement.dataset.ready = 'true';`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/fields.ts'],
    pages: {
      '/autocomplete-geometry.html': pageShell({
        attributes: 'data-muxui-color-scheme="light"',
        head: '<style>body { margin: 32px; } section { padding: 16px; inline-size: 320px; background: var(--muxui-semantic-surface-canvas); }</style>',
        body: '<div id="root"></div>',
        entry: '/autocomplete-geometry-entry.mjs',
      }),
    },
    modules: { '/autocomplete-geometry-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

/** Finishes the popover's entry motion so its box is the settled one. */
function settle(page) {
  return withDeadline(page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }), 5_000, 'Autocomplete popover motion');
}

for (const engine of browserEngines()) {
  test(`Autocomplete suggestions float below the input inside its scope in ${engine}`, async () => {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
      await page.goto(`${server.url}/autocomplete-geometry.html`, { waitUntil: 'load' });
      await page.locator('html[data-ready="true"] .muxui-autocomplete input').first().waitFor();
      await awaitFontsAndFrames(page);
      const popover = page.locator('.muxui-autocomplete__popover');

      for (const name of ['dark', 'rtl']) {
        const scope = page.locator(`[data-scope="${name}"]`);
        const input = scope.locator('.muxui-autocomplete input');
        const following = scope.locator('[data-following]');
        const followingBefore = await following.boundingBox();
        await input.click();
        await input.fill('');
        try {
          await popover.waitFor({ state: 'visible', timeout: 1000 });
        } catch {
          // React Aria may handle the click's focus after the closed state is read; ArrowDown opens the suggestions as a user would.
          await input.press('ArrowDown');
          await popover.waitFor({ state: 'visible', timeout: 5000 });
        }
        await settle(page);

        const [inputBox, popoverBox, followingAfter] = await Promise.all([input.boundingBox(), popover.boundingBox(), following.boundingBox()]);
        assert.ok(Math.abs(popoverBox.x - inputBox.x) <= 1, `${name} popover starts at the input's physical edge`);
        assert.ok(Math.abs(popoverBox.width - inputBox.width) <= 1, `${name} popover matches the input width`);
        assert.ok(popoverBox.y >= inputBox.y + inputBox.height - 1, `${name} popover sits below the input`);
        assert.ok(Math.abs(followingAfter.y - followingBefore.y) <= 1, `${name} popover does not move the following content`);

        const details = await scope.evaluate((scopeNode) => {
          const node = document.querySelector('.muxui-autocomplete__popover');
          const style = getComputedStyle(node);
          const probe = document.createElement('span');
          probe.style.cssText = 'position:absolute;width:0;height:0;background-color:var(--muxui-semantic-overlay-background);';
          scopeNode.append(probe);
          const overlayBackground = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return {
            inScope: scopeNode.contains(node),
            position: style.position,
            zIndex: Number.parseInt(style.zIndex, 10),
            followingZIndex: Number.parseInt(getComputedStyle(scopeNode.querySelector('[data-following]')).zIndex, 10) || 0,
            direction: style.direction,
            background: style.backgroundColor,
            overlayBackground,
          };
        });
        assert.ok(details.inScope, `${name} popover portals into its scope`);
        assert.ok(['absolute', 'fixed'].includes(details.position), `${name} popover takes no part in layout: ${details.position}`);
        assert.ok(details.zIndex > details.followingZIndex, `${name} popover stacks above the following content`);
        assert.equal(details.direction, name === 'rtl' ? 'rtl' : 'ltr', `${name} popover direction`);
        assert.equal(details.background, details.overlayBackground, `${name} popover takes the scope's overlay background`);

        await input.press('Escape');
        await popover.waitFor({ state: 'detached' });
      }
    } finally {
      await browser.close();
    }
  });

  test(`A large Autocomplete's suggestions are Text/S at the large item height in ${engine}`, async () => {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
      await page.goto(`${server.url}/autocomplete-geometry.html`, { waitUntil: 'load' });
      const input = page.locator('html[data-ready="true"] [data-scope="lg"] .muxui-autocomplete input');
      await input.waitFor();
      await awaitFontsAndFrames(page);
      await input.click();
      await input.press('ArrowDown');
      const option = page.locator('.muxui-autocomplete__list--lg .muxui-autocomplete__option').first();
      await option.waitFor();
      await settle(page);
      assert.deepEqual(await option.evaluate((node) => {
        const style = getComputedStyle(node);
        return { text: `${style.fontSize}/${style.lineHeight}`, height: node.getBoundingClientRect().height };
      }), { text: '14px/20px', height: 40 });
    } finally {
      await browser.close();
    }
  });
}
