import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Cross-engine proof that a CheckboxField's or RadioField's description starts where its label text starts, beside the
// indicator, at every size. At 1x every engine draws the indicators' 1.5px borders 1px wide.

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

for (const engine of browserEngines()) {
  test(`CheckboxField and RadioField descriptions start under their label text in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 640, height: 800 } });
      await tab.goto(`${server.url}/choice-field-description-alignment.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => window.__ready === true && document.querySelectorAll('[data-case]').length === 6);
      await awaitFontsAndFrames(tab);
      const starts = await tab.evaluate(() => {
        // Where the text itself starts, not its box.
        const textLeft = (node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects()[0].left;
        };
        return [...document.querySelectorAll('[data-case]')].map((field) => [
          field.dataset.case,
          textLeft(field.querySelector('.label')),
          textLeft(field.querySelector('[class$="-field__description"]')),
        ]);
      });
      assert.equal(starts.length, 6);
      for (const [name, label, description] of starts) {
        assert.ok(Math.abs(label - description) <= 0.5, `${name}: label text starts at ${label}px, description at ${description}px`);
      }
    } finally {
      await browser.close();
    }
  });
}
