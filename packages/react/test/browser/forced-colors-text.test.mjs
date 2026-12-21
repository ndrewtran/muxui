import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Under forced colours Chromium forces the used text colour but resolves the computed -webkit-text-fill-color, which
// contrast checkers such as axe read, against the cascaded one. Mux UI's text colour tokens name system colours there, so
// on every visible text node the colour and the text fill are the same system colour, and the text keeps 4.5:1 on the fill
// behind it (the system's own Highlight pair aside): in either scheme, under a theme preset, and in a dark section nested
// in a light page. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs) that can emulate forced colours.

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Checkbox, Disclosure, Link, Meter } from '/src/components.ts';
  import { CheckboxGroup, DateField, DatePicker, NumberField, TextField } from '/src/fields.ts';
  import { Calendar, ListBox, Menu, Select, Table, Tree } from '/src/collections.mjs';
  import { Dialog, Popover } from '/src/overlays.ts';
  import { Badge } from '/src/supplemental/badge.ts';
  import { Card } from '/src/supplemental/card.ts';
  import { HeaderNav } from '/src/supplemental/header-nav.ts';
  import { ProgressCircle } from '/src/supplemental/progress-circle.ts';
  import { Sidebar } from '/src/supplemental/sidebar.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const items = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }, { id: 'three', label: 'Three', disabled: true }];
  const cases = {
    page: () => h('div', null,
      h(Calendar, { 'aria-label': 'Calendar' }),
      h(Checkbox, null, 'Remember me'),
      h(CheckboxGroup, { label: 'Notify me', options: [{ value: 'mail', label: 'By mail' }] }),
      h(TextField, { label: 'Name', description: 'As it appears on your card' }),
      h(TextField, { label: 'Email', errorMessage: 'Enter an email address', invalid: true, defaultValue: 'x' }),
      h(NumberField, { label: 'Seats', defaultValue: 2 }),
      h(DateField, { label: 'Start' }),
      h(DatePicker, { label: 'Due' }),
      h(Table, { 'aria-label': 'Table', columns: [{ id: 'name', label: 'Name', isRowHeader: true }], rows: [{ id: 'row', values: { name: 'Row' } }] }),
      h(Tree, { 'aria-label': 'Tree', items }),
      h(Meter, { label: 'Storage', value: 40 }),
      h(ProgressCircle.Root, { value: 40 }, h(ProgressCircle.Track), h(ProgressCircle.Label, null, 'Upload'), h(ProgressCircle.Value)),
      h(Disclosure, { title: 'Details', defaultExpanded: true }, 'More about the plan'),
      h(Select, { label: 'Size', items }),
      h(Link, { href: '#docs' }, 'Read the docs'),
      h(Card.Root, null, h(Card.Header, null, 'Plan'), h(Card.Body, null, 'Billed monthly')),
      // A solid fill reads the colour ramp, which must not turn into a system colour under the text.
      h(Badge, { variant: 'solid' }, 'New'),
      ...['inverse', 'background'].map((variant) => h(HeaderNav.Root, { key: variant, variant }, h(HeaderNav.Secondary, null, h(HeaderNav.NavButton, { href: '#' + variant }, 'Docs ' + variant)))),
      h(Sidebar.Root, { 'aria-label': 'Workspace' }, h(Sidebar.NavList, { 'aria-label': 'Workspace' },
        h(Sidebar.NavItem, { href: '#home', badge: '1', current: true }, 'Home'),
        h(Sidebar.NavItem, { href: '#inbox', badge: '3' }, 'Inbox'),
        h(Sidebar.Section, { label: 'Projects' }, h(Sidebar.NavItem, { href: '#roadmap' }, 'Roadmap')))),
      // A selected item and a disabled one.
      h(ListBox, { 'aria-label': 'List', items, selectionMode: 'single', defaultSelectedIds: ['one'] })),
    menu: () => h(Menu.Root, { defaultOpen: true }, h(Menu.Trigger, null, 'Actions'), h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Actions', items }))),
    dialog: () => h(Dialog, { defaultOpen: true, title: 'Delete file', description: 'This cannot be undone.' }, 'The file goes to the bin.'),
    popover: () => h(Popover, { 'aria-label': 'Share', defaultOpen: true, trigger: h('button', { type: 'button' }, 'Share') }, 'Anyone with the link can view'),
  };
  const params = new URLSearchParams(location.search);
  const name = params.get('case');
  const tree = h(cases[name]);
  createRoot(document.getElementById('root')).render(params.get('nested') ? h('div', { 'data-muxui-color-scheme': params.get('nested') }, tree) : tree);
  document.documentElement.dataset.ready = name;`;

// What each case waits for before it is read.
const ready = { page: '.muxui-list-box__item', menu: '.muxui-menu__item', dialog: '.muxui-dialog__title', popover: '.muxui-popover' };

const shapes = {
  light: { attributes: 'data-muxui-color-scheme="light"' },
  dark: { attributes: 'data-muxui-color-scheme="dark"' },
  // A theme preset declares its own tokens at its scope, and a nested scheme declares them again.
  'preset with a nested dark section': { attributes: 'data-muxui-color-scheme="light" data-muxui-theme="standard-harbour"', nested: 'dark' },
};

let server;
before(async () => {
  server = await startServer({
    entries: ['src/collections.mjs', 'src/components.ts', 'src/fields.ts', 'src/overlays.ts', 'src/supplemental/badge.ts', 'src/supplemental/card.ts', 'src/supplemental/header-nav.ts', 'src/supplemental/progress-circle.ts', 'src/supplemental/sidebar.ts'],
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

// Runs in the page: each visible text node's colour, text fill, and contrast on its composited fill.
function readText() {
  const resolve = (value) => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = value;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  };
  const system = new Set(['CanvasText', 'LinkText', 'GrayText', 'HighlightText', 'ButtonText', 'FieldText'].map(resolve));
  const [canvas, highlight, highlightText] = ['Canvas', 'Highlight', 'HighlightText'].map(resolve);
  // Colours are painted onto a 1px canvas so every computed form (rgba, color(), alpha) composites the same way.
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const paint = (colors) => {
    context.clearRect(0, 0, 1, 1);
    for (const color of colors) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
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
    const element = node.parentElement;
    const name = `"${node.data.trim()}" in ${element.className || element.tagName}`;
    const { color, webkitTextFillColor: fill } = getComputedStyle(element);
    if (color !== fill || !system.has(color)) failures.push(`${name}: color ${color}, fill ${fill}`);
    // The fill behind the text: every ancestor's background over Canvas, outermost first.
    const grounds = [];
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) grounds.unshift(getComputedStyle(ancestor).backgroundColor);
    const ground = paint([canvas, ...grounds]);
    const text = paint([`rgb(${ground.join(',')})`, color]);
    const [light, dark] = [luminance(text), luminance(ground)].sort((a, b) => b - a);
    const ratio = (light + 0.05) / (dark + 0.05);
    // The Highlight pair's contrast is the system's: Firefox's default is under 3:1.
    const highlighted = color === highlightText && ground.join() === paint([canvas, highlight]).join();
    if (ratio < 4.5 && !highlighted) failures.push(`${name}: ${color} on rgb(${ground.join(', ')}) is ${ratio.toFixed(2)}:1`);
  }
  return { count, failures };
}

for (const engine of browserEngines()) {
  test(`every visible text node's colour and text fill are one system colour and read on their fill under forced colours in ${engine}`, { skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    const browser = await launchBrowser(engine);
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    try {
      await page.emulateMedia({ forcedColors: 'active' });
      for (const [shape, { nested }] of Object.entries(shapes)) {
        for (const [name, selector] of Object.entries(ready)) {
          await page.goto(`${server.url}/${encodeURIComponent(shape)}.html?case=${name}${nested ? `&nested=${nested}` : ''}`, { waitUntil: 'load' });
          await page.waitForFunction((expected) => document.documentElement.dataset.ready === expected, name);
          await page.locator(selector).first().waitFor();
          await awaitFontsAndFrames(page);
          const { count, failures } = await page.evaluate(readText);
          assert.ok(count > 0, `${shape} ${name}: text rendered`);
          assert.deepEqual(failures, [], `${shape} ${name}: colour and text fill are one system colour at 4.5:1 or more`);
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
      const read = (selector) => page.locator(selector).first().evaluate((node) => getComputedStyle(node).color);
      assert.deepEqual(
        [await read('.muxui-link'), await read('.muxui-list-box__item[aria-selected="true"]'), await read('.muxui-list-box__item[aria-disabled="true"]')],
        colors,
        'a link is LinkText, a selected item HighlightText and a disabled item GrayText',
      );
      assert.equal(await read('.muxui-header-nav--background .muxui-header-nav__nav-button'), colors[0], 'a background HeaderNav link is LinkText');
    } finally {
      await browser.close();
    }
  });
}
