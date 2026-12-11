import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A local reduced-motion area reaches every overlay opened from it, at any depth: a Lightbox, a PreviewTrigger's preview,
// the Sidebar's and HeaderNav's mobile drawers, the TextEditor's colour popover, a Popover, a Menu, a Calendar in a Popover
// and a TextEditor selection toolbar opened from a Dialog, and a Popover opened from a Dialog opened from that Dialog. A pending
// IconButton's spinner stops, starts again when the area lets motion back, and keeps running outside the area. Runs in
// every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = 'test/fixtures/reduced-motion-portals-browser-entry.mjs';
const html = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: '<div id="root"></div>',
  entry: `/${entry}`,
});

const RUNNING = ['muxui-button-spinner-rotate', 'muxui-button-spinner-dash'];
const STILL = ['none', 'none'];

function spinnerAnimations(page, id) {
  return page.locator(`#${id}`).evaluate((node) => ['.muxui-button__spinner', '.muxui-button__spinner-arc'].map((part) => getComputedStyle(node.querySelector(part)).animationName));
}

// The reflected state lands after a MutationObserver callback, so wait for it, then assert what is there.
async function expectSpinner(page, id, expected, message) {
  await page.locator(`#${id}`).waitFor();
  await page.waitForFunction(([target, names]) => {
    const node = document.getElementById(target);
    return ['.muxui-button__spinner', '.muxui-button__spinner-arc'].every((part, index) => getComputedStyle(node.querySelector(part)).animationName === names[index]);
  }, [id, expected], { timeout: 2_000 }).catch(() => {});
  assert.deepEqual(await spinnerAnimations(page, id), expected, message);
}

// Escape from inside the topmost overlay, so the close does not wait on focus returning from the one above it.
// The Menu's focus indicator over the focused item, at rest (aligned, no transform) or still travelling.
function menuIndicator(page, label, { travelling = false, timeout = 3_000 } = {}) {
  return page.waitForFunction(([expected, moving]) => {
    const item = document.activeElement;
    const indicator = item?.closest('.muxui-menu')?.querySelector(':scope > [data-muxui-menu-focus]');
    if (item?.textContent?.trim() !== expected || !indicator || indicator.hidden) return false;
    const transform = getComputedStyle(indicator).transform;
    const identity = transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)';
    if (moving) return !identity;
    const itemRect = item.getBoundingClientRect();
    const indicatorRect = indicator.getBoundingClientRect();
    return identity && Math.abs(itemRect.top - indicatorRect.top) < 0.75 && Math.abs(itemRect.left - indicatorRect.left) < 0.75;
  }, [label, travelling], { timeout });
}

async function close(page, id) {
  await page.locator(`#${id}`).focus();
  await page.keyboard.press('Escape');
  await page.locator(`#${id}`).waitFor({ state: 'detached' });
}

// Reads, one frame apart, until the reading is what is expected or 2 s pass, and returns the last reading, so an
// assertion on several readings at once shows every one that differs.
async function settle(read, expected, timeout = 2_000) {
  const deadline = Date.now() + timeout;
  let value = await read();
  while (!isDeepStrictEqual(value, expected) && Date.now() < deadline) value = await read();
  return value;
}

const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
const spinnerSettles = (page, id, expected) => settle(async () => {
  await nextFrame(page);
  return spinnerAnimations(page, id);
}, expected);
// Whether the popup matching the selector carries the reduced-motion marker, once it is what is expected.
const markerSettles = (page, selector, expected) => settle(async () => {
  await nextFrame(page);
  return page.locator(selector).evaluate((node) => node.hasAttribute('data-muxui-motion-reduced'));
}, expected);

// Opens the fixture page in one engine, runs the steps, and fails on any page error.
async function withPage(engine, run) {
  const { url, close: closeServer } = await startServer({ entries: [entry], pages: { '/reduced-motion-portals.html': html } });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/reduced-motion-portals.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready);
    await awaitFontsAndFrames(page);
    await run(page);
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await closeServer();
  }
}

for (const engine of browserEngines()) {
  test(`${engine}: a local reduced-motion preference reaches portalled overlays at any depth`, { timeout: 90_000 }, async () => {
    const { url, close: closeServer } = await startServer({ entries: [entry], pages: { '/reduced-motion-portals.html': html } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ reducedMotion: 'no-preference' });
      // The page clock moves the preview registry past its warm cooldown below without a fixed wait.
      await page.clock.install();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${url}/reduced-motion-portals.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready);
      await awaitFontsAndFrames(page);
      const setScope = (reduced) => page.locator('#scope').evaluate((node, value) => {
        if (value) node.setAttribute('data-muxui-motion', 'reduced');
        else node.removeAttribute('data-muxui-motion');
      }, reduced);

      await expectSpinner(page, 'outside-pending', RUNNING, 'outside the area the spinner runs');

      // A preview opens on a pointer that moves onto its trigger. Outside the area its own fade and scale keep their
      // duration; inside it (below) they take none.
      const previewTransition = (id) => page.locator(`#${id}`).evaluate((node) => getComputedStyle(node.closest('.muxui-preview-trigger')).transitionDuration);
      const hoverPreview = async (id) => {
        const link = await page.locator(`#${id}`).boundingBox();
        await page.mouse.move(link.x + link.width / 2, link.y + link.height / 2, { steps: 5 });
      };
      await hoverPreview('outside-preview-link');
      await page.locator('#outside-preview-body').waitFor();
      assert.doesNotMatch(await previewTransition('outside-preview-body'), /^0s(?:, 0s)*$/u, 'a preview outside the area keeps its fade and scale');
      await page.mouse.move(0, 0);
      await page.locator('#outside-preview-body').waitFor({ state: 'detached' });

      await page.locator('#open-lightbox').click();
      await expectSpinner(page, 'lightbox-pending', STILL, 'a Lightbox opened from the area is still');
      await close(page, 'lightbox-pending');

      // Opened cold (past the preview registry's 500ms warm cooldown), so no warm swap's inline 0s stands in for the rule.
      await page.clock.fastForward(600);
      await hoverPreview('preview-link');
      await expectSpinner(page, 'preview-pending', STILL, 'a PreviewTrigger preview opened from the area is still');
      await page.waitForFunction(() => document.getElementById('preview-pending').closest('[data-muxui-motion-reduced]'));
      assert.equal(await page.locator('#preview-pending').evaluate((node) => node.closest('.muxui-preview-trigger').style.transitionDuration), '', 'the preview opened cold');
      assert.match(await previewTransition('preview-pending'), /^0s(?:, 0s)*$/u, 'the preview opened from the area fades and scales at once');
      await page.mouse.move(0, 0);
      await page.locator('#preview-pending').waitFor({ state: 'detached' });

      await page.locator('.muxui-sidebar__mobile-trigger').click();
      await expectSpinner(page, 'sidebar-pending', STILL, 'the Sidebar drawer opened from the area is still');
      await close(page, 'sidebar-pending');

      await page.locator('.muxui-header-nav__mobile-trigger').click();
      await expectSpinner(page, 'header-nav-pending', STILL, 'the HeaderNav drawer opened from the area is still');
      await close(page, 'header-nav-pending');

      // The colour popover has no spinner; inside it the area's catch-all settles every animation to 1ms.
      await page.getByRole('button', { name: 'Text color', exact: true }).click();
      const swatch = page.locator('.muxui-text-editor__color-swatch').first();
      const swatchAnimation = () => swatch.evaluate((node) => getComputedStyle(node).animationDuration);
      await page.waitForFunction(() => document.querySelector('.muxui-text-editor__color-popup')?.hasAttribute('data-muxui-motion-reduced'), null, { timeout: 2_000 }).catch(() => {});
      assert.equal(await swatchAnimation(), '0.001s', 'the TextEditor colour popover opened from the area takes reduced timing');
      await setScope(false);
      await page.waitForFunction(() => !document.querySelector('.muxui-text-editor__color-popup').hasAttribute('data-muxui-motion-reduced'));
      assert.equal(await swatchAnimation(), '0s', 'the colour popover lets go once the area allows motion');
      await setScope(true);
      await swatch.focus();
      await page.keyboard.press('Escape');
      await swatch.waitFor({ state: 'detached' });

      await page.locator('#open-outer-dialog').click();
      await expectSpinner(page, 'outer-dialog-pending', STILL, 'a Dialog opened from the area is still');
      await page.locator('#open-inner-popover').click();
      await expectSpinner(page, 'inner-popover-pending', STILL, 'a Popover opened from that Dialog is still');
      await close(page, 'inner-popover-pending');

      // A Menu opened from that Dialog places its focus indicator at once, with a long state timing to tell travel apart.
      await page.evaluate(() => {
        for (const name of ['transition-duration', 'transition-spring-visual-duration']) document.documentElement.style.setProperty(`--muxui-semantic-motion-state-${name}`, '800ms');
      });
      await page.locator('#open-inner-menu').click();
      await page.getByRole('menuitem', { name: 'One', exact: true }).focus();
      await menuIndicator(page, 'One');
      await page.keyboard.press('ArrowDown');
      await menuIndicator(page, 'Two', { timeout: 300 });
      await setScope(false);
      await page.waitForFunction(() => !document.querySelector('.muxui-menu__popup').hasAttribute('data-muxui-motion-reduced'));
      await page.keyboard.press('ArrowDown');
      await menuIndicator(page, 'Three', { travelling: true, timeout: 1_500 });
      await setScope(true);
      await page.keyboard.press('Escape');
      await page.locator('.muxui-menu__popup').waitFor({ state: 'detached' });

      // A Calendar in a Popover opened from that Dialog moves its selection at once, and travels once the area allows motion.
      const calendarCell = (day) => page.locator('#popover-calendar .muxui-calendar__cell').filter({ hasText: new RegExp(`^${day}$`, 'u') });
      const calendarSelection = page.locator('#popover-calendar .muxui-calendar__selection');
      const selectionAligned = () => calendarSelection.evaluate((marker) => {
        const circle = marker.getBoundingClientRect();
        const target = marker.parentElement.getBoundingClientRect();
        return Math.abs(circle.left + circle.width / 2 - (target.left + target.width / 2)) < 1 && Math.abs(circle.top + circle.height / 2 - (target.top + target.height / 2)) < 1;
      });
      await page.locator('#open-calendar-popover').click();
      await calendarSelection.waitFor();
      await page.waitForFunction(() => document.getElementById('popover-calendar').closest('[data-muxui-motion-reduced]'), null, { timeout: 2_000 }).catch(() => {});
      await calendarCell(16).click();
      await page.waitForFunction(() => document.querySelector('#popover-calendar .muxui-calendar__selection')?.parentElement.textContent.trim() === '16');
      assert.equal(await calendarSelection.evaluate((marker) => marker.hasAttribute('data-muxui-selection-traveling')), false, 'a Calendar selection in a Popover opened from the area does not travel');
      assert.equal(await selectionAligned(), true, 'the Calendar selection lands on the new date at once');
      await setScope(false);
      await page.waitForFunction(() => !document.getElementById('popover-calendar').closest('[data-muxui-motion-reduced]'));
      await calendarCell(18).click();
      await page.waitForFunction(() => document.querySelector('#popover-calendar .muxui-calendar__selection')?.hasAttribute('data-muxui-selection-traveling'), null, { timeout: 1_500 });
      await setScope(true);
      await page.keyboard.press('Escape');
      await calendarSelection.waitFor({ state: 'detached' });

      // Text selected in an editor in that Dialog opens its selection toolbar, whose buttons take the reduced timing.
      const dialogEditor = page.locator('.muxui-dialog .ProseMirror');
      await dialogEditor.focus();
      // The editor re-syncs the page selection from its state in a 20 ms timer queued on focus; run it out before the keys.
      await page.clock.runFor(20);
      await dialogEditor.press('ControlOrMeta+a');
      const toolbarButton = page.locator('.muxui-text-editor__selection-popover .muxui-button').first();
      await toolbarButton.waitFor();
      await page.waitForFunction(() => document.querySelector('.muxui-text-editor__selection-popover')?.closest('[data-muxui-motion-reduced]'), null, { timeout: 2_000 }).catch(() => {});
      assert.match(await toolbarButton.evaluate((node) => getComputedStyle(node).transitionDuration), /^0s(?:, 0s)*$/u, 'the selection toolbar of an editor in that Dialog takes reduced timing');
      await dialogEditor.press('ArrowRight');
      await toolbarButton.waitFor({ state: 'detached' });

      await page.locator('#open-inner-dialog').click();
      await expectSpinner(page, 'inner-dialog-pending', STILL, 'a Dialog opened from that Dialog is still');
      await page.locator('#open-deepest-popover').click();
      await expectSpinner(page, 'deepest-popover-pending', STILL, 'a Popover opened from the inner Dialog is still');

      // Lifting the area's preference lets every open level move again: no overlay holds on to its own reflection.
      await setScope(false);
      for (const id of ['outer-dialog-pending', 'inner-dialog-pending', 'deepest-popover-pending']) await expectSpinner(page, id, RUNNING, `${id} runs once the area allows motion`);
      await setScope(true);
      for (const id of ['outer-dialog-pending', 'inner-dialog-pending', 'deepest-popover-pending']) await expectSpinner(page, id, STILL, `${id} stops when the area reduces motion again`);

      await close(page, 'deepest-popover-pending');
      await close(page, 'inner-dialog-pending');
      await close(page, 'outer-dialog-pending');
      await expectSpinner(page, 'outside-pending', RUNNING, 'outside the area the spinner still runs');
      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await closeServer();
    }
  });

  // data-muxui-motion="reduced" on the Dialog itself sits on the panel, inside the backdrop, so the backdrop has to read it
  // there: its fade (centred) or scrim colour (sheet) stops, set before opening or switched on during the long entry.
  test(`${engine}: a Dialog's own reduced-motion preference stops its backdrop`, { timeout: 90_000 }, async () => {
    const { url, close: closeServer } = await startServer({ entries: [entry], pages: { '/reduced-motion-portals.html': html } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ reducedMotion: 'no-preference' });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${url}/reduced-motion-portals.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready);
      await awaitFontsAndFrames(page);
      await page.evaluate(() => {
        for (const role of ['modal', 'modal-dismiss']) document.documentElement.style.setProperty(`--muxui-semantic-motion-${role}-transition-duration`, '1600ms');
      });
      const seen = {};
      for (const presentation of ['center', 'sheet']) {
        for (const when of ['before', 'entry']) {
          const id = `${presentation}-${when}-content`;
          await page.locator(`#open-${presentation}-${when}`).click();
          await page.locator(`#${id}`).waitFor();
          if (when === 'entry') {
            await page.waitForFunction(() => document.querySelector('.muxui-dialog__backdrop')?.getAnimations().some((animation) => animation.playState === 'running'));
            await page.locator('.muxui-dialog').evaluate((node) => node.setAttribute('data-muxui-motion', 'reduced'));
          }
          await awaitFontsAndFrames(page);
          seen[`${presentation} reduced ${when === 'before' ? 'before opening' : 'during entry'}`] = await page.locator(`#${id}`).evaluate((node) => {
            const scrim = node.closest('.muxui-dialog__backdrop');
            return { duration: getComputedStyle(scrim).transitionDuration, running: scrim.getAnimations().filter((animation) => animation.playState === 'running').map((animation) => animation.transitionProperty) };
          });
          await close(page, id);
        }
      }
      const still = { duration: '0s', running: [] };
      assert.deepEqual(seen, { 'center reduced before opening': still, 'center reduced during entry': still, 'sheet reduced before opening': still, 'sheet reduced during entry': still }, 'each backdrop stops');
      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await closeServer();
    }
  });

  test(`${engine}: an overlay takes reduced motion from the element that opened or declares it`, { timeout: 60_000 }, () => withPage(engine, async (page) => {
    // The reduced token block matches the marker an overlay copies its opener's reduction onto, so the tokens reach a
    // ::after inside it, which the marker's catch-all rule does not.
    await page.addStyleTag({ content: ".motion-token-probe::after { content: ''; transition: opacity var(--muxui-semantic-motion-state-transition-duration) linear; }" });
    const probe = (id) => page.locator(`#${id}`).evaluate((node) => getComputedStyle(node, '::after').transitionDuration);
    assert.notEqual(await probe('probe-outside'), '0s', 'outside the area the token keeps its duration');
    await page.locator('#open-outer-dialog').click();
    await page.waitForFunction(() => document.getElementById('probe-in-dialog')?.closest('[data-muxui-motion-reduced]'), null, { timeout: 2_000 });
    assert.deepEqual({ scope: await probe('probe-scope'), dialog: await probe('probe-in-dialog') }, { scope: '0s', dialog: '0s' }, 'the reduced tokens reach the area and a Dialog opened from it');
    await close(page, 'outer-dialog-pending');

    // A Popover, Menu or Select takes motion from its trigger, never from the anchor it is placed against.
    const fromTrigger = {};
    for (const [name, reduced] of [['anchored', true], ['reverse', false]]) {
      await page.locator(`#open-${name}-popover`).click();
      const still = isDeepStrictEqual(await spinnerSettles(page, `${name}-popover-pending`, reduced ? STILL : RUNNING), STILL);
      fromTrigger[`${name} popover`] = still ? 'reduced' : 'full';
      await close(page, `${name}-popover-pending`);
      for (const [family, opener] of [['menu', `#open-${name}-menu`], ['select', `#${name}-select button`]]) {
        await page.locator(opener).click();
        const popup = page.locator(`.muxui-${family}__popup`);
        await popup.waitFor();
        fromTrigger[`${name} ${family}`] = (await markerSettles(page, `.muxui-${family}__popup`, reduced)) ? 'reduced' : 'full';
        await page.keyboard.press('Escape');
        await popup.waitFor({ state: 'detached' });
      }
    }
    assert.deepEqual(fromTrigger, {
      'anchored popover': 'reduced', 'anchored menu': 'reduced', 'anchored select': 'reduced',
      'reverse popover': 'full', 'reverse menu': 'full', 'reverse select': 'full',
    }, 'each overlay follows the area around its trigger, not its anchor');

    // An overlay with no trigger of its own takes motion from where it is declared, not from the control that opened it,
    // nor from the trigger of a Dialog it is declared in.
    const stillness = async (id, expected) => (isDeepStrictEqual(await spinnerSettles(page, id, expected === 'reduced' ? STILL : RUNNING), STILL) ? 'reduced' : 'full');
    const declared = {};
    for (const name of ['lightbox', 'alert', 'palette']) {
      await page.locator(`#open-controlled-${name}`).click();
      declared[name] = await stillness(`controlled-${name}-pending`, 'reduced');
      await close(page, `controlled-${name}-pending`);
    }
    await page.locator('#open-plain-outer').click();
    declared['plain outer dialog'] = await stillness('plain-outer-pending', 'full');
    await page.locator('#open-declared-inner').click();
    declared['dialog declared in it'] = await stillness('declared-inner-pending', 'reduced');
    await close(page, 'declared-inner-pending');
    await close(page, 'plain-outer-pending');
    assert.deepEqual(declared, { lightbox: 'reduced', alert: 'reduced', palette: 'reduced', 'plain outer dialog': 'full', 'dialog declared in it': 'reduced' }, 'each overlay without a trigger reads the area it is declared in');
  }));

  test(`${engine}: an open overlay follows its opener, and a reduction finishes a running preview`, { timeout: 60_000 }, () => withPage(engine, async (page) => {
    // An open Popover reads the area around its trigger as the trigger is replaced or moved. A trigger that leaves the page
    // keeps the reading it last gave, and its return under a watched parent is seen. Each switch is made in the page, since
    // an outside press could dismiss the Popover.
    const swapState = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
      const node = document.getElementById('swap-pending');
      resolve(node ? (getComputedStyle(node.querySelector('.muxui-button__spinner')).animationName === 'none' ? 'reduced' : 'full') : 'closed');
    })));
    const follows = {};
    await page.locator('#swap-trigger').click();
    await page.locator('#swap-pending').waitFor();
    // The pointer leaves the page's controls, so the trigger moving below never shifts a preview's trigger under it.
    await page.mouse.move(0, 0);
    follows.opened = await settle(swapState, 'full');
    await page.evaluate(() => window.__setSwapReduced(true));
    follows['replaced by a reduced trigger'] = await settle(swapState, 'reduced');
    await page.evaluate(() => window.__setSwapReduced(false));
    follows['replaced back'] = await settle(swapState, 'full');
    await page.evaluate(() => {
      const trigger = document.getElementById('swap-trigger');
      window.__swapSlot = [trigger.parentElement, trigger.nextSibling];
      document.getElementById('reduced-dock').append(trigger);
    });
    follows['moved into a reduced area'] = await settle(swapState, 'reduced');
    // Taken out of the dock, which then lets motion back, the trigger holds its reduced reading. It comes back into the
    // same dock, so the watched chain is unchanged, and the reading follows the dock as it now is.
    await page.evaluate(() => {
      window.__swapTrigger = document.getElementById('swap-trigger');
      window.__swapTrigger.remove();
      document.getElementById('reduced-dock').removeAttribute('data-muxui-motion');
    });
    await awaitFontsAndFrames(page);
    follows['out while the dock lets motion back'] = await swapState();
    await page.evaluate(() => document.getElementById('reduced-dock').append(window.__swapTrigger));
    follows['back in the dock'] = await settle(swapState, 'full');
    await page.evaluate(() => document.getElementById('reduced-dock').setAttribute('data-muxui-motion', 'reduced'));
    follows['in the dock reduced again'] = await settle(swapState, 'reduced');
    // The dock's attribute is set again once the trigger is out, so the Popover reads its inputs while the trigger is away.
    await page.evaluate(() => {
      window.__swapTrigger = document.getElementById('swap-trigger');
      window.__swapTrigger.remove();
      document.getElementById('reduced-dock').setAttribute('data-muxui-motion', 'reduced');
    });
    await awaitFontsAndFrames(page);
    follows['taken out of the page'] = await swapState();
    const returnToSlot = () => page.evaluate(() => {
      const [parent, next] = window.__swapSlot;
      parent.insertBefore(window.__swapTrigger, next);
    });
    await returnToSlot();
    follows['back in its slot'] = await settle(swapState, 'full');
    // Taken out of its slot, the trigger holds a full reading. It comes back inside a new reduced area put into the
    // slot's parent, which was watched while the trigger sat there, so the reading changes from the held one.
    await page.evaluate(() => window.__swapTrigger.remove());
    await awaitFontsAndFrames(page);
    follows['taken out of its slot'] = await swapState();
    await page.evaluate(() => {
      const area = document.createElement('div');
      area.id = 'swap-area';
      area.setAttribute('data-muxui-motion', 'reduced');
      area.append(window.__swapTrigger);
      window.__swapSlot[0].append(area);
    });
    follows['back in a reduced area'] = await settle(swapState, 'reduced');
    await returnToSlot();
    follows['back in its slot again'] = await settle(swapState, 'full');
    await page.evaluate(() => document.getElementById('swap-area').remove());
    assert.deepEqual(follows, {
      opened: 'full', 'replaced by a reduced trigger': 'reduced', 'replaced back': 'full', 'moved into a reduced area': 'reduced',
      'out while the dock lets motion back': 'reduced', 'back in the dock': 'full', 'in the dock reduced again': 'reduced',
      'taken out of the page': 'reduced', 'back in its slot': 'full', 'taken out of its slot': 'full',
      'back in a reduced area': 'reduced', 'back in its slot again': 'full',
    }, 'the open Popover follows its trigger');
    await close(page, 'swap-pending');

    // A reduction that arrives while a preview fades in or out ends the fade at once; a new duration alone leaves a running
    // transition as it is. The long timing tells a finished fade from one still running.
    await page.evaluate(() => document.documentElement.style.setProperty('--muxui-semantic-motion-interaction-transition-duration', '2000ms'));
    const setLate = (reduced) => page.locator('#late-scope').evaluate((node, value) => {
      if (value) node.setAttribute('data-muxui-motion', 'reduced');
      else node.removeAttribute('data-muxui-motion');
    }, reduced);
    const running = () => page.evaluate(() => {
      const preview = document.getElementById('late-preview-body')?.closest('.muxui-preview-trigger');
      return (preview?.getAnimations() ?? []).filter((animation) => animation.playState === 'running').map((animation) => animation.transitionProperty).filter((property) => property === 'opacity' || property === 'transform').sort();
    });
    const marked = (value) => page.waitForFunction((expected) => document.getElementById('late-preview-body')?.closest('.muxui-preview-trigger')?.hasAttribute('data-muxui-motion-reduced') === expected, value, { timeout: 2_000 });
    // The pointer jumps beside the link first: a path across another preview's trigger could open that one and leave
    // the previews warm, so this one would open with no fade.
    const link = await page.locator('#late-preview-link').boundingBox();
    await page.mouse.move(link.x - 4, link.y + link.height / 2);
    await page.mouse.move(link.x + link.width / 2, link.y + link.height / 2, { steps: 5 });
    await page.waitForFunction(() => document.getElementById('late-preview-body')?.closest('.muxui-preview-trigger')?.getAnimations().some((animation) => animation.playState === 'running'), null, { timeout: 2_000 });
    assert.equal(await page.locator('#late-preview-body').evaluate((node) => node.closest('.muxui-preview-trigger').style.transitionDuration), '', 'the preview opened cold');
    await setLate(true);
    await marked(true);
    await awaitFontsAndFrames(page);
    const entry = await running();
    await setLate(false);
    await marked(false);
    await settle(running, []);
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => {
      const preview = document.getElementById('late-preview-body')?.closest('.muxui-preview-trigger');
      return preview?.hasAttribute('data-muxui-state-exiting') && preview.getAnimations().some((animation) => animation.playState === 'running' && animation.transitionProperty === 'opacity');
    }, null, { timeout: 2_000 });
    await setLate(true);
    const exit = await page.locator('#late-preview-body').waitFor({ state: 'detached', timeout: 1_000 }).then(() => 'closed', () => 'still fading');
    assert.deepEqual({ entry, exit }, { entry: [], exit: 'closed' }, 'a reduction ends the running fade in and the running fade out');
    await page.evaluate(() => document.documentElement.style.removeProperty('--muxui-semantic-motion-interaction-transition-duration'));
  }));
}
