import assert from 'node:assert/strict';
import test from 'node:test';
import { MUXUI_THEME_ACTION_BACKGROUNDS, MUXUI_THEME_PRESETS } from '../../generated/themes.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// One picker in the page's own scheme, one inside a scope that sets the opposite scheme, and buttons around them
// to measure the tab stops. The page's picker is controlled as the theme settings block does it: turning Random on rolls
// window.rolled. The page loads styles.css and never themes.css.
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ThemePicker } from '/generated/theme-picker.js';
const e = React.createElement;
const root = createRoot(document.querySelector('#root'));
window.changes = [];
window.rolled = 'monochrome-mauve';
function Page({ initial }) {
  const [value, setValue] = React.useState(initial);
  const [random, setRandom] = React.useState(false);
  return e(ThemePicker, {
    value,
    random,
    onChange: (id) => { window.changes.push(id); setValue(id); },
    onRandomChange: (on) => {
      window.changes.push(on ? 'random on' : 'random off');
      setRandom(on);
      if (on) setValue(window.rolled);
    },
  });
}
let generation = 0;
// Each mount is a fresh picker, so it starts from its own value.
window.mount = (initial) => flushSync(() => root.render(e('main', null,
  e('button', { id: 'before' }, 'Before'),
  e('div', { id: 'page' }, e(Page, { key: generation++, initial })),
  e('button', { id: 'after' }, 'After'),
  e('div', { id: 'island', 'data-muxui-color-scheme': 'light' }, e(ThemePicker, { 'aria-label': 'Island theme' })),
)));
window.mount('standard-harbour');
document.documentElement.dataset.ready = 'true';
`;
const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin:0;padding:24px;background:var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root" style="inline-size:320px"></div>',
  entry: '/theme-picker-entry.mjs',
});

const rgb = (hex) => `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ')})`;

test('ThemePicker keeps one tab stop, moves and selects by arrow keys, and shows its swatches in the scheme in force', { timeout: 120_000 }, async () => {
  const server = await startServer({ entries: ['generated/theme-picker.js'], pages: { '/theme-picker.html': page }, modules: { '/theme-picker-entry.mjs': entry } });
  const browser = await launchBrowser();
  try {
    const tab = await browser.newPage({ viewport: { width: 480, height: 900 } });
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await tab.goto(`${server.url}/theme-picker.html`, { waitUntil: 'load' });
    await tab.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    await awaitFontsAndFrames(tab);

    const group = tab.locator('#page [role="radiogroup"]');
    const random = tab.locator('#page .muxui-theme-picker__random');
    const focused = () => tab.evaluate(() => document.activeElement.value || document.activeElement.id || document.activeElement.textContent);
    const selected = () => tab.evaluate(() => document.querySelector('#page input:checked')?.value ?? null);
    const changes = () => tab.evaluate(() => window.changes.splice(0));

    // The page carries no preset stylesheet, and the group has a name.
    assert.equal(await tab.evaluate(() => [...document.styleSheets].some((sheet) => /themes\.css/u.test(sheet.href ?? ''))), false);
    assert.equal(await group.getAttribute('aria-label'), 'Theme');

    // One grid of four columns: the presets fill it in order, and Random is the cell after the last preset.
    const cells = await tab.locator('#page').evaluate((node) => [...node.querySelectorAll('.muxui-theme-picker__option, .muxui-theme-picker__random')]
      .map((cell) => { const { left, top, width, height } = cell.getBoundingClientRect(); return { left, top, width, height }; }));
    assert.equal(cells.length, MUXUI_THEME_PRESETS.length + 1);
    const columns = [...new Set(cells.map(({ left }) => Math.round(left)))];
    assert.equal(columns.length, 4, 'four columns');
    cells.forEach(({ left, top }, index) => {
      assert.equal(Math.round(left), columns[index % 4], `cell ${index + 1} is in column ${(index % 4) + 1}`);
      if (index % 4 > 0) assert.ok(Math.abs(top - cells[index - 1].top) < 0.5, `cell ${index + 1} shares its row`);
    });
    const randomCell = cells.at(-1);
    const lastPreset = cells.at(-2);
    assert.ok(Math.abs(randomCell.width - lastPreset.width) < 0.5 && Math.abs(randomCell.height - lastPreset.height) < 0.5, 'Random is a cell the size of a preset');

    // Random is a toggle button outside the radio group, named Random theme, and off.
    assert.equal(await tab.locator('#page').getByRole('button', { name: 'Random theme', exact: true }).count(), 1);
    assert.equal(await tab.locator('#page').getByRole('radio', { name: 'Random' }).count(), 0);
    assert.equal(await random.getAttribute('aria-pressed'), 'false');

    // Two tab stops: Tab enters the group on the selected preset, the next Tab reaches Random, and the next leaves.
    await tab.locator('#before').focus();
    await tab.keyboard.press('Tab');
    assert.equal(await focused(), 'standard-harbour');
    assert.notEqual(await tab.locator('#page input:focus').locator('xpath=ancestor::label').evaluate((node) => getComputedStyle(node).outlineStyle), 'none', 'a keyboard focus ring');
    await tab.keyboard.press('Tab');
    assert.equal(await focused(), 'Random');
    assert.notEqual(await random.evaluate((node) => getComputedStyle(node).outlineStyle), 'none', 'Random shows a keyboard focus ring');
    await tab.keyboard.press('Tab');
    assert.equal(await focused(), 'after');
    await tab.keyboard.press('Shift+Tab');
    await tab.keyboard.press('Shift+Tab');
    assert.equal(await focused(), 'standard-harbour');

    // Arrow keys move focus and select, a row of four at a time, and never reach Random.
    await tab.keyboard.press('ArrowRight');
    assert.deepEqual([await focused(), await selected()], ['standard-lagoon', 'standard-lagoon']);
    await tab.keyboard.press('ArrowDown');
    assert.deepEqual([await focused(), await selected()], ['standard-terracotta', 'standard-terracotta']);
    await tab.keyboard.press('ArrowDown');
    assert.deepEqual([await focused(), await selected()], ['monochrome-forest', 'monochrome-forest']);
    await tab.keyboard.press('End');
    assert.equal(await selected(), 'monochrome-sienna');
    await tab.keyboard.press('ArrowRight');
    assert.deepEqual([await focused(), await selected()], ['standard-harbour', 'standard-harbour'], 'Right from the last preset wraps past Random');
    await tab.keyboard.press('ArrowLeft');
    await tab.keyboard.press('ArrowDown');
    assert.deepEqual([await focused(), await selected()], ['monochrome-sienna', 'monochrome-sienna'], 'nothing is below the last preset row');
    await tab.keyboard.press('Home');
    assert.equal(await selected(), 'standard-harbour');
    assert.deepEqual(await changes(), ['standard-lagoon', 'standard-terracotta', 'monochrome-forest', 'monochrome-sienna', 'standard-harbour', 'monochrome-sienna', 'standard-harbour']);

    // Space on Random turns it on: the page rolls a preset and the ring moves to it. Space again turns it off and keeps it.
    await tab.keyboard.press('Tab');
    await tab.keyboard.press('Space');
    assert.equal(await random.getAttribute('aria-pressed'), 'true');
    assert.equal(await selected(), 'monochrome-mauve');
    await tab.keyboard.press('Space');
    assert.equal(await random.getAttribute('aria-pressed'), 'false');
    assert.equal(await selected(), 'monochrome-mauve');
    assert.deepEqual(await changes(), ['random on', 'random off']);

    // With Random on, a pointer press on a preset picks it and turns Random off, even on the rolled preset itself, and so
    // does Space on the selected preset.
    const option = (id) => tab.locator(`#page label:has(input[value="${id}"])`);
    for (const [label, pickRolled] of [
      ['another preset', () => option('standard-fern').click()],
      ['the rolled preset', () => option('monochrome-mauve').click()],
      ['Space on the rolled preset', async () => { await tab.keyboard.press('Shift+Tab'); await tab.keyboard.press('Space'); }],
    ]) {
      await random.click();
      assert.equal(await random.getAttribute('aria-pressed'), 'true', label);
      await pickRolled();
      await tab.waitForFunction(() => document.querySelector('#page .muxui-theme-picker__random').getAttribute('aria-pressed') === 'false');
      const expected = label === 'another preset' ? 'standard-fern' : 'monochrome-mauve';
      assert.equal(await selected(), expected, label);
      assert.deepEqual(await changes(), ['random on', expected, 'random off'], label);
    }

    // On, Random's swatch takes the strong fill and the glyph the on-solid colour; its label is strong. It has no ring.
    await random.click();
    const randomPaint = () => random.evaluate((node) => {
      const swatch = node.querySelector('.muxui-theme-picker__swatch');
      return { fill: getComputedStyle(swatch).backgroundColor, glyph: getComputedStyle(swatch).color, label: getComputedStyle(node).color, ring: getComputedStyle(swatch, '::after').opacity };
    });
    const tokens = await tab.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      const read = (name) => { probe.style.color = `var(--muxui-semantic-${name})`; return getComputedStyle(probe).color; };
      const values = { fill: read('surface-strong'), strong: read('content-strong'), onSolid: read('content-on-solid') };
      probe.remove();
      return values;
    });
    await tab.waitForFunction(() => document.getAnimations().length === 0);
    assert.deepEqual(await randomPaint(), { fill: tokens.fill, glyph: tokens.onSolid, label: tokens.strong, ring: '0' });

    // Nothing selected: Tab enters the group once, then reaches Random.
    await tab.evaluate(() => window.mount(undefined));
    await tab.locator('#before').focus();
    await tab.keyboard.press('Tab');
    assert.equal(await focused(), 'standard-harbour');
    await tab.keyboard.press('Tab');
    assert.equal(await focused(), 'Random');
    await tab.evaluate(() => window.mount('standard-fern'));

    // The selected swatch has a ring (its ::after), and the page's scheme picks which colour every swatch shows.
    const swatch = (scope, id) => tab.locator(`${scope} label:has(input[value="${id}"]) .muxui-theme-picker__swatch`);
    const ringOpacity = (scope, id) => swatch(scope, id).evaluate((node) => getComputedStyle(node, '::after').opacity);
    assert.equal(await ringOpacity('#page', 'standard-fern'), '1');
    assert.equal(await ringOpacity('#page', 'standard-harbour'), '0');
    for (const scheme of ['light', 'dark']) {
      await tab.evaluate((value) => { document.documentElement.dataset.muxuiColorScheme = value; }, scheme);
      for (const { id } of MUXUI_THEME_PRESETS) {
        const actionBackground = MUXUI_THEME_ACTION_BACKGROUNDS[id];
        assert.equal(await swatch('#page', id).evaluate((node) => getComputedStyle(node).backgroundColor), rgb(actionBackground[scheme]), `${id} in ${scheme}`);
        // A scope that sets its own scheme wins over the page's.
        assert.equal(await swatch('#island', id).evaluate((node) => getComputedStyle(node).backgroundColor), rgb(actionBackground.light), `${id} in a light scope`);
      }
    }

    // Forced colors keep the theme's colour and draw the selection ring as a border; reduced motion drops the ring's transition.
    await tab.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const forced = await swatch('#page', 'standard-fern').evaluate((node) => {
      const ring = getComputedStyle(node, '::after');
      return { background: getComputedStyle(node).backgroundColor, ring: ring.borderStyle, transition: ring.transitionDuration };
    });
    assert.deepEqual(forced, { background: rgb(MUXUI_THEME_ACTION_BACKGROUNDS['standard-fern'].dark), ring: 'solid', transition: '0s' });

    // Forced colors draw Random on as a CanvasText fill with a Canvas glyph, and off as no fill of its own.
    const systemColours = await tab.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.forcedColorAdjust = 'none';
      const read = (value) => { probe.style.color = value; return getComputedStyle(probe).color; };
      const values = { canvasText: read('CanvasText'), canvas: read('Canvas') };
      probe.remove();
      return values;
    });
    const randomSwatch = (scope) => tab.locator(`${scope} .muxui-theme-picker__random .muxui-theme-picker__swatch`).evaluate((node) => ({ fill: getComputedStyle(node).backgroundColor, glyph: getComputedStyle(node).color }));
    const off = await randomSwatch('#page');
    assert.notEqual(off.fill, systemColours.canvasText, 'Random off has no CanvasText fill');
    await tab.locator('#page .muxui-theme-picker__random').click();
    assert.deepEqual(await randomSwatch('#page'), { fill: systemColours.canvasText, glyph: systemColours.canvas }, 'Random on is visible in forced colors');

    assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
