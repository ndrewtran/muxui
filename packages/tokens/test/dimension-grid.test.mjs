import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compilePureTokenGraph } from '../src/core.mjs';

const source = JSON.parse(await readFile(new URL('../../../catalog/tokens/default-theme.json', import.meta.url), 'utf8'));

// Hairline gaps and marks stay off the grid on purpose; so does the 9999px pill radius, which its aliases share.
const EXCEPTIONS = new Set([
  'semantic.layout.micro-gap',
  'semantic.layout.dense-gap',
  'semantic.shape.editor-mark-radius',
]);
const PILL_RADIUS = 9999;

const isTextSize = (id) => /font-size|\.dimension\.text-|\.typography\.[a-z-]*size$/u.test(id);
const isLineHeight = (id) => /line-height/u.test(id);
// The rule's exceptions by category: screen-width limits, and 1 or 2px widths for dividers, borders, outlines and focus rings.
const isScreenWidth = (id) => /screen-width$/u.test(id);
const isHairlineWidth = (id) => /(?:border|outline|divider|focus|ring)[a-z.-]*width$/u.test(id);

function gridProblem(id, px) {
  if (px === 0 || (px === PILL_RADIUS && id.includes('radius')) || isScreenWidth(id)) return undefined;
  if (isHairlineWidth(id) && (px === 1 || px === 2)) return undefined;
  if (isTextSize(id)) return (px < 24 ? px % 2 === 0 : px % 4 === 0) ? undefined : 'even below 24px and a multiple of 4px from 24px';
  return px % 4 === 0 ? undefined : 'a multiple of 4px';
}

// Every axis value with the others at their defaults reaches every mode branch, since a branch names one axis.
const modeSets = [{}, ...Object.entries(source.theme.modeAxes).flatMap(([axis, values]) => values.map((value) => ({ [axis]: value })))];

test('every dimension of the default theme sits on the 4px grid in every mode', () => {
  const problems = [];
  for (const modes of modeSets) {
    const { tokens } = compilePureTokenGraph(source, { modes });
    for (const token of Object.values(tokens)) {
      if (isLineHeight(token.id) && token.type !== 'dimension') problems.push(`${token.id} is a ${token.type}; a line height is a fixed length`);
      if (token.type !== 'dimension' || token.unit !== 'px' || EXCEPTIONS.has(token.id)) continue;
      const px = token.relative ? token.relative.value * 16 : token.value;
      const problem = gridProblem(token.id, px);
      if (problem) problems.push(`${token.id} is ${px}px in ${JSON.stringify(modes)}; it must be ${problem}`);
    }
  }
  assert.deepEqual([...new Set(problems)], []);
});

test('the rule exempts screen-width limits and 1 or 2px hairline widths by category', () => {
  assert.equal(gridProblem('reference.dimension.max-screen-width', 1366), undefined);
  for (const id of ['semantic.border.width', 'semantic.focus.ring-width', 'semantic.control.outline-width', 'semantic.layout.divider-width']) {
    assert.equal(gridProblem(id, 1), undefined, id);
    assert.equal(gridProblem(id, 2), undefined, id);
    assert.ok(gridProblem(id, 3), id);
  }
  assert.ok(gridProblem('semantic.layout.panel-width', 2));
});

// Viewports in px where each fluid recipe reached its min and max before the
// grid (token contract 9). Moving the ends onto the grid keeps these viewports.
const FLUID_VIEWPORTS = {
  'section-space-xs': [480, 1600], 'section-space-s': [481.3, 1600.5], 'section-space-m': [480.8, 1599.1],
  'section-space-l': [480, 1600.8], 'section-space-xl': [478.7, 1617.2],
  'space-3xs': [500, 1500], 'space-2xs': [466.7, 1600], 'space-xs': [470.6, 1588.2], 'space-s': [476.2, 1587.3],
  'space-m': [476.6, 1598.1], 'space-l': [480, 1600], 'space-xl': [480.1, 1599.3], 'space-2xl': [481.3, 1600.5],
  'space-3xl': [480.8, 1599.1], 'space-4xl': [480, 1600.8],
  'text-s': [500, 1500], 'text-m': [500, 1611.1], 'text-l': [473.7, 1605.3], 'text-xl': [656.3, 1593.7],
  'text-2xl': [741.6, 1595.5], 'text-3xl': [800, 1600], 'text-4xl': [1192.9, 1600], 'text-5xl': [1204.9, 1600],
  'text-6xl': [1211.1, 1600], 'text-7xl': [1253.7, 1600], 'text-8xl': [1260, 1600],
};

test('every fluid recipe reaches its min and max at its pre-grid viewports', () => {
  const problems = [];
  for (const [id, token] of Object.entries(source.tokens)) {
    // Flat clamps and recipes that follow another token have no viewports of their own.
    if (!token.fluid?.coefficient) continue;
    const { min, max, coefficient, offset } = token.fluid;
    const viewports = FLUID_VIEWPORTS[id.replace('reference.dimension.', '')];
    if (!viewports) {
      problems.push(`${id} has no pinned viewports`);
      continue;
    }
    // coefficient vw + offset rem equals the end at (end - offset) / coefficient * 1600 px.
    const reached = [min, max].map((end) => ((end - offset) / coefficient) * 1600);
    viewports.forEach((want, index) => {
      if (Math.abs(reached[index] - want) > 0.1) problems.push(`${id} reaches its ${index ? 'max' : 'min'} at ${reached[index].toFixed(1)}px, not ${want}px`);
    });
  }
  assert.deepEqual(problems, []);
});

test('a dimension literal agrees with its static rem value', () => {
  const problems = [];
  for (const [id, token] of Object.entries(source.tokens)) {
    for (const branch of [token, ...Object.values(token.modes ?? {})]) {
      if (branch.value === undefined) continue;
      if (branch.fluid?.default && branch.fluid.default.value * 16 !== branch.value) problems.push(`${id}: value ${branch.value} but fluid.default ${branch.fluid.default.value}rem`);
      if (branch.fluid && branch.fluid.min > branch.fluid.max) problems.push(`${id}: fluid min is above its max`);
      if (branch.relative && branch.relative.value * 16 !== branch.value) problems.push(`${id}: value ${branch.value} but relative ${branch.relative.value}rem`);
    }
  }
  assert.deepEqual(problems, []);
});

test('every exception is still a token that needs one', () => {
  const { tokens } = compilePureTokenGraph(source);
  for (const id of EXCEPTIONS) {
    const px = tokens[id].relative ? tokens[id].relative.value * 16 : tokens[id].value;
    assert.ok(gridProblem(id, px), `${id} is ${px}px and no longer needs an exception`);
  }
});
