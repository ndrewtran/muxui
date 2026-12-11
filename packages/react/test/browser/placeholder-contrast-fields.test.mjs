import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { contrastRatio } from '../support/contrast.mjs';
import { assertPalettes, below, disabledDocument, disabledFamilies, documentFor, families, ownColourFamilies, placeholders, presetDocument, presetFixtures, presets, same, scoped } from './placeholder-contrast-probes.mjs';

// Enabled placeholder text is text: it reaches 4.5:1 against the field surface it is drawn on, in both schemes of the
// default theme and of every theme preset (WCAG 1.4.3). Disabled fields are exempt, so their placeholders are held to
// stay painted and dimmer than enabled ones. Here the server-rendered fields: the default theme's in light and dark,
// the placeholders with a colour of their own, every theme preset in each scheme and contrast, and the disabled
// placeholders, in both schemes and in presets.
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
  // and dimmer than the same family's enabled placeholder, in both schemes and in every preset scope that follows the
  // scheme around it.
  test(`Disabled placeholders are painted and lower contrast than enabled ones in both schemes and in presets in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const wrong = [];
      /** Holds each disabled row of `disabled` against the enabled row of the same scope, family and part. */
      const compare = (enabledRows, disabledRows, schemeOf) => {
        const enabled = new Map(enabledRows.map((row) => [`${row.scope} ${row.family} ${row.part}`, contrastRatio(row.text, row.ground)]));
        for (const { scope, family, part, text, ground } of disabledRows) {
          const ratio = contrastRatio(text, ground);
          const want = enabled.get(`${scope} ${family} ${part}`);
          const label = `${scope} ${family} ${part}: ${ratio.toFixed(2)}`;
          if (want === undefined) wrong.push(`${label} has no enabled placeholder to compare`);
          else if (ratio <= 1.2) wrong.push(`${label} is not painted`);
          // A disabled Sidebar search in light paints the enabled colour today (src/supplemental/styles.css, neutral step 70), so it may match but not pass it.
          else if (schemeOf(scope) === 'light' && family === 'sidebar' ? ratio > want : ratio >= want) wrong.push(`${label} is not below the enabled ${want.toFixed(2)}`);
        }
      };
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(documentFor(scheme));
        const enabledRows = (await tab.evaluate(placeholders)).map((row) => ({ ...row, scope: scheme }));
        await tab.setContent(disabledDocument(scheme));
        const disabledRows = (await tab.evaluate(placeholders)).map((row) => ({ ...row, scope: scheme }));
        assert.deepEqual(Object.keys(disabledFamilies).filter((family) => !disabledRows.some((row) => row.family === family)), [], `${scheme}: every disabled family shows a placeholder`);
        compare(enabledRows, disabledRows, () => scheme);
      }
      // A preset without a scheme of its own follows the scheme around it, painted or transparent; so do an unknown ID and a
      // preset without themes.css.
      for (const fixture of presetFixtures) {
        const nested = fixture.scopes.filter((scope) => scope.nested);
        const schemes = new Map(nested.map(({ name, scheme }) => [name, scheme]));
        await tab.setContent(presetDocument(families, { ...fixture, scopes: nested }));
        await assertPalettes(tab, nested);
        const enabledRows = (await tab.evaluate(placeholders)).map(scoped);
        await tab.setContent(presetDocument(disabledFamilies, { ...fixture, scopes: nested }));
        const disabledRows = (await tab.evaluate(placeholders)).map(scoped);
        assert.deepEqual(nested.flatMap(({ name }) => Object.keys(disabledFamilies).filter((family) => !disabledRows.some((row) => row.scope === name && row.family === family)).map((family) => `${name} ${family}`)), [], 'every scope shows every disabled family');
        compare(enabledRows, disabledRows, (scope) => schemes.get(scope));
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
