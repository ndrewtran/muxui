import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, startServer } from './harness.mjs';
import { colourDistance, documentHtml, focusDocument, insetRingGaps, isRing, over, placementGaps, readGroup, resolvedColour, RING_TOLERANCE, ringPresenceGaps, ringSamples, sideGaps, turnedRing, waitForAlignment, waitForSelected } from './toggle-button-group-motion-fixture.mjs';

// A keyboard-focused grouped ToggleButton draws its whole inset focus ring, and a keyboard-focused ToggleButton
// keeps its whole ring over the single-select fill, while it slides too.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

/** Declares a test once per engine `MUXUI_BROWSER_ENGINES` names, Chromium alone by default; `body` gets the engine. */
function engineTest(name, options, body) {
  for (const engine of browserEngines()) test(`${name} in ${engine}`, options, (t) => body(t, engine));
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
