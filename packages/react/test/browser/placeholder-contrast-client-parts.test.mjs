import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { assertPalettes, below, placeholders, presets } from './placeholder-contrast-probes.mjs';

// The placeholders of parts that exist only on the client (a CommandPalette's search row, a TextEditor's document,
// a MultiSelect's search) reach 4.5:1 on a page of their own, in both schemes and, for a translucent palette, over
// any backdrop in every preset, and are italic.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

// The client-rendered parts. A translucent CommandPalette shows the page through its search row, so it is measured over the
// darkest and the lightest page a backdrop can show (a blur of one colour is that colour) as well as over the canvas, and over
// black and white once more in every preset, in each scheme and contrast.
const clientCases = [
  { family: 'command-palette', ready: '.muxui-command-palette__input', value: 'Open settings' },
  { family: 'command-palette-translucent', backdrops: ['canvas', 'black', 'white'], ready: '.muxui-command-palette__input', value: 'Open settings', presets: true },
  { family: 'text-editor', ready: '.ProseMirror p.is-editor-empty' },
  { family: 'multi-select-search', open: '.muxui-multi-select__trigger', ready: '.muxui-multi-select__search-input' },
];
const clientEntries = ['src/supplemental/command-palette.ts', 'src/text-editor/index.ts', 'src/supplemental/multi-select.ts'];
const clientEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';
import { MultiSelect } from '/src/supplemental/multi-select.ts';
import { TextEditor } from '/src/text-editor/index.ts';

const h = React.createElement;
const family = new URLSearchParams(location.search).get('family');
document.body.dataset.family = family;
const palette = (translucent) => h(CommandPalette.Root, { defaultOpen: true },
  h(CommandPalette.Trigger, null, 'Commands'),
  h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { translucent, 'aria-label': 'Commands' },
    h(CommandPalette.Content, null,
      h(CommandPalette.SearchField, null, h(CommandPalette.Input, { 'aria-label': 'Search commands', placeholder: 'Search commands' })),
      h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'settings', title: 'Open settings', textValue: 'Open settings' }))))));
const parts = {
  'command-palette': () => palette(false),
  'command-palette-translucent': () => palette(true),
  'text-editor': () => h(TextEditor, { label: 'Note', placeholder: 'Write a note', toolbar: false }),
  'multi-select-search': () => h(MultiSelect.Root, { label: 'Technologies', items: [{ id: 'react', label: 'React' }] }, (item) => h(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)),
};
createRoot(document.getElementById('root')).render(parts[family]());
`;
const backdrops = { canvas: 'var(--muxui-semantic-surface-canvas)', black: '#000', white: '#fff' };
const clientPage = (url) => pageShell({
  attributes: `lang="en" data-muxui-color-scheme="${url.searchParams.get('scheme')}"`,
  head: '<link rel="stylesheet" href="/generated/styles.css"><link rel="stylesheet" href="/generated/themes.css">',
  bodyAttributes: `style="margin:24px;background:${backdrops[url.searchParams.get('backdrop')]}"`,
  body: '<div id="root"></div>',
  entry: '/placeholders-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`The placeholders of client-rendered parts reach 4.5:1 on their surface in both schemes in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({ entries: clientEntries, pages: { '/placeholders.html': clientPage }, modules: { '/placeholders-entry.mjs': clientEntry } });
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 900, height: 700 } });
      const shortfalls = [];
      const upright = [];
      const seen = [];
      // Measures the placeholder, or the typed value where `value` is set, in the default theme and then, for a part that asks
      // for it, in each preset in each contrast, named on the root.
      // Measures the placeholder, or the typed value where `values` is set, in the default theme and then, for a part that asks
      // for it, in each preset: named on the root in each contrast, and on <body> without a scheme of its own, where it follows
      // the root's, with the backdrop painted on <body> and on the root. The popup portals into <body>, inside the preset.
      const measure = async ({ family, presets: inPresets }, scheme, label, values = false) => {
        const scopes = [{ name: '' }];
        if (inPresets) {
          scopes.push(...presets.flatMap((theme) => [
            ...['standard', 'more'].map((contrast) => ({ name: ` ${theme} ${contrast}`, theme, contrast, on: 'root' })),
            ...['body', 'root'].map((paint) => ({ name: ` ${theme} on body, backdrop on ${paint}`, theme, on: 'body', paint })),
          ]));
        }
        for (const { name, theme, contrast, on, paint } of scopes) {
          await tab.evaluate(({ theme, contrast, on, paint }) => {
            const { documentElement: root, body } = document;
            window.backdrop ??= body.style.background;
            for (const element of [root, body]) {
              delete element.dataset.muxuiTheme;
              delete element.dataset.muxuiContrast;
              element.style.background = '';
            }
            (paint === 'root' ? root : body).style.background = window.backdrop;
            if (theme) (on === 'body' ? body : root).dataset.muxuiTheme = theme;
            if (contrast === 'more') root.dataset.muxuiContrast = contrast;
          }, { theme, contrast, on, paint });
          await awaitFontsAndFrames(tab);
          if (theme) await assertPalettes(tab, [{ name, selector: '.muxui-command-palette__popup', preset: theme, scheme }]);
          const rows = (await tab.evaluate(placeholders, { values })).filter((row) => (row.kind === 'value') === values);
          assert.ok(rows.length > 0, `${label}${name}: ${family} shows its ${values ? 'value' : 'placeholder'}`);
          shortfalls.push(...below(rows, `${label}${name}${values ? ' value' : ''}`));
          if (!values) upright.push(...rows.filter((row) => row.fontStyle !== 'italic').map((row) => `${label}${name} ${family}`));
        }
      };
      for (const scheme of ['light', 'dark']) {
        for (const clientCase of clientCases) {
          const { family, backdrops = ['canvas'], open, ready, value } = clientCase;
          for (const backdrop of backdrops) {
            await tab.goto(`${url}/placeholders.html?family=${family}&scheme=${scheme}&backdrop=${backdrop}`, { waitUntil: 'load' });
            await tab.locator(open ?? ready).first().waitFor();
            if (open) await tab.locator(open).first().click();
            await tab.locator(ready).first().waitFor();
            await awaitFontsAndFrames(tab);
            const label = `${scheme} over ${backdrop}`;
            // The canvas follows the preset, so only the black and white pages are measured in presets.
            const where = { ...clientCase, presets: clientCase.presets && backdrop !== 'canvas' };
            await measure(where, scheme, label);
            seen.push(family);
            if (value) {
              // The typed value in the same row, over the same backdrop, stays readable too.
              await tab.locator(ready).first().fill(value);
              await measure(where, scheme, label, true);
            }
          }
        }
      }
      assert.deepEqual(clientCases.map(({ family }) => family).filter((family) => !seen.includes(family)), []);
      assert.deepEqual([...new Set(shortfalls)], []);
      assert.deepEqual([...new Set(upright)], [], 'every placeholder is italic');
    } finally {
      await browser.close();
      await close();
    }
  });
}
