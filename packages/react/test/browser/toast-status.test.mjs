import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrastRatio, over } from '../support/contrast.mjs';
import { browserEngines } from './harness.mjs';
import { variants, parseColor, sameColor, resolveColor, readToast, ringAnimations, holdRing, withPage, addVariants } from './toast-support.mjs';

// Toast's status styles and its time-left ring, in every engine MUXUI_BROWSER_ENGINES names: each variant's tint, border,
// icon and ring colours in light and dark and their contrast; the ring holding exactly while the toast's timer is paused,
// and going on from the time left; reduced motion stepping it; the round dismiss button; forced colours; and a toast that
// leaves under the pointer leaving no pause behind. A running ring is read by holding its animations at a set time, never
// by waiting for the clock. The queue and the region's F6 landmark are in toast-queue.test.mjs.

for (const engine of browserEngines()) {
  test(`each Toast variant draws its tint, border, icon and ring in the status colours, at contrast, in light and dark in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await addVariants(tab, 600_000);
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const [variant, expected] of Object.entries(variants)) {
          const at = `${scheme} ${variant}`;
          const running = await tab.evaluate(readToast, expected.message);
          const tokens = {};
          for (const name of ['accent', 'tint', 'edge']) tokens[name] = await tab.evaluate(resolveColor, expected[name]);
          tokens.muted = await tab.evaluate(resolveColor, '--muxui-semantic-content-muted');

          // B, tinted: the status tint over the opaque fill, a 1px border at 20% of the status colour all round, and no start edge.
          const fill = parseColor(running.fill);
          assert.equal(fill.a, 1, `${at}: the fill is opaque`);
          const tint = running.tint.match(/rgba?\([^)]*\)|color\([^)]*\)/gu);
          assert.ok(tint?.length === 2, `${at}: a one-colour tint, ${running.tint}`);
          sameColor(tint[0], tokens.tint, `${at} tint`);
          assert.deepEqual(running.borderWidths, ['1px', '1px', '1px', '1px'], `${at}: a 1px border all round`);
          for (const side of running.borders) sameColor(side, tokens.edge, `${at} border`);
          sameColor(running.icon, tokens.accent, `${at} icon`);
          sameColor(running.ring.top, tokens.accent, `${at} running ring`);
          sameColor(running.ring.left, 'rgba(0, 0, 0, 0)', `${at} the arc's open side`);

          // The 20px icon sits centred on the first line of the title, or of the message when there is no title.
          assert.deepEqual([running.glyph.width, running.glyph.height], [20, 20], `${at}: a 20px icon`);
          assert.ok(Math.abs(running.glyph.centre - running.firstLineCentre) <= 0.5, `${at}: the icon centres on the first line (${running.glyph.centre} against ${running.firstLineCentre})`);
          // Without a title, the icon, the message's first line and the dismiss button share one centre line; with one,
          // the icon keeps to the title's line, above the button's centre.
          const offset = running.dismissCentre - running.firstLineCentre;
          if (running.hasTitle) assert.ok(offset > 4, `${at}: the title's line sits above the dismiss button's centre (${offset})`);
          else assert.ok(Math.abs(offset) <= 0.5, `${at}: the message's first line centres on the dismiss button (${offset})`);

          const ground = over(parseColor(tint[0]), fill);
          const ratios = {
            message: contrastRatio(parseColor(running.message), ground),
            icon: contrastRatio(parseColor(running.icon), ground),
            ring: contrastRatio(parseColor(running.ring.top), ground),
            paused: contrastRatio(parseColor(tokens.muted), ground),
          };
          if (running.title) ratios.title = contrastRatio(parseColor(running.title), ground);
          for (const [part, ratio] of Object.entries(ratios)) {
            const need = part === 'title' || part === 'message' ? 4.5 : 3;
            assert.ok(ratio >= need, `${at} ${part}: ${ratio.toFixed(2)}:1, needs ${need}:1`);
          }
        }
        // Held by the pointer, every ring turns to the muted text colour.
        await tab.locator('.muxui-toast').first().hover();
        await tab.waitForFunction(() => [...document.querySelectorAll('.muxui-toast')].every((node) => node.hasAttribute('data-muxui-toast-paused-by-user')));
        const muted = await tab.evaluate(resolveColor, '--muxui-semantic-content-muted');
        for (const { message } of Object.values(variants)) sameColor((await tab.evaluate(readToast, message)).ring.top, muted, `${scheme} paused ring`);
        await tab.mouse.move(630, 360);
        await tab.waitForFunction(() => document.querySelectorAll('.muxui-toast[data-muxui-toast-paused]').length === 0);
      }
    });
  });

  test(`a Toast's ring holds exactly while its timer is paused, by hover, focus or its entry, and goes on from the time left in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await tab.evaluate(() => window.toast.add('Timed', { duration: 600_000 }));
      // The entry holds the timer, and the toast reaches the page already paused.
      await tab.waitForFunction(() => document.querySelector('.muxui-toast') && !document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused'));
      assert.deepEqual(await tab.evaluate(() => window.firstSeen.Timed), { paused: true, byUser: false, exiting: false }, 'the first commit carries the entry hold, which is not the user\'s');
      // Through the entry the ring stays in its status colour: grey is only for a hold by hover or focus.
      const accent = await tab.evaluate(resolveColor, '--muxui-semantic-content-secondary');
      const entry = await tab.evaluate(() => window.entryRings.Timed ?? []);
      assert.ok(entry.length > 0, 'the entry hold was seen');
      for (const { colour } of entry) sameColor(colour, accent, 'the ring during the entry');
      const muted = await tab.evaluate(resolveColor, '--muxui-semantic-content-muted');
      const advanced = async (from) => tab.waitForFunction(({ from }) => {
        const arc = document.querySelector('.muxui-toast__time-half--end > .muxui-toast__time-arc');
        return Number(arc.getAnimations()[0].currentTime) > from;
      }, { from });
      await advanced(0);
      assert.deepEqual((await tab.evaluate(ringAnimations, 'Timed')).map(({ playState }) => playState), ['running', 'running']);

      const holds = async (cause, pause, resume) => {
        const timeouts = await tab.evaluate(() => window.timerDelays.length);
        await pause();
        await tab.waitForFunction(() => document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused-by-user'));
        const held = await tab.evaluate(ringAnimations, 'Timed');
        const holding = await tab.evaluate(readToast, 'Timed');
        assert.equal(holding.paused, true, `${cause} pauses the timer`);
        sameColor(holding.ring.top, muted, `${cause}: the held ring is grey`);
        assert.deepEqual(held.map(({ playState }) => playState), ['paused', 'paused'], `${cause} pauses both halves`);
        // Several frames later the paused ring has not moved.
        await tab.evaluate(() => new Promise((resolve) => { let frames = 6; const tick = () => (--frames ? requestAnimationFrame(tick) : resolve()); requestAnimationFrame(tick); }));
        assert.deepEqual((await tab.evaluate(ringAnimations, 'Timed')).map(({ currentTime }) => currentTime), held.map(({ currentTime }) => currentTime), `${cause}: the ring holds`);
        await resume();
        await tab.waitForFunction(() => !document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused'));
        sameColor((await tab.evaluate(readToast, 'Timed')).ring.top, accent, `${cause} ends and the ring takes its colour back`);
        await advanced(held[0].currentTime);
        const resumed = await tab.evaluate(ringAnimations, 'Timed');
        assert.deepEqual(resumed.map(({ playState }) => playState), ['running', 'running'], `${cause} ends and the ring runs`);
        assert.ok(resumed[0].currentTime > held[0].currentTime && resumed[0].currentTime < held[0].currentTime + 5_000, `${cause}: the ring goes on from where it held, ${held[0].currentTime} then ${resumed[0].currentTime}`);
        // The timer resumed with the time left the held ring showed: its new timeout is the duration less the ring's time.
        await tab.waitForFunction((count) => window.timerDelays.length > count, timeouts);
        const timeLeft = await tab.evaluate(() => window.timerDelays.at(-1));
        assert.ok(Math.abs(timeLeft - (600_000 - held[0].currentTime)) < 1_000, `${cause}: the timer resumes with ${timeLeft} ms left, the ring with ${600_000 - held[0].currentTime}`);
      };
      await holds('hover', () => tab.locator('.muxui-toast').hover(), () => tab.mouse.move(630, 360));
      await holds('focus', () => tab.locator('.muxui-toast').focus(), () => tab.locator('#outside').focus());
    });
  });

  test(`under reduced motion a Toast's ring drops once a second and keeps its duration in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await tab.evaluate(() => window.toast.add('Reduced', { duration: 5_000 }));
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-motion-reduced]:not([data-muxui-toast-paused])'));
      // Hold the timer, so the 5 s toast stays while its steps are read.
      await tab.locator('.muxui-toast').hover();
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-paused-by-user]'));
      // Exempt from the 1ms settle: each half keeps its own duration and steps.
      const [end, start] = await tab.evaluate(ringAnimations, 'Reduced');
      assert.deepEqual([end.duration, end.delay, start.duration, start.delay], ['3s', '0s', '2s', '3s']);
      assert.match(end.timing, /^steps\(3(, end| ,jump-end|, jump-end)?\)$/u);
      assert.match(start.timing, /^steps\(2(, end|, jump-end)?\)$/u);
      // Held at each second: the gap grows clockwise from 12 o'clock, 60° a second in the end half, then 90° in the start half.
      const angles = [];
      for (const time of [0, 999, 1000, 2500, 3000, 3999, 4000, 4999, 5000]) angles.push([time, await tab.evaluate(holdRing, { message: 'Reduced', time })]);
      assert.deepEqual(angles, [
        [0, [45, 225]], [999, [45, 225]], [1000, [105, 225]], [2500, [165, 225]], [3000, [225, 225]],
        [3999, [225, 225]], [4000, [225, 315]], [4999, [225, 315]], [5000, [225, 45]],
      ]);
    }, { media: { reducedMotion: 'reduce' } });
  });

  test(`the dismiss button is round while its ring shows, and keeps its shape without one in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await tab.evaluate(() => {
        window.toast.add('Stays', { variant: 'danger' });
        window.toast.add('Zero', { duration: 0 });
        window.toast.add('Ringed', { duration: 600_000 });
      });
      await tab.waitForFunction(() => document.querySelectorAll('.muxui-toast:not([data-muxui-toast-paused])').length === 3);
      const ringed = await tab.evaluate(readToast, 'Ringed');
      const optionRadius = await tab.evaluate(() => {
        const probe = document.getElementById('probe');
        probe.style.borderRadius = 'var(--muxui-semantic-shape-option-radius)';
        return getComputedStyle(probe).borderTopLeftRadius;
      });
      assert.equal(ringed.dismissRadius, '50%');
      assert.equal(ringed.dismissSize[0], ringed.dismissSize[1], 'the dismiss button is square, so 50% is a circle');
      for (const message of ['Stays', 'Zero']) {
        const plain = await tab.evaluate(readToast, message);
        assert.equal(plain.ring, null, `${message}: no ring`);
        assert.equal(plain.dismissRadius, optionRadius, `${message}: the dismiss button keeps its option radius`);
      }
      // The hover fill and the focus ring are drawn on the round box.
      const dismiss = tab.locator('.muxui-toast', { hasText: 'Ringed' }).locator('.muxui-toast__dismiss');
      await dismiss.hover();
      await tab.waitForFunction(() => getComputedStyle([...document.querySelectorAll('.muxui-toast__dismiss')].find((node) => node.querySelector('.muxui-toast__time'))).backgroundColor !== 'rgba(0, 0, 0, 0)');
      await tab.mouse.move(630, 360);
      // Keyboard focus moves from the toast to its dismiss button.
      await tab.locator('.muxui-toast', { hasText: 'Ringed' }).focus();
      await tab.keyboard.press('Tab');
      const focused = await tab.evaluate(() => {
        const node = document.activeElement;
        return { ringed: Boolean(node?.matches('.muxui-toast__dismiss') && node.querySelector('.muxui-toast__time')), shadow: getComputedStyle(node).boxShadow, radius: getComputedStyle(node).borderTopLeftRadius };
      });
      assert.equal(focused.ringed, true, 'the ringed dismiss button has focus');
      assert.notEqual(focused.shadow, 'none', 'the focus ring shows');
      assert.equal(focused.radius, '50%');

      // Dismissed while paused, the ring stays grey through the exit, though the region's hover ends under it.
      await tab.evaluate(() => {
        window.exitPaused = [];
        new MutationObserver(() => {
          const node = document.querySelector('.muxui-toast[data-muxui-toast-exiting]');
          if (node) window.exitPaused.push(node.hasAttribute('data-muxui-toast-paused-by-user'));
        }).observe(document.body, { subtree: true, attributes: true, childList: true });
      });
      await dismiss.click();
      await tab.waitForFunction(() => window.exitPaused.length > 0 && !document.querySelector('.muxui-toast[data-muxui-toast-exiting]'));
      assert.deepEqual([...new Set(await tab.evaluate(() => window.exitPaused))], [true], 'the exiting toast stays held, and grey');

      // Removed during its entry, a toast leaves with its ring held in its status colour, never grey.
      await tab.mouse.move(630, 360);
      await tab.evaluate(() => {
        const key = window.toast.add('Gone', { duration: 600_000 });
        requestAnimationFrame(() => window.toast.remove(key));
      });
      await tab.waitForFunction(() => window.entryRings.Gone?.some(({ exiting }) => exiting) && ![...document.querySelectorAll('.muxui-toast')].some((node) => node.textContent.includes('Gone')));
      const accent = await tab.evaluate(resolveColor, '--muxui-semantic-content-secondary');
      const gone = await tab.evaluate(() => window.entryRings.Gone);
      assert.equal(await tab.evaluate(() => window.firstSeen.Gone.byUser), false);
      for (const { colour } of gone) sameColor(colour, accent, 'a toast leaving during its entry');
    });
  });

  test(`under forced colours a Toast drops its tint and draws its ring in system colours in ${engine}`, { timeout: 120_000, skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    await withPage(engine, async (tab) => {
      await addVariants(tab, 600_000);
      const system = {};
      for (const name of ['CanvasText', 'GrayText']) system[name] = await tab.evaluate(resolveColor, name);
      for (const { message } of Object.values(variants)) {
        const toast = await tab.evaluate(readToast, message);
        assert.equal(toast.tint, 'none', `${message}: no tint`);
        for (const side of toast.borders) sameColor(side, system.CanvasText, `${message} border`);
        sameColor(toast.icon, system.CanvasText, `${message} icon`);
        sameColor(toast.ring.top, system.CanvasText, `${message} ring`);
        sameColor(toast.ring.right, system.CanvasText, `${message} ring`);
        for (const side of [toast.ring.bottom, toast.ring.left, toast.ring.track]) sameColor(side, 'rgba(0, 0, 0, 0)', `${message}: the open sides and the track stay transparent`);
      }
      await tab.locator('.muxui-toast').first().hover();
      await tab.waitForFunction(() => [...document.querySelectorAll('.muxui-toast')].every((node) => node.hasAttribute('data-muxui-toast-paused-by-user')));
      for (const { message } of Object.values(variants)) sameColor((await tab.evaluate(readToast, message)).ring.top, system.GrayText, `${message} paused ring`);
      // No outline draws a full circle under the ring, and keyboard focus still draws its outline.
      for (const { message } of Object.values(variants)) assert.match((await tab.evaluate(readToast, message)).dismissOutline, /^none /u, `${message}: no outline under the ring`);
      const first = tab.locator('.muxui-toast').first();
      await first.focus();
      await tab.keyboard.press('Tab');
      assert.equal(await tab.evaluate(() => document.activeElement.matches('.muxui-toast__dismiss')), true);
      assert.equal(await tab.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid', 'the focus outline shows');
    }, { media: { forcedColors: 'active' } });
  });

  test(`a toast that leaves at once while the pointer holds the region leaves no pause behind: the next toast times out in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      // remove() while hovered: the toast exits, and the next one times out.
      const key = await tab.evaluate(() => window.toast.add('Held', { duration: 600_000 }));
      await tab.locator('.muxui-toast').hover();
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-paused-by-user]'));
      await tab.evaluate((key) => window.toast.remove(key), key);
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      await tab.mouse.move(630, 360);
      await tab.evaluate(() => window.toast.add('Between', { duration: 1_000 }));
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast'), undefined, { timeout: 15_000 });
      // Unmounting a declarative Toast removes it without an exit, so the region goes while the pointer is still on it.
      await tab.evaluate(() => window.setDeclarative(true));
      await tab.locator('.muxui-toast').hover();
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-paused-by-user]'));
      await tab.evaluate(() => window.setDeclarative(false));
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      await tab.mouse.move(630, 360);
      await tab.evaluate(() => window.toast.add('Next', { duration: 1_000 }));
      await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'), undefined, { timeout: 5_000 });
      assert.equal(await tab.evaluate(() => document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused-by-user')), false, 'the next ring is not grey');
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast'), undefined, { timeout: 15_000 });
    });
  });
}
