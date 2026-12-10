import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Slider } from '../../src/collections.mjs';
import { MUXUI_THEME_PRESETS } from '../../generated/themes.mjs';
import { contrastRatio } from '../support/contrast.mjs';
import { browserEngines, launchBrowser, packageRoot } from './harness.mjs';

// A Slider's value is text, so under a colour scheme it reaches 4.5:1 (WCAG 1.4.3) in both schemes of the default theme and
// of every preset, on the opaque page colours and on each container surface over them. The translucent surfaces tint the
// page colour they sit on, so each is measured over both.
const bases = ['canvas', 'background'];
const surfaces = [null, 'raised', 'raised-opaque', 'faint', 'subtle'];
const themes = [null, ...MUXUI_THEME_PRESETS.map(({ id }) => id)];

const [styles, themeStyles] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));

function documentHtml() {
  const h = React.createElement;
  const slider = renderToString(h(Slider, { label: 'Volume', defaultValue: 40 }));
  const scopes = themes.flatMap((theme) => ['light', 'dark'].map((scheme) => {
    const label = `${theme ?? 'default'} ${scheme}`;
    const cells = bases.flatMap((base) => surfaces.map((surface) => {
      const inner = `<div data-label="${label} ${surface ?? 'bare'} on ${base}" style="padding:8px;width:240px;${surface ? `background:var(--muxui-semantic-surface-${surface})` : ''}">${slider}</div>`;
      return `<div style="padding:8px;background:var(--muxui-semantic-surface-${base})">${inner}</div>`;
    }));
    return `<div data-muxui-color-scheme="${scheme}"${theme ? ` data-muxui-theme="${theme}"` : ''}>${cells.join('')}</div>`;
  }));
  return `<!doctype html><html><head><meta charset="utf-8"><style>${styles}</style><style>${themeStyles}</style></head><body style="margin:0">${scopes.join('')}</body></html>`;
}

// Runs in the page: each value's colour and the ground under it, from the root down, composited through a canvas so every
// engine resolves colour functions the same way.
function values() {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const paint = (layers) => {
    context.globalAlpha = 1;
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1, 1);
    for (const { color, opacity = 1 } of layers) {
      context.globalAlpha = opacity;
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  return [...document.querySelectorAll('.muxui-slider__output')].map((output) => {
    const ground = [];
    for (let node = output; node; node = node.parentElement) ground.unshift({ color: getComputedStyle(node).backgroundColor });
    const style = getComputedStyle(output);
    return { label: output.closest('[data-label]').dataset.label, text: output.textContent, ground: paint(ground), ink: paint([...ground, { color: style.color, opacity: Number(style.opacity) }]) };
  });
}

for (const engine of browserEngines()) {
  test(`a Slider's value reaches 4.5:1 on every surface in every preset and scheme in ${engine}`, { timeout: 60_000 }, async (t) => {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
      await page.setContent(documentHtml());
      const rows = await page.evaluate(values);
      assert.equal(rows.length, themes.length * 2 * bases.length * surfaces.length, 'every cell draws a Slider');
      assert.ok(rows.every(({ text }) => text === '40'), 'every Slider shows its value');
      const ratios = rows.map(({ label, ink, ground }) => ({ label, ratio: contrastRatio(ink, ground) })).sort((a, b) => a.ratio - b.ratio);
      t.diagnostic(`lowest: ${ratios.slice(0, 3).map(({ label, ratio }) => `${label} ${ratio.toFixed(2)}:1`).join('; ')}`);
      assert.deepEqual(ratios.filter(({ ratio }) => ratio < 4.5).map(({ label, ratio }) => `${label}: ${ratio.toFixed(2)}:1`), []);
    } finally {
      await browser.close();
    }
  });
}
