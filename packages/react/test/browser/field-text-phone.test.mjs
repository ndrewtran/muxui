import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Card, NumberField, TextArea, TextField } from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Field text is Text/M, which a data-muxui-responsive scope makes fluid: 14 px on a phone. On a phone-width viewport
// field text keeps 16/24, the smallest size at which iOS does not zoom a focused field, while other Text/M text, a Card
// body here, follows the scale. Without the attribute both stay 16 px. Server-rendered markup; no script runs.

const h = React.createElement;
const fixture = renderToString(h('main', null,
  h(TextField, { id: 'text-input', label: 'Name', defaultValue: 'Ada' }),
  h(NumberField, { label: 'Count', defaultValue: 2 }),
  h(TextArea.Root, { defaultValue: 'Notes' }, h(TextArea.Label, null, 'Notes'), h(TextArea.TextArea)),
  h(Card.Root, null, h(Card.Body, { id: 'card-body' }, 'Body')),
));

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  body: fixture,
});

function readText(tab) {
  return tab.evaluate(() => {
    const read = (element) => `${getComputedStyle(element).fontSize}/${getComputedStyle(element).lineHeight}`;
    return {
      textField: read(document.querySelector('#text-input')),
      numberField: read(document.querySelector('.muxui-number-field .muxui-field-input')),
      textArea: read(document.querySelector('textarea')),
      cardBody: read(document.querySelector('#card-body')),
    };
  });
}

for (const engine of browserEngines()) {
  test(`field text keeps 16 px on a phone under responsive sizes in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({ pages: { '/field-text-phone.html': page } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 375, height: 812 } });
      await tab.goto(`${url}/field-text-phone.html`, { waitUntil: 'load' });
      await tab.locator('#card-body').waitFor();
      await awaitFontsAndFrames(tab);

      const fixed = await readText(tab);
      await tab.evaluate(() => document.documentElement.setAttribute('data-muxui-responsive', ''));
      const responsive = await readText(tab);

      assert.deepEqual(fixed, { textField: '16px/24px', numberField: '16px/24px', textArea: '16px/24px', cardBody: '16px/24px' });
      assert.deepEqual(responsive, { textField: '16px/24px', numberField: '16px/24px', textArea: '16px/24px', cardBody: '14px/20px' });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
