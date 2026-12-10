import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A disabled PreviewTrigger takes no part in the preview group: hovering or focusing its trigger leaves an open preview
// open and the group's cooldown as it was, while its trigger keeps its own action (a link navigates and a submit button
// submits, on click and on Enter). A preview disabled while it waits out its open delay drops that open, so it never
// warms the group later. The cooldown after a close lasts until the longer of the cooldown and closeDelay has passed
// since the close request, not since the card left. Timed cases pause the page clock and step it, so the driver's own
// pace never moves a boundary. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const FIRST_DELAY = 100;
const SECOND_DELAY = 800;
const DISABLED_DELAY = 100;
// Longer than the group's 500ms cooldown, so a disabled close that started one would keep the group warm far past it.
const DISABLED_CLOSE_DELAY = 2500;
// React Aria's TOOLTIP_COOLDOWN, as PREVIEW_COOLDOWN in overlays.ts.
const COOLDOWN = 500;
// The toggled card's open delay, and when in it the card is disabled.
const TOGGLE_DELAY = 800;
const DISABLE_AT = 100;

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  // ?firstClose: the first card's closeDelay.
  const firstClose = Number(params.get('firstClose') ?? 5000);
  // Open and close changes in order, and each card's open state once its effects have run.
  window.changes = [];
  window.committed = {};
  window.submits = 0;

  function Card({ name, left, top, delay, closeDelay, disabled = false, trigger }) {
    const [open, setOpen] = React.useState(false);
    // Runs after the PreviewTrigger's own effects in the same commit, so a card that closed, or was disabled, has left
    // the registry.
    React.useEffect(() => { window.committed[name] = open; }, [open]);
    React.useEffect(() => { window.committed[name + ' disabled'] = disabled; }, [disabled]);
    return h('div', { style: { position: 'absolute', left, top } },
      h(PreviewTrigger, { 'aria-label': name, className: name + '-card', delay, closeDelay, disabled, placement: 'bottom-start', open,
        onOpenChange: (next) => { window.changes.push(name + ' ' + next); setOpen(next); }, trigger },
        h('div', { style: { width: 160, height: 40 } }, name + ' details')));
  }

  function App() {
    // The toggled card's disabled prop, set from the test.
    const [toggleDisabled, setToggleDisabled] = React.useState(false);
    window.setToggleDisabled = setToggleDisabled;
    return h(React.Fragment, null,
      h(Card, { name: 'first', left: 40, top: 40, delay: ${FIRST_DELAY}, closeDelay: firstClose,
        trigger: h('a', { id: 'first-link', href: '#first' }, 'First') }),
      h(Card, { name: 'second', left: 40, top: 400, delay: ${SECOND_DELAY}, closeDelay: 200,
        trigger: h('a', { id: 'second-link', href: '#second' }, 'Second') }),
      h('button', { id: 'before', type: 'button', style: { position: 'absolute', left: 600, top: 0 } }, 'Before'),
      h(Card, { name: 'disabled', left: 600, top: 40, delay: ${DISABLED_DELAY}, closeDelay: ${DISABLED_CLOSE_DELAY}, disabled: true,
        trigger: h('a', { id: 'disabled-link', href: '#disabled' }, 'Disabled') }),
      h('form', { onSubmit: (event) => { event.preventDefault(); window.submits += 1; } },
        h(Card, { name: 'submit', left: 600, top: 400, delay: ${DISABLED_DELAY}, closeDelay: ${DISABLED_CLOSE_DELAY}, disabled: true,
          trigger: h('button', { id: 'submit-button', type: 'submit' }, 'Submit') })),
      h(Card, { name: 'toggle', left: 1000, top: 40, delay: ${TOGGLE_DELAY}, closeDelay: 200, disabled: toggleDisabled,
        trigger: h('a', { id: 'toggle-link', href: '#toggle' }, 'Toggle') }),
      h('button', { id: 'after', type: 'button', style: { position: 'absolute', left: 1000, top: 0 } }, 'After'));
  }

  createRoot(document.getElementById('root')).render(h(App));
  document.documentElement.dataset.ready = 'true';`;

/** Moves the pointer onto the middle of `selector` in one move, so it crosses nothing on the way. */
async function pointerTo(page, selector) {
  const box = await page.locator(selector).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

const changes = (page) => page.evaluate(() => window.changes);
const committed = (page, name, open) => page.waitForFunction(([name, open]) => window.committed[name] === open, [name, open]);

/** Pauses the page clock, opens the first card from a hover and waits for it to render open. */
async function openFirst(page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await pointerTo(page, '#first-link');
  await page.clock.runFor(FIRST_DELAY);
  await committed(page, 'first', true);
  await page.locator('.first-card').waitFor({ state: 'visible' });
}

/**
 * Pauses the page clock, opens the first card and moves the pointer off it, asking it to close, then lets the clock
 * reach `at` ms after that request. `between` runs once the card has closed, or at `at` if it closes later.
 */
async function closeFirst(page, firstClose, at, between = async () => {}) {
  await openFirst(page);
  await page.mouse.move(1400, 880);
  const closed = Math.min(firstClose, at);
  await page.clock.runFor(closed);
  if (closed === firstClose) await committed(page, 'first', false);
  await between(page);
  await page.clock.runFor(at - closed);
}

/** Asserts the second card opens at once on a hover: the group is warm. */
async function expectWarmOpen(page) {
  await pointerTo(page, '#second-link');
  assert.ok((await changes(page)).includes('second true'), `the second preview opens at once (${await changes(page)})`);
}

/** Asserts the second card waits out its full open delay after a hover. */
async function expectColdOpen(page) {
  await pointerTo(page, '#second-link');
  assert.ok(!(await changes(page)).includes('second true'), `the second preview does not open at once (${await changes(page)})`);
  await page.clock.runFor(SECOND_DELAY - 1);
  assert.ok(!(await changes(page)).includes('second true'), `the second preview waits its delay (${await changes(page)})`);
  await page.clock.runFor(1);
  assert.ok((await changes(page)).includes('second true'), `the second preview opens after its delay (${await changes(page)})`);
}

for (const engine of browserEngines()) {
  test(`a disabled preview leaves other previews alone and the cooldown counts from the close request in ${engine}`, { timeout: 180_000 }, async (t) => {
    const server = await startServer({
      entries: ['src/overlays.ts'],
      pages: { '/disabled-cooldown.html': () => pageShell({ attributes: 'data-muxui-color-scheme="light"', body: '<div id="root"></div>', entry: '/disabled-cooldown-entry.mjs' }) },
      modules: { '/disabled-cooldown-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      // WebKit on macOS moves keyboard focus between links only with Option+Tab. The same platform rule as
      // reachableStops in pattern-probes.mjs.
      const tabKey = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      // Runs one case on its own page, with the page clock installed and running, and asserts the page logged no errors.
      const withPage = (query, body) => async () => {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          await page.clock.install();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${server.url}/disabled-cooldown.html${query}`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
          await awaitFontsAndFrames(page);
          // A press puts React Aria in pointer modality, where a hover opens a preview.
          await page.mouse.click(1400, 880);
          await body(page);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      };
      // Tabs from the button just before the disabled trigger, so focus reaches it from the keyboard, as focus-visible.
      const tabToDisabled = async (page) => {
        await page.locator('#before').focus();
        await page.keyboard.press(tabKey);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'disabled-link');
      };

      await t.test('hovering a disabled trigger leaves an open preview open', withPage('', async (page) => {
        await openFirst(page);
        await pointerTo(page, '#disabled-link');
        await page.clock.runFor(DISABLED_DELAY * 2);
        assert.deepEqual(await changes(page), ['first true']);
        assert.equal(await page.locator('.first-card').count(), 1, 'the first card stays open');
        assert.equal(await page.locator('.disabled-card').count(), 0, 'the disabled preview does not open');
      }));

      await t.test('focusing a disabled trigger leaves an open preview open', withPage('', async (page) => {
        await openFirst(page);
        await tabToDisabled(page);
        await page.clock.runFor(DISABLED_DELAY * 2);
        assert.deepEqual(await changes(page), ['first true']);
        assert.equal(await page.locator('.first-card').count(), 1, 'the first card stays open');
        assert.equal(await page.locator('.disabled-card').count(), 0, 'the disabled preview does not open');
      }));

      // A disabled trigger, hovered and focused while the group is warm, neither extends the cooldown nor cuts it short.
      const disabledVisits = async (page) => {
        await pointerTo(page, '#disabled-link');
        await page.mouse.move(1400, 880);
        await tabToDisabled(page);
        await page.keyboard.press(tabKey);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'submit-button');
        // A press brings back pointer modality for the hover that follows.
        await page.mouse.click(1400, 880);
      };
      const noDisabledChanges = async (page) => {
        assert.ok(!(await changes(page)).some((change) => /^(disabled|submit) /u.test(change)), `${await changes(page)}`);
      };
      await t.test('after a disabled trigger is hovered and focused, the group is still warm just short of the cooldown',
        withPage('?firstClose=100', async (page) => {
          await closeFirst(page, 100, COOLDOWN - 10, disabledVisits);
          await expectWarmOpen(page);
          await noDisabledChanges(page);
        }));
      await t.test('after a disabled trigger is hovered and focused, the group is cold once the cooldown has run',
        withPage('?firstClose=100', async (page) => {
          await closeFirst(page, 100, COOLDOWN + 50, disabledVisits);
          await expectColdOpen(page);
          await noDisabledChanges(page);
        }));

      // closeDelay shorter and longer than the cooldown: either way the group stays warm until the longer of the two has
      // passed since the close request, and is cold after it, however late the card left.
      for (const firstClose of [350, 1000]) {
        const boundary = Math.max(COOLDOWN, firstClose);
        await t.test(`with a ${firstClose}ms closeDelay, the group is warm just short of ${boundary}ms after the close request`,
          withPage(`?firstClose=${firstClose}`, async (page) => {
            await closeFirst(page, firstClose, boundary - 10);
            await expectWarmOpen(page);
          }));
        await t.test(`with a ${firstClose}ms closeDelay, the group is cold ${boundary + 100}ms after the close request`,
          withPage(`?firstClose=${firstClose}`, async (page) => {
            await closeFirst(page, firstClose, boundary + 100);
            await expectColdOpen(page);
          }));
      }

      // A preview disabled while it waits out its open delay, then left and enabled again before the delay ends: the
      // dropped open never fires, so the group stays cold and the second preview waits its delay.
      const disableMidDelay = (leave) => async (page) => {
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        await leave.start(page);
        await page.clock.runFor(DISABLE_AT);
        await page.evaluate(() => window.setToggleDisabled(true));
        await committed(page, 'toggle disabled', true);
        await leave.end(page);
        await page.evaluate(() => window.setToggleDisabled(false));
        await committed(page, 'toggle disabled', false);
        await page.clock.runFor(TOGGLE_DELAY);
        await page.mouse.click(1400, 880);
        await expectColdOpen(page);
        assert.ok(!(await changes(page)).includes('toggle true'), `${await changes(page)}`);
      };
      await t.test('a preview disabled during its open delay by hover, then enabled, leaves the group cold', withPage('', disableMidDelay({
        start: (page) => pointerTo(page, '#toggle-link'),
        end: (page) => page.mouse.move(1400, 880),
      })));
      await t.test('a preview disabled during its open delay by keyboard focus, then enabled, leaves the group cold', withPage('', disableMidDelay({
        start: async (page) => {
          await page.locator('#submit-button').focus();
          await page.keyboard.press(tabKey);
          assert.equal(await page.evaluate(() => document.activeElement?.id), 'toggle-link');
        },
        end: async (page) => {
          await page.keyboard.press(tabKey);
          assert.equal(await page.evaluate(() => document.activeElement?.id), 'after');
        },
      })));

      await t.test('a disabled preview\'s link navigates on click and Enter', withPage('', async (page) => {
        await page.locator('#disabled-link').click();
        assert.equal(await page.evaluate(() => location.hash), '#disabled');
        await page.evaluate(() => history.replaceState(null, '', location.pathname));
        await page.locator('#disabled-link').focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => location.hash === '#disabled');
      }));

      await t.test('a disabled preview\'s submit button submits on click and Enter', withPage('', async (page) => {
        await page.locator('#submit-button').click();
        assert.equal(await page.evaluate(() => window.submits), 1);
        await page.locator('#submit-button').focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => window.submits === 2);
      }));
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
