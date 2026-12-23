import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { ColorModePicker } from '../src/supplemental/color-mode-picker.ts';
import { ColorModeToggle } from '../src/supplemental/color-mode-toggle.ts';
import { installDom } from './support/dom.mjs';

const h = React.createElement;
const SCHEME = 'data-muxui-color-scheme';
const markup = (props) => new JSDOM(renderToString(h(ColorModeToggle, props))).window.document;

/** Mounts `element` in a fresh page whose storage calls and color scheme queries are counted, runs `run`, then closes the page. */
async function counted(element, run) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1/' });
  const calls = { storage: 0, media: 0 };
  const storage = dom.window.Storage.prototype;
  for (const method of ['getItem', 'setItem', 'removeItem']) {
    const original = storage[method];
    storage[method] = function counting(...args) { calls.storage += 1; return original.apply(this, args); };
  }
  // Only the color scheme query counts: other parts may ask about motion or pointers.
  dom.window.matchMedia = (query) => {
    if (query.includes('prefers-color-scheme')) calls.media += 1;
    return { matches: true, addEventListener() {}, removeEventListener() {} };
  };
  const restore = installDom(dom);
  const root = createRoot(document.querySelector('#root'));
  try {
    await act(async () => root.render(element));
    await run({ root, calls });
  } finally {
    await act(async () => root.unmount());
    restore();
    dom.window.close();
  }
}

test('the animated ColorModeToggle draws its sun and moon in SVG, sized by IconButton\'s sizes', () => {
  const doc = markup({});
  const toggle = doc.querySelector('label.muxui-color-mode-toggle');
  assert.equal(toggle.getAttribute('data-muxui-appearance'), 'animated');
  assert.equal(toggle.getAttribute('data-muxui-size'), 'md');
  assert.equal(toggle.classList.contains('muxui-button'), false);
  const glyph = toggle.querySelector('svg.muxui-color-mode-toggle__glyph');
  assert.equal(glyph.getAttribute('viewBox'), '0 0 24 24');
  assert.equal(glyph.getAttribute('aria-hidden'), 'true');
  assert.equal(glyph.querySelectorAll('.muxui-color-mode-toggle__ray').length, 8);
  // The disc is masked by the glyph's own mask.
  const mask = glyph.querySelector('mask').id;
  assert.equal(glyph.querySelector('.muxui-color-mode-toggle__body').getAttribute('mask'), `url(#${mask})`);
  assert.match(mask, /^[\w-]+$/u);
  // Two toggles on a page each mask with their own id.
  const pair = new JSDOM(renderToString(h('div', null, h(ColorModeToggle), h(ColorModeToggle)))).window.document;
  const ids = [...pair.querySelectorAll('mask')].map((node) => node.id);
  assert.equal(new Set(ids).size, 2);
  assert.equal(markup({ size: 'sm' }).querySelector('label').getAttribute('data-muxui-size'), 'sm');
});

test('the icon ColorModeToggle is drawn by IconButton\'s classes and shows a static icon for the active mode', () => {
  const light = markup({ appearance: 'icon', mode: 'light' }).querySelector('label');
  assert.deepEqual([...light.classList], ['muxui-color-mode-toggle', 'muxui-button', 'muxui-icon-button']);
  assert.equal(light.getAttribute('data-muxui-icon-button'), '');
  assert.equal(light.getAttribute('data-muxui-variant'), 'ghost');
  assert.equal(light.getAttribute('data-muxui-size'), 'md');
  assert.equal(light.querySelector('.muxui-color-mode-toggle__glyph'), null);
  assert.ok(light.querySelector('.muxui-icon-button__icon svg.lucide-sun.muxui-color-mode-toggle__icon'));
  const dark = markup({ appearance: 'icon', mode: 'dark', variant: 'neutral', size: 'sm' }).querySelector('label');
  assert.ok(dark.querySelector('svg.lucide-moon'));
  assert.equal(dark.getAttribute('data-muxui-variant'), 'neutral');
  assert.equal(dark.getAttribute('data-muxui-size'), 'sm');
  // Given icons replace Lucide's, one per mode.
  const icons = { light: h('i', { className: 'given-light' }), dark: h('i', { className: 'given-dark' }) };
  assert.ok(markup({ appearance: 'icon', mode: 'dark', icons }).querySelector('.muxui-icon-button__icon > i.given-dark'));
  assert.equal(markup({ appearance: 'icon', mode: 'light', icons }).querySelector('.given-dark'), null);
  // Both appearances are the same switch on a label, with the same name.
  for (const appearance of ['animated', 'icon']) {
    const input = markup({ appearance, mode: 'dark' }).querySelector('label input');
    assert.equal(input.getAttribute('role'), 'switch');
    assert.equal(input.getAttribute('aria-label'), 'Toggle dark mode');
    assert.equal(input.checked, true);
  }
});

test('ColorModeToggle refuses options its appearance or persistence does not take', () => {
  const refuses = (props, message) => assert.throws(() => renderToString(h(ColorModeToggle, props)), { name: 'TypeError', message });
  refuses({ appearance: 'flat' }, /appearance must be one of: animated, icon/u);
  refuses({ size: 'xl' }, /size must be one of: xs, sm, md, lg/u);
  assert.equal(markup({ appearance: 'icon', mode: 'light', variant: 'outline' }).querySelector('label').getAttribute('data-muxui-variant'), 'outline', 'it takes every Button variant');
  refuses({ appearance: 'icon', variant: 'loud' }, /variant must be one of/u);
  refuses({ icons: { light: 'L', dark: 'D' } }, /animated ColorModeToggle takes no icons or variant/u);
  refuses({ variant: 'neutral' }, /animated ColorModeToggle takes no icons or variant/u);
  refuses({ persist: 'no' }, /persist must be true or false/u);
  refuses({ persist: false, onModeChange() {} }, /persist=\{false\} needs mode and onModeChange/u);
  refuses({ persist: false, mode: 'dark' }, /persist=\{false\} needs mode and onModeChange/u);
  refuses({ persist: false, mode: 'dark', onModeChange() {}, storageKey: 'theme' }, /takes no storageKey or defaultMode/u);
  refuses({ persist: false, mode: 'dark', onModeChange() {}, defaultMode: 'light' }, /takes no storageKey or defaultMode/u);
  assert.throws(() => renderToString(h(ColorModePicker, { persist: false })), /ColorModePicker with persist=\{false\} needs mode and onModeChange/u);
});

test('an unpersisted ColorModeToggle reads and writes no storage, leaves the document root alone, and reports changes', async () => {
  const changes = [];
  await counted(h(ColorModeToggle, { persist: false, mode: 'light', onModeChange: (mode) => changes.push(mode), appearance: 'icon' }), async ({ root, calls }) => {
    assert.equal(document.documentElement.hasAttribute(SCHEME), false);
    await act(async () => document.querySelector('.muxui-color-mode-toggle input').click());
    assert.deepEqual(changes, ['dark']);
    // The page keeps the mode, so the toggle shows the one it is given until the page changes it.
    assert.equal(document.querySelector('.muxui-color-mode-toggle').getAttribute('data-muxui-mode'), 'light');
    await act(async () => root.render(h(ColorModeToggle, { persist: false, mode: 'dark', onModeChange: (mode) => changes.push(mode), appearance: 'icon' })));
    assert.equal(document.querySelector('.muxui-color-mode-toggle').getAttribute('data-muxui-mode'), 'dark');
    assert.ok(document.querySelector('.lucide-moon'));
    assert.deepEqual(calls, { storage: 0, media: 0 });
    assert.equal(document.documentElement.hasAttribute(SCHEME), false);
  });
});

test('an unpersisted ColorModePicker on System listens to nothing and writes nothing', async () => {
  const changes = [];
  await counted(h(ColorModePicker, { persist: false, mode: 'system', onModeChange: (mode) => changes.push(mode) }), async ({ calls }) => {
    await act(async () => document.querySelectorAll('[role="radio"]')[1].click());
    assert.deepEqual(changes, ['dark']);
    assert.deepEqual(calls, { storage: 0, media: 0 });
    assert.equal(document.documentElement.hasAttribute(SCHEME), false);
  });
});

test('a persisted ColorModeToggle still saves and writes the root, as the counter sees', async () => {
  await counted(h(ColorModeToggle, { mode: 'dark' }), async ({ calls }) => {
    assert.equal(document.documentElement.getAttribute(SCHEME), 'dark');
    assert.ok(calls.storage > 0);
  });
});
