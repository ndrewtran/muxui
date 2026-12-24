import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Each ColorSwatchPicker option is a 24px square with its border inside, and its rings are drawn around that square. A
// ColorSwatch on its own keeps its own size. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ColorSwatch } from '/src/color-swatch.ts';
import { ColorSwatchPicker } from '/src/color-swatch-picker.ts';

const h = React.createElement;
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h(ColorSwatchPicker, { 'aria-label': 'Accent', defaultValue: '#e5484d', items: ['#e5484d', { color: '#3b82f6', disabled: true }, '#30a46c'] }),
  h(ColorSwatch, { id: 'alone', color: '#e5484d' })));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 24px"',
  body: '<div id="root"></div>',
  entry: '/color-swatch-picker-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`ColorSwatchPicker draws 24px swatches in ${engine}`, { timeout: 60_000 }, async () => {
    const server = await startServer({
      entries: ['src/color-swatch.ts', 'src/color-swatch-picker.ts'],
      pages: { '/color-swatch-picker.html': page },
      modules: { '/color-swatch-picker-entry.mjs': entry },
    });
    try {
      const browser = await launchBrowser(engine);
      try {
        const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
        await tab.goto(`${server.url}/color-swatch-picker.html`, { waitUntil: 'load' });
        await tab.getByRole('option').first().waitFor();
        await awaitFontsAndFrames(tab);
        const size = (nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)]; });
        const square = [24, 24];
        assert.deepEqual(await tab.locator('.muxui-color-swatch-picker .muxui-color-swatch').evaluateAll(size), [square, square, square], 'the swatches, one of them disabled');
        // The item carries the hover, selection and focus rings.
        assert.deepEqual(await tab.getByRole('option').evaluateAll(size), [square, square, square], 'the options around them');
        assert.deepEqual(await tab.locator('#alone').evaluateAll(size), [[22, 22]], 'a ColorSwatch on its own');
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  });
}
