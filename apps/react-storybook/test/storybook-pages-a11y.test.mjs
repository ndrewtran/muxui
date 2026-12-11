// ci-needs: storybook
// The page-scoped audits: in the full audit, every Block page axe-clean and painted in canonical colours in light and dark; in a
// story or component proof, the selected pages; in a theme proof, theme contrast. Component families are in storybook-a11y.test.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import test from 'node:test';
import { paintCoverageKey } from './helpers/page-visit.mjs';
import { assertNoPageFailures } from './storybook-audit-failures.mjs';
import { resolveStorybookPageSelection, validateRuntimeStoryPages } from './storybook-page-selection.mjs';
import {
  THEME_PRESET_RULE,
  assertPlatformModeCoverage,
  expectedSelectedPageCoverage,
  openLocatorsOf,
  runSelectedPageA11yWorker,
  runThemeContrastWorker,
  storyFamily,
  storyTimeoutMs,
  workerCount,
} from './helpers/storybook-audit.mjs';
import { createAuditResources, openStorybook, throwIfAborted } from './helpers/storybook-server.mjs';
import { findChrome } from '../../../tests/fixtures/chrome-path.mjs';

// The full audit's Block pages take about 30 s on CI; a story, component or theme selection gets time for each of its pages.
function pageScopedAuditTimeout() {
  const { proof, pages } = resolveStorybookPageSelection();
  if (!['story', 'component', 'theme'].includes(proof)) return 120_000;
  return Math.min(600_000, 120_000 + pages.length * 6_000);
}

// Drives a page worker without a Storybook server. `failFirstGoto` fails the BrowserProof check that
// runs before the page's visit; `nonToken` makes the paint audit report an off-token colour.
// `openNonToken` reports an off-token colour only once a pressed trigger has opened the panel, and `held` is what the
// page reports of the scheme and stylesheet the open panel is audited in. `emulations` records the colour schemes asked for.
function scriptedBrowser({ failFirstGoto = false, nonToken = [], openNonToken = [], held } = {}) {
  let visits = 0;
  let opened = false;
  const emulations = [];
  const page = {
    setDefaultNavigationTimeout() {},
    setDefaultTimeout() {},
    goto: async () => {
      visits += 1;
      opened = false;
      if (failFirstGoto && visits === 1) throw new Error('scripted dedicated check failure');
    },
    waitForFunction: async () => {},
    addScriptTag: async () => {},
    emulateMedia: async ({ colorScheme }) => { emulations.push(colorScheme); },
    locator: () => ({ click: async () => { opened = true; } }),
    keyboard: { press: async () => { opened = false; } },
    evaluate: async (_function, argument) => {
      if (argument?.scope === 'canvas') return { elements: 1, paintOccurrences: 1, problems: [], media: [], nonToken: opened ? openNonToken : nonToken };
      if (argument === THEME_PRESET_RULE) return held;
      return { violations: [] };
    },
  };
  return { emulations, newContext: async () => ({ newPage: async () => page, close: async () => {} }) };
}

test('page workers keep paint collection, axe, and the dedicated check independent', async (t) => {
  t.mock.method(console, 'error', () => {});
  const browserProof = { id: 'muxui-react-stub--browser-proof', title: 'Mux UI React/Stub', name: 'Browser Proof', exportName: 'BrowserProof' };
  const plain = { id: 'muxui-react-stub--default', title: 'Mux UI React/Stub', name: 'Default', exportName: 'Default' };
  const run = async (worker, story, options) => {
    const failures = [];
    const coverage = await worker({
      browser: scriptedBrowser(options),
      baseUrl: 'http://stub',
      stories: [story],
      schemes: ['light'],
      signal: new AbortController().signal,
      failures,
    });
    return { coverage: coverage.sort(), failures: failures.map(({ scheme, id, family, message }) => ({ scheme, id, family, message })) };
  };

  // A failing dedicated check is recorded, and the page's paints and axe still run.
  const dedicated = await run(runSelectedPageA11yWorker, browserProof, { failFirstGoto: true });
  assert.deepEqual(dedicated.coverage, [`light:axe:${browserProof.id}`, paintCoverageKey('light', browserProof.id)].sort());
  assert.deepEqual(dedicated.failures.map(({ message, ...key }) => key), [{ scheme: 'light', id: browserProof.id, family: 'Stub' }]);

  // An off-token paint is recorded under the scheme and page alone, and axe or contrast still runs.
  const offToken = [{ property: 'background-color', value: 'rgb(1, 2, 3)', rgba: '1,2,3,1', count: 1, examples: [] }];
  const selected = await run(runSelectedPageA11yWorker, plain, { nonToken: offToken });
  assert.deepEqual(selected.coverage, [`light:axe:${plain.id}`]);
  assert.deepEqual(selected.failures.map(({ message, ...key }) => key), [{ scheme: 'light', id: plain.id, family: undefined }]);
  assert.match(selected.failures[0].message, /painted colours outside canonical Mux tokens/u);

  const theme = await run(runThemeContrastWorker, plain, { nonToken: offToken });
  assert.deepEqual(theme.coverage, [`light:${plain.id}:color-contrast`]);
  assert.deepEqual(theme.failures.map(({ message, ...key }) => key), [{ scheme: 'light', id: plain.id, family: undefined }]);

  // Both proofs passing records both coverage entries and no failure.
  const clean = await run(runSelectedPageA11yWorker, plain);
  assert.deepEqual(clean.coverage, [`light:axe:${plain.id}`, paintCoverageKey('light', plain.id)].sort());
  assert.deepEqual(clean.failures, []);

  // A Block story that declares an open panel is audited with that panel open.
  const block = { id: 'muxui-block-theme-settings--popover', title: 'Mux UI Blocks/Theme settings', name: 'Popover', exportName: 'Popover' };
  const runBlock = async (options) => {
    const browser = scriptedBrowser(options);
    const failures = [];
    const coverage = await runSelectedPageA11yWorker({
      browser, baseUrl: 'http://stub', stories: [block], schemes: ['dark'], signal: new AbortController().signal, failures,
    });
    return { coverage: coverage.sort(), failures: failures.map(({ message, ...key }) => ({ ...key, message })), emulations: browser.emulations };
  };

  // The system takes the audited scheme before the trigger is pressed and is released afterwards.
  const blockClean = await runBlock({ held: { scheme: 'dark', system: 'dark', themes: true } });
  assert.deepEqual(blockClean.coverage, expectedSelectedPageCoverage([block], ['dark']));
  assert.deepEqual(blockClean.coverage, [
    `dark:axe:${block.id}`, `dark:open-paints:${block.id}`, `dark:open-portal:${block.id}`, paintCoverageKey('dark', block.id),
  ].sort());
  assert.deepEqual(blockClean.emulations, ['dark', null]);
  assert.deepEqual(blockClean.failures, []);

  // An off-token colour only the open panel paints is recorded against the open panel, and the other proofs still run.
  const painted = await runBlock({ held: { scheme: 'dark', system: 'dark', themes: true }, openNonToken: offToken });
  assert.deepEqual(painted.coverage, [`dark:axe:${block.id}`, `dark:open-portal:${block.id}`, paintCoverageKey('dark', block.id)].sort());
  assert.deepEqual(painted.failures.map(({ scheme, id, check }) => ({ scheme, id, check })), [{ scheme: 'dark', id: block.id, check: 'open paints' }]);

  // A panel that is not in the scheme under test, or lacks the preset stylesheet, is not audited at all.
  for (const held of [{ scheme: 'light', system: 'dark', themes: true }, { scheme: 'dark', system: 'dark', themes: false }]) {
    const unverified = await runBlock({ held });
    assert.deepEqual(unverified.coverage, [paintCoverageKey('dark', block.id)]);
    assert.equal(unverified.failures.length, 1);
    assert.match(unverified.failures[0].message, /audited in the scheme under test, with the preset stylesheet loaded/u);
    assert.deepEqual(unverified.emulations, ['dark', null]);
  }
});

test('selected Mux UI React Storybook pages are axe-clean in light and dark', {
  timeout: pageScopedAuditTimeout(),
  skip: (() => {
    const { proof, pages } = resolveStorybookPageSelection();
    // The full audit lists only the Block pages here; its family test covers the rest.
    if (proof === 'full') return pages.length > 0 ? false : 'the catalog has no Block pages';
    return ['story', 'component'].includes(proof) ? false : `not part of ${proof} proof`;
  })(),
}, async (t) => {
  const selection = resolveStorybookPageSelection();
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
    assert.ok(selection.pages.length > 0, 'selected Storybook a11y proof must include at least one page');
    const executablePath = findChrome();
    throwIfAborted(t.signal);
    assert.ok(executablePath, 'Chrome or Chromium is required for the Storybook a11y gate (set MUXUI_CHROME_EXECUTABLE to override)');

    activeProof = 'Storybook startup';
    const { baseUrl } = await openStorybook(t.signal, resources);
    activeProof = 'reading Storybook index';
    const index = await fetch(`${baseUrl}/index.json`, {
      signal: AbortSignal.any([AbortSignal.timeout(10_000), t.signal]),
    }).then(async (response) => {
      assert.ok(response.ok, `Storybook index request failed with HTTP ${response.status}`);
      return response.json();
    });
    throwIfAborted(t.signal);
    const stories = validateRuntimeStoryPages(selection, index);
    assert.equal(stories.length, selection.pages.length, 'runtime Storybook pages must exactly match the selected page IDs');

    activeProof = 'launching Chrome';
    const browser = await chromium.launch({ executablePath, headless: true });
    await resources.trackBrowser(browser);
    throwIfAborted(t.signal);
    const workerTotal = workerCount('MUXUI_STORYBOOK_A11Y_WORKERS');
    const workerSchemes = workerTotal === 1 ? [['light', 'dark']] : [['light'], ['dark']];
    activeProof = 'selected page a11y workers';
    const failures = [];
    const workerResults = await Promise.allSettled(workerSchemes.map((schemes) => runSelectedPageA11yWorker({
      browser,
      baseUrl,
      stories,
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
        `${workerErrors.length} selected Storybook page a11y worker(s) failed`,
      );
    }
    assertNoPageFailures('selected Storybook page a11y audit', failures);
    const actualCoverage = workerResults.flatMap(({ value }) => value).sort();
    const expectedCoverage = expectedSelectedPageCoverage(stories, workerSchemes.flat());
    assert.deepEqual(actualCoverage, expectedCoverage, 'selected Storybook page coverage must account for every page, scheme, and applicable proof');

    const buttonStates = stories.find((story) => story.name === 'States' && storyFamily(story) === 'Button');
    const checkboxStates = stories.find((story) => story.name === 'States' && storyFamily(story) === 'Checkbox');
    if (buttonStates || checkboxStates) {
      activeProof = 'selected platform-mode coverage';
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
    const openPanels = stories.filter((story) => openLocatorsOf(story)?.press).length;
    successMessage = `partial ${selection.proof} proof: ${selection.label} (${stories.length} pages, light+dark, axe and canonical colours${openPanels > 0 ? `, ${openPanels} open panel${openPanels === 1 ? '' : 's'}` : ''}, ${workerTotal} worker${workerTotal === 1 ? '' : 's'}`;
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

test('all selected Storybook pages meet theme contrast in light and dark', {
  timeout: pageScopedAuditTimeout(),
  skip: (() => {
    const { proof } = resolveStorybookPageSelection();
    return proof === 'theme' ? false : `not part of ${proof} proof`;
  })(),
}, async (t) => {
  const selection = resolveStorybookPageSelection();
  const resources = createAuditResources(t.signal);
  const startedAt = performance.now();
  let activeProof = 'browser discovery';
  const reportAbort = () => {
    t.diagnostic(`[storybook-theme-contrast] aborted after ${Math.round(performance.now() - startedAt)}ms during ${activeProof}`);
  };
  t.signal.addEventListener('abort', reportAbort, { once: true });
  let successMessage;

  try {
    throwIfAborted(t.signal);
    assert.ok(selection.pages.length > 0, 'theme contrast proof must include at least one consumer page');
    assert.ok(selection.pages.every(({ exportName }) => exportName !== 'BrowserProof'), 'theme contrast proof excludes behavior-only BrowserProof stories');
    const executablePath = findChrome();
    throwIfAborted(t.signal);
    assert.ok(executablePath, 'Chrome or Chromium is required for the Storybook theme contrast gate (set MUXUI_CHROME_EXECUTABLE to override)');

    activeProof = 'Storybook startup';
    const { baseUrl } = await openStorybook(t.signal, resources);
    activeProof = 'reading Storybook index';
    const index = await fetch(`${baseUrl}/index.json`, {
      signal: AbortSignal.any([AbortSignal.timeout(10_000), t.signal]),
    }).then(async (response) => {
      assert.ok(response.ok, `Storybook index request failed with HTTP ${response.status}`);
      return response.json();
    });
    throwIfAborted(t.signal);
    const stories = validateRuntimeStoryPages(selection, index);
    assert.equal(stories.length, selection.pages.length, 'runtime Storybook pages must exactly match the selected theme IDs');

    activeProof = 'launching Chrome';
    const browser = await chromium.launch({ executablePath, headless: true });
    await resources.trackBrowser(browser);
    throwIfAborted(t.signal);
    const workerTotal = workerCount('MUXUI_STORYBOOK_A11Y_WORKERS');
    const workerSchemes = workerTotal === 1 ? [['light', 'dark']] : [['light'], ['dark']];
    activeProof = 'theme contrast workers';
    const failures = [];
    const workerResults = await Promise.allSettled(workerSchemes.map((schemes) => runThemeContrastWorker({
      browser,
      baseUrl,
      stories,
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
        `${workerErrors.length} Storybook theme contrast worker(s) failed`,
      );
    }
    assertNoPageFailures('Storybook theme contrast audit', failures);
    const actualCoverage = workerResults.flatMap(({ value }) => value).sort();
    const expectedCoverage = ['light', 'dark'].flatMap((scheme) => stories.flatMap(({ id }) => [
      `${scheme}:${id}:color-contrast`,
      paintCoverageKey(scheme, id),
    ])).sort();
    assert.deepEqual(actualCoverage, expectedCoverage, 'theme coverage must include contrast and canonical colours for every selected consumer page and scheme');
    throwIfAborted(t.signal);
    successMessage = `partial theme proof: ${selection.label} (${stories.length} pages, both schemes, contrast and canonical colours, ${workerTotal} worker${workerTotal === 1 ? '' : 's'}`;
  } finally {
    activeProof = 'cleanup';
    try {
      await resources.close();
    } finally {
      t.signal.removeEventListener('abort', reportAbort);
    }
  }
  throwIfAborted(t.signal);
  console.log(`[storybook-theme-contrast] ${successMessage}, ${Math.round(performance.now() - startedAt)}ms)`);
});
