import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// The filled rails (pill, segment and overflow), in Tabs and TabNav. A vertical filled rail draws no end border on its
// list, as its horizontal rail draws none, while a vertical underline list keeps the 2px border its mark sits on. A
// selected label paints once: where the selected shape covers a tab's own label, the label is cut away and only the
// foreground copy shows, so its text is not doubled at rest, in either direction or orientation, after a slide or a
// resize, and a disabled selected tab fades once, as an unselected disabled tab does. While the shape slides, the newly
// selected label shows both as the copy inside the shape and as the label itself outside it. Forced colours hide the
// copy and keep the whole label, as a text selection over it does. The copy follows its label: new text, a disabled
// state, an attribute inside it (a Badge's variant), and its type under inherited font features. A keyboard-focused
// unselected filled tab keeps its variant's corners.

const filled = ['pill', 'segment', 'overflow'];
const STATE_DURATIONS = ['--muxui-semantic-motion-state-duration', '--muxui-semantic-motion-state-transition-duration', '--muxui-semantic-motion-state-transition-spring-visual-duration'];

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';
import { TabNav } from '/src/supplemental/tab-nav.ts';
import { Badge } from '/src/supplemental/badge.ts';

const h = React.createElement;
const items = ['Overview', 'Activity', 'Settings'].map((label) => ({ id: label.toLowerCase(), label, panel: h('p', null, label) }));
const links = items.map(({ id, label }) => ({ id, label, href: '#' + id }));
const row = (id, element, dir) => h('div', { key: id, id, className: 'row', dir }, element);
const many = Array.from({ length: 30 }, (_, index) => ({ id: 't' + index, label: 'Tab number ' + index, panel: h('p', null, 'Panel ' + index) }));
function BadgeTabs() {
  const [variant, setVariant] = React.useState(undefined);
  window.__setBadgeVariant = setVariant;
  const badged = items.map((item, index) => (index === 0 ? { ...item, textValue: item.label, label: h(React.Fragment, null, item.label + ' ', h(Badge, { variant }, '3')) } : item));
  return h(Tabs, { 'aria-label': 'pill badge', items: badged, defaultValue: 'overview', variant: 'pill' });
}
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  ['underline', ...${JSON.stringify(filled)}].flatMap((variant) => ['horizontal', 'vertical'].flatMap((orientation) => [
    row('tabs-' + variant + '-' + orientation, h(Tabs, { 'aria-label': variant + ' ' + orientation, items, defaultValue: 'overview', variant, orientation })),
    row('nav-' + variant + '-' + orientation, h(TabNav, { 'aria-label': variant + ' ' + orientation + ' links', items: links, value: 'overview', variant, orientation })),
  ])),
  ${JSON.stringify(filled)}.map((variant) => row('disabled-' + variant, h(Tabs, { 'aria-label': variant + ' disabled', items, defaultValue: 'activity', variant, disabled: true }))),
  ['underline', ...${JSON.stringify(filled)}].map((variant) => row('manual-' + variant, h(Tabs, { 'aria-label': variant + ' manual', items, defaultValue: 'overview', variant, keyboardActivation: 'manual' }))),
  row('rtl-pill', h(Tabs, { 'aria-label': 'pill rtl', items, defaultValue: 'activity', variant: 'pill' }), 'rtl'),
  row('fixed-pill', h(Tabs, { 'aria-label': 'pill fixed', items, defaultValue: 'overview', variant: 'pill' })),
  row('badge-pill', h(BadgeTabs)),
  row('tnum-pill', h(Tabs, { 'aria-label': 'pill tnum', items, defaultValue: 'overview', variant: 'pill' })),
  row('long-overflow', h(Tabs, { 'aria-label': 'overflow long', items: many, defaultValue: 't29', variant: 'overflow' }))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    .row { margin-block-end: 16px; }
    .row .muxui-tabs__panels { display: none; }
    #fixed-pill .muxui-tabs__tab { inline-size: 128px; }
    #tnum-pill { font-feature-settings: "tnum"; }
    #long-overflow { inline-size: 500px; }
    .hide-own .muxui-tabs__tab .muxui-tabs__tab-label, .hide-copy .muxui-tabs__motion-label { visibility: hidden; }
  </style>`,
  bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/tabs-rail-label-entry.mjs',
});

const rows = [...['underline', ...filled].flatMap((variant) => ['horizontal', 'vertical'].flatMap((orientation) => [`tabs-${variant}-${orientation}`, `nav-${variant}-${orientation}`])), ...filled.map((variant) => `disabled-${variant}`), ...['underline', ...filled].map((variant) => `manual-${variant}`), 'rtl-pill', 'fixed-pill', 'badge-pill', 'tnum-pill', 'long-overflow'];
const selected = (id) => `#${id} :is([role="tab"][aria-selected="true"], [aria-current="page"])`;

/**
 * Screenshots the label of `selector`, in its own box or the `part` of it given in the label's coordinates, each way
 * `ways` names: `painted`, `copyHidden` (the foreground copies hidden), `ownHidden` (the tabs' own labels hidden) and
 * `bothHidden`. Only the page scrolls to bring it into view, so an overflow row keeps its scroll.
 */
async function labelShots(tab, selector, ways, part) {
  const box = await tab.locator(`${selector} .muxui-tabs__tab-label`).evaluate((node, region) => {
    const before = node.getBoundingClientRect();
    if (before.top < 0 || before.bottom > window.innerHeight) window.scrollBy(0, before.top - (window.innerHeight / 2));
    const rect = node.getBoundingClientRect();
    if (region) {
      const [x, y] = [Math.ceil(rect.left + region.left), Math.ceil(rect.top + region.top)];
      return { x, y, width: Math.floor(rect.left + region.left + region.width) - x, height: Math.floor(rect.top + region.top + region.height) - y };
    }
    const [x, y] = [Math.floor(rect.left), Math.floor(rect.top)];
    return { x, y, width: Math.ceil(rect.right) - x, height: Math.ceil(rect.bottom) - y };
  }, part ?? null);
  const classes = { painted: '', copyHidden: 'hide-copy', ownHidden: 'hide-own', bothHidden: 'hide-copy hide-own' };
  const shots = {};
  for (const way of ways) {
    await tab.evaluate((names) => { document.body.className = names; }, classes[way]);
    await awaitFontsAndFrames(tab);
    shots[way] = (await tab.screenshot({ clip: box, animations: 'disabled', scale: 'css' })).toString('base64');
  }
  await tab.evaluate(() => { document.body.className = ''; });
  return shots;
}

/**
 * How many pixels of two shots differ by more than antialiasing does: text drawn in one and not the other. Toggling a
 * label can shift a shape's edge pixels by a few levels, which this does not count.
 */
const inkBetween = (tab, a, b) => tab.evaluate(async (shots) => {
  const read = async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  };
  const [x, y] = await Promise.all(shots.map(read));
  let count = 0;
  for (let index = 0; index < x.length; index += 4) {
    if (Math.max(...[0, 1, 2].map((channel) => Math.abs(x[index + channel] - y[index + channel]))) > 48) count += 1;
  }
  return count;
}, [a, b]);

/** The selected label paints once: its own label draws nothing under the shape, and the foreground copy draws the text. */
const assertPaintedOnce = async (tab, id, where) => {
  const shots = await labelShots(tab, selected(id), ['painted', 'copyHidden', 'bothHidden']);
  const own = await inkBetween(tab, shots.copyHidden, shots.bothHidden);
  assert.equal(own, 0, `${where}: the selected tab's own label paints ${own} pixels under the shape`);
  assert.ok(await inkBetween(tab, shots.painted, shots.bothHidden) > 0, `${where}: the foreground copy paints no selected text`);
};

/** Waits until the shape rests on the selected tab of row `id`. */
const settled = (tab, id) => tab.waitForFunction((selector) => {
  const node = document.querySelector(selector);
  const motion = node.closest('.muxui-tabs__motion');
  const indicator = motion.querySelector('.muxui-tabs__motion-underline');
  const [a, b] = [indicator, node].map((element) => element.getBoundingClientRect());
  return ['left', 'top', 'width', 'height'].every((side) => Math.abs(a[side] - b[side]) < 0.5);
}, selected(id));

for (const engine of browserEngines()) {
  test(`a filled Tabs or TabNav rail has no vertical end border and paints its selected label once in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs', 'src/supplemental/tab-nav.ts'],
      pages: { '/tabs-rail-label.html': page },
      modules: { '/tabs-rail-label-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 900, height: 1800 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/tabs-rail-label.html`, { waitUntil: 'load' });
      await tab.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, rows.length);
      await awaitFontsAndFrames(tab);
      await tab.mouse.move(0, 0);

      await t.test('only a vertical underline list draws an end border', async () => {
        const widths = await tab.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, getComputedStyle(document.querySelector(`#${id} .muxui-tabs__list`)).borderInlineEndWidth])),
          ['tabs', 'nav'].flatMap((kind) => ['underline', ...['pill', 'segment', 'overflow']].map((variant) => `${kind}-${variant}-vertical`)));
        assert.deepEqual(widths, {
          'tabs-underline-vertical': '2px', 'tabs-pill-vertical': '0px', 'tabs-segment-vertical': '0px', 'tabs-overflow-vertical': '0px',
          'nav-underline-vertical': '2px', 'nav-pill-vertical': '0px', 'nav-segment-vertical': '0px', 'nav-overflow-vertical': '0px',
        });
      });

      await t.test('a keyboard-focused unselected tab keeps its variant\'s corners', async () => {
        const radii = {};
        for (const variant of ['underline', ...filled]) {
          await tab.locator(`#manual-${variant} [role="tab"][aria-selected="true"]`).focus();
          await tab.keyboard.press('ArrowRight');
          radii[variant] = await tab.evaluate((id) => {
            const focused = document.activeElement;
            const probe = document.getElementById(id).appendChild(document.createElement('span'));
            probe.style.borderRadius = 'var(--muxui-semantic-shape-option-radius)';
            const option = getComputedStyle(probe).borderTopLeftRadius;
            probe.remove();
            const rest = getComputedStyle(focused.nextElementSibling ?? focused.previousElementSibling).borderTopLeftRadius;
            return {
              focused: focused.matches(':focus-visible:not([aria-selected="true"])') ? getComputedStyle(focused).borderTopLeftRadius : 'not focus-visible',
              rest: focused.closest('.muxui-tabs__motion').dataset.muxuiTabsVariant === 'underline' ? option : rest,
            };
          }, `manual-${variant}`);
        }
        await tab.keyboard.press('Escape');
        await tab.evaluate(() => document.activeElement?.blur());
        // Each ArrowRight queues React Aria's scroll of the focused tab into view for the next frame. Let it land, or it
        // scrolls the page between a later label shot's measure and its screenshot.
        await awaitFontsAndFrames(tab);
        assert.deepEqual(Object.fromEntries(Object.entries(radii).map(([variant, { focused }]) => [variant, focused])),
          Object.fromEntries(Object.entries(radii).map(([variant, { rest }]) => [variant, rest])));
        assert.deepEqual([radii.segment.focused, radii.pill.focused, radii.overflow.focused], ['4px', '9999px', '9999px']);
      });

      await t.test('a selected filled label paints once at rest', async () => {
        for (const id of [...filled.flatMap((variant) => ['horizontal', 'vertical'].flatMap((orientation) => [`tabs-${variant}-${orientation}`, `nav-${variant}-${orientation}`])), 'rtl-pill']) {
          await assertPaintedOnce(tab, id, id);
        }
      });

      await t.test('a disabled selected tab fades once, as an unselected disabled tab', async () => {
        for (const variant of filled) {
          const id = `disabled-${variant}`;
          await assertPaintedOnce(tab, id, id);
          // The opacity every layer over the text multiplies in, from the label up to the page.
          const fades = await tab.evaluate((rowId) => {
            const root = document.getElementById(rowId);
            const fade = (node) => {
              let value = 1;
              for (let element = node; element; element = element.parentElement) value *= Number(getComputedStyle(element).opacity);
              return value;
            };
            const tabs = [...root.querySelectorAll('[role="tab"]')];
            const index = tabs.findIndex((node) => node.getAttribute('aria-selected') === 'true');
            const copies = root.querySelectorAll('.muxui-tabs__motion-label');
            return { copy: fade(copies[index]), unselected: fade(tabs[(index + 1) % tabs.length].querySelector('.muxui-tabs__tab-label')) };
          }, id);
          assert.ok(Math.abs(fades.copy - 0.45) < 0.001, `${id}: the selected copy fades to ${fades.copy}`);
          assert.ok(Math.abs(fades.unselected - 0.45) < 0.001, `${id}: an unselected disabled label fades to ${fades.unselected}`);
        }
      });

      await t.test('while the shape slides, the newly selected label shows only as the copy inside it and as itself outside it', async () => {
        await tab.evaluate((properties) => { for (const property of properties) document.documentElement.style.setProperty(property, '600ms'); }, STATE_DURATIONS);
        // Each row and the tab to select: the one at the other end, or in a long overflow row scrolled to its end, one
        // two tabs back.
        for (const [id, index] of [['tabs-pill-horizontal', null], ['tabs-segment-vertical', null], ['rtl-pill', null], ['long-overflow', 27]]) {
          // Selects the tab and holds the slide part way: Motion reads performance.now(), so the page's clock is held from
          // before the click and moved on a fixed step, however slow the machine is. Returns the part of the new label the
          // shape covers, set in 3px across and 1px down and clear of the shape's rounded ends, in the label's coordinates.
          const next = await tab.evaluate(async ([rowId, wanted]) => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const real = () => Performance.prototype.now.call(performance);
            const clock = (window.__tabsClock ??= { held: null, offset: 0 });
            performance.now = () => clock.held ?? real() - clock.offset;
            clock.held = performance.now();
            const tabs = [...document.querySelectorAll(`#${rowId} [role="tab"]`)];
            const target = tabs[wanted ?? (tabs[0].getAttribute('aria-selected') === 'true' ? tabs.length - 1 : 0)];
            target.click();
            await frame();
            await frame();
            const indicator = document.querySelector(`#${rowId} .muxui-tabs__motion-underline`);
            const radius = Number.parseFloat(getComputedStyle(indicator).borderTopLeftRadius);
            const labelNode = target.querySelector('.muxui-tabs__tab-label');
            for (let step = 0; step < 150; step += 1) {
              clock.held += 4;
              await frame();
              const shape = indicator.getBoundingClientRect();
              const label = labelNode.getBoundingClientRect();
              const covered = Math.max(0, Math.min(shape.right, label.right) - Math.max(shape.left, label.left))
                * Math.max(0, Math.min(shape.bottom, label.bottom) - Math.max(shape.top, label.top));
              const share = covered / (label.width * label.height);
              if (share > 0.35 && share < 0.65) {
                const r = Math.min(radius, shape.width / 2, shape.height / 2);
                // How far a rounded end bends in at `gap` from the shape's edge along the other axis.
                const bend = (gap) => (gap >= r ? 0 : r - Math.sqrt((r * r) - ((r - Math.max(0, gap)) ** 2)));
                let [x0, x1, y0, y1] = [Math.max(shape.left, label.left) + 3, Math.min(shape.right, label.right) - 3, Math.max(shape.top, label.top) + 1, Math.min(shape.bottom, label.bottom) - 1];
                const across = Math.max(bend(y0 - shape.top), bend(shape.bottom - y1));
                x0 = Math.max(x0, shape.left + across);
                x1 = Math.min(x1, shape.right - across);
                const down = Math.max(bend(x0 - shape.left), bend(shape.right - x1));
                y0 = Math.max(y0, shape.top + down);
                y1 = Math.min(y1, shape.bottom - down);
                return {
                  index: tabs.indexOf(target),
                  selected: target.getAttribute('aria-selected'),
                  part: x1 - x0 > 4 && y1 - y0 > 4 ? { left: x0 - label.left, top: y0 - label.top, width: x1 - x0, height: y1 - y0 } : null,
                };
              }
            }
            return { index: tabs.indexOf(target), selected: target.getAttribute('aria-selected'), part: null };
          }, [id, index]);
          const where = `${id} mid-slide`;
          try {
            assert.equal(next.selected, 'true', `${where}: the clicked tab is selected`);
            assert.ok(next.part, `${where}: the shape never lay partly over the new label`);
            const selector = `#${id} [role="tab"]:nth-child(${next.index + 1})`;
            const shots = await labelShots(tab, selector, ['copyHidden', 'ownHidden', 'bothHidden']);
            assert.ok(await inkBetween(tab, shots.copyHidden, shots.bothHidden) > 0, `${where}: the label shows nothing outside the shape`);
            assert.ok(await inkBetween(tab, shots.ownHidden, shots.bothHidden) > 0, `${where}: the copy shows nothing inside the shape`);
            const inside = await labelShots(tab, selector, ['copyHidden', 'bothHidden'], next.part);
            const own = await inkBetween(tab, inside.copyHidden, inside.bothHidden);
            assert.equal(own, 0, `${where}: the label's own text paints ${own} pixels inside the shape`);
          } finally {
            await tab.evaluate(() => {
              const clock = window.__tabsClock;
              clock.offset = Performance.prototype.now.call(performance) - clock.held;
              clock.held = null;
            });
          }
          await settled(tab, id);
          await assertPaintedOnce(tab, id, `${id} after a slide`);
        }
        await tab.evaluate((properties) => { for (const property of properties) document.documentElement.style.removeProperty(property); }, STATE_DURATIONS);
      });

      await t.test('after a resize refreshes the copies, the label still paints once', async () => {
        await tab.setViewportSize({ width: 860, height: 1800 });
        await awaitFontsAndFrames(tab);
        for (const id of ['tabs-pill-horizontal', 'nav-overflow-horizontal', 'tabs-segment-vertical']) {
          await settled(tab, id);
          await assertPaintedOnce(tab, id, `${id} after a resize`);
        }
      });

      await t.test('a label that changes inside an unchanged tab box refreshes its copy', async () => {
        const read = () => tab.evaluate(() => {
          const root = document.getElementById('fixed-pill');
          const selectedTab = root.querySelector('[role="tab"][aria-selected="true"]');
          const index = [...root.querySelectorAll('[role="tab"]')].indexOf(selectedTab);
          const copy = root.querySelectorAll('.muxui-tabs__motion-label')[index];
          return { label: selectedTab.textContent, copy: copy.textContent, tabOpacity: getComputedStyle(selectedTab).opacity, copyOpacity: getComputedStyle(copy).opacity };
        });
        await tab.evaluate(() => {
          const label = document.querySelector('#fixed-pill [role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
          label.firstChild.data = 'Renamed';
          label.closest('[role="tab"]').setAttribute('data-muxui-state-disabled', '');
        });
        await awaitFontsAndFrames(tab);
        const changed = await read();
        assert.deepEqual([changed.copy, changed.copyOpacity], [changed.label, changed.tabOpacity]);
        assert.equal(changed.tabOpacity, '0.45');
        await assertPaintedOnce(tab, 'fixed-pill', 'fixed-pill after its label changed');
      });

      await t.test('an attribute change inside a label refreshes its copy', async () => {
        const variants = () => tab.evaluate(() => {
          const root = document.getElementById('badge-pill');
          const own = root.querySelector('[role="tab"] .muxui-tabs__tab-label .muxui-badge');
          const copy = root.querySelector('.muxui-tabs__motion-label .muxui-badge');
          return [own.getAttribute('data-muxui-variant'), copy.getAttribute('data-muxui-variant')];
        });
        const [before] = await variants();
        await tab.evaluate(() => window.__setBadgeVariant('solid'));
        await awaitFontsAndFrames(tab);
        const [own, copy] = await variants();
        assert.notEqual(own, before, 'the Badge variant changed');
        assert.equal(copy, own);
        await assertPaintedOnce(tab, 'badge-pill', 'badge-pill after its Badge changed');
      });

      await t.test('the copy takes its label\'s type under inherited font features', async () => {
        const type = await tab.evaluate(() => {
          const root = document.getElementById('tnum-pill');
          const read = (node) => { const style = getComputedStyle(node); return [style.fontFamily, style.fontWeight, style.fontSize, style.fontFeatureSettings]; };
          return { own: read(root.querySelector('[aria-selected="true"] .muxui-tabs__tab-label')), copy: read(root.querySelector('.muxui-tabs__motion-label')) };
        });
        assert.deepEqual(type.copy, type.own);
      });

      await t.test('a text selection over a label keeps the whole label, so its highlight shows', async () => {
        const clip = () => tab.evaluate(() => getComputedStyle(document.querySelector('#tabs-pill-horizontal [aria-selected="true"] .muxui-tabs__tab-label')).clipPath);
        assert.notEqual(await clip(), 'none');
        await tab.evaluate(() => {
          const range = document.createRange();
          range.selectNodeContents(document.querySelector('#tabs-pill-horizontal [aria-selected="true"] .muxui-tabs__tab-label'));
          document.getSelection().removeAllRanges();
          document.getSelection().addRange(range);
        });
        await awaitFontsAndFrames(tab);
        assert.equal(await clip(), 'none');
        await tab.evaluate(() => document.getSelection().removeAllRanges());
        await awaitFontsAndFrames(tab);
        assert.notEqual(await clip(), 'none');
      });

      // Only Chromium emulates forced colours.
      if (engine === 'chromium') {
        await t.test('forced colours keep the whole selected label', async () => {
          await tab.emulateMedia({ forcedColors: 'active' });
          await awaitFontsAndFrames(tab);
          const clips = await tab.evaluate((ids) => ids.map((id) => getComputedStyle(document.querySelector(`#${id} :is([aria-selected="true"], [aria-current="page"]) .muxui-tabs__tab-label`)).clipPath),
            filled.map((variant) => `tabs-${variant}-horizontal`));
          assert.deepEqual(clips, filled.map(() => 'none'));
          await tab.emulateMedia({ forcedColors: 'none' });
        });
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await close();
    }
  });
}
