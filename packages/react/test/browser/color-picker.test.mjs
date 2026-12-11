import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// ColorArea, ColorWheel and ColorPicker under a real pointer. One server serves the three fixture entries, each on its own page.
const entries = {
  area: '/packages/react/test/fixtures/color-area-browser-entry.mjs',
  wheel: '/packages/react/test/fixtures/color-wheel-browser-entry.mjs',
  picker: '/packages/react/test/fixtures/color-picker-browser-entry.mjs',
};
const pages = {
  '/color-area.html': () => pageShell({
    head: '<style>body { margin: 0; } .muxui-color-area { width: 200px; height: 200px; }</style>',
    body: '<div id="root"></div>',
    entry: entries.area,
  }),
  '/color-wheel.html': () => pageShell({
    head: '<style>body { margin: 0; padding: 16px; }</style>',
    body: '<div id="root"></div>',
    entry: entries.wheel,
  }),
  '/color-picker.html': () => pageShell({
    head: '<style>body { margin: 0; padding: 16px; } .muxui-color-area { width: 200px; height: 200px; } .muxui-color-slider { width: 240px; } .muxui-color-slider__track { height: 24px; }</style>',
    body: '<div id="root"></div>',
    entry: entries.picker,
  }),
};

let server;
let browser;
before(async () => {
  server = await startServer({ root: 'repository', entries: Object.values(entries).map((entry) => entry.slice(1)), pages });
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('real browser maps pointer x to saturation and y to brightness without losing the hue at black', { timeout: 90_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.url}/color-area.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.muxuiColorAreaReady === 'true');
    await awaitFontsAndFrames(page);
    const box = await page.locator('.muxui-color-area').boundingBox();
    const inputs = page.locator('.muxui-color-area input[type="range"]');
    const last = () => page.evaluate(() => globalThis.__muxuiColorAreaChanges.at(-1));
    const channels = () => inputs.evaluateAll((nodes) => nodes.map((node) => Number(node.value)));
    const drag = async (x, y) => { await page.mouse.move(box.x + x * box.width, box.y + y * box.height); };

    // Pressing inside the area and dragging past an edge clamps to that edge.
    await drag(0.5, 0.5);
    await page.mouse.down();
    await drag(-0.2, -0.2);
    assert.equal(await last(), 'rgba(255, 255, 255, 1)', 'top left is no saturation at full brightness');
    assert.deepEqual(await channels(), [0, 100]);
    await drag(1.2, -0.2);
    assert.equal(await last(), 'rgba(0, 128, 255, 1)', 'top right is full saturation at full brightness, in the hue of #336699');
    await drag(1.2, 1.2);
    assert.equal(await last(), 'rgba(0, 0, 0, 1)', 'the bottom edge is black');
    assert.deepEqual(await channels(), [100, 0]);
    await drag(1.2, -0.2);
    assert.equal(await last(), 'rgba(0, 128, 255, 1)', 'the hue survives a pass through black');
    assert.deepEqual(await channels(), [100, 100]);
    await page.mouse.up();
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await page.close();
  }
});

test('real browser drags a hex gray wheel through hues without snapping back or leaving rgb', { timeout: 90_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.url}/color-wheel.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.muxuiColorWheelReady === 'true');
    await awaitFontsAndFrames(page);
    const gray = 'rgba(128, 128, 128, 1)';
    for (const [name, label] of [['wheel', 'Wheel'], ['picker', 'Picker wheel']]) {
      const track = page.locator(`.muxui-color-wheel:has(input[aria-label="${label}"]) .muxui-color-wheel__track`);
      const box = await track.boundingBox();
      const hue = () => page.locator(`input[aria-label="${label}"]`).inputValue();
      const last = () => page.evaluate((key) => globalThis.__muxuiColorWheelChanges[key].at(-1), name);
      // The wheel's 0 degrees is 3 o'clock and hues grow clockwise; the ring sits at 80px of the 96px outer radius.
      const drag = async (degrees) => {
        const radians = degrees * Math.PI / 180;
        await page.mouse.move(box.x + 96 + 80 * Math.cos(radians), box.y + 96 + 80 * Math.sin(radians));
      };
      await drag(90);
      await page.mouse.down();
      assert.equal(await hue(), '90', `${name} follows the press`);
      for (const degrees of [180, 270, 45]) {
        await drag(degrees);
        assert.equal(await hue(), String(degrees), `${name} follows the drag to ${degrees}`);
        assert.equal(await last(), gray, `${name} reports the rgb gray`);
      }
      await page.mouse.up();
      assert.equal(await hue(), '45', `${name} keeps the hue after release`);
    }
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await page.close();
  }
});

test('real browser drags a hue slider off black in a hex picker, then the area edits in that hue', { timeout: 90_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 400, height: 500 } });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.url}/color-picker.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.muxuiColorPickerReady === 'true');
    await awaitFontsAndFrames(page);
    const last = () => page.evaluate(() => globalThis.__muxuiColorPickerChanges.at(-1));
    const hue = () => page.locator('.muxui-color-slider input[type="range"]').inputValue();

    // Black has no hue in hex, yet the thumb follows the pointer and the picker still reports rgba().
    const track = await page.locator('.muxui-color-slider__track').boundingBox();
    await page.mouse.move(track.x + 0.5 * track.width, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + 0.25 * track.width, track.y + track.height / 2);
    const dragged = Number(await hue());
    assert.ok(Math.abs(dragged - 90) <= 3, `the thumb follows the drag to about 90, not ${dragged}`);
    assert.equal(await last(), 'rgba(0, 0, 0, 1)');
    await page.mouse.up();
    assert.equal(Number(await hue()), dragged, 'the thumb stays after release');

    // Full saturation and brightness in the slider's hue.
    const area = await page.locator('.muxui-color-area').boundingBox();
    await page.mouse.move(area.x + 0.5 * area.width, area.y + 0.5 * area.height);
    await page.mouse.down();
    await page.mouse.move(area.x + 1.2 * area.width, area.y - 0.2 * area.height);
    await page.mouse.up();
    const [red, green, blue] = (await last()).match(/\d+/gu).map(Number);
    assert.equal(Math.max(red, green, blue), 255);
    const areaHue = await page.evaluate(([r, g, b]) => {
      const max = Math.max(r, g, b);
      const delta = max - Math.min(r, g, b);
      const sector = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
      return (sector * 60 + 360) % 360;
    }, [red, green, blue]);
    assert.ok(Math.abs(areaHue - dragged) <= 2, `the area edits in the hue ${dragged}, not ${areaHue} (${await last()})`);
    assert.equal(Number(await hue()), dragged, 'the slider keeps its hue');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await page.close();
  }
});
