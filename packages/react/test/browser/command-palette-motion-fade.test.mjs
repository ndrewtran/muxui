import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { withMotion } from './command-palette-motion-fixture.mjs';

// A translucent Popup blurs the page behind it through its backdrop filter, which samples none of the page while the
// Popup or the Backdrop is below full opacity, or the Backdrop animates its opacity: a fade would show the page sharp.
// So a translucent palette opens and closes at full opacity, its Popup sliding and scaling and its scrim fading its
// colour, while an opaque palette and AlertDialog still fade. Headless WebKit and Firefox draw no blur, so only
// Chromium compares the pixels.
// Here the opacity of each part through an open and a close; command-palette-motion-blur.test.mjs compares the
// pixels behind the Popup.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`CommandPalette translucent Popup and Backdrop keep full opacity while opaque ones still fade in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withMotion(engine, async ({ open, cycle }) => {
      await t.test('the Popup and Backdrop keep full opacity while the Popup slides and scales and the scrim fades', async () => {
        for (const query of ['translucent&scrim', 'translucent']) {
          const page = await open(query);
          const { opened, closed, rest } = await cycle(page);
          for (const [phase, frames] of [['open', opened], ['close', closed]]) {
            const label = `${query}, ${phase}`;
            assert.ok(frames.length > 5, `${label}: frames were recorded`);
            const faded = frames.filter(({ popup, backdrop, fading }) => popup !== 1 || backdrop !== 1 || fading);
            assert.deepEqual(faded.slice(0, 3), [], `${label}: ${faded.length} of ${frames.length} frames fade the Popup or Backdrop`);
            assert.ok(frames.some(({ y, scale }) => y < 0 && y > -8 && scale > 0.97 && scale < 1), `${label}: the Popup slides and scales`);
            if (rest.scrim > 0) assert.ok(frames.some(({ scrim }) => scrim > 0 && scrim < rest.scrim), `${label}: the scrim fades its colour`);
            else assert.ok(query === 'translucent' && frames.every(({ scrim }) => scrim === 0), `${label}: no scrim shows`);
          }
          await page.close();
        }
      });

      await t.test('an opaque palette and AlertDialog still fade their Backdrop and Popup', async () => {
        for (const query of ['scrim', 'alert']) {
          const page = await open(query);
          const { opened, closed, rest } = await cycle(page);
          for (const [phase, frames] of [['open', opened], ['close', closed]]) {
            const label = `${query}, ${phase}`;
            assert.ok(frames.some(({ backdrop, fading }) => fading && backdrop > 0 && backdrop < 1), `${label}: the Backdrop fades its opacity`);
            assert.ok(frames.some(({ popup }) => popup > 0 && popup < 1), `${label}: the Popup fades`);
            assert.ok(rest.scrim > 0 && frames.every(({ scrim }) => scrim === rest.scrim), `${label}: the scrim keeps its colour`);
          }
          await page.close();
        }
      });
    });
  });
}
