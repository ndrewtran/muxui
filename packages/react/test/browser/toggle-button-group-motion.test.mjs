import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { ToggleButtonGroupFocusFixture } from '../fixtures/toggle-button-group-focus-fixture.mjs';
import { ToggleButtonGroupMotionFixture } from '../fixtures/toggle-button-group-motion-fixture.mjs';
import { ToggleButton, ToggleButtonGroup } from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { assertCrossesSelected, assertEntersInPlace, assertFillClear, assertFollowsDirection, assertHiddenInForcedColors, assertIdle, assertJumped, assertLayerColor, assertParksWithoutFade, assertReentersFromFade, assertSkipsItem, assertTravelled, faded, pointOnto, settledOn, travel } from './hover-layer-probes.mjs';

/** Declares a test once per engine `MUXUI_BROWSER_ENGINES` names, Chromium alone by default; `body` gets the engine. */
function engineTest(name, options, body) {
  for (const engine of browserEngines()) test(`${name} in ${engine}`, options, (t) => body(t, engine));
}

function documentHtml() {
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    :root { --muxui-semantic-motion-state-duration: 1200ms; --muxui-semantic-motion-state-transition-duration: 1200ms; --muxui-semantic-motion-state-transition-spring-visual-duration: 1200ms; }
    body { margin: 32px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong); font-family: system-ui, sans-serif; }
    main { display: grid; gap: 20px; max-width: 760px; }
    section { display: grid; gap: 8px; justify-items: start; }
    output { font-size: 12px; }
    .fixture-rounded-group { gap: 6px; border: none; overflow: visible; }
    .fixture-rounded-group > .muxui-toggle-button { border: none; border-radius: 12px 4px 12px 4px; }
    .fixture-swatch-group { gap: 8px; border: none; overflow: visible; }
    .fixture-swatch-group > .muxui-toggle-button { border: none; border-radius: 50%; inline-size: 40px; block-size: 40px; padding: 0; }
    .fixture-swatch { display: block; flex: none; inline-size: 16px; block-size: 16px; border-radius: 50%; background: currentColor; }
    .fixture-swatch-group.fixture-square > .muxui-toggle-button { border-radius: 0; }
    .muxui-toggle-button-group.fixture-soft > .muxui-toggle-button { border-radius: var(--fixture-radius, 18px); }
    .fixture-nudge > .muxui-toggle-button[data-muxui-state-selected] { translate: 0 4px; }
  </style>`, body: `<div id="root">${renderToString(React.createElement(ToggleButtonGroupMotionFixture))}</div>`, entry: '/test/fixtures/toggle-button-group-motion-browser-entry.mjs' });
}

function assertRectsClose(actual, expected, message = 'rectangles should align') {
  assert.ok(actual && expected, message);
  for (const key of ['left', 'top', 'width', 'height']) {
    assert.ok(Math.abs(actual[key] - expected[key]) < 0.75, `${message}: ${key} ${actual[key]} vs ${expected[key]}`);
  }
}

async function readGroup(page, selector) {
  return page.locator(selector).evaluate((root) => {
    const buttons = [...root.querySelectorAll(':scope > .muxui-toggle-button')];
    const selected = buttons.filter((button) => button.hasAttribute('data-muxui-state-selected')
      || button.getAttribute('aria-checked') === 'true'
      || button.getAttribute('aria-pressed') === 'true');
    const indicator = root.querySelector('.muxui-toggle-button-group__motion-indicator');
    const rect = (node) => {
      const value = node?.getBoundingClientRect();
      return value ? { left: value.left, top: value.top, width: value.width, height: value.height } : null;
    };
    const zIndex = (node) => (node ? Number.parseInt(getComputedStyle(node).zIndex, 10) : Number.NaN);
    return {
      selected: selected.map((button) => button.textContent.trim()),
      selectedRects: selected.map(rect),
      buttons: buttons.map(rect),
      buttonBackgrounds: buttons.map((button) => getComputedStyle(button).backgroundColor),
      indicator: rect(indicator),
      indicatorBackground: indicator ? getComputedStyle(indicator).backgroundColor : null,
      indicatorOpacity: indicator ? getComputedStyle(indicator).opacity : null,
      selectedBackground: selected[0] ? getComputedStyle(selected[0]).backgroundColor : null,
      selectedOpacity: selected[0] ? getComputedStyle(selected[0]).opacity : null,
      zIndex: {
        hover: zIndex(root.querySelector('.muxui-toggle-button-group__hover')),
        button: zIndex(buttons[0]),
        indicator: zIndex(indicator),
        foreground: zIndex(root.querySelector('.muxui-toggle-button-group__motion-foreground')),
      },
      foregroundCount: root.querySelectorAll('.muxui-toggle-button-group__motion-label').length,
      internalCount: root.querySelectorAll('[data-muxui-toggle-motion-internal]').length,
      ready: root.hasAttribute('data-muxui-toggle-motion-ready'),
      reduced: root.hasAttribute('data-muxui-toggle-motion-reduced'),
      trailing: root.hasAttribute('data-muxui-toggle-motion-trailing'),
      motion: root.getAttribute('data-muxui-toggle-motion'),
    };
  });
}

// Serialized into the page by recordFrames, so it must stay self-contained.
function sampleTravel(selector) {
  const root = document.querySelector(selector);
  const buttons = [...root.querySelectorAll(':scope > .muxui-toggle-button')];
  const selected = buttons.filter((button) => button.hasAttribute('data-muxui-state-selected')
    || button.getAttribute('aria-checked') === 'true'
    || button.getAttribute('aria-pressed') === 'true');
  const indicator = root.querySelector('.muxui-toggle-button-group__motion-indicator');
  const foreground = root.querySelector('.muxui-toggle-button-group__motion-foreground');
  const rect = (node) => {
    const value = node?.getBoundingClientRect();
    return value ? { left: value.left, top: value.top, width: value.width, height: value.height } : null;
  };
  if (!indicator) return null;
  return {
    trailing: root.hasAttribute('data-muxui-toggle-motion-trailing'),
    buttonBackgrounds: buttons.map((button) => getComputedStyle(button).backgroundColor),
    indicator: rect(indicator),
    selectedRects: selected.map(rect),
    indicatorOpacity: getComputedStyle(indicator).opacity,
    foregroundOpacity: getComputedStyle(foreground).opacity,
    foregroundClip: getComputedStyle(foreground).clipPath,
    buttons: buttons.map(rect),
    labels: [...foreground.children].map(rect),
  };
}

const STATE_DURATIONS = ['--muxui-semantic-motion-state-duration', '--muxui-semantic-motion-state-transition-duration', '--muxui-semantic-motion-state-transition-spring-visual-duration'];

// The page's slow state motion keeps the selection travel observable; hover needs only a short one.
function setStateDuration(page, duration) {
  return page.evaluate(([properties, value]) => {
    for (const property of properties) {
      if (value) document.documentElement.style.setProperty(property, value);
      else document.documentElement.style.removeProperty(property);
    }
  }, [STATE_DURATIONS, duration]);
}

async function waitForSelected(page, selector, text) {
  await page.waitForFunction(({ rootSelector, expected }) => {
    const root = document.querySelector(rootSelector);
    return [...(root?.querySelectorAll(':scope > .muxui-toggle-button') ?? [])]
      .some((button) => (button.hasAttribute('data-muxui-state-selected') || button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true')
        && button.textContent.trim() === expected);
  }, { rootSelector: selector, expected: text });
}

async function waitForAlignment(page, selector) {
  await page.waitForFunction((rootSelector) => {
    const root = document.querySelector(rootSelector);
    const selected = [...(root?.querySelectorAll(':scope > .muxui-toggle-button') ?? [])]
      .find((button) => button.hasAttribute('data-muxui-state-selected') || button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true');
    const indicator = root?.querySelector('.muxui-toggle-button-group__motion-indicator');
    if (!selected || !indicator || getComputedStyle(indicator).opacity === '0') return false;
    const a = selected.getBoundingClientRect();
    const b = indicator.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 0.75 && Math.abs(a.top - b.top) < 0.75
      && Math.abs(a.width - b.width) < 0.75 && Math.abs(a.height - b.height) < 0.75;
  }, selector);
}

// The selection fill's frame recordings are tuned to Chromium, so this test runs there only, and is skipped where
// MUXUI_BROWSER_ENGINES leaves Chromium out; the ring tests below run in every engine named.
const chromiumSkip = !browserEngines().includes('chromium') && 'runs in Chromium only, which MUXUI_BROWSER_ENGINES leaves out';

test('ToggleButtonGroup selection fill follows state with a restrained trailing stretch', { timeout: 90_000, skip: chromiumSkip }, async () => {
  const engine = 'chromium';
  const serverMarkup = renderToString(React.createElement(ToggleButtonGroupMotionFixture));
  assert.equal(serverMarkup.includes('data-muxui-toggle-motion'), false);
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, []);

    const primary = '#primary-toggle';
    const initial = await readGroup(page, primary);
    assert.deepEqual(initial.selected, ['One']);
    assert.equal(initial.motion, 'single');
    assert.equal(initial.internalCount, 4, 'hover layer, focus ring, fill and label layer are internal');
    assert.equal(initial.foregroundCount, 3);
    assert.equal(initial.ready, true);
    assertRectsClose(initial.indicator, initial.selectedRects[0], 'initial fill should cover selected button');
    const { hover: hoverLayer, button: buttonLayer, indicator: fillLayer, foreground: labelLayer } = initial.zIndex;
    assert.ok(hoverLayer < buttonLayer && buttonLayer < fillLayer && fillLayer < labelLayer,
      `hover layer paints under the buttons, the moving fill over their dividers, and the label copy over the fill: ${JSON.stringify(initial.zIndex)}`);

    await page.locator(`${primary} > .muxui-toggle-button`).first().hover();
    // The fill fades to its hover colour; read it once the fade ends.
    await settleFill(page, primary);
    const selectedHover = await readGroup(page, primary);
    assert.notEqual(selectedHover.indicatorBackground, initial.indicatorBackground, 'selected hover should use the existing neutral90 fill token');
    await page.mouse.move(0, 0);

    // An unselected button hands its hover fill to one layer that moves between buttons.
    const single = { page, layer: `${primary} .muxui-toggle-button-group__hover`, items: `${primary} > .muxui-toggle-button` };
    await setStateDuration(page, '160ms');
    await pointOnto(single, 1);
    await settledOn(single, 1);
    await assertFillClear(single, 1, 'hovered unselected button leaves its fill to the hover layer');
    await assertLayerColor(single, 'color-mix(in srgb, var(--muxui-semantic-surface-strong) 8%, transparent)', 'hover layer keeps the unselected hover colour');
    const labelColors = await page.locator(single.items).evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).color));
    assert.notEqual(labelColors[1], labelColors[2], 'hover text colour stays on the real button');
    await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'dark'));
    await assertFillClear(single, 1, 'the dark scheme hover rule leaves the fill to the layer too');
    await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'light'));
    assertTravelled(await travel(single, 1, 2), 'single-select hover');
    await assertIdle(single, 'single-select hover');
    await assertHiddenInForcedColors(single, 'forced colors hide the single-select hover layer');
    await assertEntersInPlace(single, 2, 1, 'single-select hover entering the group');
    await assertReentersFromFade(single, 1, 2, 'single-select hover re-entering during its fade');
    // The layer rides under the fill: select the middle button, then sweep over it and out the other side.
    await page.evaluate(() => window.__toggleSetPrimary('long'));
    await waitForSelected(page, primary, 'Longer selection');
    await waitForAlignment(page, primary);
    await assertCrossesSelected(single, 0, 1, 2, 'single-select hover crossing the selected button');
    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    await waitForAlignment(page, primary);
    await page.mouse.move(0, 0);
    await faded(single);
    await assertFollowsDirection(single, 0, 'single-select hover');
    await assertParksWithoutFade(single, (duration) => setStateDuration(page, duration), 'single-select hover');
    await setStateDuration(page, '160ms');

    await page.evaluate(() => document.querySelector('#primary-toggle').setAttribute('data-muxui-motion', 'reduced'));
    await page.waitForFunction((selector) => document.querySelector(selector)?.hasAttribute('data-muxui-hover-reduced'), single.layer);
    assertJumped(await travel(single, 1, 2), 'reduced single-select hover');
    await page.evaluate(() => document.querySelector('#primary-toggle').removeAttribute('data-muxui-motion'));
    await page.waitForFunction((selector) => !document.querySelector(selector)?.hasAttribute('data-muxui-hover-reduced'), single.layer);
    await setStateDuration(page);
    // The flow below hovers the second button.
    await pointOnto(single, 1);
    await page.waitForFunction((selector) => document.querySelectorAll(`${selector} > .muxui-toggle-button`)[1]?.hasAttribute('data-muxui-state-hovered'), primary);

    const travelRecording = await recordFrames(page, sampleTravel, primary);
    await page.evaluate(() => window.__toggleSetPrimary('two'));
    await waitForSelected(page, primary, 'Two');
    await waitForAlignment(page, primary);
    const travelFrames = (await travelRecording.stop()).filter(({ trailing }) => trailing);
    // Assert on the widest trailing frame: the stretch peak is brief.
    const inFlight = travelFrames.reduce((widest, frame) => (frame.indicator.width > (widest?.indicator.width ?? -1) ? frame : widest), null);
    assert.equal(inFlight?.trailing, true, `trailing travel is recorded: ${JSON.stringify(travelFrames)}`);
    assert.equal(inFlight.buttonBackgrounds[1], 'rgba(0, 0, 0, 0)', 'hover paint should not cover the outgoing moving fill');
    assert.ok(inFlight.indicator && initial.indicator);
    assert.ok(inFlight.indicator.left !== initial.indicator.left, 'fill should physically move toward the next button');
    assert.ok(inFlight.indicator.width > Math.max(initial.indicator.width, inFlight.selectedRects[0].width) + 0.2,
      `trailing travel should briefly stretch the fill: ${JSON.stringify({ initial, inFlight })}`);
    const settledTwo = await readGroup(page, primary);
    assertRectsClose(settledTwo.indicator, settledTwo.selectedRects[0], 'fill should settle exactly on target');

    for (const [id, text, scheme] of [['one', 'One', 'dark'], ['two', 'Two', 'light']]) {
      const themeRecording = await recordFrames(page, sampleTravel, primary);
      await page.evaluate(({ id, scheme }) => {
        // Match a host's commit-time theme refresh before the selection paints.
        const observer = new MutationObserver(() => {
          observer.disconnect();
          document.documentElement.setAttribute('data-muxui-color-scheme', scheme);
          document.documentElement.removeAttribute('data-muxui-motion');
          document.documentElement.setAttribute('data-muxui-motion', 'full');
        });
        observer.observe(document.querySelector('#primary-toggle'), { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
        window.__toggleSetPrimary(id);
      }, { id, scheme });
      await waitForSelected(page, primary, text);
      await waitForAlignment(page, primary);
      const themeFrames = (await themeRecording.stop()).filter(({ trailing }) => trailing);
      assert.ok(themeFrames.some(({ indicator, selectedRects }) => Math.abs(indicator.left - selectedRects[0].left) > 1), `${scheme}: unchanged full motion must preserve moving selection`);
      assert.ok(new Set(themeFrames.map(({ foregroundClip }) => foregroundClip)).size > 1, `${scheme}: foreground clip follows the movement`);
      for (const frame of themeFrames) {
        assert.equal(frame.indicatorOpacity, '1');
        assert.equal(frame.foregroundOpacity, '1');
        assert.equal(frame.labels.length, frame.buttons.length, 'one foreground label per button');
        frame.labels.forEach((label, index) => assertRectsClose(label, frame.buttons[index], 'foreground label retains button geometry'));
      }
    }

    // Reverse in the same frame that records the moving fill, then read the fill
    // one frame after the reversal commits.
    const reversalRecording = await recordFrames(page, (selector, state) => {
      const root = document.querySelector(selector);
      const rect = root.querySelector('.muxui-toggle-button-group__motion-indicator')?.getBoundingClientRect();
      const indicator = rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
      const selected = [...root.querySelectorAll(':scope > .muxui-toggle-button')]
        .find((button) => button.hasAttribute('data-muxui-state-selected') || button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true')
        ?.textContent.trim();
      if (!state.started) {
        state.started = true;
        state.startLeft = indicator?.left;
        window.__toggleSetPrimary('long');
        return null;
      }
      if (!state.reversed) {
        if (selected !== 'Longer selection' || !indicator || Math.abs(indicator.left - state.startLeft) < 0.5) return null;
        state.reversed = true;
        window.__toggleSetPrimary('one');
        return { phase: 'beforeReverse', indicator };
      }
      if (selected !== 'One' || state.afterReverse) return null;
      state.committedFrames = (state.committedFrames ?? 0) + 1;
      if (state.committedFrames < 2) return null;
      state.afterReverse = true;
      return { phase: 'afterReverse', indicator };
    }, primary);
    await reversalRecording.waitFor(({ state }) => state.afterReverse);
    const reversalFrames = await reversalRecording.stop();
    const beforeReverse = reversalFrames.find(({ phase }) => phase === 'beforeReverse');
    const afterReverse = reversalFrames.find(({ phase }) => phase === 'afterReverse');
    assert.ok(beforeReverse?.indicator && afterReverse?.indicator);
    assert.ok(Math.abs(afterReverse.indicator.left - beforeReverse.indicator.left) < 28,
      `reversal should continue from the rendered position: ${JSON.stringify({ beforeReverse, afterReverse })}`);
    await waitForAlignment(page, primary);

    await page.evaluate(() => window.__toggleClearPrimary());
    await page.waitForFunction(() => ![...document.querySelectorAll('#primary-toggle > .muxui-toggle-button')]
      .some((button) => button.hasAttribute('data-muxui-state-selected') || button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true'));
    await page.waitForFunction(() => !document.querySelector('#primary-toggle[data-muxui-toggle-motion-ready]'));
    const cleared = await readGroup(page, primary);
    assert.equal(cleared.indicatorOpacity, '0');
    assert.equal(cleared.ready, false);
    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    await waitForAlignment(page, primary);

    await page.evaluate(() => window.__toggleSetPrimary('long'));
    await page.waitForFunction(() => document.querySelector('#primary-toggle[data-muxui-toggle-motion-trailing]'));
    await page.evaluate(() => document.querySelector('#primary-toggle').setAttribute('data-muxui-motion', 'reduced'));
    await page.waitForFunction(() => document.querySelector('#primary-toggle[data-muxui-toggle-motion-reduced]'));
    const interrupted = await readGroup(page, primary);
    assert.equal(interrupted.trailing, false);
    assertRectsClose(interrupted.indicator, interrupted.selectedRects[0], 'a real reduced preference change immediately settles active travel');
    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    await waitForAlignment(page, primary);
    await page.evaluate(() => window.__toggleSetPrimary('long'));
    await waitForSelected(page, primary, 'Longer selection');
    await waitForAlignment(page, primary);
    const reduced = await readGroup(page, primary);
    assert.equal(reduced.reduced, true);
    assert.equal(reduced.trailing, false);
    assertRectsClose(reduced.indicator, reduced.selectedRects[0], 'reduced motion should settle immediately');
    await page.evaluate(() => document.querySelector('#primary-toggle').removeAttribute('data-muxui-motion'));
    await page.waitForFunction(() => !document.querySelector('#primary-toggle[data-muxui-toggle-motion-reduced]'));
    const resumedRecording = await recordFrames(page, sampleTravel, primary);
    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    await waitForAlignment(page, primary);
    assert.ok((await resumedRecording.stop()).some(({ trailing }) => trailing), 'restoring full motion animates subsequent selection');

    const multiple = '#multiple-toggle';
    const multipleInitial = await readGroup(page, multiple);
    assert.equal(multipleInitial.motion, null);
    assert.equal(multipleInitial.internalCount, 2, 'only the hover layer and focus ring join a multiple-selection group');
    assert.equal(multipleInitial.foregroundCount, 0);
    await page.evaluate(() => window.__toggleSetMultiple(['long']));
    await page.waitForFunction(() => document.querySelectorAll('#multiple-toggle > .muxui-toggle-button[data-muxui-state-selected]').length === 1);
    const multipleNext = await readGroup(page, multiple);
    assert.deepEqual(multipleNext.selected, ['Longer selection']);
    assert.equal(multipleNext.indicator, null);

    // A multiple-selection group gets the same layer, over the same layering. It skips disabled buttons and rides under selected ones.
    const many = { page, layer: `${multiple} .muxui-toggle-button-group__hover`, items: `${multiple} > .muxui-toggle-button` };
    await setStateDuration(page, '160ms');
    assertTravelled(await travel(many, 0, 2), 'multiple-selection hover');
    await assertFillClear(many, 2, 'hovered unselected button leaves its fill to the hover layer');
    const layering = await page.locator(multiple).evaluate((root) => ({
      isolation: getComputedStyle(root).isolation,
      hover: getComputedStyle(root.querySelector('.muxui-toggle-button-group__hover')).zIndex,
      button: getComputedStyle(root.querySelector('.muxui-toggle-button')).zIndex,
    }));
    assert.deepEqual(layering, { isolation: 'isolate', hover: '0', button: '1' });
    await assertSkipsItem(many, 2, 3, 'disabled button');
    await assertCrossesSelected(many, 0, 1, 2, 'multiple-selection hover crossing the selected button');
    await pointOnto(many, 1);
    await settledOn(many, 1);
    assert.notEqual(await page.locator(`${multiple} > .muxui-toggle-button`).nth(1).evaluate((button) => getComputedStyle(button).backgroundColor), 'rgba(0, 0, 0, 0)', 'selected button keeps its own fill');
    await page.mouse.move(0, 0);
    await setStateDuration(page);

    const required = '#required-toggle';
    await page.locator(`${required} > .muxui-toggle-button`).first().click();
    // Negative check: a required group must not clear its only selection, which has no event to await.
    await page.waitForTimeout(30);
    assert.deepEqual((await readGroup(page, required)).selected, ['One']);

    const vertical = '#vertical-toggle';
    await page.evaluate(() => window.__toggleSetVertical('long'));
    await waitForSelected(page, vertical, 'Longer selection');
    await waitForAlignment(page, vertical);
    const verticalState = await readGroup(page, vertical);
    assertRectsClose(verticalState.indicator, verticalState.selectedRects[0], 'vertical fill should settle on target');
    assert.ok(verticalState.selectedRects[0].top > verticalState.buttons[0].top);

    const rtl = '#rtl-toggle';
    await page.evaluate(() => window.__toggleSetPrimary('long'));
    await waitForSelected(page, rtl, 'Longer selection');
    await waitForAlignment(page, rtl);
    const rtlState = await readGroup(page, rtl);
    assertRectsClose(rtlState.indicator, rtlState.selectedRects[0], 'RTL fill should settle on target');

    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    const beforeResize = await readGroup(page, primary);
    await page.locator(`${primary} > .muxui-toggle-button`).nth(1).evaluate((button) => { button.style.paddingInline = '80px'; });
    await page.waitForFunction(() => {
      const button = document.querySelectorAll('#primary-toggle > .muxui-toggle-button')[1];
      return button && button.getBoundingClientRect().width > 150;
    });
    await page.evaluate(() => window.__toggleSetPrimary('long'));
    await waitForSelected(page, primary, 'Longer selection');
    await waitForAlignment(page, primary);
    const resized = await readGroup(page, primary);
    assert.ok(resized.selectedRects[0].width > beforeResize.selectedRects[0].width);
    assertRectsClose(resized.indicator, resized.selectedRects[0], 'resize should remap the fill to measured target');

    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    const focusedButton = page.locator(`${primary} > .muxui-toggle-button`).nth(2);
    await focusedButton.focus();
    assert.equal(await focusedButton.evaluate((button) => document.activeElement === button), true);
    await page.keyboard.press('Space');
    await waitForSelected(page, primary, 'Two');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.querySelector('#primary-toggle[data-muxui-toggle-motion-reduced]'));
    await page.evaluate(() => window.__toggleSetPrimary('one'));
    await waitForSelected(page, primary, 'One');
    await waitForAlignment(page, primary);
    const systemReduced = await readGroup(page, primary);
    assert.equal(systemReduced.reduced, true);
    assert.equal(systemReduced.trailing, false);
    await page.waitForFunction((selector) => document.querySelector(selector)?.hasAttribute('data-muxui-hover-reduced'), single.layer);
    assertJumped(await travel(single, 1, 2), 'system reduced single-select hover');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !document.querySelector('#primary-toggle[data-muxui-toggle-motion-reduced]'));

    const disabled = '#disabled-toggle';
    const disabledInitial = await readGroup(page, disabled);
    assert.equal(disabledInitial.motion, null);
    await page.locator(`${disabled} > .muxui-toggle-button`).nth(1).click({ force: true });
    // Negative check: a disabled group must not change selection, which has no event to await.
    await page.waitForTimeout(20);
    assert.deepEqual((await readGroup(page, disabled)).selected, ['One']);

    const disabledChild = await readGroup(page, '#disabled-child-toggle');
    assert.equal(disabledChild.motion, 'single');
    assert.equal(disabledChild.ready, false);
    assert.equal(disabledChild.indicatorOpacity, '0');
    assert.notEqual(disabledChild.selectedBackground, 'rgba(0, 0, 0, 0)');
    assert.ok(Number.parseFloat(disabledChild.selectedOpacity) < 1);

    // The group border and dividers are the only edges: grouped buttons stay square and draw no outline, even at sm.
    const small = await page.locator('#small-toggle > .muxui-toggle-button').evaluateAll((buttons) => buttons.map((button) => ({
      sm: button.classList.contains('muxui-toggle-button--sm'),
      radius: getComputedStyle(button).borderRadius,
      outline: getComputedStyle(button).outlineStyle,
    })));
    assert.deepEqual(small, Array(3).fill({ sm: true, radius: '0px', outline: 'none' }));

    // A 24px icon beside each label takes the sm icon size, in the buttons and in the fill's label copy, so the group
    // keeps the sm control height.
    await page.waitForFunction(() => document.querySelector('#icon-toggle[data-muxui-toggle-motion-ready] .muxui-toggle-button-group__motion-label svg'));
    const icons = await page.locator('#icon-toggle').evaluate((root) => {
      const size = (node) => `${node.getBoundingClientRect().width}x${node.getBoundingClientRect().height}`;
      return {
        heights: [...root.querySelectorAll(':scope > .muxui-toggle-button')].map((button) => button.getBoundingClientRect().height),
        icons: [...root.querySelectorAll('.muxui-toggle-button svg')].map(size),
      };
    });
    assert.deepEqual(icons.heights, [32, 32, 32]);
    assert.ok(icons.icons.length > 3, 'the fill copies at least one label');
    assert.deepEqual(icons.icons, Array(icons.icons.length).fill('16x16'));
  } finally {
    await browser?.close();
    await close();
  }
});

const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];

function corners(page, selector, index = 0) {
  return page.locator(selector).nth(index).evaluate((node, keys) => keys.map((key) => getComputedStyle(node)[key]), CORNERS);
}

// Consumers shape grouped buttons and space them apart; the hover layer and the selection fill take the shape of the
// button they cover, so no consumer restyles either layer.
engineTest('ToggleButtonGroup hover layer and selection fill take the shape of the button they cover', { timeout: 60_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    await setStateDuration(page, '160ms');

    // The default segmented group keeps square layers under its square buttons.
    await waitForAlignment(page, '#primary-toggle');
    assert.deepEqual(await corners(page, '#primary-toggle .muxui-toggle-button-group__motion-indicator'), Array(4).fill('0px'));

    // A percentage radius clips the label copies against the button, not the whole group.
    for (const [root, clipRadius] of [['#rounded-toggle', 'round 12px 4px)'], ['#swatch-toggle', 'round 20px)']]) {
      const items = `${root} > .muxui-toggle-button`;
      const indicator = `${root} .muxui-toggle-button-group__motion-indicator`;
      const subject = { page, layer: `${root} .muxui-toggle-button-group__hover`, items };
      const shape = await corners(page, items, 1);
      assert.notDeepEqual(shape, Array(4).fill('0px'), `${root} buttons are shaped`);

      await waitForAlignment(page, root);
      assert.deepEqual(await corners(page, indicator), await corners(page, items, 0), `${root} fill takes the selected button's shape`);

      await pointOnto(subject, 1);
      await settledOn(subject, 1);
      assert.deepEqual(await corners(page, subject.layer), shape, `${root} hover layer takes the hovered button's shape`);

      await page.locator(items).nth(2).click();
      await page.waitForFunction((selector) => document.querySelectorAll(selector)[2]?.hasAttribute('data-muxui-state-selected'), items);
      await waitForAlignment(page, root);
      await page.waitForFunction((selector) => !document.querySelector(selector).hasAttribute('data-muxui-toggle-motion-trailing'), root);
      assert.deepEqual(await corners(page, indicator), await corners(page, items, 2), `${root} fill takes the newly selected button's shape`);
      const clip = await page.locator(`${root} .muxui-toggle-button-group__motion-foreground`).evaluate((node) => getComputedStyle(node).clipPath);
      assert.ok(clip.endsWith(clipRadius), `${root} label copies are clipped to the button's shape: ${clip}`);
      await page.mouse.move(0, 0);
      await faded(subject);
    }
  } finally {
    await browser?.close();
    await close();
  }
});

// A class or style change that reshapes or moves the selected button keeps its box, so no resize reports it: the fill and
// the label clip follow the change itself, with no pointer, layout or selection event after it. No user action starts such
// a change, so the fill jumps there instead of travelling.
engineTest('ToggleButtonGroup selection fill jumps to follow a class or style change that only reshapes or moves the selected button', { timeout: 60_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    // Records each group whose fill starts to travel from here on.
    await page.evaluate(() => {
      window.travelled = [];
      const observer = new MutationObserver((records) => {
        for (const { target } of records) if (target.hasAttribute('data-muxui-toggle-motion-trailing')) window.travelled.push(target.id);
      });
      for (const group of document.querySelectorAll('.muxui-toggle-button-group')) observer.observe(group, { attributes: true, attributeFilter: ['data-muxui-toggle-motion-trailing'] });
    });

    const reshapes = [
      // A round group made square by a class on the group.
      { name: 'group class, round to square', root: '#swatch-toggle', change: (root) => root.classList.add('fixture-square'), expected: '0px' },
      // A square group given rounded buttons by a class on the group.
      { name: 'group class, square to rounded', root: '#primary-toggle', change: (root) => root.classList.add('fixture-soft'), expected: '18px' },
      // The same group reshaped again by a custom property in the group's style.
      { name: 'group style', root: '#primary-toggle', change: (root) => root.style.setProperty('--fixture-radius', '8px'), expected: '8px' },
      // One button reshaped by its own style.
      { name: 'button style', root: '#rounded-toggle', change: (root) => { root.querySelector('[data-muxui-state-selected]').style.borderRadius = '6px'; }, expected: '6px' },
    ];
    for (const { name, root, change, expected } of reshapes) {
      const selected = `${root} > .muxui-toggle-button[data-muxui-state-selected]`;
      const indicator = `${root} .muxui-toggle-button-group__motion-indicator`;
      await waitForAlignment(page, root);
      const box = await page.locator(selected).boundingBox();
      await page.locator(root).evaluate(change);
      assert.deepEqual(await corners(page, selected), Array(4).fill(expected), `${name}: the selected button takes the new shape`);
      assert.deepEqual(await page.locator(selected).boundingBox(), box, `${name}: the selected button keeps its box`);

      // The fill repaints on the frame after the change; a timeout leaves the stale shape for the assertions below.
      await page.waitForFunction(([button, layer, keys]) => {
        const read = (node) => keys.map((key) => getComputedStyle(node)[key]).join(' ');
        return read(document.querySelector(button)) === read(document.querySelector(layer));
      }, [selected, indicator, CORNERS], { timeout: 2000 }).catch(() => {});
      assert.deepEqual(await corners(page, indicator), await corners(page, selected), `${name}: the fill takes the selected button's new shape`);
      const clip = await page.locator(`${root} .muxui-toggle-button-group__motion-foreground`).evaluate((node) => getComputedStyle(node).clipPath);
      // Engines leave out a zero radius when they serialize the clip.
      assert.ok(expected === '0px' ? !/round [1-9]/u.test(clip) : clip.endsWith(`round ${expected})`), `${name}: the label copies are clipped to the new shape: ${clip}`);
    }

    // A group class that moves the selected button without resizing anything.
    const moved = '#primary-toggle > .muxui-toggle-button[data-muxui-state-selected]';
    const before = await page.locator(moved).boundingBox();
    await page.locator('#primary-toggle').evaluate((root) => root.classList.add('fixture-nudge'));
    const after = await page.locator(moved).boundingBox();
    assert.ok(Math.abs(after.y - before.y - 4) < 0.5 && Math.abs(after.x - before.x) < 0.5 && after.width === before.width && after.height === before.height,
      `the class moves the selected button 4px down and keeps its size: ${JSON.stringify({ before, after })}`);
    // A bounded wait: a timeout leaves the fill where it was for the assertion below.
    await page.waitForFunction(() => {
      const root = document.querySelector('#primary-toggle');
      const [a, b] = [root.querySelector('[data-muxui-state-selected]'), root.querySelector('.muxui-toggle-button-group__motion-indicator')].map((node) => node.getBoundingClientRect());
      return Math.abs(a.top - b.top) < 0.75;
    }, undefined, { timeout: 2000 }).catch(() => {});
    const state = await readGroup(page, '#primary-toggle');
    assertRectsClose(state.indicator, state.selectedRects[0], 'the fill follows the moved button');
    assert.deepEqual(await page.evaluate(() => window.travelled), [], 'no class or style change makes the fill travel');
  } finally {
    await browser?.close();
    await close();
  }
});

// A style write on the newly selected button that lands after the selection, before the fill's frame, still lets the
// selection travel: the waiting frame takes both changes.
engineTest('ToggleButtonGroup selection fill still travels when a style write follows the selection before its frame', { timeout: 60_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    const root = '#primary-toggle';
    await waitForAlignment(page, root);
    await page.locator(root).evaluate((group) => {
      window.travelled = [];
      new MutationObserver((records) => {
        for (const { target } of records) if (target.hasAttribute('data-muxui-toggle-motion-trailing')) window.travelled.push(target.id);
      }).observe(group, { attributes: true, attributeFilter: ['data-muxui-toggle-motion-trailing'] });
      // Created after the group's own observer, so in the selection's delivery that observer has already asked for its
      // frame; this write reaches it as a separate, style-only batch before that frame. It watches only the selected
      // attribute, so its own write cannot call it again.
      new MutationObserver((records) => {
        for (const { target } of records) {
          if (target.hasAttribute('data-muxui-state-selected')) target.style.setProperty('--fixture-note', '1');
        }
      }).observe(group, { subtree: true, attributes: true, attributeFilter: ['data-muxui-state-selected'] });
    });

    await page.locator(`${root} > .muxui-toggle-button`).nth(2).click();
    await waitForSelected(page, root, 'Two');
    // A bounded wait for the fill to land; a timeout leaves it where it is for the assertions below.
    await page.waitForFunction((selector) => {
      const group = document.querySelector(selector);
      const [a, b] = [group.querySelector(':scope > [data-muxui-state-selected]'), group.querySelector('.muxui-toggle-button-group__motion-indicator')].map((node) => node.getBoundingClientRect());
      return !group.hasAttribute('data-muxui-toggle-motion-trailing') && Math.abs(a.left - b.left) < 0.75 && Math.abs(a.width - b.width) < 0.75;
    }, root, { timeout: 5000 }).catch(() => {});
    assert.deepEqual(await page.evaluate(() => window.travelled), ['primary-toggle'], 'the selection travels despite the style write after it');
    const state = await readGroup(page, root);
    assertRectsClose(state.indicator, state.selectedRects[0], 'the fill ends on the newly selected button');
  } finally {
    await browser?.close();
    await close();
  }
});

// Each grouped button but the last draws the divider at its inline end, so right to left the dividers are on the left
// and every interior boundary keeps one. A vertical group draws its dividers below, and none at the sides, in either
// direction.
engineTest('ToggleButtonGroup draws its dividers at the inline end, right to left too', { timeout: 60_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    const widths = (root, sides) => page.locator(root).evaluate((group, names) => [...group.querySelectorAll(':scope > .muxui-toggle-button')]
      .map((button) => names.map((name) => getComputedStyle(button)[`border${name}Width`]).join(' ')), sides);
    const sides = (root) => widths(root, ['Left', 'Right']);
    // Left and right border widths, the last button with none.
    const dividers = (count, side) => Array.from({ length: count }, (_, index) => (index === count - 1 ? '0px 0px' : side === 'left' ? '1px 0px' : '0px 1px'));
    // Top and bottom border widths in a vertical group: a divider below each button but the last.
    const below = ['0px 1px', '0px 1px', '0px 0px'];

    assert.deepEqual(await sides('#vertical-toggle'), Array(3).fill('0px 0px'), 'a vertical group left to right draws no side dividers');
    assert.deepEqual(await widths('#vertical-toggle', ['Top', 'Bottom']), below, 'a vertical group left to right draws its dividers below');
    // The multiple-selection and vertical groups are left to right in the fixture; their sections turn them here.
    await page.evaluate(() => {
      for (const id of ['multiple-section', 'vertical-section']) document.getElementById(id).dir = 'rtl';
    });

    // The single-selection groups carry the shared fill after their buttons, and the multiple-selection one does not.
    assert.deepEqual(await sides('#primary-toggle'), dividers(3, 'right'), 'left to right, each divider is on the right');
    assert.deepEqual(await sides('#rtl-toggle'), dividers(3, 'left'), 'right to left, each divider is on the left');
    assert.deepEqual(await sides('#multiple-toggle'), dividers(4, 'left'), 'right to left without the shared fill, each divider is on the left');
    assert.deepEqual(await sides('#vertical-toggle'), Array(3).fill('0px 0px'), 'a vertical group right to left draws no side dividers');
    assert.deepEqual(await widths('#vertical-toggle', ['Top', 'Bottom']), below, 'a vertical group right to left draws its dividers below');
  } finally {
    await browser?.close();
    await close();
  }
});

// Reads the fill's colour transitions and the state duration the page resolves, in ms.
function readFillMotion(page, root) {
  return page.locator(root).evaluate((group) => {
    const indicator = group.querySelector('.muxui-toggle-button-group__motion-indicator');
    const transitions = indicator.getAnimations()
      .filter((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'background-color');
    return {
      background: getComputedStyle(indicator).backgroundColor,
      durations: transitions.map((animation) => animation.effect.getTiming().duration),
      stateDuration: Number.parseFloat(getComputedStyle(group).getPropertyValue('--muxui-semantic-motion-state-transition-duration')),
    };
  });
}

// Records the duration of each background-color transition the fill starts. A listener added before the pointer moves
// sees a transition however late the driver resumes, where reading the running animations could find it already over.
function recordFillTransitions(page, root) {
  return page.locator(`${root} .muxui-toggle-button-group__motion-indicator`).evaluate((indicator) => {
    indicator.fillTransitions = [];
    indicator.addEventListener('transitionrun', (event) => {
      if (event.target !== indicator || event.propertyName !== 'background-color') return;
      const [transition] = indicator.getAnimations().filter((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'background-color');
      indicator.fillTransitions.push(transition?.effect.getTiming().duration ?? null);
    });
  });
}

// The durations recorded since the last call: once one is (or 120 frames pass), or after two frames when `expectOne` is false.
function takeFillTransitions(page, root, expectOne = true) {
  return page.locator(`${root} .muxui-toggle-button-group__motion-indicator`).evaluate(async (indicator, wait) => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    for (let count = 0; wait ? indicator.fillTransitions.length === 0 && count < 120 : count < 2; count += 1) await frame();
    return indicator.fillTransitions.splice(0);
  }, expectOne);
}

function settleFill(page, root) {
  return page.locator(`${root} .muxui-toggle-button-group__motion-indicator`)
    .evaluate((indicator) => Promise.all(indicator.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
}

// The selected fill changes colour on hover in the state role, as the hover layer fades, in and out; reduced motion
// changes it at once.
engineTest('ToggleButtonGroup selection fill fades its hover colour in and out', { timeout: 60_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    await setStateDuration(page, '400ms');

    const root = '#primary-toggle';
    const selected = page.locator(`${root} > .muxui-toggle-button`).first();
    await waitForAlignment(page, root);
    const rest = await readFillMotion(page, root);
    assert.deepEqual(rest.durations, [], 'the fill is at rest');
    await recordFillTransitions(page, root);

    await selected.hover();
    assert.deepEqual(await takeFillTransitions(page, root), [rest.stateDuration], 'hovering the selected button fades the fill colour in the state duration');
    await settleFill(page, root);
    const hovered = (await readFillMotion(page, root)).background;
    assert.notEqual(hovered, rest.background, 'the fill reaches its hover colour');

    await page.mouse.move(0, 0);
    assert.deepEqual(await takeFillTransitions(page, root), [rest.stateDuration], 'leaving the selected button fades the fill colour back');
    await settleFill(page, root);
    assert.equal((await readFillMotion(page, root)).background, rest.background, 'the fill returns to its rest colour');

    const reducedCases = [
      ['a reduced scope', () => page.locator(root).evaluate((group) => group.setAttribute('data-muxui-motion', 'reduced')),
        () => page.locator(root).evaluate((group) => group.removeAttribute('data-muxui-motion'))],
      ['the system preference', () => page.emulateMedia({ reducedMotion: 'reduce' }), () => page.emulateMedia({ reducedMotion: 'no-preference' })],
    ];
    for (const [name, reduce, restore] of reducedCases) {
      await reduce();
      await page.waitForFunction((selector) => document.querySelector(selector).hasAttribute('data-muxui-toggle-motion-reduced'), root);
      await selected.hover();
      assert.equal((await readFillMotion(page, root)).background, hovered, `${name} shows the hover colour at once`);
      assert.deepEqual(await takeFillTransitions(page, root, false), [], `${name} changes the fill colour at once on hover`);
      await page.mouse.move(0, 0);
      assert.equal((await readFillMotion(page, root)).background, rest.background, `${name} shows the rest colour at once`);
      assert.deepEqual(await takeFillTransitions(page, root, false), [], `${name} changes the fill colour at once on hover out`);
      await restore();
      await page.waitForFunction((selector) => !document.querySelector(selector).hasAttribute('data-muxui-toggle-motion-reduced'), root);
    }
  } finally {
    await browser?.close();
    await close();
  }
});

// A label that wraps in a narrow group keeps space above its first line and below its last, so the group's clipping hides
// no accent or descender, at every size, horizontal and vertical, and with the text doubled.
engineTest('a wrapping ToggleButton label stays inside its button and its group at every size and at double text size', { timeout: 120_000 }, async (t, engine) => {
  const css = await readFile(resolve(import.meta.dirname, '../../generated/styles.css'), 'utf8');
  const h = React.createElement;
  const label = 'Ångström Ångström Ångström';
  const groups = ['normal', 'double'].flatMap((scale) => ['sm', 'md', 'lg'].flatMap((size) => ['horizontal', 'vertical'].map((orientation) => h('div', {
    key: `${scale}-${size}-${orientation}`, className: scale, style: { width: orientation === 'vertical' ? 105 : 230, margin: 16 },
  }, h(ToggleButtonGroup, { size, orientation, 'aria-label': `${scale} ${size} ${orientation}`, defaultSelectedIds: ['a'] },
    h(ToggleButton, { id: 'a' }, label), h(ToggleButton, { id: 'b' }, label))))));
  const double = `.double .muxui-toggle-button { font-size: calc(var(--muxui-semantic-typography-label-m-font-size) * 2); }
    .double .muxui-toggle-button--sm { font-size: calc(var(--muxui-semantic-typography-label-s-font-size) * 2); }`;
  const browser = await launchBrowser(engine);
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html data-muxui-color-scheme="light"><head><style>${css}</style><style>${double}</style></head><body>${renderToString(h('div', null, ...groups))}</body></html>`);
    await awaitFontsAndFrames(page);
    const failures = await page.evaluate(() => [...document.querySelectorAll('.muxui-toggle-button-group')].flatMap((group) => {
      const clip = group.getBoundingClientRect();
      return [...group.querySelectorAll('.muxui-toggle-button')].flatMap((button, index) => {
        const name = `${group.getAttribute('aria-label')} button ${index}`;
        const box = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        const range = document.createRange();
        range.selectNodeContents(button);
        // Each line's content area, from the font's ascent to its descent, which holds its accents and descenders.
        const lines = [...range.getClientRects()];
        const top = Math.min(...lines.map((line) => line.top));
        const bottom = Math.max(...lines.map((line) => line.bottom));
        const failed = [];
        if (new Set(lines.map((line) => Math.round(line.top))).size < 2) failed.push(`${name} does not wrap`);
        if (top <= box.top + parseFloat(style.borderTopWidth) || bottom >= box.bottom - parseFloat(style.borderBottomWidth)) failed.push(`${name} text ${top}-${bottom} touches its button ${box.top}-${box.bottom}`);
        if (top < clip.top || bottom > clip.bottom) failed.push(`${name} text ${top}-${bottom} is outside its group ${clip.top}-${clip.bottom}`);
        return failed;
      });
    }));
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
});

/**
 * A button's edges, read from a screenshot of its group. Each side is a line of pixels across the middle of that side,
 * from two outside the button's padding box (indexes 0 and 1) to halfway in, so index `2 + n` is `n` pixels in. Each
 * corner holds the pixel two in on its diagonal, where a square ring has its corner, and is outer where it meets the
 * group's clip, its padding box. An outer corner also holds a short band across the clip's arc, from a pixel outside it
 * to a pixel past where the ring would end, so it never reaches a label. A standalone button is its own clip.
 */
async function ringSamples(page, button) {
  const geometry = await button.evaluate((node) => {
    const group = node.closest('.muxui-toggle-button-group') ?? node;
    const paddingBox = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        left: Math.round(rect.left + Number.parseFloat(style.borderLeftWidth)),
        top: Math.round(rect.top + Number.parseFloat(style.borderTopWidth)),
        right: Math.round(rect.right - Number.parseFloat(style.borderRightWidth)),
        bottom: Math.round(rect.bottom - Number.parseFloat(style.borderBottomWidth)),
      };
    };
    // The clip's arc at each corner: the group's used radii, scaled down as CSS does when they overflow, less its border.
    const style = getComputedStyle(group);
    const [width, height] = [group.offsetWidth, group.offsetHeight];
    const radius = (value) => {
      const [x, y = x] = value.split(' ');
      const length = (part, size) => (part.endsWith('%') ? (Number.parseFloat(part) * size) / 100 : Number.parseFloat(part));
      return [length(x, width), length(y, height)];
    };
    const [topLeft, topRight, bottomRight, bottomLeft] = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((at) => radius(style[`border${at}Radius`]));
    const scale = Math.min(1, width / (topLeft[0] + topRight[0]), width / (bottomLeft[0] + bottomRight[0]), height / (topLeft[1] + bottomLeft[1]), height / (topRight[1] + bottomRight[1]));
    const border = (side) => Number.parseFloat(style[`border${side}Width`]);
    const inner = ([x, y], sideX, sideY) => [Math.max(0, (x * scale) - border(sideX)), Math.max(0, (y * scale) - border(sideY))];
    return {
      box: paddingBox(node),
      clip: paddingBox(group),
      arcs: { topLeft: inner(topLeft, 'Left', 'Top'), topRight: inner(topRight, 'Right', 'Top'), bottomLeft: inner(bottomLeft, 'Left', 'Bottom'), bottomRight: inner(bottomRight, 'Right', 'Bottom') },
    };
  });
  const { box, clip, arcs } = geometry;
  const shot = { x: clip.left - 6, y: clip.top - 6, width: clip.right - clip.left + 12, height: clip.bottom - clip.top + 12 };
  const data = (await page.screenshot({ clip: shot })).toString('base64');
  return page.evaluate(async ({ data, box, clip, arcs, shot }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const at = (x, y) => [...context.getImageData(Math.floor(x) - shot.x, Math.floor(y) - shot.y, 1, 1).data.slice(0, 3)];
    const x = Math.floor((box.left + box.right) / 2);
    const y = Math.floor((box.top + box.bottom) / 2);
    const reach = Math.floor(Math.min(box.right - box.left, box.bottom - box.top) / 2);
    const depths = Array.from({ length: reach + 2 }, (_, index) => index - 2);
    // `stepX` and `stepY` point into the button from the corner pixel at `cornerX`, `cornerY`.
    const corner = (name, cornerX, cornerY, stepX, stepY, clipX, clipY) => {
      const outer = Math.abs(cornerX - clipX) <= 1 && Math.abs(cornerY - clipY) <= 1;
      const [arcX, arcY] = arcs[name];
      // The arc's centre, then points on the 45° line from it toward the corner, from one pixel outside the clip to five in.
      const centreX = clipX + 0.5 + (stepX * (arcX - 0.5));
      const centreY = clipY + 0.5 + (stepY * (arcY - 0.5));
      const inside = (px, py) => px >= box.left && px < box.right && py >= box.top && py < box.bottom;
      const arc = outer && Math.min(arcX, arcY) > 0 ? [-1, 0, 1, 2, 3, 4, 5]
        .map((k) => [centreX - (stepX * Math.max(0, arcX - k) * Math.SQRT1_2), centreY - (stepY * Math.max(0, arcY - k) * Math.SQRT1_2)])
        .filter(([px, py]) => inside(px, py)).map(([px, py]) => at(px, py)) : [];
      return { outer, round: outer && Math.min(arcX, arcY) >= 4, square: at(cornerX + (2 * stepX), cornerY + (2 * stepY)), arc };
    };
    return {
      sides: {
        top: depths.map((d) => at(x, box.top + d)),
        bottom: depths.map((d) => at(x, box.bottom - 1 - d)),
        left: depths.map((d) => at(box.left + d, y)),
        right: depths.map((d) => at(box.right - 1 - d, y)),
      },
      corners: {
        topLeft: corner('topLeft', box.left, box.top, 1, 1, clip.left, clip.top),
        topRight: corner('topRight', box.right - 1, box.top, -1, 1, clip.right - 1, clip.top),
        bottomLeft: corner('bottomLeft', box.left, box.bottom - 1, 1, -1, clip.left, clip.bottom - 1),
        bottomRight: corner('bottomRight', box.right - 1, box.bottom - 1, -1, -1, clip.right - 1, clip.bottom - 1),
      },
    };
  }, { data, box, clip, arcs, shot });
}

/**
 * A CSS colour, such as a token or a system colour, as sRGB bytes with its alpha, resolved inside `scope`: the body,
 * or a locator's element.
 */
function resolvedColour(page, value, scope = page.locator('body')) {
  return scope.evaluate((element, colour) => {
    const probe = element.appendChild(document.createElement('i'));
    probe.style.color = colour;
    const computed = getComputedStyle(probe).color;
    probe.remove();
    // A canvas turns any computed colour, color-mix() results included, into sRGB bytes.
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.fillStyle = computed;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    return [red, green, blue, alpha / 255];
  }, value);
}

/** `colour`, with its alpha, painted over the pixel `under`. */
const over = ([red, green, blue, alpha = 1], under) => [red, green, blue].map((channel, index) => Math.round((channel * alpha) + (under[index] * (1 - alpha))));

const colourDistance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

// A pixel this close to the ring's colour is ring.
const RING_TOLERANCE = 30;
const isRing = (ring) => (pixel) => colourDistance(pixel, ring) <= RING_TOLERANCE;
// Focus turned a resting pixel into ring, or mostly ring where an edge is antialiased.
const turnedRing = (ring) => (pixel, rest) => colourDistance(pixel, rest) > RING_TOLERANCE && colourDistance(pixel, ring) * 2 < colourDistance(rest, ring);

/**
 * Where a focused button's corners differ from the picked ring, against the same button at rest: the ring crosses
 * the band across each outer arc and stays off the square corner there, and fills the square corner against another
 * button. `squareInner` is false where the group's arc is larger than the button, so it also cuts inner corners.
 */
function cornerGaps(name, focused, rest, ring, { squareInner = true } = {}) {
  return Object.entries(focused.corners).flatMap(([at, corner]) => {
    const resting = rest.corners[at];
    const square = turnedRing(ring)(corner.square, resting.square);
    if (!corner.outer) return square || !squareInner ? [] : [`${name} ${at} corner is not square: ${JSON.stringify([corner.square, resting.square])}`];
    const gaps = [];
    if (!corner.arc.some((pixel, index) => turnedRing(ring)(pixel, resting.arc[index]))) gaps.push(`${name} ${at} arc has no ring: ${JSON.stringify([corner.arc, resting.arc])}`);
    if (corner.round && square) gaps.push(`${name} ${at} corner is square: ${JSON.stringify([corner.square, resting.square])}`);
    return gaps;
  });
}

// The picked ring: 2px wide, starting 2px inside the button's padding box on every side, round at the group's corners
// and square elsewhere.
function sideGaps(name, focused, ring) {
  return Object.entries(focused.sides)
    .filter(([, pixels]) => pixels.slice(2, 7).map(isRing(ring)).join() !== 'false,false,true,true,false')
    .map(([side, pixels]) => `${name} ${side}: ${JSON.stringify(pixels.slice(0, 8))}`);
}

function insetRingGaps(name, focused, rest, ring) {
  return [...sideGaps(name, focused, ring), ...cornerGaps(name, focused, rest, ring)];
}

// Where the group's arc runs along a side, the ring follows the arc instead, so a side only has to cross it somewhere.
function ringPresenceGaps(name, focused, rest, ring) {
  return [...Object.entries(focused.sides)
    .filter(([side, pixels]) => !pixels.slice(2).some((pixel, index) => turnedRing(ring)(pixel, rest.sides[side][index + 2])))
    .map(([side, pixels]) => `${name} ${side}: ${JSON.stringify(pixels)}`), ...cornerGaps(name, focused, rest, ring, { squareInner: false })];
}

/**
 * Where the ring layer misses the focused button, in the page: the layer must show and cover the group's border box,
 * and its edge must sit on the button's padding box set in by the 2px gap, and by the 2px ring too on a side that lies
 * on the group's clip, where the layer draws the ring. All in the page's scaled coordinates.
 */
function placementGaps(node) {
  const group = node.closest('.muxui-toggle-button-group');
  const layer = group.querySelector(':scope > .muxui-toggle-button-group__focus');
  if (!layer || getComputedStyle(layer).display === 'none') return ['no ring layer shows'];
  const outer = group.getBoundingClientRect();
  const groupStyle = getComputedStyle(group);
  // The group's own width, unscaled: its computed width, which leaves out its border unless it sizes its border box.
  const own = Number.parseFloat(groupStyle.width) + (groupStyle.boxSizing === 'border-box' ? 0
    : ['Left', 'Right'].reduce((sum, side) => sum + Number.parseFloat(groupStyle[`border${side}Width`]) + Number.parseFloat(groupStyle[`padding${side}`]), 0));
  const scale = outer.width / own;
  const rect = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  const border = (from, side) => Number.parseFloat(from[`border${side}Width`]) * scale;
  const padding = { left: rect.left + border(style, 'Left'), top: rect.top + border(style, 'Top'), right: rect.right - border(style, 'Right'), bottom: rect.bottom - border(style, 'Bottom') };
  const clip = { left: outer.left + border(groupStyle, 'Left'), top: outer.top + border(groupStyle, 'Top'), right: outer.right - border(groupStyle, 'Right'), bottom: outer.bottom - border(groupStyle, 'Bottom') };
  const inset = (side) => (Math.abs(padding[side] - clip[side]) < 0.75 ? 4 : 2) * scale;
  const expected = {
    left: padding.left + inset('left'), top: padding.top + inset('top'), right: padding.right - inset('right'), bottom: padding.bottom - inset('bottom'),
  };
  const edge = layer.firstElementChild.getBoundingClientRect();
  const box = layer.getBoundingClientRect();
  return [
    ...['left', 'top', 'right', 'bottom'].filter((side) => Math.abs(edge[side] - expected[side]) > 0.75).map((side) => `edge ${side} ${edge[side]} vs ${expected[side]}`),
    ...['left', 'top', 'right', 'bottom'].filter((side) => Math.abs(box[side] - outer[side]) > 0.75).map((side) => `layer ${side} ${box[side]} vs group ${outer[side]}`),
  ];
}

function focusDocument() {
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    body { margin: 0; background: var(--muxui-semantic-surface-canvas); font-family: system-ui, sans-serif; }
    main { display: grid; }
    .scheme { display: flex; flex-wrap: wrap; align-items: start; gap: 16px; padding: 16px; background: var(--muxui-semantic-surface-canvas); }
    #will-change .muxui-toggle-button { will-change: transform; }
    #radius-19 { border-radius: 19px; }
    #fixed-width { width: 400px; }
    #fixed-size { width: 300px; height: 120px; }
  </style>`, body: `<div id="root">${renderToString(React.createElement(ToggleButtonGroupFocusFixture))}</div>`, entry: '/test/fixtures/toggle-button-group-focus-browser-entry.mjs' });
}

// Grouped buttons draw the picked focus ring inside the group's clip, above the single-select fill, wherever a page puts
// the button and whatever it sets on it. A standalone ToggleButton keeps its own ring outside it.
engineTest('a keyboard-focused grouped ToggleButton draws its whole inset focus ring', { timeout: 120_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-focus-browser-entry.mjs'], pages: { '/toggle-button-group-focus.html': focusDocument() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/toggle-button-group-focus.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupFocusHydrated === 'true');
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, []);
    const settled = () => page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished))
      .then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    // The ring's colour on a button: the selected text colour on a selected one, focus/inner elsewhere, from the
    // button's own colour scope.
    const ringFor = (button) => button.evaluate((node) => node.matches('[data-muxui-state-selected]'))
      .then((selected) => resolvedColour(page, selected ? 'var(--muxui-semantic-color-neutral-80-fg)' : 'var(--muxui-focus-ring-inner)', button));
    // Keyboard use first, so a focus() after it is keyboard focus to the browser and React Aria alike.
    await page.keyboard.press('Tab');
    const keyboardFocus = async (button) => {
      await button.focus();
      assert.equal(await button.evaluate((node) => document.activeElement === node && node.matches(':focus-visible')), true);
      await settled();
    };
    // The button's edges focused, then at rest after focus leaves it.
    const focusedAndRest = async (button) => {
      await keyboardFocus(button);
      const focused = await ringSamples(page, button);
      await button.evaluate((node) => node.blur());
      await settled();
      return [focused, await ringSamples(page, button)];
    };
    const insetGaps = async (name, button) => insetRingGaps(name, ...(await focusedAndRest(button)), await ringFor(button));

    await t.test('the picked ring at every size, orientation and scheme, beside an unchanged standalone ring', async () => {
      const gaps = [];
      for (const scheme of ['light', 'dark']) {
        // The standalone ring stays one focus/inner pixel just outside the button, over its own resting edge.
        const standalone = page.locator(`#standalone-${scheme}`);
        const [focused, rest] = await focusedAndRest(standalone);
        const inner = await ringFor(standalone);
        for (const [side, pixels] of Object.entries(focused.sides)) {
          const changed = pixels.slice(0, 3).map((pixel, index) => colourDistance(pixel, rest.sides[side][index]) > RING_TOLERANCE);
          if (!turnedRing(inner)(pixels[1], rest.sides[side][1]) || changed[2]) gaps.push(`standalone ${scheme} ${side}: ${JSON.stringify([pixels.slice(0, 3), rest.sides[side].slice(0, 3)])}`);
        }
        for (const size of ['sm', 'md', 'lg']) {
          for (const orientation of ['horizontal', 'vertical']) {
            const id = `${scheme}-${size}-${orientation}`;
            for (let index = 0; index < 3; index += 1) gaps.push(...await insetGaps(`${id} ${index}`, page.locator(`#${id} .muxui-toggle-button`).nth(index)));
          }
        }
      }
      assert.deepEqual(gaps, []);
    });

    await t.test('arrow keys move the ring between members', async () => {
      const members = page.locator('#light-md-horizontal .muxui-toggle-button');
      await keyboardFocus(members.first());
      await page.keyboard.press('ArrowRight');
      await settled();
      assert.equal(await members.nth(1).evaluate((node) => document.activeElement === node), true);
      assert.deepEqual(await members.nth(1).evaluate(placementGaps), []);
    });

    await t.test('a stacking context on the focused button leaves its ring above the fill', async () => {
      const selected = page.locator('#will-change .muxui-toggle-button').nth(1);
      assert.equal(await selected.evaluate((node) => getComputedStyle(node).willChange), 'transform');
      assert.deepEqual(await insetGaps('will-change selected', selected), []);
    });

    await t.test('a button in a display: contents wrapper is a member for the ring too', async () => {
      const wrapped = page.locator('#contents .muxui-toggle-button').nth(1);
      assert.equal(await wrapped.evaluate((node) => getComputedStyle(node.parentElement).display), 'contents');
      assert.deepEqual(await insetGaps('wrapped selected', wrapped), []);
    });

    await t.test('the ring follows an overridden group radius and a radius token larger than a button', async () => {
      const gaps = [];
      for (const [group, index] of [['radius-19', 0], ['radius-19', 2], ['radius-48', 0], ['radius-48', 2]]) {
        const button = page.locator(`#${group} .muxui-toggle-button`).nth(index);
        gaps.push(...ringPresenceGaps(`${group} ${index}`, ...(await focusedAndRest(button)), await ringFor(button)));
      }
      assert.deepEqual(gaps, []);
    });

    await t.test('a left-to-right button in a right-to-left group rounds the group\'s corners', async () => {
      const first = page.locator('#rtl-ltr .muxui-toggle-button').first();
      assert.equal(await first.getAttribute('dir'), 'ltr');
      const [focused, rest] = await focusedAndRest(first);
      // The group's first button sits at its right end, against its right corners.
      assert.deepEqual(Object.entries(focused.corners).filter(([, corner]) => corner.outer).map(([at]) => at), ['topRight', 'bottomRight']);
      assert.deepEqual(insetRingGaps('rtl first', focused, rest, await ringFor(first)), []);
    });

    await t.test('a selected member that paints its own fill in another colour scope takes its own text colour', async () => {
      const gaps = [];
      for (const index of [1, 2]) gaps.push(...await insetGaps(`scoped ${index}`, page.locator('#scoped .muxui-toggle-button').nth(index)));
      assert.deepEqual(gaps, []);
    });

    await t.test('the ring follows its member when the group\'s layout moves it without a resize', async () => {
      const frames = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const gaps = [];
      // A longer first label pushes the focused second button along a fixed-width group.
      const second = page.locator('#fixed-width .muxui-toggle-button').nth(1);
      await keyboardFocus(second);
      const before = await second.evaluate((node) => node.getBoundingClientRect().left);
      await page.locator('#fixed-width .muxui-toggle-button').first().evaluate((node) => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        walker.nextNode().data = 'A much longer first label';
      });
      await frames();
      assert.ok(await second.evaluate((node) => node.getBoundingClientRect().left) > before + 40, 'the focused button moved');
      gaps.push(...(await second.evaluate(placementGaps)).map((gap) => `longer label: ${gap}`));
      // A fixed-size group turns vertical.
      const turned = page.locator('#fixed-size .muxui-toggle-button').nth(1);
      await keyboardFocus(turned);
      await page.evaluate(() => window.__toggleFixedOrientation('vertical'));
      await page.waitForFunction(() => document.querySelector('#fixed-size').getAttribute('data-muxui-state-orientation') === 'vertical');
      await frames();
      gaps.push(...(await turned.evaluate(placementGaps)).map((gap) => `vertical: ${gap}`));
      // An ancestor's direction flips the members' order.
      const first = page.locator('#dir-flip .muxui-toggle-button').first();
      await keyboardFocus(first);
      await page.evaluate(() => document.querySelector('#dir-flip').setAttribute('dir', 'rtl'));
      await frames();
      gaps.push(...(await first.evaluate(placementGaps)).map((gap) => `right to left: ${gap}`));
      assert.deepEqual(gaps, []);
    });

    await t.test('a scaled ancestor scales the ring once', async () => {
      const button = page.locator('#scaled .muxui-toggle-button').first();
      await keyboardFocus(button);
      assert.deepEqual(await button.evaluate(placementGaps), []);
    });

    await t.test('the ring lands on a member\'s painted edges at fractional widths', async () => {
      const gaps = [];
      const members = page.locator('#fractional .muxui-toggle-button');
      // The group's offset and the first member's width put member edges on and around half pixels, where rounding
      // either way decides which pixel an edge paints.
      for (const [offset, fraction] of [[0, 0.5], [0.5, 0], [0.3, 0.125], [0.3, 0.25], [0.7, 0.75]]) {
        await page.locator('#fractional').evaluate((node, left) => { node.parentElement.style.paddingLeft = `${left}px`; }, offset);
        await members.first().evaluate((node, width) => { node.style.minWidth = `${width}px`; }, 100 + fraction);
        for (let index = 0; index < 3; index += 1) gaps.push(...await insetGaps(`${offset} ${fraction} ${index}`, members.nth(index)));
      }
      assert.deepEqual(gaps, []);
    });

    await t.test('forced colours draw a 2px system-colour ring at the clip\'s edge on all four sides', async () => {
      await page.emulateMedia({ forcedColors: 'active' });
      const gaps = [];
      for (const [id, index] of [['light-md-horizontal', 0], ['light-md-horizontal', 1], ['light-md-vertical', 2]]) {
        const button = page.locator(`#${id} .muxui-toggle-button`).nth(index);
        const [focused, rest] = await focusedAndRest(button);
        const ring = await resolvedColour(page, index === 1 ? 'HighlightText' : 'Highlight');
        // The ring is the two pixels at the clip's edge, in the system colour over what rests there, and the next pixel
        // in is unchanged.
        for (const [side, pixels] of Object.entries(focused.sides)) {
          const resting = rest.sides[side];
          const expected = [over(ring, resting[2]), over(ring, resting[3]), resting[4]];
          if (![pixels[2], pixels[3], pixels[4]].every((pixel, depth) => colourDistance(pixel, expected[depth]) <= RING_TOLERANCE)) {
            gaps.push(`${id} ${index} ${side}: ${JSON.stringify(pixels.slice(0, 6))} vs ${JSON.stringify(expected)}`);
          }
        }
      }
      await page.emulateMedia({ forcedColors: 'none' });
      assert.deepEqual(gaps, []);
    });
  } finally {
    await browser?.close();
    await close();
  }
});

// The single-select fill and its label copies paint over the real buttons, so the ring paints over them in turn: on the
// selected button, on an unselected one, and on a button while the fill slides onto it. A pointer press shows none.
engineTest('a keyboard-focused ToggleButton keeps its whole ring over the single-select fill, while it slides too', { timeout: 90_000 }, async (t, engine) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    const primary = '#primary-toggle';
    const buttons = page.locator(`${primary} > .muxui-toggle-button`);
    await waitForAlignment(page, primary);
    // The ring layer moves on the frame after focus does.
    const settledFocus = () => page.evaluate(() => Promise.all(document.activeElement.getAnimations().map((animation) => animation.finished))
      .then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    const inner = () => resolvedColour(page, 'var(--muxui-focus-ring-inner)');
    const onFill = () => resolvedColour(page, 'var(--muxui-semantic-color-neutral-80-fg)');
    const gapsAt = async (index, name, ring) => {
      await settledFocus();
      return sideGaps(name, await ringSamples(page, buttons.nth(index)), await ring());
    };

    // Tab lands on the selected first button, under the fill. Its corners are the other test's.
    await page.keyboard.press('Tab');
    assert.equal(await buttons.nth(0).evaluate((button) => document.activeElement === button && button.matches(':focus-visible')), true);
    assert.deepEqual(await gapsAt(0, 'selected light', onFill), []);
    await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'dark'));
    assert.deepEqual(await gapsAt(0, 'selected dark', onFill), []);
    await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'light'));

    await page.keyboard.press('ArrowRight');
    assert.equal(await buttons.nth(1).evaluate((button) => document.activeElement === button), true);
    assert.deepEqual(await gapsAt(1, 'unselected middle', inner), []);

    // Space selects the focused button and the slow fill slides onto it. Until it lands the ring keeps focus/inner,
    // which shows on the page and on the fill alike.
    await page.keyboard.press('Space');
    await page.waitForFunction((selector) => document.querySelector(selector)?.hasAttribute('data-muxui-toggle-motion-trailing'), primary);
    const sliding = await gapsAt(1, 'while the fill slides', inner);
    const inFlight = await readGroup(page, primary);
    assert.equal(inFlight.trailing, true, 'the fill is still sliding when the ring is read');
    assert.deepEqual(sliding, []);
    await waitForAlignment(page, primary);
    await page.waitForFunction((selector) => !document.querySelector(selector)?.hasAttribute('data-muxui-toggle-motion-trailing'), primary);
    assert.deepEqual(await gapsAt(1, 'selected middle', onFill), []);
    assert.equal(await page.locator(`${primary} .muxui-toggle-button-group__motion-label[data-muxui-state-focus-visible]`).count(), 0, 'the fill\'s label copies carry no focus ring');

    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await gapsAt(2, 'unselected last', inner), []);

    await buttons.nth(0).click();
    await waitForSelected(page, primary, 'One');
    await waitForAlignment(page, primary);
    await settledFocus();
    const pressed = await ringSamples(page, buttons.nth(0));
    const ring = await onFill();
    assert.deepEqual(Object.values(pressed.sides).filter((pixels) => pixels.slice(2, 7).some(isRing(ring))), [], 'a pointer press shows no ring');
  } finally {
    await browser?.close();
    await close();
  }
});
