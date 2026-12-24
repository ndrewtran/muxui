import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { CommandPalette } from '../../src/supplemental/command-palette.ts';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A CommandPalette whose Content is in the page, outside a Popup, is part of a server's HTML. Its Input carries the
// autofocus attribute there, so the browser focuses it as the page loads, and hydration leaves focus where the user has
// put it since. Rendered in the browser alone, it takes focus on mount. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

const tree = (h, { CommandPalette }) => h('main', null,
  h('input', { id: 'other', 'aria-label': 'Other' }),
  h(CommandPalette.Root, null, h(CommandPalette.Content, null,
    h(CommandPalette.SearchField, null, h(CommandPalette.Input, { id: 'search' })),
    h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'alpha', title: 'Alpha' })))));

const entry = `
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';
const tree = ${tree.toString()};
const root = document.getElementById('root');
const element = tree(React.createElement, { CommandPalette });
window.mount = () => flushSync(() => { if (root.firstChild) hydrateRoot(root, element, { onRecoverableError: (error) => console.error(String(error)) }); else createRoot(root).render(element); });
document.documentElement.dataset.ready = 'true';
`;

const shell = (body) => pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: `<div id="root">${body}</div>`,
  entry: '/command-palette-inline-focus-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`an inline CommandPalette leaves focus alone as it hydrates in ${engine}`, { timeout: 60_000 }, async () => {
    const html = renderToString(tree(React.createElement, { CommandPalette }));
    assert.match(html.match(/<input[^>]*id="search"[^>]*>/u)[0], / autofocus=""/iu, 'the server HTML asks for focus');
    const server = await startServer({
      entries: ['src/supplemental/command-palette.ts'],
      pages: { '/server.html': shell(html), '/browser.html': shell('') },
      modules: { '/command-palette-inline-focus-entry.mjs': entry },
    });
    try {
      const browser = await launchBrowser(engine);
      try {
        const open = async (path) => {
          const tab = await browser.newPage();
          tab.setDefaultTimeout(10_000);
          const errors = [];
          tab.on('pageerror', (error) => errors.push(error.message));
          tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          await tab.goto(`${server.url}${path}`, { waitUntil: 'load' });
          await tab.locator('html[data-ready="true"]').waitFor();
          await awaitFontsAndFrames(tab);
          const mounted = async () => {
            await tab.evaluate(() => window.mount());
            await awaitFontsAndFrames(tab);
            assert.deepEqual(errors, [], errors.join('\n'));
            return tab.evaluate(() => document.activeElement?.id);
          };
          return { tab, mounted };
        };

        const hydrated = await open('/server.html');
        assert.equal(await hydrated.tab.evaluate(() => document.activeElement?.id), 'search', 'the page load');
        await hydrated.tab.locator('#other').click();
        assert.equal(await hydrated.mounted(), 'other', 'hydration');
        const client = await open('/browser.html');
        assert.equal(await client.mounted(), 'search', 'a mount in the browser');
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  });
}
