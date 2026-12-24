import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Button's iconOnly="narrow" and Menu.Trigger's: an icon and a visible label on a wide page, and at the library's one width
// breakpoint (max-width: 30rem) a square the size of the IconButton for its size, in the caller's variant. iconOnly="square" is
// that square at every width. The label stays the accessible name, pending keeps the box, and a narrow or square trigger opens
// its menu against the square. A trailingIcon follows the label in the text form and is hidden wherever the form is square.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '/src/button.ts';
import { IconButton } from '/src/supplemental/icon-button.ts';
import { Menu, Toolbar } from '/src/collections.mjs';

const h = React.createElement;
// Lucide's share icon carries width and height 24, which the icon part must override at every size.
// Its title is hidden with it, and must never reach the name: a hidden element read through aria-labelledby reads all of it.
const icon = () => h('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': 'true' },
  h('title', null, 'Star'),
  h('circle', { cx: 18, cy: 5, r: 3 }), h('circle', { cx: 6, cy: 12, r: 3 }), h('circle', { cx: 18, cy: 19, r: 3 }));
// Lucide's chevron-down, also 24 px with a title the name must never read.
const chevron = () => h('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': 'true' },
  h('title', null, 'Expand'), h('path', { d: 'm6 9 6 6 6-6' }));
// Rows wrap, so no Button shrinks on a narrow page.
const row = (key, ...children) => h('div', { key, style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 } }, ...children);
const rows = ['md', 'xs', 'sm', 'lg'].map((size) => row(size,
  h(Button, { id: 'plain-' + size, variant: 'neutral', size }, icon(), 'Share'),
  h(Button, { id: 'narrow-' + size, variant: 'neutral', size, iconOnly: 'narrow', icon: icon() }, 'Share'),
  h(Button, { id: 'pending-' + size, variant: 'neutral', size, iconOnly: 'narrow', icon: icon(), pending: true }, 'Share'),
  h(Button, { id: 'ghost-' + size, variant: 'ghost', size, iconOnly: 'narrow', icon: icon() }, 'Share'),
  h(IconButton, { id: 'icon-button-' + size, variant: 'neutral', size, 'aria-label': 'Share' }, icon()),
  h(Button, { id: 'square-' + size, variant: 'neutral', size, iconOnly: 'square', icon: icon(), trailingIcon: chevron() }, 'Share'),
  h(Button, { id: 'square-pending-' + size, variant: 'neutral', size, iconOnly: 'square', icon: icon(), trailingIcon: chevron(), pending: true }, 'Share'),
  h(Button, { id: 'trailing-' + size, variant: 'neutral', size, trailingIcon: chevron() }, 'Share'),
  h(Button, { id: 'trailing-pending-' + size, variant: 'neutral', size, trailingIcon: chevron(), pending: true }, 'Share'),
  h(Button, { id: 'narrow-trailing-' + size, variant: 'neutral', size, iconOnly: 'narrow', icon: icon(), trailingIcon: chevron() }, 'Share')));
rows.push(row('menu', h(Menu.Root, null,
  h(Menu.Trigger, { id: 'trigger', iconOnly: 'narrow', icon: icon() }, 'Share'),
  h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share' }, h(Menu.Item, { id: 'link' }, 'Copy link'), h(Menu.Item, { id: 'email' }, 'Email')))),
  h(Menu.Root, null,
    h(Menu.Trigger, { id: 'square-trigger', iconOnly: 'square', icon: icon(), trailingIcon: chevron() }, 'Share'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share' }, h(Menu.Item, { id: 'link' }, 'Copy link'), h(Menu.Item, { id: 'email' }, 'Email'))))));
// In a Toolbar, whose compact rules restyle its Buttons and Menu triggers.
rows.push(row('toolbar', h(Toolbar, { 'aria-label': 'Editing' },
  h(Button, { id: 'toolbar-button', iconOnly: 'narrow', icon: icon() }, 'Share'),
  h(Button, { id: 'toolbar-square', iconOnly: 'square', icon: icon() }, 'Share'),
  h(Menu.Root, null, h(Menu.Trigger, { id: 'toolbar-trigger', size: 'sm', iconOnly: 'narrow', icon: icon() }, 'Share'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share' }, h(Menu.Item, { id: 'link' }, 'Copy link')))))));
// A vertical Toolbar sets its Buttons' width to auto.
rows.push(row('vertical', h(Toolbar, { 'aria-label': 'Tools', orientation: 'vertical' },
  h(Button, { id: 'vertical-button', iconOnly: 'narrow', icon: icon() }, 'Share'),
  h(Menu.Root, null, h(Menu.Trigger, { id: 'vertical-trigger', iconOnly: 'narrow', icon: icon() }, 'Share'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share' }, h(Menu.Item, { id: 'link' }, 'Copy link')))),
  h(Menu.Root, null, h(Menu.Trigger, { id: 'vertical-square', iconOnly: 'square', icon: icon(), trailingIcon: chevron() }, 'Share'),
    h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Share' }, h(Menu.Item, { id: 'link' }, 'Copy link')))))));
createRoot(document.getElementById('root')).render(h('div', { id: 'ready' }, rows));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/narrow-entry.mjs',
});

// Firefox lays a box out to within a layout unit of where it sits on the row, so sizes compare to the hundredth.
const round = (value) => Math.round(value * 100) / 100;

const measure = (locator) => locator.evaluate((node) => {
  const round = (value) => Math.round(value * 100) / 100;
  const box = (element) => { const { width, height } = element.getBoundingClientRect(); return [round(width), round(height)]; };
  const icon = node.querySelector('.muxui-button__icon, .muxui-icon-button__icon, .muxui-button__label > svg');
  const spinner = node.querySelector('.muxui-button__spinner');
  const rect = node.getBoundingClientRect();
  const spinnerRect = spinner?.getBoundingClientRect();
  return {
    box: box(node),
    icon: icon ? box(icon) : null,
    svg: icon ? box(icon.matches('svg') ? icon : icon.querySelector('svg')) : null,
    text: node.querySelector('.muxui-button__text') ? box(node.querySelector('.muxui-button__text')) : null,
    // The trailing part: its display, its svg's box, and whether it starts at or after the text's end.
    trailing: node.querySelector('.muxui-button__trailing-icon') ? (() => {
      const part = node.querySelector('.muxui-button__trailing-icon');
      const text = node.querySelector('.muxui-button__text');
      return {
        display: getComputedStyle(part).display,
        svg: part.querySelector('svg') ? box(part.querySelector('svg')) : null,
        afterText: Boolean(text) && part.getBoundingClientRect().left >= text.getBoundingClientRect().right,
      };
    })() : null,
    background: getComputedStyle(node).backgroundColor,
    spinnerOffset: spinnerRect
      ? [round(spinnerRect.left + spinnerRect.width / 2 - (rect.left + rect.width / 2)), round(spinnerRect.top + spinnerRect.height / 2 - (rect.top + rect.height / 2))]
      : null,
  };
});

const SIZES = { md: { box: 36, icon: 20 }, xs: { box: 24, icon: 16 }, sm: { box: 32, icon: 16 }, lg: { box: 40, icon: 20 } };

for (const engine of browserEngines()) {
  test(`Button and Menu.Trigger iconOnly="narrow" in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/button.ts', 'src/collections.mjs', 'src/supplemental/icon-button.ts'],
      pages: { '/narrow.html': page },
      modules: { '/narrow-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const tab = await browser.newPage({ viewport: { width: 720, height: 600 }, locale: 'en-US' });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${url}/narrow.html`, { waitUntil: 'load' });
      await tab.locator('#ready').waitFor();
      await awaitFontsAndFrames(tab);
      const cdp = engine === 'chromium' ? await tab.context().newCDPSession(tab) : null;

      // The name an assistive technology reads: Chromium's accessibility tree, and Playwright's own name computation in every engine.
      const accessibleName = async (id) => {
        const byRole = await tab.getByRole('button', { name: 'Share', exact: true }).and(tab.locator(`#${id}`)).count();
        if (!cdp) return byRole === 1 ? 'Share' : null;
        const { result } = await cdp.send('Runtime.evaluate', { expression: `document.getElementById(${JSON.stringify(id)})` });
        const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false });
        const name = nodes.find((node) => !node.ignored && node.role?.value === 'button')?.name?.value;
        assert.equal(byRole, name === 'Share' ? 1 : 0, `${id}: Playwright and Chromium agree on the name`);
        return name;
      };

      for (const width of [1280, 390]) {
        await tab.setViewportSize({ width, height: 600 });
        await awaitFontsAndFrames(tab);
        const narrow = width === 390;

        await t.test(`${width} px: the box, icon, fill and name`, async () => {
          assert.equal(await tab.evaluate(() => matchMedia('(max-width: 30rem)').matches), narrow);
          for (const [size, expected] of Object.entries(SIZES)) {
            const plain = await measure(tab.locator(`#plain-${size}`));
            const button = await measure(tab.locator(`#narrow-${size}`));
            const pending = await measure(tab.locator(`#pending-${size}`));
            const ghost = await measure(tab.locator(`#ghost-${size}`));
            const iconButton = await measure(tab.locator(`#icon-button-${size}`));
            t.diagnostic(`${size} at ${width}: box ${button.box.join(' x ')}, icon ${button.icon.join(' x ')}, pending ${pending.box.join(' x ')}`);
            assert.deepEqual(button.icon, [expected.icon, expected.icon], `${size}: the icon part takes the size recipe's icon size`);
            assert.deepEqual(button.svg, [expected.icon, expected.icon], `${size}: the svg fills the icon part, not its own 24 px`);
            assert.equal(button.box[1], expected.box, `${size}: the height`);
            assert.equal(button.background, plain.background, `${size}: the caller's variant fills it`);
            assert.notEqual(ghost.background, button.background, `${size}: another variant fills it differently`);
            if (narrow) {
              assert.deepEqual(button.box, [expected.box, expected.box], `${size}: square at the breakpoint`);
              assert.deepEqual(button.box, iconButton.box, `${size}: the IconButton's size`);
              assert.ok(button.text[0] <= 1 && button.text[1] <= 1, `${size}: the label is clipped`);
            } else {
              assert.deepEqual(button.box, plain.box, `${size}: the same box as a Button with an icon and a label`);
              assert.ok(button.box[0] > button.box[1] && button.text[0] > 1, `${size}: the label shows`);
            }
            assert.deepEqual(pending.box, button.box, `${size}: pending keeps the box`);
            assert.ok(pending.spinnerOffset.every((offset) => Math.abs(offset) <= 0.5), `${size}: the spinner is centred, ${pending.spinnerOffset}`);
            for (const id of [`narrow-${size}`, `pending-${size}`]) {
              assert.equal(await accessibleName(id), 'Share', `${id}: named by its label`);
              assert.equal(await tab.locator(`#${id}`).getAttribute('aria-label'), null, `${id}: no aria-label`);
            }
          }
          const trigger = await measure(tab.locator('#trigger'));
          assert.deepEqual(trigger.box, narrow ? [36, 36] : (await measure(tab.locator('#plain-md'))).box, 'Menu.Trigger follows Button');
          assert.equal(trigger.background, (await measure(tab.locator('#plain-md'))).background, 'Menu.Trigger defaults to neutral');
          assert.equal(await accessibleName('trigger'), 'Share');
          // A Toolbar's compact rules keep the square and the icon size.
          for (const [id, { box, icon }] of [['toolbar-button', SIZES.md], ['toolbar-trigger', SIZES.sm], ['vertical-button', SIZES.md], ['vertical-trigger', SIZES.md]]) {
            const inToolbar = await measure(tab.locator(`#${id}`));
            t.diagnostic(`${id} at ${width}: box ${inToolbar.box.join(' x ')}, icon ${inToolbar.icon.join(' x ')}`);
            assert.deepEqual(inToolbar.svg, [icon, icon], `${id}: the icon size`);
            if (narrow) assert.deepEqual(inToolbar.box, [box, box], `${id}: square in a Toolbar`);
            else assert.ok(inToolbar.box[0] > inToolbar.box[1] && inToolbar.text[0] > 1, `${id}: the label shows in a Toolbar`);
            assert.equal(await accessibleName(id), 'Share');
          }
        });

        await t.test(`${width} px: square at every width, and the trailing icon`, async () => {
          for (const [size, expected] of Object.entries(SIZES)) {
            const square = await measure(tab.locator(`#square-${size}`));
            const squarePending = await measure(tab.locator(`#square-pending-${size}`));
            const iconButton = await measure(tab.locator(`#icon-button-${size}`));
            const plain = await measure(tab.locator(`#plain-${size}`));
            const trailing = await measure(tab.locator(`#trailing-${size}`));
            const trailingPending = await measure(tab.locator(`#trailing-pending-${size}`));
            const narrowTrailing = await measure(tab.locator(`#narrow-trailing-${size}`));
            t.diagnostic(`${size} at ${width}: square ${square.box.join(' x ')}, trailing ${trailing.box.join(' x ')}, chevron ${trailing.trailing?.svg?.join(' x ')}`);
            assert.deepEqual(square.box, [expected.box, expected.box], `${size}: square at ${width} px`);
            assert.deepEqual(square.box, iconButton.box, `${size}: the IconButton's size`);
            assert.deepEqual(square.icon, [expected.icon, expected.icon], `${size}: the square's icon size`);
            assert.ok(square.text[0] <= 1 && square.text[1] <= 1, `${size}: the square's label is clipped`);
            assert.equal(square.background, plain.background, `${size}: the square keeps the caller's variant`);
            assert.equal(square.trailing.display, 'none', `${size}: no trailing icon in the square`);
            assert.deepEqual(squarePending.box, square.box, `${size}: a pending square keeps its box`);
            // The text form: the chevron at the size recipe's icon size, after the label.
            assert.equal(trailing.trailing.display, 'flex', `${size}: the trailing icon shows in the text form`);
            assert.deepEqual(trailing.trailing.svg, [expected.icon, expected.icon], `${size}: the trailing svg takes the icon size, not its own 24 px`);
            assert.ok(trailing.trailing.afterText, `${size}: the trailing icon follows the label`);
            assert.deepEqual(trailingPending.box, trailing.box, `${size}: a pending Button with a trailing icon keeps its box`);
            if (width === 390) {
              assert.deepEqual(narrowTrailing.box, [expected.box, expected.box], `${size}: a narrow Button with a trailing icon squares`);
              assert.equal(narrowTrailing.trailing.display, 'none', `${size}: no trailing icon in the narrow square`);
            } else {
              assert.equal(narrowTrailing.trailing.display, 'flex', `${size}: the narrow form's text form keeps its trailing icon`);
              assert.ok(narrowTrailing.trailing.afterText);
            }
            for (const id of [`square-${size}`, `square-pending-${size}`, `trailing-${size}`, `trailing-pending-${size}`, `narrow-trailing-${size}`]) {
              assert.equal(await accessibleName(id), 'Share', `${id}: named by its label alone`);
              assert.equal(await tab.locator(`#${id}`).getAttribute('aria-label'), null, `${id}: no aria-label`);
            }
          }
          for (const [id, { box }] of [['square-trigger', SIZES.md], ['toolbar-square', SIZES.md], ['vertical-square', SIZES.md]]) {
            const square = await measure(tab.locator(`#${id}`));
            assert.deepEqual(square.box, [box, box], `${id}: square at ${width} px`);
            if (square.trailing) assert.equal(square.trailing.display, 'none', `${id}: no trailing icon`);
            assert.equal(await accessibleName(id), 'Share');
          }
        });
      }

      for (const id of ['trigger', 'square-trigger']) await t.test(`390 px: #${id} opens its menu against the square`, async () => {
        const trigger = tab.locator(`#${id}`);
        const menu = tab.locator('[role="menu"]');
        await trigger.click();
        await menu.waitFor({ timeout: 5000 });
        const popup = tab.locator('.muxui-menu__popup');
        await popup.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined))));
        await awaitFontsAndFrames(tab);
        assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
        const rect = (locator) => locator.evaluate((node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; });
        const [square, opened] = [await rect(trigger), await rect(popup)];
        t.diagnostic(`trigger ${JSON.stringify(square)}, popup ${JSON.stringify(opened)}`);
        assert.equal(round(square.right - square.left), 36, 'the trigger is square while the menu is open');
        assert.ok(Math.abs(opened.left - square.left) <= 1, 'the popup starts at the square');
        assert.ok(opened.top >= square.bottom && opened.top - square.bottom <= 16, 'the popup opens just below the square');
        await tab.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached', timeout: 5000 });
      });
      assert.deepEqual(errors, []);
      await tab.close();
    } finally {
      await browser?.close();
      await close();
    }
  });
}
