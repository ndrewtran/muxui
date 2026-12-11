import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { checkLinkLabels } from './tabs-fixture.mjs';

// A link that carries the tab classes paints a Tab's label in every state (see checkLinkLabels in tabs-fixture.mjs).
// Here the pages that set their scheme by both the scheme attribute and the CSS `color-scheme` property;
// tabs-link-label.test.mjs holds the pages that set one of them.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a link that carries the tab classes paints a Tab's label in every state in ${engine}`, { timeout: 120_000 }, (t) => checkLinkLabels(t, engine, ['both']));
}
