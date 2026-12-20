import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';
import { entry, page } from './sidebar-fixture.mjs';

// Cross-engine proof for Sidebar density. A Root without density and one with density="default" compute exactly the
// spacing the Sidebar always had, each from its own token; compact tightens rows, gaps, section labels, and nesting from
// other existing tokens, keeps every interactive row above the 24px target minimum, and leaves text, icons, and focus rings alone.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const densityEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Sidebar } from '/src/supplemental/sidebar.ts';

const h = React.createElement;
const Icon = ({ className }) => h('svg', { className, viewBox: '0 0 24 24', 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 16, height: 16 }));
// The same navigation under each density: a link, then a section holding a link group of link groups and a details group.
const rail = (name, props) => h(Sidebar.Root, { 'aria-label': name, ...props },
  h(Sidebar.NavList, { 'aria-label': name + ' pages' },
    h(Sidebar.Section, { label: 'Pages' }, h(Sidebar.NavItem, { href: '#home-' + name, icon: Icon }, 'Home')),
    h(Sidebar.Section, { label: 'Library' },
      h(Sidebar.NavItem, { href: '#catalog-' + name, defaultExpanded: true, items: [
        { id: 'button', label: 'Button', href: '#button-' + name, defaultExpanded: true, items: [{ label: 'Primary', href: '#primary-' + name, current: true }] },
      ] }, 'Catalog'),
      h(Sidebar.NavItem, { defaultExpanded: true, items: [{ label: 'Alpha', href: '#alpha-' + name }] }, 'Group'))));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h('button', { id: 'before', type: 'button' }, 'Before'),
  h('div', { className: 'rails' }, rail('implicit', {}), rail('default', { density: 'default' }), rail('compact', { density: 'compact' }))));
`;

const densityPage = (url) => pageShell({
  attributes: `data-muxui-color-scheme="${url.searchParams.get('scheme') === 'dark' ? 'dark' : 'light'}"`,
  head: '<link rel="stylesheet" href="/generated/styles.css"><style>.rails { display: flex; align-items: flex-start; gap: 16px; } .rails > aside { inline-size: 16rem; block-size: auto; }</style>',
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/sidebar-density-entry.mjs',
});

/** Spacing, sizes, and focus ring of one rail, and the tokens that spacing comes from, in px; runs in the page. */
function densityMetrics(name) {
  const root = document.querySelector(`aside[aria-label="${name}"]`);
  const px = (value) => Number.parseFloat(value);
  const style = (selector, context = root) => getComputedStyle(context.querySelector(selector));
  const token = (id) => {
    const probe = document.createElement('div');
    probe.style.inlineSize = `var(--muxui-${id})`;
    root.append(probe);
    const { width } = probe.getBoundingClientRect();
    probe.remove();
    return width;
  };
  const blockGroup = root.querySelector('.muxui-sidebar__nav-children');
  const linkNode = root.querySelector('.muxui-sidebar__nav-link');
  const link = getComputedStyle(linkNode);
  const children = getComputedStyle(blockGroup);
  const nested = style('.muxui-sidebar__nav-children', blockGroup);
  const sections = root.querySelectorAll('.muxui-sidebar__section');
  const label = style('.muxui-sidebar__section-label');
  const toggle = style('.muxui-sidebar__nav-toggle');
  const rows = [...root.querySelectorAll('a[href], summary, button')].filter((node) => node.getClientRects().length > 0).map((node) => node.getBoundingClientRect().height);
  return {
    density: root.getAttribute('data-muxui-sidebar-density'),
    tokens: {
      insetTiny: token('semantic-layout-inset-tiny'), insetTight: token('semantic-layout-inset-tight'), insetSmall: token('semantic-layout-inset-small'),
      insetMedium: token('semantic-layout-inset-medium'), insetLarge: token('semantic-layout-inset-large'), insetXlarge: token('semantic-layout-inset-xlarge'),
      denseGap: token('semantic-layout-dense-gap'), groupGap: token('semantic-layout-group-gap'), controlGap: token('semantic-layout-control-gap'),
      sizeSm: token('control-size-sm'), sizeMd: token('control-size-md'),
    },
    spacing: {
      linkPaddingBlock: px(link.paddingTop), linkMinBlock: px(link.minBlockSize), linkBlock: linkNode.getBoundingClientRect().height, navListGap: px(style('.muxui-sidebar__nav-list').rowGap),
      childrenGap: px(children.rowGap), childrenPaddingBlockStart: px(children.paddingTop), childrenMarginBlockStart: px(children.marginTop), childrenIndent: px(children.paddingLeft),
      nestedIndent: px(nested.paddingLeft), sectionMarginBlockStart: px(getComputedStyle(sections[1]).marginTop),
      labelPaddingBlockStart: px(label.paddingTop), labelPaddingBlockEnd: px(label.paddingBottom), toggleBlock: px(toggle.height),
    },
    // What density must not change: sizes, the inline padding, and the toggle's width.
    kept: {
      linkPaddingInline: px(link.paddingLeft), linkFontSize: px(link.fontSize), childFontSize: px(style('.muxui-sidebar__nav-child-link').fontSize), labelFontSize: px(label.fontSize),
      iconSize: px(style('.muxui-sidebar__nav-icon').width), toggleInline: px(toggle.width), navListPaddingInline: px(style('.muxui-sidebar__nav-list').paddingLeft),
    },
    shortestRow: Math.min(...rows),
    tallestRow: Math.max(...rows),
  };
}

/** The ring of the focused element; runs in the page. */
function densityFocusRing() {
  const { outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(document.activeElement);
  return { outlineStyle, outlineWidth, outlineOffset, outlineColor };
}

// Layout snaps lengths to 1/64px, so a token read from a probe box can differ from the computed value by a hair.
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.05, `${message} (${actual} vs ${expected})`);

for (const engine of browserEngines()) {
  test(`Sidebar density compacts rows without touching the default in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts'],
      pages: { '/sidebar-density.html': densityPage },
      modules: { '/sidebar-density-entry.mjs': densityEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar-density.html`, 'aside');
      const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'en-US' });
      try {
        const tab = await context.newPage();
        const errors = [];
        tab.on('pageerror', (error) => errors.push(error.message));
        await tab.goto(`${url}/sidebar-density.html`, { waitUntil: 'load' });
        await tab.locator('aside[aria-label="compact"] a[href="#primary-compact"]').waitFor();
        await awaitFontsAndFrames(tab);
        const [implicit, explicit, compact] = await Promise.all(['implicit', 'default', 'compact'].map((name) => tab.evaluate(densityMetrics, name)));

        assert.equal(implicit.density, null, `${engine}: a Root without density has no data-muxui-sidebar-density`);
        assert.equal(explicit.density, null, `${engine}: density="default" has no data-muxui-sidebar-density`);
        assert.equal(compact.density, 'compact', `${engine}: a compact Root says so`);
        assert.deepEqual(explicit.spacing, implicit.spacing, `${engine}: density="default" computes the spacing of no density`);
        assert.deepEqual(explicit.kept, implicit.kept, `${engine}: density="default" keeps the sizes of no density`);

        // The default spacing is the one the Sidebar has always drawn, each value from its own token.
        const { tokens: t } = implicit;
        const defaults = {
          linkPaddingBlock: t.insetTiny, linkMinBlock: t.sizeMd, linkBlock: t.sizeMd, navListGap: t.denseGap, childrenGap: t.denseGap, childrenPaddingBlockStart: t.insetTiny,
          childrenMarginBlockStart: t.denseGap, childrenIndent: t.insetXlarge, nestedIndent: t.insetLarge, sectionMarginBlockStart: t.groupGap,
          labelPaddingBlockStart: t.insetSmall, labelPaddingBlockEnd: t.insetTight, toggleBlock: t.sizeMd,
        };
        for (const [property, expected] of Object.entries(defaults)) near(implicit.spacing[property], expected, `${engine}: default ${property}`);

        // Compact steps down to other existing tokens: the small control height, the tight inset, and smaller nesting steps.
        const compacted = {
          linkPaddingBlock: t.insetTight, linkMinBlock: t.sizeSm, linkBlock: t.sizeSm, navListGap: 0, childrenGap: 0, childrenPaddingBlockStart: 0,
          childrenMarginBlockStart: 0, childrenIndent: t.insetLarge, nestedIndent: t.insetMedium, sectionMarginBlockStart: t.controlGap,
          labelPaddingBlockStart: t.insetTight, labelPaddingBlockEnd: t.insetTight, toggleBlock: t.sizeSm,
        };
        for (const [property, expected] of Object.entries(compacted)) near(compact.spacing[property], expected, `${engine}: compact ${property}`);
        assert.deepEqual(compact.kept, implicit.kept, `${engine}: compact keeps text and icon sizes, inline padding, and the toggle's width`);
        assert.ok(compact.tallestRow < implicit.shortestRow, `${engine}: every compact row is shorter than a default row (${compact.tallestRow} vs ${implicit.shortestRow})`);
        assert.ok(compact.shortestRow >= 24, `${engine}: every compact row stays at least 24px tall (${compact.shortestRow})`);
        assert.ok(implicit.shortestRow >= 24, `${engine}: every default row is at least 24px tall (${implicit.shortestRow})`);

        // Keyboard focus draws the same ring either way.
        await tab.locator('#before').focus();
        await tab.keyboard.press('Tab');
        const rings = [];
        for (const name of ['implicit', 'compact']) {
          await tab.locator(`aside[aria-label="${name}"] a[href="#home-${name}"]`).focus();
          rings.push(await tab.evaluate(densityFocusRing));
        }
        assert.equal(rings[0].outlineStyle, 'solid', `${engine}: the focus ring shows`);
        assert.deepEqual(rings[1], rings[0], `${engine}: compact keeps the focus ring`);
        assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
      } finally {
        await context.close();
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
}

/** The Mux scheme the page declares and the luminance of what it paints behind and in the rail; runs in the page. */
function densityScheme() {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const luminance = (css) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = css;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  return {
    attribute: document.documentElement.getAttribute('data-muxui-color-scheme'),
    page: luminance(getComputedStyle(document.body).backgroundColor),
    rail: luminance(getComputedStyle(document.querySelector('aside')).backgroundColor),
  };
}

/**
 * Whether the focus ring is painted on each side of a box, read from a screenshot; runs in the page, where the image decodes
 * on a canvas. The ring sits 2px outside the box and is 2px wide, so each probe is the middle of that band, 3px out.
 */
async function ringSides({ png, clip, box, scale, ring }) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const pixel = (x, y) => [...context.getImageData(Math.round((x - clip.x) * scale), Math.round((y - clip.y) * scale), 1, 1).data];
  // Canvas resolves any CSS colour, so the ring's computed colour becomes the RGB the page paints.
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = ring;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  const painted = (x, y) => pixel(x, y).slice(0, 3).every((value, index) => Math.abs(value - [red, green, blue][index]) <= 24);
  const { left, top, width, height } = box;
  return {
    top: painted(left + width / 2, top - 3),
    bottom: painted(left + width / 2, top + height + 3),
    left: painted(left - 3, top + height / 2),
    right: painted(left + width + 3, top + height / 2),
  };
}

for (const engine of browserEngines()) {
  test(`Sidebar compact paints a focused control's whole ring over the next row in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts'],
      pages: { '/sidebar-density.html': densityPage },
      modules: { '/sidebar-density-entry.mjs': densityEntry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar-density.html`, 'aside');
      const rings = {};
      for (const scheme of ['light', 'dark']) {
        // The device scale factor is pinned to 2 for ringSides: its probes assume two device pixels per CSS pixel and miss a side at 1.
        const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2, locale: 'en-US' });
        try {
          const tab = await context.newPage();
          await tab.goto(`${url}/sidebar-density.html?scheme=${scheme}`, { waitUntil: 'load' });
          await tab.locator('aside[aria-label="compact"] a[href="#primary-compact"]').waitFor();
          await awaitFontsAndFrames(tab);
          // The page really is in the scheme asked for, painting its light or dark background, before any pixel is read.
          const painted = await tab.evaluate(densityScheme);
          assert.equal(painted.attribute, scheme, `${engine}: the page declares the ${scheme} Mux scheme`);
          const [page, rail] = scheme === 'dark' ? [painted.page < 0.05, painted.rail < 0.05] : [painted.page > 0.8, painted.rail > 0.8];
          assert.ok(page && rail, `${engine}: the ${scheme} scheme paints a ${scheme} page and rail (${JSON.stringify(painted)})`);
          // The Button group's link and toggle are followed, with no gap in compact, by the current row's fill.
          await tab.locator('#before').focus();
          await tab.keyboard.press('Tab');
          for (const name of ['implicit', 'compact']) {
            for (const [part, selector] of [['link', `a[href="#button-${name}"]`], ['toggle', `.muxui-sidebar__nav-row:has(a[href="#button-${name}"]) button`]]) {
              const control = tab.locator(`aside[aria-label="${name}"] ${selector}`);
              await control.focus();
              const { box, ring } = await control.evaluate((node) => {
                const { left, top, width, height } = node.getBoundingClientRect();
                return { box: { left, top, width, height }, ring: getComputedStyle(node).outlineColor };
              });
              const clip = { x: Math.max(0, box.left - 8), y: Math.max(0, box.top - 8), width: box.width + 16, height: box.height + 16 };
              const png = (await tab.screenshot({ clip, type: 'png' })).toString('base64');
              rings[`${scheme} ${name} ${part}`] = await tab.evaluate(ringSides, { png, clip, box, scale: 2, ring });
            }
          }
        } finally {
          await context.close();
        }
      }
      const whole = { top: true, bottom: true, left: true, right: true };
      const expected = Object.fromEntries(['light', 'dark'].flatMap((scheme) => ['implicit', 'compact'].flatMap((name) => ['link', 'toggle'].map((part) => [`${scheme} ${name} ${part}`, whole]))));
      assert.deepEqual(rings, expected, `${engine}: the Button group's link and toggle rings are painted on every side, in both schemes`);
    } finally {
      await browser?.close();
      await close();
    }
  });
}

// Cross-engine proof for the Sidebar AccountCard, in light and dark: its options button opens the AccountMenu by
// pointer and keyboard, and the menu closes on Tab and lets focus move on from the button.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Sidebar AccountCard opens its AccountMenu by pointer and keyboard in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/collections.mjs'],
      pages: { '/sidebar.html': page },
      modules: { '/sidebar-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar.html`, 'aside');
      for (const scheme of ['light', 'dark']) {
        const label = (message) => `${engine} ${scheme}: ${message}`;
        const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
        try {
          const tab = await context.newPage();
          const errors = [];
          tab.on('pageerror', (error) => errors.push(error.message));
          tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          await tab.goto(`${url}/sidebar.html?layout=account&scheme=${scheme}`, { waitUntil: 'load' });
          await tab.locator('aside').waitFor({ timeout: 15_000 });
          await awaitFontsAndFrames(tab);
          const button = tab.getByRole('button', { name: 'Account options' });
          const menu = tab.getByRole('menu');
          // Focus returns once the menu has finished leaving, so wait for it instead of reading it at once.
          const focusReturns = (message) => pollUntil(tab, () => document.activeElement === document.querySelector('.muxui-sidebar__account-trigger'), null, { message, report: () => document.activeElement?.outerHTML.slice(0, 120) });
          const focusInMenu = () => tab.evaluate(() => Boolean(document.activeElement?.closest('[role="menu"]')));
          const actions = () => tab.evaluate(() => window.__actions);

          assert.ok(await button.getAttribute('aria-haspopup'), label('the options button announces a popup'));
          assert.equal(await button.getAttribute('aria-expanded'), 'false', label('the menu starts closed'));
          assert.equal(await menu.count(), 0, label('a closed menu renders nothing'));

          // Pointer: the button opens the menu beside the card, the menu is named by the button, and Escape closes it.
          await button.click();
          await menu.waitFor({ timeout: 5000 });
          assert.equal(await button.getAttribute('aria-expanded'), 'true', label('the button reports the open menu'));
          assert.equal(await tab.getByRole('menu', { name: 'Account options' }).count(), 1, label('the menu is named by its button'));
          assert.deepEqual(await tab.getByRole('menuitem').allTextContents(), ['Profile', 'Sign out'], label('the menu lists its items'));
          const geometry = await tab.evaluate(() => {
            const card = document.querySelector('.muxui-sidebar__account-card').getBoundingClientRect();
            const list = document.querySelector('[role="menu"]').getBoundingClientRect();
            return { cardLeft: card.left, cardTop: card.top, cardWidth: card.width, left: list.left, bottom: list.bottom, width: list.width, viewport: innerWidth };
          });
          assert.ok(Math.abs(geometry.left - geometry.cardLeft) < 1.5, label(`the menu lines up with the card's start edge (${geometry.left} against ${geometry.cardLeft})`));
          assert.ok(geometry.width >= geometry.cardWidth - 1, label(`the menu is at least as wide as the card (${geometry.width} against ${geometry.cardWidth})`));
          assert.ok(geometry.bottom <= geometry.cardTop + 1, label('the menu opens above the card at the foot of the column'));
          await tab.waitForFunction(() => document.querySelector('[role="menu"]')?.closest('.muxui-menu__popup') && getComputedStyle(document.querySelector('[role="menu"]')).opacity === '1');
          assert.ok(await focusInMenu(), label('focus moves into the open menu'));
          await tab.keyboard.press('Escape');
          await menu.waitFor({ state: 'detached', timeout: 5000 });
          await focusReturns(label('Escape closes the menu and returns focus to the button'));
          assert.equal(await button.getAttribute('aria-expanded'), 'false', label('the button reports the closed menu'));

          // Keyboard: Enter opens, arrows move, Enter chooses and closes, and focus returns to the button.
          await tab.locator('#outside').focus();
          await tab.keyboard.press('Shift+Tab');
          await tab.keyboard.press('Shift+Tab');
          await tab.locator('.muxui-sidebar__account-trigger').focus();
          await tab.keyboard.press('Enter');
          await menu.waitFor({ timeout: 5000 });
          const focusedItem = () => tab.evaluate(() => document.activeElement?.closest('[role="menuitem"]')?.textContent ?? null);
          assert.equal(await focusedItem(), 'Profile', label('Enter on the button focuses the first item'));
          await tab.keyboard.press('ArrowDown');
          assert.equal(await focusedItem(), 'Sign out', label('ArrowDown moves to the next item'));
          await tab.keyboard.press('ArrowUp');
          await tab.keyboard.press('Enter');
          await menu.waitFor({ state: 'detached', timeout: 5000 });
          assert.deepEqual(await actions(), ['profile'], label('Enter on an item runs the menu action'));
          await focusReturns(label('choosing an item returns focus to the button'));

          // Clicking an item chooses it too, and clicking elsewhere only closes the menu.
          await button.click();
          await menu.waitFor({ timeout: 5000 });
          await tab.getByRole('menuitem', { name: 'Sign out' }).click();
          await menu.waitFor({ state: 'detached', timeout: 5000 });
          assert.deepEqual(await actions(), ['profile', 'sign-out'], label('a clicked item runs the menu action'));
          await button.click();
          await menu.waitFor({ timeout: 5000 });
          await tab.mouse.click(600, 300);
          await menu.waitFor({ state: 'detached', timeout: 5000 });
          assert.deepEqual(await actions(), ['profile', 'sign-out'], label('dismissing the menu runs no action'));

          // Folding the sidebar hides the button, so it closes a menu left open.
          await button.click();
          await menu.waitFor({ timeout: 5000 });
          await tab.keyboard.press(await tab.evaluate(() => (/mac|iphone|ipad|ipod/iu.test(navigator.userAgentData?.platform ?? navigator.platform) ? 'Meta+b' : 'Control+b')));
          await menu.waitFor({ state: 'detached', timeout: 5000 });
          assert.equal(await tab.locator('aside[data-muxui-collapsed]').count(), 1, label('the chord folded the sidebar'));
          await pollUntil(tab, () => document.activeElement === document.querySelector('.muxui-sidebar__toggle'), null, { message: label('focus moves to Toggle, not the page body'), report: () => document.activeElement?.outerHTML.slice(0, 120) });
          // A card whose children are not an AccountMenu has no button to see or tab to, and nothing to open.
          await tab.goto(`${url}/sidebar.html?layout=account&menu=none&scheme=${scheme}`, { waitUntil: 'load' });
          await tab.locator('aside').waitFor({ timeout: 15_000 });
          await awaitFontsAndFrames(tab);
          assert.equal(await tab.getByRole('button', { name: 'Account options' }).count(), 0, label('a card without an AccountMenu has no button in the accessibility tree'));
          assert.equal(await tab.evaluate(() => document.querySelector('.muxui-sidebar__account-trigger').getClientRects().length), 0, label('its hidden button takes no space'));
          assert.deepEqual(errors, [], label('the page logged no errors'));
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
}

for (const engine of browserEngines()) {
  test(`Sidebar AccountMenu closes on Tab and lets focus move on from its button in ${engine}`, { timeout: 120_000 }, async () => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/collections.mjs'],
      pages: { '/sidebar.html': page },
      modules: { '/sidebar-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar.html`, 'aside');
      const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US' });
      try {
        const tab = await context.newPage();
        const errors = [];
        tab.on('pageerror', (error) => errors.push(error.message));
        const menu = tab.getByRole('menu');
        const holding = (selector) => tab.evaluate((selector) => document.activeElement === document.querySelector(selector), selector);
        // Where Tab and Shift+Tab go from the button is the browser's call, so the page around it is shaped to tell its
        // rules from document order: a button in a disabled fieldset cannot take focus, a positive tabindex jumps the queue
        // and so is never next, and a radio group is entered at its checked radio, not its first or last.
        const scenarios = [
          ['plain', { Tab: '.muxui-sidebar__toggle', 'Shift+Tab': 'a[href="#home"]' }],
          ['fieldset', { Tab: '#after-fieldset', 'Shift+Tab': 'a[href="#home"]' }],
          ['positive', { Tab: '.muxui-sidebar__toggle', 'Shift+Tab': 'a[href="#home"]' }],
          ['radios', { Tab: '#ra1', 'Shift+Tab': '#rb0' }],
        ];
        for (const [scenario, expected] of scenarios) {
          await tab.goto(`${url}/sidebar.html?layout=account&around=${scenario}`, { waitUntil: 'load' });
          await tab.locator('aside').waitFor({ timeout: 15_000 });
          await awaitFontsAndFrames(tab);
          for (const key of ['Tab', 'Shift+Tab']) {
            await tab.locator('.muxui-sidebar__account-trigger').focus();
            await tab.keyboard.press('ArrowDown');
            await menu.waitFor({ timeout: 5000 });
            await tab.keyboard.press(key);
            await menu.waitFor({ state: 'detached', timeout: 5000 });
            await pollUntil(tab, (selector) => document.activeElement === document.querySelector(selector), expected[key], { message: `${engine} ${scenario}: ${key} in the menu closes it and moves focus to ${expected[key]}`, report: () => document.activeElement?.outerHTML.slice(0, 120) });
            assert.equal(await holding('.muxui-sidebar__account-trigger'), false, `${engine} ${scenario}: ${key} does not leave focus on the button`);
          }
        }
        await tab.goto(`${url}/sidebar.html?layout=account`, { waitUntil: 'load' });
        await tab.locator('aside').waitFor({ timeout: 15_000 });
        await awaitFontsAndFrames(tab);
        // Tab on the closed button moves on as usual, and the menu still closes with Escape afterwards.
        await tab.locator('.muxui-sidebar__account-trigger').focus();
        await tab.keyboard.press('Tab');
        assert.equal(await holding('.muxui-sidebar__toggle'), true, `${engine}: Tab from the closed button reaches the next control`);
        await tab.locator('.muxui-sidebar__account-trigger').focus();
        await tab.keyboard.press('ArrowDown');
        await menu.waitFor({ timeout: 5000 });
        await tab.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached', timeout: 5000 });
        assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
      } finally {
        await context.close();
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
}
