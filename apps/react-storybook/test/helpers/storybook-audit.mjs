import assert from 'node:assert/strict';
import axe from 'axe-core';
import manifest from '../../.storybook/generated/manifest.mjs';
import { recordPageFailure } from '../storybook-audit-failures.mjs';
import { auditPagePaints, pageVisitViewport, paintCoverageKey } from './page-visit.mjs';
import { throwIfAborted } from './storybook-server.mjs';

// The page checks shared by the Storybook accessibility files: what a story page must show before it is audited, the
// interaction proofs some pages carry, and the workers that visit the pages.
export const storyTimeoutMs = 15_000;

// Two workers run the light and dark schemes in parallel browser contexts; 1 runs both serially.
export function workerCount(variable) {
  const value = process.env[variable] ?? '2';
  assert.ok(value === '1' || value === '2', `${variable} must be 1 or 2, got ${value}`);
  return Number(value);
}

export function storyFamily(entry) {
  return entry.title?.split('/').at(-1) ?? entry.id;
}

const INTERACTION_OPEN_LOCATORS = Object.freeze({
  DatePicker: { trigger: '.muxui-date-trigger', overlay: '.muxui-date-popover' },
  DateRangePicker: { trigger: '.muxui-date-trigger', overlay: '.muxui-date-popover' },
  ComboBox: { trigger: '.muxui-combo-box__trigger', overlay: '.muxui-combo-box__popover' },
  Select: { trigger: '.muxui-select__trigger', overlay: '.muxui-select__popup' },
  // Its trigger does not announce expansion, so the open state waits for the popup alone.
  CommandPalette: { trigger: '.muxui-command-palette__trigger', overlay: '.muxui-command-palette__popup', announcesExpanded: false },
  // A Block story holds nothing open, so a Block that declares `press` has its trigger pressed on the page, as a person would.
  'Theme settings': { trigger: 'button[aria-label="Theme"]', overlay: '.muxui-popover', press: true },
});

// A rule only themes.css carries, so finding it proves the preset stylesheet is loaded.
export const THEME_PRESET_RULE = '[data-muxui-theme=';

// The open panel's paints are audited like the closed page's, under their own coverage key and failure check.
function openPaintCoverageKey(scheme, id) {
  return `${scheme}:open-paints:${id}`;
}

/** The open-overlay locators a story declares: a component's States story holds its overlay open, and a Block story declares one to press open. */
export function openLocatorsOf(story) {
  const locators = INTERACTION_OPEN_LOCATORS[storyFamily(story)];
  const declared = locators?.press ? story.id.startsWith('muxui-block-') : story.name === 'States';
  return declared ? locators : undefined;
}

export function formatViolations(violations) {
  return violations.map((violation) => [
    `${violation.id} (${violation.impact ?? 'unknown'}): ${violation.help}`,
    `  ${violation.helpUrl}`,
    ...violation.nodes.map((node) => `  target=${JSON.stringify(node.target)} html=${node.html}\n  ${node.failureSummary ?? ''}`),
  ].join('\n')).join('\n');
}

async function waitForStory(page, scheme) {
  await page.waitForFunction((expectedScheme) => {
    const isVisible = (element) => {
      if (!element) return false;
      const style = getComputedStyle(element);
      const bounds = element.getBoundingClientRect();
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && style.opacity !== '0'
        && bounds.width > 0
        && bounds.height > 0;
    };
    const surface = document.querySelector('.muxui-storybook-surface');
    const root = document.querySelector('#storybook-root');
    return Boolean(surface)
      && Boolean(root?.firstElementChild)
      && document.documentElement.getAttribute('data-muxui-color-scheme') === expectedScheme
      && !isVisible(document.querySelector('.sb-errordisplay'))
      && !isVisible(document.querySelector('.sb-preparing-story'));
  }, scheme, { timeout: storyTimeoutMs });
}

/**
 * Fails with `label` once `ms` pass, for a page wait that no Playwright timeout bounds. The wait itself keeps running, and
 * a late rejection from it is ignored.
 */
export async function withDeadline(promise, ms, label) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not finish within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
    promise.catch(() => {});
  }
}

// Fonts and two animation frames settle well inside a second; a page that never paints again fails by name instead.
const documentAnimationsTimeoutMs = 10_000;

export async function waitForDocumentAnimations(page) {
  await withDeadline(page.evaluate(async () => {
    document.documentElement.setAttribute('data-muxui-motion', 'reduced');
    await document.fonts.ready;
    await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
    // Finish finite transitions so motion reaches its settled styles. Cancel
    // only indeterminate animations, which otherwise never become idle.
    document.getAnimations().forEach((animation) => {
      try {
        if (animation.effect?.getTiming?.().iterations === Infinity) animation.cancel();
        else animation.finish();
      } catch {
        animation.cancel();
      }
    });
    await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
  }), documentAnimationsTimeoutMs, 'waitForDocumentAnimations (fonts and animation frames)');
}

async function waitForLifecycleReadiness(page) {
  await page.waitForFunction(() => {
    const showcase = document.querySelector('.muxui-storybook-lifecycle-showcase');
    const activeTransition = showcase?.querySelector(
      '[data-muxui-storybook-lifecycle] .muxui-storybook-transition-status',
    );
    return !activeTransition || activeTransition.getAttribute('data-muxui-storybook-transition') === 'open';
  }, undefined, { timeout: storyTimeoutMs });
}

export async function runAxe(page, contextSelector, options) {
  return page.evaluate(async ({ contextSelector, options }) => {
    const deadline = performance.now() + 5_000;
    while (window.axe._running) {
      if (performance.now() >= deadline) throw new Error('Axe did not become idle before evaluation');
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
    }
    const context = contextSelector ? document.querySelector(contextSelector) : document.body;
    if (!context) throw new Error(`Axe context did not resolve: ${contextSelector}`);
    return window.axe.run(context, options);
  }, { contextSelector, options });
}

async function waitForInteractionOpen(page, family) {
  const locators = INTERACTION_OPEN_LOCATORS[family];
  assert.ok(locators, `missing interaction-open locators for ${family}`);
  await page.waitForFunction(({ triggerSelector, overlaySelector, announcesExpanded, press }) => {
    const section = press ? document : [...document.querySelectorAll('.muxui-storybook-state')]
      .find((candidate) => candidate.querySelector('h3')?.textContent === 'open');
    const trigger = section?.querySelector(triggerSelector);
    const overlay = document.querySelector(`${overlaySelector}:not([hidden])`);
    if (!trigger || (announcesExpanded && trigger.getAttribute('aria-expanded') !== 'true') || !overlay) return false;
    const style = getComputedStyle(overlay);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }, { triggerSelector: locators.trigger, overlaySelector: locators.overlay, announcesExpanded: locators.announcesExpanded !== false, press: locators.press === true }, { timeout: storyTimeoutMs });
}

async function waitForInteractionClosed(page, family) {
  const locators = INTERACTION_OPEN_LOCATORS[family];
  await page.waitForFunction(({ triggerSelector, overlaySelector, press }) => {
    const section = press ? document : [...document.querySelectorAll('.muxui-storybook-state')]
      .find((candidate) => candidate.querySelector('h3')?.textContent === 'open');
    const trigger = section?.querySelector(triggerSelector);
    const overlay = document.querySelector(`${overlaySelector}:not([hidden])`);
    const root = document.querySelector('#storybook-root');
    const overlayHidden = !overlay || ['none', 'hidden'].includes(getComputedStyle(overlay).display)
      || getComputedStyle(overlay).visibility === 'hidden' || overlay.getAttribute('aria-hidden') === 'true';
    return trigger?.getAttribute('aria-expanded') !== 'true' && overlayHidden && root && !root.hasAttribute('inert');
  }, { triggerSelector: locators.trigger, overlaySelector: locators.overlay, press: locators.press === true }, { timeout: storyTimeoutMs });
}

/**
 * Opens the story's overlay: a States story already holds it open, and a Block story has its trigger pressed. The Block's panel
 * mounts a ColorModePicker, which follows the system until told otherwise, so the system takes the audited scheme first, and the
 * scheme and the preset stylesheet are verified before the panel is audited. `closeStoryOverlay` puts the system back.
 */
async function openStoryOverlay(page, story, scheme) {
  const family = storyFamily(story);
  const locators = openLocatorsOf(story);
  if (locators.press) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.locator(locators.trigger).click();
  }
  await waitForInteractionOpen(page, family);
  if (!locators.press) return;
  await page.waitForFunction((expected) => document.documentElement.getAttribute('data-muxui-color-scheme') === expected, scheme, { timeout: storyTimeoutMs });
  const held = await page.evaluate((presetRule) => ({
    scheme: document.documentElement.getAttribute('data-muxui-color-scheme'),
    system: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    themes: [...document.styleSheets].some((sheet) => [...sheet.cssRules].some((rule) => rule.cssText.includes(presetRule))),
  }), THEME_PRESET_RULE);
  assert.deepEqual(held, { scheme, system: scheme, themes: true }, `${scheme} ${story.id}: the open panel is audited in the scheme under test, with the preset stylesheet loaded`);
}

/** Returns the system to the browser's own scheme once a pressed overlay has been audited, or after its audit failed. */
async function closeStoryOverlay(page, story) {
  if (openLocatorsOf(story)?.press) await page.emulateMedia({ colorScheme: null });
}

async function waitForBrowserProof(page, story, baseUrl, scheme) {
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, scheme);
  try {
    await page.waitForFunction(() => document.querySelector('[data-muxui-browser-proof-status="passed"], [data-muxui-browser-proof-status="failed"]'), { timeout: storyTimeoutMs });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      url: location.href,
      body: document.body?.innerText?.slice(0, 800),
      proofError: document.querySelector('[data-muxui-browser-proof-error]')?.getAttribute('data-muxui-browser-proof-error'),
      storybookError: document.querySelector('.sb-errordisplay')?.textContent?.slice(0, 800),
    })).catch(() => ({ url: '', body: '', storybookError: '' }));
    throw new Error(`${scheme} ${story.id} Browser proof did not complete: ${JSON.stringify(diagnostic)}`, { cause: error });
  }
  const proofErrorLocator = page.locator('[data-muxui-browser-proof-error]');
  const proofError = await proofErrorLocator.count() > 0
    ? await proofErrorLocator.first().getAttribute('data-muxui-browser-proof-error')
    : null;
  assert.equal(proofError, null, `${scheme} ${story.id} Browser proof failed: ${proofError ?? ''}`);
  const failure = await page.evaluate(() => {
    const element = document.querySelector('.sb-errordisplay');
    if (!element) return null;
    const style = getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
      ? element.textContent?.slice(0, 200) ?? 'Storybook error'
      : null;
  });
  assert.equal(failure, null, `${scheme} ${story.id} Browser proof reported a Storybook error: ${failure ?? ''}`);
}

function contrastRatio(first, second) {
  const parse = (value) => {
    const channels = value.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/u);
    assert.ok(channels, `expected an sRGB computed color, got ${value}`);
    return channels.slice(1, 4).map(Number).map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
  };
  const luminance = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const firstLuminance = luminance(parse(first));
  const secondLuminance = luminance(parse(second));
  return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

async function assertButtonMatrix(page, baseUrl, story, scheme) {
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, scheme);
  await waitForDocumentAnimations(page);
  await page.addScriptTag({ content: axe.source });
  const buttonCount = await page.locator('.muxui-button-matrix .muxui-button').count();
  assert.equal(buttonCount, 21, `${scheme} Button Matrix must render 21 supported tuples`);
  const result = await runAxe(page, '.muxui-button-matrix');
  assert.equal(result.violations.length, 0, `${scheme} Button Matrix has axe violations:\n${formatViolations(result.violations)}`);

  const geometry = await page.evaluate(() => Object.fromEntries(['sm', 'md', 'lg'].map((size) => {
    const button = document.querySelector(`.muxui-button[data-muxui-variant="primary"][data-muxui-size="${size}"]`);
    if (!button) throw new Error(`missing primary ${size} button`);
    const rect = button.getBoundingClientRect();
    return [size, { width: rect.width, height: rect.height }];
  })));
  assert.ok(geometry.sm.height < geometry.md.height && geometry.md.height < geometry.lg.height, `${scheme} Button Matrix heights must increase sm < md < lg: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.sm.width < geometry.md.width && geometry.md.width < geometry.lg.width, `${scheme} Button Matrix widths must increase sm < md < lg: ${JSON.stringify(geometry)}`);

  const destructive = await page.locator('.muxui-button[data-muxui-variant="danger"][data-muxui-size="md"]').evaluate((button) => {
    const style = getComputedStyle(button);
    return { color: style.color, backgroundColor: style.backgroundColor };
  });
  const ratio = contrastRatio(destructive.color, destructive.backgroundColor);
  assert.ok(ratio >= 4.5, `${scheme} danger Button contrast must meet 4.5:1, got ${ratio.toFixed(2)}:1 (${JSON.stringify(destructive)})`);

  if (scheme === 'dark') {
    const pressedBackgrounds = [];
    for (const variant of ['primary', 'neutral', 'ghost', 'danger', 'danger-neutral', 'danger-ghost', 'inverse']) {
      const selector = `.muxui-button[data-muxui-variant="${variant}"][data-muxui-size="md"]`;
      const button = page.locator(selector);
      const box = await button.boundingBox();
      assert.ok(box, `missing ${variant} button bounds`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForFunction((buttonSelector) => document.querySelector(buttonSelector)?.hasAttribute('data-muxui-state-pressed') === true, selector);
      pressedBackgrounds.push(await button.evaluate((element) => getComputedStyle(element).backgroundColor));
      await page.mouse.up();
    }
    assert.ok(new Set(pressedBackgrounds).size >= 4, `dark Button Matrix pressed recipes must stay distinct: ${JSON.stringify(pressedBackgrounds)}`);
  }
}

/** Select can open while focus remains on Storybook's body; move focus into its dialog before Escape. */
async function focusInteractionOverlayForDismissal(page, family) {
  if (family !== 'Select') return;
  const locators = INTERACTION_OPEN_LOCATORS[family];
  await page.waitForFunction(({ overlaySelector }) => {
    const overlay = document.querySelector(`${overlaySelector}:not([hidden])`);
    return overlay instanceof HTMLElement && overlay.isConnected && overlay.getAttribute('tabindex') !== null;
  }, { overlaySelector: locators.overlay }, { timeout: storyTimeoutMs });
  await page.evaluate((overlaySelector) => {
    const overlay = document.querySelector(`${overlaySelector}:not([hidden])`);
    if (!(overlay instanceof HTMLElement)) throw new Error('Select interaction overlay disappeared before dismissal');
    overlay.focus({ preventScroll: true });
  }, locators.overlay);
  await page.waitForFunction((overlaySelector) => {
    const overlay = document.querySelector(`${overlaySelector}:not([hidden])`);
    return overlay instanceof HTMLElement && (overlay === document.activeElement || overlay.contains(document.activeElement));
  }, locators.overlay, { timeout: storyTimeoutMs });
}

async function assertDisabledAutocompleteKeyboard(page, baseUrl, story, scheme) {
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, scheme);
  const input = page.locator('.muxui-autocomplete input');
  await input.focus();
  await page.waitForFunction(() => {
    const list = document.querySelector('.muxui-autocomplete__list');
    return Boolean(list && !list.hasAttribute('hidden') && document.querySelectorAll('.muxui-autocomplete__option').length === 3);
  });
  const disabled = page.locator('.muxui-autocomplete__option[data-muxui-state-disabled="true"]').first();
  assert.equal(await disabled.getAttribute('aria-disabled'), 'true');
  await disabled.evaluate((node) => node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
  assert.equal(await input.inputValue(), '', 'disabled options do not select on pointer activation');

  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => {
      const inputElement = document.querySelector('.muxui-autocomplete input');
      const activeId = inputElement?.getAttribute('aria-activedescendant');
      const active = activeId ? document.getElementById(activeId) : null;
      return Boolean(active) && active.getAttribute('aria-disabled') !== 'true';
    });
    const activeId = await input.getAttribute('aria-activedescendant');
    const active = activeId ? page.locator(`#${activeId}`) : undefined;
    assert.ok(active, 'ArrowDown must expose an active option');
    assert.equal(await active.getAttribute('aria-disabled'), null, 'ArrowDown skips disabled options');
    assert.equal((await active.textContent())?.trim(), 'Enabled', 'the enabled option is the only keyboard target');
  }
}

// The nested submenu lives on a page of its own, because the state matrix opens its popups together and React Aria hides the
// rest while one is open, which leaves a submenu there unreachable to axe and to a person. Real key presses open the menu, move
// into the submenu and back, close each level, and move on, and each step checks the names and where focus is.
async function assertNestedMenuKeyboard(page, baseUrl, story, scheme) {
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, scheme);
  await waitForDocumentAnimations(page);
  await page.addScriptTag({ content: axe.source });
  const trigger = page.locator('#menu-nested-trigger');
  const actions = page.getByRole('menu', { name: 'Actions' });
  const share = page.getByRole('menu', { name: 'Share' });
  const focused = (expected, message) => page.waitForFunction(
    (text) => (document.activeElement?.id === text || document.activeElement?.textContent?.trim() === text),
    expected,
    { timeout: storyTimeoutMs },
  ).catch(async (error) => {
    const active = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 160));
    throw new Error(`${scheme}: ${message}: focus is on ${active}`, { cause: error });
  });
  const expanded = (name) => page.getByRole('menuitem', { name }).getAttribute('aria-expanded');
  const openToSubmenu = async () => {
    await page.keyboard.press('ArrowDown');
    await actions.waitFor();
    await focused('Rename', 'the keyboard opens the menu on its first item');
    await page.keyboard.press('ArrowDown');
    await focused('Share', 'ArrowDown moves to the submenu item');
    await page.keyboard.press('ArrowRight');
    await share.waitFor();
    await focused('Copy link', 'the forward arrow moves into the submenu');
  };

  await trigger.focus();
  assert.equal(await page.getByRole('menu').count(), 0, `${scheme}: the menu is closed before it is opened`);
  await openToSubmenu();
  // Naming: the top menu and the submenu each have their own name, and the submenu's item says it opens one.
  assert.equal(await page.getByRole('menu').count(), 2, `${scheme}: two menus are open, named Actions and Share`);
  assert.equal(await page.getByRole('menuitem', { name: 'Share' }).getAttribute('aria-haspopup'), 'menu', `${scheme}: the submenu item announces a menu`);
  assert.equal(await expanded('Share'), 'true', `${scheme}: the submenu item is expanded while its menu is open`);
  await waitForDocumentAnimations(page);
  for (const name of ['Actions', 'Share']) {
    const result = await runAxe(page, `[role="menu"][aria-label="${name}"]`);
    assert.equal(result.violations.length, 0, `${scheme}: the open ${name} menu has axe violations:\n${formatViolations(result.violations)}`);
  }
  // The backward arrow closes the submenu and returns to its item, with the menu above it still open.
  await page.keyboard.press('ArrowLeft');
  await share.waitFor({ state: 'detached' });
  await focused('Share', 'the backward arrow returns to the submenu item');
  assert.equal(await expanded('Share'), 'false', `${scheme}: the submenu item is collapsed once its menu closes`);
  assert.equal(await actions.count(), 1, `${scheme}: the menu above stays open`);
  // Escape closes one level at a time: the submenu first, then the menu, which hands focus back to its trigger.
  await page.keyboard.press('ArrowRight');
  await share.waitFor();
  await page.keyboard.press('Escape');
  await share.waitFor({ state: 'detached' });
  await focused('Share', 'Escape from the submenu returns to its item');
  assert.equal(await actions.count(), 1, `${scheme}: Escape from the submenu leaves the menu above open`);
  await page.keyboard.press('Escape');
  await actions.waitFor({ state: 'detached' });
  await focused('menu-nested-trigger', 'Escape from the menu restores focus to its trigger');
  // Tab from inside the submenu closes the whole tree and moves on from the trigger by the page's own order.
  await openToSubmenu();
  await page.keyboard.press('Tab');
  await actions.waitFor({ state: 'detached' });
  await share.waitFor({ state: 'detached' });
  await focused('menu-nested-after', 'Tab from the submenu moves on from the trigger');
  // And back: Shift+Tab reaches the trigger, which opens the menu again from the keyboard.
  await page.keyboard.press('Shift+Tab');
  await focused('menu-nested-trigger', 'Shift+Tab returns to the trigger');
  await page.keyboard.press('Enter');
  await actions.waitFor();
  await page.keyboard.press('Escape');
  await actions.waitFor({ state: 'detached' });
  await focused('menu-nested-trigger', 'focus is restored after a second opening');
}

export async function assertPlatformModeCoverage(page, baseUrl, story, contrastStory) {
  await page.emulateMedia({
    colorScheme: 'light',
    contrast: 'more',
    forcedColors: 'active',
    reducedMotion: 'reduce',
  });
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent('colorScheme:light;direction:rtl')}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, 'light');
  await waitForDocumentAnimations(page);
  const modes = await page.evaluate(() => ({
    direction: document.documentElement.getAttribute('data-muxui-direction'),
    dir: document.documentElement.dir,
    forcedColors: window.matchMedia('(forced-colors: active)').matches,
    highContrast: window.matchMedia('(prefers-contrast: more)').matches,
  }));
  assert.deepEqual(modes, {
    direction: 'rtl',
    dir: 'rtl',
    forcedColors: true,
    highContrast: true,
  }, 'Storybook must expose RTL, high-contrast, and forced-colors modes to the rendered story');
  await page.addScriptTag({ content: axe.source });
  const result = await runAxe(page);
  assert.equal(
    result.violations.length,
    0,
    `forced-colors/high-contrast/rtl ${story.id} has axe violations:\n${formatViolations(result.violations)}`,
  );
  if (!contrastStory) return;
  const highContrastStoryUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(contrastStory.id)}&viewMode=story&globals=${encodeURIComponent('colorScheme:light;direction:rtl')}`;
  await page.goto(highContrastStoryUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, 'light');
  await waitForDocumentAnimations(page);
  const forcedContrastStyle = await page.evaluate(() => {
    const selected = [...document.querySelectorAll('.muxui-storybook-state')]
      .find((section) => section.querySelector('h3')?.textContent === 'selected');
    const indicator = selected?.querySelector('.muxui-checkbox__indicator');
    if (!indicator) throw new Error('Checkbox selected indicator missing from high-contrast proof');
    const style = getComputedStyle(indicator);
    return { borderWidth: style.borderTopWidth, borderColor: style.borderTopColor, backgroundColor: style.backgroundColor };
  });
  await page.emulateMedia({ contrast: 'no-preference', forcedColors: 'none' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForStory(page, 'light');
  await waitForDocumentAnimations(page);
  const standardContrastStyle = await page.evaluate(() => {
    const selected = [...document.querySelectorAll('.muxui-storybook-state')]
      .find((section) => section.querySelector('h3')?.textContent === 'selected');
    const indicator = selected?.querySelector('.muxui-checkbox__indicator');
    if (!indicator) throw new Error('Checkbox selected indicator missing from standard-contrast proof');
    const style = getComputedStyle(indicator);
    return { borderWidth: style.borderTopWidth, borderColor: style.borderTopColor, backgroundColor: style.backgroundColor };
  });
  assert.notDeepEqual(forcedContrastStyle, standardContrastStyle, 'prefers-contrast/forced-colors must change a real component style');
  await page.emulateMedia({
    colorScheme: 'light',
    contrast: 'no-preference',
    forcedColors: 'none',
    reducedMotion: 'no-preference',
  });
}

// Their States rows can each open a modal, so only one may ever be open there.
export const MODAL_STATE_FAMILIES = Object.freeze(['Dialog', 'AlertDialog', 'CommandPalette', 'Lightbox']);

/**
 * Controls set `open` to false and then true on the mounted States story. Exactly one modal mounts, it holds keyboard
 * focus, and Tab and Shift+Tab stay inside it. Several open modals would each make the others inert and leave focus
 * on the body, which aria-expanded alone would not show.
 */
async function assertModalControlsOpen(page, baseUrl, story, scheme) {
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, scheme);
  await waitForDocumentAnimations(page);
  await waitForLifecycleReadiness(page);

  const openModals = () => page.evaluate(() => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
    .filter((modal) => !modal.closest('[data-muxui-state-exiting]')).length);
  const focusInsideTheModal = () => page.evaluate(() => {
    const modals = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter((modal) => !modal.closest('[data-muxui-state-exiting]'));
    return modals.length === 1 && modals[0].contains(document.activeElement);
  });
  const setOpen = (open) => page.evaluate(([storyId, updatedArgs]) => {
    window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId, updatedArgs });
  }, [story.id, { open }]);
  const assertOneFocusedModal = async (label) => {
    await page.waitForFunction(() => {
      const modals = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter((modal) => !modal.closest('[data-muxui-state-exiting]'));
      return modals.length === 1 && modals[0].contains(document.activeElement);
    }, undefined, { timeout: storyTimeoutMs }).catch(async () => {
      assert.fail(`${scheme} ${story.id} ${label}: expected one open modal holding focus, found ${await openModals()} (focus inside: ${await focusInsideTheModal()})`);
    });
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      assert.equal(await focusInsideTheModal(), true, `${scheme} ${story.id} ${label}: ${key} left the modal`);
    }
  };

  await assertOneFocusedModal('on load');
  await setOpen(false);
  await page.waitForFunction(() => ![...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
    .some((modal) => !modal.closest('[data-muxui-state-exiting]')), undefined, { timeout: storyTimeoutMs });
  await setOpen(true);
  await assertOneFocusedModal('after open false then true');
}

async function assertDialogLifecycleDismissal(page, baseUrl, story, scheme) {
  const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
  await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
  await waitForStory(page, scheme);
  await waitForDocumentAnimations(page);
  await waitForLifecycleReadiness(page);

  const waitForOpen = (selector) => page.waitForFunction((dialogSelector) => {
    const dialog = document.querySelector(dialogSelector);
    const backdrop = dialog?.closest('.muxui-dialog__backdrop');
    if (!backdrop || backdrop.hasAttribute('data-muxui-state-exiting')) return false;
    const style = getComputedStyle(backdrop);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }, selector, { timeout: storyTimeoutMs });
  const waitForClosed = () => page.waitForFunction(
    () => document.querySelector('.muxui-dialog__backdrop') === null,
    undefined,
    { timeout: storyTimeoutMs },
  );
  // A lifecycle row's Dialog opens on its own, closes from its button, reopens from its trigger, and closes on Escape.
  const dismissAndReopen = async (state, cycles) => {
    const dialog = `.muxui-dialog.muxui-storybook-lifecycle-dialog-${state}`;
    const trigger = page.locator(`[data-muxui-storybook-lifecycle="${state}"] .muxui-dialog__trigger`);
    const close = page.locator(`${dialog} .muxui-dialog__close`);
    await waitForOpen(dialog);
    await close.click();
    await waitForClosed();
    for (let cycle = 0; cycle < cycles; cycle += 1) {
      await trigger.click();
      await waitForOpen(dialog);
      await close.click();
      await waitForClosed();
    }
    await trigger.click();
    await waitForOpen(dialog);
    await page.keyboard.press('Escape');
    await waitForClosed();
  };
  const selectRow = async (state) => {
    await page.locator('[data-muxui-storybook-lifecycle-select="Dialog"]').selectOption(state);
    await page.waitForFunction((row) => document.querySelector(
      `[data-muxui-storybook-lifecycle="${row}"] .muxui-storybook-transition-status`,
    )?.getAttribute('data-muxui-storybook-transition') === 'open', state, { timeout: storyTimeoutMs });
  };

  // The open row is the selected one on load, then the selector hands the page to each transition row in turn.
  await dismissAndReopen('open', 1);
  await selectRow('entering');
  await dismissAndReopen('entering', 2);
  await selectRow('exiting');
  await dismissAndReopen('exiting', 0);
}


export async function runA11yWorker({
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
  signal,
  onProgress,
  failures,
}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(storyTimeoutMs);
  page.setDefaultTimeout(storyTimeoutMs);
  const viewport = page.viewportSize();
  const coverage = [];
  try {
    for (const scheme of schemes) {
      throwIfAborted(signal);
      onProgress?.(`${scheme} interaction and matrix proof`);
      if (autocompleteInteraction) {
        try {
          await assertDisabledAutocompleteKeyboard(page, baseUrl, autocompleteInteraction, scheme);
          coverage.push(`${scheme}:autocomplete-keyboard`);
        } catch (error) {
          recordPageFailure(failures, { scheme, id: autocompleteInteraction.id, family: 'Autocomplete', check: 'keyboard' }, error, { signal });
        }
      }
      if (nestedMenu) {
        try {
          await assertNestedMenuKeyboard(page, baseUrl, nestedMenu, scheme);
          coverage.push(`${scheme}:menu-nested-keyboard`);
        } catch (error) {
          recordPageFailure(failures, { scheme, id: nestedMenu.id, family: 'Menu', check: 'nested keyboard' }, error, { signal });
        }
      }
      if (buttonMatrix) {
        try {
          await assertButtonMatrix(page, baseUrl, buttonMatrix, scheme);
          coverage.push(`${scheme}:button-matrix`);
        } catch (error) {
          recordPageFailure(failures, { scheme, id: buttonMatrix.id, family: 'Button', check: 'matrix' }, error, { signal });
        }
      }
      for (const story of [...defaults, ...states, ...(linkIconComposition ? [linkIconComposition] : [])]) {
        try {
          throwIfAborted(signal);
          onProgress?.(`${scheme} ${storyFamily(story)} ${story.name}`);
          const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
          await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
          await waitForStory(page, scheme);
          await waitForDocumentAnimations(page);
          const family = storyFamily(story);
          if (story.name === 'States') await waitForLifecycleReadiness(page);
          await page.addScriptTag({ content: axe.source });
          const interactionOpen = story.name === 'States' && INTERACTION_OPEN_LOCATORS[family];
          if (interactionOpen) {
            await waitForInteractionOpen(page, family);
            await waitForDocumentAnimations(page);
            const portalResult = await runAxe(page, `${interactionOpen.overlay}:not([hidden])`);
            assert.equal(
              portalResult.violations.length,
              0,
              `${scheme} ${story.id} (${family}) open portal has axe violations:\n${formatViolations(portalResult.violations)}`,
            );
            const controlledOpen = manifest.families.find(({ family: name }) => name === family)?.props.includes('open');
            if (!controlledOpen) {
              await focusInteractionOverlayForDismissal(page, family);
              await page.keyboard.press('Escape');
              await waitForInteractionClosed(page, family);
            }
          }
          const result = await runAxe(page);
          assert.equal(
            result.violations.length,
            0,
            `${scheme} ${story.id} (${storyFamily(story)}) has axe violations:\n${formatViolations(result.violations)}`,
          );
          coverage.push(`${scheme}:axe:${story.id}`);
          if (story.name === 'States' && family === 'Dialog') {
            await assertDialogLifecycleDismissal(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:dialog-state-dismissal`);
          }
          if (story.name === 'States' && MODAL_STATE_FAMILIES.includes(family)) {
            await assertModalControlsOpen(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:modal-controls-open:${family}`);
          }
        } catch (error) {
          const failure = { scheme, id: story.id, family: storyFamily(story) };
          if (signal.aborted || error?.name === 'AssertionError') {
            recordPageFailure(failures, failure, error, { signal });
            continue;
          }
          const diagnostics = await page.evaluate(() => ({
            body: document.body?.innerText?.slice(0, 1_000),
            html: document.documentElement?.outerHTML?.slice(0, 2_000),
            root: document.querySelector('#storybook-root')?.outerHTML?.slice(0, 2_000),
            surfaceCount: document.querySelectorAll('.muxui-storybook-surface').length,
            rootChildCount: document.querySelector('#storybook-root')?.childElementCount,
          })).catch(() => ({ body: '', html: '' }));
          recordPageFailure(failures, failure, new Error(
            `${scheme} ${story.id} (${storyFamily(story)}) failed to render before axe evaluation: ${error.message}\n`
              + `body=${diagnostics.body}\nroot=${diagnostics.root}\n`
              + `surfaceCount=${diagnostics.surfaceCount} rootChildCount=${diagnostics.rootChildCount}\n`
              + `html=${diagnostics.html}`,
            { cause: error },
          ), { signal });
        }
      }
      // Each family's colour page paints only canonical Mux tokens. It gets a visit of its own, so its paints are collected
      // before any overlay opens or axe is injected. They are measured at the page workers' viewport; every other check here
      // keeps the context's default.
      await page.setViewportSize(pageVisitViewport);
      try {
        for (const story of colourPages) {
          throwIfAborted(signal);
          onProgress?.(`${scheme} ${storyFamily(story)} ${story.name} colours`);
          try {
            const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
            await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
            await waitForStory(page, scheme);
            await waitForDocumentAnimations(page);
            await auditPagePaints(page, { scheme, id: story.id, coverage, failures, signal });
          } catch (error) {
            recordPageFailure(failures, { scheme, id: story.id, family: storyFamily(story), check: 'colours' }, error, { signal });
          }
        }
      } finally {
        await page.setViewportSize(viewport);
      }
      for (const story of browserProofs) {
        throwIfAborted(signal);
        onProgress?.(`${scheme} ${storyFamily(story)} Browser proof`);
        try {
          await waitForBrowserProof(page, story, baseUrl, scheme);
          coverage.push(`${scheme}:browser-proof:${story.id}`);
        } catch (error) {
          recordPageFailure(failures, { scheme, id: story.id, family: storyFamily(story), check: 'browser proof' }, error, { signal });
        }
      }
    }
    return coverage;
  } finally {
    try {
      await context.close();
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

// Each page visit also collects the canonical-colour paints, so the workers measure at the colour proof's viewport.
export async function runSelectedPageA11yWorker({ browser, baseUrl, stories, schemes, signal, onProgress, failures }) {
  const context = await browser.newContext({ viewport: pageVisitViewport });
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(storyTimeoutMs);
  page.setDefaultTimeout(storyTimeoutMs);
  const coverage = [];
  try {
    for (const scheme of schemes) {
      for (const story of stories) {
        throwIfAborted(signal);
        const family = storyFamily(story);
        onProgress?.(`${scheme} ${family}/${story.name}`);
        // The page's dedicated check runs first. Its failure is recorded and the visit below still
        // collects the page's paints and runs axe, so no proof loses its evidence to another.
        try {
          if (story.exportName === 'BrowserProof') {
            await waitForBrowserProof(page, story, baseUrl, scheme);
            coverage.push(`${scheme}:browser-proof:${story.id}`);
          } else if (story.name === 'Disabled items keyboard navigation') {
            await assertDisabledAutocompleteKeyboard(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:autocomplete-keyboard:${story.id}`);
          } else if (story.name === 'Nested submenu keyboard navigation') {
            await assertNestedMenuKeyboard(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:menu-nested-keyboard:${story.id}`);
          } else if (story.name === 'Variant × size') {
            await assertButtonMatrix(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:button-matrix:${story.id}`);
          }
        } catch (error) {
          recordPageFailure(failures, { scheme, id: story.id, family }, error, { signal });
        }
        try {
          const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
          await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
          await waitForStory(page, scheme);
          await waitForDocumentAnimations(page);
          if (story.name === 'States') await waitForLifecycleReadiness(page);
          // Paints are collected before any overlay opens or axe is injected, as the standalone colour proof did.
          await auditPagePaints(page, { scheme, id: story.id, coverage, failures, signal });
          await page.addScriptTag({ content: axe.source });

          const interactionOpen = openLocatorsOf(story);
          if (interactionOpen) {
            try {
              await openStoryOverlay(page, story, scheme);
              await waitForDocumentAnimations(page);
              // A Block's panel is part of what the Block paints, so its paints are audited open, as the closed page was above.
              if (interactionOpen.press) {
                const open = { coverage: [], failures: [] };
                await auditPagePaints(page, { scheme, id: story.id, ...open, signal });
                coverage.push(...open.coverage.map(() => openPaintCoverageKey(scheme, story.id)));
                failures.push(...open.failures.map((failure) => ({ ...failure, check: 'open paints' })));
              }
              const portalResult = await runAxe(page, `${interactionOpen.overlay}:not([hidden])`);
              assert.equal(
                portalResult.violations.length,
                0,
                `${scheme} ${story.id} open portal has axe violations:\n${formatViolations(portalResult.violations)}`,
              );
              coverage.push(`${scheme}:open-portal:${story.id}`);
              const controlledOpen = manifest.families.find(({ family: name }) => name === family)?.props.includes('open');
              if (!controlledOpen) {
                // The full-page axe run below happens after dismissal; check open-state
                // page contrast first so component proof covers everything theme proof does.
                const openContrast = await runAxe(page, undefined, { runOnly: { type: 'rule', values: ['color-contrast'] } });
                assert.equal(
                  openContrast.violations.length,
                  0,
                  `${scheme} ${story.id} (${family}) open state has colour contrast violations:\n${formatViolations(openContrast.violations)}`,
                );
                await focusInteractionOverlayForDismissal(page, family);
                await page.keyboard.press('Escape');
                await waitForInteractionClosed(page, family);
              }
            } finally {
              await closeStoryOverlay(page, story);
            }
          }

          const result = await runAxe(page);
          assert.equal(
            result.violations.length,
            0,
            `${scheme} ${story.id} (${family}) has axe violations:\n${formatViolations(result.violations)}`,
          );
          coverage.push(`${scheme}:axe:${story.id}`);
          if (story.exportName === 'Controlled' && ['PromptComposer', 'Message'].includes(family)) {
            const output = page.locator(`[data-muxui-controlled-values="${family}"]`);
            if (family === 'PromptComposer') {
              await page.locator('.muxui-prompt-composer__input').fill('Edited controlled draft');
              await page.waitForFunction(() => JSON.parse(document.querySelector('[data-muxui-controlled-values="PromptComposer"]').textContent).value === 'Edited controlled draft');
              await page.getByRole('button', { name: /Model/u }).click();
              await page.getByRole('option', { name: 'Detailed', exact: true }).click();
              assert.deepEqual(JSON.parse(await output.textContent()), { value: 'Edited controlled draft', selectedModel: 'detailed' });
            } else {
              await page.locator('.muxui-message__sources-trigger').click();
              await page.waitForFunction(() => JSON.parse(document.querySelector('[data-muxui-controlled-values="Message"]').textContent).sourcesExpanded === true);
              assert.equal(await page.locator('.muxui-message__sources a').first().isVisible(), true);
            }
            coverage.push(`${scheme}:controlled-callbacks:${story.id}`);
          }
          if (story.name === 'States' && family === 'Dialog') {
            await assertDialogLifecycleDismissal(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:dialog-state-dismissal:${story.id}`);
          }
          if (story.name === 'States' && MODAL_STATE_FAMILIES.includes(family)) {
            await assertModalControlsOpen(page, baseUrl, story, scheme);
            coverage.push(`${scheme}:modal-controls-open:${story.id}`);
          }
        } catch (error) {
          recordPageFailure(failures, { scheme, id: story.id, family }, error, { signal });
        }
      }
    }
    return coverage;
  } finally {
    try {
      await context.close();
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

export function expectedSelectedPageCoverage(stories, schemes) {
  return schemes.flatMap((scheme) => stories.flatMap((story) => [
    `${scheme}:axe:${story.id}`,
    paintCoverageKey(scheme, story.id),
    ...(story.exportName === 'BrowserProof' ? [`${scheme}:browser-proof:${story.id}`] : []),
    ...(story.exportName === 'Controlled' && ['PromptComposer', 'Message'].includes(storyFamily(story)) ? [`${scheme}:controlled-callbacks:${story.id}`] : []),
    ...(story.name === 'Disabled items keyboard navigation' ? [`${scheme}:autocomplete-keyboard:${story.id}`] : []),
    ...(story.name === 'Nested submenu keyboard navigation' ? [`${scheme}:menu-nested-keyboard:${story.id}`] : []),
    ...(story.name === 'Variant × size' ? [`${scheme}:button-matrix:${story.id}`] : []),
    ...(openLocatorsOf(story) ? [`${scheme}:open-portal:${story.id}`] : []),
    ...(openLocatorsOf(story)?.press ? [openPaintCoverageKey(scheme, story.id)] : []),
    ...(story.name === 'States' && storyFamily(story) === 'Dialog' ? [`${scheme}:dialog-state-dismissal:${story.id}`] : []),
    ...(story.name === 'States' && MODAL_STATE_FAMILIES.includes(storyFamily(story)) ? [`${scheme}:modal-controls-open:${story.id}`] : []),
  ])).sort();
}

// Each page visit also collects the canonical-colour paints, so the workers measure at the colour proof's viewport.
export async function runThemeContrastWorker({ browser, baseUrl, stories, schemes, signal, onProgress, failures }) {
  const context = await browser.newContext({ viewport: pageVisitViewport });
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(storyTimeoutMs);
  page.setDefaultTimeout(storyTimeoutMs);
  const coverage = [];
  try {
    for (const scheme of schemes) {
      for (const story of stories) {
        throwIfAborted(signal);
        const family = storyFamily(story);
        onProgress?.(`${scheme} ${family}/${story.name} contrast`);
        try {
          const storyUrl = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story&globals=${encodeURIComponent(`colorScheme:${scheme}`)}`;
          await page.goto(storyUrl, { waitUntil: 'domcontentloaded' });
          await waitForStory(page, scheme);
          await waitForDocumentAnimations(page);
          if (story.name === 'States') await waitForLifecycleReadiness(page);
          // Paints are collected before any overlay opens or axe is injected, as the standalone colour proof did.
          await auditPagePaints(page, { scheme, id: story.id, coverage, failures, signal });
          if (story.name === 'States' && INTERACTION_OPEN_LOCATORS[family]) {
            await waitForInteractionOpen(page, family);
            await waitForDocumentAnimations(page);
          }
          await page.addScriptTag({ content: axe.source });
          const result = await runAxe(page, undefined, {
            runOnly: { type: 'rule', values: ['color-contrast'] },
          });
          assert.equal(
            result.violations.length,
            0,
            `${scheme} ${story.id} (${family}) has colour contrast violations:\n${formatViolations(result.violations)}`,
          );
          coverage.push(`${scheme}:${story.id}:color-contrast`);
        } catch (error) {
          recordPageFailure(failures, { scheme, id: story.id, family }, error, { signal });
        }
      }
    }
    return coverage;
  } finally {
    try {
      await context.close();
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

/** The component families the family audit covers, which its shards partition. Block pages are audited page by page instead. */
export const auditedFamilies = manifest.families.map(({ family }) => family);
