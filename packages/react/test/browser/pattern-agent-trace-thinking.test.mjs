import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { assertFits, assertUniqueIds, expectRendered, measurePageFit, openBlock, patternVariant, startVariantServer } from './pattern-probes.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';
import { expanded, walkBothSchemes } from './pattern-agent-trace-probes.mjs';

// Cross-engine proof that the agent trace's Thinking variant, loaded from its canonical catalog source through the
// public `@muxui/react` entry, switches its trace kind by pointer and arrow keys and folds each step, shows visible
// focus in light and dark, and never overflows the page horizontally down to 360 and 390 (E-BL1-04).
// It keeps the block's one top-level test title per engine, as do its sibling pattern-agent-trace-*.test.mjs files.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const thinking = await patternVariant('agent-trace', 'thinking');

async function thinkingTests(t, browser, url) {
  await t.test('thinking: folds the steps and switches kinds by pointer and arrow keys', async () => {
    const { context, tab, errors } = await openBlock(browser, url);
    try {
      const kind = (name) => tab.getByRole('tab', { name, exact: true });
      const steps = tab.getByRole('button', { name: 'Thinking Running 2 items' });
      await steps.waitFor();
      assert.equal(await expanded(steps), 'true');
      await expectRendered(tab.getByText('Reading the launch notes'), true);
      await steps.click();
      assert.equal(await expanded(steps), 'false');
      await expectRendered(tab.getByText('Reading the launch notes'), false);
      await steps.click();
      await expectRendered(tab.getByText('Reading the launch notes'), true);

      // Reasoning: a step folds, and its chevron follows the state.
      await kind('Reasoning').click();
      const reasoning = tab.getByRole('button', { name: 'Thinking', exact: true });
      const paragraph = tab.getByText('Two items gate the launch', { exact: false });
      await expectRendered(paragraph, true);
      // Reasoning is rich text: a list of two items with the key phrases in bold.
      const reasoningPanel = tab.getByRole('tabpanel', { name: 'Reasoning' });
      assert.equal(await reasoningPanel.getByRole('listitem').count(), 2);
      assert.deepEqual(await reasoningPanel.locator('strong').allTextContents(), ['billing copy', 'export fix']);
      assert.equal(await expanded(reasoning), 'true');
      assert.equal(await reasoning.locator('.trace-title').getAttribute('data-open'), 'true');
      await reasoning.click();
      await expectRendered(paragraph, false);
      assert.equal(await reasoning.locator('.trace-title').getAttribute('data-open'), 'false');

      // Arrow keys move through the kinds, and the open kind follows the selected tab.
      await kind('Reasoning').focus();
      await tab.keyboard.press('ArrowRight');
      await pollUntil(tab, () => document.querySelector('[role="tab"][aria-selected="true"]').textContent === 'Search', undefined, { message: 'ArrowRight selects Search', report: () => document.querySelector('[role="tab"][aria-selected="true"]').textContent });
      const links = tab.getByRole('link');
      assert.deepEqual(await links.allTextContents(), ['Rollout checklist basics', 'Staged release runbook']);
      assert.equal(await links.first().getAttribute('href'), '#result');
      await tab.keyboard.press('ArrowRight');
      await tab.getByRole('button', { name: 'Running tools' }).waitFor();

      // Coding: the Edit chip shows and hides the diff.
      const chip = tab.getByRole('button', { name: /^checklist\.ts/u });
      // The chip controls the diff by a generated id, not a fixed one.
      const diffId = await chip.getAttribute('aria-controls');
      assert.ok(diffId && diffId !== 'trace-diff', 'the diff id is generated per instance');
      const diff = tab.locator(`[id="${diffId}"]`);
      assert.equal(await expanded(chip), 'true');
      await diff.waitFor({ state: 'visible' });
      assert.match(await diff.textContent(), /"export"/u);
      await chip.click();
      await diff.waitFor({ state: 'hidden' });
      assert.equal(await expanded(chip), 'false');
      await chip.press('Enter');
      await diff.waitFor({ state: 'visible' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('thinking: walks every control in order in light and dark, in each kind', async () => {
    await walkBothSchemes(browser, url, ['tab Steps', 'button Thinking Running 2 items'], 'steps');
    await walkBothSchemes(browser, url, ['tab Reasoning', 'button Thinking'], 'reasoning', (tab) => tab.getByRole('tab', { name: 'Reasoning' }).click());
    await walkBothSchemes(browser, url, ['tab Search', 'button Searching the web', 'link Rollout checklist basics', 'link Staged release runbook'], 'search', (tab) => tab.getByRole('tab', { name: 'Search' }).click());
    await walkBothSchemes(browser, url, ['tab Coding', 'button Running tools', 'button checklist.ts +2 -1', 'button Copy updated code', 'pre const owners = ['], 'coding', (tab) => tab.getByRole('tab', { name: 'Coding' }).click());
  });

  await t.test('thinking: two instances share no ids, with the coding diff shown', async () => {
    await assertUniqueIds(browser, url, 'thinking', async (tab) => {
      const coding = tab.getByRole('tab', { name: 'Coding' });
      for (let index = 0; index < await coding.count(); index += 1) await coding.nth(index).click();
    });
  });

  await t.test('thinking: never scrolls the page horizontally in any kind', async () => {
    await assertFits(browser, url, '.trace', 'thinking steps');
    for (const scheme of ['light', 'dark']) {
      for (const name of ['Reasoning', 'Search', 'Coding']) {
        const { context, tab } = await openBlock(browser, url, { width: 360, scheme });
        try {
          await tab.getByRole('tab', { name }).click();
          await tab.getByRole('tabpanel').waitFor();
          const { scrollWidth, innerWidth } = await tab.evaluate(measurePageFit);
          assert.ok(scrollWidth <= innerWidth, `${name} ${scheme} 360px: the page scrolls horizontally (${scrollWidth} > ${innerWidth})`);
        } finally {
          await context.close();
        }
      }
    }
  });
}

for (const engine of browserEngines()) {
  test(`agent trace keeps its thinking, tool calls, and task rows behavior in ${engine}`, { timeout: 900_000 }, async (t) => {
    const servers = [await startVariantServer(thinking)];
    let browser;
    try {
      browser = await launchBrowser(engine);
      for (const { url } of servers) await warmUpServer(browser, `${url}/block.html`, '#root > *');
      await thinkingTests(t, browser, servers[0].url);
    } finally {
      await browser?.close();
      for (const server of servers) await server.close();
    }
  });
}
