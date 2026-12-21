import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, launchBrowser } from './harness.mjs';
import { assertPalettes, below, placeholders, presetDocument, presetFixtures, scoped, unlabelled, valueFamilies } from './placeholder-contrast-probes.mjs';

// Entered and selected values are text: each reaches 4.5:1 with its label in every theme preset, in each scheme
// and contrast, and a selected Select value and its arrow stay readable on a hovered and a focused trigger.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Entered and selected values reach 4.5:1 in every theme preset in each scheme and contrast in ${engine}`, { timeout: 120_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage();
      const shortfalls = [];
      for (const fixture of presetFixtures) {
        await tab.setContent(presetDocument(valueFamilies, fixture));
        await assertPalettes(tab, fixture.scopes);
        await tab.evaluate(() => {
          for (const input of document.querySelectorAll('.muxui-sidebar__search-input')) input.value = 'Docs';
        });
        const rows = (await tab.evaluate(placeholders, { values: true })).filter((row) => row.kind !== 'placeholder').map(scoped);
        // A visible value and a visible label of its own, each, in every family and scope.
        const missing = fixture.scopes.flatMap(({ name }) => Object.keys(valueFamilies).flatMap((family) => ['value', ...(unlabelled.has(family) ? [] : ['label'])]
          .filter((kind) => !rows.some((row) => row.scope === name && row.family === family && row.kind === kind)).map((kind) => `${name} ${family} ${kind}`)));
        assert.deepEqual(missing, [], 'every scope shows every value and label');
        shortfalls.push(...rows.flatMap((row) => below([row], row.scope)));
        // A selected Select value, and its arrow at 3:1, on a hovered and on a keyboard-focused trigger, where the trigger takes
        // another surface, in each scope. Each hover and focus draws several frames, and a frame costs as much as its page
        // is long, so the Selects get a page of their own: in the page above, this took over a minute on a slow machine.
        await tab.setContent(presetDocument({ select: valueFamilies.select }, fixture));
        await assertPalettes(tab, fixture.scopes);
        const selects = fixture.scopes.map(({ name }) => ({ name, trigger: tab.locator(`[data-family="${name}|select"] .muxui-select__trigger`) }));
        const read = async (name, state) => {
          const read = await tab.evaluate(placeholders, { values: true, parts: '.muxui-select__arrow', within: `[data-family="${name}|select"]` });
          const selected = read.filter((row) => row.part === 'muxui-select__value');
          const arrows = read.filter((row) => row.kind === 'part');
          assert.equal(selected.length, 1, `${name}: the ${state} Select shows its value`);
          assert.equal(arrows.length, 1, `${name}: the ${state} Select shows its arrow`);
          shortfalls.push(...below(selected, `${name} ${state}`), ...below(arrows, `${name} ${state}`, 3));
        };
        for (const { name, trigger } of selects) {
          await trigger.hover();
          await read(name, 'hovered');
        }
        // The pointer leaves the Selects, and a key press makes the focus that follows a keyboard's.
        await tab.mouse.move(0, 0);
        await tab.keyboard.press('Shift');
        for (const { name, trigger } of selects) {
          await trigger.focus();
          assert.ok(await trigger.evaluate((element) => element.matches(':focus-visible')), `${name}: the Select trigger shows keyboard focus`);
          await read(name, 'focused');
        }
      }
      assert.deepEqual([...new Set(shortfalls)], []);
    } finally {
      await browser.close();
    }
  });
}
