import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines, withDeadline } from './harness.mjs';
import { pollUntil } from './grid-list-probes.mjs';
import { COUNT, withGrid } from './virtualizer-grid-fixture.mjs';

// Cross-engine proof for <Virtualizer layout="grid"> under scroll and resize: columns recompute without losing focus
// or overflowing, fast scroll jumps never leave a blank slot, small and changing collections keep their last row
// sound, and the reveal window never pulls back a scroll the user made.
// The fixture, its `config` and the two page variants are in virtualizer-grid-fixture.mjs.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Virtualizer layout="grid" in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withGrid(engine, t, async ({ driver, ltr }) => {
      // A page that stops producing animation frames (#588) must still settle, or give up on time, from the timer readings;
      // a page that keeps changing must not settle, with frames or without.
      await t.test('the settle wait settles and gives up on time when frames stop, and never settles while the grid changes', async () => {
        await ltr.open({ options: { minItemWidth: 180 } });
        const outcome = await withDeadline(ltr.tab.evaluate(async () => {
          const changing = async () => {
            const row = document.body.appendChild(document.createElement('div'));
            row.setAttribute('role', 'row');
            let key = 0;
            let active = true;
            const change = () => row.setAttribute('data-key', String(key++));
            // Change on every frame as well as on the timer: a fast frame rate otherwise sees six quiet frames between ticks.
            const timer = setInterval(change, 20);
            const everyFrame = () => { if (active) { change(); requestAnimationFrame(everyFrame); } };
            requestAnimationFrame(everyFrame);
            const started = performance.now();
            const failure = await window.__settled({ giveUp: 600 }).then(() => null, (error) => error.message);
            active = false;
            clearInterval(timer);
            row.remove();
            return { failure, after: Math.round(performance.now() - started) };
          };
          const withFrames = await changing();
          const original = window.requestAnimationFrame;
          window.requestAnimationFrame = () => 0;
          try {
            const started = performance.now();
            await window.__settled();
            return { withFrames, settledWithoutFrames: Math.round(performance.now() - started), withoutFrames: await changing() };
          } finally {
            window.requestAnimationFrame = original;
          }
        }), 10_000, 'the settle wait on a page with no frames');
        assert.ok(outcome.settledWithoutFrames < 1000, `a still grid settles without frames (${outcome.settledWithoutFrames} ms)`);
        for (const [label, { failure, after }] of [['with frames', outcome.withFrames], ['without frames', outcome.withoutFrames]]) {
          assert.match(failure ?? 'settled', /never settled/u, `a changing grid does not settle ${label}`);
          assert.ok(after < 1500, `the give-up runs on time ${label} (${after} ms)`);
        }
      });

      for (const mode of ['bounded', 'page']) {
        await t.test(`resizing the viewport and container recomputes columns without losing focus or overflowing (${mode})`, async () => {
          const resizing = await driver('en-US', 'ltr', { width: 1280, height: 700 });
          await resizing.open({ mode, options: { minItemWidth: 180 } });
          await resizing.enter();
          await resizing.tab.keyboard.press('ArrowRight');
          await resizing.tab.keyboard.press('ArrowRight');
          await resizing.tab.keyboard.press('ArrowDown');
          const focusId = await resizing.focused();
          const handle = await resizing.tab.evaluateHandle(() => document.activeElement);
          const reflow = async (apply, wanted, label) => {
            const before = (await resizing.analysis()).columns;
            await apply();
            await pollUntil(resizing.tab, ({ before: previous, wanted: expectation }) => {
              const { rows } = window.__snapshot();
              const columns = new Set(rows.map((row) => Math.round(row.left))).size;
              return expectation === 'fewer' ? columns < previous : columns > previous;
            }, { before, wanted }, {
              message: `${label}: the grid reflows to ${wanted} columns than ${before}`,
              report: () => ({ columns: new Set(window.__snapshot().rows.map((row) => Math.round(row.left))).size, container: document.getElementById('frame').getBoundingClientRect().width }),
              timeout: 5000,
            });
            await resizing.settle();
            const after = (await resizing.analysis()).columns;
            assert.equal(await resizing.tab.evaluate((node) => node === document.activeElement, handle), true, `${label}: the focused element stays the active element`);
            assert.equal(await resizing.focused(), focusId);
            await resizing.expectTidy(label);
            await resizing.expectNoBlank(label, { hit: true });
          };
          await reflow(() => resizing.tab.setViewportSize({ width: 700, height: 700 }), 'fewer', 'narrower viewport');
          await reflow(() => resizing.tab.evaluate(() => { document.getElementById('frame').style.inlineSize = '380px'; }), 'fewer', 'narrower container');
          await reflow(() => resizing.tab.evaluate(() => { document.getElementById('frame').style.inlineSize = ''; }), 'more', 'wider container');
          await reflow(() => resizing.tab.setViewportSize({ width: 1280, height: 700 }), 'more', 'wider viewport');
          // The last row is partial at every column count, so reflowing at the end re-fits it.
          await resizing.scrollTo('end');
          await reflow(() => resizing.tab.setViewportSize({ width: 700, height: 700 }), 'fewer', 'narrower viewport at the end');
          await resizing.tab.context().close();
        });
      }

      for (const mode of ['bounded', 'page']) {
        await t.test(`fast scroll jumps never leave a blank slot or clipped card (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180 } });
          for (const target of [0.9, 0.1, 0.55, 'end', 0.3, 0, 0.7]) {
            await ltr.tab.evaluate((value) => window.__scrollTo(value), target);
            // One frame after the jump, before measured rows have settled.
            await withDeadline(ltr.tab.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))), 5000, `two frames after jumping to ${target}`);
            await ltr.expectNoBlank(`right after jumping to ${target}`);
            await ltr.settle();
            await ltr.expectNoBlank(`once settled at ${target}`, { hit: true });
            await ltr.expectTidy(`at ${target}`);
          }
        });
      }

      // A collection smaller than its column count, and one whose last row is partial, must mount only real cards.
      for (const mode of ['bounded', 'page']) {
        for (const count of [1, 7]) {
          await t.test(`${count} card${count === 1 ? '' : 's'} at four columns scroll and reach the last card with End (${mode})`, async () => {
            await ltr.open({ mode, count, options: { minItemWidth: 180, maxColumns: 4 } });
            await ltr.scrollTo('end');
            const { rows } = await ltr.snapshot();
            assert.deepEqual(rows.map((row) => row.index).toSorted((left, right) => left - right), Array.from({ length: count }, (_, index) => index), 'every card is mounted and no slot is empty');
            assert.equal(new Set(rows.map((row) => Math.round(row.left))).size, Math.min(count, 4), 'the first row holds up to four cards');
            await ltr.expectTidy(`${count} cards`);
            await ltr.enter();
            await ltr.tab.keyboard.press('End');
            await ltr.expectFocus(String(count - 1), 'End focuses the last card');
            await ltr.expectFocusInView('End');
            await ltr.expectNoBlank(`${count} cards at the end`, { hit: true });
          });
        }
      }

      for (const mode of ['bounded', 'page']) {
        await t.test(`a collection that shrinks, empties, and grows again keeps its last row sound (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.scrollTo('end');
          const show = async (count) => {
            await ltr.tab.evaluate((value) => window.__show(value), count);
            // The grid's row count is its collection size, so it flips only once the new collection renders.
            await pollUntil(ltr.tab, (value) => Number(document.querySelector('[role="grid"]').getAttribute('aria-rowcount') ?? 0) === value, count, {
              message: `the grid shows ${count} cards`,
              report: () => ({ rowcount: document.querySelector('[role="grid"]').getAttribute('aria-rowcount'), mounted: document.querySelectorAll('[role="row"]').length }),
            });
            await ltr.settle();
          };
          await show(7);
          assert.deepEqual((await ltr.snapshot()).rows.map((row) => row.index).toSorted((left, right) => left - right), [0, 1, 2, 3, 4, 5, 6]);
          await ltr.expectTidy('shrunk to 7');
          await show(0);
          assert.equal((await ltr.snapshot()).rows.length, 0, 'an empty collection mounts nothing');
          await show(COUNT);
          await ltr.scrollTo('end');
          await ltr.expectNoBlank('regrown and scrolled to the end', { hit: true });
        });
      }

      // RAC scrolls the focused card once against estimated sizes, and Mux keeps revealing it for a second
      // while the content resizes or the view scrolls. Both a scroll and a reflow show whether the reveal is still live.
      for (const mode of ['bounded', 'page']) {
        await t.test(`a wheel scroll away within the reveal window is not pulled back (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.enter();
          await ltr.press([['ArrowDown', '4']]);
          await ltr.expectFocusInView('after ArrowDown');
          const columns = (await ltr.analysis()).columns;
          // Key, scroll away, and reflow run in one evaluate, so no round trip can outlast the one second window.
          const { focus, away, min, inView } = await withDeadline(ltr.tab.evaluate(async ([distance, milliseconds, before]) => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const until = async (done, what) => {
              const started = performance.now();
              while (!done()) {
                if (performance.now() - started > 3000) throw new Error(`${what}; focus ${window.__focus()}, scroll ${window.__scrollPosition()}`);
                await frame();
              }
            };
            // A navigation key opens the window. Wait for React Aria to focus the card below and for its own
            // scrolling, which lands against estimated sizes, to finish before scrolling away.
            document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
            await until(() => window.__focus() === '8', 'ArrowDown never focused card 8');
            await window.__settled();
            if (!window.__focusInView()) throw new Error(`card 8 is not in view; scroll ${window.__scrollPosition()}`);
            // A wheel ends the window, as a user's scroll does. Engines turn a wheel delta into
            // different distances, so the scroll position is set directly.
            document.querySelector('[role="grid"]').dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: distance }));
            window.__scrollBy(distance);
            const scrolled = window.__scrollPosition();
            // Watch from before the scroll event, so a scroll that is undone at once is still seen.
            const watching = window.__watchScroll(scrolled - 2, milliseconds);
            // The scroll event lands in the next frame, which is when a live window scrolls the card back.
            await frame();
            await frame();
            // A reflow resizes the content and moves the card far from the view, so a live window scrolls it back in.
            document.getElementById('frame').style.inlineSize = '380px';
            await until(() => new Set(window.__snapshot().rows.map((row) => Math.round(row.left))).size < before, 'the narrower container never reflowed');
            await window.__settled();
            const { min: lowest, frames } = await watching;
            if (frames < 3) throw new Error(`no frames during the watch (${frames} seen)`);
            return { focus: window.__focus(), away: scrolled, min: lowest, inView: window.__focusInView() };
          }, [1500, 600, columns]), 20_000, 'the key, wheel and reflow sequence');
          assert.ok(min !== null && min >= away - 2, `the view stays where the wheel left it (lowest ${min}px after passing ${away}px)`);
          assert.equal(focus, '8', 'focus stays on the card scrolled away from');
          assert.equal(inView, false, 'the card scrolled away from stays out of view after the reflow');
        });

        await t.test(`a key that does not navigate never starts the reveal window (${mode})`, async () => {
          await ltr.open({ mode, options: { minItemWidth: 180, maxColumns: 4 } });
          await ltr.card('0').click();
          await ltr.scrollTo(0.5);
          const away = await ltr.tab.evaluate(() => window.__scrollPosition());
          assert.ok(away > 1500, `scrolled away from the focused card (${away}px)`);
          // The first key press is what once started observing the content, whose first report scrolled the card back.
          const watching = ltr.tab.evaluate(([from, milliseconds]) => window.__watchScroll(from, milliseconds), [away - 2, 800]);
          await ltr.tab.keyboard.press('Shift');
          await ltr.tab.evaluate(() => { document.getElementById('frame').style.inlineSize = '380px'; });
          const { min, frames } = await watching;
          assert.ok(frames >= 3, `no frames during the watch (${frames} seen)`);
          assert.ok(min !== null && min >= away - 2, `Shift and a reflow leave the view alone (lowest ${min}px, from ${away}px)`);
        });
      }
    });
  });
}
