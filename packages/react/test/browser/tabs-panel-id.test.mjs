import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { PanelIdPage, pageItems } from '../fixtures/tabs-panel-id-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Tabs whose panels the page draws (an item's panelId), hydrated from server markup beside the same Tabs with panels of
// its own: no hydration mismatch, the same list, tabs and selected shape in every variant, and the same keyboard. What
// each combination of items renders is in ../tabs-panel-id.test.mjs. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs).

const VARIANTS = ['underline', 'pill', 'segment', 'overflow'];

function Fixture({ Page, itemsFor, variants }) {
  const h = React.createElement;
  const drawn = [{ id: 'write', label: 'Write', panel: 'Write panel' }, { id: 'preview', label: 'Preview', panel: 'Preview panel' }];
  const [write, preview] = itemsFor('mixed');
  return h(React.Fragment, null,
    variants.map((variant) => h('section', { key: variant },
      h('div', { id: `page-${variant}` }, h(Page, { variant, items: itemsFor(variant) })),
      h('div', { id: `drawn-${variant}` }, h(Page, { variant, items: drawn })))),
    h('div', { id: 'mixed' }, h(Page, { items: [write, { ...preview, disabled: true }, { id: 'help', label: 'Help', panel: 'Help panel' }] })),
    h('div', { id: 'manual' }, h(Page, { items: itemsFor('manual'), keyboardActivation: 'manual' })));
}

const props = { Page: PanelIdPage, itemsFor: pageItems, variants: VARIANTS };
const entry = `import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { PanelIdPage, pageItems } from '/test/fixtures/tabs-panel-id-fixture.mjs';
${Fixture.toString()}
window.hydrationErrors = [];
hydrateRoot(document.getElementById('root'), React.createElement(Fixture, { Page: PanelIdPage, itemsFor: pageItems, variants: ${JSON.stringify(VARIANTS)} }), {
  onRecoverableError: (error) => window.hydrationErrors.push(error.message),
});
`;
const html = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 24px"',
  body: `<div id="root">${renderToString(React.createElement(Fixture, props))}</div>`,
  entry: '/tabs-panel-id-entry.mjs',
});

// Serialized into the page. The list, its tabs and the selected shape, from the row's own corner, and the row's height
// without the panels element.
function readRow(row) {
  const origin = row.getBoundingClientRect();
  const round = (value) => Math.round(value * 10) / 10;
  const box = (node) => {
    const rect = node.getBoundingClientRect();
    return [rect.left - origin.left, rect.top - origin.top, rect.width, rect.height].map(round);
  };
  return {
    list: box(row.querySelector('.muxui-tabs__list')),
    tabs: [...row.querySelectorAll('[role="tab"]')].map(box),
    shape: box(row.querySelector('.muxui-tabs__motion-underline')),
    height: round(row.querySelector('.muxui-tabs').getBoundingClientRect().height - (row.querySelector('.muxui-tabs__panels')?.getBoundingClientRect().height ?? 0)),
  };
}

for (const engine of browserEngines()) {
  test(`Tabs with panels the page draws hydrates, looks and answers the keyboard as Tabs does in ${engine}`, { timeout: 60_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['test/fixtures/tabs-panel-id-fixture.mjs'],
      pages: { '/tabs-panel-id.html': html },
      modules: { '/tabs-panel-id-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 800, height: 1200 }, locale: 'en-US' });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${url}/tabs-panel-id.html`, { waitUntil: 'load' });
      await page.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, (VARIANTS.length * 2) + 2);
      await awaitFontsAndFrames(page);

      const tab = (row, name) => page.locator(row).getByRole('tab', { name });
      const selected = (row, name) => page.locator(row).getByRole('tab', { name, selected: true }).waitFor();
      const controls = (row) => page.locator(row).evaluate((node) => [...node.querySelectorAll('[role="tab"][aria-controls]')]
        .map((tab) => [tab.dataset.key, document.getElementById(tab.getAttribute('aria-controls'))?.textContent ?? 'missing']));
      const focusedTab = () => page.evaluate(() => document.activeElement?.getAttribute('data-key'));

      await t.test('the server markup hydrates without a mismatch', async () => {
        assert.deepEqual(await page.evaluate(() => window.hydrationErrors), []);
        assert.deepEqual(errors, []);
      });

      await t.test('the list, tabs and selected shape are those of Tabs with panels of its own', async () => {
        for (const variant of VARIANTS) {
          for (const name of ['Write', 'Preview']) {
            for (const row of [`#page-${variant}`, `#drawn-${variant}`]) {
              await tab(row, name).click();
              await selected(row, name);
            }
            await awaitFontsAndFrames(page);
            assert.deepEqual(await page.locator(`#page-${variant}`).evaluate(readRow), await page.locator(`#drawn-${variant}`).evaluate(readRow), `${variant} with ${name} selected`);
          }
          assert.equal(await page.locator(`#page-${variant} .muxui-tabs__panels`).count(), 0);
        }
      });

      await t.test('arrow keys select, and the page shows the panel the tab names', async () => {
        const row = '#page-segment';
        await tab(row, 'Write').click();
        const note = page.locator(row).getByRole('tabpanel', { name: 'Write' }).getByRole('textbox', { name: 'Note' });
        await note.fill('Kept');
        await tab(row, 'Write').focus();
        await page.keyboard.press('ArrowRight');
        await selected(row, 'Preview');
        assert.equal(await focusedTab(), 'preview');
        assert.deepEqual(await controls(row), [['preview', 'The note']]);
        assert.equal(await page.locator(row).getByRole('tabpanel').count(), 1, 'the write panel is hidden');
        await page.keyboard.press('ArrowRight');
        await selected(row, 'Write');
        await page.keyboard.press('Tab');
        assert.equal(await note.evaluate((node) => node === document.activeElement), true, 'Tab goes on to the page');
        assert.equal(await note.inputValue(), 'Kept', 'the text area stayed mounted');
      });

      await t.test('an arrow key passes a disabled tab, and a panel Tabs draws goes when the page draws the next', async () => {
        await tab('#mixed', 'Write').focus();
        await page.keyboard.press('ArrowRight');
        await selected('#mixed', 'Help');
        assert.deepEqual(await controls('#mixed'), [['help', 'Help panel']]);
        await page.keyboard.press('ArrowLeft');
        await selected('#mixed', 'Write');
        await page.locator('#mixed .muxui-tabs__panel').waitFor({ state: 'detached' });
        assert.deepEqual(await page.locator('#mixed .muxui-tabs__panels').evaluate((node) => [node.childElementCount, node.getBoundingClientRect().height]), [0, 0]);
      });

      await t.test('with manual activation an arrow key moves focus only, and Enter selects', async () => {
        await tab('#manual', 'Write').focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await focusedTab(), 'preview');
        assert.deepEqual((await controls('#manual')).map(([key]) => key), ['write']);
        await page.keyboard.press('Enter');
        await selected('#manual', 'Preview');
        assert.deepEqual(await controls('#manual'), [['preview', 'The note']]);
      });

      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
