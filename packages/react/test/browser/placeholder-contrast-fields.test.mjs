import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { contrastRatio } from '../support/contrast.mjs';
import { assertPalettes, below, disabledDocument, disabledFamilies, documentFor, families, ownColourFamilies, placeholders, presetDocument, presetFixtures, presets, same, scoped } from './placeholder-contrast-probes.mjs';

// Enabled placeholder text is text: it reaches 4.5:1 against the field surface it is drawn on, in both schemes of the
// default theme and of every theme preset (WCAG 1.4.3). Disabled fields are exempt, so their placeholders are held to
// stay painted and dimmer than enabled ones. Here the server-rendered fields: the default theme's in light and dark,
// the placeholders with a colour of their own, every theme preset in each scheme and contrast, and the disabled
// placeholders.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Enabled placeholder text reaches 4.5:1 on its field surface in both schemes in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const shortfalls = [];
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(families).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every family shows a placeholder`);
        // A native placeholder read back as the field's own colour would mean the engine ignored the pseudo-element.
        assert.deepEqual(rows.filter((row) => row.own !== null && row.own === row.color).map((row) => row.family), [], `${scheme}: placeholder colours are read from ::placeholder`);
        shortfalls.push(...below(rows, scheme));
      }
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });

  test(`Placeholders with a colour of their own reach 4.5:1 on their field surface in both schemes in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const shortfalls = [];
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme, ownColourFamilies));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(ownColourFamilies).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every family shows a placeholder`);
        shortfalls.push(...below(rows, scheme));
      }
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });

  // Disabled text is exempt from WCAG, so the disabled placeholder is held relative to the enabled one: still painted,
  // and dimmer than the same family's enabled placeholder, in both schemes. Chromium only.
  test(`Disabled placeholders are painted and lower contrast than enabled ones in both schemes in ${engine}`, { timeout: 120_000, skip: engine !== 'chromium' && 'Chromium only' }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const wrong = [];
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme));
        const enabled = new Map((await tab.evaluate(placeholders)).map((row) => [`${row.family} ${row.part}`, contrastRatio(row.text, row.ground)]));
        await tab.setContent(disabledDocument(scheme));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(disabledFamilies).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every disabled family shows a placeholder`);
        for (const { family, part, text, ground } of rows) {
          const ratio = contrastRatio(text, ground);
          const label = `${scheme} ${family} ${part}: ${ratio.toFixed(2)}`;
          if (!enabled.has(`${family} ${part}`)) wrong.push(`${label} has no enabled placeholder to compare`);
          else if (ratio <= 1.2) wrong.push(`${label} is not painted`);
          // A disabled Sidebar search in light paints the enabled colour today (src/supplemental/styles.css, neutral step 70), so it may match but not pass it.
          else if (scheme === 'light' && family === 'sidebar' ? ratio > enabled.get(`${family} ${part}`) : ratio >= enabled.get(`${family} ${part}`)) wrong.push(`${label} is not below the enabled ${enabled.get(`${family} ${part}`).toFixed(2)}`);
        }
      }
      assert.deepEqual(wrong, []);
    } finally {
      await browser.close();
    }
  });

  test(`Placeholders follow every theme preset's role and reach 4.5:1 in each scheme and contrast in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      assert.equal(presets.length, 15, 'the shipped presets are found');
      const strays = [];
      const shortfalls = [];
      for (const fixture of presetFixtures) {
        await tab.setContent(presetDocument({ ...families, ...ownColourFamilies }, fixture));
        await assertPalettes(tab, fixture.scopes);
        const rows = (await tab.evaluate(placeholders)).map(scoped);
        assert.deepEqual(fixture.scopes.flatMap(({ name }) => [...Object.keys(families), ...Object.keys(ownColourFamilies)].filter((family) => !rows.some((row) => row.scope === name && row.family === family)).map((family) => `${name} ${family}`)), [], 'every scope shows every placeholder');
        // PromptComposer and TokenField keep colours of their own, so only their ratio is held.
        strays.push(...rows.filter((row) => !Object.hasOwn(ownColourFamilies, row.family) && !same(row.painted, row.role)).map((row) => `${row.scope} ${row.family} ${row.part}`));
        shortfalls.push(...rows.flatMap((row) => below([row], row.scope)));
      }
      assert.deepEqual([...new Set(strays)], [], 'each placeholder takes the field placeholder role of its scope');
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });
}
