import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Control label type: sm and md Tabs, md Buttons and ToggleButtons (explicit or default size) and a Toolbar's Button
// and ToggleButton take the label-s type, 14/20 in the default theme; lg Tabs, Buttons and ToggleButtons keep label-m,
// 16/24. Tabs keep their 32, 36 and 40px. A sm horizontal segment rail, as Tabs or TabNav, is as tall as a sm
// ToggleButtonGroup, 34px, its tabs 26px inside the 4px inset; a sm pill rail keeps its 32px tabs and inset and a vertical sm segment
// rail keeps 32px rows. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { ToggleButton } from '/src/components.ts';
import { ToggleButtonGroup } from '/src/toggle-button-group.ts';
import { Toolbar } from '/src/toolbar.ts';
import { Tabs } from '/src/collections.mjs';
import { TabNav } from '/src/supplemental/tab-nav.ts';

const h = React.createElement;
const items = ['Hot', 'New', 'Top'].map((label, index) => ({ id: 'tab-' + index, label, panel: h('p', null, label) }));
const links = ['All', 'Local'].map((label) => ({ id: label.toLowerCase(), label, href: '#' + label.toLowerCase() }));
const tabs = (id, props) => h('div', { id }, h(Tabs, { 'aria-label': id, items, defaultValue: 'tab-0', ...props }));
createRoot(document.getElementById('root')).render(h('main', null,
  ['sm', 'md', 'lg'].map((size) => h('div', { key: size, id: 'underline-' + size }, h(Tabs, { 'aria-label': 'Underline ' + size, items, defaultValue: 'tab-0', size }))),
  tabs('segment-sm', { size: 'sm', variant: 'segment' }),
  tabs('pill-sm', { size: 'sm', variant: 'pill' }),
  tabs('segment-sm-vertical', { size: 'sm', variant: 'segment', orientation: 'vertical' }),
  h('div', { id: 'nav-segment-sm' }, h(TabNav, { 'aria-label': 'Scope', items: links, value: 'all', size: 'sm', variant: 'segment' })),
  h('div', { id: 'group-sm' }, h(ToggleButtonGroup, { 'aria-label': 'View', size: 'sm', selectionMode: 'single', defaultSelectedIds: ['list'] },
    h(ToggleButton, { id: 'list' }, 'List'),
    h(ToggleButton, { id: 'cards' }, 'Cards'))),
  h(Button, { id: 'button-md', size: 'md' }, 'Search'),
  h(Button, { id: 'button-default' }, 'Save'),
  h(Button, { id: 'button-lg', size: 'lg' }, 'Save'),
  h(ToggleButton, { id: 'toggle-md', size: 'md' }, 'Bold'),
  h(ToggleButton, { id: 'toggle-lg', size: 'lg' }, 'Bold'),
  h(Toolbar, { 'aria-label': 'Format' },
    h(Button, { id: 'toolbar-button' }, 'Copy'),
    h(ToggleButton, { id: 'toolbar-toggle' }, 'Bold'))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 24px"',
  body: '<div id="root"></div>',
  entry: '/control-label-type-entry.mjs',
});

const s = '14px/20px';
const m = '16px/24px';

for (const engine of browserEngines()) {
  test(`sm and md Tabs, md Buttons and ToggleButtons and Toolbar controls take label-s, and a sm horizontal segment rail lines up with a sm ToggleButtonGroup, in ${engine}`, { timeout: 60_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/button.ts', 'src/components.ts', 'src/toggle-button-group.ts', 'src/toolbar.ts', 'src/collections.mjs', 'src/supplemental/tab-nav.ts'],
      pages: { '/control-label-type.html': page },
      modules: { '/control-label-type-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 900 } });
      await tab.goto(`${url}/control-label-type.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === 7);
      await awaitFontsAndFrames(tab);
      const read = await tab.evaluate(() => {
        const box = (node) => node.getBoundingClientRect().height;
        const type = (node) => { const style = getComputedStyle(node); return `${style.fontSize}/${style.lineHeight}`; };
        const control = (node) => ({ type: type(node), height: box(node) });
        const byId = (id) => control(document.getElementById(id));
        const tabIn = (id) => document.querySelector(`#${id} .muxui-tabs__tab`);
        const rail = (id) => box(document.querySelector(`#${id} .muxui-tabs__motion`));
        return {
          underlineTabs: Object.fromEntries(['sm', 'md', 'lg'].map((size) => [size, control(tabIn('underline-' + size))])),
          segmentSm: { tab: control(tabIn('segment-sm')), rail: rail('segment-sm') },
          navSegmentSm: { tab: control(tabIn('nav-segment-sm')), rail: rail('nav-segment-sm') },
          // The pill rail's inset is its own, so the rail is read as the tab plus that inset on both sides.
          pillSm: { tab: control(tabIn('pill-sm')), railOverInset: rail('pill-sm') - 2 * parseFloat(getComputedStyle(document.querySelector('#pill-sm .muxui-tabs__list')).paddingTop) },
          verticalSegmentSm: [...document.querySelectorAll('#segment-sm-vertical .muxui-tabs__tab')].map(box),
          group: box(document.querySelector('#group-sm .muxui-toggle-button-group')),
          buttons: { md: byId('button-md'), default: byId('button-default'), lg: byId('button-lg') },
          toggles: { md: byId('toggle-md'), lg: byId('toggle-lg') },
          toolbar: { button: byId('toolbar-button'), toggle: byId('toolbar-toggle') },
        };
      });
      assert.deepEqual(read, {
        underlineTabs: { sm: { type: s, height: 32 }, md: { type: s, height: 36 }, lg: { type: m, height: 40 } },
        segmentSm: { tab: { type: s, height: 26 }, rail: 34 },
        navSegmentSm: { tab: { type: s, height: 26 }, rail: 34 },
        pillSm: { tab: { type: s, height: 32 }, railOverInset: 32 },
        verticalSegmentSm: [32, 32, 32],
        group: 34,
        buttons: { md: { type: s, height: 36 }, default: { type: s, height: 36 }, lg: { type: m, height: 40 } },
        toggles: { md: { type: s, height: 36 }, lg: { type: m, height: 40 } },
        toolbar: { button: { type: s, height: 36 }, toggle: { type: s, height: 36 } },
      });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
