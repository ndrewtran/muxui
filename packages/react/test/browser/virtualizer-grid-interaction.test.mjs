import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { measureFocusRing, measureForcedSelection, measureSelectedContrast, measureSelectedPaint, pollUntil, settleMotion } from './grid-list-probes.mjs';
import { COUNT, DISABLED, withGrid } from './virtualizer-grid-fixture.mjs';

// Cross-engine proof for <Virtualizer layout="grid"> interaction: arrow keys, PageDown, PageUp, Home and End move
// by rendered position past unmounted and disabled cards, focus persists when its card scrolls away, pressing
// selects, nested controls never select, and the hover layer, ripple, focus ring, selected tint and forced
// colours paint on virtualized cards.
// The fixture, its `config` and the two page variants are in virtualizer-grid-fixture.mjs.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Virtualizer layout="grid" in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withGrid(engine, t, async ({ ltr, rtl }) => {
      // With four columns and 5 disabled, Left from 6 skips it for 4, and Up from 9 skips it for 1.
      for (const [name, tab, expected] of [
        ['left to right', ltr, [['ArrowRight', '1'], ['ArrowRight', '2'], ['ArrowDown', '6'], ['ArrowLeft', '4'], ['ArrowUp', '0'], ['ArrowDown', '4'], ['ArrowDown', '8'], ['ArrowDown', '16'], ['ArrowUp', '8'], ['ArrowRight', '9'], ['ArrowUp', '1']]],
        ['right to left', rtl, [['ArrowLeft', '1'], ['ArrowLeft', '2'], ['ArrowDown', '6'], ['ArrowRight', '4'], ['ArrowUp', '0'], ['ArrowDown', '4'], ['ArrowDown', '8'], ['ArrowDown', '16'], ['ArrowUp', '8'], ['ArrowLeft', '9'], ['ArrowUp', '1']]],
      ]) {
        await t.test(`arrow keys move by rendered position and skip disabled cards, ${name}`, async () => {
          await tab.open({ options: { minItemWidth: 180, maxColumns: 4 } });
          assert.equal((await tab.analysis()).columns, 4);
          const [first, second] = [await tab.row('0').boundingBox(), await tab.row('1').boundingBox()];
          assert.equal(second.x > first.x, name === 'left to right', 'the second card sits after the first in reading direction');
          await tab.enter();
          await tab.press(expected);
          assert.deepEqual(await tab.selected(), [], 'arrow navigation never selects');
          await tab.expectFocusInView('focus stays visible');
        });
      }

      for (const mode of ['bounded', 'page']) {
        await t.test(`repeated ArrowDown crosses virtualization boundaries in one column (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.enter();
          let current = 0;
          const mounted = new Set();
          for (let step = 1; step <= 36; step++) {
            current += 4;
            if (DISABLED.includes(current)) current += 4;
            await ltr.tab.keyboard.press('ArrowDown');
            await ltr.expectFocus(String(current), `ArrowDown ${step} reaches ${current}`);
            await ltr.expectFocusInView(`ArrowDown ${step}`);
            const { rows } = await ltr.snapshot();
            rows.forEach((row) => mounted.add(row.index));
          }
          assert.ok(mounted.size > 100, `the walk mounted and recycled ${mounted.size} different cards`);
          const { mounted: now, columns } = await ltr.analysis();
          assert.ok(now < 8 * columns, `${now} cards stay mounted after the walk`);
          await ltr.expectNoBlank('after the walk', { hit: true });
        });
      }

      for (const mode of ['bounded', 'page']) {
        await t.test(`PageDown, PageUp, Home, and End reach unmounted cards (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.enter();
          // PageUp and PageDown move focus a page, and React Aria scrolls toward it. Wait out that
          // scroll; the focus reveal then brings the card fully into view.
          const page = async (key, condition, argument) => {
            await ltr.tab.keyboard.press(key);
            await pollUntil(ltr.tab, condition, argument, { message: `${key} moves focus`, report: () => window.__focus(), timeout: 5000 });
            await ltr.settle();
            await ltr.expectFocusInView(key);
            const focused = Number(await ltr.focused());
            assert.equal(await ltr.tab.evaluate(() => document.activeElement.isConnected && document.activeElement.getAttribute('role') === 'row'), true, `${key} leaves a mounted card focused`);
            return focused;
          };
          const down = await page('PageDown', () => Number(window.__focus()) > 0);
          assert.ok(down >= 4 && down % 4 === 0, `PageDown stays in the first column and moves a page (card ${down})`);
          const further = await page('PageDown', (previous) => Number(window.__focus()) > previous, down);
          assert.ok(further > down && further % 4 === 0, `a second PageDown moves further (card ${further})`);
          const back = await page('PageUp', (previous) => Number(window.__focus()) < previous, further);
          assert.ok(back < further && back % 4 === 0, `PageUp moves back (card ${back})`);

          await ltr.tab.keyboard.press('End');
          await ltr.expectFocus(String(COUNT - 1), 'End focuses the last card');
          await ltr.expectFocusInView('End');
          await ltr.settle();
          assert.equal(await ltr.tab.evaluate(() => Boolean(document.activeElement.closest('[role="row"]')?.isConnected)), true, 'the last card is rendered');
          await ltr.expectNoBlank('at the end', { hit: true });
          await ltr.tab.keyboard.press('Home');
          await ltr.expectFocus('0', 'Home focuses the first card');
          // The first card is revealed; the row gap above it may stay scrolled out of view. Home's own
          // scroll lands over a few frames, so wait for the position, not for a fixed time.
          const { root } = await ltr.snapshot();
          const top = mode === 'page' ? 200 : root.rowGap + 1;
          await pollUntil(ltr.tab, (limit) => window.__scrollPosition() <= limit, top, {
            message: 'Home scrolls back to the top',
            report: () => ({ scroll: window.__scrollPosition(), focus: window.__focus() }),
            timeout: 5000,
          });
          await ltr.expectFocusInView('Home');
          await ltr.settle();
        });
      }

      for (const mode of ['bounded', 'page']) {
        await t.test(`focus persists when its card scrolls away, and ArrowDown continues from it (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.enter();
          await ltr.press([['ArrowRight', '1'], ['ArrowRight', '2'], ['ArrowDown', '6'], ['ArrowDown', '10']]);
          await ltr.expectFocusInView('before scrolling away');
          const handle = await ltr.tab.evaluateHandle(() => document.activeElement);
          await ltr.scrollTo('end');
          assert.equal(await ltr.tab.evaluate((node) => node === document.activeElement && node.isConnected, handle), true, 'the focused card stays mounted and focused far from the viewport');
          const { rows, view } = await ltr.snapshot();
          const away = rows.find((row) => row.index === 10);
          assert.ok(away && (away.bottom < view.top || away.top > view.bottom), 'card 10 is mounted outside the viewport');
          assert.ok(rows.length <= 8 * (await ltr.analysis()).columns, 'only the window and the focused card are mounted');
          await ltr.scrollTo(0);
          assert.equal(await ltr.focused(), '10', 'scrolling does not move focus');
          await ltr.tab.keyboard.press('ArrowDown');
          await ltr.expectFocus('14', 'ArrowDown continues from the focused card, not the scroll position');
          await ltr.expectFocusInView('after continuing');
        });
      }

      for (const config of [
        { selectionMode: 'single' },
        { selectionMode: 'multiple', controlled: true },
      ]) {
        const label = `${config.selectionMode}${config.controlled ? ' controlled' : ' uncontrolled'}`;
        await t.test(`pressing a card selects it and disabled cards do not (${label})`, async () => {
          await ltr.open({ ...config, options: { minItemWidth: 180, maxColumns: 4 } });
          const multiple = config.selectionMode === 'multiple';
          await ltr.card('1').click();
          assert.deepEqual(await ltr.selected(), ['1']);
          await ltr.card('2').click();
          assert.deepEqual(await ltr.selected(), multiple ? ['1', '2'] : ['2']);
          await ltr.card('2').click();
          assert.deepEqual(await ltr.selected(), multiple ? ['1'] : []);
          await ltr.resetEvents();
          const box = await ltr.card('5').boundingBox();
          await ltr.tab.mouse.click(box.x + 4, box.y + box.height / 2);
          assert.deepEqual(await ltr.events(), [], 'a disabled card runs no handler');
          assert.equal(await ltr.row('5').getAttribute('aria-disabled'), 'true');
          assert.deepEqual(await ltr.selected(), multiple ? ['1'] : []);

          // Selection belongs to the collection, not the mounted rows.
          await ltr.scrollTo('end');
          await ltr.scrollTo(0);
          assert.deepEqual(await ltr.selected(), multiple ? ['1'] : [], 'selection survives unmounting and remounting');
          if (config.controlled) {
            await ltr.resetEvents();
            await ltr.tab.evaluate(() => window.__setSelected(['3']));
            await ltr.settle();
            assert.deepEqual(await ltr.selected(), ['3'], 'a controlled selection follows its prop');
            assert.deepEqual(await ltr.events(), [], 'a prop change reports nothing');
          }
        });
      }

      for (const config of [
        { selectionMode: 'single' },
        { selectionMode: 'multiple', controlled: true },
        { selectionMode: 'single', withAction: true },
      ]) {
        const label = `${config.selectionMode}${config.controlled ? ' controlled' : ''}${config.withAction ? ' with onAction' : ''}`;
        await t.test(`nested Link and Button run only their own handler and never select (${label})`, async () => {
          await ltr.open({ ...config, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.enter();
          await ltr.press([['Tab', '0:a']]);
          await ltr.tab.keyboard.press('Enter');
          await ltr.press([['Tab', '0:button']]);
          await ltr.tab.keyboard.press('Enter');
          await ltr.tab.keyboard.press('Space');
          await ltr.row('1').locator('button').click();
          await ltr.row('1').locator('a').click();
          assert.deepEqual(await ltr.events(), [['link', '0'], ['button', '0'], ['button', '0'], ['button', '1'], ['link', '1']], 'only the pressed controls ran');
          assert.deepEqual(await ltr.selected(), [], 'nested controls leave selection unchanged');

          await ltr.card('2').click();
          const body = config.withAction ? [['action', '2']] : [['selection', '2']];
          assert.deepEqual((await ltr.events()).slice(5), body, 'pressing the card body runs the card action or selection');
          assert.deepEqual(await ltr.selected(), config.withAction ? [] : ['2']);
          await ltr.row('2').locator('button').click();
          await ltr.row('2').locator('a').click();
          assert.deepEqual((await ltr.events()).slice(5), [...body, ['button', '2'], ['link', '2']], 'nested controls in a pressed card run alone');
          assert.deepEqual(await ltr.selected(), config.withAction ? [] : ['2'], 'selection survives nested presses');
          // Moving focus through a card's controls never presses them.
          await ltr.tab.keyboard.press('Tab');
          await ltr.tab.keyboard.press('Tab');
          assert.equal((await ltr.events()).length, 5 + body.length + 2, 'moving focus never presses a control');
        });
      }

      await t.test('the hover layer follows the pointer between virtualized cards behind their content', async () => {
        await ltr.open({ options: { minItemWidth: 180, maxColumns: 4 } });
        for (const id of ['6', '1', '4']) {
          const box = await ltr.row(id).boundingBox();
          await ltr.tab.mouse.move(box.x + box.width / 2, box.y + 8);
          await pollUntil(ltr.tab, (card) => {
            const row = document.querySelector(`[role="row"]:has([data-card="${card}"])`).getBoundingClientRect();
            const layer = document.querySelector('.muxui-grid-list__hover');
            const rect = layer.getBoundingClientRect();
            return Number(getComputedStyle(layer).opacity) >= 0.99
              && ['left', 'top', 'width', 'height'].every((side) => Math.abs(rect[side] - row[side]) < 0.75);
          }, id, {
            message: `the hover layer settles on card ${id}`,
            report: (card) => ({ opacity: getComputedStyle(document.querySelector('.muxui-grid-list__hover')).opacity, layer: document.querySelector('.muxui-grid-list__hover').getBoundingClientRect().toJSON(), row: document.querySelector(`[role="row"]:has([data-card="${card}"])`).getBoundingClientRect().toJSON() }),
            timeout: 5000,
          });
        }
        // The layer sits under the cards: it is the lowest layer of the isolated GridList.
        assert.deepEqual(await ltr.tab.evaluate(() => {
          const root = document.querySelector('[role="grid"]');
          return [getComputedStyle(root).isolation, getComputedStyle(root.querySelector('.muxui-grid-list__hover')).zIndex];
        }), ['isolate', '-1']);
        // A hovered selected card keeps its selection style instead of the hover tint.
        await ltr.card('2').click();
        const box = await ltr.row('2').boundingBox();
        await ltr.tab.mouse.move(box.x + box.width / 2, box.y + 8);
        assert.equal(await ltr.tab.evaluate(() => getComputedStyle(document.querySelector('[role="row"][aria-selected="true"]')).backgroundImage), 'none');
      });

      await t.test('pressing a virtualized card draws a ripple inside it', async () => {
        await ltr.open({ options: { minItemWidth: 180, maxColumns: 4 } });
        const box = await ltr.row('1').boundingBox();
        await ltr.tab.mouse.move(box.x + 20, box.y + 20);
        await ltr.tab.mouse.down();
        try {
          await pollUntil(ltr.tab, () => {
            const row = document.querySelector('[role="row"]:has([data-card="1"])');
            const host = row.querySelector('.muxui-grid-list__ripple-host');
            if (!host || !host.querySelector('.muxui-grid-list__ripple')) return false;
            const [hostBox, rowBox] = [host.getBoundingClientRect(), row.getBoundingClientRect()];
            return ['left', 'top', 'width', 'height'].every((side) => Math.abs(hostBox[side] - rowBox[side]) < 0.75);
          }, undefined, {
            message: 'the ripple host covers exactly the pressed card',
            report: () => { const row = document.querySelector('[role="row"]:has([data-card="1"])'); return { host: row.querySelector('.muxui-grid-list__ripple-host')?.getBoundingClientRect().toJSON(), row: row.getBoundingClientRect().toJSON(), ripples: row.querySelectorAll('.muxui-grid-list__ripple').length }; },
          });
        } finally {
          await ltr.tab.mouse.up();
        }
        assert.deepEqual(await ltr.selected(), ['1']);
      });

      await t.test('disabled virtualized cards look disabled and take neither hover nor ripple', async () => {
        await ltr.open({ options: { minItemWidth: 180, maxColumns: 4 } });
        const box = await ltr.row('5').boundingBox();
        await ltr.tab.mouse.move(box.x + 20, box.y + 20);
        await ltr.tab.mouse.down();
        // A ripple or hover tint would fade in over a few frames, so look at every frame for 400ms
        // and keep the worst case, instead of trusting one sample.
        const worst = await ltr.tab.evaluate(() => new Promise((resolve) => {
          const row = document.querySelector('[role="row"]:has([data-card="5"])');
          const seen = { opacity: '', ripples: 0, hover: 0 };
          const started = performance.now();
          const tick = () => {
            seen.opacity = getComputedStyle(row).opacity;
            seen.ripples = Math.max(seen.ripples, row.querySelectorAll('.muxui-grid-list__ripple').length);
            seen.hover = Math.max(seen.hover, Number(getComputedStyle(document.querySelector('.muxui-grid-list__hover')).opacity));
            if (performance.now() - started >= 400) resolve(seen);
            else requestAnimationFrame(tick);
          };
          tick();
        }));
        await ltr.tab.mouse.up();
        assert.deepEqual([worst.opacity, worst.ripples], ['0.45', 0]);
        // A hover layer can start its fade for a frame, which is under half a percent of opacity, so allow that much.
        assert.ok(worst.hover < 0.05, `the hover layer stays hidden over a disabled card (peaked at ${worst.hover} opacity)`);
      });

      await t.test('a keyboard-focused card shows an unclipped focus ring, selected or not', async () => {
        await ltr.open({ options: { minItemWidth: 180, maxColumns: 4 } });
        await ltr.enter();
        const ring = { focusVisible: true, painted: true, insideRoot: true, clippedBy: [] };
        for (const [key, card] of [['', '0'], ['ArrowRight', '1'], ['ArrowRight', '2'], ['ArrowRight', '3'], ['ArrowDown', '7'], ['ArrowDown', '11'], ['ArrowDown', '15'], ['ArrowLeft', '14']]) {
          if (key) await ltr.tab.keyboard.press(key);
          await ltr.expectFocus(card);
          await ltr.expectFocusInView(`card ${card}`);
          assert.deepEqual(await ltr.tab.evaluate(measureFocusRing), ring, `card ${card} ring`);
        }
        await ltr.tab.keyboard.press('Space');
        await pollUntil(ltr.tab, () => document.activeElement.getAttribute('aria-selected') === 'true', undefined, { message: 'Space selects the focused card', report: () => ({ focus: window.__focus(), selected: window.__selected() }) });
        assert.deepEqual(await ltr.tab.evaluate(measureFocusRing), ring, 'a selected, focused card keeps its ring');
        const shadows = await ltr.tab.evaluate(() => getComputedStyle(document.activeElement).boxShadow.split(/,(?![^(]*\))/u).length);
        assert.equal(shadows, 2, 'the focus halo and the selection ring layer together');
      });

      for (const scheme of ['light', 'dark']) {
        await t.test(`selected cards keep nested link text at 4.5:1 and show a tint with an inset ring (${scheme})`, async () => {
          await ltr.open({ options: { minItemWidth: 180, maxColumns: 4 } }, { scheme });
          await ltr.card('1').click();
          await ltr.tab.mouse.move(0, 0);
          const selector = '[role="row"][aria-selected="true"]';
          // The background fades in; wait for it to stop moving before sampling.
          await settleMotion(ltr.tab.locator(selector));
          const contrast = await ltr.tab.evaluate(measureSelectedContrast, selector);
          assert.equal(contrast.opaque, true, 'the effective background is opaque');
          assert.ok(contrast.ratio >= 4.5, `${scheme} contrast ${contrast.ratio.toFixed(2)}:1 of ${contrast.text} on ${contrast.background}`);
          const painted = await ltr.tab.evaluate(measureSelectedPaint, selector);
          for (const [property, [actual, expected]] of Object.entries(painted)) assert.equal(actual, expected, `${property} uses the selection tokens`);
        });
      }

      await t.test('in forced colors a selected card uses Highlight, and its focus ring and nested link use HighlightText', async () => {
        const selector = '[role="row"][aria-selected="true"]';
        await ltr.open({ options: { minItemWidth: 180, maxColumns: 4 } });
        await ltr.tab.emulateMedia({ forcedColors: 'active' });
        try {
          await ltr.card('1').click();
          // Tab returns to the card that was last focused.
          await ltr.tab.locator('#before').focus();
          await ltr.tab.keyboard.press('Tab');
          await ltr.expectFocus('1', 'Tab returns to the selected card');
          await settleMotion(ltr.tab.locator(selector));
          for (const [property, [actual, expected]] of Object.entries(await ltr.tab.evaluate(measureForcedSelection, selector))) assert.equal(actual, expected, property);
        } finally {
          await ltr.tab.emulateMedia({ forcedColors: 'none' });
        }
      });
    });
  });
}
