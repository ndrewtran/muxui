// ci-shards: 3
// ci-needs: storybook
// The typed API reference keeps a fragment's target in view while Storybook's highlighter and formatter arrive late, until
// the reader scrolls, presses a key or touches the page.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createAuditResources } from './helpers/storybook-server.mjs';
import { assertShareNotEmpty, fileShard, shardOf } from './helpers/test-shard.mjs';
import {
  commandPaletteFragments,
  interruptions,
  lateCaseNames,
  lateLoads,
  typedReferenceSelection,
  typedReferenceSession,
  waitForFragmentShown,
  waitForStableHeight,
} from './helpers/typed-reference-session.mjs';

// Storybook loads its syntax highlighter and formatter on demand, and each code block of the page grows when they arrive: that is the
// late content that moves a fragment's target after the page first shows it. These requests are the ones the proof delays.
const lateContent = /\/sb-vite\/deps\/(?:formatter|syntaxhighlighter)-[^/?]*\.js/u;

// MUXUI_TEST_SHARD=i/n runs one share of the sorted case names; unset, every case runs in the order the helper lists them.
const shard = fileShard(import.meta.filename);
const shardCases = shard ? shardOf(lateCaseNames, shard) : lateCaseNames;
const runs = (name) => shardCases.includes(name);

test('Storybook typed API reference keeps the part or type a fragment names in view while the page loads late, until the reader scrolls', {
  skip: (() => {
    const selection = typedReferenceSelection();
    if (selection.skip) return selection.skip;
    return selection.families.includes('CommandPalette') ? false : 'CommandPalette is outside the selected families';
  })(),
  timeout: 120_000,
}, async (t) => {
  assertShareNotEmpty(shardCases, shard, 'late-content case');
  const resources = createAuditResources(t.signal);
  try {
    const session = await typedReferenceSession(t.signal, resources);
    const { url, ids } = await commandPaletteFragments(session);
    /** A cold load at `id` in which the highlighter and formatter arrive `lateMs` after they are asked for. Resolves once both have and the page has settled. */
    const loadLate = async (id, lateMs) => {
      const page = await session.newPage();
      let arrived = 0;
      await page.route(lateContent, async (route) => {
        await delay(lateMs);
        await route.continue();
      });
      page.on('requestfinished', (request) => { if (lateContent.test(request.url())) arrived += 1; });
      await page.goto(`${url}#${id}`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-typed-reference]').waitFor();
      const arrival = async () => {
        const deadline = Date.now() + lateMs + 20_000;
        while (arrived < 2) {
          if (Date.now() > deadline) throw new Error(`the delayed highlighter and formatter did not arrive (${arrived} of 2)`);
          await delay(50);
        }
        await waitForStableHeight(page);
      };
      return { page, arrival };
    };
    const topOf = (page) => page.evaluate(() => document.getElementById(decodeURIComponent(location.hash.slice(1))).getBoundingClientRect().top);

    // The late content arrives after the page first shows, and the target is still in view once it has.
    for (const { name, kind, lateMs } of lateLoads.filter(({ name }) => runs(name))) {
      const { page, arrival } = await loadLate(ids[kind], lateMs);
      await arrival();
      await waitForFragmentShown(page, `a cold load at a ${kind} fragment with the highlighter ${lateMs} ms late`, 3_000);
      t.diagnostic(`${name}: the target ends ${Math.round(await topOf(page))} px from the top of the viewport`);
      await page.close();
    }

    // A reader who scrolls, presses a key or touches the page is not pulled back to the target by content that arrives after.
    for (const [what, interrupt] of Object.entries(interruptions).filter(([what]) => runs(what))) {
      const { page, arrival } = await loadLate(ids.part, 4_000);
      // The first scroll happens when the page loads, long before the highlighter arrives.
      await page.waitForFunction(() => document.getElementById(decodeURIComponent(location.hash.slice(1))).getBoundingClientRect().top < 400);
      await page.mouse.move(600, 400);
      await interrupt(page);
      await arrival();
      const top = await topOf(page);
      const height = await page.evaluate(() => innerHeight);
      assert.ok(top < -1 || top >= height, `after the reader ${what}, late content does not scroll the page back to the target (it is ${Math.round(top)} px from the top of a ${height} px viewport)`);
      await page.close();
    }
  } finally {
    await resources.close();
  }
});
