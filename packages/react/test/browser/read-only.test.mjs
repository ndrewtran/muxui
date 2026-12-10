import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { after, before, test } from 'node:test';
import { ColorArea, ColorSlider, ColorSwatch, ColorWheel, Slider, Virtualizer } from '../../src/collections.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// Read-only controls in a real browser: colour controls and Slider ignore keyboard and pointer changes while keeping focus, and
// every read-only slider, colour control and picker releases Tab and Shift+Tab. Chromium only, one server for all three pages.

const colorsEntry = 'test/fixtures/read-only-colors-virtualizer-browser-entry.mjs';
const sliderEntry = 'test/fixtures/read-only-slider-browser-entry.mjs';

// ---------------------------------------------------------------------------------------------------------------------------
// Colour controls. The server markup matches the browser entry, which hydrates it.
// ---------------------------------------------------------------------------------------------------------------------------

function Fixture() {
  return React.createElement('div', { id: 'proof-fixture' },
    React.createElement(ColorArea, {
      'aria-label': 'Read-only color area',
      defaultValue: '#ff0000',
      readOnly: true,
      onChange: () => {},
    }),
    React.createElement(ColorSlider, {
      'aria-label': 'Read-only red channel',
      channel: 'red',
      defaultValue: '#ff0000',
      readOnly: true,
      onChange: () => {},
    }),
    React.createElement(ColorWheel, {
      'aria-label': 'Read-only color wheel',
      defaultValue: '#ff0000',
      innerRadius: 20,
      outerRadius: 40,
      readOnly: true,
      onChange: () => {},
    }),
    React.createElement(ColorSwatch, { color: '#ff0000', disabled: true }),
    // Nothing reads this list: it stays as a hydration smoke check, so a server-rendered Virtualizer that errors while it hydrates fails the colour test.
    React.createElement(Virtualizer, {
      'aria-label': 'Overscan proof list',
      height: 120,
      itemHeight: 40,
      items: Array.from({ length: 50 }, (_, index) => ({ id: `item-${index}`, label: `Item ${index}` })),
      overscan: 2,
    }),
  );
}

function colorsDocument() {
  const body = renderToStaticMarkup(React.createElement('div', { id: 'root' }, React.createElement(Fixture)));
  return pageShell({ head: `<style>
    body { margin: 0; }
    .muxui-color-area { width: 220px; height: 160px; }
    .muxui-color-slider { width: 220px; }
    .muxui-color-slider__track { height: 24px; }
    .muxui-color-wheel { width: 96px; height: 96px; }
  </style>`, body, entry: `/${colorsEntry}` });
}

// ---------------------------------------------------------------------------------------------------------------------------
// Slider, server rendered and hydrated by its browser entry.
// ---------------------------------------------------------------------------------------------------------------------------

function sliderDocument() {
  const body = renderToStaticMarkup(React.createElement('div', { id: 'root' }, React.createElement(Slider, {
    'aria-label': 'Read-only volume',
    defaultValue: 50,
    max: 100,
    min: 0,
    onChange: () => {},
    readOnly: true,
    step: 1,
  })));
  return pageShell({ head: '<style>.muxui-slider { width: 400px; } .muxui-slider__track { height: 24px; }</style>', body, entry: `/${sliderEntry}` });
}

// ---------------------------------------------------------------------------------------------------------------------------
// Keyboard. Each read-only control sits between two buttons so Tab and Shift+Tab can prove focus leaves it in both directions.
// ---------------------------------------------------------------------------------------------------------------------------

function ReadOnlyKeyboardFixture() {
  const h = React.createElement;
  const swatches = [{ id: 'red', color: '#ff0000' }, { id: 'green', color: '#00ff00' }, { id: 'blue', color: '#0000ff' }];
  const cases = [
    ['slider', h('form', { id: 'slider-form' }, h(Slider, { 'aria-label': 'Volume', name: 'volume', readOnly: true, defaultValue: 50 }))],
    ['color-slider', h(ColorSlider, { 'aria-label': 'Red', readOnly: true, defaultValue: '#804020' })],
    ['color-area', h(ColorArea, { 'aria-label': 'Color area', readOnly: true, defaultValue: '#804020' })],
    ['color-wheel', h(ColorWheel, { 'aria-label': 'Hue', readOnly: true, defaultValue: 'hsl(30, 100%, 50%)' })],
    ['swatch-picker', h(ColorSwatchPicker, { 'aria-label': 'Swatches', readOnly: true, defaultValue: '#ff0000', items: swatches })],
    ['picker-area', h(ColorPicker, { readOnly: true, defaultValue: '#804020' }, h(ColorArea, { 'aria-label': 'Picker area' }))],
    ['picker-slider', h(ColorPicker, { readOnly: true, defaultValue: '#804020' }, h(ColorSlider, { 'aria-label': 'Picker red' }))],
    ['picker-swatches', h(ColorPicker, { readOnly: true, defaultValue: '#ff0000' }, h(ColorSwatchPicker, { 'aria-label': 'Picker swatches', items: swatches }))],
  ];
  return h('main', null, cases.map(([id, control]) => h('section', { key: id, id, style: { margin: '16px 0' } },
    h('button', { type: 'button', className: 'before' }, `Before ${id}`),
    control,
    h('button', { type: 'button', className: 'after' }, `After ${id}`))));
}

const keyboardEntry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { ColorArea, ColorPicker, ColorSlider, ColorSwatchPicker, ColorWheel, Slider } from '/src/collections.mjs';
  import '/generated/styles.css';
  ${ReadOnlyKeyboardFixture.toString()}
  createRoot(document.getElementById('root')).render(React.createElement(ReadOnlyKeyboardFixture));`;

let server;
let browser;
before(async () => {
  server = await startServer({
    entries: ['src/collections.mjs', colorsEntry, sliderEntry],
    pages: {
      '/read-only-colors.html': colorsDocument,
      '/read-only-slider.html': sliderDocument,
      '/read-only-keyboard.html': pageShell({ body: '<div id="root"></div>', entry: '/read-only-keyboard-entry.mjs' }),
    },
    modules: { '/read-only-keyboard-entry.mjs': keyboardEntry },
  });
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('real browser proves read-only color controls and disabled swatch semantics', { timeout: 90_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 700 } });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.url}/read-only-colors.html`, { waitUntil: 'load' });
    // The server markup is already visible; the read-only proofs need the hydrated handlers.
    await page.waitForFunction(() => document.documentElement.dataset.muxuiReadOnlyColorsHydrated === 'true')
      .catch((error) => assert.fail(`the fixture did not hydrate: ${error.message}; page errors: ${errors.join(' | ')}`));
    await page.locator('.muxui-color-area').waitFor();
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, [], errors.join('\n'));

    const readOnlyTargets = page.locator('.muxui-color-area input[type="range"], .muxui-color-slider input[type="range"], .muxui-color-wheel input[type="range"]');
    const targetCount = await readOnlyTargets.count();
    assert.ok(targetCount >= 4, `expected color controls to expose range targets, got ${targetCount}`);
    const initialValues = await readOnlyTargets.evaluateAll((targets) => targets.map((target) => target.value));
    for (let index = 0; index < targetCount; index += 1) {
      const target = readOnlyTargets.nth(index);
      await target.focus();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-readonly')), 'true');
      await target.press('ArrowRight');
      await target.press('End');
      await target.evaluate((node) => {
        for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
          node.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1 }));
        }
      });
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-readonly')), 'true');
    }
    assert.deepEqual(await readOnlyTargets.evaluateAll((targets) => targets.map((target) => target.value)), initialValues);
    assert.deepEqual(await page.evaluate(() => globalThis.__muxuiReadOnlyColorChanges), []);

    const disabledSwatch = page.locator('.muxui-color-swatch[data-muxui-state-disabled="true"]');
    await disabledSwatch.waitFor({ state: 'attached' });
    assert.equal(await disabledSwatch.getAttribute('role'), 'img');
    assert.equal(await disabledSwatch.getAttribute('data-muxui-state-disabled'), 'true');
  } finally {
    await page.close();
  }
});

test('real browser read-only Slider blocks keyboard and pointer changes while retaining focus', { timeout: 90_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.url}/read-only-slider.html`, { waitUntil: 'load' });

    const slider = page.locator('.muxui-slider input[type="range"]');
    await slider.waitFor();
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, [], errors.join('\n'));
    assert.equal(await slider.inputValue(), '50');
    assert.equal(await slider.getAttribute('aria-readonly'), 'true');
    await slider.focus();
    const inputId = await slider.getAttribute('id');
    assert.equal(await page.evaluate(() => document.activeElement?.id), inputId);

    for (const key of ['ArrowRight', 'End', 'ArrowLeft', 'Home']) await page.keyboard.press(key);
    assert.equal(await slider.inputValue(), '50');
    assert.deepEqual(await page.evaluate(() => globalThis.__muxuiReadOnlySliderChanges), []);
    assert.equal(await page.evaluate(() => document.activeElement?.id), inputId);

    const track = page.locator('.muxui-slider__track');
    const box = await track.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
    await page.mouse.up();
    assert.equal(await slider.inputValue(), '50');
    assert.deepEqual(await page.evaluate(() => globalThis.__muxuiReadOnlySliderChanges), []);
    assert.equal(await page.evaluate(() => document.activeElement?.id), inputId);
  } finally {
    await page.close();
  }
});

test('real browser read-only sliders, colour controls, and pickers release Tab and Shift+Tab', { timeout: 90_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 2400 } });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.url}/read-only-keyboard.html`, { waitUntil: 'load' });
    await page.locator('#picker-swatches .after').waitFor();
    await awaitFontsAndFrames(page);
    const focusedClass = () => page.evaluate(() => document.activeElement?.className ?? '');
    const focusedOption = () => page.evaluate(() => document.activeElement?.getAttribute('role') === 'option' ? document.activeElement.getAttribute('data-key') : null);
    // Hidden range inputs carry slider values; listboxes report the selected option.
    const state = (id) => page.evaluate((sectionId) => {
      const section = document.getElementById(sectionId);
      return [...section.querySelectorAll('input[type="range"], [role="option"][aria-selected="true"]')]
        .map((node) => node.value ?? node.getAttribute('data-key')).join('|');
    }, id);

    for (const id of ['slider', 'color-slider', 'color-area', 'color-wheel', 'swatch-picker', 'picker-area', 'picker-slider', 'picker-swatches']) {
      const swatches = id.includes('swatch');
      await page.locator(`#${id} .before`).focus();
      await page.keyboard.press('Tab');
      const initial = await state(id);
      const control = await page.evaluate(() => document.activeElement?.closest('section')?.id);
      assert.equal(control, id, `${id} control receives Tab focus`);
      assert.doesNotMatch(await focusedClass(), /before|after/u, `${id} focus is on the control`);

      if (swatches) {
        const first = await focusedOption();
        await page.keyboard.press('ArrowRight');
        assert.notEqual(await focusedOption(), first, `${id} arrows still move focus between swatches`);
        // Selection keys stay blocked with any modifier held.
        for (const modifier of ['', 'Shift+', 'Alt+', 'Control+', 'Meta+']) {
          await page.keyboard.press(`${modifier}Enter`);
          await page.keyboard.press(`${modifier}Space`);
        }
      } else {
        // React Aria adjusts on these keys whatever modifier is held, so all are blocked.
        for (const modifier of ['', 'Shift+', 'Alt+', 'Control+', 'Meta+']) {
          for (const key of ['ArrowRight', 'ArrowUp', 'PageUp', 'Home', 'End']) await page.keyboard.press(`${modifier}${key}`);
        }
      }
      assert.equal(await state(id), initial, `${id} keeps its read-only value`);
      if (id === 'slider') assert.equal(await page.evaluate(() => new FormData(document.querySelector('#slider-form')).get('volume')), '50', 'read-only FormData stays unchanged');

      await page.keyboard.press('Tab');
      assert.match(await focusedClass(), /after/u, `${id} releases Tab`);
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.closest('section')?.id), id);
      assert.doesNotMatch(await focusedClass(), /before|after/u, `${id} takes Shift+Tab focus back`);
      await page.keyboard.press('Shift+Tab');
      assert.match(await focusedClass(), /before/u, `${id} releases Shift+Tab`);
    }
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await page.close();
  }
});
