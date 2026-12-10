import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { assertPalettes, below, disabledColour, disabledDocument, disabledFamilies, documentFor, families, ownColourFamilies, placeholders, presetDocument, presetFixtures, presets, same, scoped } from './placeholder-contrast-probes.mjs';

// Enabled placeholder text is text: it reaches 4.5:1 against the field surface it is drawn on, in both schemes of the
// default theme and of every theme preset (WCAG 1.4.3). Disabled fields are exempt and keep their own colours.
// Here the server-rendered fields: the default theme's in light and dark, the placeholders with a colour of their
// own, every theme preset in each scheme and contrast, and the disabled placeholders, which keep the colour each
// family drew them in before, in both schemes and in presets.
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

  test(`Disabled placeholders keep the colour each family drew them in before in both schemes and in presets in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const changed = [];
      const compare = (rows, scheme, preset, label) => {
        for (const { family, part, painted } of rows) {
          const want = disabledColour(family, scheme, preset);
          if (!same(painted, want)) changed.push(`${label} ${family} ${part}: ${JSON.stringify(painted)}, wants ${JSON.stringify(want)}`);
        }
      };
      for (const scheme of ['light', 'dark']) {
        await tab.setContent(disabledDocument(scheme));
        const rows = await tab.evaluate(placeholders);
        assert.deepEqual(Object.keys(disabledFamilies).filter((family) => !rows.some((row) => row.family === family)), [], `${scheme}: every disabled family shows a placeholder`);
        compare(rows, scheme, null, scheme);
      }
      // A preset without a scheme of its own follows the scheme around it, so its disabled placeholders take that scheme's roles
      // from the preset: under a dark page the dark preset's neutral step 50, step 60 for MultiSelect, fixed step 60 for
      // ColorField, NumberField and the date and time fields, and step 40 for the Sidebar search. An unknown ID, or a preset
      // without themes.css, takes the default theme's.
      for (const fixture of presetFixtures) {
        const nested = fixture.scopes.filter((scope) => scope.nested);
        await tab.setContent(presetDocument(disabledFamilies, { ...fixture, scopes: nested }));
        await assertPalettes(tab, nested);
        const rows = (await tab.evaluate(placeholders)).map(scoped);
        assert.deepEqual(nested.filter(({ name }) => !Object.keys(disabledFamilies).every((family) => rows.some((row) => row.scope === name && row.family === family))).map(({ name }) => name), [], 'every scope shows every disabled family');
        for (const { name, scheme, preset } of nested) compare(rows.filter((row) => row.scope === name), scheme, preset, name);
      }
      assert.deepEqual([...new Set(changed)], []);
    } finally {
      await browser.close();
    }
  });

  test(`Placeholders follow every theme preset's role and reach 4.5:1 in each scheme and contrast in ${engine}`, { timeout: 180_000 }, async () => {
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
