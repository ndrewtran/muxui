import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Cross-engine proof that a CheckboxField's or RadioField's indicator is exactly its size, border included, that its label
// text starts 8px after it, and that its description starts exactly under the label, at every size and at 1x and 2x.
// WebKit at 2x draws the 1.5px border at its full width, which once left the description 1px left of the label. The
// keyboard focus ring around the indicator stays at least 4px clear of the label.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { RadioGroup } from '/src/collections.mjs';
import { CheckboxField } from '/src/supplemental/checkbox-field.ts';
import { RadioField } from '/src/supplemental/radio-field.ts';

const h = React.createElement;
const sizes = ['sm', 'md', 'lg'];
createRoot(document.getElementById('root')).render(h('main', null,
  sizes.map((size) => h(CheckboxField.Root, { key: size, size, 'data-case': 'checkbox-' + size },
    h(CheckboxField.Button, null, h(CheckboxField.Indicator), h('span', { className: 'label' }, 'Email me')),
    h(CheckboxField.Description, null, 'Weekly, at most'))),
  h(RadioGroup, { label: 'Plan', 'aria-label': 'Plan' },
    sizes.map((size) => h(RadioField.Root, { key: size, value: size, size, 'data-case': 'radio-' + size },
      h(RadioField.Button, null, h(RadioField.Indicator, null, h(RadioField.Dot)), h('span', { className: 'label' }, 'Monthly')),
      h(RadioField.Description, null, 'Billed each month')))),
));
window.__ready = true;
`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/collections.mjs', 'src/supplemental/checkbox-field.ts', 'src/supplemental/radio-field.ts'],
    pages: {
      '/choice-field-description-alignment.html': () => pageShell({
        attributes: 'lang="en"',
        head: '<link rel="stylesheet" href="/generated/styles.css"><link rel="stylesheet" href="/generated/themes.css"><style>body { margin: 24px; }</style>',
        body: '<div id="root"></div>',
        entry: '/choice-field-description-alignment-entry.mjs',
      }),
    },
    modules: { '/choice-field-description-alignment-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

const indicatorSizes = { sm: 16, md: 20, lg: 20 };
const labelGap = 8;

for (const engine of browserEngines()) {
  test(`CheckboxField and RadioField descriptions start under their label text in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      for (const deviceScaleFactor of [1, 2]) {
        const tab = await browser.newPage({ viewport: { width: 640, height: 800 }, deviceScaleFactor });
        await tab.goto(`${server.url}/choice-field-description-alignment.html`, { waitUntil: 'load' });
        await tab.waitForFunction(() => window.__ready === true && document.querySelectorAll('[data-case]').length === 6);
        await awaitFontsAndFrames(tab);
        const cases = await tab.evaluate(() => {
          // Where the text itself starts, not its box.
          const textLeft = (node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getClientRects()[0].left;
          };
          return [...document.querySelectorAll('[data-case]')].map((field) => {
            const indicator = field.querySelector('[class$="-field__indicator"]').getBoundingClientRect();
            return {
              name: field.dataset.case,
              width: indicator.width,
              height: indicator.height,
              right: indicator.right,
              label: textLeft(field.querySelector('.label')),
              description: textLeft(field.querySelector('[class$="-field__description"]')),
            };
          });
        });
        assert.equal(cases.length, 6);
        for (const { name, width, height, right, label, description } of cases) {
          const at = `${name} at ${deviceScaleFactor}x`;
          const size = indicatorSizes[name.split('-')[1]];
          assert.equal(width, size, `${at}: indicator is ${width}px wide`);
          assert.equal(height, size, `${at}: indicator is ${height}px tall`);
          assert.equal(label - right, labelGap, `${at}: label text starts ${label - right}px after the indicator`);
          assert.equal(description, label, `${at}: label text starts at ${label}px, description at ${description}px`);
        }

        // Tab twice reaches the md checkbox; its ring is the widest box-shadow spread around the indicator.
        await tab.keyboard.press('Tab');
        await tab.keyboard.press('Tab');
        await tab.waitForSelector('[data-case="checkbox-md"] [data-muxui-state-focus-visible]');
        const clearance = await tab.evaluate(async () => {
          const field = document.querySelector('[data-case="checkbox-md"]');
          const indicator = field.querySelector('.muxui-checkbox-field__indicator');
          // The ring transitions in from no spread.
          await Promise.all(indicator.getAnimations().map((animation) => animation.finished));
          const lengths = [...getComputedStyle(indicator).boxShadow.matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]));
          // No shadow gives NaN, which fails the assertion below.
          const spread = Math.max(...lengths.filter((_, index) => index % 4 === 3)) || Number.NaN;
          const range = document.createRange();
          range.selectNodeContents(field.querySelector('.label'));
          return range.getClientRects()[0].left - (indicator.getBoundingClientRect().right + spread);
        });
        assert.ok(clearance >= 4, `checkbox-md at ${deviceScaleFactor}x: the focus ring ends ${clearance}px before the label`);
        await tab.close();
      }
    } finally {
      await browser.close();
    }
  });
}
