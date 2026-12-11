import assert from 'node:assert/strict';
import { openBlock, reachableStops, ringWalk, tabWalk } from './pattern-probes.mjs';

// What the pattern-agent-trace-*.test.mjs files share. Each test file picks its own engines.

// Activity's trigger is a native button without a tabindex, which WebKit on macOS does not Tab to.
export const nativeButtons = ['button Thinking Running 2 items', 'button Release prep Running 3 items'];

export const expanded = (locator) => locator.getAttribute('aria-expanded');

/** Walks the tab order in light and dark, each stop with a focus ring that differs from rest. */
export async function walkBothSchemes(browser, url, expected, label, prepare = async () => {}) {
  for (const scheme of ['light', 'dark']) {
    const { context, tab } = await openBlock(browser, url, { scheme });
    try {
      await prepare(tab);
      const seen = await tabWalk(tab, ringWalk(tab), `${label} ${scheme}`);
      assert.deepEqual(seen, reachableStops(browser, expected, nativeButtons), `${label} ${scheme}: Tab visits the controls in this order, by accessible name`);
    } finally {
      await context.close();
    }
  }
}
