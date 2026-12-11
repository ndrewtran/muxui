import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { renderCatalogExamples } from '../support/catalog-example-renders.mjs';
import { stylingFor } from '../support/styling-reference.mjs';
import { repositoryRoot } from './harness.mjs';
import { browser, contrasts, facts, measure, readRecord, shortfalls } from './styling-recipes-fixture.mjs';

// The sweep: every step the generator makes, for every family, applied to the real stylesheet in light and dark
// (the fixtures and their rationale are in styling-recipes-fixture.mjs).

// ---------------------------------------------------------------------------------------------------------------------------
// Every family: a step the generator makes is a step that changes something. No fixture table; the 18 above are the gate for what
// each category shows, and this is the check that no other family's recipe claims an effect its Basic example does not have.
// ---------------------------------------------------------------------------------------------------------------------------

test('every family\'s recipe changes what it says it changes, in light and dark', { timeout: 120_000 }, async () => {
  const slugs = (await readdir(resolve(repositoryRoot, 'catalog/components'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const everything = await renderCatalogExamples(slugs);
  const all = everything.map(({ family, source, html }) => ({ family, source, html }));
  const unchanged = [];
  const unreadable = [];
  const kinds = { text: 0, mark: 0, fill: 0 };
  let steps = 0;
  const page = await browser.newPage();
  try {
    for (const slug of slugs) {
      const examples = all.filter(({ family }) => family === slug).map(({ source }) => ({ source: { content: source } }));
      const recipe = stylingFor({ slug, artifact: await readRecord(slug), examples, facts, observations: all }).recipe;
      assert.ok(recipe.steps.length > 0, `${slug}: nonempty recipe`);
      if (!recipe.preview) continue; // Visible portal targets are proved by the dedicated live test below.
      const html = all.find(({ source }) => source === examples[0].source.content).html;
      for (const scheme of ['light', 'dark']) {
        const results = await measure(page, { html, rules: recipe.rules, steps: recipe.steps, scheme });
        for (const [index, step] of recipe.steps.entries()) {
          steps += 1;
          const { bare, scoped } = results[index];
          if (bare === null || scoped === null || bare === scoped) unchanged.push(`${slug} ${scheme}: ${step.declaration} on ${step.target} (${JSON.stringify([bare, scoped])})`);
        }
        // A token step that paints a color must leave everything it paints under the contrast guard.
        const tokenSteps = recipe.steps.filter(({ kind }) => kind === 'token');
        const measured = tokenSteps.length > 0 ? await contrasts(page, { html, rules: recipe.rules, steps: tokenSteps, scheme }) : [];
        for (const [index, step] of tokenSteps.entries()) {
          for (const { kind } of measured[index]?.readings ?? []) kinds[kind] += 1;
          unreadable.push(...shortfalls(measured[index]?.readings ?? [], `${slug} ${scheme}: ${step.declaration} on ${step.target}`));
        }
      }
    }
  } finally {
    await page.close();
  }
  assert.deepEqual(unchanged, []);
  assert.deepEqual(unreadable, [], `every element a color step paints keeps the contrast guard: text 1.5x the WCAG rule for its size and weight, a mark or a fill that holds no text 3:1, nothing lower than it was`);
  // The readings: every element each color step paints, in light and in dark.
  assert.deepEqual(kinds, { text: 20, mark: 6, fill: 6 }, 'readings: TagGroup\'s three tags and Badge\'s two brand badges under both their steps, then the mark and the fill of Checkbox, CheckboxField and IconButton, in two color schemes');
  assert.equal(steps, 306, 'steps measured in 85 Basic examples, each in two color schemes; four visible portal recipes have live proof');
});
