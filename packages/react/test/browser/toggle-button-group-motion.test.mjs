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
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';
import { assertCrossesSelected, assertEntersInPlace, assertFillClear, assertFollowsDirection, assertHiddenInForcedColors, assertIdle, assertJumped, assertLayerColor, assertParksWithoutFade, assertReentersFromFade, assertSkipsItem, assertTravelled, faded, pointOnto, settledOn, travel } from './hover-layer-probes.mjs';

function documentHtml() {
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    :root { --muxui-semantic-motion-state-duration: 1200ms; --muxui-semantic-motion-state-transition-duration: 1200ms; --muxui-semantic-motion-state-transition-spring-visual-duration: 1200ms; }
    body { margin: 32px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong); font-family: system-ui, sans-serif; }
    main { display: grid; gap: 20px; max-width: 760px; }
    section { display: grid; gap: 8px; justify-items: start; }
    output { font-size: 12px; }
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

test('ToggleButtonGroup selection fill follows state with a restrained trailing stretch', { timeout: 90_000 }, async () => {
  const serverMarkup = renderToString(React.createElement(ToggleButtonGroupMotionFixture));
  assert.equal(serverMarkup.includes('data-muxui-toggle-motion'), false);
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser();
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

// A label that wraps in a narrow group keeps space above its first line and below its last, so the group's clipping hides
// no accent or descender, at every size, horizontal and vertical, and with the text doubled.
test('a wrapping ToggleButton label stays inside its button and its group at every size and at double text size', { timeout: 120_000 }, async () => {
  const css = await readFile(resolve(import.meta.dirname, '../../generated/styles.css'), 'utf8');
  const h = React.createElement;
  const label = 'Ångström Ångström Ångström';
  const groups = ['normal', 'double'].flatMap((scale) => ['sm', 'md', 'lg'].flatMap((size) => ['horizontal', 'vertical'].map((orientation) => h('div', {
    key: `${scale}-${size}-${orientation}`, className: scale, style: { width: orientation === 'vertical' ? 105 : 230, margin: 16 },
  }, h(ToggleButtonGroup, { size, orientation, 'aria-label': `${scale} ${size} ${orientation}`, defaultSelectedIds: ['a'] },
    h(ToggleButton, { id: 'a' }, label), h(ToggleButton, { id: 'b' }, label))))));
  const double = `.double .muxui-toggle-button { font-size: calc(var(--muxui-semantic-typography-label-m-font-size) * 2); }
    .double .muxui-toggle-button--sm { font-size: calc(var(--muxui-semantic-typography-label-s-font-size) * 2); }`;
  const browser = await launchBrowser();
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
 * A focused button's ring, read from a screenshot of its group. Each side is a line of pixels across the middle of that
 * side, from two outside the button's padding box (indexes 0 and 1) to halfway in, so index `2 + n` is `n` pixels in.
 * Each corner is the diagonal into it, and is outer where it meets the group's clip, its padding box. A standalone
 * button is its own clip.
 */
async function ringSamples(page, button) {
  const geometry = await button.evaluate((node) => {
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
    return { box: paddingBox(node), clip: paddingBox(node.closest('.muxui-toggle-button-group') ?? node) };
  });
  const { box, clip } = geometry;
  const shot = { x: clip.left - 6, y: clip.top - 6, width: clip.right - clip.left + 12, height: clip.bottom - clip.top + 12 };
  const data = (await page.screenshot({ clip: shot })).toString('base64');
  return page.evaluate(async ({ data, box, clip, shot }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const at = (x, y) => [...context.getImageData(x - shot.x, y - shot.y, 1, 1).data.slice(0, 3)];
    const x = Math.floor((box.left + box.right) / 2);
    const y = Math.floor((box.top + box.bottom) / 2);
    const reach = Math.floor(Math.min(box.right - box.left, box.bottom - box.top) / 2);
    const depths = Array.from({ length: reach + 2 }, (_, index) => index - 2);
    const diagonal = Array.from({ length: reach }, (_, index) => index);
    const corner = (cornerX, cornerY, stepX, stepY, clipX, clipY) => ({
      outer: Math.abs(cornerX - clipX) <= 1 && Math.abs(cornerY - clipY) <= 1,
      pixels: diagonal.map((d) => at(cornerX + (stepX * d), cornerY + (stepY * d))),
    });
    return {
      sides: {
        top: depths.map((d) => at(x, box.top + d)),
        bottom: depths.map((d) => at(x, box.bottom - 1 - d)),
        left: depths.map((d) => at(box.left + d, y)),
        right: depths.map((d) => at(box.right - 1 - d, y)),
      },
      corners: {
        topLeft: corner(box.left, box.top, 1, 1, clip.left, clip.top),
        topRight: corner(box.right - 1, box.top, -1, 1, clip.right - 1, clip.top),
        bottomLeft: corner(box.left, box.bottom - 1, 1, -1, clip.left, clip.bottom - 1),
        bottomRight: corner(box.right - 1, box.bottom - 1, -1, -1, clip.right - 1, clip.bottom - 1),
      },
    };
  }, { data, box, clip, shot });
}

/** A CSS colour, such as a token or a system colour, as the RGB a screenshot pixel shows, resolved inside `scope`. */
function resolvedColour(page, value, scope = 'body') {
  return page.evaluate(([colour, selector]) => {
    const probe = document.querySelector(selector).appendChild(document.createElement('i'));
    probe.style.color = colour;
    const computed = getComputedStyle(probe).color;
    probe.remove();
    // A canvas turns any computed colour, color-mix() results included, into sRGB bytes.
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.fillStyle = computed;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, [value, scope]);
}

const colourDistance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

// A pixel this close to the ring's colour is ring.
const RING_TOLERANCE = 30;
const isRing = (ring) => (pixel) => colourDistance(pixel, ring) <= RING_TOLERANCE;

// Each outer corner's diagonal crosses the ring, so the ring follows the group's arc there.
function cornerGaps(name, samples, ring) {
  return Object.entries(samples.corners)
    .filter(([, corner]) => corner.outer && !corner.pixels.some(isRing(ring)))
    .map(([at, corner]) => `${name} ${at} corner: ${JSON.stringify(corner.pixels)}`);
}

// The ring's own corner, two pixels in on the diagonal, is ring where the ring is square, against another button, and
// is not where it rounds with the group's arc.
function cornerShapeGaps(name, samples, ring) {
  return Object.entries(samples.corners)
    .filter(([, corner]) => isRing(ring)(corner.pixels[2]) === corner.outer)
    .map(([at, corner]) => `${name} ${at} corner is ${corner.outer ? 'square' : 'round'}: ${JSON.stringify(corner.pixels.slice(0, 6))}`);
}

// The picked ring: 2px wide, starting 2px inside the button's padding box on every side, round at the group's corners
// and square elsewhere.
function insetRingGaps(name, samples, ring) {
  return [...Object.entries(samples.sides)
    .filter(([, pixels]) => pixels.slice(2, 7).map(isRing(ring)).join() !== 'false,false,true,true,false')
    .map(([side, pixels]) => `${name} ${side}: ${JSON.stringify(pixels.slice(0, 8))}`), ...cornerGaps(name, samples, ring), ...cornerShapeGaps(name, samples, ring)];
}

// Where the group's arc runs along a side, the ring follows the arc instead, so a side only has to cross it somewhere.
function ringPresenceGaps(name, samples, ring) {
  return [...Object.entries(samples.sides)
    .filter(([, pixels]) => !pixels.slice(2).some(isRing(ring)))
    .map(([side, pixels]) => `${name} ${side}: ${JSON.stringify(pixels)}`), ...cornerGaps(name, samples, ring)];
}

function focusDocument() {
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    body { margin: 0; background: var(--muxui-semantic-surface-canvas); font-family: system-ui, sans-serif; }
    main { display: grid; }
    .scheme { display: flex; flex-wrap: wrap; align-items: start; gap: 16px; padding: 16px; background: var(--muxui-semantic-surface-canvas); }
    #will-change .muxui-toggle-button { will-change: transform; }
    #radius-19 { border-radius: 19px; }
  </style>`, body: `<div id="root">${renderToString(React.createElement(ToggleButtonGroupFocusFixture))}</div>`, entry: '/test/fixtures/toggle-button-group-focus-browser-entry.mjs' });
}

// Grouped buttons draw the picked focus ring inside the group's clip, above the single-select fill, wherever a page puts
// the button and whatever it sets on it. A standalone ToggleButton keeps its own ring outside it.
test('a keyboard-focused grouped ToggleButton draws its whole inset focus ring', { timeout: 180_000 }, async (t) => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-focus-browser-entry.mjs'], pages: { '/toggle-button-group-focus.html': focusDocument() } });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/toggle-button-group-focus.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupFocusHydrated === 'true');
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, []);
    const settledFocus = () => page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
    // The ring's colour on a button: the selected text colour on a selected one, focus/inner elsewhere.
    const ringFor = (button, scope) => button.evaluate((node) => node.matches('[data-muxui-state-selected]'))
      .then((selected) => resolvedColour(page, selected ? 'var(--muxui-semantic-color-neutral-80-fg)' : 'var(--muxui-focus-ring-inner)', scope));
    // Focus a button after keyboard use, so the browser and React Aria both treat it as keyboard focus.
    const keyboardFocus = async (button) => {
      await button.focus();
      assert.equal(await button.evaluate((node) => document.activeElement === node && node.matches(':focus-visible')), true);
      await settledFocus();
    };

    await t.test('the picked ring at every size, orientation and scheme, beside an unchanged standalone ring', async () => {
      const gaps = [];
      for (const scheme of ['light', 'dark']) {
        const scope = `section[data-muxui-color-scheme="${scheme}"]`;
        await page.keyboard.press('Tab');
        const standalone = page.locator(`#standalone-${scheme}`);
        assert.equal(await standalone.evaluate((node) => document.activeElement === node), true);
        await settledFocus();
        // The standalone ring stays one focus/inner pixel just outside the button.
        const inner = await resolvedColour(page, 'var(--muxui-focus-ring-inner)', scope);
        const outside = await ringSamples(page, standalone);
        for (const [side, pixels] of Object.entries(outside.sides)) assert.deepEqual(pixels.slice(0, 3).map(isRing(inner)), [false, true, false], `standalone ${scheme} ${side}: ${JSON.stringify(pixels.slice(0, 4))}`);
        for (const size of ['sm', 'md', 'lg']) {
          for (const orientation of ['horizontal', 'vertical']) {
            const id = `${scheme}-${size}-${orientation}`;
            const members = page.locator(`#${id} .muxui-toggle-button`);
            for (let index = 0; index < 3; index += 1) {
              // Tab enters the group on its first button; arrows move along it.
              await page.keyboard.press(index === 0 ? 'Tab' : orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight');
              assert.equal(await members.nth(index).evaluate((node) => document.activeElement === node && node.matches(':focus-visible')), true, `${id} ${index} is keyboard focused`);
              await settledFocus();
              gaps.push(...insetRingGaps(`${id} ${index}`, await ringSamples(page, members.nth(index)), await ringFor(members.nth(index), scope)));
            }
          }
        }
      }
      assert.deepEqual(gaps, []);
    });

    await t.test('a stacking context on the focused button leaves its ring above the fill', async () => {
      const selected = page.locator('#will-change .muxui-toggle-button').nth(1);
      assert.equal(await selected.evaluate((node) => getComputedStyle(node).willChange), 'transform');
      await keyboardFocus(selected);
      assert.deepEqual(insetRingGaps('will-change selected', await ringSamples(page, selected), await ringFor(selected)), []);
    });

    await t.test('a button in a display: contents wrapper is a member for the ring too', async () => {
      const wrapped = page.locator('#contents .muxui-toggle-button').nth(1);
      assert.equal(await wrapped.evaluate((node) => getComputedStyle(node.parentElement).display), 'contents');
      await keyboardFocus(wrapped);
      assert.deepEqual(insetRingGaps('wrapped selected', await ringSamples(page, wrapped), await ringFor(wrapped)), []);
    });

    await t.test('the ring follows an overridden group radius and a radius token larger than a button', async () => {
      const gaps = [];
      for (const [group, index] of [['radius-19', 0], ['radius-19', 2], ['radius-48', 0], ['radius-48', 2]]) {
        const button = page.locator(`#${group} .muxui-toggle-button`).nth(index);
        await keyboardFocus(button);
        gaps.push(...ringPresenceGaps(`${group} ${index}`, await ringSamples(page, button), await ringFor(button)));
      }
      assert.deepEqual(gaps, []);
    });

    await t.test('a left-to-right button in a right-to-left group rounds the group\'s corners', async () => {
      const first = page.locator('#rtl-ltr .muxui-toggle-button').first();
      assert.equal(await first.getAttribute('dir'), 'ltr');
      await keyboardFocus(first);
      const samples = await ringSamples(page, first);
      // The group's first button sits at its right end, against its right corners.
      assert.deepEqual(Object.entries(samples.corners).filter(([, corner]) => corner.outer).map(([at]) => at), ['topRight', 'bottomRight']);
      assert.deepEqual(insetRingGaps('rtl first', samples, await ringFor(first)), []);
    });

    await t.test('forced colours draw a 2px system-colour ring on all four sides', async () => {
      await page.emulateMedia({ forcedColors: 'active' });
      const changed = [];
      for (const [id, index] of [['light-md-horizontal', 0], ['light-md-horizontal', 1], ['light-md-vertical', 2]]) {
        const button = page.locator(`#${id} .muxui-toggle-button`).nth(index);
        await keyboardFocus(button);
        const focused = await ringSamples(page, button);
        await button.evaluate((node) => node.blur());
        await settledFocus();
        const rest = await ringSamples(page, button);
        // The ring is the run of pixels focus changes, from just outside the padding box to six pixels in.
        const width = Object.fromEntries(Object.entries(focused.sides).map(([side, pixels]) => [side,
          pixels.slice(0, 9).filter((pixel, depth) => colourDistance(pixel, rest.sides[side][depth]) > RING_TOLERANCE).length]));
        changed.push([`${id} ${index}`, width]);
      }
      await page.emulateMedia({ forcedColors: 'none' });
      const two = { top: 2, bottom: 2, left: 2, right: 2 };
      assert.deepEqual(changed, [['light-md-horizontal 0', two], ['light-md-horizontal 1', two], ['light-md-vertical 2', two]]);
    });
  } finally {
    await browser?.close();
    await close();
  }
});

// The single-select fill and its label copies paint over the real buttons, so the ring paints over them in turn: on the
// selected button, on an unselected one, and on a button while the fill slides onto it. A pointer press shows none.
test('a keyboard-focused ToggleButton keeps its whole ring over the single-select fill, while it slides too', { timeout: 90_000 }, async () => {
  const { url, close } = await startServer({ entries: ['test/fixtures/toggle-button-group-motion-browser-entry.mjs'], pages: { '/toggle-button-group-motion.html': documentHtml() } });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    await page.goto(`${url}/toggle-button-group-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.toggleButtonGroupMotionHydrated === 'true');
    await awaitFontsAndFrames(page);
    const primary = '#primary-toggle';
    const buttons = page.locator(`${primary} > .muxui-toggle-button`);
    await waitForAlignment(page, primary);
    const settledFocus = () => page.evaluate(() => Promise.all(document.activeElement.getAnimations().map((animation) => animation.finished)));
    const inner = () => resolvedColour(page, 'var(--muxui-focus-ring-inner)');
    const onFill = () => resolvedColour(page, 'var(--muxui-semantic-color-neutral-80-fg)');
    const gapsAt = async (index, name, ring) => {
      await settledFocus();
      return insetRingGaps(name, await ringSamples(page, buttons.nth(index)), await ring());
    };

    // Tab lands on the selected first button, under the fill.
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
