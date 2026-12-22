import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import {
  Card, Checkbox, CheckboxField, Input, InputTags, Meter, MultiSelect, NumberField, ProgressBar, PromptComposer, RadioField, RadioGroup, Sidebar, Switch, SwitchField, TagGroup, TagSelect, Text,
  TextArea, TextField,
} from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Field text is Text/S (14/20) with a fine pointer wider than a phone. On a phone-width viewport, and wider with a coarse
// primary pointer (a phone in landscape, a tablet), it is Text/M and at least 16/24, the smallest size at which iOS does
// not zoom a focused field. A data-muxui-responsive scope makes both fluid: there a fine pointer's fields follow Text/S as
// small Text does, also where the attribute is on a wrapper rather than <html>, and a phone's stay 16/24 while a Card body
// (Text/M) follows the scale. Small and large fields, MultiSelect and TagSelect included, take the same text as md ones. A TextArea is its rows times the line height
// plus its block padding. Server-rendered markup; no script runs. Every engine emulates a coarse pointer from isMobile and
// hasTouch; each case reads the media query to prove it.
// A choice control's label and the Sidebar search take the same text as a field; a TagGroup, ProgressBar or Meter label is a
// field label, 14/20 on every screen.

const h = React.createElement;
const options = [{ id: 'react', label: 'React' }];
const multiSelect = (size) => h('div', { id: `multi-${size}` },
  h(MultiSelect.Root, { size, label: 'Technologies', items: options, placeholder: 'Choose' }, (item) => h(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)));
const fixture = renderToString(h('main', { id: 'scope' },
  h(TextField, { id: 'text-input', label: 'Name', defaultValue: 'Ada' }),
  h(NumberField, { label: 'Count', defaultValue: 2 }),
  h(TextArea.Root, { defaultValue: 'Notes' }, h(TextArea.Label, null, 'Notes'), h(TextArea.TextArea, { rows: 4 })),
  h(TextField, { id: 'text-lg', size: 'lg', label: 'Large name', defaultValue: 'Ada' }),
  h(Input.Root, { size: 'lg' }, h(Input.Label, null, 'Large'), h(Input.Input, { id: 'input-lg' })),
  h(InputTags.Root, { size: 'lg', label: 'Tags', defaultValue: ['One'] }),
  ...['sm', 'md', 'lg'].map(multiSelect),
  h('div', { id: 'tags-sm' }, h(TagSelect.Root, { size: 'sm', label: 'Tags', items: options, placeholder: 'Add a tag' }, (item) => item.label)),
  h(Card.Root, null, h(Card.Body, { id: 'card-body' }, 'Body')),
  h(Text, { id: 'small-text', size: 'sm' }, 'Small'),
  h(PromptComposer, { onSend: () => {}, inputProps: { placeholder: 'Write a message' } }),
));

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  body: fixture,
});

const boxed = (id, child) => h('div', { id }, child);
const choice = (Field, id, size) => boxed(id, h(Field.Root, { size }, h(Field.Button, null, h(Field.Indicator ?? Field.Thumb), 'Label')));
const search = (id, collapsed) => boxed(id, collapsed === undefined
  ? h(Sidebar.Root, { 'aria-label': id }, h(Sidebar.Header, null, h(Sidebar.Search)))
  : h(Sidebar.Provider, { defaultCollapsed: collapsed }, h(Sidebar.Root, { 'aria-label': id }, h(Sidebar.Header, null, h(Sidebar.Search)))));
const labelsPage = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  body: renderToString(h('main', null,
    boxed('checkbox-sm', h(Checkbox, { size: 'sm' }, 'Label')),
    boxed('checkbox-md', h(Checkbox, null, 'Label')),
    boxed('checkbox-lg', h(Checkbox, { size: 'lg' }, 'Label')),
    choice(CheckboxField, 'checkbox-field', 'md'),
    choice(CheckboxField, 'checkbox-field-lg', 'lg'),
    h(RadioGroup, { label: 'Plan', options: [{ value: 'a', label: 'Label' }] }),
    h(RadioGroup, { label: 'Plan', size: 'sm', options: [{ value: 'a', label: 'Label' }] }),
    h(RadioGroup, { 'aria-label': 'Plan' }, choice(RadioField, 'radio-field', 'md'), choice(RadioField, 'radio-field-sm', 'sm')),
    boxed('switch-md', h(Switch, { label: 'Label' })),
    boxed('switch-lg', h(Switch, { label: 'Label', size: 'lg' })),
    choice(SwitchField, 'switch-field', 'md'),
    choice(SwitchField, 'switch-field-sm', 'sm'),
    search('search-plain'),
    search('search-open', false),
    search('search-folded', true),
    h(TextField, { label: 'Name' }),
    h(TagGroup, { label: 'Tags', items: [{ id: 'a', label: 'Tag' }] }),
    h(ProgressBar, { label: 'Progress', value: 40 }),
    h(Meter, { label: 'Storage', value: 40 }),
  )),
});

const choiceLabels = {
  checkboxSm: '#checkbox-sm .muxui-checkbox__label',
  checkbox: '#checkbox-md .muxui-checkbox__label',
  checkboxLg: '#checkbox-lg .muxui-checkbox__label',
  checkboxField: '#checkbox-field .muxui-checkbox-field__button',
  checkboxFieldLg: '#checkbox-field-lg .muxui-checkbox-field__button',
  radio: '.muxui-radio-group__radio:not(.muxui-radio-group__radio--sm)',
  radioSm: '.muxui-radio-group__radio--sm',
  radioField: '#radio-field .muxui-radio-field__button',
  radioFieldSm: '#radio-field-sm .muxui-radio-field__button',
  switch: '#switch-md .muxui-switch__label',
  switchLg: '#switch-lg .muxui-switch__label',
  switchField: '#switch-field .muxui-switch-field__button',
  switchFieldSm: '#switch-field-sm .muxui-switch-field__button',
  search: '#search-plain input',
  searchOpen: '#search-open input',
  searchFolded: '#search-folded input',
};
const fieldLabels = {
  textField: '.muxui-text-field .muxui-field-label',
  tagGroup: '.muxui-tag-group .muxui-field-label',
  progressBar: '.muxui-progress-bar .muxui-value-label',
  meter: '.muxui-meter .muxui-value-label',
};
const every = (selectors, value) => Object.fromEntries(Object.keys(selectors).map((name) => [name, value]));

function readText(tab) {
  return tab.evaluate(() => {
    const read = (element) => `${getComputedStyle(element).fontSize}/${getComputedStyle(element).lineHeight}`;
    return {
      textField: read(document.querySelector('#text-input')),
      numberField: read(document.querySelector('.muxui-number-field .muxui-field-input')),
      textArea: read(document.querySelector('.muxui-text-area__textarea')),
      textLg: read(document.querySelector('#text-lg')),
      inputLg: read(document.querySelector('#input-lg')),
      inputTagsLg: read(document.querySelector('.muxui-input-tags__input')),
      multiSm: read(document.querySelector('#multi-sm .muxui-multi-select__value')),
      multiMd: read(document.querySelector('#multi-md .muxui-multi-select__value')),
      multiLg: read(document.querySelector('#multi-lg .muxui-multi-select__value')),
      tagsSm: read(document.querySelector('#tags-sm .muxui-tag-select__input')),
      cardBody: read(document.querySelector('#card-body')),
      smallText: read(document.querySelector('#small-text')),
      textAreaHeight: document.querySelector('.muxui-text-area__textarea').getBoundingClientRect().height,
    };
  });
}

for (const engine of browserEngines()) {
  test(`field text keeps 16 px on a phone and a touch device under responsive sizes in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({ pages: { '/field-text-phone.html': page, '/labels.html': labelsPage } });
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
    const readLabels = async (options) => {
      const context = await browser.newContext(options);
      const tab = await context.newPage();
      await tab.goto(`${url}/labels.html`, { waitUntil: 'load' });
      await tab.locator('#search-plain input').waitFor();
      await awaitFontsAndFrames(tab);
      const read = await tab.evaluate(([choices, labels]) => {
        const text = (selectors) => Object.fromEntries(Object.entries(selectors).map(([name, selector]) => {
          const style = getComputedStyle(document.querySelector(selector));
          return [name, `${style.fontSize}/${style.lineHeight}`];
        }));
        const searches = [...document.querySelectorAll('.muxui-sidebar__search')].map((search) => {
          const input = search.querySelector('input').getBoundingClientRect();
          const icon = search.querySelector('.muxui-sidebar__search-icon').getBoundingClientRect();
          return { height: input.height, iconOffset: (icon.top + icon.bottom - input.top - input.bottom) / 2 };
        });
        return { choices: text(choices), labels: text(labels), searches };
      }, [choiceLabels, fieldLabels]);
      await context.close();
      return read;
    };
    const fields = (read) => [read.textField, read.numberField, read.textArea];
    try {
      browser = await launchBrowser(engine);

      await t.test('on a phone-width viewport fields keep 16/24 and a Card body follows the scale', async () => {
        const { fixed, responsive, media } = await open({ viewport: { width: 375, height: 812 } });
        assert.equal(media.phone, true);
        assert.deepEqual(fixed, { textField: '16px/24px', numberField: '16px/24px', textArea: '16px/24px', textLg: '16px/24px', inputLg: '16px/24px', inputTagsLg: '16px/24px', multiSm: '16px/24px', multiMd: '16px/24px', multiLg: '16px/24px', tagsSm: '16px/24px', cardBody: '16px/24px', smallText: '14px/20px', textAreaHeight: 4 * 24 + 2 * 6 });
        const { smallText, ...fieldsAndBody } = responsive;
        assert.deepEqual(fieldsAndBody, { textField: '16px/24px', numberField: '16px/24px', textArea: '16px/24px', textLg: '16px/24px', inputLg: '16px/24px', inputTagsLg: '16px/24px', multiSm: '16px/24px', multiMd: '16px/24px', multiLg: '16px/24px', tagsSm: '16px/24px', cardBody: '14px/20px', textAreaHeight: 4 * 24 + 2 * 6 });
        assert.ok(Number.parseFloat(smallText) < 14, `small Text is fluid: ${smallText}`);
      });

      await t.test('wider than a phone with a coarse pointer fields keep 16/24 and a Card body follows the scale', async () => {
        const { fixed, responsive, media } = await open({ viewport: { width: 900, height: 600 }, isMobile: true, hasTouch: true });
        assert.deepEqual(media, { coarse: true, phone: false });
        assert.deepEqual(fields(fixed), ['16px/24px', '16px/24px', '16px/24px']);
        assert.deepEqual(fields(responsive), ['16px/24px', '16px/24px', '16px/24px']);
        assert.ok(Number.parseFloat(responsive.cardBody) < 16, `the Card body is fluid: ${responsive.cardBody}`);
      });

      await t.test('wider than a phone with a fine pointer fields are Text/S, and follow its scale as small Text does', async () => {
        const { fixed, responsive, media } = await open({ viewport: { width: 900, height: 600 } });
        assert.deepEqual(media, { coarse: false, phone: false });
        assert.deepEqual(fields(fixed), ['14px/20px', '14px/20px', '14px/20px']);
        assert.deepEqual([fixed.textLg, fixed.inputLg, fixed.inputTagsLg], ['14px/20px', '14px/20px', '14px/20px'], 'large fields take md\'s text');
        assert.deepEqual([fixed.multiSm, fixed.multiMd, fixed.multiLg, fixed.tagsSm], Array(4).fill('14px/20px'), 'MultiSelect at every size and TagSelect sm');
        assert.equal(fixed.textAreaHeight, 4 * 20 + 2 * 8, 'four rows of 20 px and the padding that centres a 36 px line');
        assert.ok(Number.parseFloat(responsive.smallText) < 14, `small Text is fluid: ${responsive.smallText}`);
        assert.deepEqual(fields(responsive), [responsive.smallText, responsive.smallText, responsive.smallText]);
      });

      await t.test('a responsive wrapper inside the page makes fields follow the scale as <html> does', async () => {
        const { responsive, media } = await open({ viewport: { width: 900, height: 600 } }, 'wrapper');
        assert.deepEqual(media, { coarse: false, phone: false });
        assert.ok(Number.parseFloat(responsive.smallText) < 14, `small Text is fluid: ${responsive.smallText}`);
        assert.deepEqual(fields(responsive), [responsive.smallText, responsive.smallText, responsive.smallText]);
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

      await t.test('choice labels and the Sidebar search take the field text, and TagGroup, ProgressBar and Meter labels stay 14/20', async () => {
        for (const [name, options, text] of [
          ['phone', { viewport: { width: 375, height: 812 } }, '16px/24px'],
          ['coarse', { viewport: { width: 900, height: 600 }, isMobile: true, hasTouch: true }, '16px/24px'],
          ['fine', { viewport: { width: 900, height: 600 } }, '14px/20px'],
        ]) {
          const read = await readLabels(options);
          assert.deepEqual(read.choices, every(choiceLabels, text), name);
          assert.deepEqual(read.labels, every(fieldLabels, '14px/20px'), name);
          assert.deepEqual(read.searches, Array(3).fill({ height: 36, iconOffset: 0 }), `${name}: the plain, open and folded search keep their height and centre their icon`);
        }
      });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
