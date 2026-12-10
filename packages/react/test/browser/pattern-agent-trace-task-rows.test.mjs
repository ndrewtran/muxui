import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { assertFits, assertUniqueIds, expectRendered, measurePageFit, openBlock, patternVariant, startVariantServer } from './pattern-probes.mjs';
import { warmUpServer } from './grid-list-probes.mjs';
import { expanded, walkBothSchemes } from './pattern-agent-trace-probes.mjs';

// Cross-engine proof that the agent trace's Task rows variant, loaded from its canonical catalog source through the
// public `@muxui/react` entry, folds its rows and opens a row's details in place, shows visible focus in light and
// dark, and never overflows the page horizontally down to 360 and 390 (E-BL1-04).
// It keeps the block's one top-level test title per engine, as do its sibling pattern-agent-trace-*.test.mjs files.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const taskRows = await patternVariant('agent-trace', 'task-rows');

async function taskRowsTests(t, browser, url) {
  await t.test('task rows: folds the rows and opens a row in place by pointer and keyboard', async () => {
    const { context, tab, errors } = await openBlock(browser, url);
    try {
      const header = tab.getByRole('button', { name: 'Release prep Running 3 items' });
      const row = (label) => tab.locator('summary', { hasText: label });
      await header.waitFor();
      assert.equal(await expanded(header), 'true');
      assert.equal(await tab.getByRole('status').textContent(), 'Release prep: Running.');

      // The running row starts open, native details and aria-expanded agreeing, and its progress shows; the other rows start closed.
      const progress = tab.getByRole('progressbar', { name: 'Grouping entries' });
      const open = (label) => tab.locator('details', { has: row(label) }).getAttribute('open');
      assert.equal(await expanded(row('Draft the changelog')), 'true');
      assert.equal(await open('Draft the changelog'), '');
      await expectRendered(progress, true);
      assert.equal(await progress.getAttribute('aria-valuenow'), '40');
      await expectRendered(tab.getByText('Areas found'), true);
      assert.equal(await expanded(row('Checked export settings')), 'false');
      assert.equal(await open('Checked export settings'), null);
      await expectRendered(tab.getByText('Settings updated'), false);

      // A row with details opens from its summary by pointer and by keyboard, and its details show in place.
      await row('Checked export settings').click();
      await expectRendered(tab.getByText('Settings updated'), true);
      assert.equal(await expanded(row('Checked export settings')), 'true');
      await row('Draft the changelog').focus();
      await tab.keyboard.press('Enter');
      // A folded row leaves the accessibility tree, so its progress bar is read by its text.
      await expectRendered(tab.getByText('Areas found'), false);
      assert.equal(await expanded(row('Draft the changelog')), 'false');
      await tab.keyboard.press('Space');
      await expectRendered(progress, true);
      assert.equal(await expanded(row('Draft the changelog')), 'true');
      await row('Checked export settings').press('Space');
      await expectRendered(tab.getByText('Settings updated'), false);

      // The queued row has no details, so it is not a control.
      assert.equal(await tab.locator('summary', { hasText: 'Prepare the announcement' }).count(), 0);
      await header.click();
      await expectRendered(tab.getByText('Prepare the announcement'), false);
      assert.equal(await expanded(header), 'false');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('task rows: walks every control in order in light and dark', async () => {
    await walkBothSchemes(browser, url, [
      'button Release prep Running 3 items',
      'summary Checked export settings',
      'summary Draft the changelog',
    ], 'task rows');
  });

  await t.test('task rows: two instances share no ids', async () => {
    await assertUniqueIds(browser, url, 'task rows');
  });

  await t.test('task rows: never scrolls the page horizontally with every row open', async () => {
    await assertFits(browser, url, '.rows', 'task rows');
    for (const scheme of ['light', 'dark']) {
      const { context, tab } = await openBlock(browser, url, { width: 360, scheme });
      try {
        // The running row is already open; opening the completed one leaves every row open.
        await tab.locator('summary', { hasText: 'Checked export settings' }).click();
        await tab.getByRole('progressbar', { name: 'Grouping entries' }).waitFor({ state: 'visible' });
        const { scrollWidth, innerWidth } = await tab.evaluate(measurePageFit);
        assert.ok(scrollWidth <= innerWidth, `${scheme} 360px with the rows open: the page scrolls horizontally (${scrollWidth} > ${innerWidth})`);
      } finally {
        await context.close();
      }
    }
  });
}

for (const engine of browserEngines()) {
  test(`agent trace keeps its thinking, tool calls, and task rows behavior in ${engine}`, { timeout: 900_000 }, async (t) => {
    const servers = [await startVariantServer(taskRows)];
    let browser;
    try {
      browser = await launchBrowser(engine);
      for (const { url } of servers) await warmUpServer(browser, `${url}/block.html`, '#root > *');
      await taskRowsTests(t, browser, servers[0].url);
    } finally {
      await browser?.close();
      for (const server of servers) await server.close();
    }
  });
}
