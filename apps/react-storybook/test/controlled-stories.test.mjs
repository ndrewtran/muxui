import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { UPDATE_STORY_ARGS } from 'storybook/internal/core-events';
import { addons, composeStory } from 'storybook/preview-api';
import { MUXUI_THEME_PRESETS } from '@muxui/react/themes';

// A Controlled story keeps its controlled values in step with the story's args both ways: a change in the canvas is
// written back to the args as JSON data Controls can show, and an arg change from Controls, sent as JSON, shows in the
// canvas. Covered for a boolean and a string (ThemePicker), a Set-typed prop (TagSelect) and plain objects (Resizable,
// RangeCalendar). Each story runs as Storybook runs it, through composeStory, so useArgs works; the test plays
// Storybook's part, re-rendering the story with the args each update leaves, and Controls', sending JSON.
const { JSDOM } = createRequire(resolve(import.meta.dirname, '../../../packages/react/package.json'))('jsdom');

const json = (value) => JSON.parse(JSON.stringify(value));

/**
 * Renders the Controlled story of the generated `slug` story file in a fresh DOM, runs `body`, and asserts the page
 * logged no errors. `body` gets the host, the shown controlled values, the args updates the story asked for so far,
 * `echo(count)`, which applies the next `count` pending updates and renders once with the args they leave, as Storybook
 * does when updates arrive while a render is pending, and `controls(change)`.
 */
async function withControlled(slug, body) {
  const story = await import(`../.storybook/generated/${slug}.stories.mjs`);
  const Controlled = composeStory(story.Controlled, story.default);
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  const elements = Object.getOwnPropertyNames(dom.window).filter((name) => /^(HTML|SVG)\w*Element$/u.test(name));
  const globals = ['window', 'document', 'Node', 'NodeFilter', 'Element', ...elements, 'Event', 'MouseEvent', 'PointerEvent', 'KeyboardEvent', 'FocusEvent', 'getComputedStyle', 'MutationObserver', 'ResizeObserver'];
  const previous = new Map(globals.map((name) => [name, globalThis[name]]));
  dom.window.PointerEvent ??= dom.window.MouseEvent;
  dom.window.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  for (const name of globals) globalThis[name] = dom.window[name];
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const errors = [];
  const onError = (event) => errors.push(event.error?.message ?? String(event.message));
  dom.window.addEventListener('error', onError);
  // Every update the story asks for, and those Storybook has not applied yet.
  const updates = [];
  const queued = [];
  const record = ({ storyId, updatedArgs }) => {
    if (storyId !== Controlled.id) return;
    updates.push(updatedArgs);
    queued.push(updatedArgs);
  };
  addons.getChannel().on(UPDATE_STORY_ARGS, record);
  const host = dom.window.document.querySelector('#root');
  const root = createRoot(host);
  let args = Controlled.args;
  const render = () => act(async () => root.render(Controlled(args)));
  try {
    await render();
    await body({
      host,
      shown: () => JSON.parse(host.querySelector('[data-muxui-controlled-values]').textContent),
      updates,
      echo: async (count = 1) => {
        assert.ok(queued.length >= count, `${count} args updates are pending`);
        for (const update of queued.splice(0, count)) args = { ...args, ...update };
        await render();
      },
      controls: async (change) => {
        args = { ...args, ...json(change) };
        await render();
      },
    });
    assert.deepEqual(queued, [], 'every update was applied');
    for (const update of updates) assert.deepEqual(json(update), update, 'an args update is JSON data Controls can show');
    assert.deepEqual(errors, []);
  } finally {
    await act(async () => root.unmount());
    addons.getChannel().off(UPDATE_STORY_ARGS, record);
    dom.window.removeEventListener('error', onError);
    for (const [name, value] of previous) globalThis[name] = value;
    dom.window.close();
  }
}

/** Presses `element` as React Aria counts a click, in an act. */
const press = (element) => act(async () => element.click());

test('ThemePicker\'s Controlled story keeps Random and the theme in step with its args', async () => {
  const { Controlled } = await import('../.storybook/generated/r1-6-theme-picker.stories.mjs');
  const [first, second, third] = MUXUI_THEME_PRESETS.map(({ id }) => id);
  assert.deepEqual({ value: Controlled.args.value, random: Controlled.args.random }, { value: first, random: false });
  assert.equal(Controlled.args.defaultRandom, undefined, 'the controlled story leaves the default unset');
  assert.equal(Controlled.argTypes.random.control?.type ?? Controlled.argTypes.random.control, 'boolean');

  await withControlled('r1-6-theme-picker', async ({ host, shown, updates, echo, controls }) => {
    const toggle = () => host.querySelector('.muxui-theme-picker__random');
    const preset = (id) => host.querySelector(`.muxui-theme-picker__presets input[value="${id}"]`);
    const picker = () => ({ ...shown(), checked: [first, second, third].filter((id) => preset(id).checked), pressed: toggle().getAttribute('aria-pressed') });
    assert.deepEqual(picker(), { value: first, random: false, checked: [first], pressed: 'false' });

    // Two changes in the canvas before Storybook applies the first: the late args of the first do not undo the second.
    await press(toggle());
    await press(toggle());
    assert.deepEqual(picker(), { value: first, random: false, checked: [first], pressed: 'false' });
    await echo();
    assert.deepEqual(picker(), { value: first, random: false, checked: [first], pressed: 'false' }, 'a superseded write is not shown again');
    await echo();
    assert.deepEqual(picker(), { value: first, random: false, checked: [first], pressed: 'false' });

    // The canvas: Random on, then a second preset, which turns Random off. Each change goes to the args, and the args
    // coming back leave the canvas as it is.
    await press(toggle());
    await echo();
    assert.deepEqual(picker(), { value: first, random: true, checked: [first], pressed: 'true' });
    await press(preset(second));
    assert.deepEqual(picker(), { value: second, random: false, checked: [second], pressed: 'false' });
    // The first update still carries the old Random, whose own update has not come back yet: the canvas keeps it off.
    await echo();
    assert.deepEqual(picker(), { value: second, random: false, checked: [second], pressed: 'false' }, 'an arg left over from before a pending write is not shown');
    await echo();
    assert.deepEqual(updates, [{ random: true }, { random: false }, { random: true }, { value: second }, { random: false }]);
    assert.deepEqual(picker(), { value: second, random: false, checked: [second], pressed: 'false' });

    // Controls: Random on, then a third preset with Random still on, with nothing written back.
    const written = updates.length;
    await controls({ random: true });
    assert.deepEqual(picker(), { value: second, random: true, checked: [second], pressed: 'true' });
    await controls({ value: third });
    assert.deepEqual(picker(), { value: third, random: true, checked: [third], pressed: 'true' });
    assert.equal(updates.length, written, 'a change from Controls is not written back');
  });
});

test('TagSelect\'s Controlled story holds its Set-typed selection as an array arg both ways', async () => {
  const { Controlled } = await import('../.storybook/generated/r1-6-tag-select.stories.mjs');
  assert.deepEqual(Controlled.args.selectedKeys, ['design'], 'Controls shows the selection as an array');

  await withControlled('r1-6-tag-select', async ({ host, shown, updates, echo, controls }) => {
    // React Aria also renders the collection into a template, which holds no tags a reader sees.
    const tags = () => [...host.querySelectorAll('.muxui-tag-select__combobox .muxui-tag-select__tag-text')].map((tag) => tag.textContent);
    assert.deepEqual([shown(), tags()], [{ selectedKeys: ['design'] }, ['Design']]);

    // The canvas: removing the tag writes the empty selection to the args, as an array.
    await press(host.querySelector('.muxui-tag-select__combobox [aria-label="Remove Design"]'));
    await echo();
    assert.deepEqual(updates, [{ selectedKeys: [] }]);
    assert.deepEqual([shown(), tags()], [{ selectedKeys: [] }, []]);

    // Controls sends arrays, as it shows them. Its "Set object" button sends `{}`, and its raw editor can send `null`, a
    // number, a boolean or a string; each selects nothing.
    await controls({ selectedKeys: ['design', 'code'] });
    assert.deepEqual([shown(), tags()], [{ selectedKeys: ['design', 'code'] }, ['Design', 'Code']]);
    await controls({ selectedKeys: {} });
    assert.deepEqual([shown(), tags()], [{ selectedKeys: [] }, []]);
    await controls({ selectedKeys: ['code'] });
    assert.deepEqual([shown(), tags()], [{ selectedKeys: ['code'] }, ['Code']]);
    await controls({ selectedKeys: null });
    assert.deepEqual([shown(), tags()], [{ selectedKeys: [] }, []]);
    for (const value of [5, true, 'all']) {
      await controls({ selectedKeys: ['code'] });
      await controls({ selectedKeys: value });
      assert.deepEqual([shown(), tags()], [{ selectedKeys: [] }, []], `${JSON.stringify(value)} from Controls selects nothing`);
    }
    assert.equal(updates.length, 1, 'a change from Controls is not written back');
  });
});

test('Resizable\'s Controlled story keeps its sizes object in step with its args', async () => {
  await withControlled('r1-6-resizable', async ({ host, shown, updates, echo, controls }) => {
    const handle = host.querySelector('.muxui-resizable__handle');
    const panels = () => [...host.querySelectorAll('.muxui-resizable__panel')].map((panel) => panel.style.flex);
    assert.deepEqual(shown(), { sizes: { main: 60, side: 40 } });

    // The canvas: a keyboard step on the handle.
    await act(async () => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    await echo();
    assert.deepEqual(updates, [{ sizes: { main: 61, side: 39 } }]);
    assert.deepEqual([shown(), handle.getAttribute('aria-valuenow')], [{ sizes: { main: 61, side: 39 } }, '61']);

    // Controls.
    await controls({ sizes: { main: 30, side: 70 } });
    assert.deepEqual([shown(), handle.getAttribute('aria-valuenow'), panels()], [{ sizes: { main: 30, side: 70 } }, '30', ['0 0 30%', '0 0 70%']]);
    assert.equal(updates.length, 1, 'a change from Controls is not written back');

    // Three steps, one size written twice, rendered once with the newest args: no write is left waiting, so a later
    // Controls change to the size written in between still shows.
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight']) {
      await act(async () => handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    }
    await echo(3);
    assert.deepEqual(updates.slice(1), [{ sizes: { main: 31, side: 69 } }, { sizes: { main: 30, side: 70 } }, { sizes: { main: 31, side: 69 } }]);
    assert.deepEqual(shown(), { sizes: { main: 31, side: 69 } });
    await controls({ sizes: { main: 30, side: 70 } });
    assert.deepEqual([shown(), handle.getAttribute('aria-valuenow')], [{ sizes: { main: 30, side: 70 } }, '30'], 'a Controls change after a coalesced render shows');
  });
});

test('RangeCalendar\'s Controlled story keeps its range object in step with its args', async () => {
  await withControlled('r1-3-range-calendar', async ({ host, shown, updates, echo, controls }) => {
    const day = (date) => host.querySelector(`[data-muxui-date="${date}"]`);
    const selected = () => [...host.querySelectorAll('[role="gridcell"][aria-selected="true"] [data-muxui-date]')].map((cell) => cell.dataset.muxuiDate);
    assert.deepEqual(shown(), { value: { start: '2026-08-26', end: '2026-09-01' } });

    // The canvas: a new range, from its first day to its last.
    await press(day('2026-08-03'));
    await press(day('2026-08-05'));
    await echo();
    assert.deepEqual(updates, [{ value: { start: '2026-08-03', end: '2026-08-05' } }]);
    assert.deepEqual([shown(), selected()], [{ value: { start: '2026-08-03', end: '2026-08-05' } }, ['2026-08-03', '2026-08-04', '2026-08-05']]);

    // Controls.
    await controls({ value: { start: '2026-08-10', end: '2026-08-11' } });
    assert.deepEqual([shown(), selected()], [{ value: { start: '2026-08-10', end: '2026-08-11' } }, ['2026-08-10', '2026-08-11']]);
    assert.equal(updates.length, 1, 'a change from Controls is not written back');
  });
});

// Only the controlled values are the harness's own: every other arg reaches the canvas as Controls sets it.
test('A Controlled story passes a change from Controls to a prop outside its controlled pairs to the canvas', async () => {
  await withControlled('r1-2-switch', async ({ host, controls }) => {
    const input = () => host.querySelector('input[type="checkbox"]');
    const before = input();
    assert.equal(before.disabled, false);
    await controls({ disabled: true });
    assert.equal(input(), before, 'the Switch updates in place rather than remounting');
    assert.equal(input().disabled, true, 'disabled from Controls reaches the Switch');
    await controls({ disabled: false });
    assert.equal(input().disabled, false);
  });
});
