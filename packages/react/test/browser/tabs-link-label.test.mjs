import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { checkLinkLabels } from './tabs-fixture.mjs';

// A link that carries the tab classes paints a Tab's label in every state (see checkLinkLabels in tabs-fixture.mjs).
// Here the pages that set their scheme by the scheme attribute or by the CSS `color-scheme` property alone;
// tabs-link-label-both.test.mjs holds the pages that set both.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a link that carries the tab classes paints a Tab's label in every state in ${engine}`, { timeout: 120_000 }, (t) => checkLinkLabels(t, engine, ['attribute', 'property']));
}
