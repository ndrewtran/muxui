import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { MUXUI_THEME_ACTION_BACKGROUNDS, MUXUI_THEME_PRESETS } from '../../generated/themes.mjs';
import { contrastRatio } from '../support/contrast.mjs';
import { browserEngines, launchBrowser, packageRoot } from './harness.mjs';

// An initials Avatar takes the surrounding text colour and fills its disc with that colour at 5%, so the disc shows on every
// surface, subtle included, and its initials reach 4.5:1 on the composited disc: on the page surfaces under default text, and on
// the strong surface under its on-strong text, as an unscoped Popover draws. Checked in both schemes of the default theme and of
// every theme preset, in standard and more contrast, at one size, since size never changes colour. Each scope sits inside a page of the other scheme, so its
// colours are its own scope's, not the page's, and paints its own page colour, which the translucent surfaces tint.
const [stylesheet, themes] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));
// Every preset the package ships, each inside another preset whose action colours differ in both schemes, so a preset whose
// stylesheet rule goes missing still has its scopes here and shows the other preset's palette there, not the default's.
const presets = MUXUI_THEME_PRESETS.map(({ id }) => id);
const actions = (preset) => Object.values(MUXUI_THEME_ACTION_BACKGROUNDS[preset]);
const around = (preset) => presets.find((other) => actions(other).every((color, index) => color !== actions(preset)[index]));
// Each surface with the text role drawn on it.
const surfaces = { background: 'default', canvas: 'default', subtle: 'default', raised: 'default', strong: 'on-strong' };
const tintWeight = 0.05;

const avatars = '<span class="muxui-avatar"><span class="muxui-avatar__fallback">AB</span></span>';
const scopes = (scheme) => [null, ...presets].flatMap((preset) => ['standard', 'more'].map((contrast) => {
  const name = `${preset ?? 'default'} ${scheme} ${contrast}`;
  const theme = preset ? ` data-muxui-theme="${preset}"` : '';
  const cells = Object.entries(surfaces).map(([surface, text]) => `<div data-surface="${surface}" style="display:flex;gap:8px;padding:8px;background:var(--muxui-semantic-surface-${surface});color:var(--muxui-semantic-content-${text})">${avatars}</div>`).join('');
  const section = `<section data-scope="${name}"${theme} data-muxui-color-scheme="${scheme}" data-muxui-contrast="${contrast}" style="background:var(--muxui-semantic-surface-background)">${cells}</section>`;
  return { name, preset, markup: preset ? `<div data-muxui-theme="${around(preset)}">${section}</div>` : section };
}));
const documentFor = (scheme) => `<!doctype html><html data-muxui-color-scheme="${scheme === 'light' ? 'dark' : 'light'}"><head><meta charset="utf-8"><style>${stylesheet}</style><style>${themes}</style></head>`
  + `<body style="margin:0;background:var(--muxui-semantic-surface-canvas)">${scopes(scheme).map(({ markup }) => markup).join('')}</body></html>`;

/**
 * Runs in the page: each avatar's surface, disc and initials, composited through a canvas so the browser resolves every colour
 * function: the surface is every background from the root down, over white; the disc adds the avatar's fill; the initials add
 * their colour. Also each scope's action background, to prove its preset is in force.
 */
function readAvatars() {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (colors) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1, 1);
    for (const color of colors) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  const scopes = [...document.querySelectorAll('[data-scope]')].map((scope) => ({
    name: scope.dataset.scope,
    action: paint([getComputedStyle(scope).getPropertyValue('--muxui-semantic-action-background')]),
  }));
  const rows = [...document.querySelectorAll('.muxui-avatar')].map((avatar) => {
    const ground = [];
    for (let node = avatar.parentElement; node; node = node.parentElement) ground.unshift(getComputedStyle(node).backgroundColor);
    const { backgroundColor, color } = getComputedStyle(avatar);
    return {
      scope: avatar.closest('[data-scope]').dataset.scope,
      surface: avatar.closest('[data-surface]').dataset.surface,
      ground: paint(ground),
      disc: paint([...ground, backgroundColor]),
      text: paint([...ground, backgroundColor, color]),
    };
  });
  return { scopes, rows };
}

const hex = (value) => {
  const [r, g, b] = [1, 3, 5].map((start) => Number.parseInt(value.slice(start, start + 2), 16));
  return { r, g, b };
};
const same = (left, right) => left.r === right.r && left.g === right.g && left.b === right.b;

// Reads one screenshot pixel; a 1x1 PNG row is a filter byte then RGBA, and every PNG filter leaves the first pixel unchanged.
async function pixelAt(page, x, y) {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const [, r, g, b] = inflateSync(Buffer.concat(chunks));
  return { r, g, b };
}

for (const engine of browserEngines()) {
  test(`An initials Avatar shows on every surface and its initials reach 4.5:1 in every theme, scheme and contrast in ${engine}`, { timeout: 120_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const failures = [];
      // The lowest ratio overall and on each scheme's strong surface.
      const lowest = {};
      const track = (key, ratio, label) => {
        if (!lowest[key] || ratio < lowest[key].ratio) lowest[key] = { ratio, label };
      };
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme));
        const { scopes: read, rows } = await tab.evaluate(readAvatars);
        // Each preset's palette is in force in its scope, so the rows below measure that preset.
        const presetScopes = scopes(scheme).filter(({ preset }) => preset);
        assert.deepEqual(
          read.filter(({ name }) => presetScopes.some((scope) => scope.name === name)).filter(({ name, action }) => !same(action, hex(MUXUI_THEME_ACTION_BACKGROUNDS[presetScopes.find((scope) => scope.name === name).preset][scheme]))).map(({ name }) => name),
          [],
          `${scheme}: each preset scope draws its own palette`,
        );
        assert.equal(rows.length, scopes(scheme).length * Object.keys(surfaces).length);
        for (const row of rows) {
          const label = `${row.scope} on ${row.surface}`;
          const ratio = contrastRatio(row.text, row.disc);
          track('overall', ratio, label);
          if (row.surface === 'strong') track(`${scheme} strong`, ratio, label);
          if (ratio < 4.5) failures.push(`${label}: initials ${ratio.toFixed(2)}:1`);
          if (same(row.disc, row.ground)) failures.push(`${label}: the disc paints the surface colour`);
          // The disc is the text colour at 5% over the surface. Alpha is drawn in 8-bit steps, so allow two channel steps; 10%
          // is several steps away on every surface.
          if (['r', 'g', 'b'].some((channel) => Math.abs(row.disc[channel] - (row.text[channel] * tintWeight + row.ground[channel] * (1 - tintWeight))) > 2)) {
            failures.push(`${label}: the disc is not the text colour at 5%`);
          }
        }
      }
      for (const [key, { ratio, label }] of Object.entries(lowest)) t.diagnostic(`lowest initials contrast, ${key}: ${ratio.toFixed(2)}:1, ${label}`);
      assert.deepEqual(failures, []);
    } finally {
      await browser.close();
    }
  });
}

// Forced colours paint the disc in opaque Canvas over any backdrop, as before the disc was a tint.
for (const engine of browserEngines()) {
  test(`Under forced colours an initials Avatar paints an opaque Canvas disc in ${engine}`, { timeout: 60_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      await tab.emulateMedia({ forcedColors: 'active' });
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(`<!doctype html><html data-muxui-color-scheme="${scheme}"><head><meta charset="utf-8"><style>${stylesheet}</style></head><body style="margin:0">`
          + '<div id="canvas" style="inline-size:8px;block-size:8px;background:Canvas"></div>'
          + '<div style="padding:8px;background:Highlight"><span class="muxui-avatar muxui-avatar--lg"><span class="muxui-avatar__fallback">AB</span></span></div></body></html>');
        const { x, y } = await tab.evaluate(() => {
          const box = document.querySelector('.muxui-avatar').getBoundingClientRect();
          return { x: Math.round(box.left + 4), y: Math.round(box.top + box.height / 2) };
        });
        assert.deepEqual(await pixelAt(tab, x, y), await pixelAt(tab, 4, 4), `${scheme}: the disc is opaque Canvas over a Highlight backdrop`);
        // The initial is CanvasText for that disc, and so is its computed text fill, which contrast checkers such as axe read.
        const initial = await tab.evaluate(() => {
          const probe = document.body.appendChild(document.createElement('span'));
          probe.style.color = 'CanvasText';
          const canvasText = getComputedStyle(probe).color;
          probe.remove();
          const style = getComputedStyle(document.querySelector('.muxui-avatar__fallback'));
          return { color: style.color === canvasText, fill: style.webkitTextFillColor === canvasText };
        });
        assert.deepEqual(initial, { color: true, fill: true }, `${scheme}: the initial and its text fill are CanvasText`);
      }
    } finally {
      await browser.close();
    }
  });
}
