import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { EmptyState } from '../../src/supplemental/empty-state.ts';
import { contrastRatio } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Server markup only: an EmptyState has no client behaviour to hydrate.
const h = React.createElement;
const icon = h('svg', { viewBox: '0 0 16 16' }, h('path', { d: 'M3 8h10' }));
const body = renderToString(h('main', null,
  h('div', { style: { inlineSize: '480px' } }, h(EmptyState, { id: 'md', icon, title: 'No bookmarks yet', description: 'Bookmark a page to keep it here.', actions: h('button', { type: 'button', id: 'import' }, 'Import bookmarks') })),
  h('div', { style: { inlineSize: '240px' } }, h(EmptyState, { id: 'sm', size: 'sm', icon, title: 'No tabs match', headingLevel: 3, description: 'Try another word.' }))));

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin:0;padding:24px;background:var(--muxui-semantic-surface-canvas)"',
  body,
});

/** The title's and description's text colour over a ground, read back through a canvas so every engine resolves them alike. */
const paints = (tab, ground) => tab.evaluate((groundVar) => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const probe = document.createElement('div');
  probe.style.background = `var(${groundVar})`;
  document.body.append(probe);
  const groundColor = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const paint = (...colors) => {
    context.clearRect(0, 0, 1, 1);
    for (const color of colors) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  return [...document.querySelectorAll('.muxui-empty-state__title, .muxui-empty-state__description')].map((node) => ({
    name: `${node.closest('.muxui-empty-state').id} ${node.className}`,
    text: paint(groundColor, getComputedStyle(node).color),
    ground: paint(groundColor),
  }));
}, ground);

for (const engine of browserEngines()) {
  test(`EmptyState reads in order, is smaller at sm, and keeps its text readable in both schemes in ${engine}`, { timeout: 120_000 }, async () => {
    const server = await startServer({ entries: ['src/supplemental/empty-state.ts'], pages: { '/empty-state.html': page } });
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 640, height: 640 } });
      await tab.goto(`${server.url}/empty-state.html`, { waitUntil: 'load' });
      await tab.locator('#sm').waitFor();
      await awaitFontsAndFrames(tab);

      // The icon is hidden; the title, description and action read in order, and a heading level makes the title a heading.
      assert.equal(await tab.locator('#md').ariaSnapshot(), '- paragraph: No bookmarks yet\n- text: Bookmark a page to keep it here.\n- button "Import bookmarks"');
      assert.equal(await tab.getByRole('heading', { level: 3, name: 'No tabs match' }).count(), 1);

      // Centred in the width it is given, and smaller at sm: the icon, the title and the inset.
      const measure = (id) => tab.locator(`#${id}`).evaluate((root) => {
        const box = root.getBoundingClientRect();
        const title = root.querySelector('.muxui-empty-state__title').getBoundingClientRect();
        return {
          width: Math.round(box.width),
          centred: Math.abs((title.left + title.right) / 2 - (box.left + box.right) / 2) < 1,
          icon: root.querySelector('.muxui-empty-state__icon').getBoundingClientRect().width,
          title: Number.parseFloat(getComputedStyle(root.querySelector('.muxui-empty-state__title')).fontSize),
          inset: Number.parseFloat(getComputedStyle(root).paddingTop),
        };
      });
      const md = await measure('md');
      const sm = await measure('sm');
      assert.deepEqual([md.width, sm.width, md.centred, sm.centred], [480, 240, true, true]);
      assert.ok(sm.icon < md.icon && sm.title < md.title && sm.inset < md.inset, JSON.stringify({ md, sm }));

      // The title and the description keep 4.5:1 on the page and the raised surface in both schemes.
      const shortfalls = [];
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const ground of ['--muxui-semantic-surface-canvas', '--muxui-semantic-surface-background']) {
          for (const { name, text, ground: fill } of await paints(tab, ground)) {
            const ratio = contrastRatio(text, fill);
            if (ratio < 4.5) shortfalls.push(`${scheme} ${ground} ${name}: ${ratio.toFixed(2)}`);
          }
        }
      }
      assert.deepEqual(shortfalls, []);
    } finally {
      await browser.close();
      await server.close();
    }
  });
}
