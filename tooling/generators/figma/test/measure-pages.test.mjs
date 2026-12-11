import assert from 'node:assert/strict';
import test from 'node:test';
import switchRecord from '../src/anatomy/switch.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { measureFamilies } from '../src/measure.mjs';

// Opt-in like measure-browser.test.mjs: runs only when MUXUI_CHROME_EXECUTABLE is set.
// Pages measure contiguous slices, so the page count never changes the result:
// the md thumb's states, pressed included, measure alike on one page and on two.
test('Switch measures the same on one page as on two', { skip: !process.env.MUXUI_CHROME_EXECUTABLE, timeout: 60_000 }, async () => {
  const [full] = resolveAnatomy(switchRecord, await loadAnatomySources(switchRecord));
  const resolved = { ...full, variants: full.variants.filter(({ key }) => key.startsWith('size=md,selected=false,') || key === 'size=md,selected=true,state=pressed') };
  assert.equal(resolved.variants.length, 8);
  const [onOnePage, onTwoPages] = await Promise.all([measureFamilies([resolved], { parallelPages: 1 }), measureFamilies([resolved], { parallelPages: 2 })]);
  assert.deepEqual(onTwoPages, onOnePage);
  await assert.rejects(measureFamilies([resolved], { parallelPages: 0 }), /MUXUI_FIGMA_COMPONENTS_PAGES: parallelPages must be a positive integer, not 0/u);
});
