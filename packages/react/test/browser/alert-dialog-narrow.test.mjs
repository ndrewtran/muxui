import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// In a narrow window AlertDialog's popup, its padding and border included, ends 20px from each edge, whatever it holds. A
// window with room for it keeps the popup's own width. A page that sets box-sizing on everything gets the same sizes. Runs in every engine named by MUXUI_BROWSER_ENGINES (see
// harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { AlertDialog } from '/src/supplemental/alert-dialog.ts';

const h = React.createElement;
const word = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
const content = {
  plain: ['Delete the project?', 'This removes the project and everything in it.', 'Cancel', 'Delete'],
  long: [word, word + ' ' + word, 'Keep the project and go back to the list', 'Delete the project and every file in it'],
};
const params = new URLSearchParams(location.search);
const [title, description, cancel, confirm] = content[params.get('content')];
if (params.has('reset')) document.head.append(Object.assign(document.createElement('style'), { textContent: '* { box-sizing: border-box }' }));
createRoot(document.getElementById('root')).render(
  h(AlertDialog.Root, null,
    h(AlertDialog.Trigger, null, 'Open'),
    h(AlertDialog.Backdrop, null, h(AlertDialog.Popup, null, h(AlertDialog.Content, null,
      h(AlertDialog.Title, null, title),
      h(AlertDialog.Description, null, description),
      h(AlertDialog.Actions, null, h(AlertDialog.Close, null, cancel), h(Button, { variant: 'danger' }, confirm)))))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  body: '<div id="root"></div>',
  entry: '/alert-dialog-narrow-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`AlertDialog stays inside a narrow window in ${engine}`, { timeout: 90_000 }, async () => {
    const server = await startServer({
      entries: ['src/button.ts', 'src/supplemental/alert-dialog.ts'],
      pages: { '/alert-dialog-narrow.html': page },
      modules: { '/alert-dialog-narrow-entry.mjs': entry },
    });
    try {
      const browser = await launchBrowser(engine);
      try {
        for (const [width, expected] of [[360, 320], [390, 350], [500, 460], [523, 482], [1440, 482]]) {
          for (const content of ['plain', 'long', 'plain&reset']) {
            const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 1000 });
            const tab = await context.newPage();
            tab.setDefaultTimeout(10_000);
            await tab.goto(`${server.url}/alert-dialog-narrow.html?content=${content}`, { waitUntil: 'load' });
            const trigger = tab.getByRole('button', { name: 'Open' });
            await (width < 1000 ? trigger.tap() : trigger.click());
            await tab.getByRole('alertdialog').waitFor();
            await awaitFontsAndFrames(tab);
            const popup = await tab.locator('.muxui-alert-dialog__popup').boundingBox();
            const label = `${content} content at ${width}px`;
            assert.equal(Math.round(popup.width), expected, `${label}: the popup's width`);
            assert.ok(Math.abs(popup.x - (width - popup.x - popup.width)) < 1, `${label}: ${popup.x}px before the popup and ${width - popup.x - popup.width}px after it`);
            await context.close();
          }
        }
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  });
}
