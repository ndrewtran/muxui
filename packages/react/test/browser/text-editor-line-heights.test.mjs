import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Cross-engine proof that TextEditor text on its own fixed line never overlaps the line above: a wrapped h1 takes the
// display-s size with its paired line, and a 32px font-size mark writes its paired 40px line. The paired line height is
// rendered only; it never parses back into the document.

const words = 'Every wrapped line keeps its own fixed line height on the grid';
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { TextEditor } from '/src/text-editor/index.ts';

window.__ready = 0;
const defaultValue = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: ${JSON.stringify(words)} }] },
  { type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'textStyle', attrs: { fontSize: '32px' } }], text: ${JSON.stringify(words)} }] },
] };
createRoot(document.getElementById('root')).render(React.createElement('main', { style: { width: 320 } },
  React.createElement(TextEditor, { label: 'Notes', toolbar: false, defaultValue, onReady: () => { window.__ready += 1; } })));
`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/text-editor/index.ts'],
    pages: {
      '/text-editor-line-heights.html': () => pageShell({
        attributes: 'lang="en"',
        head: '<link rel="stylesheet" href="/generated/styles.css"><link rel="stylesheet" href="/generated/themes.css"><style>body { margin: 24px; }</style>',
        body: '<div id="root"></div>',
        entry: '/text-editor-line-heights-entry.mjs',
      }),
    },
    modules: { '/text-editor-line-heights-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

// The element's font size and line height, and the distance between the tops of its first two wrapped lines.
const lines = (tab, selector) => tab.locator(selector).first().evaluate((node) => {
  const range = document.createRange();
  range.selectNodeContents(node);
  const tops = [...new Set([...range.getClientRects()].filter(({ width }) => width > 0).map(({ top }) => Math.round(top)))].sort((a, b) => a - b);
  const style = getComputedStyle(node);
  return { fontSize: Number.parseFloat(style.fontSize), lineHeight: Number.parseFloat(style.lineHeight), count: tops.length, pitch: tops[1] - tops[0] };
});

for (const engine of browserEngines()) {
  test(`TextEditor headings and font-size marks keep wrapped lines apart in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 480, height: 800 } });
      await tab.goto(`${server.url}/text-editor-line-heights.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => window.__ready === 1);
      await awaitFontsAndFrames(tab);

      const heading = await lines(tab, '.ProseMirror h1');
      const rootSize = await tab.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize));
      assert.equal(heading.fontSize, 2.25 * rootSize, 'the h1 takes the display-s size');
      assert.equal(heading.lineHeight, 2.75 * rootSize, 'the h1 takes the display-s line');
      assert.ok(heading.count >= 2, 'the h1 wraps');
      assert.ok(heading.pitch >= heading.fontSize, `h1 lines ${heading.pitch}px apart overlap ${heading.fontSize}px text`);

      const mark = await lines(tab, '.ProseMirror p span[style]');
      assert.deepEqual([mark.fontSize, mark.lineHeight], [32, 40], 'the mark writes its paired line');
      assert.ok(mark.count >= 2, 'the marked text wraps');
      assert.ok(mark.pitch >= mark.fontSize, `marked lines ${mark.pitch}px apart overlap ${mark.fontSize}px text`);

      // The written line height stays out of the document, through a round trip of the editor's own HTML too.
      const attrs = await tab.evaluate(() => {
        const { editor } = document.querySelector('.ProseMirror');
        const markAttrs = () => editor.getJSON().content[1].content[0].marks[0].attrs;
        const before = markAttrs();
        editor.commands.setContent(editor.getHTML());
        return [before, markAttrs()];
      });
      for (const markAttrs of attrs) {
        assert.equal(markAttrs.fontSize, '32px');
        assert.equal(markAttrs.lineHeight, undefined);
      }
    } finally {
      await browser.close();
    }
  });
}
