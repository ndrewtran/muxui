import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A CommandPalette opened while a Dialog is open takes focus in its search input and keeps it, whether the palette is
// declared inside the Dialog or outside it, and whether a Trigger, a button or a keyboard shortcut opens it. Closing it
// returns focus to where it was in the Dialog, which stays open. An Input with autoFocus false leaves focus alone.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { Dialog } from '/src/overlays.ts';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
const palette = (root, trigger) => h(CommandPalette.Root, root,
  trigger,
  h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { 'aria-label': 'Commands' }, h(CommandPalette.Content, null,
    h(CommandPalette.SearchField, null, h(CommandPalette.Input, { id: 'search', ...(params.has('no-autofocus') ? { autoFocus: false } : {}) })),
    h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'alpha', title: 'Alpha' }), h(CommandPalette.Item, { id: 'beta', title: 'Beta' }))))));
function App() {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const onKeyDown = (event) => { if (event.ctrlKey && event.key === 'k') { event.preventDefault(); setOpen(true); } };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const controlled = palette({ open, onOpenChange: setOpen });
  const inside = params.get('palette') === 'inside';
  return h(React.Fragment, null,
    h(Dialog, { title: 'Settings', trigger: h(Button, null, 'Open settings') },
      h('input', { id: 'name', 'aria-label': 'Name' }),
      h(Button, { id: 'open-palette', onActivate: () => setOpen(true) }, 'Search'),
      palette({}, h(CommandPalette.Trigger, { id: 'palette-trigger' }, 'Search with a trigger')),
      inside ? controlled : null),
    inside ? null : controlled);
}
createRoot(document.getElementById('root')).render(h(App));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: '<div id="root"></div>',
  entry: '/command-palette-in-dialog-entry.mjs',
});

// Each way to open the palette, as a person does it, with the element that has focus before. A scripted focus() is no
// stand-in: React Aria takes it for a screen reader's and handles focus another way.
const openers = {
  trigger: ['palette-trigger', (tab) => tab.locator('#palette-trigger').click()],
  button: ['open-palette', (tab) => tab.locator('#open-palette').click()],
  Enter: ['open-palette', async (tab) => { await tab.locator('#name').click(); await tab.keyboard.press('Tab'); await tab.keyboard.press('Enter'); }],
  shortcut: ['name', async (tab) => { await tab.locator('#name').click(); await tab.keyboard.press('Control+k'); }],
};

for (const engine of browserEngines()) {
  test(`CommandPalette opened from a Dialog focuses its search input in ${engine}`, { timeout: 90_000 }, async () => {
    const server = await startServer({
      entries: ['src/button.ts', 'src/overlays.ts', 'src/supplemental/command-palette.ts'],
      pages: { '/command-palette-in-dialog.html': page },
      modules: { '/command-palette-in-dialog-entry.mjs': entry },
    });
    try {
      const browser = await launchBrowser(engine);
      try {
        const open = async (query) => {
          const tab = await browser.newPage({ viewport: { width: 900, height: 700 } });
          tab.setDefaultTimeout(10_000);
          await tab.goto(`${server.url}/command-palette-in-dialog.html?${query}`, { waitUntil: 'load' });
          await tab.getByRole('button', { name: 'Open settings' }).click();
          await tab.locator('#name').waitFor();
          await awaitFontsAndFrames(tab);
          return tab;
        };
        const activeId = (tab) => tab.evaluate(() => document.activeElement?.id);

        for (const palette of ['inside', 'outside']) {
          for (const [how, [origin, act]] of Object.entries(openers)) {
            if (how === 'trigger' && palette === 'outside') continue;
            const label = `a palette ${palette} the Dialog, opened by its ${how}`;
            const tab = await open(`palette=${palette}`);
            await act(tab);
            await tab.locator('#search').waitFor();
            await awaitFontsAndFrames(tab);
            assert.equal(await activeId(tab), 'search', `${label}: focus`);
            // React Aria focuses a dialog that has no focus in it again after 500 ms, so outlast that before typing.
            await tab.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 600); }));
            await tab.keyboard.type('al');
            assert.equal(await tab.locator('#search').inputValue(), 'al', `${label}: typed text`);

            // The first Escape clears the query and the second closes the palette.
            await tab.keyboard.press('Escape');
            await tab.keyboard.press('Escape');
            await tab.locator('#search').waitFor({ state: 'detached' });
            await tab.waitForFunction((id) => document.activeElement?.id === id, origin).catch(async () => {
              assert.equal(await activeId(tab), origin, `${label}: focus after closing`);
            });
            assert.equal(await tab.getByRole('dialog', { name: 'Settings' }).count(), 1, `${label}: the Dialog stays open`);
            await tab.close();
          }
        }

        const tab = await open('palette=outside&no-autofocus');
        await openers.button[1](tab);
        await tab.locator('#search').waitFor();
        await awaitFontsAndFrames(tab);
        assert.notEqual(await activeId(tab), 'search', 'autoFocus false: focus');
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  });
}
