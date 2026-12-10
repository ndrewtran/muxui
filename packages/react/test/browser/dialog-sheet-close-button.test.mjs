import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { browserEngines } from './harness.mjs';
import { changes, circleFill, openSheet, readClose, readSheet, tokenColour, VIEWPORT, waitForClosed, waitForFocus, withSheet, xOnCircle } from './dialog-sheet-probes.mjs';

// Cross-engine proof of Dialog's sheet presentation, its opening and its close button: it opens after hydration
// on the bottom edge, sliding up without fading, and its visible, named close button is a small circle in a 44
// pixel target in either direction, takes the neutral fills and 3:1 for its X in each scheme and theme, and
// changes fill at once under reduced motion; a centred Dialog keeps its own close button.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a Dialog presented as a sheet rests on the bottom edge, drags to dismiss, and keeps the Dialog contract in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withSheet(engine, async ({ withPage }) => {
      await t.test('server markup holds only the trigger, and the sheet opens after hydration on the bottom edge, sliding up without fading', () => withPage({}, async (page) => {
        assert.equal(await page.locator('.muxui-dialog').count(), 0, 'no sheet in the server markup or before opening');
        const entry = await recordFrames(page, () => {
          const panel = document.querySelector('.muxui-dialog');
          const backdrop = document.querySelector('.muxui-dialog__backdrop');
          if (!panel || !backdrop) return null;
          let opacity = 1;
          for (let node = panel; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
          return { y: Number.parseFloat(getComputedStyle(panel).getPropertyValue('--muxui-modal-y')) || 0, opacity };
        });
        await openSheet(page);
        const frames = await entry.stop();
        assert.ok(frames.some(({ y }) => y > 40), `the sheet starts below rest: ${JSON.stringify(frames.slice(0, 4))}`);
        assert.ok(frames.every(({ opacity }) => opacity === 1), 'the sheet and its backdrop never fade while it slides');
        const sheet = await readSheet(page);
        assert.ok(Math.abs(sheet.bottom - VIEWPORT.height) < 1, `the sheet rests on the bottom edge: ${JSON.stringify(sheet)}`);
        assert.ok(sheet.left <= 0.5 && sheet.right >= VIEWPORT.width - 0.5, 'a phone-width sheet spans the viewport');
        assert.ok(sheet.top >= 20, 'the tallest sheet leaves a strip of backdrop above it');
        const shape = await page.locator('.muxui-dialog').evaluate((node) => {
          const style = getComputedStyle(node);
          return { start: Number.parseFloat(style.borderTopLeftRadius), end: Number.parseFloat(style.borderBottomLeftRadius), presentation: node.dataset.muxuiPresentation, backdrop: node.closest('.muxui-dialog__backdrop').dataset.muxuiPresentation };
        });
        assert.ok(shape.start > 0 && shape.end === 0, 'only the top corners are rounded');
        assert.deepEqual([shape.presentation, shape.backdrop], ['sheet', 'sheet'], 'the panel and the backdrop reflect the presentation');
        assert.equal(sheet.focusInside, true, 'opening moves focus into the sheet');
        const grip = await page.locator('.muxui-dialog__grip').evaluate((node) => ({ hidden: node.getAttribute('aria-hidden'), tabIndex: node.tabIndex, height: node.getBoundingClientRect().height }));
        assert.deepEqual([grip.hidden, grip.tabIndex], ['true', -1], 'the grip is hidden from assistive technology and takes no focus');
        assert.ok(grip.height >= 24, 'the grip is a row of its own');
        assert.equal(await page.getByRole('dialog', { name: 'Filters' }).count(), 1, 'the sheet is a dialog named by its title');
      }));

      await t.test('a visible, named close button closes the sheet and returns focus to the trigger', () => withPage({}, async (page) => {
        await openSheet(page);
        const close = page.getByRole('button', { name: 'Close dialog' });
        const shown = await close.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return { width: rect.width, height: rect.height, inside: rect.top >= 0 && rect.bottom <= innerHeight, onTop: node.contains(hit), inPanel: node.closest('.muxui-dialog') !== null };
        });
        assert.ok(shown.width >= 24 && shown.height >= 24 && shown.inside && shown.onTop && shown.inPanel, `the close button is visible and reachable: ${JSON.stringify(shown)}`);
        await close.hover();
        assert.equal(await close.getAttribute('data-muxui-state-hovered'), 'true', 'the close button shows hover');
        await page.mouse.down();
        assert.equal(await close.getAttribute('data-muxui-state-pressed'), 'true', 'the close button shows its press');
        await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
        await page.mouse.up();
        assert.equal(await page.locator('.muxui-dialog').count(), 1, 'a press released off the close button keeps the sheet open');
        await close.click();
        await waitForClosed(page);
        await waitForFocus(page, 'trigger');
        assert.equal((await changes(page)).at(-1), false);
      }));

      for (const dir of ['ltr', 'rtl']) {
        await t.test(`in ${dir}, at a 1rem, 2rem and 3rem radius the close button is a small circle centred in its 44 pixel target, clear of the corner, with an unclipped ring, a 24 pixel X and the grip's bar level with it`, (st) => withPage({ dir }, async (page) => {
          await openSheet(page);
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          // A keyboard focus, so the circle draws its ring.
          await page.getByRole('button', { name: 'Close dialog' }).focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          for (const radius of ['1rem', '2rem', '3rem']) {
            const close = await readClose(page, radius);
            st.diagnostic(`${dir} ${radius}: ${JSON.stringify(close)}`);
            const at = `${radius}: ${JSON.stringify(close)}`;
            assert.deepEqual([close.target.width, close.target.height].map(Math.round), [44, 44], `the target is 44 by 44 at ${at}`);
            assert.ok(Math.abs(close.circle.width - close.small) < 0.1 && Math.abs(close.circle.height - close.small) < 0.1, `the circle is the small control size at ${at}`);
            assert.ok(close.circle.offset.every((offset) => Math.abs(offset) < 0.1), `the circle is centred in the target at ${at}`);
            assert.ok(Math.abs(close.circle.top - close.circle.end) < 0.1, `the circle is inset as far from the top as from the logical end at ${at}`);
            assert.ok(close.circle.top >= close.radius * (1 - Math.SQRT1_2), `the circle's inset clears the radius at ${at}`);
            assert.equal(close.circleClear, true, `the circle's box clears the corner curve at ${at}`);
            assert.ok(close.ring.spread >= 4, `the circle draws the focus ring at ${at}`);
            assert.equal(close.targetShadow, 'none', `the target draws no ring of its own at ${at}`);
            assert.equal(close.ring.inBox, true, `the ring's whole box is inside the panel's clip at ${at}`);
            assert.equal(close.ring.clear, true, `the ring clears the corner curve at ${at}`);
            assert.deepEqual(close.x, [24, 24], `the X is 24 pixels at ${at}`);
            assert.ok(Math.abs(close.bar - close.circle.centre) < 0.5, `the grip's bar is level with the circle's centre at ${at}`);
            assert.ok(Math.abs(close.band - (close.target.top + close.target.height)) < 0.5, `the band reaches the target's foot at ${at}`);
            assert.ok(Math.abs(close.scrollPadding - close.band) < 0.5, `the scroll padding is the band's height at ${at}`);
          }
        }));
      }

      for (const scheme of ['light', 'dark']) {
        await t.test(`in ${scheme}, the close circle rests on the neutral action fill, takes the neutral pressed fill on hover and the pressed surface on a press, and the target stays clear`, () => withPage({ scheme }, async (page) => {
          await openSheet(page);
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          const fills = {
            rest: await tokenColour(page, '--muxui-semantic-action-neutral-background'),
            hover: await tokenColour(page, '--muxui-semantic-action-neutral-background-pressed'),
            pressed: await tokenColour(page, '--muxui-semantic-surface-pressed'),
          };
          assert.equal(new Set(Object.values(fills)).size, 3, `the three fills differ: ${JSON.stringify(fills)}`);
          const close = page.locator('.muxui-dialog__close');
          const targetFill = () => close.evaluate((node) => getComputedStyle(node).backgroundColor);
          assert.equal(await close.evaluate((node) => getComputedStyle(node).borderTopLeftRadius), '0px', 'the target is square, so a press in its corners reaches it');
          assert.equal((await circleFill(page, fills.rest)).fill, fills.rest);
          assert.equal(await targetFill(), 'rgba(0, 0, 0, 0)', 'the target is clear at rest');
          await close.hover();
          assert.equal((await circleFill(page, fills.hover)).fill, fills.hover);
          assert.equal(await targetFill(), 'rgba(0, 0, 0, 0)', 'the target is clear on hover');
          await page.mouse.down();
          assert.equal((await circleFill(page, fills.pressed)).fill, fills.pressed);
          assert.equal(await targetFill(), 'rgba(0, 0, 0, 0)', 'the target is clear while pressed');
          await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
          await page.mouse.up();
          assert.equal(await page.locator('.muxui-dialog').count(), 1);
        }));
      }

      for (const theme of [undefined, 'standard-harbour']) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`in ${scheme}${theme ? ` with ${theme}` : ''}, the close button's X has 3:1 with its circle at rest, on hover and while pressed`, (st) => withPage({ scheme, theme }, async (page) => {
            await openSheet(page);
            await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
            const fills = [
              ['rest', '--muxui-semantic-action-neutral-background'],
              ['hover', '--muxui-semantic-action-neutral-background-pressed'],
              ['pressed', '--muxui-semantic-surface-pressed'],
            ];
            const ratios = {};
            for (const [state, token] of fills) {
              if (state === 'hover') await page.locator('.muxui-dialog__close').hover();
              if (state === 'pressed') await page.mouse.down();
              await circleFill(page, await tokenColour(page, token));
              ratios[state] = await xOnCircle(page);
            }
            await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 4);
            await page.mouse.up();
            st.diagnostic(`${scheme} ${theme ?? 'default'}: ${JSON.stringify(ratios)}`);
            for (const [state, ratio] of Object.entries(ratios)) assert.ok(ratio >= 3, `the X has 3:1 with the circle ${state === 'rest' ? 'at rest' : state === 'hover' ? 'on hover' : 'while pressed'}: ${JSON.stringify(ratios)}`);
          }));
        }
      }

      await t.test('the close circle changes its fill with a transition, and at once under reduced motion from the media query or a reduced ancestor', async () => {
        await withPage({}, async (page) => {
          await openSheet(page);
          assert.notEqual((await circleFill(page)).transition, '0s', 'full motion eases the fill');
        });
        await withPage({ reducedMotion: 'reduce' }, async (page) => {
          await page.locator('#trigger').click();
          await page.locator('.muxui-dialog').waitFor();
          assert.equal((await circleFill(page)).transition, '0s', 'the media query drops the transition');
        });
        await withPage({}, async (page) => {
          await page.locator('#sheet-scope').evaluate((node) => node.setAttribute('data-muxui-motion', 'reduced'));
          await openSheet(page);
          assert.equal(await page.locator('.muxui-dialog').evaluate((node) => node.hasAttribute('data-muxui-motion-reduced')), true);
          assert.equal((await circleFill(page)).transition, '0s', 'a reduced ancestor drops the transition');
        });
      });

      await t.test('a centred Dialog keeps its own close button: a 32 pixel ghost button with a 16 pixel X, no circle, and the ring on the button', () => withPage({}, async (page) => {
        await page.evaluate(() => window.__muxuiSheet.setProps({ presentation: 'center' }));
        await page.locator('#trigger').click();
        await page.locator('.muxui-dialog').waitFor();
        await page.mouse.move(4, 4);
        await page.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const modal = await page.locator('.muxui-dialog__close').evaluate((node) => {
          // Layout sizes, which the panel's entry scale does not change.
          const icon = node.querySelector('.muxui-icon-button__icon');
          const x = getComputedStyle(node.querySelector('.muxui-dialog__close-icon'));
          return {
            presentation: node.closest('.muxui-dialog').dataset.muxuiPresentation,
            target: [node.offsetWidth, node.offsetHeight],
            x: [x.width, x.height],
            icon: { fill: getComputedStyle(icon).backgroundColor, radius: getComputedStyle(icon).borderTopLeftRadius, shadow: getComputedStyle(icon).boxShadow },
            ring: getComputedStyle(node).boxShadow,
            colour: getComputedStyle(node).color,
          };
        });
        const grey = await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.color = 'var(--muxui-semantic-color-neutral-default-60)';
          document.querySelector('.muxui-dialog').append(probe);
          const colour = getComputedStyle(probe).color;
          probe.remove();
          return colour;
        });
        assert.deepEqual({ ...modal, ring: undefined }, { presentation: 'center', target: [32, 32], x: ['16px', '16px'], icon: { fill: 'rgba(0, 0, 0, 0)', radius: '0px', shadow: 'none' }, ring: undefined, colour: grey });
        assert.notEqual(modal.ring, 'none', 'the button itself draws the focus ring');
      }));
    });
  });
}
