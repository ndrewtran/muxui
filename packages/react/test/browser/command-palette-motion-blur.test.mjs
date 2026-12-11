import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { modalParts, modalSettled, sharpness, withMotion } from './command-palette-motion-fixture.mjs';

// A translucent Popup blurs the page behind it through its backdrop filter, which samples none of the page while the
// Popup or the Backdrop is below full opacity, or the Backdrop animates its opacity: a fade would show the page sharp.
// So a translucent palette opens and closes at full opacity, its Popup sliding and scaling and its scrim fading its
// colour, while an opaque palette and AlertDialog still fade. Headless WebKit and Firefox draw no blur, so only
// Chromium compares the pixels.
// Here the pixels behind the Popup; command-palette-motion-fade.test.mjs follows the opacity of each part.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`CommandPalette translucent Popup keeps the page behind it blurred while it opens and closes in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withMotion(engine, async ({ open }) => {
      await t.test('the page seen through the Popup is never sharper than at rest', { skip: engine !== 'chromium' && `headless ${engine} draws no backdrop blur` }, async () => {
        for (const query of ['translucent&scrim', 'translucent']) {
          const page = await open(query);
          const trigger = page.locator('#motion-trigger');
          const popup = page.locator(modalParts.popup);
          await trigger.click();
          await page.waitForFunction(modalSettled, modalParts);
          // A stretch well inside the empty part of the Popup at rest stays inside it while it slides and scales.
          const box = await page.locator('#motion-glass').boundingBox();
          const clip = { x: Math.round(box.x + 32), y: Math.round(box.y + 32), width: Math.round(box.width - 64), height: Math.round(box.height - 64) };
          const shot = async () => (await page.screenshot({ clip })).toString('base64');
          const atRest = await shot();
          await page.keyboard.press('Escape');
          await popup.waitFor({ state: 'detached' });
          const [rest, bare] = await page.evaluate(sharpness, [atRest, await shot()]);
          assert.ok(rest < bare / 20, `${query}: the Popup blurs the stripes at rest, ${rest} against ${bare} bare`);

          // Shots of the Popup through the open and the close, each kept only if the Popup was still there after it.
          const shots = [];
          const take = async () => {
            const image = await shot();
            if (await popup.count() > 0) shots.push(image);
          };
          await trigger.click();
          for (let index = 0; index < 200 && !(await page.evaluate(modalSettled, modalParts)); index += 1) await take();
          const opening = shots.length;
          await page.keyboard.press('Escape');
          for (let index = 0; index < 200 && await popup.count() > 0; index += 1) await take();
          const values = await page.evaluate(sharpness, shots);
          assert.ok(opening > 5 && values.length - opening > 5, `${query}: shots were taken through the open (${opening}) and the close (${values.length - opening})`);
          // The bare stripes read about 42, and a fade lets them through at several units.
          const sharper = values.map((value, index) => ({ phase: index < opening ? 'open' : 'close', value })).filter(({ value }) => value > rest + 1);
          assert.deepEqual(sharper.slice(0, 3), [], `${query}: ${sharper.length} of ${values.length} shots are sharper than at rest (${rest})`);
          await page.close();
        }
      });
    });
  });
}
