import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { Tabs } from '../src/collections.mjs';
import { PanelIdPage, pageItems } from './fixtures/tabs-panel-id-fixture.mjs';
import { createDom } from './support/dom.mjs';

// An item's panelId names an element the page draws, in place of a panel Tabs draws. React Aria gives every selected tab
// the id of the panel it expects Tabs to draw, so each case also checks that the id a tab carries is on the page.
// Hydration, the keyboard and the look are in browser/tabs-panel-id.test.mjs.

const h = React.createElement;
const [write, preview] = pageItems();
const help = { id: 'help', label: 'Help', panel: 'Help panel' };
const bare = { id: 'bare', label: 'Bare' };

const press = (id) => act(async () => document.querySelector(`[role="tab"][data-key="${id}"]`).click());
const panelsElements = (root = document) => root.querySelectorAll('.muxui-tabs__panels').length;
// A panel Tabs draws loses its role as soon as its tab is deselected.
const drawnPanel = () => document.querySelector('.muxui-tabs__panels > .muxui-tabs__panel[role="tabpanel"]');

/** Each tab with an aria-controls, and the panel it names, which must be on the page. */
function controls(root = document) {
  return [...root.querySelectorAll('[role="tab"][aria-controls]')].map((tab) => {
    const panel = root.getElementById(tab.getAttribute('aria-controls'));
    assert.equal(panel?.getAttribute('role'), 'tabpanel', `${tab.dataset.key} names a panel of the page`);
    return [tab.dataset.key, panel.className === 'muxui-tabs__panel' ? 'drawn by Tabs' : panel.id];
  });
}

async function withPage(props, run) {
  const env = createDom();
  const root = createRoot(document.querySelector('#root'));
  try {
    await act(async () => root.render(h(PanelIdPage, props)));
    await run();
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
}

for (const controlled of [false, true]) {
  test(`only the selected tab names its panelId, as a ${controlled ? 'controlled' : 'kept'} selection moves`, async () => {
    const changes = [];
    await withPage({ items: [write, preview], controlled, onChange: (id) => changes.push(id) }, async () => {
      assert.deepEqual(controls(), [['write', 'page-write']]);
      assert.equal(panelsElements(), 0, 'Tabs draws no panels element');
      await press('preview');
      assert.deepEqual(controls(), [['preview', 'page-preview']]);
      await press('write');
      assert.deepEqual(controls(), [['write', 'page-write']]);
      assert.equal(panelsElements(), 0);
      assert.deepEqual(changes, ['preview', 'write']);
    });
  });
}

test('one Tabs holds panels it draws and panels the page draws', async () => {
  await withPage({ items: [write, help] }, async () => {
    assert.deepEqual(controls(), [['write', 'page-write']]);
    assert.equal(panelsElements(), 1);
    assert.equal(drawnPanel(), null, 'Tabs draws no panel for a panelId');
    await press('help');
    assert.deepEqual(controls(), [['help', 'drawn by Tabs']]);
    assert.equal(drawnPanel().textContent, 'Help panel');
    await press('write');
    assert.deepEqual(controls(), [['write', 'page-write']]);
    assert.equal(drawnPanel(), null);
  });
});

test('an item with neither keeps its empty panel, alone or beside a panelId', async () => {
  for (const items of [[bare, { id: 'other', label: 'Other' }], [bare, write]]) {
    await withPage({ items }, async () => {
      assert.deepEqual(controls(), [['bare', 'drawn by Tabs']]);
      assert.equal(drawnPanel().textContent, '');
    });
  }
});

test('a disabled tab with a panelId cannot be selected, and a disabled Tabs keeps naming its selected panel', async () => {
  const changes = [];
  const onChange = (id) => changes.push(id);
  for (const props of [{ items: [write, { ...preview, disabled: true }] }, { items: [write, preview], disabled: true }]) {
    await withPage({ ...props, onChange }, async () => {
      await press('preview');
      assert.deepEqual(controls(), [['write', 'page-write']]);
    });
  }
  assert.deepEqual(changes, []);
});

test('server markup names the panel the page draws', () => {
  const served = (items) => new JSDOM(renderToString(h(PanelIdPage, { items }))).window.document;
  assert.deepEqual(controls(served([write, preview])), [['write', 'page-write']]);
  assert.equal(panelsElements(served([write, preview])), 0);
  assert.deepEqual(controls(served([write, help])), [['write', 'page-write']]);
  assert.deepEqual(controls(served([help, write])), [['help', 'drawn by Tabs']]);
});

test('an item with a panel and a panelId throws, whatever the panel holds', () => {
  const render = (item) => () => renderToString(h(Tabs, { 'aria-label': 'Views', items: [write, item] }));
  for (const panel of ['Preview', '', null]) {
    assert.throws(render({ ...preview, panel }), { name: 'TypeError', message: 'Tabs item preview takes panel or panelId, not both' });
  }
  assert.doesNotThrow(render({ ...preview, panel: undefined }));
});
