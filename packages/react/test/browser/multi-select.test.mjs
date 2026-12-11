import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { MultiSelect } from '../../src/supplemental/multi-select.ts';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

function MultiSelectContractFixture() {
  const items = [{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }];
  const [log, setLog] = React.useState([]);
  const note = (entry) => setLog((entries) => [...entries, entry]);
  const keysText = (keys) => (keys === 'all' ? 'all' : [...keys].join('+') || 'none');
  const renderItem = (item) => React.createElement(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label);
  return React.createElement(React.Fragment, null,
    React.createElement(MultiSelect.Root, { label: 'Stack', items, required: true, description: 'Pick any' }, renderItem),
    React.createElement(MultiSelect.Root, { label: 'Team', items, required: true, invalid: true, errorMessage: 'Choose at least one' }, renderItem),
    React.createElement(MultiSelect.Root, { label: 'Colours', items, placeholder: 'Choose colours' }, renderItem),
    React.createElement(MultiSelect.Root, { 'aria-label': 'Filters', items }, renderItem),
    React.createElement(MultiSelect.Root, {
      label: 'Tags',
      items,
      defaultSelectedKeys: new Set(['alpha', 'beta']),
      onSelectionChange: (keys) => note(`change:${keysText(keys)}`),
      onReset: () => note('reset'),
      onSelectAll: () => note('selectAll'),
    }, renderItem),
    React.createElement(MultiSelect.Root, { label: 'Owners', items, defaultSelectedKeys: new Set(['alpha', 'beta']), supportingText: 'of 5' }, renderItem),
    React.createElement('output', { 'data-testid': 'log' }, log.join(',')));
}

const browserEntry = `import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { MultiSelect } from '/src/supplemental/multi-select.ts';
${MultiSelectContractFixture.toString()}
hydrateRoot(document.getElementById('root'), React.createElement(MultiSelectContractFixture));
document.documentElement.dataset.ready = 'true';
`;

const html = pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: '<link rel="stylesheet" href="/generated/styles.css">', body: `<div id="root">${renderToString(React.createElement(MultiSelectContractFixture))}</div>`, entry: '/multi-select-entry.mjs' });

async function openPage(browser, url) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto(`${url}/multi-select.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await awaitFontsAndFrames(page);
  return { page, errors };
}

// The cross-engine test below puts this file in every engine's CI job; these read Chromium's tree or drive it alone.
const chromiumSkip = !browserEngines().includes('chromium') && 'runs in Chromium only, which MUXUI_BROWSER_ENGINES leaves out';

test('MultiSelect puts required, invalid, description, and error on the trigger in the accessibility tree', { timeout: 60_000, skip: chromiumSkip }, async () => {
  const { url, close } = await startServer({
    entries: ['src/supplemental/multi-select.ts'],
    pages: { '/multi-select.html': html },
    modules: { '/multi-select-entry.mjs': browserEntry },
  });
  let browser;
  try {
    browser = await launchBrowser();
    const { page, errors } = await openPage(browser, url);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Accessibility.enable');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const axButton = (name) => nodes.find((node) => node.role?.value === 'button' && node.name?.value === name);

    // The accessible name is the value text, then the label; the description joins the hidden status text and the visible description or error.
    assert.equal(axButton('Select Stack')?.description?.value, 'Required Pick any');
    assert.equal(axButton('Select Team')?.description?.value, 'Required, Invalid Choose at least one');
    assert.equal(axButton('2 selected Tags')?.description?.value ?? '', '');
    assert.ok(axButton('Choose colours Colours'), 'the placeholder prop, then the label');
    assert.ok(axButton('Select Filters'), 'the value text, then the aria-label');

    // aria-required is unsupported on a button, aria-invalid is deprecated there, and React Aria's Button filters both out.
    for (const name of ['Select Stack', 'Select Team']) {
      const trigger = page.getByRole('button', { name, exact: true });
      assert.equal(await trigger.getAttribute('aria-required'), null, name);
      assert.equal(await trigger.getAttribute('aria-invalid'), null, name);
    }
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

test('MultiSelect Escape closes the popup and keeps the selection, and Reset and Select all change it', { timeout: 60_000, skip: chromiumSkip }, async () => {
  const { url, close } = await startServer({
    entries: ['src/supplemental/multi-select.ts'],
    pages: { '/multi-select.html': html },
    modules: { '/multi-select-entry.mjs': browserEntry },
  });
  let browser;
  try {
    browser = await launchBrowser();
    const { page, errors } = await openPage(browser, url);
    // The trigger's name starts with its value text, which this test changes.
    const trigger = page.getByRole('button', { name: / Tags$/u });
    const popup = page.locator('.muxui-multi-select__popup');
    const log = () => page.getByTestId('log').textContent();
    const selectedOptions = () => popup.locator('[role=option][aria-selected=true]').count();

    await trigger.click();
    await popup.waitFor();
    // Search text is cleared before the popup closes; neither Escape touches the selection.
    await page.keyboard.type('Al');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.muxui-multi-select__search-input').inputValue(), '');
    assert.equal(await popup.count(), 1);
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'detached' });
    // React Aria restores focus a frame after the popup unmounts, which a slow runner can stretch.
    await page.waitForFunction((node) => document.activeElement === node, await trigger.elementHandle());
    assert.match(await trigger.textContent(), /2 selected/u);
    assert.equal(await log(), '', 'Escape does not report a selection change');

    await trigger.click();
    await popup.waitFor();
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'detached' });
    assert.match(await trigger.textContent(), /2 selected/u, 'one Escape closes and keeps the selection');
    assert.equal(await log(), '');

    await trigger.click();
    await popup.waitFor();
    assert.equal(await selectedOptions(), 2);
    await popup.getByRole('button', { name: 'Reset', exact: true }).click();
    assert.equal(await selectedOptions(), 0);
    assert.equal(await trigger.textContent(), 'Select');
    assert.equal(await log(), 'change:none,reset');
    await popup.getByRole('button', { name: 'Select all', exact: true }).click();
    assert.equal(await selectedOptions(), 2);
    assert.match(await trigger.textContent(), /2 selected/u);
    assert.equal(await log(), 'change:none,reset,change:all,selectAll');

    // Escape clears the search text only when focus is in the search field; from the footer it closes at once.
    await popup.locator('.muxui-multi-select__search-input').fill('Al');
    await popup.getByRole('button', { name: 'Reset', exact: true }).focus();
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'detached' });
    assert.match(await trigger.textContent(), /2 selected/u);
    assert.equal(await log(), 'change:none,reset,change:all,selectAll');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

test('MultiSelect names its trigger by its value text, then its label, as React Aria names a Select trigger', { timeout: 120_000 }, async () => {
  const { url, close } = await startServer({
    entries: ['src/supplemental/multi-select.ts'],
    pages: { '/multi-select.html': html },
    modules: { '/multi-select-entry.mjs': browserEntry },
  });
  let browser;
  try {
    for (const engine of browserEngines()) {
      browser = await launchBrowser(engine);
      const { page, errors } = await openPage(browser, url);
      // The open popup hides the rest of the page from assistive technology, the trigger included.
      const trigger = (name) => page.getByRole('button', { name, exact: true, includeHidden: true });
      const popup = page.locator('.muxui-multi-select__popup');
      assert.equal(await trigger('Choose colours Colours').count(), 1, `${engine}: placeholder, then label`);
      assert.equal(await trigger('2 selected Tags').count(), 1, `${engine}: several selected`);
      assert.equal(await trigger('2 selected of 5 Owners').count(), 1, `${engine}: a space before the supporting text`);
      assert.equal(await trigger('Select Filters').count(), 1, `${engine}: default placeholder, then aria-label`);

      await trigger('Choose colours Colours').click();
      await popup.waitFor();
      assert.equal(await page.getByRole('dialog', { name: 'Colours', exact: true }).count(), 1, `${engine}: the popup keeps the label alone`);
      await popup.getByRole('option', { name: 'Alpha', exact: true }).click();
      assert.equal(await trigger('1 selected Colours').count(), 1, `${engine}: one selected`);
      await popup.getByRole('option', { name: 'Beta', exact: true }).click();
      assert.equal(await trigger('2 selected Colours').count(), 1, `${engine}: the name follows the selection`);
      await page.keyboard.press('Escape');
      await popup.waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('button', { name: '2 selected Colours', exact: true }).count(), 1, engine);
      assert.deepEqual(errors, [], errors.join('\n'));
      await browser.close();
      browser = undefined;
    }
  } finally {
    await browser?.close();
    await close();
  }
});

function MultiSelectNameFixture() {
  const items = [{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }];
  const renderItem = (item) => React.createElement(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label);
  const field = (key, props) => React.createElement('div', { 'data-case': key }, React.createElement(MultiSelect.Root, { items, ...props }, renderItem));
  return React.createElement(React.Fragment, null,
    React.createElement('span', { id: 'multi-select-external' }, 'External'),
    field('label', { label: 'Colours' }),
    field('required', { label: 'Stack', required: true }),
    field('labelledby', { label: 'Tags', 'aria-labelledby': 'multi-select-external' }),
    field('aria-label', { 'aria-label': 'Filters' }),
    field('both', { label: 'Region', 'aria-label': 'Area' }),
    field('none', {}),
    field('empty-aria-label', { 'aria-label': '' }),
    field('label-empty-aria-label', { label: 'Teams', 'aria-label': '' }),
    field('supporting', { label: 'Owners', defaultSelectedKeys: new Set(['alpha', 'beta']), supportingText: 'of 5' }));
}

const nameEntry = `import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { MultiSelect } from '/src/supplemental/multi-select.ts';
${MultiSelectNameFixture.toString()}
hydrateRoot(document.getElementById('root'), React.createElement(MultiSelectNameFixture));
document.documentElement.dataset.ready = 'true';
`;

const nameHtml = pageShell({ attributes: 'data-muxui-color-scheme="light"', head: '<link rel="stylesheet" href="/generated/styles.css">', body: `<div id="root">${renderToString(React.createElement(MultiSelectNameFixture))}</div>`, entry: '/multi-select-name-entry.mjs' });

// Playwright's getByRole computes names itself; this reads the names Chromium exposes. While the popup is open
// React Aria makes the rest of the page inert, and Chromium then takes no text from a label outside the popup.
test('MultiSelect names its trigger and popup in Chromium\'s accessibility tree', { timeout: 60_000, skip: chromiumSkip }, async () => {
  const { url, close } = await startServer({
    entries: ['src/supplemental/multi-select.ts'],
    pages: { '/multi-select.html': nameHtml },
    modules: { '/multi-select-name-entry.mjs': nameEntry },
  });
  let browser;
  try {
    browser = await launchBrowser();
    const { page, errors } = await openPage(browser, url);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Accessibility.enable');
    const axNames = async (role) => (await cdp.send('Accessibility.getFullAXTree')).nodes.filter((node) => node.role?.value === role).map((node) => node.name?.value ?? '');
    const popup = page.locator('.muxui-multi-select__popup');
    const cases = [
      ['label', 'Select Colours', 'Colours'],
      ['required', 'Select Stack', 'Stack'],
      // The dialog follows the caller's aria-labelledby, whose text Chromium drops while the page is inert.
      ['labelledby', 'Select External', ''],
      ['aria-label', 'Select Filters', 'Filters'],
      ['both', 'Select Area', 'Area'],
      ['none', 'Select', ''],
      ['empty-aria-label', 'Select', ''],
      ['label-empty-aria-label', 'Select Teams', 'Teams'],
      ['supporting', '2 selected of 5 Owners', 'Owners'],
    ];
    const triggers = await axNames('button');
    const dialogs = [];
    for (const [key] of cases) {
      await page.locator(`[data-case="${key}"] .muxui-multi-select__trigger`).click();
      await popup.waitFor();
      dialogs.push(`${key}: ${(await axNames('dialog')).join()}`);
      await page.keyboard.press('Escape');
      await popup.waitFor({ state: 'detached' });
    }
    assert.deepEqual(dialogs, cases.map(([key, , dialog]) => `${key}: ${dialog}`));
    assert.deepEqual(triggers, cases.map(([, trigger]) => trigger));
    // The space between the count and the supporting text stays inline: no block inside the button, and copied text keeps one line.
    assert.equal(await page.locator('.muxui-multi-select__trigger div').count(), 0);
    assert.equal(await page.locator('[data-case="supporting"] .muxui-multi-select__value').innerText(), '2 selected of 5');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

function MultiSelectHeightFixture() {
  const items = [{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }];
  const renderItem = (item) => React.createElement(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label);
  const selected = new Set(['alpha', 'beta']);
  return React.createElement(React.Fragment, null, ['sm', 'md', 'lg'].flatMap((size) => [
    React.createElement('div', { key: `${size}-plain`, 'data-case': `${size}-plain` }, React.createElement(MultiSelect.Root, { label: 'Owners', size, items, defaultSelectedKeys: selected }, renderItem)),
    React.createElement('div', { key: `${size}-supporting`, 'data-case': `${size}-supporting` }, React.createElement(MultiSelect.Root, { label: 'Owners', size, items, defaultSelectedKeys: selected, supportingText: 'of 5' }, renderItem)),
  ]));
}

const heightEntry = `import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { MultiSelect } from '/src/supplemental/multi-select.ts';
${MultiSelectHeightFixture.toString()}
hydrateRoot(document.getElementById('root'), React.createElement(MultiSelectHeightFixture));
document.documentElement.dataset.ready = 'true';
`;

const heightHtml = pageShell({ attributes: 'data-muxui-color-scheme="light"', head: '<link rel="stylesheet" href="/generated/styles.css">', body: `<div id="root">${renderToString(React.createElement(MultiSelectHeightFixture))}</div>`, entry: '/multi-select-height-entry.mjs' });

// The zero-size space before the supporting text must not grow the trigger past its control size.
test('MultiSelect keeps its trigger at 32, 36 and 40 px with supporting text', { timeout: 120_000 }, async () => {
  const { url, close } = await startServer({
    entries: ['src/supplemental/multi-select.ts'],
    pages: { '/multi-select.html': heightHtml },
    modules: { '/multi-select-height-entry.mjs': heightEntry },
  });
  let browser;
  try {
    for (const engine of browserEngines()) {
      browser = await launchBrowser(engine);
      const { page, errors } = await openPage(browser, url);
      const heights = await page.locator('[data-case]').evaluateAll((cases) => cases.map((node) => `${node.dataset.case}: ${node.querySelector('.muxui-multi-select__trigger').getBoundingClientRect().height}`));
      assert.deepEqual(heights, ['sm-plain: 32', 'sm-supporting: 32', 'md-plain: 36', 'md-supporting: 36', 'lg-plain: 40', 'lg-supporting: 40'], engine);
      assert.deepEqual(errors, [], errors.join('\n'));
      await browser.close();
      browser = undefined;
    }
  } finally {
    await browser?.close();
    await close();
  }
});
