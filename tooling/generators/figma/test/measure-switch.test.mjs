import assert from 'node:assert/strict';
import test from 'node:test';
import switchRecord from '../src/anatomy/switch.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { modeInconsistencies } from '../src/audit.mjs';
import { hasMotionStates, loadTokenSource, measureFamilies, sampleVariants } from '../src/measure.mjs';
import { compileComponentSpec } from '../src/spec.mjs';

const findPart = (node, part) => (node.part === part ? node : (node.children ?? []).map((child) => findPart(child, part)).find(Boolean));

// Opt-in like measure-browser.test.mjs: runs only when MUXUI_CHROME_EXECUTABLE is set.
// Pressed puts data-muxui-motion-pressed on the thumb, which reduced-motion
// rules undo, so Switch measures with motion allowed and transitions stopped.
test('Switch measures the pressed thumb squash and draws it at the scaled size', { skip: !process.env.MUXUI_CHROME_EXECUTABLE, timeout: 60_000 }, async () => {
  const [full] = resolveAnatomy(switchRecord, await loadAnatomySources(switchRecord));
  assert.equal(hasMotionStates(full), true);
  const resolved = sampleVariants(full);
  const measurements = await measureFamilies([resolved]);
  // The squash attribute leaves with its variant, or a later idle thumb would differ by mode.
  assert.deepEqual(modeInconsistencies(measurements), []);

  const thumb = (key) => measurements[0].variants.find((variant) => variant.key === key).parts.thumb;
  const pressed = thumb('size=md,selected=false,state=pressed').properties.transform['light+comfortable'];
  assert.equal(pressed.computed, 'matrix(1.08, 0, 0, 0.92, 0, -8)');
  assert.ok(pressed.via.some(({ rule }) => rule.startsWith('.muxui-switch__indicator[data-muxui-motion-pressed] ')), JSON.stringify(pressed.via));
  assert.ok(!pressed.via.some(({ rule }) => /reduced/u.test(rule)), JSON.stringify(pressed.via));
  assert.equal(thumb('size=md,selected=false,state=idle').properties.transform['light+comfortable'].computed, 'matrix(1, 0, 0, 1, 0, -8)');
  // The diagonal's selected thumb squashes too.
  assert.equal(thumb('size=md,selected=true,state=pressed').properties.transform['light+comfortable'].computed.startsWith('matrix(1.08, 0, 0, 0.92,'), true);

  const { source } = await loadTokenSource();
  const spec = compileComponentSpec({ resolvedSets: [resolved], measurements, source });
  const node = (key) => findPart(spec.families[0].variants.find((variant) => variant.key === key).node, 'thumb');
  const size = ({ width, height }) => [width, height];
  assert.deepEqual(size(node('size=md,selected=false,state=pressed')), [{ value: 17.28 }, { value: 14.72 }]);
  assert.deepEqual(size(node('size=md,selected=false,state=idle')), [{ value: 16 }, { value: 16 }]);
  assert.equal(node('size=md,selected=false,state=pressed').rotation, undefined);
  const derived = spec.coverage.switch.exceptions.filter(({ part, status, field }) => part === 'thumb' && status === 'derived' && ['width', 'height'].includes(field));
  assert.deepEqual(derived.map(({ field, value, reason }) => [field, value, reason]), [
    ['height', '16px x 0.92', 'CSS scales the part by 0.92 around 8px 8px; Figma draws the scaled size.'],
    ['width', '16px x 1.08', 'CSS scales the part by 1.08 around 8px 8px; Figma draws the scaled size.'],
  ]);
});
