import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { changes, openSheet, paintsOf, readClose, readSheet, slowDrag, tokenColour, VIEWPORT, waitForRest, withSheet } from './dialog-sheet-probes.mjs';

// Cross-engine proof of how Dialog's sheet reads: the close button stays a 44 pixel target with a small root font
// and at the logical end, the stylesheet pads it by every safe-area inset, the grip, title and close button read
// in light and dark, forced colours keep it opaque in system colours, and reduced motion places it at once with
// no grip and no drag. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs). Forced colours can
// be emulated in Chromium only, so that case says so in the others, and no engine here can set the safe-area
// insets, so their case proves only that the stylesheet declares them.

for (const engine of browserEngines()) {
  test(`a Dialog presented as a sheet rests on the bottom edge, drags to dismiss, and keeps the Dialog contract in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withSheet(engine, async ({ withPage }) => {
      for (const dir of ['ltr', 'rtl']) {
        await t.test(`in ${dir} with a 12 pixel root font, the close button stays a 44 pixel target inside the panel and the top band reaches its foot`, () => withPage({ dir }, async (page) => {
          await page.evaluate(() => { document.documentElement.style.fontSize = '12px'; });
          await openSheet(page);
          const close = await readClose(page);
          assert.deepEqual([close.target.width, close.target.height].map(Math.round), [44, 44], 'the target keeps 44 pixels');
          assert.ok(close.target.top >= 0 && close.target.end >= 0, `the target stays inside the panel: ${JSON.stringify(close.target)}`);
          assert.ok(Math.abs(close.band - (close.target.top + close.target.height)) < 0.5, `the band reaches the target's foot: ${close.band}`);
        }));
      }

      for (const dir of ['ltr', 'rtl']) {
        await t.test(`in ${dir}, the close button is a 44 pixel target at the logical end, clear of the title, and each safe-area inset pads its own side`, () => withPage({ dir }, async (page) => {
          await openSheet(page);
          const geometry = () => page.evaluate(() => {
            const panel = document.querySelector('.muxui-dialog');
            const close = panel.querySelector('.muxui-dialog__close').getBoundingClientRect();
            const title = panel.querySelector('.muxui-dialog__title');
            const range = document.createRange();
            range.selectNodeContents(title);
            const text = range.getBoundingClientRect();
            const box = panel.getBoundingClientRect();
            const side = (node, name) => Number.parseFloat(getComputedStyle(node).getPropertyValue(`padding-${name}`));
            return {
              close: { width: close.width, height: close.height, left: close.left - box.left, right: box.right - close.right },
              overlaps: close.left < text.right && close.right > text.left && close.top < text.bottom && close.bottom > text.top,
              middle: box.width / 2,
              // How far the title's text box sits from each side of the panel.
              titleLeft: side(panel, 'left') + side(title, 'left'),
              titleRight: side(panel, 'right') + side(title, 'right'),
            };
          });
          const plain = await geometry();
          assert.deepEqual([Math.round(plain.close.width), Math.round(plain.close.height)], [44, 44], 'the close button is a 44 by 44 target');
          const end = dir === 'rtl' ? plain.close.left : plain.close.right;
          assert.ok(end < plain.middle - 22, `the close button sits at the logical end: ${JSON.stringify(plain.close)}`);
          assert.equal(plain.overlaps, false, 'the close button leaves the title clear');
          // Chromium alone can stand in safe-area insets: a 60 pixel inset on the left, as on a phone held sideways, and a home indicator.
          if (engine !== 'chromium') return;
          await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 34, left: 60 } });
          const inset = await geometry();
          assert.ok(inset.titleLeft >= 60 && inset.titleRight < 60, `the left inset pads the left and only the left: ${inset.titleLeft} left, ${inset.titleRight} right`);
          assert.equal(inset.overlaps, false, 'the close button still leaves the title clear');
          if (dir === 'rtl') assert.ok(inset.close.left >= 60, `the close button clears the left inset: ${inset.close.left}`);
          const bottom = await page.evaluate(() => {
            const panel = document.querySelector('.muxui-dialog');
            panel.scrollTop = panel.scrollHeight;
            for (const node of panel.querySelectorAll('.muxui-dialog__content')) node.scrollTop = node.scrollHeight;
            const last = document.querySelector('#rows li:last-child').getBoundingClientRect();
            return panel.getBoundingClientRect().bottom - last.bottom;
          });
          assert.ok(bottom >= 34, `the bottom inset pads the end of the sheet: ${bottom}`);
        }));
      }

      // No engine here can set env(safe-area-inset-*), so this proves only that the shipped stylesheet declares them.
      await t.test('the shipped stylesheet bounds the sheet by the visual viewport and pads it by every safe-area inset', () => withPage({}, async (page) => {
        const declarations = await page.evaluate(() => {
          const texts = [];
          const walk = (rules) => {
            for (const rule of rules) {
              if (rule.cssRules) walk(rule.cssRules);
              if (rule.selectorText?.includes('data-muxui-presentation="sheet"')) texts.push(rule.style.cssText);
            }
          };
          for (const sheet of document.styleSheets) walk(sheet.cssRules);
          return texts.join(' ');
        });
        for (const side of ['top', 'right', 'bottom', 'left']) assert.match(declarations, new RegExp(`env\\(safe-area-inset-${side}`, 'u'), `the sheet reads safe-area-inset-${side}`);
        assert.match(declarations, /var\(--visual-viewport-height/u, 'the sheet reads the visual viewport height');
      }));

      for (const scheme of ['light', 'dark']) {
        await t.test(`in ${scheme}, the grip reads at rest, on hover and while dragging, and the title and close button read`, () => withPage({ scheme }, async (page) => {
          await openSheet(page);
          // The press on the trigger leaves the pointer where the grip now is, and some engines hover it without a move.
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          const faint = await tokenColour(page, '--muxui-semantic-content-faint');
          await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, faint);
          const rest = await paintsOf(page);
          // The backdrop's scrim fade can end a frame after the sheet settles, so the scrim is awaited.
          const scrim = await tokenColour(page, '--muxui-semantic-overlay-scrim');
          await page.waitForFunction((colour) => {
            const backdrop = getComputedStyle(document.querySelector('.muxui-dialog__backdrop'));
            return backdrop.backgroundColor === colour && backdrop.opacity === '1';
          }, scrim);
          assert.ok(rest.grip >= 3, `the resting grip has 3:1 with the sheet: ${rest.grip}`);
          assert.ok(rest.close >= 3, `the close icon has 3:1 with the sheet: ${rest.close}`);
          assert.ok(rest.title >= 4.5, `the title has 4.5:1 with the sheet: ${rest.title}`);
          await page.locator('.muxui-dialog__grip').hover();
          const hover = await tokenColour(page, '--muxui-semantic-content-muted');
          await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, hover);
          assert.ok((await paintsOf(page)).grip >= 3, 'the hovered grip has 3:1 with the sheet');
          await page.mouse.down();
          await page.mouse.move(VIEWPORT.width / 2, (await page.locator('.muxui-dialog__grip').boundingBox()).y + 40, { steps: 2 });
          const pressed = await tokenColour(page, '--muxui-semantic-content-default');
          await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, pressed);
          assert.notEqual(pressed, hover, 'dragging reads apart from hover');
          assert.ok((await paintsOf(page)).grip >= 3, 'the dragged grip has 3:1 with the sheet');
          // Held still past the speed window, the release is slow and short of the distance, so the sheet stays.
          await page.waitForTimeout(150);
          await page.mouse.up();
          await waitForRest(page);
        }));
      }

      await t.test('under forced colours the sheet stays opaque in system colours, and its grip and close button follow them', { skip: engine === 'chromium' ? false : 'forced colours are emulated in Chromium only' }, () => withPage({ forcedColors: 'active' }, async (page) => {
        await openSheet(page);
        // The sheet slides in under the pointer that pressed the trigger, so the pointer leaves the grip first.
        await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
        await page.waitForFunction(() => !document.querySelector('.muxui-dialog__grip').matches(':hover'));
        const forced = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          let opacity = 1;
          for (let node = panel; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
          const system = (name, property = 'color') => {
            const probe = document.createElement('div');
            probe.style.setProperty(property, name);
            probe.style.forcedColorAdjust = 'none';
            document.body.append(probe);
            const value = getComputedStyle(probe).getPropertyValue(property);
            probe.remove();
            return value;
          };
          return {
            opacity,
            scrim: getComputedStyle(panel.closest('.muxui-dialog__backdrop')).backgroundColor,
            surface: getComputedStyle(panel).backgroundColor,
            canvas: system('Canvas', 'background-color'),
            grip: getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor,
            canvasText: system('CanvasText'),
            close: getComputedStyle(document.querySelector('.muxui-dialog__close')).color,
            buttonText: system('ButtonText'),
            buttonFace: system('ButtonFace', 'background-color'),
            highlight: system('Highlight'),
          };
        });
        assert.equal(forced.opacity, 1, 'the sheet and its backdrop keep full opacity');
        assert.notEqual(forced.scrim, 'rgba(0, 0, 0, 0)', `the backdrop still dims the page: ${forced.scrim}`);
        assert.equal(forced.surface, forced.canvas, 'the sheet is Canvas');
        assert.equal(forced.grip, forced.canvasText, 'the grip is CanvasText');
        assert.equal(forced.close, forced.buttonText, 'the close icon is ButtonText');
        await page.locator('.muxui-dialog__grip').hover();
        await page.waitForFunction((colour) => getComputedStyle(document.querySelector('.muxui-dialog__grip'), '::before').backgroundColor === colour, forced.highlight);
        await page.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const ring = await page.locator('.muxui-dialog__close').evaluate((node) => {
          const circle = getComputedStyle(node.querySelector('.muxui-icon-button__icon'));
          return { target: getComputedStyle(node).outlineStyle, style: circle.outlineStyle, width: Number.parseFloat(circle.outlineWidth), colour: circle.outlineColor, offset: Number.parseFloat(circle.outlineOffset), edge: circle.borderTopColor, fill: circle.backgroundColor };
        });
        assert.equal(ring.target, 'none', 'the target draws no outline of its own');
        assert.ok(ring.style === 'solid' && ring.width >= 2 && ring.colour === forced.highlight, `the focused close button's circle shows a system outline: ${JSON.stringify(ring)}`);
        assert.deepEqual([ring.edge, ring.fill], [forced.buttonText, forced.buttonFace], 'the circle is a ButtonText edge on ButtonFace');
        // The outline sits outside the circle by its offset and width; that box stays inside the panel's clip.
        const close = await readClose(page);
        const extent = ring.offset + ring.width;
        assert.ok(close.circle.top - extent >= 0 && close.circle.end - extent >= 0, `the system outline is not clipped: ${JSON.stringify(close.circle)}`);
      }));

      await t.test('reduced motion places the sheet at once with no grip bar and no fade, and turns the drag off', () => withPage({ reducedMotion: 'reduce' }, async (page) => {
        await page.locator('#trigger').click();
        await page.locator('.muxui-dialog').waitFor();
        const placed = await page.evaluate(() => {
          const panel = document.querySelector('.muxui-dialog');
          const backdrop = panel.closest('.muxui-dialog__backdrop');
          return {
            y: getComputedStyle(panel).getPropertyValue('--muxui-modal-y'),
            reduced: panel.hasAttribute('data-muxui-motion-reduced'),
            grip: getComputedStyle(panel.querySelector('.muxui-dialog__grip'), '::before').display,
            transition: getComputedStyle(backdrop).transitionDuration,
          };
        });
        assert.deepEqual(placed, { y: '', reduced: true, grip: 'none', transition: '0s' }, 'the sheet is at rest at once, with no grip bar and no backdrop fade');
        await slowDrag(page, '.muxui-dialog__title', 200);
        const sheet = await readSheet(page);
        assert.deepEqual([sheet.y, sheet.dragging], [0, false], 'the title does not drag the sheet');
        assert.equal(await page.locator('.muxui-dialog').count(), 1);
        await page.keyboard.press('Escape');
        await page.locator('.muxui-dialog__backdrop').waitFor({ state: 'detached', timeout: 2_000 });
      }));

      await t.test('a reduction that arrives during a drag ends it and puts the sheet at rest', () => withPage({}, async (page) => {
        await openSheet(page);
        await slowDrag(page, '.muxui-dialog__grip', 120, { release: false });
        assert.equal((await readSheet(page)).dragging, true);
        await page.locator('#sheet-scope').evaluate((node) => node.setAttribute('data-muxui-motion', 'reduced'));
        await waitForRest(page);
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'the release after the reduction does not dismiss');
        assert.equal(await page.locator('.muxui-dialog__grip').evaluate((node) => getComputedStyle(node, '::before').display), 'none', 'the grip bar goes with the drag');
        assert.deepEqual(await changes(page), [true]);
      }));
    });
  });
}
