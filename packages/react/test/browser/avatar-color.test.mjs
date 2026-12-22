import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Avatar } from '../../src/supplemental/avatar.ts';
import { Sidebar } from '../../src/supplemental/sidebar.ts';
import { awaitFontsAndFrames, browserEngines, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

// The colours a colorKey gives an Avatar's fallback, against the exact values that were picked: in light and dark, in a scope of
// the other scheme, in another theme and in more contrast; that a loaded picture keeps the plain disc; and that forced colours
// draw the avatar as any other, in a Sidebar's current row too.
const h = React.createElement;
const [stylesheet, themes] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));

// A key for each colour, in the colours' order, with its [background, text] in light and in dark.
const colours = {
  'user-3': { light: ['#f6c4c4', '#8c0213'], dark: ['#8c0213', '#f6c4c4'] },
  'user-2': { light: ['#fdcdab', '#8c2600'], dark: ['#8c2600', '#fdcdab'] },
  'user-8': { light: ['#f9de8a', '#754b01'], dark: ['#754b01', '#fcebb8'] },
  'user-26': { light: ['#cdde99', '#365e11'], dark: ['#365e11', '#e0e9bb'] },
  'user-14': { light: ['#b8ecc5', '#075e32'], dark: ['#075e32', '#b8ecc5'] },
  'user-5': { light: ['#b6e9dc', '#015d5f'], dark: ['#015d5f', '#b6e9dc'] },
  'user-4': { light: ['#a8e9f7', '#004d8c'], dark: ['#004d8c', '#a8e9f7'] },
  'user-7': { light: ['#c5cbf8', '#342683'], dark: ['#4236a7', '#c5cbf8'] },
  'user-6': { light: ['#d5c0f2', '#5f1c7f'], dark: ['#5f1c7f', '#d5c0f2'] },
  'user-1': { light: ['#e7c0ed', '#740b69'], dark: ['#740b69', '#e7c0ed'] },
  'user-0': { light: ['#f1bed8', '#7d0d28'], dark: ['#9a153b', '#f1bed8'] },
};
const rgb = (hex) => `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ')})`;
const expected = (scheme) => Object.fromEntries(Object.entries(colours).map(([key, pair]) => [key, pair[scheme].map(rgb)]));

const avatar = (props, ...children) => h(Avatar.Root, props, ...children, h(Avatar.Fallback, null, 'A'));
const documentFor = (attributes, body) => `<!doctype html><html ${attributes}><head><meta charset="utf-8"><style>${stylesheet}</style><style>${themes}</style></head>`
  + `<body style="margin:0;color:var(--muxui-semantic-content-default);background:var(--muxui-semantic-surface-background)">${body}</body></html>`;
const all = renderToStaticMarkup(Object.keys(colours).map((key) => avatar({ key, id: key, colorKey: key })));

// A ring with a clear middle and corners, in one avatar without a key and one with.
const pictureEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Avatar } from '/src/supplemental/avatar.ts';
const h = React.createElement;
const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><circle cx="48" cy="48" r="20" fill="none" stroke="black" stroke-width="8"/></svg>');
createRoot(document.getElementById('root')).render([undefined, 'user-3'].map((colorKey, key) => h('div', { key, style: { blockSize: 96 } },
  h(Avatar.Root, { size: 96, colorKey }, h(Avatar.Image, { src, alt: '' }), h(Avatar.Fallback, null, 'A')))));
`;
const picturePage = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 0; color: var(--muxui-semantic-content-default); background: var(--muxui-semantic-surface-background)"',
  body: '<div id="root"></div>',
  entry: '/avatar-picture-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`An Avatar's colorKey colours in ${engine}`, { timeout: 60_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();

      await t.test('all 11 are the picked colours in each scheme, scope, theme and contrast', async () => {
        for (const [scheme, other] of [['light', 'dark'], ['dark', 'light']]) {
          await tab.setContent(documentFor(`data-muxui-color-scheme="${scheme}"`, `<section data-reads="${scheme}">${all}</section>`
            + `<section data-reads="${other}" data-muxui-color-scheme="${other}">${all}</section>`
            + `<section data-reads="${scheme}" data-muxui-theme="monochrome-forest" data-muxui-color-scheme="${scheme}">${all}</section>`
            + `<section data-reads="${scheme}" data-muxui-color-scheme="${scheme}" data-muxui-contrast="more">${all}</section>`));
          const scopes = await tab.evaluate(() => [...document.querySelectorAll('[data-reads]')].map((scope) => ({
            reads: scope.dataset.reads,
            read: Object.fromEntries([...scope.querySelectorAll('.muxui-avatar')].map((root) => {
              const { backgroundColor, color } = getComputedStyle(root.querySelector('.muxui-avatar__fallback'));
              return [root.id, [backgroundColor, color]];
            })),
          })));
          assert.equal(scopes.length, 4);
          for (const [index, { reads, read }] of scopes.entries()) assert.deepEqual(read, expected(reads), `${scheme} page, scope ${index}`);
        }
      });

      await t.test('a loaded picture with transparent parts keeps the plain disc', async () => {
        const { url, close } = await startServer({ entries: ['src/supplemental/avatar.ts'], pages: { '/avatar-picture.html': picturePage }, modules: { '/avatar-picture-entry.mjs': pictureEntry } });
        try {
          await tab.goto(`${url}/avatar-picture.html`, { waitUntil: 'load' });
          await tab.waitForFunction(() => document.querySelectorAll('.muxui-avatar[data-muxui-image-state="loaded"]').length === 2);
          await awaitFontsAndFrames(tab);
          assert.equal(await tab.locator('[data-muxui-color="red"]').count(), 1, 'one of the two has a key');
          const [plain, keyed] = [await tab.screenshot({ clip: { x: 0, y: 0, width: 96, height: 96 } }), await tab.screenshot({ clip: { x: 0, y: 96, width: 96, height: 96 } })];
          assert.ok(plain.equals(keyed), 'the two avatars are the same pixels');
        } finally {
          await close();
        }
      });

      await t.test('forced colours draw it as an avatar with no key, in the current Sidebar row too', async () => {
        await tab.emulateMedia({ forcedColors: 'active' });
        for (const scheme of ['light', 'dark']) {
          const cells = [undefined, 'user-3'].map((colorKey) => h('div', { key: colorKey ?? 'plain', 'data-cell': true, style: { inlineSize: 240, blockSize: 96, overflow: 'hidden' } },
            avatar({ colorKey }), h(Sidebar.Root, { 'aria-label': 'Pages' }, h(Sidebar.NavList, null, h(Sidebar.NavItem, { href: '#ana', current: true, picture: avatar({ size: 'sm', colorKey }) }, 'Ana')))));
          await tab.setContent(documentFor(`data-muxui-color-scheme="${scheme}"`, renderToStaticMarkup(cells)));
          const read = await tab.evaluate(() => {
            const probe = document.body.appendChild(document.createElement('span'));
            probe.style.color = 'CanvasText';
            const canvasText = getComputedStyle(probe).color;
            probe.remove();
            return [...document.querySelectorAll('[data-cell]')].map((cell) => [...cell.querySelectorAll('.muxui-avatar')].map((root) => {
              const [disc, fallback] = [root, root.querySelector('.muxui-avatar__fallback')].map((node) => getComputedStyle(node));
              return { disc: disc.backgroundColor, fallback: fallback.backgroundColor, canvasText: fallback.color === canvasText };
            }));
          });
          assert.equal(read[0].length, 2);
          assert.ok(read.flat().every(({ canvasText }) => canvasText), `${scheme}: every initial is CanvasText`);
          assert.deepEqual(read[1], read[0], `${scheme}: a key changes nothing`);
        }
      });
    } finally {
      await browser.close();
    }
  });
}
