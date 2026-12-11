import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { Slider } from '../../src/collections.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Layout only, so the page is server-rendered and never hydrates. A vertical Slider's thumb at the maximum sits half a
// thumb above its track, so the header above needs enough room that the thumb never covers the label or the value.
const values = { min: 0, mid: 50, max: 100 };

function documentHtml() {
  const h = React.createElement;
  const body = renderToString(h('main', null,
    ...Object.entries(values).map(([id, value]) => h(Slider, { key: id, id, label: 'Volume', value, orientation: 'vertical' })),
    h('div', { id: 'horizontal-column' }, h(Slider, { id: 'horizontal', label: 'Volume', value: 50 }))));
  return pageShell({
    attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
    head: '<link rel="stylesheet" href="/generated/styles.css"><style>main { display: flex; gap: 32px; align-items: start; } #horizontal-column { inline-size: 260px; }</style>',
    bodyAttributes: 'style="margin: 16px"',
    body,
  });
}

function measure(page, id) {
  return page.locator(`#${id}`).evaluate((slider) => {
    const box = (selector) => {
      const rect = slider.querySelector(selector).getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    };
    return {
      label: box('.muxui-field-label'),
      output: box('.muxui-slider__output'),
      header: box('.muxui-slider__header'),
      control: box('.muxui-slider__control'),
      thumb: box('.muxui-slider__thumb'),
      gap: parseFloat(getComputedStyle(slider).rowGap),
      headerMarginBottom: getComputedStyle(slider.querySelector('.muxui-slider__header')).marginBottom,
    };
  });
}

// The distance between two boxes: positive when apart, negative when they overlap on both axes.
function clearance(a, b) {
  return Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
}

for (const engine of browserEngines()) {
  test(`a vertical Slider's thumb clears its label and value in ${engine}`, { timeout: 90_000 }, async () => {
    const { url, close } = await startServer({ entries: ['src/collections.mjs'], pages: { '/slider-layout.html': documentHtml } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      await page.goto(`${url}/slider-layout.html`, { waitUntil: 'load' });
      await page.locator('#max .muxui-slider__thumb').waitFor();
      await awaitFontsAndFrames(page);

      // Under data-muxui-responsive the gaps are fluid and narrowest on a narrow viewport, so measure there too.
      for (const [width, responsive] of [[900, false], [320, true]]) {
        await page.setViewportSize({ width, height: 600 });
        await page.evaluate((responsive) => document.documentElement.toggleAttribute('data-muxui-responsive', responsive), responsive);
        for (const scheme of ['light', 'dark']) {
          for (const density of ['comfortable', 'compact']) {
            await page.evaluate(([scheme, density]) => {
              document.documentElement.setAttribute('data-muxui-color-scheme', scheme);
              document.documentElement.setAttribute('data-muxui-density', density);
            }, [scheme, density]);
            await awaitFontsAndFrames(page);
            const context = `${width}px${responsive ? ' responsive' : ''}/${scheme}/${density}`;

            for (const id of Object.keys(values)) {
              const { label, output, thumb } = await measure(page, id);
              for (const [name, box] of [['label', label], ['value', output]]) {
                const gap = clearance(thumb, box);
                assert.ok(gap >= 1, `${context}/${id}: the thumb is ${gap.toFixed(2)}px from the ${name}, needs at least 1px`);
              }
            }

            // The horizontal header sits on the track with only the Slider's own gap, less the header's 1px nudge down.
            const horizontal = await measure(page, 'horizontal');
            assert.equal(horizontal.headerMarginBottom, '0px', `${context}: the horizontal header has no bottom margin`);
            const distance = horizontal.control.top - horizontal.header.bottom;
            assert.ok(Math.abs(distance - (horizontal.gap - 1)) < 0.05, `${context}: the horizontal header is ${distance}px above the track, expected ${horizontal.gap - 1}px`);
          }
        }
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
}
