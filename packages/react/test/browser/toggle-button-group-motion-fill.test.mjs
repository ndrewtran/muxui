import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { ToggleButton, ToggleButtonGroup } from '../../generated/index.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, startServer } from './harness.mjs';
import { faded, pointOnto, settledOn } from './hover-layer-probes.mjs';
import { assertRectsClose, corners, CORNERS, documentHtml, readFillMotion, readGroup, recordFillTransitions, setStateDuration, settleFill, takeFillTransitions, waitForAlignment, waitForSelected } from './toggle-button-group-motion-probes.mjs';

// ToggleButtonGroup's hover layer and selection fill take the shape of the button they cover, the fill jumps to
// follow a class or style change that only reshapes or moves the selected button and still travels when a style
// write follows the selection before its frame, dividers sit at the inline end, right to left too, the fill fades
// its hover colour in and out, and a wrapping ToggleButton label stays inside its button and its group.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

/** Declares a test once per engine `MUXUI_BROWSER_ENGINES` names, Chromium alone by default; `body` gets the engine. */
function engineTest(name, options, body) {
  for (const engine of browserEngines()) test(`${name} in ${engine}`, options, (t) => body(t, engine));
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
  // Line heights are fixed lengths, so doubled text doubles its line too.
  const double = `.double .muxui-toggle-button { font-size: calc(var(--muxui-semantic-typography-label-m-font-size) * 2); line-height: calc(var(--muxui-semantic-typography-label-m-line-height) * 2); }
    .double .muxui-toggle-button--sm { font-size: calc(var(--muxui-semantic-typography-label-s-font-size) * 2); line-height: calc(var(--muxui-semantic-typography-label-s-line-height) * 2); }`;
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
