import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MUXUI_THEME_PRESETS } from '@muxui/react/themes';

// ThemePicker's Controlled story drives both of its controlled props, value and random, from the component's callbacks:
// it starts on a real preset with Random off, Random is a boolean control, and pressing the Random toggle updates the shown
// controlled state with the toggle.
const { JSDOM } = createRequire(resolve(import.meta.dirname, '../../../packages/react/package.json'))('jsdom');

test('ThemePicker\'s Controlled story controls Random as well as the theme', async () => {
  const { Controlled } = await import('../.storybook/generated/r1-6-theme-picker.stories.mjs');
  assert.deepEqual({ value: Controlled.args.value, random: Controlled.args.random }, { value: MUXUI_THEME_PRESETS[0].id, random: false });
  assert.equal(Controlled.args.defaultRandom, undefined, 'the controlled story leaves the default unset');
  assert.equal(Controlled.argTypes.random.control?.type ?? Controlled.argTypes.random.control, 'boolean');

  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  const globals = ['window', 'document', 'Node', 'NodeFilter', 'Element', 'HTMLElement', 'SVGElement', 'HTMLInputElement', 'HTMLButtonElement', 'Event', 'MouseEvent', 'PointerEvent', 'KeyboardEvent', 'FocusEvent', 'getComputedStyle', 'MutationObserver', 'CSS'];
  const previous = new Map(globals.map((name) => [name, globalThis[name]]));
  dom.window.PointerEvent ??= dom.window.MouseEvent;
  dom.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  for (const name of globals) globalThis[name] = dom.window[name];
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = dom.window.document.querySelector('#root');
  const root = createRoot(host);
  try {
    await act(async () => root.render(Controlled.render(Controlled.args)));
    const output = () => JSON.parse(host.querySelector('[data-muxui-controlled-values="ThemePicker"]').textContent);
    const toggle = host.querySelector('.muxui-theme-picker__random');
    assert.deepEqual(output(), { value: MUXUI_THEME_PRESETS[0].id, random: false });
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    await act(async () => toggle.click());
    assert.deepEqual([toggle.getAttribute('aria-pressed'), output().random], ['true', true]);
    await act(async () => toggle.click());
    assert.deepEqual([toggle.getAttribute('aria-pressed'), output().random], ['false', false]);
  } finally {
    await act(async () => root.unmount());
    for (const [name, value] of previous) globalThis[name] = value;
    dom.window.close();
  }
});
