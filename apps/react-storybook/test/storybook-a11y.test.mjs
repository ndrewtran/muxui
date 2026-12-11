// ci-shards: 20
// ci-needs: storybook
// The family audit: every component family's Default, States and Browser proof stories are axe-clean in light and dark, with
// the interaction, lifecycle, platform-mode and Button-matrix proofs their families carry, and each family's Anatomy story (its
// Default when it has none) paints only canonical Mux tokens in light and dark. MUXUI_TEST_SHARD=i/n audits one share
// of the sorted families (storybook-a11y-shards.test.mjs proves the shares cover each family once); unset, it audits them all.
// Block pages and theme contrast are in storybook-pages-a11y.test.mjs, the typed reference in storybook-typed-reference-*.test.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import test from 'node:test';
import manifest from '../.storybook/generated/manifest.mjs';
import { assertNoPageFailures } from './storybook-audit-failures.mjs';
import { selectedStorybookFamilies, storybookSelectionLabel } from './storybook-family-selection.mjs';
import {
  MODAL_STATE_FAMILIES,
  assertPlatformModeCoverage,
  auditedFamilies,
  runA11yWorker,
  storyFamily,
  storyTimeoutMs,
  workerCount,
} from './helpers/storybook-audit.mjs';
import { paintCoverageKey } from './helpers/page-visit.mjs';
import { createAuditResources, openStorybook, throwIfAborted } from './helpers/storybook-server.mjs';
import { assertShareNotEmpty, fileShard, shardOf } from './helpers/test-shard.mjs';
import { findChrome } from '../../../tests/fixtures/chrome-path.mjs';

/**
 * The Default, States, Anatomy and Browser proof stories in `stories`, after checking they give each of `families` one Default
 * and one Browser proof story, and a States and an Anatomy story exactly when the manifest shows one, with none for any other
 * family. `colourPages` is each family's Anatomy story, or its Default when it has none.
 */
function familyStories(stories, families, prefix = '') {
  const defaults = stories.filter((story) => story.name === 'Default');
  const states = stories.filter((story) => story.name === 'States');
  const anatomies = stories.filter((story) => story.exportName === 'Anatomy');
  const browserProofs = stories.filter((story) => story.name?.toLowerCase() === 'browser proof');
  // A family shows a States story only when it has named states to show, so the generated manifest lists which do.
  // Default and Browser proof (hidden from the sidebar, still indexed) are proof for every family.
  const statesFamilies = new Set(manifest.pageIndex
    .filter(({ family, stories }) => families.has(family) && stories.some(({ exportName }) => exportName === 'States'))
    .map(({ family }) => family));
  const anatomyFamilies = new Set(manifest.pageIndex
    .filter(({ family, stories }) => families.has(family) && stories.some(({ exportName }) => exportName === 'Anatomy'))
    .map(({ family }) => family));
  assert.equal(defaults.length, families.size, `${prefix}Storybook must expose one selected Default story for every family`);
  assert.equal(states.length, statesFamilies.size, `${prefix}Storybook must expose one selected States story for every family that shows one`);
  assert.equal(anatomies.length, anatomyFamilies.size, `${prefix}Storybook must expose one selected Anatomy story for every family that shows one`);
  assert.equal(browserProofs.length, families.size, `${prefix}Storybook must expose one selected Browser proof story for every family`);
  assert.deepEqual(new Set(defaults.map(storyFamily)), families, `${prefix}Default stories must cover every selected family`);
  assert.deepEqual(new Set(states.map(storyFamily)), statesFamilies, `${prefix}States stories must cover every family that shows one`);
  assert.deepEqual(new Set(anatomies.map(storyFamily)), anatomyFamilies, `${prefix}Anatomy stories must cover every family that shows one`);
  assert.deepEqual(new Set(browserProofs.map(storyFamily)), families, `${prefix}Browser proof stories must cover every selected family`);
  assert.ok(
    [...statesFamilies].every((family) => families.has(family)),
    `${prefix}every States story belongs to a family with a Default story`,
  );
  const colourPages = defaults.map((story) => anatomies.find((anatomy) => storyFamily(anatomy) === storyFamily(story)) ?? story);
  return { defaults, states, colourPages, browserProofs, statesFamilies };
}

// The whole audit takes about 4 minutes on CI; a shard's few families take seconds.
test('all Mux UI React Storybook families are axe-clean, and paint only Mux tokens on each Anatomy page, in light and dark', {
  timeout: process.env.MUXUI_TEST_SHARD ? 120_000 : 600_000,
}, async (t) => {
  const resources = createAuditResources(t.signal);
  const startedAt = performance.now();
  let activeProof = 'browser discovery';
  const reportAbort = () => {
    t.diagnostic(`[storybook-a11y] aborted after ${Math.round(performance.now() - startedAt)}ms during ${activeProof}`);
  };
  t.signal.addEventListener('abort', reportAbort, { once: true });
  let successMessage;

  try {
    throwIfAborted(t.signal);
    // Block (pattern) pages have no Default, States, or BrowserProof stories; the page-level audit covers them.
    const blockFamilies = new Set((manifest.patterns ?? []).map(({ family }) => family));
    const selection = selectedStorybookFamilies()?.filter((family) => !blockFamilies.has(family)) ?? null;
    if (selection?.length === 0) return t.skip('every selected family is a Block, covered by the selected-page audit');
    // A shard audits its share of the sorted families, and of a family selection only the families in that share.
    const shard = fileShard(import.meta.filename);
    const shardFamilies = shard ? new Set(shardOf(auditedFamilies, shard)) : null;
    const selectedFamilies = shardFamilies ? (selection ?? auditedFamilies).filter((family) => shardFamilies.has(family)) : selection;
    if (selection && selectedFamilies.length === 0) return t.skip(`none of the selected families is in shard ${shard.index}/${shard.total}`);
    assertShareNotEmpty(selectedFamilies ?? auditedFamilies, shard, 'family');
    const focused = selectedFamilies !== null;
    const executablePath = findChrome();
    throwIfAborted(t.signal);
    assert.ok(executablePath, 'Chrome or Chromium is required for the Storybook a11y gate (set MUXUI_CHROME_EXECUTABLE to override)');

    activeProof = 'Storybook startup';
    const { baseUrl } = await openStorybook(t.signal, resources);
    activeProof = 'reading Storybook index';
    const index = await fetch(`${baseUrl}/index.json`, {
      signal: AbortSignal.any([AbortSignal.timeout(10_000), t.signal]),
    }).then(async (response) => {
      assert.ok(response.ok, `Storybook index request to ${baseUrl}/index.json failed with HTTP ${response.status}`);
      return response.json();
    });
    throwIfAborted(t.signal);
    const stories = Object.values(index.entries).filter(({ type, title }) => type === 'story' && !blockFamilies.has(storyFamily({ title })));
    const familyFilter = focused ? new Set(selectedFamilies) : null;
    const isSelected = (story) => !familyFilter || familyFilter.has(storyFamily(story));
    const linkIconComposition = stories.find((story) => story.name === 'Icon composition'
      && storyFamily(story) === 'Link' && isSelected(story));
    const buttonMatrix = stories.find((story) => story.exportName === 'Matrix'
      && storyFamily(story) === 'Button' && isSelected(story));
    const autocompleteInteraction = stories.find(({ name }) => name === 'Disabled items keyboard navigation'
      && isSelected({ title: 'Mux UI React/Autocomplete' }));
    const nestedMenu = stories.find((story) => story.name === 'Nested submenu keyboard navigation'
      && storyFamily(story) === 'Menu' && isSelected(story));
    const allFamilies = new Set(manifest.families.map(({ family }) => family));
    const expectedFamilies = new Set(selectedFamilies ?? allFamilies);
    assert.ok(expectedFamilies.size > 0, 'the generated Storybook manifest must contain the current union');
    const { defaults, states, colourPages, browserProofs, statesFamilies } = familyStories(stories.filter(isSelected), expectedFamilies);
    // A shard sees only its own families, so each shard also checks the whole index: no story for a family outside the manifest.
    if (shard) familyStories(stories, allFamilies, 'whole index: ');
    const buttonStates = states.find((story) => storyFamily(story) === 'Button');
    const checkboxStates = states.find((story) => storyFamily(story) === 'Checkbox');
    if (!focused || expectedFamilies.has('Autocomplete')) assert.ok(autocompleteInteraction, 'Storybook must expose the disabled-item Autocomplete interaction story');
    if (!focused || expectedFamilies.has('Menu')) assert.ok(nestedMenu, 'Storybook must expose the nested submenu keyboard story');
    if (!focused || expectedFamilies.has('Link')) assert.ok(linkIconComposition, 'Storybook must expose the Link icon composition story');
    if (!focused || expectedFamilies.has('Button')) assert.ok(buttonStates, 'Storybook must expose the Button States story for focused platform-mode proof');
    if (!focused || expectedFamilies.has('Checkbox')) assert.ok(checkboxStates, 'Storybook must expose the Checkbox States story for focused contrast proof');
    if (!focused || expectedFamilies.has('Button')) assert.ok(buttonMatrix, 'Storybook must expose the Button Variant × size Matrix story');

    activeProof = 'launching Chrome';
    const browser = await chromium.launch({ executablePath, headless: true });
    await resources.trackBrowser(browser);
    throwIfAborted(t.signal);
    const workerTotal = workerCount('MUXUI_STORYBOOK_A11Y_WORKERS');
    const workerSchemes = workerTotal === 1 ? [['light', 'dark']] : [['light'], ['dark']];
    activeProof = 'a11y workers';
    const failures = [];
    const workerResults = await Promise.allSettled(workerSchemes.map((schemes) => runA11yWorker({
      browser,
      baseUrl,
      defaults,
      states,
      colourPages,
      browserProofs,
      linkIconComposition,
      buttonMatrix,
      autocompleteInteraction,
      nestedMenu,
      schemes,
      signal: t.signal,
      onProgress: (message) => { activeProof = message; },
      failures,
    })));
    throwIfAborted(t.signal);
    const workerErrors = workerResults.filter(({ status }) => status === 'rejected');
    if (workerErrors.length > 0) {
      throw new AggregateError(
        workerErrors.map(({ reason }) => reason),
        `${workerErrors.length} Storybook a11y worker(s) failed`,
      );
    }
    assertNoPageFailures('Storybook family a11y audit', failures);
    const workerCoverage = workerResults.map(({ value }) => value);

    const expectedCoverage = workerSchemes.flatMap((schemes) => schemes.flatMap((scheme) => [
      ...(autocompleteInteraction ? [`${scheme}:autocomplete-keyboard`] : []),
      ...(nestedMenu ? [`${scheme}:menu-nested-keyboard`] : []),
      ...(buttonMatrix ? [`${scheme}:button-matrix`] : []),
      ...(expectedFamilies.has('Dialog') ? [`${scheme}:dialog-state-dismissal`] : []),
      ...MODAL_STATE_FAMILIES.filter((family) => statesFamilies.has(family)).map((family) => `${scheme}:modal-controls-open:${family}`),
      ...[...defaults, ...states, ...(linkIconComposition ? [linkIconComposition] : [])].map((story) => `${scheme}:axe:${story.id}`),
      ...colourPages.map((story) => paintCoverageKey(scheme, story.id)),
      ...browserProofs.map((story) => `${scheme}:browser-proof:${story.id}`),
    ])).sort();
    const actualCoverage = workerCoverage.flat().sort();
    assert.deepEqual(actualCoverage, expectedCoverage, 'a11y worker coverage must account for every family, scheme, and proof');
    // One line per family names the colour page checked in each scheme, so the log shows the colour proof family by family.
    for (const story of colourPages) {
      const schemes = workerSchemes.flat().filter((scheme) => actualCoverage.includes(paintCoverageKey(scheme, story.id)));
      console.log(`[storybook-a11y] colours: ${storyFamily(story)} ${story.name} (${schemes.join('+')})`);
    }

    if (buttonStates || checkboxStates) {
      activeProof = 'platform-mode coverage';
      const platformContext = await browser.newContext();
      const platformPage = await platformContext.newPage();
      platformPage.setDefaultNavigationTimeout(storyTimeoutMs);
      platformPage.setDefaultTimeout(storyTimeoutMs);
      try {
        await assertPlatformModeCoverage(platformPage, baseUrl, buttonStates ?? checkboxStates, checkboxStates);
      } finally {
        try {
          await platformContext.close();
        } catch (error) {
          if (!t.signal.aborted) throw error;
        }
      }
    }
    throwIfAborted(t.signal);
    // A shard of the full audit is still full proof of its families; a selection is partial proof.
    const scope = shard ? `shard ${shard.index}/${shard.total}: ` : '';
    const label = shard && !selection ? `families: ${selectedFamilies.join(', ')}` : storybookSelectionLabel(selectedFamilies);
    successMessage = `${selection ? 'partial' : 'full'} proof: ${scope}${label} (${expectedFamilies.size} families, ${workerTotal} worker${workerTotal === 1 ? '' : 's'}`;
  } finally {
    activeProof = 'cleanup';
    try {
      await resources.close();
    } finally {
      t.signal.removeEventListener('abort', reportAbort);
    }
  }
  throwIfAborted(t.signal);
  console.log(`[storybook-a11y] ${successMessage}, ${Math.round(performance.now() - startedAt)}ms)`);
});
