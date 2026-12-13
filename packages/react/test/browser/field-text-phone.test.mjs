import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Card, Input, InputTags, NumberField, PromptComposer, TextArea, TextField } from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Field text is Text/M, which a data-muxui-responsive scope makes fluid: 14 px on a phone. On a phone-width viewport,
// and wider with a coarse primary pointer (a phone in landscape, a tablet), field text keeps 16/24, the smallest size at
// which iOS does not zoom a focused field, while other Text/M text, a Card body here, follows the scale. With a fine
// pointer at that width fields follow it too, also where the attribute is on a wrapper rather than <html>. Without the
// attribute both stay 16 px, and large fields 20 px. Server-rendered markup; no script runs. Every engine emulates a coarse pointer from isMobile and hasTouch; each case reads the media query to prove it.

const h = React.createElement;
const fixture = renderToString(h('main', { id: 'scope' },
  h(TextField, { id: 'text-input', label: 'Name', defaultValue: 'Ada' }),
  h(NumberField, { label: 'Count', defaultValue: 2 }),
  h(TextArea.Root, { defaultValue: 'Notes' }, h(TextArea.Label, null, 'Notes'), h(TextArea.TextArea)),
  h(Input.Root, { size: 'lg' }, h(Input.Label, null, 'Large'), h(Input.Input, { id: 'input-lg' })),
  h(InputTags.Root, { size: 'lg', label: 'Tags', defaultValue: ['One'] }),
  h(Card.Root, null, h(Card.Body, { id: 'card-body' }, 'Body')),
  h(PromptComposer, { onSend: () => {}, inputProps: { placeholder: 'Write a message' } }),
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
      textArea: read(document.querySelector('.muxui-text-area__textarea')),
      inputLg: read(document.querySelector('#input-lg')),
      inputTagsLg: read(document.querySelector('.muxui-input-tags__input')),
      cardBody: read(document.querySelector('#card-body')),
    };
  });
}

for (const engine of browserEngines()) {
  test(`field text keeps 16 px on a phone and a touch device under responsive sizes in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({ pages: { '/field-text-phone.html': page } });
    let browser;
    const open = async (options, scope = 'html') => {
      const context = await browser.newContext(options);
      const tab = await context.newPage();
      await tab.goto(`${url}/field-text-phone.html`, { waitUntil: 'load' });
      await tab.locator('#card-body').waitFor();
      await awaitFontsAndFrames(tab);
      const fixed = await readText(tab);
      await tab.evaluate((selector) => document.querySelector(selector).setAttribute('data-muxui-responsive', ''), scope === 'html' ? 'html' : '#scope');
      const responsive = await readText(tab);
      const media = await tab.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, phone: matchMedia('(max-width: 30rem)').matches }));
      await context.close();
      return { fixed, responsive, media };
    };
    // PromptComposer's Text/S input takes the field floor too, without growing the empty composer.
    const readComposer = async (options) => {
      const context = await browser.newContext(options);
      const tab = await context.newPage();
      await tab.goto(`${url}/field-text-phone.html`, { waitUntil: 'load' });
      await tab.locator('.muxui-prompt-composer__input').waitFor();
      await awaitFontsAndFrames(tab);
      const read = await tab.evaluate(() => {
        const style = getComputedStyle(document.querySelector('.muxui-prompt-composer__input'));
        return { text: `${style.fontSize}/${style.lineHeight}`, height: document.querySelector('.muxui-prompt-composer').getBoundingClientRect().height };
      });
      await context.close();
      return read;
    };
    const fields = (read) => [read.textField, read.numberField, read.textArea];
    try {
      browser = await launchBrowser(engine);

      await t.test('on a phone-width viewport fields keep 16/24 and a Card body follows the scale', async () => {
        const { fixed, responsive, media } = await open({ viewport: { width: 375, height: 812 } });
        assert.equal(media.phone, true);
        assert.deepEqual(fixed, { textField: '16px/24px', numberField: '16px/24px', textArea: '16px/24px', inputLg: '20px/28px', inputTagsLg: '20px/28px', cardBody: '16px/24px' });
        assert.deepEqual(responsive, { textField: '16px/24px', numberField: '16px/24px', textArea: '16px/24px', inputLg: '16px/24px', inputTagsLg: '16px/24px', cardBody: '14px/20px' });
      });

      await t.test('wider than a phone with a coarse pointer fields keep 16/24 and a Card body follows the scale', async () => {
        const { responsive, media } = await open({ viewport: { width: 900, height: 600 }, isMobile: true, hasTouch: true });
        assert.deepEqual(media, { coarse: true, phone: false });
        assert.deepEqual(fields(responsive), ['16px/24px', '16px/24px', '16px/24px']);
        assert.ok(Number.parseFloat(responsive.cardBody) < 16, `the Card body is fluid: ${responsive.cardBody}`);
      });

      await t.test('wider than a phone with a fine pointer fields follow the scale as a Card body does', async () => {
        const { responsive, media } = await open({ viewport: { width: 900, height: 600 } });
        assert.deepEqual(media, { coarse: false, phone: false });
        assert.ok(Number.parseFloat(responsive.cardBody) < 16, `the Card body is fluid: ${responsive.cardBody}`);
        assert.deepEqual(fields(responsive), [responsive.cardBody, responsive.cardBody, responsive.cardBody]);
      });

      await t.test('a responsive wrapper inside the page makes fields follow the scale as <html> does', async () => {
        const { responsive, media } = await open({ viewport: { width: 900, height: 600 } }, 'wrapper');
        assert.deepEqual(media, { coarse: false, phone: false });
        assert.ok(Number.parseFloat(responsive.cardBody) < 16, `the Card body is fluid: ${responsive.cardBody}`);
        assert.deepEqual(fields(responsive), [responsive.cardBody, responsive.cardBody, responsive.cardBody]);
      });

      await t.test('PromptComposer text is 16/24 on a phone and with a coarse pointer, 14 px with a fine one, at one empty height', async () => {
        const phone = await readComposer({ viewport: { width: 375, height: 812 } });
        const coarse = await readComposer({ viewport: { width: 900, height: 600 }, isMobile: true, hasTouch: true });
        const fine = await readComposer({ viewport: { width: 900, height: 600 } });
        assert.equal(phone.text, '16px/24px');
        assert.equal(coarse.text, '16px/24px');
        assert.equal(fine.text, '14px/20px');
        assert.deepEqual([phone.height, coarse.height], [fine.height, fine.height], 'the padding absorbs the taller line');
      });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
