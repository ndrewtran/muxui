import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Under forced colours Chromium forces the used text colour but resolves the computed -webkit-text-fill-color, which
// contrast checkers such as axe read, against the cascaded one. Mux UI's text colour tokens name system colours there, so
// on every visible text node the colour and the text fill are the same system colour: in either scheme, under a theme
// preset, and in a dark section nested in a light page. Runs in every engine named by MUXUI_BROWSER_ENGINES (see
// harness.mjs) that can emulate forced colours.

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Checkbox, Link, Meter } from '/src/components.ts';
  import { TextField } from '/src/fields.ts';
  import { Calendar, ListBox, Menu, Select, Table, Tree } from '/src/collections.mjs';
  import { Dialog } from '/src/overlays.ts';
  import { Badge } from '/src/supplemental/badge.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const items = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }, { id: 'three', label: 'Three', disabled: true }];
  const cases = {
    page: () => h('div', null,
      h(Calendar, { 'aria-label': 'Calendar' }),
      h(Checkbox, null, 'Remember me'),
      h(TextField, { label: 'Name', description: 'As it appears on your card' }),
      h(TextField, { label: 'Email', errorMessage: 'Enter an email address', invalid: true, defaultValue: 'x' }),
      h(Table, { 'aria-label': 'Table', columns: [{ id: 'name', label: 'Name', isRowHeader: true }], rows: [{ id: 'row', values: { name: 'Row' } }] }),
      h(Tree, { 'aria-label': 'Tree', items }),
      h(Meter, { label: 'Storage', value: 40 }),
      h(Select, { label: 'Size', items }),
      h(Link, { href: '#docs' }, 'Read the docs'),
      // A solid fill reads the colour ramp, which must not turn into a system colour under the text.
      h(Badge, { variant: 'solid' }, 'New'),
      // A selected item and a disabled one.
      h(ListBox, { 'aria-label': 'List', items, selectionMode: 'single', defaultSelectedIds: ['one'] })),
    menu: () => h(Menu.Root, { defaultOpen: true }, h(Menu.Trigger, null, 'Actions'), h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions', items }))),
    dialog: () => h(Dialog, { defaultOpen: true, title: 'Delete file', description: 'This cannot be undone.' }, 'The file goes to the bin.'),
  };
  const params = new URLSearchParams(location.search);
  const name = params.get('case');
  const tree = h(cases[name]);
  createRoot(document.getElementById('root')).render(params.get('nested') ? h('div', { 'data-muxui-color-scheme': params.get('nested') }, tree) : tree);
  document.documentElement.dataset.ready = name;`;

const shapes = {
  light: { attributes: 'data-muxui-color-scheme="light"' },
  dark: { attributes: 'data-muxui-color-scheme="dark"' },
  // A theme preset declares its own tokens at its scope, and a nested scheme declares them again.
  'preset with a nested dark section': { attributes: 'data-muxui-color-scheme="light" data-muxui-theme="standard-harbour"', nested: 'dark' },
};

let server;
before(async () => {
  server = await startServer({
    entries: ['src/collections.mjs', 'src/components.ts', 'src/fields.ts', 'src/overlays.ts', 'src/supplemental/badge.ts'],
    pages: Object.fromEntries(Object.entries(shapes).map(([shape, { attributes }]) => [`/${encodeURIComponent(shape)}.html`, pageShell({
      attributes,
      head: '<link rel="stylesheet" href="/generated/themes.css">',
      body: '<div id="root"></div>',
      entry: '/forced-colors-text-entry.mjs',
    })])),
    modules: { '/forced-colors-text-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

for (const engine of browserEngines()) {
  test(`every visible text node's colour and text fill are one system colour under forced colours in ${engine}`, { skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    const browser = await launchBrowser(engine);
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    try {
      await page.emulateMedia({ forcedColors: 'active' });
      for (const [shape, { nested }] of Object.entries(shapes)) {
        for (const name of ['page', 'menu', 'dialog']) {
          await page.goto(`${server.url}/${encodeURIComponent(shape)}.html?case=${name}${nested ? `&nested=${nested}` : ''}`, { waitUntil: 'load' });
          await page.waitForFunction((expected) => document.documentElement.dataset.ready === expected, name);
          await page.locator(name === 'page' ? '.muxui-list-box__item' : name === 'menu' ? '.muxui-menu__item' : '.muxui-dialog__title').first().waitFor();
          await awaitFontsAndFrames(page);
          const { count, failures } = await page.evaluate(() => {
            const system = new Set(['CanvasText', 'LinkText', 'GrayText', 'HighlightText', 'ButtonText', 'FieldText'].map((value) => {
              const probe = document.body.appendChild(document.createElement('span'));
              probe.style.color = value;
              const color = getComputedStyle(probe).color;
              probe.remove();
              return color;
            }));
            const canvasProbe = document.body.appendChild(document.createElement('span'));
            canvasProbe.style.color = 'Canvas';
            const canvas = getComputedStyle(canvasProbe).color;
            canvasProbe.remove();
            const failures = [];
            let count = 0;
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.data.trim()) continue;
              // A display: contents wrapper has no box of its own, so its visibility is its nearest box's.
              let box = node.parentElement;
              while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
              if (!box?.checkVisibility()) continue;
              count += 1;
              const { color, webkitTextFillColor: fill } = getComputedStyle(node.parentElement);
              if (color !== fill || !system.has(color)) failures.push(`"${node.data.trim()}" in ${node.parentElement.className || node.parentElement.tagName}: color ${color}, fill ${fill}`);
              // A system colour is kept as written on a background too, so text never sits on a fill of its own colour.
              // The nearest mostly opaque fill (forced Highlight keeps some transparency).
              const alpha = (value) => Number(/^rgba\(.*,\s*([\d.]+)\)$/u.exec(value)?.[1] ?? (value.startsWith('rgb(') ? 1 : 0));
              let ground = node.parentElement;
              while (ground && alpha(getComputedStyle(ground).backgroundColor) < 0.5) ground = ground.parentElement;
              const background = ground ? getComputedStyle(ground).backgroundColor : canvas;
              if (background.replace(/^rgba\((.*),\s*[\d.]+\)$/u, 'rgb($1)') === color) failures.push(`"${node.data.trim()}" in ${node.parentElement.className || node.parentElement.tagName}: color ${color} on a fill of the same colour`);
            }
            return { count, failures };
          });
          assert.ok(count > 0, `${shape} ${name}: text rendered`);
          assert.deepEqual(failures, [], `${shape} ${name}: colour and text fill are one system colour`);
        }
      }
      // The link and the selected and disabled items keep their own system colours.
      const colors = await page.evaluate(() => ['LinkText', 'HighlightText', 'GrayText'].map((value) => {
        const probe = document.body.appendChild(document.createElement('span'));
        probe.style.color = value;
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      }));
      await page.goto(`${server.url}/light.html?case=page`, { waitUntil: 'load' });
      await page.locator('.muxui-list-box__item').first().waitFor();
      const read = (selector) => page.locator(selector).evaluate((node) => getComputedStyle(node).color);
      assert.deepEqual(
        [await read('.muxui-link'), await read('.muxui-list-box__item[aria-selected="true"]'), await read('.muxui-list-box__item[aria-disabled="true"]')],
        colors,
        'a link is LinkText, a selected item HighlightText and a disabled item GrayText',
      );
    } finally {
      await browser.close();
    }
  });
}
