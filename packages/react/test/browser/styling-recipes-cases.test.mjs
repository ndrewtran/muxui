import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Button } from '../../generated/index.mjs';
import { renderCatalogExamples } from '../support/catalog-example-renders.mjs';
import { cascadeCases, claimsStep } from '../support/cascade-cases.mjs';
import { requiredContrast } from '../support/contrast.mjs';
import { stylingFor } from '../support/styling-reference.mjs';
import { awaitFontsAndFrames, pageShell, repositoryRoot, startServer } from './harness.mjs';
import { basicHtml, browser, computedOf, contrasts, facts, fixtures, measure, observations, ratiosOf, readRecord, recipeOf, stylesheet } from './styling-recipes-fixture.mjs';

// The recipes of the 18 chosen families in Chromium, the control, the cascade model's hypothetical stylesheets, the
// contrast guard, portals and the previously empty recipes (the fixtures and their rationale are in
// styling-recipes-fixture.mjs; the every-family sweep is in styling-recipes-sweep.test.mjs).

for (const [category, list] of fixtures) {
  test(`recipes work in Chromium, light and dark: ${category}`, { timeout: 120_000 }, async () => {
    const page = await browser.newPage();
    try {
      for (const fixture of list) {
        const recipe = await recipeOf(fixture.slug);
        // The generated recipe is the fixture's: kind, declaration, target, property and scope of every step, in order.
        assert.deepEqual(recipe.steps.map((step) => [step.kind, step.declaration, step.target, step.property, step.scope]), fixture.steps, `${fixture.slug}: the generated steps are the fixture`);
        if (!recipe.preview) {
          assert.ok(recipe.steps.every(({ scope }) => scope === 'document'));
          continue;
        }
        if (fixture.steps.length === 0) {
          assert.equal(recipe.rules, '', `${fixture.slug}: no steps, no rules`);
          assert.ok(recipe.notes.length > 0, `${fixture.slug}: it says why`);
          continue;
        }
        for (const scheme of ['light', 'dark']) {
          const results = await measure(page, { html: basicHtml(fixture.slug), rules: recipe.rules, steps: recipe.steps, scheme });
          for (const [index, step] of recipe.steps.entries()) {
            const { bare, scoped } = results[index];
            const label = `${fixture.slug} ${scheme}: ${step.declaration} on ${step.target}`;
            assert.ok(bare !== null && scoped !== null, `${label}: the target exists in the Basic example, bare and scoped`);
            assert.notEqual(scoped, bare, `${label}: ${step.property} changed (${bare})`);
            if (step.kind === 'token') {
              const value = step.declaration.split(': ')[1];
              assert.equal(scoped, await computedOf(page, step.property, value), `${label}: ${step.property} is the value the recipe assigned`);
            }
          }
        }
      }
    } finally {
      await page.close();
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------------
// Negative controls: the three Button roles that no Mux rule read before this stage.
// ---------------------------------------------------------------------------------------------------------------------------

test('control: the three Button roles change a primary Button on the real stylesheet and change nothing once their reads are removed', { timeout: 120_000 }, async () => {
  const roles = [
    { token: 'background', cssProperty: 'background-color', value: '#7c3aed', before: 'rgb(2, 87, 104)', after: 'rgb(124, 58, 237)' },
    { token: 'foreground', cssProperty: 'color', value: '#123456', before: 'rgb(230, 240, 240)', after: 'rgb(18, 52, 86)' },
    { token: 'radius', cssProperty: 'border-top-left-radius', value: '24px', before: '8px', after: '24px' },
  ];
  const wrapperStyle = roles.map(({ token, value }) => `--muxui-component-button-${token}: ${value}`).join('; ');
  const removed = roles.reduce((css, { token }) => css.replaceAll(`var(--muxui-component-button-${token}`, `var(--muxui-gone-button-${token}`), stylesheet);
  for (const { token } of roles) {
    const read = `var(--muxui-component-button-${token}`;
    assert.ok(stylesheet.includes(read) && !removed.includes(read), `${token}: the real stylesheet reads the role and the mutant does not`);
  }
  const steps = roles.map(({ cssProperty }) => ({ target: '.muxui-button', property: cssProperty, scope: 'wrapper' }));
  // The default Button is primary, which is the variant these roles drive; the Basic example's danger Button is not.
  const html = renderToString(React.createElement(Button, null, 'Save'));
  assert.match(html, /data-muxui-variant="primary"/u);
  const page = await browser.newPage();
  try {
    const real = await measure(page, { html, rules: '', steps, scheme: 'light', wrapperStyle });
    const mutant = await measure(page, { html, rules: '', steps, scheme: 'light', css: removed, wrapperStyle });
    for (const [index, role] of roles.entries()) {
      assert.deepEqual([real[index].bare, real[index].scoped], [role.before, role.after], `${role.token}: the real stylesheet reads the role`);
      assert.deepEqual([mutant[index].bare, mutant[index].scoped], [role.before, role.before], `${role.token}: a stylesheet that does not read the role ignores it`);
    }
    // The Basic example's danger Button is the case the generator leaves the colors out for: the same wrapper changes only its radius.
    const danger = await measure(page, { html: basicHtml('button'), rules: '', steps, scheme: 'light', wrapperStyle });
    assert.deepEqual(danger.map(({ bare, scoped }) => bare !== scoped), [false, false, true], 'a danger Button ignores the background and foreground roles and follows the radius');
  } finally {
    await page.close();
  }
});

// ---------------------------------------------------------------------------------------------------------------------------
// The cascade model against the browser: the orders, conditions, fallbacks, shadows and shorthands of support/cascade-cases.mjs.
// ---------------------------------------------------------------------------------------------------------------------------

test('the cascade model agrees with Chromium on orders, conditions, fallbacks, shadows and shorthands: it claims a step only where the role changes the target', { timeout: 120_000 }, async () => {
  const artifacts = new Map(await Promise.all(['button', 'checkbox', 'text-field'].map(async (slug) => [slug, await readRecord(slug)])));
  const page = await browser.newPage();
  try {
    // The unmutated stylesheet: the role moves the radius of the Basic example's danger Button, and the generator claims it.
    const [real] = await measure(page, { html: basicHtml('button'), rules: '', steps: [{ target: '.muxui-button', property: 'border-top-left-radius', scope: 'wrapper' }], scheme: 'light', wrapperStyle: '--muxui-component-button-radius: 24px' });
    assert.deepEqual([real.bare, real.scoped], ['8px', '24px']);
    for (const one of cascadeCases) {
      const { name, family, role, value, target, property, change, markup = (html) => html, claims, changes } = one;
      const [seen] = await measure(page, { html: markup(basicHtml(family)), rules: '', steps: [{ target, property, scope: 'wrapper' }], scheme: 'light', css: change(stylesheet), wrapperStyle: `${role}: ${value}` });
      assert.ok(seen.bare !== null, `${name}: the target exists`);
      assert.equal(seen.bare !== seen.scoped, changes, `${name}: Chromium ${JSON.stringify(seen)}`);
      const claimed = await claimsStep(one, { root: repositoryRoot, artifact: artifacts.get(family), observations });
      assert.equal(claimed, claims, `${name}: the generator`);
      assert.ok(!claimed || seen.bare !== seen.scoped, `${name}: a claimed step changes the target`);
    }
    // TextField's label: the reader holds on the Basic example, and the same wrapper role does nothing once the field is invalid.
    const labels = [{ target: '.muxui-field-label', property: 'color', scope: 'wrapper' }];
    const label = '--muxui-component-textfield-label: rgb(200, 0, 0)';
    const [valid] = await measure(page, { html: basicHtml('text-field'), rules: '', steps: labels, scheme: 'light', wrapperStyle: label });
    assert.notEqual(valid.bare, valid.scoped, 'the role changes the Basic example\'s label');
    assert.equal(valid.scoped, 'rgb(200, 0, 0)');
    const invalidHtml = basicHtml('text-field').replace('class="muxui-text-field"', 'class="muxui-text-field" data-muxui-state-invalid=""');
    assert.notEqual(invalidHtml, basicHtml('text-field'));
    const [invalid] = await measure(page, { html: invalidHtml, rules: '', steps: labels, scheme: 'light', wrapperStyle: label });
    assert.equal(invalid.bare, invalid.scoped, 'an invalid field keeps the feedback color');
  } finally {
    await page.close();
  }
});

test('the rule the guard holds text to: 4.5:1 for normal text, 3:1 for large text and for a glyph, by the element\'s own size and weight', () => {
  const rule = (fontSize, fontWeight, text = true) => requiredContrast({ text, fontSize, fontWeight });
  assert.deepEqual([rule(13.33, 400), rule(13.33, 500), rule(16, 400), rule(18.65, 700), rule(18.66, 400), rule(23.99, 400), rule(18.66, 699)], [4.5, 4.5, 4.5, 4.5, 4.5, 4.5, 4.5], 'normal text');
  assert.deepEqual([rule(18.66, 700), rule(19, 700), rule(24, 400), rule(32, 500)], [3, 3, 3, 3], 'large text: 24px, or 18.66px when bold');
  assert.deepEqual([rule(13.33, 400, false), rule(16, 500, false)], [3, 3], 'a glyph holds no text');
});

test('the contrast guard has teeth: the colors the recipe once assigned are rejected, on every element they paint, and what it assigns now is not', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  try {
    const readingsOf = async (slug, rules, steps, scheme) => (await contrasts(page, { html: basicHtml(slug), rules, steps, scheme })).map((measured) => ratiosOf(measured.readings));
    const entriesOf = async (slug, rules, step, scheme) => (await readingsOf(slug, rules, [step], scheme))[0];
    const lowestOf = (entries) => entries.reduce((lowest, entry) => (entry.ratio < lowest.ratio ? entry : lowest));
    const round = (entries) => entries.map(({ ratio }) => Number(ratio.toFixed(2)));
    const missed = (entries) => entries.filter(({ ratio, bar }) => ratio < bar);

    // DataDiff's removed rows in the opaque teal the palette once had: 13.3px text at 3.05:1 on the light page and 3.36:1 on the dark.
    // The old guard asked 3:1 and passed them; the rule for 13.3px text is 4.5:1.
    const removed = { target: ".muxui-data-diff__row[data-muxui-change='removed']", property: 'background-color' };
    const tealRows = '.my-scope { --muxui-component-datadiff-removed-background: #287f72; }';
    for (const [scheme, expected] of [['light', 3.05], ['dark', 3.36]]) {
      const cells = (await entriesOf('data-diff', tealRows, removed, scheme)).filter(({ label }) => label.startsWith('td'));
      assert.equal(cells.length, 4, 'two cells in each of two removed rows');
      assert.ok(cells.every(({ ratio, required, fontSize }) => required === 4.5 && Math.abs(ratio - expected) < 0.02 && Math.abs(fontSize - 13.3) < 0.05), `${scheme}: 13.3px text at ${expected}:1`);
      assert.ok(cells.every(({ ratio, required }) => ratio >= 3 && ratio < required), 'a 3:1 guard accepts it and the rule rejects it');
    }
    // White rows under the dark scheme's light text (the colors once assigned by position) are under 3:1 too.
    const white = await entriesOf('data-diff', '.my-scope { --muxui-component-datadiff-removed-background: #ffffff; }', removed, 'dark');
    assert.ok(lowestOf(white).ratio < 3, 'white rows under the dark scheme\'s light text');

    // DataDiff's tints (the palette's surfaces): the text cells keep their contrast, but the + and - are text a reader sees and are read,
    // though they are `aria-hidden` (the screen reader has "Added row"). Each is lowered below what the shipped example gives it.
    const tints = '.my-scope { --muxui-component-datadiff-added-background: #7e62c940; --muxui-component-datadiff-removed-background: #287f7240; }';
    const rows = [{ target: ".muxui-data-diff__row[data-muxui-change='added']", property: 'background-color' }, removed];
    for (const [scheme, lowered] of [['light', [[1.55, 1.94], [3.34, 3.94], [3.34, 3.94]]], ['dark', [[6.13, 6.98], [6.44, 7.19], [6.44, 7.19]]]]) {
      const measured = await contrasts(page, { html: basicHtml('data-diff'), rules: tints, steps: rows, scheme });
      const entries = measured.flatMap((one) => ratiosOf(one.readings));
      const glyphs = entries.filter(({ label }) => label.startsWith('span.muxui-data-diff__change'));
      assert.deepEqual(glyphs.map(({ label }) => label.at(-2)), ['+', '−', '−'], 'the three marks are read');
      assert.deepEqual(missed(entries), glyphs, `${scheme}: only the marks miss`);
      assert.deepEqual(glyphs.map(({ ratio, was }) => [Number(ratio.toFixed(2)), Number(was.toFixed(2))]), lowered, `${scheme}: the marks, lowered by the tints`);
      assert.deepEqual(measured.flatMap(({ unseen }) => unseen).sort(), ['span.muxui-data-diff__sr-only "Added row, Outli"', 'span.muxui-data-diff__sr-only "Removed row, Cor"', 'span.muxui-data-diff__sr-only "Removed row, Gut"'], 'the screen-reader twins have no box, and are not read');
    }

    // The bar is the rule with its margin, or no lower than the element was when it was under that already. A white tint raises the marks on
    // the light page (the + from 1.94:1 to 2.17:1, still under the rule, and not a miss); on the dark page it lowers them from 7.0:1 to 3.6:1.
    const lightening = '.my-scope { --muxui-component-datadiff-added-background: #ffffff40; --muxui-component-datadiff-removed-background: #ffffff40; }';
    const lightRows = (await contrasts(page, { html: basicHtml('data-diff'), rules: lightening, steps: rows, scheme: 'light' })).flatMap((one) => ratiosOf(one.readings));
    assert.deepEqual(missed(lightRows), [], 'light: nothing is lowered');
    const lightMarks = lightRows.filter(({ label }) => label.startsWith('span.muxui-data-diff__change'));
    assert.ok(lightMarks.every(({ ratio, was }) => ratio > was) && lightMarks[0].ratio < lightMarks[0].required, 'light: the marks are raised, and the + is still under the rule');
    const darkRows = (await contrasts(page, { html: basicHtml('data-diff'), rules: lightening, steps: rows, scheme: 'dark' })).flatMap((one) => ratiosOf(one.readings));
    assert.ok(missed(darkRows).some(({ label }) => label.startsWith('span.muxui-data-diff__change')), 'dark: the marks are lowered');

    // DisclosureGroup's tint: every item is read, and only the fourth, whose panel is open, misses (16px muted text with 5.7:1 on the
    // light page and 8.4:1 on the dark to start with). A guard that read the first item only would pass it.
    const item = { target: '.muxui-disclosure-group > .muxui-disclosure', property: 'background-color' };
    for (const [scheme, shown] of [['light', [3.82, 5.72]], ['dark', [5.75, 8.36]]]) {
      const entries = await entriesOf('disclosure-group', '.my-scope { --muxui-component-disclosuregroup-background: #7e62c960; }', item, scheme);
      assert.deepEqual([...new Set(entries.map(({ match }) => match))], [0, 1, 2, 3, 4, 5], 'all six items are read');
      assert.deepEqual(missed(entries).map(({ match }) => match), [3], `${scheme}: only the open item misses`);
      assert.deepEqual(missed(entries).map(({ ratio, was }) => [Number(ratio.toFixed(2)), Number(was.toFixed(2))]), [shown]);
      assert.deepEqual(missed(entries.filter(({ match }) => match === 0)), [], 'the first item passes');
    }

    // Switch's thumb in the mid-tone the palette once gave a part: 1.7:1 against the light track and 1.3:1 against the dark, where the
    // thumb it replaces has 7.0:1 and 4.5:1. The track is the label's `::before`, which is why the guard lists it.
    const thumb = { target: '.muxui-switch[data-muxui-state-selected] .muxui-switch__indicator', property: 'background-color' };
    for (const [scheme, shown] of [['light', [1.75, 7.05]], ['dark', [1.31, 4.55]]]) {
      const entries = await entriesOf('switch', '.my-scope { --muxui-component-switch-selected-thumb: #7e62c9; }', thumb, scheme);
      assert.deepEqual(missed(entries).map(({ kind, ratio, was }) => [kind, Number(ratio.toFixed(2)), Number(was.toFixed(2))]), [['fill', ...shown]], `${scheme}: the thumb on its track`);
    }

    // Checkbox's box in the navy the pair once had: white on it is 16:1, but the box is 1.19:1 against the dark page, where the box it
    // replaces has 5.3:1, so a selected Checkbox disappears. The violet pair stands apart from the page and carries the mark.
    const box = (checkbox) => [checkbox.steps.find(({ property }) => property === 'border-top-color'), checkbox.steps.find(({ property }) => property === 'color')];
    const navyBox = '.my-scope { --muxui-component-checkbox-selected-background: #1e1b4b; --muxui-component-checkbox-selected-foreground: #ffffff; }';
    const checkbox = await recipeOf('checkbox');
    for (const [scheme, navy, violet] of [['light', [14.17, 15.99], [4.16, 4.69]], ['dark', [1.19, 15.99], [4.05, 4.69]]]) {
      const [fill, mark] = await readingsOf('checkbox', navyBox, box(checkbox), scheme);
      assert.deepEqual([...round(fill), ...round(mark)], navy, `${scheme}: navy fill, then its mark`);
      assert.deepEqual(missed([...fill, ...mark]).map(({ kind }) => kind), scheme === 'dark' ? ['fill'] : [], `${scheme}: only the dark page misses`);
      const [fillNow, markNow] = await readingsOf('checkbox', checkbox.rules, box(checkbox), scheme);
      assert.deepEqual([...round(fillNow), ...round(markNow)], violet, `${scheme}: what the recipe assigns now`);
      assert.deepEqual(missed([...fillNow, ...markNow]), []);
      assert.deepEqual([...fillNow, ...markNow].map(({ kind, required }) => [kind, required]), [['fill', 3], ['mark', 3]], 'a part that holds no text is held to 3:1');
    }

    // TextField's label in the mid-tone the palette once had: 13.3px at 4.16:1 on the light page and 4.05:1 on the dark, the best any
    // fixed color can do on both (see the static palette test).
    const label = { target: ':where(.muxui-text-field):not([data-muxui-state-invalid]) .muxui-field-label', property: 'color' };
    const violet = '.my-scope { --muxui-component-textfield-label: #7e62c9; }';
    for (const scheme of ['light', 'dark']) {
      const [entry] = await entriesOf('text-field', violet, label, scheme);
      assert.ok(entry.required === 4.5 && entry.ratio >= 3 && entry.ratio < 4.5, `${scheme}: ${entry.ratio.toFixed(2)} is under the 4.5:1 rule for ${entry.fontSize}px text and over a 3:1 guard`);
    }
    // The rule follows the element's own size and weight: the same color on the same label is enough once the label is large.
    const sized = async (declaration) => (await entriesOf('text-field', `${violet} .my-scope .muxui-field-label { ${declaration} }`, label, 'light'))[0];
    assert.equal((await sized('font-size: 24px')).required, 3);
    assert.equal((await sized('font-size: 19px; font-weight: 700')).required, 3);
    assert.equal((await sized('font-size: 18px; font-weight: 700')).required, 4.5);
    assert.equal((await sized('font-size: 23px; font-weight: 400')).required, 4.5);
    // Text drawn on the page's canvas is measured against the scheme's canvas: navy reads on the light one and not on the dark one, so a
    // page that is not themed would let it pass.
    const switchLabel = { target: '.muxui-switch__label', property: 'color' };
    const navy = '.my-scope { --muxui-component-switch-label: #1e1b4b; }';
    assert.ok(lowestOf(await entriesOf('switch', navy, switchLabel, 'light')).ratio >= 4.5, 'navy text on the light canvas');
    assert.ok(lowestOf(await entriesOf('switch', navy, switchLabel, 'dark')).ratio < 3, 'navy text on the dark canvas');
    // What the recipe assigns now holds: TagGroup's tags, text on its surface at 16:1.
    const tags = await recipeOf('tag-group');
    for (const scheme of ['light', 'dark']) {
      const entries = (await readingsOf('tag-group', tags.rules, tags.steps.filter(({ kind }) => kind === 'token'), scheme)).flat();
      assert.deepEqual(missed(entries), []);
      assert.ok(entries.every(({ kind, ratio }) => kind === 'text' && ratio > 15.9), `${scheme}: white on navy`);
    }
  } finally {
    await page.close();
  }
});

// ---------------------------------------------------------------------------------------------------------------------------
// Portals: a popup renders outside the wrapper, so a role on the wrapper does not reach it and the recipe makes no claim about it.
// ---------------------------------------------------------------------------------------------------------------------------

const PICKERS = `function PickerFixture() {
  const h = React.createElement;
  React.useEffect(() => { document.documentElement.dataset.ready = 'true'; }, []);
  return h('div', { className: 'my-scope', id: 'scope' },
    h(DatePicker, { label: 'Due' }),
    h(DateRangePicker, { label: 'Stay' }));
}`;

test('portals: the DatePicker and DateRangePicker popups render outside the wrapper, so a wrapper role does not reach them and a scope that contains the portal container does', { timeout: 120_000 }, async () => {
  const entry = `import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { DatePicker, DateRangePicker } from '/src/fields.ts';
    ${PICKERS}
    createRoot(document.getElementById('root')).render(React.createElement(PickerFixture));`;
  const { url, close } = await startServer({
    entries: ['src/fields.ts'],
    pages: { '/pickers.html': pageShell({ head: '<link rel="stylesheet" href="/generated/styles.css">', body: '<div id="root"></div>', entry: '/pickers-entry.mjs' }) },
    modules: { '/pickers-entry.mjs': entry },
  });
  const context = await browser.newContext({ viewport: { width: 900, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${url}/pickers.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    await awaitFontsAndFrames(page);
    // The roles the recipe never assigns for these families: the popup's own, read by a rule on the portal.
    const role = '--muxui-component-datepicker-popover-shadow-color';
    for (const picker of ['date-picker', 'date-range-picker']) {
      await page.locator(`.muxui-${picker} .muxui-date-trigger`).click();
      const popover = page.locator('.muxui-date-popover');
      await popover.waitFor();
      const outside = await page.evaluate((selector) => {
        const popup = document.querySelector(selector);
        const scope = document.querySelector('.my-scope');
        return { inside: scope.contains(popup), closest: popup.closest('.my-scope') !== null, container: popup.parentElement === document.body || popup.closest('body') !== null };
      }, '.muxui-date-popover');
      assert.deepEqual(outside, { inside: false, closest: false, container: true }, `${picker}: the popup is not a descendant of the wrapper`);
      const shadow = () => page.evaluate(() => getComputedStyle(document.querySelector('.muxui-date-popover')).boxShadow);
      const bare = await shadow();
      await page.evaluate((name) => document.querySelector('.my-scope').style.setProperty(name, 'rgb(255, 0, 0)'), role);
      assert.equal(await shadow(), bare, `${picker}: a role on the wrapper does not reach the popup`);
      await page.evaluate((name) => document.body.style.setProperty(name, 'rgb(255, 0, 0)'), role);
      assert.notEqual(await shadow(), bare, `${picker}: the same role on the scope that contains the portal container does`);
      await page.evaluate((name) => { document.querySelector('.my-scope').style.removeProperty(name); document.body.style.removeProperty(name); }, role);
      await page.keyboard.press('Escape');
      await popover.waitFor({ state: 'detached' });
    }
  } finally {
    await context.close();
    await close();
  }
});

test('previously empty recipes: three reachable wrapper targets and four visible document-wide targets, including real portals', { timeout: 120_000 }, async () => {
  const seven = ['alert-dialog', 'dialog', 'menu', 'popover', 'preview-trigger', 'toast', 'tooltip'];
  const rendered = await renderCatalogExamples(seven);
  const all = rendered.map(({ family, source, html }) => ({ family, source, html }));
  const recipeFor = async (slug) => stylingFor({ slug, artifact: await readRecord(slug), examples: all.filter(({ family }) => family === slug).map(({ source }) => ({ source: { content: source } })), facts, observations: all }).recipe;
  const page = await browser.newPage();
  try {
    for (const slug of ['alert-dialog', 'menu', 'popover']) {
      const recipe = await recipeFor(slug);
      assert.ok(recipe.steps.length > 0);
      for (const scheme of ['light', 'dark']) {
        const [result] = await measure(page, { html: all.find(({ family }) => family === slug).html, rules: recipe.rules, steps: recipe.steps, scheme });
        assert.ok(result.bare !== null && result.scoped !== null);
        assert.notEqual(result.bare, result.scoped, `${slug}: public target reached through consumer wrapper`);
      }
    }
  } finally { await page.close(); }
  const entry = `import React from 'react';
    import {createRoot} from 'react-dom/client';
    import * as M from '/generated/index.mjs';
    import {clientFixtures} from '/test/support/styling-fixtures.mjs';
    const fixture = clientFixtures.find(({family}) => family === new URL(location.href).searchParams.get('family'));
    createRoot(document.getElementById('scope')).render(fixture.element({h: React.createElement, M}));`;
  const { url, close } = await startServer({ entries: ['generated/index.mjs'], pages: { '/recipe.html': pageShell({ head: '<link rel="stylesheet" href="/generated/styles.css">', body: '<div id="scope" class="my-scope"></div>', entry: '/recipe-entry.mjs' }) }, modules: { '/recipe-entry.mjs': entry } });
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    for (const slug of ['dialog', 'preview-trigger', 'toast', 'tooltip']) {
      const recipe = await recipeFor(slug);
      const [step] = recipe.steps;
      assert.equal(step.scope, 'document');
      await page.goto(`${url}/recipe.html?family=${slug}`, { waitUntil: 'load' });
      if (slug === 'toast') await page.getByRole('button', { name: 'Save' }).click();
      await page.locator(step.target).waitFor();
      await awaitFontsAndFrames(page);
      if (['preview-trigger', 'tooltip'].includes(slug)) assert.ok(['top', 'bottom', 'left', 'right'].includes(await page.locator(step.target).getAttribute('data-muxui-state-placement')), `${slug}: adapter emits the resolved placement hook after browser layout`);
      assert.equal(await page.locator(step.target).evaluate((node) => document.getElementById('scope').contains(node)), false, `${slug}: actual portal is outside the trigger wrapper`);
      for (const scheme of ['light', 'dark']) {
        await page.locator('html').evaluate((node, scheme) => node.setAttribute('data-muxui-color-scheme', scheme), scheme);
        const read = () => page.locator(step.target).evaluate((node, property) => getComputedStyle(node).getPropertyValue(property), step.property);
        const before = await read();
        const css = await page.addStyleTag({ content: recipe.rules });
        assert.notEqual(await read(), before, `${slug} ${scheme}: copied document-wide rule changes real visible content`);
        await css.evaluate((node) => node.remove());
      }
    }
  } finally { await context.close(); await close(); }
});
