import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Control label type: a sm Tabs' tabs and a md Button or ToggleButton (explicit or default size) take the label-s
// type, 14/20 in the default theme, and a sm Tabs tab stays 32px. A sm segment rail is as tall as a sm
// ToggleButtonGroup, 34px, its tabs 26px inside the 4px inset. Runs in every engine named by MUXUI_BROWSER_ENGINES
// (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { ToggleButton } from '/src/components.ts';
import { ToggleButtonGroup } from '/src/toggle-button-group.ts';
import { Tabs } from '/src/collections.mjs';

const h = React.createElement;
const items = ['Hot', 'New', 'Top'].map((label, index) => ({ id: 'tab-' + index, label, panel: h('p', null, label) }));
createRoot(document.getElementById('root')).render(h('main', null,
  h('div', { id: 'underline-sm' }, h(Tabs, { 'aria-label': 'Underline', items, defaultValue: 'tab-0', size: 'sm' })),
  h('div', { id: 'segment-sm' }, h(Tabs, { 'aria-label': 'Segment', items, defaultValue: 'tab-0', size: 'sm', variant: 'segment' })),
  h('div', { id: 'group-sm' }, h(ToggleButtonGroup, { 'aria-label': 'View', size: 'sm', selectionMode: 'single', defaultSelectedIds: ['list'] },
    h(ToggleButton, { id: 'list' }, 'List'),
    h(ToggleButton, { id: 'cards' }, 'Cards'))),
  h(Button, { id: 'button-md', size: 'md' }, 'Search'),
  h(Button, { id: 'button-default' }, 'Save'),
  h(ToggleButton, { id: 'toggle-md', size: 'md' }, 'Bold')));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 24px"',
  body: '<div id="root"></div>',
  entry: '/control-label-type-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`sm Tabs and md Buttons and ToggleButtons take label-s, and a sm segment rail lines up with a sm ToggleButtonGroup, in ${engine}`, { timeout: 60_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/button.ts', 'src/components.ts', 'src/toggle-button-group.ts', 'src/collections.mjs'],
      pages: { '/control-label-type.html': page },
      modules: { '/control-label-type-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 600 } });
      await tab.goto(`${url}/control-label-type.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === 2);
      await awaitFontsAndFrames(tab);
      const read = await tab.evaluate(() => {
        const box = (node) => node.getBoundingClientRect().height;
        const type = (node) => { const style = getComputedStyle(node); return `${style.fontSize}/${style.lineHeight}`; };
        const tabIn = (id) => document.querySelector(`#${id} [role="tab"]`);
        return {
          underlineTab: { type: type(tabIn('underline-sm')), height: box(tabIn('underline-sm')) },
          segmentTab: { type: type(tabIn('segment-sm')), height: box(tabIn('segment-sm')) },
          segmentRail: box(document.querySelector('#segment-sm .muxui-tabs__motion')),
          group: box(document.querySelector('#group-sm .muxui-toggle-button-group')),
          buttonMd: { type: type(document.getElementById('button-md')), height: box(document.getElementById('button-md')) },
          buttonDefault: { type: type(document.getElementById('button-default')), height: box(document.getElementById('button-default')) },
          toggleMd: { type: type(document.getElementById('toggle-md')), height: box(document.getElementById('toggle-md')) },
        };
      });
      assert.deepEqual(read, {
        underlineTab: { type: '14px/20px', height: 32 },
        segmentTab: { type: '14px/20px', height: 26 },
        segmentRail: 34,
        group: 34,
        buttonMd: { type: '14px/20px', height: 36 },
        buttonDefault: { type: '14px/20px', height: 36 },
        toggleMd: { type: '14px/20px', height: 36 },
      });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
