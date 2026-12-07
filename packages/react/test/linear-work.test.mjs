import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { assertLinearWork, tracesRegularExpressionSteps } from './support/linear-work.mjs';

// Each kind of work the count sees, done once per character and done again from every position: a loop, a string search
// and a backtracking regular expression. A timing check with a floor passed quadratic work that stayed under it.
const SOURCE = `
export const loop = (text) => { let sum = 0; for (let index = 0; index < text.length; index += 1) sum += text.charCodeAt(index); return sum; };
export const loops = (text) => { let sum = 0; for (let start = 0; start < text.length; start += 1) for (let index = start; index < text.length; index += 1) sum += 1; return sum; };
export const search = (text) => text.indexOf('b');
export const searches = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += text.indexOf('b', start); return found; };
export const pattern = (text) => /^[^@]*$/.test(text);
export const backtracks = (text) => /^mailto:[^/?#]*:[^]*@/iu.test(\`mailto:\${text.replaceAll('a', ':')}\`);
`;

test('the work count passes linear work and fails quadratic work of every kind it counts', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'muxui-linear-work-'));
  try {
    const module = pathToFileURL(join(directory, 'work.mjs'));
    writeFileSync(module, SOURCE);
    const check = (name) => assertLinearWork(name, module, (size) => [[name, 'a'.repeat(size)]], 400);
    // Regular expression steps are counted only where this Node traces them.
    const patterns = await tracesRegularExpressionSteps();
    if (!patterns) context.diagnostic('this Node does not trace regular expression steps; the patterns are not checked');
    await Promise.all(['loop', 'search', ...(patterns ? ['pattern'] : [])].map((name) => check(name)));
    for (const name of ['loops', 'searches', ...(patterns ? ['backtracks'] : [])]) await assert.rejects(check(name), /over three times|regular expressions took over/u, name);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
