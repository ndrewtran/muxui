import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { browserEngines, launchBrowser, packageRoot } from './harness.mjs';

// Every Mux UI surface that covers other content paints semantic.surface.raised-opaque, the opaque colour raised paints on
// the page colour, as its background colour: in the default theme and in presets, in both schemes, so nothing under it
// shows. In dark, Dialog, Toast and the Select, ComboBox, ListBox and Virtualizer lists paint the canvas surface instead, as
// they always have. A surface that layers another translucent surface over it keeps that layer as an image over the colour.
// Each panel is the component's own class markup over striped content, read where it sits.
const canvasInDark = { dark: '--muxui-semantic-surface-canvas' };
const panels = [
  { name: 'Dialog', markup: '<div class="muxui-dialog" style="position: static; transform: none">Dialog</div>', ...canvasInDark },
  { name: 'Popover with a color scheme', markup: '<div class="muxui-popover__positioner" data-muxui-color-scheme="%scheme%"><div class="muxui-popover">Popover</div></div>', part: '.muxui-popover' },
  // A toast lays its variant's status tint over the colour.
  { name: 'Toast', markup: '<div class="muxui-toast">Toast</div>', ...canvasInDark, layered: true },
  { name: 'Select popup', markup: '<div class="muxui-select__popup">Select</div>', ...canvasInDark },
  { name: 'ComboBox popover', markup: '<div class="muxui-combo-box__popover">ComboBox</div>', ...canvasInDark },
  { name: 'Autocomplete list', markup: '<div class="muxui-autocomplete__popover"><div class="muxui-autocomplete__list">Autocomplete</div></div>', part: '.muxui-autocomplete__list' },
  { name: 'Menu', markup: '<div class="muxui-menu">Menu</div>' },
  { name: 'ListBox', markup: '<div class="muxui-list-box">ListBox</div>', ...canvasInDark },
  { name: 'Virtualizer', markup: '<div class="muxui-virtualizer">Virtualizer</div>', ...canvasInDark },
  { name: 'MultiSelect popup', markup: '<div class="muxui-multi-select__popup">MultiSelect</div>' },
  { name: 'TagSelect popup', markup: '<div class="muxui-tag-select__popup">TagSelect</div>' },
  { name: 'TextEditor colour popover', markup: '<div class="muxui-text-editor__color-popover">Colour</div>' },
  { name: 'DatePicker popover', markup: '<div class="muxui-date-popover">Date</div>' },
  { name: 'Lightbox popup', markup: '<div class="muxui-lightbox__popup" style="position: static; transform: none; width: 12rem; height: 3rem">Lightbox</div>' },
  { name: 'DataDiff table', markup: '<div class="muxui-data-diff">DataDiff</div>' },
  { name: 'DataDiff pinned header cell', markup: '<table class="muxui-data-diff"><thead class="muxui-data-diff__head"><tr><th class="muxui-data-diff__selection">All</th></tr></thead></table>', part: '.muxui-data-diff__selection', layered: true },
  { name: 'DataDiff pinned row cell', markup: '<table class="muxui-data-diff"><tbody><tr class="muxui-data-diff__row"><td class="muxui-data-diff__selection">Row</td></tr></tbody></table>', part: '.muxui-data-diff__selection', layered: true },
  { name: 'PromptComposer', markup: '<form class="muxui-prompt-composer">Prompt</form>' },
  { name: 'PromptComposer disabled', markup: '<form class="muxui-prompt-composer" data-muxui-state-disabled>Prompt</form>', layered: true },
  { name: 'PromptComposer suggestions', markup: '<div class="muxui-prompt-composer" style="position: relative; margin-block-start: 5rem"><div class="muxui-prompt-composer__suggestions">Suggestion</div></div>', part: '.muxui-prompt-composer__suggestions' },
];
const themes = [['default', null], ['standard', 'standard-lagoon'], ['monochrome', 'monochrome-sienna']];
const schemes = ['light', 'dark'];

const stylesheet = await readFile(resolve(packageRoot, 'generated/styles.css'), 'utf8');
const presets = await readFile(resolve(packageRoot, 'generated/themes.css'), 'utf8');
const stripes = 'repeating-linear-gradient(45deg, #000 0 6px, #fff 6px 12px, #e5004f 12px 18px)';
const cases = themes.flatMap(([theme, preset]) => schemes.flatMap((scheme) => panels.map((panel, index) => ({
  id: `${theme}-${scheme}-${index}`,
  label: `${theme} ${scheme}: ${panel.name}`,
  part: panel.part ?? '[data-panel] > *',
  token: panel[scheme] ?? '--muxui-semantic-surface-raised-opaque',
  layered: panel.layered ?? false,
  markup: `<section data-muxui-color-scheme="${scheme}"${preset ? ` data-muxui-theme="${preset}"` : ''} style="padding: 16px; background: ${stripes}"><div data-panel id="${theme}-${scheme}-${index}">${panel.markup.replaceAll('%scheme%', scheme)}</div></section>`,
}))));
const page = `<!doctype html><html><head><meta charset="utf-8"><style>${stylesheet}</style><style>${presets}</style></head><body>${cases.map(({ markup }) => markup).join('')}</body></html>`;

/** Runs in the page: each panel's background colour and image, the token resolved where the panel sits, and both as 8-bit RGBA. */
function paints(cases) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  return cases.map(({ id, part, token: name }) => {
    const panel = document.getElementById(id).querySelector(part);
    const probe = document.createElement('span');
    probe.style.backgroundColor = `var(${name})`;
    panel.parentElement.append(probe);
    const token = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const style = getComputedStyle(panel);
    return { color: style.backgroundColor, image: style.backgroundImage, token, rgba: rgba(style.backgroundColor) };
  });
}

for (const engine of browserEngines()) {
  test(`every surface that covers content paints the opaque raised token as its colour, in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      await tab.setContent(page);
      const read = await tab.evaluate(paints, cases.map(({ id, part, token }) => ({ id, part, token })));
      const failures = cases.flatMap(({ label, token: name, layered }, index) => {
        const { color, image, token, rgba } = read[index];
        return [
          ...(color === token ? [] : [`${label}: ${color}, not ${name} ${token}`]),
          ...(rgba[3] === 255 ? [] : [`${label}: alpha ${rgba[3]}`]),
          // Only a surface that layers hover, subtle, a change or a status tint over the colour keeps an image: one one-colour gradient.
          ...((layered ? /^linear-gradient\(/u.test(image) && !image.includes('), linear-gradient(') : image === 'none') ? [] : [`${label}: image ${image}`]),
        ];
      });
      assert.equal(cases.filter(({ token }) => token === '--muxui-semantic-surface-raised-opaque').length, themes.length * (panels.length * 2 - 6));
      assert.deepEqual(failures, []);
      // The striped page differs from every theme's raised-opaque, so each reading is the panel's own paint.
      assert.ok(new Set(read.map(({ token }) => token)).size >= themes.length * schemes.length, 'each theme and scheme has its own raised-opaque');
    } finally {
      await browser.close();
    }
  });
}

// Forced colours replace an author colour with Canvas but keep its alpha, so an opaque token keeps every panel opaque.
// Chromium alone emulates forced colours; a Firefox or WebKit run skips it.
test('in forced colours every surface that covers content paints an opaque Canvas, in Chromium', { timeout: 60_000, skip: !browserEngines().includes('chromium') }, async () => {
  const browser = await launchBrowser();
  try {
    const tab = await browser.newPage();
    await tab.emulateMedia({ forcedColors: 'active' });
    await tab.setContent(page);
    const read = await tab.evaluate(paints, cases.map(({ id, part, token }) => ({ id, part, token })));
    const canvas = await tab.evaluate(() => {
      const probe = Object.assign(document.createElement('span'), { style: 'background-color: Canvas; forced-color-adjust: none' });
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    const failures = cases.flatMap(({ label }, index) => (read[index].rgba[3] === 255 && read[index].color === canvas ? [] : [`${label}: ${read[index].color}, not an opaque ${canvas}`]));
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
});
