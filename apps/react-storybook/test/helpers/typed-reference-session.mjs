import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { resolveStorybookPageSelection } from '../storybook-page-selection.mjs';
import { selectedStorybookFamilies } from '../storybook-family-selection.mjs';
import { storyFamily } from './storybook-audit.mjs';
import { openStorybook, throwIfAborted } from './storybook-server.mjs';
import { findChrome } from '../../../../tests/fixtures/chrome-path.mjs';

// What the typed API reference proofs share: which families they prove, the late-content cases, a Storybook and browser to
// prove them in, and the waits for a Docs page to settle and for a fragment's target to show.

// A Docs page and its reference can take a while to compile on a cold Storybook, so a wait on one gets twice a story's.
const docsTimeoutMs = 30_000;

// Every Docs page carries the typed API reference as Storybook's own interface. These are the pages where it is largest or hardest.
export const typedReferenceFamilies = ['IconButton', 'Dialog', 'Resizable', 'Text', 'Virtualizer', 'SwitchField', 'TextArea', 'CommandPalette', 'Select'];

/** The typed-reference families this run proves: all of them for a full run, else the selected ones that are among them. */
export function typedReferenceSelection() {
  if (process.env.MUXUI_STORYBOOK_UI_PROOF === 'skip') return { skip: 'Storybook own-interface proof is skipped by MUXUI_STORYBOOK_UI_PROOF=skip' };
  const { proof } = resolveStorybookPageSelection();
  if (proof === 'full') return { families: typedReferenceFamilies };
  if (proof !== 'component') return { skip: `not part of ${proof} proof` };
  const families = typedReferenceFamilies.filter((family) => (selectedStorybookFamilies() ?? []).includes(family));
  return families.length > 0 ? { families, selected: true } : { skip: 'no selected family is among the typed reference pages' };
}

// The late-content cases on CommandPalette's page, each one cold load: a part or type fragment with the content this late, and
// a reader who scrolls, presses a key or touches the page before it arrives. Unset, every case runs in this order.
export const lateLoads = [1_800, 4_000].flatMap((lateMs) => ['part', 'type'].map((kind) => ({ name: `${kind} fragment, content ${lateMs} ms late`, kind, lateMs })));
export const interruptions = {
  'scrolls the wheel': (page) => page.mouse.wheel(0, -4_000),
  'presses a key': (page) => page.keyboard.press('Shift'),
  'presses the pointer': async (page) => { await page.mouse.move(600, 12); await page.mouse.down(); await page.mouse.up(); },
};
/** The late-content case names, which its shards deal out. */
export const lateCaseNames = [...lateLoads.map(({ name }) => name), ...Object.keys(interruptions)];

/** A Storybook, a browser and a way to find a family's Docs page, for the typed reference proofs. The resources close with the test. */
export async function typedReferenceSession(signal, resources) {
  throwIfAborted(signal);
  const executablePath = findChrome();
  throwIfAborted(signal);
  assert.ok(executablePath, 'Chrome or Chromium is required for the typed reference proof (set MUXUI_CHROME_EXECUTABLE to override)');
  const { baseUrl } = await openStorybook(signal, resources);
  const index = await fetch(`${baseUrl}/index.json`, {
    signal: AbortSignal.any([AbortSignal.timeout(10_000), signal]),
  }).then((response) => {
    assert.ok(response.ok, `Storybook index request to ${baseUrl}/index.json failed with HTTP ${response.status}`);
    return response.json();
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  await resources.trackBrowser(browser);
  return {
    baseUrl,
    browser,
    docsUrl(family, scheme = 'light', hash = '') {
      const entry = Object.values(index.entries).find((candidate) => candidate.type === 'docs' && storyFamily(candidate) === family);
      assert.ok(entry, `${family}: Storybook must expose its Docs page`);
      return `${baseUrl}/iframe.html?viewMode=docs&id=${encodeURIComponent(entry.id)}&globals=${encodeURIComponent(`colorScheme:${scheme}`)}${hash}`;
    },
    async newPage(viewport = { width: 1_190, height: 900 }) {
      const page = await browser.newPage({ viewport });
      page.setDefaultNavigationTimeout(docsTimeoutMs);
      page.setDefaultTimeout(docsTimeoutMs);
      return page;
    },
  };
}

/**
 * Embedded stories and code blocks settle after the reference appears and move what is below them, so a proof that follows a
 * link to a target near the end of the page waits for the page to stop growing first.
 */
export const waitForStableHeight = (page) => page.waitForFunction(() => new Promise((resolveStable) => {
  let height = document.documentElement.scrollHeight;
  let stableFrames = 0;
  const frame = () => {
    const next = document.documentElement.scrollHeight;
    stableFrames = next === height ? stableFrames + 1 : 0;
    height = next;
    if (stableFrames >= 30) resolveStable(true);
    else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}));

/** Waits until the fragment of the address names a disclosure that is open and on screen, or says where it is instead. */
export async function waitForFragmentShown(page, label, timeout = 20_000) {
  const place = () => page.evaluate(() => {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    return { hash: location.hash, found: target !== null, open: target?.open, top: target?.getBoundingClientRect().top, scrollY, height: document.documentElement.scrollHeight, viewport: innerHeight };
  });
  await page.waitForFunction(() => {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target === null) return false;
    const { top } = target.getBoundingClientRect();
    return target.open === true && top > -1 && top < innerHeight;
  }, undefined, { timeout }).catch(async (error) => {
    throw new Error(`${label}: the fragment's target is not open and in view (${JSON.stringify(await place())})`, { cause: error });
  });
}

/** CommandPalette's Docs address, and the ids of a closed part and a closed type to link to. It has 29 parts, so all but the first are closed, and its page is long. */
export async function commandPaletteFragments(session) {
  const url = session.docsUrl('CommandPalette');
  const probe = await session.newPage();
  await probe.goto(url, { waitUntil: 'domcontentloaded' });
  await probe.locator('[data-typed-reference]').waitFor();
  const ids = await probe.evaluate(() => {
    const closed = [...document.querySelectorAll('[data-typed-reference] details:not([open])')];
    return {
      part: closed.filter((details) => details.hasAttribute('data-part')).at(2)?.id,
      type: closed.filter((details) => details.hasAttribute('data-type')).at(-2)?.id,
    };
  });
  await probe.close();
  assert.ok(ids.part && ids.type, `CommandPalette has closed parts and types to link to (${JSON.stringify(ids)})`);
  return { url, ids };
}

