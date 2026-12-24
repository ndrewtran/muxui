import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// On a 390 px phone the CommandPalette popup is a full-width panel from the top of the visible viewport. It ends above a
// shortened visual viewport, as an on-screen keyboard leaves, and follows that viewport as it scrolls down the page.
// Backdrop scrim left unset paints the modal scrim there, scrim={false} keeps it transparent. At a desktop width the
// popup stays the 12vh card and an unset scrim is transparent. On every screen, at every size and in both SearchField
// variants, the input is 16/24 with a 16 px leading search icon, also in a data-muxui-responsive scope.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
// ?scrim=true|false sets the Backdrop's scrim; without it the prop is unset. ?titled adds a Title and a Close. ?size and
// ?variant set the Root's size and the SearchField's variant.
const params = new URLSearchParams(location.search);
const scrim = params.get('scrim');
const rows = Array.from({ length: 20 }, (_, index) => h(CommandPalette.Item, { key: index, id: 'row-' + index, title: 'Command ' + (index + 1) }));
createRoot(document.getElementById('root')).render(
  h(CommandPalette.Root, { defaultOpen: true, size: params.get('size') ?? undefined },
    h(CommandPalette.Backdrop, { scrim: scrim === null ? undefined : scrim === 'true' }, h(CommandPalette.Popup, { 'aria-label': 'Commands' },
      params.has('titled') ? h(CommandPalette.Title, { id: 'palette-title' }, 'Commands') : null,
      params.has('titled') ? h(CommandPalette.Close, { id: 'palette-close' }) : null,
      h(CommandPalette.Content, null,
        h(CommandPalette.SearchField, { variant: params.get('variant') ?? undefined }, h(CommandPalette.Input, { id: 'palette-input', placeholder: 'Search commands' })),
        h(CommandPalette.ListBox, null, rows))))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: '<div id="root"></div>',
  entry: '/command-palette-phone-entry.mjs',
});

// A stand-in for window.visualViewport whose height and scroll the test sets, installed before any page script reads it,
// as the Dialog sheet's viewport test does.
function installViewport() {
  const viewport = new EventTarget();
  let height = null;
  let offsetTop = 0;
  Object.defineProperties(viewport, {
    width: { get: () => document.documentElement.clientWidth },
    height: { get: () => height ?? document.documentElement.clientHeight },
    offsetTop: { get: () => offsetTop },
    offsetLeft: { get: () => 0 },
    pageTop: { get: () => offsetTop },
    pageLeft: { get: () => 0 },
    scale: { get: () => 1 },
  });
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
  window.__muxuiSetViewport = (next) => {
    height = next.height ?? null;
    offsetTop = next.offsetTop ?? 0;
    viewport.dispatchEvent(new Event('resize'));
    viewport.dispatchEvent(new Event('scroll'));
  };
}

function readPalette(page) {
  return page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const icon = document.querySelector('.muxui-command-palette__search-icon');
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--muxui-modal-backdrop-bg)';
    document.body.append(probe);
    const scrimColour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const popup = rect('.muxui-command-palette__popup');
    return {
      popup: { top: popup.top, left: popup.left, width: popup.width, bottom: popup.bottom, cssWidth: getComputedStyle(document.querySelector('.muxui-command-palette__popup')).width },
      list: rect('.muxui-command-palette__listbox').bottom,
      inputFont: getComputedStyle(document.querySelector('#palette-input')).fontSize,
      icon: icon && { width: icon.getBoundingClientRect().width, height: icon.getBoundingClientRect().height, hidden: icon.getAttribute('aria-hidden'), first: icon === icon.parentElement.firstElementChild },
      transform: getComputedStyle(document.querySelector('.muxui-command-palette__popup')).transform,
      backdrop: getComputedStyle(document.querySelector('.muxui-command-palette__backdrop')).backgroundColor,
      scrimColour,
      viewportWidth: document.documentElement.clientWidth,
      viewportHeight: window.innerHeight,
    };
  });
}

for (const engine of browserEngines()) {
  test(`CommandPalette is a top panel on a phone and a card on a desktop in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/command-palette.ts'],
      pages: { '/command-palette-phone.html': page },
      modules: { '/command-palette-phone-entry.mjs': entry },
    });
    let browser;
    const open = async (viewport, query = '', device = {}) => {
      const context = await browser.newContext({ viewport, locale: 'en-US', reducedMotion: 'reduce', ...device });
      await context.addInitScript(installViewport);
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/command-palette-phone.html${query}`, { waitUntil: 'load' });
      await tab.locator('#palette-input').waitFor();
      await awaitFontsAndFrames(tab);
      return { tab, errors, done: async () => { await context.close(); assert.deepEqual(errors, []); } };
    };
    const phone = { width: 390, height: 844 };
    try {
      browser = await launchBrowser(engine);

      await t.test('on a phone the popup spans the width from the top, with a 16 px input and icon and the scrim', async () => {
        const { tab, done } = await open(phone);
        const read = await readPalette(tab);
        await done();
        assert.deepEqual([read.popup.top, read.popup.left, read.popup.width], [0, 0, read.viewportWidth], 'a full-width panel from the top edge');
        assert.ok(read.transform === 'none' || read.transform === 'matrix(1, 0, 0, 1, 0, 0)', `the panel rests unscaled: ${read.transform}`);
        assert.equal(read.inputFont, '16px');
        assert.deepEqual(read.icon, { width: 16, height: 16, hidden: 'true', first: true }, 'a decorative 16 px icon leads the field');
        assert.notEqual(read.scrimColour, 'rgba(0, 0, 0, 0)');
        assert.equal(read.backdrop, read.scrimColour, 'an unset scrim paints the modal scrim on a phone');
      });

      await t.test('on a phone scrim={false} keeps the backdrop transparent and scrim={true} paints it', async () => {
        for (const [query, expected] of [['?scrim=false', 'transparent'], ['?scrim=true', 'scrim']]) {
          const { tab, done } = await open(phone, query);
          const read = await readPalette(tab);
          await done();
          assert.equal(read.backdrop, expected === 'scrim' ? read.scrimColour : 'rgba(0, 0, 0, 0)', query);
        }
      });

      await t.test('on a phone the panel ends above a shortened visual viewport and follows it down the page', async () => {
        const { tab, done } = await open(phone);
        // A 400 px visible viewport, as an on-screen keyboard leaves, then the same viewport scrolled 120 px down the page.
        const settle = (check) => tab.waitForFunction(check, null, { timeout: 3_000 }).catch(() => {});
        await tab.evaluate(() => window.__muxuiSetViewport({ height: 400 }));
        await settle(() => document.querySelector('.muxui-command-palette__popup').getBoundingClientRect().bottom <= 400);
        const short = await readPalette(tab);
        await tab.evaluate(() => window.__muxuiSetViewport({ height: 400, offsetTop: 120 }));
        await settle(() => document.querySelector('.muxui-command-palette__popup').getBoundingClientRect().top === 120);
        const scrolled = await readPalette(tab);
        await done();
        assert.ok(short.popup.bottom <= 400 - 16, `the panel ends at ${short.popup.bottom}, inside a 400 px visual viewport with a gap below`);
        assert.ok(short.list <= short.popup.bottom + 0.5, `the list ends at ${short.list}, inside the panel ending at ${short.popup.bottom}`);
        assert.equal(scrolled.popup.top, 120, 'the panel follows the visible viewport down the page');
        assert.ok(scrolled.popup.bottom <= 520 - 16, `the scrolled panel ends at ${scrolled.popup.bottom}, inside the visible viewport`);
      });

      // The popup's top, its top border, and the Title's and Close's boxes.
      const readHeader = (tab) => tab.evaluate(() => {
        const box = (selector) => { const { top, bottom, left, right } = document.querySelector(selector).getBoundingClientRect(); return { top, bottom, left, right }; };
        const popup = document.querySelector('.muxui-command-palette__popup');
        return { popup: box('.muxui-command-palette__popup'), border: Number.parseFloat(getComputedStyle(popup).borderTopWidth), title: box('#palette-title'), close: box('#palette-close'), closeTop: Number.parseFloat(getComputedStyle(document.querySelector('#palette-close')).top) };
      });

      await t.test('on a phone Close sits below the top safe area with the Title, and on a desktop it keeps its place', async () => {
        const { tab, done } = await open(phone, '?titled');
        // Desktop Chromium reports no safe area, so a 47 px status bar is stubbed as the padding env(safe-area-inset-top) gives.
        await tab.addStyleTag({ content: '.muxui-command-palette__popup { padding-top: 47px !important; }' });
        const panel = await readHeader(tab);
        await done();
        const desk = await open({ width: 1280, height: 800 }, '?titled');
        const card = await readHeader(desk.tab);
        await desk.done();
        const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.5, `${message}: ${actual}, not ${expected}`);
        assert.ok(panel.close.top >= panel.popup.top + 47, `Close starts at ${panel.close.top}, under the 47 px status bar`);
        near(panel.close.top, panel.popup.top + 47 + panel.closeTop, 'Close sits its inset below the safe area');
        near(panel.close.bottom, panel.title.bottom, 'on a phone Close lines up with the Title');
        near(card.close.top, card.popup.top + card.border + card.closeTop, 'on a desktop Close keeps its inset inside the border');
        near(card.close.bottom, card.title.bottom, 'on a desktop Close lines up with the Title');
      });

      // Firefox takes no isMobile; a touch context there reports a coarse pointer from hasTouch alone.
      const touch = engine === 'firefox' ? { hasTouch: true } : { isMobile: true, hasTouch: true };
      for (const [name, viewport, device, coarse] of [
        ['a desktop', { width: 1280, height: 800 }, {}, false],
        // A responsive scope's fluid Text/M is under 16/24 here, between the phone query and its full size.
        ['a narrow window', { width: 640, height: 800 }, {}, false],
        ['a phone', phone, touch, true],
        ['a tablet', { width: 900, height: 900 }, touch, true],
      ]) {
        await t.test(`on ${name} the input is 16/24 with a 16 px icon in both variants at every size, also in a responsive scope`, async () => {
          // Each size's input height, which the text never stretches.
          for (const [size, height] of [['sm', 32], ['md', 36], ['lg', 40]]) {
            for (const variant of ['inline', 'default']) {
              const { tab, done } = await open(viewport, `?size=${size}&variant=${variant}`, device);
              const read = () => tab.evaluate(() => {
                const input = document.querySelector('#palette-input');
                const icon = document.querySelector('.muxui-command-palette__search-icon').getBoundingClientRect();
                const { fontSize, lineHeight } = getComputedStyle(input);
                // WebKit on Linux reports 31.99999 for 32.
                const px = (value) => Math.round(value * 100) / 100;
                return { text: `${fontSize}/${lineHeight}`, icon: [icon.width, icon.height].map(px), height: px(input.getBoundingClientRect().height) };
              });
              assert.equal(await tab.evaluate(() => matchMedia('(pointer: coarse)').matches), coarse);
              const fixed = await read();
              const fluid = await tab.evaluate(() => {
                document.documentElement.setAttribute('data-muxui-responsive', '');
                const probe = document.body.appendChild(document.createElement('span'));
                probe.style.fontSize = 'var(--muxui-semantic-typography-text-m-font-size)';
                return Number.parseFloat(getComputedStyle(probe).fontSize);
              });
              if (viewport.width < 800) assert.ok(fluid < 16, `the responsive Text/M is ${fluid} px, so the floor is what holds`);
              const responsive = await read();
              await done();
              const expected = { text: '16px/24px', icon: [16, 16], height };
              assert.deepEqual({ fixed, responsive }, { fixed: expected, responsive: expected }, `${size} ${variant}`);
            }
          }
        });
      }

      await t.test('at a desktop width the popup stays a 12vh card with an unset scrim transparent', async () => {
        const { tab, done } = await open({ width: 1280, height: 800 });
        const read = await readPalette(tab);
        await done();
        assert.equal(Math.round(read.popup.top), Math.round(read.viewportHeight * 0.12), 'the card sits 12vh down');
        assert.equal(read.popup.cssWidth, '640px', 'the card is 40rem wide');
        assert.equal(read.backdrop, 'rgba(0, 0, 0, 0)', 'an unset scrim stays transparent at a desktop width');
      });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
