import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// CommandPalette.Trigger draws Button's keyboard focus ring, never for the first pointer
// click on a fresh page. The default inline CommandPalette.Input draws no field box, and the
// default variant draws the field focus border. Under reduced motion, from the media query or a
// data-muxui-motion scope, the Input and Items have no colour transition. The Backdrop paints no scrim at this desktop width unless asked,
// Popup translucent reaches the popup, and ItemAction replaces ItemMeta on the focused Item.
// The Title starts where the Description does and ends before the Close button. The popup is as wide as its size says.
// Parts outside a Popup keep its row height, icon and key sizes and focus fill. Empty is a polite status. The popup and
// list end above a shortened visual viewport, and --muxui-command-palette-min-height holds the popup's height under it.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
// ?closed keeps the palette closed whatever is clicked, so a pointer click only focuses the Trigger.
// ?scrim and ?translucent set those props; ?variant=default draws the search field's box; ?size sets the Root's size.
// ?bare renders Content straight in the Root, with no Backdrop or Popup to reflect a reduced-motion marker.
// ?empty renders no Items and an Empty in their place; ?quiet renders that Empty mounted with no text.
// ?minheight passes --muxui-command-palette-min-height through the Popup's style.
const params = new URLSearchParams(location.search);
const closed = params.has('closed');
const content = h(CommandPalette.Content, null,
  h(CommandPalette.SearchField, { variant: params.get('variant') ?? undefined }, h(CommandPalette.Input, { id: 'palette-input', placeholder: 'Search commands' })),
  params.has('empty') || params.has('quiet') ? h(React.Fragment, null, h(CommandPalette.ListBox, null), h(CommandPalette.Empty, null, params.has('quiet') ? null : 'No matching commands')) : h(CommandPalette.ListBox, null,
    h(CommandPalette.Item, { id: 'alpha', title: 'Alpha' }),
    h(CommandPalette.Item, { id: 'beta', textValue: 'Beta' },
      h(CommandPalette.ItemIcon, null),
      h(CommandPalette.ItemContent, null, h(CommandPalette.ItemTitle, null, 'Beta')),
      h(CommandPalette.ItemMeta, null, 'beta.example'),
      h(CommandPalette.ItemAction, null, 'Switch to tab'))));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h('button', { id: 'before', tabIndex: 0 }, 'Before'),
  h(CommandPalette.Root, { size: params.get('size') ?? undefined, ...(closed ? { open: false, onOpenChange: () => {} } : null) },
    // WebKit on macOS skips plain buttons in sequential navigation; an explicit tabindex keeps them focusable.
    h(CommandPalette.Trigger, { id: 'palette-trigger', tabIndex: 0 }, 'Commands'),
    params.has('bare') ? content : h(CommandPalette.Backdrop, { scrim: params.has('scrim') || undefined }, h(CommandPalette.Popup, { translucent: params.has('translucent'), style: params.has('minheight') ? { '--muxui-command-palette-min-height': params.get('minheight') } : undefined },
      h(CommandPalette.Title, null, 'Commands'),
      h(CommandPalette.Description, null, 'Choose an action'),
      h(CommandPalette.Close, { id: 'palette-close' }),
      content))),
  h(Button, { id: 'reference-button', tabIndex: 0 }, 'Reference')));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/command-palette-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`CommandPalette Trigger and Input show keyboard focus in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/button.ts', 'src/supplemental/command-palette.ts'],
      pages: { '/command-palette.html': page },
      modules: { '/command-palette-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/command-palette.html`, { waitUntil: 'load' });
      const trigger = tab.locator('#palette-trigger');
      // A Button's ring fades in, so read it once its transitions have finished.
      const shadow = (locator) => locator.evaluate(async (node) => {
        await Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
        return getComputedStyle(node).boxShadow;
      });
      await trigger.waitFor();
      await awaitFontsAndFrames(tab);

      await t.test('the Trigger draws the same ring as a Button, from keyboard focus only', async () => {
        await tab.locator('#before').focus();
        assert.equal(await shadow(trigger), 'none', 'a resting Trigger draws no ring');
        await tab.keyboard.press('Tab');
        assert.ok(await trigger.evaluate((node) => node === document.activeElement), 'Tab reaches the Trigger');
        const ring = await shadow(trigger);
        assert.notEqual(ring, 'none', 'keyboard focus draws a ring');
        await tab.keyboard.press('Tab');
        assert.equal(await shadow(tab.locator('#reference-button')), ring, 'the ring is the Button ring');

        // The mouse press focuses the Trigger before it activates on release.
        await tab.locator('#before').focus();
        const box = await trigger.boundingBox();
        await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await tab.mouse.down();
        try {
          assert.ok(await trigger.evaluate((node) => node === document.activeElement), 'a press focuses the Trigger');
          assert.equal(await shadow(trigger), 'none', 'pointer focus draws no ring');
        } finally {
          await tab.mouse.up();
        }
      });

      // Reads the input's outline, its background and the field focus border the popup scopes.
      const readInput = (input) => input.evaluate((node) => {
        const probe = document.createElement('span');
        probe.style.outlineColor = 'var(--muxui-field-focus-border)';
        node.parentElement.append(probe);
        const focusBorder = getComputedStyle(probe).outlineColor;
        probe.remove();
        const style = getComputedStyle(node);
        return { focused: node === document.activeElement, outline: style.outlineColor, background: style.backgroundColor, focusBorder };
      });
      const transparent = 'rgba(0, 0, 0, 0)';

      await t.test('the inline Input draws no field box, resting or focused', async () => {
        // Releasing the press above opened the palette; open it here if it is not.
        const input = tab.locator('#palette-input');
        if (await input.count() === 0) await trigger.click();
        await input.waitFor();
        await input.focus();
        const focused = await readInput(input);
        assert.equal(focused.focused, true);
        assert.deepEqual([focused.outline, focused.background], [transparent, transparent], 'a focused inline Input draws no box');
        await tab.locator('#palette-close').focus();
        const resting = await readInput(input);
        assert.deepEqual([resting.outline, resting.background], [transparent, transparent], 'a resting inline Input draws no box');
      });

      await t.test('the Title lines up with the Description and ends before the Close button', async () => {
        const edges = await tab.evaluate(() => {
          const box = (selector) => { const { left, right } = document.querySelector(selector).getBoundingClientRect(); return { left, right }; };
          return { title: box('.muxui-command-palette__title'), description: box('.muxui-command-palette__description'), close: box('#palette-close') };
        });
        assert.ok(Math.abs(edges.title.left - edges.description.left) < 0.5, `the Title starts at ${edges.title.left}, the Description at ${edges.description.left}`);
        assert.ok(edges.title.right <= edges.close.left, `the Title ends at ${edges.title.right}, past the Close button at ${edges.close.left}`);
      });

      await t.test('the default-variant Input draws the field border and its focus border', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
        await page.goto(`${url}/command-palette.html?variant=default`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        const input = page.locator('#palette-input');
        await input.waitFor();
        await awaitFontsAndFrames(page);
        await input.focus();
        const focused = await readInput(input);
        assert.equal(focused.outline, focused.focusBorder, 'a focused Input draws the field focus border');
        await page.locator('#palette-close').focus();
        const resting = await readInput(input);
        assert.notEqual(resting.outline, transparent, 'a resting Input keeps the field border');
        assert.notEqual(resting.outline, focused.outline);
        await page.close();
      });

      // The search icon's box, the input's box (the field box in the default variant), where its text starts, and the row's
      // content box.
      const readSearchRow = (page) => page.evaluate(() => {
        const field = document.querySelector('.muxui-command-palette__search-field');
        const input = document.querySelector('#palette-input');
        const icon = document.querySelector('.muxui-command-palette__search-icon').getBoundingClientRect();
        const box = input.getBoundingClientRect();
        const row = field.getBoundingClientRect();
        const rowStyle = getComputedStyle(field);
        return {
          icon: { left: icon.left, right: icon.right, top: icon.top, bottom: icon.bottom },
          box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
          textStart: box.left + Number.parseFloat(getComputedStyle(input).paddingLeft),
          rowStart: row.left + Number.parseFloat(rowStyle.paddingLeft),
          rowEnd: row.right - Number.parseFloat(rowStyle.paddingRight),
        };
      });
      const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.5, `${message}: ${actual}, not ${expected}`);

      await t.test('the default variant holds the search icon inside its field box, and the inline variant keeps it before the input', async () => {
        // Reduced motion opens the popup at its full scale at once, so the measures are its resting geometry.
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        await page.goto(`${url}/command-palette.html?variant=default`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        await page.locator('#palette-input').waitFor();
        await awaitFontsAndFrames(page);
        const boxed = await readSearchRow(page);
        await page.goto(`${url}/command-palette.html`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        await page.locator('#palette-input').waitFor();
        await awaitFontsAndFrames(page);
        const inline = await readSearchRow(page);
        await page.close();
        const { icon, box } = boxed;
        assert.ok(icon.left >= box.left && icon.right <= box.right && icon.top >= box.top && icon.bottom <= box.bottom, `the icon ${JSON.stringify(icon)} lies inside the field box ${JSON.stringify(box)}`);
        near(box.left, boxed.rowStart, 'the field box starts at the row\'s content edge');
        near(box.right, boxed.rowEnd, 'the field box ends at the row\'s content edge');
        near(icon.left - box.left, 16, 'the icon sits a medium inset inside the box');
        near(boxed.textStart - icon.right, 8, 'the text starts 8 px after the icon');
        near(inline.icon.left, inline.rowStart, 'the inline icon starts at the row\'s content edge');
        near(inline.box.left - inline.icon.right, 4, 'the inline input follows the icon by the control gap');
        near(inline.textStart - inline.icon.right, 8, 'the inline text starts 8 px after the icon');
      });

      // Every listed transition duration, as seconds, for the Input and the first Item.
      const readDurations = (page) => page.evaluate(() => Object.fromEntries(['#palette-input', '.muxui-command-palette__item'].map((selector) => [
        selector, getComputedStyle(document.querySelector(selector)).transitionDuration.split(',').map((value) => Number.parseFloat(value)),
      ])));
      const openPalette = async (page, { bare = false, setup } = {}) => {
        await page.goto(`${url}/command-palette.html${bare ? '?bare' : ''}`, { waitUntil: 'load' });
        if (setup) await page.evaluate(setup);
        if (!bare) await page.locator('#palette-trigger').click();
        await page.locator('#palette-input').waitFor();
        await awaitFontsAndFrames(page);
        return readDurations(page);
      };
      const moving = (durations) => Object.values(durations).every((list) => list.some((value) => value > 0));
      const still = (durations) => Object.values(durations).every((list) => list.every((value) => value === 0));

      await t.test('the Input and Items change colour at once under reduced motion', async () => {
        const full = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'no-preference' });
        const animated = await openPalette(full);
        assert.ok(moving(animated), `with full motion the Input and Item transition: ${JSON.stringify(animated)}`);
        const scoped = await openPalette(full, { bare: true, setup: () => { document.documentElement.dataset.muxuiMotion = 'reduced'; } });
        assert.ok(still(scoped), `a reduced data-muxui-motion scope stops them: ${JSON.stringify(scoped)}`);
        await full.close();
        const reduced = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        for (const bare of [false, true]) {
          const system = await openPalette(reduced, { bare });
          assert.ok(still(system), `prefers-reduced-motion stops them ${bare ? 'without' : 'inside'} the overlay: ${JSON.stringify(system)}`);
        }
        await reduced.close();
      });

      await t.test('parts outside a Popup keep the palette row height, icon box, key cap and focus fill', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        const read = async (bare) => {
          await openPalette(page, { bare });
          await page.locator('#palette-input').focus();
          await page.keyboard.press('ArrowDown');
          await page.waitForFunction(() => document.querySelector('.muxui-command-palette__item')?.hasAttribute('data-muxui-state-focused'));
          return page.evaluate(() => {
            const style = (selector) => getComputedStyle(document.querySelector(selector));
            return {
              row: style('.muxui-command-palette__item').height,
              icon: style('.muxui-command-palette__item-icon').width,
              key: style('.muxui-command-palette__item-action-key').width,
              focus: style('.muxui-command-palette__item').backgroundColor,
            };
          });
        };
        const inPopup = await read(false);
        const bare = await read(true);
        await page.close();
        assert.equal(inPopup.row, '40px', 'a palette row is 40 px');
        assert.deepEqual(bare, inPopup, 'parts outside a Popup read the popup values');
      });

      await t.test('Empty is a polite status, so its text is announced', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
        await page.goto(`${url}/command-palette.html?empty`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        const empty = page.locator('.muxui-command-palette__empty');
        await empty.waitFor();
        assert.deepEqual(await empty.evaluate((node) => ['role', 'aria-live', 'aria-atomic'].map((name) => node.getAttribute(name))), ['status', 'polite', 'true']);
        assert.equal(await page.getByRole('status').filter({ hasText: 'No matching commands' }).count(), 1, 'Empty is exposed as a status');
        await page.close();
      });

      // Stands in for an on-screen keyboard: a stylesheet rule, which outlasts React Aria's inline value, shortens the
      // visual viewport height the Backdrop carries. Returns the popup's and the list's bottom edges and that height.
      const shortenViewport = (page, shrink) => page.evaluate((by) => {
        const popup = document.querySelector('.muxui-command-palette__popup');
        const { top, height } = popup.getBoundingClientRect();
        const viewport = Math.round(top + height - by + window.innerHeight * 0.04);
        const style = document.createElement('style');
        style.textContent = `.muxui-command-palette__backdrop { --visual-viewport-height: ${viewport}px !important; }`;
        document.head.append(style);
        const list = document.querySelector('.muxui-command-palette__listbox');
        return { viewport, popup: popup.getBoundingClientRect().bottom, list: list.getBoundingClientRect().bottom };
      }, shrink);

      await t.test('the popup and its list end above a shortened visual viewport', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        await openPalette(page);
        const edges = await shortenViewport(page, 40);
        await page.close();
        assert.ok(edges.popup <= edges.viewport, `the popup ends at ${edges.popup}, below the viewport at ${edges.viewport}`);
        assert.ok(edges.list <= edges.popup + 0.5, `the list ends at ${edges.list}, below the popup at ${edges.popup}`);
      });

      await t.test('--muxui-command-palette-min-height holds the popup height, under the visual viewport bound', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        const hold = (value) => page.evaluate((least) => {
          const style = document.createElement('style');
          style.textContent = `.muxui-command-palette__popup { --muxui-command-palette-min-height: ${least}; }`;
          document.head.append(style);
        }, value);
        // The computed height is the held min-height whatever the popup's box-sizing.
        const height = () => page.locator('.muxui-command-palette__popup').evaluate((node) => Number.parseFloat(getComputedStyle(node).height));
        await openPalette(page);
        const unset = await height();
        await hold('400px');
        const results = await height();
        await page.goto(`${url}/command-palette.html?empty`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        await page.locator('.muxui-command-palette__empty').waitFor();
        await hold('400px');
        const empty = await height();
        await openPalette(page);
        await hold('2000px');
        const capped = await page.evaluate(() => {
          const style = document.createElement('style');
          style.textContent = '.muxui-command-palette__backdrop { --visual-viewport-height: 500px !important; }';
          document.head.append(style);
          const popup = document.querySelector('.muxui-command-palette__popup');
          return { bottom: popup.getBoundingClientRect().bottom, height: Number.parseFloat(getComputedStyle(popup).height), bound: 500 - window.innerHeight * 0.16 };
        });
        await page.close();
        assert.ok(unset < 400, `the fixture popup is shorter than the held height: ${unset}`);
        assert.deepEqual([results, empty], [400, 400], 'the popup holds 400 px with two results and with Empty');
        assert.ok(capped.bottom <= 500, `a popup held to 2000 px ends at ${capped.bottom}, below a 500 px visual viewport`);
        assert.ok(Math.abs(capped.height - capped.bound) < 0.5, `a popup held to 2000 px is ${capped.height} px, not the ${capped.bound} px bound`);
      });

      await t.test('--muxui-command-palette-min-height passed through Popup style holds the height, with Items and with Empty', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        const heights = [];
        for (const query of ['?minheight=24rem', '?minheight=24rem&empty']) {
          await page.goto(`${url}/command-palette.html${query}`, { waitUntil: 'load' });
          await page.locator('#palette-trigger').click();
          await page.locator('#palette-input').waitFor();
          heights.push(await page.locator('.muxui-command-palette__popup').evaluate((node) => Number.parseFloat(getComputedStyle(node).height)));
        }
        await page.close();
        assert.deepEqual(heights, [384, 384], 'a 24rem least height from Popup style holds with Items and with Empty');
      });

      await t.test('an Empty kept mounted with no text takes no space and stays a status', async () => {
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        await page.goto(`${url}/command-palette.html?quiet`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        const empty = page.locator('.muxui-command-palette__empty');
        await empty.waitFor({ state: 'attached' });
        const read = await empty.evaluate((node) => ({ height: node.getBoundingClientRect().height, role: node.getAttribute('role'), live: node.getAttribute('aria-live') }));
        await page.close();
        assert.deepEqual(read, { height: 0, role: 'status', live: 'polite' });
      });

      // The popup is portalled out of the Root, so the width each size sets must be on the popup itself.
      await t.test('sm, md and lg popups are 30, 40 and 50 rem wide', async () => {
        const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: 'en-US' });
        const widths = {};
        for (const size of ['sm', 'md', 'lg']) {
          await page.goto(`${url}/command-palette.html?size=${size}`, { waitUntil: 'load' });
          await page.locator('#palette-trigger').click();
          await page.locator('#palette-input').waitFor();
          widths[size] = await page.locator('.muxui-command-palette__popup').evaluate((node) => getComputedStyle(node).width);
        }
        await page.close();
        assert.deepEqual(widths, { sm: '480px', md: '640px', lg: '800px' });
      });

      await t.test('ItemAction shows on the focused Item in place of its ItemMeta, with a decorative key cap', async () => {
        const input = tab.locator('#palette-input');
        await input.focus();
        const read = () => tab.evaluate(() => {
          const beta = document.querySelector('.muxui-command-palette__item:last-child');
          const shown = (selector) => getComputedStyle(beta.querySelector(selector)).display !== 'none';
          const key = beta.querySelector('.muxui-command-palette__item-action-key');
          return {
            focused: beta.hasAttribute('data-muxui-state-focused'), action: shown('.muxui-command-palette__item-action'), meta: shown('.muxui-command-palette__item-meta'),
            keyHidden: key.getAttribute('aria-hidden'), keyBackground: getComputedStyle(key).backgroundColor,
          };
        });
        const resting = await read();
        assert.deepEqual([resting.focused, resting.action, resting.meta], [false, false, true], 'an unfocused Item shows its meta and no action');
        const named = () => tab.getByRole('option', { name: /Switch to tab/u }).count();
        assert.equal(await named(), 0, 'an unfocused Item leaves the action out of its name');
        await tab.keyboard.press('ArrowDown');
        await tab.keyboard.press('ArrowDown');
        await tab.waitForFunction(() => document.querySelector('.muxui-command-palette__item:last-child')?.hasAttribute('data-muxui-state-focused'));
        const focused = await read();
        assert.deepEqual([focused.focused, focused.action, focused.meta, focused.keyHidden], [true, true, false, 'true'], 'the focused Item shows its action and hides its meta');
        assert.equal(await named(), 1, 'the focused Item names its action once');
        const actionBackground = await tab.evaluate(() => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(--muxui-semantic-action-background)';
          document.body.append(probe);
          const value = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return value;
        });
        assert.equal(focused.keyBackground, actionBackground, 'the key cap fills with the action colour');
      });

      await t.test('the Backdrop paints no scrim by default, and scrim and translucent reach the backdrop and popup', async () => {
        const read = (page) => page.evaluate(() => ({
          backdrop: getComputedStyle(document.querySelector('.muxui-command-palette__backdrop')).backgroundColor,
          translucent: document.querySelector('.muxui-command-palette__popup').classList.contains('muxui-command-palette__popup--translucent'),
        }));
        const plain = await read(tab);
        assert.deepEqual(plain, { backdrop: transparent, translucent: false });
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
        await page.goto(`${url}/command-palette.html?scrim&translucent`, { waitUntil: 'load' });
        await page.locator('#palette-trigger').click();
        await page.locator('#palette-input').waitFor();
        // The backdrop fades in; read it once its transition has finished.
        await page.locator('.muxui-command-palette__backdrop').evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
        const styled = await read(page);
        assert.notEqual(styled.backdrop, transparent, 'scrim paints the backdrop');
        assert.equal(styled.translucent, true, 'translucent reaches the popup element');
        // An outside press on the transparent backdrop still dismisses.
        await tab.mouse.click(8, 690);
        await tab.locator('.muxui-command-palette__popup').waitFor({ state: 'detached' });
        await page.close();
      });

      // On a fresh page no element has been focused yet, where a browser's own :focus-visible can match a first pointer click.
      await t.test('the first pointer click on a fresh page draws no ring, and the keyboard then does', async () => {
        const fresh = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
        const freshErrors = [];
        fresh.on('pageerror', (error) => freshErrors.push(error.message));
        await fresh.goto(`${url}/command-palette.html?closed`, { waitUntil: 'load' });
        const freshTrigger = fresh.locator('#palette-trigger');
        await freshTrigger.waitFor();
        await awaitFontsAndFrames(fresh);
        const box = await freshTrigger.boundingBox();
        await fresh.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await fresh.mouse.down();
        await fresh.mouse.up();
        assert.ok(await freshTrigger.evaluate((node) => node === document.activeElement), 'the click focuses the Trigger');
        assert.equal(await fresh.getByRole('dialog').count(), 0, 'the palette stays closed');
        assert.equal(await shadow(freshTrigger), 'none', 'pointer focus draws no ring');

        await fresh.keyboard.press('Tab');
        await fresh.keyboard.press('Shift+Tab');
        assert.ok(await freshTrigger.evaluate((node) => node === document.activeElement), 'the keyboard returns to the Trigger');
        assert.notEqual(await shadow(freshTrigger), 'none', 'keyboard focus then draws the ring');
        assert.deepEqual(freshErrors, []);
        await fresh.close();
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}

// The cancel button Chromium and WebKit add to a search input stays hidden, with or without ClearButton and in either
// variant. Keyboard focus scrolls a row only as far as the list's block padding, never to its edge. ?noclear leaves
// ClearButton out, and ?variant=default draws the field box.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).
const listEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
const clear = !params.has('noclear');
const items = Array.from({ length: 30 }, (_, index) => h(CommandPalette.Item, { key: index, id: \`item-\${index}\`, title: \`Item \${index}\` }));
createRoot(document.getElementById('root')).render(h(CommandPalette.Root, { defaultOpen: true },
  h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, null,
    h(CommandPalette.Title, null, 'Commands'),
    h(CommandPalette.Content, null,
      h(CommandPalette.SearchField, { variant: params.get('variant') ?? undefined }, h(CommandPalette.Input, { id: 'palette-input' }), clear && h(CommandPalette.ClearButton, { id: 'palette-clear' })),
      h(CommandPalette.ListBox, { id: 'palette-list' }, items))))));
`;

const listPage = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/command-palette-list-entry.mjs',
});

for (const engine of browserEngines()) {
  test(`CommandPalette Input draws one clear control and the list keeps its padding in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/command-palette.ts'],
      pages: { '/command-palette-list.html': listPage },
      modules: { '/command-palette-list-entry.mjs': listEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/command-palette-list.html`, { waitUntil: 'load' });
      const input = tab.locator('#palette-input');
      await input.waitFor();
      await awaitFontsAndFrames(tab);

      await t.test('arrow keys, Home and End stop the focused row at the list padding', async () => {
        // The focused row's distance from the list's top and bottom edges, the list's block padding and its scroll
        // offset, once the row holds still for a frame: WebKit scrolls a frame after the focus moves.
        const read = (title) => tab.waitForFunction((expected) => {
          const list = document.getElementById('palette-list');
          const row = list.querySelector('[role="option"][data-muxui-state-focused]');
          if (row?.textContent !== expected) return null;
          const style = getComputedStyle(list);
          const edges = list.getBoundingClientRect();
          const box = row.getBoundingClientRect();
          const read = { title: expected, top: box.top - edges.top, bottom: edges.bottom - box.bottom, scrollTop: list.scrollTop };
          const previous = window.lastRowRead;
          window.lastRowRead = read;
          if (previous?.title !== read.title || previous.top !== read.top || previous.scrollTop !== read.scrollTop) return null;
          return { ...read, paddingTop: parseFloat(style.paddingTop), paddingBottom: parseFloat(style.paddingBottom), scrolls: list.scrollHeight > list.clientHeight };
        }, title, { polling: 'raf' }).then((handle) => handle.jsonValue());
        const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) <= 1, `${message}: ${actual} is not ${expected}`);
        await input.focus();

        await tab.keyboard.press('End');
        const last = await read('Item 29');
        assert.ok(last.scrolls, 'the list scrolls');
        assert.ok(last.paddingBottom > 0 && last.paddingTop > 0, 'the list has block padding');
        near(last.bottom, last.paddingBottom, 'End leaves the bottom padding under the last row');

        await tab.keyboard.press('Home');
        const first = await read('Item 0');
        near(first.top, first.paddingTop, 'Home leaves the top padding over the first row');

        // ArrowDown to the first row past the fold, which scrolls the list and stops at the bottom padding.
        let row;
        for (let index = 1; index < 30 && !(row?.scrollTop > 0); index += 1) {
          await tab.keyboard.press('ArrowDown');
          row = await read(`Item ${index}`);
        }
        assert.ok(row.scrollTop > 0, 'ArrowDown scrolls the list');
        near(row.bottom, row.paddingBottom, 'an arrow key past the fold leaves the bottom padding under the row');
      });

      // Shots of the end of the Input's content box, where the browser draws its cancel button, with a query: as it is,
      // and with the native cancel button forced on and forced off, which differ, so the comparison can see the button.
      // The clip leaves out the leading search icon and the field's border and rounded corners, whose edges can render a
      // shade apart between two shots.
      const cancelShots = async (page, field) => {
        await field.fill('Item');
        const content = await field.evaluate((node) => {
          const style = getComputedStyle(node);
          const box = node.getBoundingClientRect();
          const px = (name) => Number.parseFloat(style[name]);
          return {
            right: box.right - px('borderRightWidth') - px('paddingRight'),
            top: box.top + px('borderTopWidth') + px('paddingTop'),
            bottom: box.bottom - px('borderBottomWidth') - px('paddingBottom'),
          };
        });
        const clip = { x: content.right - 36, y: content.top, width: 36, height: content.bottom - content.top };
        const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
        const pseudo = '.muxui-command-palette__input::-webkit-search-cancel-button';
        const resting = await shot();
        const on = await page.addStyleTag({ content: `${pseudo} { display: block !important; -webkit-appearance: searchfield-cancel-button !important; appearance: auto !important; }` });
        const drawn = await shot();
        await on.evaluate((node) => node.remove());
        const off = await page.addStyleTag({ content: `${pseudo} { display: none !important; -webkit-appearance: none !important; appearance: none !important; }` });
        const hidden = await shot();
        await off.evaluate((node) => node.remove());
        assert.ok(!drawn.equals(hidden), 'the native cancel button changes the Input when it is drawn');
        return { resting, hidden };
      };

      // Firefox draws no native cancel button on a search input, so there is nothing to hide there.
      const cancelSkip = engine === 'firefox' && 'Firefox draws no native cancel button on a search input';

      await t.test('the Input draws no native cancel button beside ClearButton', { skip: cancelSkip }, async () => {
        await tab.locator('#palette-clear').waitFor({ state: 'attached' });
        const { resting, hidden } = await cancelShots(tab, input);
        assert.ok(await tab.locator('#palette-clear').isVisible(), 'ClearButton shows with a query');
        assert.ok(resting.equals(hidden), 'the Input draws no native cancel button');
      });

      await t.test('the Input draws no native cancel button without ClearButton, in either variant', { skip: cancelSkip }, async () => {
        // Reduced motion opens the popup at rest at once, so the clipped shots see no part of its opening.
        const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'reduce' });
        page.on('pageerror', (error) => errors.push(error.message));
        for (const variant of ['inline', 'default']) {
          await page.goto(`${url}/command-palette-list.html?noclear&variant=${variant}`, { waitUntil: 'load' });
          const field = page.locator('#palette-input');
          await field.waitFor();
          await awaitFontsAndFrames(page);
          assert.equal(await page.locator('.muxui-command-palette__clear-button').count(), 0, 'the field has no ClearButton');
          const { resting, hidden } = await cancelShots(page, field);
          assert.ok(resting.equals(hidden), `the ${variant} Input draws no native cancel button`);
        }
        await page.close();
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
