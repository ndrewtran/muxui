import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { ColorModeToggle } from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

const e = React.createElement;
function ColorModeFixture() {
  const [mode, setMode] = React.useState('light');
  return e('main', { id: 'outer' }, e('section', { id: 'inner' },
    e(ColorModeToggle, { mode, onModeChange: setMode, storageKey: 'color-mode-motion', 'aria-label': 'Color mode' })));
}
// Every appearance and size in both modes. The page keeps each mode, so the toggles neither save nor write the root.
function SizesFixture() {
  const keep = () => {};
  return e('div', { id: 'sizes', style: { display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '8px' } },
    ['animated', 'icon'].flatMap((appearance) => ['xs', 'sm', 'md', 'lg'].flatMap((size) => ['light', 'dark'].map((mode) => e(ColorModeToggle, {
      key: `${appearance}-${size}-${mode}`,
      appearance,
      size,
      persist: false,
      mode,
      onModeChange: keep,
      'aria-label': `${appearance} ${size} ${mode}`,
    })))));
}
const entry = `
import React from 'react'; import { hydrateRoot } from 'react-dom/client';
import { ColorModeToggle } from '/generated/index.mjs';
const e = React.createElement;
${ColorModeFixture.toString()}
${SizesFixture.toString()}
const Fixture = document.querySelector('#sizes') ? SizesFixture : ColorModeFixture;
hydrateRoot(document.querySelector('#root'), e(Fixture));
window.ready = true;
`;
const page = (fixture) => pageShell({
  attributes: 'data-muxui-motion="full" data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: `<div id="root">${renderToString(e(fixture))}</div>`,
  entry: '/color-mode-toggle-entry.mjs',
});

// The parts that morph: the disc grows, the mask's circle slides in to bite the crescent, and the rays turn and fade.
// Given `leaving`, a disc transform, it waits frame by frame until the disc has left it and returns that same frame's reading,
// so a slow machine that paints the first moving frame late cannot be read as a disc that never moves.
async function glyph(page, leaving) {
  const reading = await page.waitForFunction((leaving) => {
    const node = document.querySelector('.muxui-color-mode-toggle');
    const style = (part) => getComputedStyle(node.querySelector(`.muxui-color-mode-toggle__${part}`));
    const read = { disc: style('disc').transform, bite: style('bite').transform, rays: `${style('rays').transform} ${style('rays').opacity}`, duration: style('disc').transitionDuration.split(', ')[0],
      animations: node.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length };
    return (leaving === undefined || read.disc !== leaving) && read;
  }, leaving, { timeout: 5_000 });
  return reading.jsonValue();
}

async function settled(page) {
  await page.waitForFunction(() => document.querySelector('.muxui-color-mode-toggle').getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running'));
}

async function nextFrame(page) {
  await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
}

async function open(browser, server, path, options = {}) {
  const tab = await browser.newPage({ reducedMotion: 'no-preference', ...options });
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  await tab.goto(`${server.url}${path}`, { waitUntil: 'load' });
  await tab.waitForFunction(() => window.ready);
  await awaitFontsAndFrames(tab);
  return { tab, errors };
}

/** The pixels of an element's screenshot that differ from its corner, which is the page behind it. */
async function inkOf(tab, locator) {
  const png = (await locator.screenshot()).toString('base64');
  return tab.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let ink = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (Math.abs(pixels[index] - pixels[0]) + Math.abs(pixels[index + 1] - pixels[1]) + Math.abs(pixels[index + 2] - pixels[2]) > 96) ink += 1;
    }
    return ink;
  }, png);
}

// The motion test runs in Chromium only, so it is skipped where MUXUI_BROWSER_ENGINES leaves Chromium out; the drawing test runs in every engine named.
const chromiumSkip = !browserEngines().includes('chromium') && 'runs in Chromium only, which MUXUI_BROWSER_ENGINES leaves out';

test('ColorModeToggle preserves full glyph motion and snaps system, self and ancestor reduced motion during changes', { timeout: 30_000, skip: chromiumSkip }, async () => {
  const server = await startServer({ entries: ['generated/index.mjs'], pages: { '/color-mode-toggle.html': page(ColorModeFixture) }, modules: { '/color-mode-toggle-entry.mjs': entry } });
  let browser;
  try {
    browser = await launchBrowser();
    const { tab, errors } = await open(browser, server, '/color-mode-toggle.html');
    const toggle = tab.getByRole('switch', { name: 'Color mode', exact: true });
    await toggle.focus();
    await settled(tab);
    const light = await glyph(tab);
    assert.equal(light.duration, '0.4s');
    await toggle.press('Space');
    // A disc that never moves times out here and falls back to a plain reading, which the next line rejects.
    const moving = await glyph(tab, light.disc).catch(() => glyph(tab));
    assert.notEqual(moving.disc, light.disc, 'the disc leaves the sun');
    assert.ok(moving.animations > 0, 'the native glyph transition runs');
    await settled(tab);
    const dark = await glyph(tab);
    assert.notEqual(moving.disc, dark.disc, 'the disc scales before reaching the moon');
    assert.notEqual(moving.bite, dark.bite, 'the crescent\'s bite slides in');
    assert.notEqual(light.rays, dark.rays, 'the rays turn and fade');
    assert.equal(await toggle.isChecked(), true);

    for (const scope of ['system', 'self', 'ancestor', 'outer-reduced-inner-full']) {
      await toggle.press('Space');
      await settled(tab);
      assert.equal((await glyph(tab)).disc, light.disc);

      const reduce = async () => {
        if (scope === 'system') await tab.emulateMedia({ reducedMotion: 'reduce' });
        else await tab.evaluate((scope) => {
          const target = scope === 'self' ? document.querySelector('.muxui-color-mode-toggle') : document.querySelector('#outer');
          target.setAttribute('data-muxui-motion', 'reduced');
          if (scope === 'outer-reduced-inner-full') document.querySelector('#inner').setAttribute('data-muxui-motion', 'full');
        }, scope);
      };
      const restore = async () => {
        await tab.emulateMedia({ reducedMotion: 'no-preference' });
        await tab.evaluate(() => {
          for (const selector of ['.muxui-color-mode-toggle', '#outer', '#inner']) document.querySelector(selector).removeAttribute('data-muxui-motion');
        });
      };

      await reduce();
      await toggle.press('Space');
      await nextFrame(tab);
      assert.deepEqual(await glyph(tab), { ...dark, duration: '0s' }, `${scope}: the glyph reaches the moon without interpolation`);
      assert.equal(await toggle.isChecked(), true);
      assert.equal(await toggle.evaluate((node) => node === document.activeElement), true);

      await restore();
      assert.equal((await glyph(tab)).duration, '0.4s');
      await toggle.press('Space');
      await nextFrame(tab);
      assert.ok((await glyph(tab)).animations > 0, `${scope}: restoring full motion restores interpolation`);
      await reduce();
      await nextFrame(tab);
      assert.deepEqual(await glyph(tab), { ...light, duration: '0s' }, `${scope}: an in-flight transition settles immediately when reduced motion is requested`);
      assert.equal(await toggle.isChecked(), false);
      await restore();
      await toggle.press('Space');
      await settled(tab);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

for (const engine of browserEngines()) {
  test(`ColorModeToggle draws its icon at IconButton's sizes in both appearances, and keeps it visible in forced colours, in ${engine}`, { timeout: 60_000 }, async () => {
    const server = await startServer({ entries: ['generated/index.mjs'], pages: { '/sizes.html': page(SizesFixture) }, modules: { '/color-mode-toggle-entry.mjs': entry } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // Control boxes 24, 32, 36 and 40 px, the same as IconButton's, and icons of 16, 16, 20 and 20 px.
      const expected = { xs: { box: 24, icon: 16 }, sm: { box: 32, icon: 16 }, md: { box: 36, icon: 20 }, lg: { box: 40, icon: 20 } };
      // Playwright emulates forced colours in Chromium only.
      for (const forcedColors of engine === 'chromium' ? ['none', 'active'] : ['none']) {
        const { tab, errors } = await open(browser, server, '/sizes.html', { forcedColors });
        for (const appearance of ['animated', 'icon']) {
          for (const size of ['xs', 'sm', 'md', 'lg']) {
            for (const mode of ['light', 'dark']) {
              const name = `${appearance} ${size} ${mode}`;
              const toggle = tab.locator(`label:has(input[aria-label="${name}"])`);
              const drawn = await toggle.evaluate((node) => {
                const box = node.getBoundingClientRect();
                const icon = node.querySelector('svg').getBoundingClientRect();
                return { width: box.width, height: box.height, icon: [icon.width, icon.height], centred: Math.abs((icon.left + icon.width / 2) - (box.left + box.width / 2)) < 0.5 };
              });
              assert.deepEqual(drawn, { width: expected[size].box, height: expected[size].box, icon: [expected[size].icon, expected[size].icon], centred: true }, `${name} (${forcedColors})`);
              assert.ok(await inkOf(tab, toggle) > expected[size].icon, `${name} draws its icon (forced colours ${forcedColors})`);
            }
          }
        }
        // The sun has rays and the moon a crescent, so the two shapes differ in ink.
        const animatedSun = await inkOf(tab, tab.locator('label:has(input[aria-label="animated md light"])'));
        const animatedMoon = await inkOf(tab, tab.locator('label:has(input[aria-label="animated md dark"])'));
        assert.notEqual(animatedSun, animatedMoon, `the sun and the moon are different shapes (forced colours ${forcedColors})`);
        // Keyboard focus sits on the hidden input, and the label shows a ring it does not have at rest.
        for (const appearance of ['animated', 'icon']) {
          const toggle = tab.locator(`label:has(input[aria-label="${appearance} md light"])`);
          const ring = () => toggle.evaluate((node) => { const style = getComputedStyle(node); return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} | ${style.boxShadow}`; });
          const rest = await ring();
          // A key press first, so React Aria reads the focus as keyboard focus.
          await tab.keyboard.press('Shift');
          await toggle.locator('input').focus();
          await tab.waitForFunction((label) => document.querySelector(`input[aria-label="${label}"]`).closest('label').hasAttribute('data-muxui-state-focus-visible'), `${appearance} md light`);
          assert.notEqual(await ring(), rest, `${appearance} shows a focus ring (forced colours ${forcedColors})`);
        }
        assert.deepEqual(errors, []);
        await tab.close();
      }
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
