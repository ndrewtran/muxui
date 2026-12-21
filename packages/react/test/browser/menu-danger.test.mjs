import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Menu.Item variant="danger": the label and icon take the danger foreground in every state, disabled included, and the
// focus layer takes a 10% danger tint while the item is hovered or focused and 15% while pressed. Its rules outrank
// Menu's own item rules whatever their order, forced colours draw it as any item, and a plain item is unchanged. Runs in
// every engine named by MUXUI_BROWSER_ENGINES.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Menu } from '/src/collections.mjs';

const h = React.createElement;
const params = new URLSearchParams(location.search);
document.documentElement.dataset.muxuiColorScheme = params.get('scheme') ?? 'light';
document.documentElement.dataset.muxuiMotion = 'reduced';
const glyph = () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }, h('path', { d: 'M4 12h16' }));
function Page() {
  return h(React.Fragment, null,
    h(Menu.Root, { defaultOpen: true },
      h(Menu.Trigger, null, 'Post'),
      h(Menu.Popup, null, h(Menu.List, { 'aria-label': 'Post' },
        h(Menu.Item, { id: 'edit', icon: glyph() }, 'Edit'),
        h(Menu.Item, { id: 'share', icon: glyph() }, 'Share'),
        h(Menu.Separator),
        h(Menu.Item, { id: 'block', icon: glyph(), variant: 'danger', disabled: true }, 'Block'),
        h(Menu.Item, { id: 'delete', icon: glyph(), variant: 'danger' }, 'Delete')))),
    h(Menu, { 'aria-label': 'Data', items: ['Keep', { id: 'remove', label: 'Remove', variant: 'danger' }] }));
}
createRoot(document.getElementById('root')).render(h(Page));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/menu-danger-entry.mjs',
});

const tint = (percent) => `color-mix(in srgb, var(--muxui-semantic-action-danger-background) ${percent}%, transparent)`;
// The mock's contrast of the danger label on the layer over the popup, read in Chromium: logged beside the measured ratios
// for comparison. Every engine is held to 4.5:1 only, so a palette change that stays above it does not fail here.
const mockContrast = { light: { rest: 5.95, focused: 5.11, pressed: 4.80 }, dark: { rest: 8.33, focused: 7.82, pressed: 7.52 } };

for (const engine of browserEngines()) {
  test(`Menu.Item danger variant in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/collections.mjs'],
      pages: { '/menu-danger.html': page },
      modules: { '/menu-danger-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const errors = [];
      const open = async (scheme = 'light') => {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 }, locale: 'en-US' });
        const tab = await context.newPage();
        tab.on('pageerror', (error) => errors.push(error.message));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await tab.goto(`${url}/menu-danger.html?scheme=${scheme}`, { waitUntil: 'load' });
        await tab.locator('[role="menu"][aria-label="Post"] .muxui-menu__item').first().waitFor();
        await awaitFontsAndFrames(tab);
        return { context, tab };
      };
      const menu = (tab) => tab.locator('[role="menu"][aria-label="Post"]');
      const item = (tab, name) => tab.getByRole('menuitem', { name, exact: true });
      // A colour resolved in the menu, so it takes the menu's scheme: a probe that paints it and is then removed.
      const resolve = (tab, value, property = 'color') => menu(tab).evaluate((node, [colour, prop]) => {
        const probe = document.createElement('span');
        probe.style.setProperty(prop, colour);
        node.append(probe);
        const resolved = getComputedStyle(probe).getPropertyValue(prop);
        probe.remove();
        return resolved;
      }, [value, property]);
      const colours = (locator) => locator.evaluate((node) => {
        const icon = node.querySelector('.muxui-menu__item-icon');
        return { label: getComputedStyle(node).color, icon: getComputedStyle(icon).color, glyph: getComputedStyle(icon.firstElementChild).color, opacity: getComputedStyle(node).opacity };
      });
      const layer = (tab) => menu(tab).evaluate((node) => {
        const focus = node.querySelector(':scope > .muxui-menu__focus');
        return { hidden: focus.hidden, display: getComputedStyle(focus).display, background: getComputedStyle(focus).backgroundColor };
      });
      // Waits until the layer has synced to the named item: it follows the focused item, else the hovered one, on the next
      // frame, so it sits on that item and carries its variant and pressed state. Position alone is not enough: a layer left
      // on the item from an earlier step still carries that step's state until it syncs.
      const layerOn = async (tab, name, attribute = null) => {
        await tab.waitForFunction(([label, wanted]) => {
          const node = document.querySelector('[role="menu"][aria-label="Post"]');
          const focus = node.querySelector(':scope > .muxui-menu__focus');
          const target = [...node.querySelectorAll('.muxui-menu__item')].find((each) => each.textContent === label);
          const [a, b] = [focus.getBoundingClientRect(), target.getBoundingClientRect()];
          const synced = ['data-muxui-variant', 'data-muxui-state-pressed'].every((each) => focus.getAttribute(each) === target.getAttribute(each));
          return !focus.hidden && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.height - b.height) < 0.5 && synced && (wanted === null || focus.hasAttribute(wanted));
        }, [name, attribute]);
        return layer(tab);
      };
      // Attribute writes on the settled layer over ten frames: a layer that re-syncs itself would write on every frame.
      const layerWrites = (tab) => menu(tab).evaluate(async (node) => {
        const focus = node.querySelector(':scope > .muxui-menu__focus');
        let count = 0;
        const observer = new MutationObserver((records) => { count += records.length; });
        observer.observe(focus, { attributes: true });
        for (let frame = 0; frame < 10; frame += 1) await new Promise((done) => requestAnimationFrame(done));
        observer.disconnect();
        return count;
      });
      // The label's WCAG contrast on the layer over the popup, composited on a canvas so every engine's colour syntax reads alike.
      const contrast = (tab, name, onLayer) => menu(tab).evaluate((node, [label, onLayer]) => {
        const target = [...node.querySelectorAll('.muxui-menu__item')].find((each) => each.textContent === label);
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        const paint = (...fills) => {
          context.clearRect(0, 0, 1, 1);
          for (const fill of fills) {
            context.fillStyle = fill;
            context.fillRect(0, 0, 1, 1);
          }
          return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        };
        const focus = node.querySelector(':scope > .muxui-menu__focus');
        const surface = [getComputedStyle(document.body).backgroundColor, getComputedStyle(node).backgroundColor];
        const ground = paint(...surface, ...(onLayer ? [getComputedStyle(focus).backgroundColor] : []));
        const text = paint(...surface, getComputedStyle(target).color);
        const luminance = (rgb) => {
          const [r, g, b] = rgb.map((value) => {
            const channel = value / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [lighter, darker] = [luminance(ground), luminance(text)].sort((a, b) => b - a);
        return (lighter + 0.05) / (darker + 0.05);
      }, [name, onLayer]);

      await t.test('variant="danger" renders data-muxui-variant on the item, from children and from items data', async () => {
        const { context, tab } = await open();
        try {
          assert.equal(await item(tab, 'Delete').getAttribute('data-muxui-variant'), 'danger');
          assert.equal(await item(tab, 'Block').getAttribute('data-muxui-variant'), 'danger');
          assert.equal(await item(tab, 'Edit').getAttribute('data-muxui-variant'), null, 'a plain item carries no variant');
          assert.equal(await item(tab, 'Remove').getAttribute('data-muxui-variant'), 'danger', 'an items record takes the variant');
          assert.equal(await item(tab, 'Keep').getAttribute('data-muxui-variant'), null);
        } finally {
          await context.close();
        }
      });

      for (const [scheme, semantic] of [['light', 'var(--muxui-semantic-action-danger-foreground)'], ['dark', 'var(--muxui-semantic-feedback-invalid)']]) {
        await t.test(`${scheme}: the danger label and icon rest, hover, focus and press in the danger foreground`, async () => {
          const { context, tab } = await open(scheme);
          try {
            const danger = await resolve(tab, 'var(--muxui-component-menu-danger-foreground)');
            assert.equal(danger, await resolve(tab, semantic), `${scheme}: the Menu token resolves as its semantic alias`);
            assert.equal(danger, await resolve(tab, 'var(--muxui-component-button-danger-ghost-foreground)'), 'it matches the danger-ghost Button label');
            const rest = await colours(item(tab, 'Delete'));
            assert.deepEqual([rest.label, rest.icon, rest.glyph], [danger, danger, danger], 'at rest the label and icon are the danger foreground');
            const restContrast = await contrast(tab, 'Delete', false);

            // The page has had no pointer press, so hover marks the item hovered without focusing it; the layer follows it.
            await item(tab, 'Delete').hover();
            const hovered = await layerOn(tab, 'Delete', 'data-muxui-variant');
            assert.equal(hovered.background, await resolve(tab, tint(10), 'background-color'), 'hovered, the layer is the 10% danger tint');
            assert.deepEqual(Object.values(await colours(item(tab, 'Delete'))).slice(0, 3), [danger, danger, danger], 'hovered, the label and icon stay danger');
            const focusedContrast = await contrast(tab, 'Delete', true);

            // Pressed: measured between press and release; the pointer is released off the menu so nothing is chosen.
            await tab.mouse.down();
            await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-pressed]')?.textContent === 'Delete');
            assert.equal((await layerOn(tab, 'Delete', 'data-muxui-state-pressed')).background, await resolve(tab, tint(15), 'background-color'), 'pressed, the layer is the 15% danger tint');
            assert.equal((await colours(item(tab, 'Delete'))).label, danger, 'pressed, the label stays danger');
            const pressedContrast = await contrast(tab, 'Delete', true);
            await tab.mouse.move(780, 580);
            await tab.mouse.up();

            const measured = { rest: restContrast, focused: focusedContrast, pressed: pressedContrast };
            t.diagnostic(`${scheme} contrast: ${Object.entries(measured).map(([state, ratio]) => `${state} ${ratio.toFixed(2)} (mock ${mockContrast[scheme][state]})`).join(', ')}`);
            for (const [state, ratio] of Object.entries(measured)) {
              assert.ok(ratio >= 4.5, `${scheme} ${state}: ${ratio.toFixed(2)} holds 4.5:1`);
            }

            // Keyboard focus draws the same tint.
            await item(tab, 'Edit').focus();
            await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Edit');
            await tab.keyboard.press('End');
            await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Delete');
            assert.equal((await layerOn(tab, 'Delete', 'data-muxui-variant')).background, await resolve(tab, tint(10), 'background-color'), 'keyboard focus takes the 10% danger tint');
            // Back on a plain item, the layer is neutral again.
            await tab.keyboard.press('Home');
            const plain = await layerOn(tab, 'Edit');
            assert.equal(plain.background, await resolve(tab, 'var(--muxui-semantic-action-neutral-background-hover)', 'background-color'), 'on Edit the layer is neutral again');
            assert.equal((await colours(item(tab, 'Delete'))).label, danger);
          } finally {
            await context.close();
          }
        });
      }

      await t.test('a disabled danger item fades and stays danger, whatever order Menu\'s own item rules come in', async () => {
        const { context, tab } = await open();
        try {
          const danger = await resolve(tab, 'var(--muxui-component-menu-danger-foreground)');
          const block = await colours(item(tab, 'Block'));
          assert.equal(block.opacity, '0.45', 'it fades as any disabled item');
          assert.deepEqual([block.label, block.icon], [danger, danger], 'and its label and icon stay danger');
          // Menu's disabled, focused and resting item rules laid again after the danger rules, in the same layer: the danger
          // rules still win, so they hold by specificity, not file order.
          await tab.addStyleTag({ content: `@layer muxui.components {
            .muxui-menu__item[data-muxui-state-disabled],
            .muxui-menu__item[data-muxui-state-focused],
            .muxui-menu__item[data-muxui-state-focused]:not([data-muxui-state-disabled]):not([aria-disabled='true']),
            .muxui-menu__item { color: rgb(1, 2, 3); }
          }` });
          assert.equal((await colours(item(tab, 'Block'))).label, danger, 'the disabled rule does not override it');
          assert.equal((await colours(item(tab, 'Edit'))).label, 'rgb(1, 2, 3)', 'the rules laid again do apply to a plain item');
          await item(tab, 'Delete').focus();
          await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Delete');
          assert.equal((await colours(item(tab, 'Delete'))).label, danger, 'nor does the focused rule');
        } finally {
          await context.close();
        }
      });

      await t.test('the settled layer writes nothing on a hovered or held danger item, or a held plain item', async () => {
        const { context, tab } = await open();
        try {
          await item(tab, 'Delete').hover();
          await layerOn(tab, 'Delete', 'data-muxui-variant');
          const hovered = await layerWrites(tab);
          await tab.mouse.down();
          await layerOn(tab, 'Delete', 'data-muxui-state-pressed');
          const held = await layerWrites(tab);
          await tab.mouse.move(780, 580);
          await tab.mouse.up();
          await item(tab, 'Edit').hover();
          await layerOn(tab, 'Edit');
          await tab.mouse.down();
          await layerOn(tab, 'Edit', 'data-muxui-state-pressed');
          const plainHeld = await layerWrites(tab);
          await tab.mouse.move(780, 580);
          await tab.mouse.up();
          t.diagnostic(`layer writes over 10 frames: hovered danger ${hovered}, held danger ${held}, held plain ${plainHeld}`);
          assert.deepEqual({ hovered, held, plainHeld }, { hovered: 0, held: 0, plainHeld: 0 });
        } finally {
          await context.close();
        }
      });

      await t.test('a pointer release and a keyboard move clear the pressed tint, even when frames come late', async () => {
        const { context, tab } = await open();
        try {
          await item(tab, 'Delete').hover();
          await tab.mouse.down();
          await layerOn(tab, 'Delete', 'data-muxui-state-pressed');
          // Hold the page's frames, as a loaded machine delays them, while the pointer is released off the menu and the
          // keyboard moves focus to Edit and back to Delete.
          await tab.evaluate(() => {
            window.heldFrames = [];
            window.releaseFrames = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = (callback) => window.heldFrames.push(callback);
          });
          await tab.mouse.move(780, 580);
          await tab.mouse.up();
          await item(tab, 'Edit').focus();
          await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Edit', null, { polling: 20 });
          await tab.keyboard.press('End');
          await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Delete', null, { polling: 20 });
          assert.equal(await item(tab, 'Delete').getAttribute('data-muxui-state-pressed'), null, 'Delete is no longer pressed');
          // Until a frame runs, the layer still shows the press; the first sync clears it.
          await tab.evaluate(() => {
            window.requestAnimationFrame = window.releaseFrames;
            for (const callback of window.heldFrames.splice(0)) callback(performance.now());
          });
          const synced = await layerOn(tab, 'Delete', 'data-muxui-variant');
          assert.equal(await menu(tab).evaluate((node) => node.querySelector(':scope > .muxui-menu__focus').hasAttribute('data-muxui-state-pressed')), false, 'the layer carries no pressed state');
          assert.equal(synced.background, await resolve(tab, tint(10), 'background-color'), 'and shows the 10% focus tint');
        } finally {
          await context.close();
        }
      });

      await t.test('a plain item keeps its colours and the neutral layer', async () => {
        const { context, tab } = await open();
        try {
          const rest = await colours(item(tab, 'Edit'));
          assert.equal(rest.label, await resolve(tab, 'var(--muxui-item-color)'), 'at rest the label is the item colour');
          assert.equal(rest.icon, await resolve(tab, 'var(--muxui-semantic-content-secondary)'), 'and the icon the secondary colour');
          await item(tab, 'Edit').focus();
          assert.equal((await layerOn(tab, 'Edit')).background, await resolve(tab, 'var(--muxui-semantic-action-neutral-background-hover)', 'background-color'), 'focused, the layer is the neutral hover');
          const focusColour = await resolve(tab, 'var(--muxui-item-focus-color)');
          const focused = await colours(item(tab, 'Edit'));
          assert.deepEqual([focused.label, focused.icon], [focusColour, focusColour], 'and the label and icon take the item focus colour');
        } finally {
          await context.close();
        }
      });

      await t.test('in forced colours a danger item draws as any item', async () => {
        if (engine !== 'chromium') {
          t.diagnostic(`skipped in ${engine}: forced colours are emulated in Chromium only`);
          return;
        }
        const { context, tab } = await open();
        try {
          await tab.emulateMedia({ forcedColors: 'active' });
          const canvasText = await resolve(tab, 'CanvasText');
          const rest = await colours(item(tab, 'Delete'));
          assert.deepEqual([rest.label, rest.icon], [canvasText, canvasText], 'at rest it is CanvasText, as Edit is');
          assert.equal((await colours(item(tab, 'Edit'))).label, canvasText);
          assert.deepEqual(Object.values(await colours(item(tab, 'Block'))).slice(0, 2), [await resolve(tab, 'GrayText'), await resolve(tab, 'GrayText')], 'disabled, it is GrayText');
          await item(tab, 'Delete').focus();
          await tab.waitForFunction(() => document.querySelector('[aria-label="Post"] .muxui-menu__item[data-muxui-state-focused]')?.textContent === 'Delete');
          const focused = await colours(item(tab, 'Delete'));
          const highlightText = await resolve(tab, 'HighlightText');
          assert.deepEqual([focused.label, focused.icon], [highlightText, highlightText], 'focused, it is HighlightText');
          assert.equal(await item(tab, 'Delete').evaluate((node) => getComputedStyle(node).backgroundColor), await resolve(tab, 'Highlight', 'background-color'), 'on Highlight');
          assert.equal((await layer(tab)).display, 'none', 'and the focus layer is not drawn');
        } finally {
          await context.close();
        }
      });

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
