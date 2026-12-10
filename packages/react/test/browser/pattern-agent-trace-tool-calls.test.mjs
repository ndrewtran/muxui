import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { assertFits, assertUniqueIds, measurePageFit, openBlock, patternVariant, startVariantServer } from './pattern-probes.mjs';
import { warmUpServer } from './grid-list-probes.mjs';
import { expanded, walkBothSchemes } from './pattern-agent-trace-probes.mjs';

// Cross-engine proof that the agent trace's Tool calls variant, loaded from its canonical catalog source through the
// public `@muxui/react` entry, folds its list and opens a result preview from each chip on hover and focus, shows
// visible focus in light and dark, and never overflows the page horizontally down to 360 and 390 (E-BL1-04).
// It keeps the block's one top-level test title per engine, as do its sibling pattern-agent-trace-*.test.mjs files.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const toolCalls = await patternVariant('agent-trace', 'tool-calls');

async function toolCallsTests(t, browser, url) {
  await t.test('tool calls: folds the list and opens a preview from each chip on focus and hover', async () => {
    const { context, tab, errors } = await openBlock(browser, url);
    try {
      const header = tab.getByRole('button', { name: '4 steps' });
      const chip = (name) => tab.getByRole('button', { name, exact: true });
      await chip('rollout.tsx').waitFor();
      assert.equal(await expanded(header), 'true');
      // The header rests as plain text, with no fill of its own.
      assert.equal(await header.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
      assert.equal(await header.locator('.calls-title').getAttribute('data-open'), 'true');
      await header.click();
      await chip('rollout.tsx').waitFor({ state: 'hidden' });
      assert.equal(await header.locator('.calls-title').getAttribute('data-open'), 'false');
      await header.press('Enter');
      await chip('rollout.tsx').waitFor({ state: 'visible' });

      // Hover opens a preview after its delay and leaving closes it. React Aria ignores hover until the page has seen a pointer press.
      await tab.mouse.click(1000, 700);
      await chip('run-checks release').hover();
      const build = tab.getByRole('dialog', { name: 'Check the release preview' });
      await build.waitFor({ state: 'visible', timeout: 4000 });
      assert.match(await build.textContent(), /All checks passed/u);
      await tab.mouse.move(2, 2);
      await build.waitFor({ state: 'hidden', timeout: 4000 });

      // Keyboard focus opens the preview and Escape closes it, leaving focus on the chip.
      await chip('Ordering the rollout steps').focus();
      await tab.keyboard.press('Tab');
      const preview = tab.getByRole('dialog', { name: 'Update the page preview' });
      await preview.waitFor({ state: 'visible' });
      assert.match(await preview.textContent(), /export function Rollout/u);
      await tab.keyboard.press('Escape');
      await preview.waitFor({ state: 'hidden' });
      assert.equal(await tab.evaluate(() => document.activeElement.textContent), 'rollout.tsx');

      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('tool calls: walks every control in order in light and dark', async () => {
    await walkBothSchemes(browser, url, [
      'button 4 steps',
      'button Ordering the rollout steps',
      'button rollout.tsx',
      'button run-checks release',
      'button timeline.png',
    ], 'tool calls');
  });

  await t.test('tool calls: two instances share no ids', async () => {
    await assertUniqueIds(browser, url, 'tool calls');
  });

  await t.test('tool calls: never scrolls the page horizontally, and keeps a long chip inside the row', async () => {
    await assertFits(browser, url, '.calls', 'tool calls');
    const { context, tab } = await openBlock(browser, url, { width: 360 });
    try {
      await tab.getByRole('button', { name: 'Ordering the rollout steps' }).focus();
      await tab.getByRole('dialog', { name: 'Sketch a plan preview' }).waitFor();
      const { scrollWidth, innerWidth } = await tab.evaluate(measurePageFit);
      assert.ok(scrollWidth <= innerWidth, `360px with a preview open: the page scrolls horizontally (${scrollWidth} > ${innerWidth})`);
    } finally {
      await context.close();
    }
  });
}

for (const engine of browserEngines()) {
  test(`agent trace keeps its thinking, tool calls, and task rows behavior in ${engine}`, { timeout: 120_000 }, async (t) => {
    const servers = [await startVariantServer(toolCalls)];
    let browser;
    try {
      browser = await launchBrowser(engine);
      for (const { url } of servers) await warmUpServer(browser, `${url}/block.html`, '#root > *');
      await toolCallsTests(t, browser, servers[0].url);
    } finally {
      await browser?.close();
      for (const server of servers) await server.close();
    }
  });
}
