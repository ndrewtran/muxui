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

function gridProblem(id, px) {
  if (px === 0 || (px === PILL_RADIUS && id.includes('radius'))) return undefined;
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
