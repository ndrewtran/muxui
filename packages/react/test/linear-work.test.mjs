import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { assertLinearWork, countWork } from './support/linear-work.mjs';

// Each kind of work the count sees, done once per character and done again from every position: a loop, a string
// search, a regular expression search, a copy, a failed sticky search, and steps of an iterator in a spread or in a set
// or map made from a list. The diluted kind does the quadratic loop under a hundred times its linear work, which a check
// of the growth ratio alone passed (2.32 against a limit of 3); the sparse kind visits one character in fifty, under a
// five-hundredth of its work, which a bound of 1% of the whole passed. The steps kind adds a pass per 1,024 characters,
// which is not quadratic and passes.
const SOURCE = `
export const loop = (text) => { let sum = 0; for (let index = 0; index < text.length; index += 1) sum += text.charCodeAt(index); return sum; };
export const loops = (text) => { let sum = 0; for (let start = 0; start < text.length; start += 1) for (let index = start; index < text.length; index += 1) sum += 1; return sum; };
export const diluted = (text) => {
  let sum = 0;
  for (let index = 0; index < text.length * 100; index += 1) sum += 1;
  for (let start = 0; start < text.length; start += 8) for (let index = start; index < text.length; index += 8) sum += 1;
  return sum;
};
export const sparse = (text) => {
  let sum = 0;
  for (let index = 0; index < text.length * 100; index += 1) sum += 1;
  for (let start = 0; start < text.length; start += 50) for (let index = start; index < text.length; index += 50) sum += 1;
  return sum;
};
export const steps = (text) => {
  let sum = 0;
  for (let index = 0; index < text.length; index += 1) sum += 1;
  for (let step = 0; step < Math.ceil(text.length / 1024); step += 1) sum += 1;
  return sum;
};
export const search = (text) => text.indexOf('b');
export const searches = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += text.indexOf('b'); return found; };
export const behind = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += text.lastIndexOf('b', start); return found; };
export const pattern = (text) => /b/.test(text);
export const patterns = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += /b/.test(text) ? 1 : 0; return found; };
export const copies = (text) => { let length = 0; for (let start = 0; start < text.length; start += 1) length += text.slice(start).length; return length; };
export const sticky = (text) => /a*b/y.test(text);
export const stickies = (text) => {
  const pattern = /a*b/y;
  let found = 0;
  for (let start = 0; start < text.length; start += 1) {
    pattern.lastIndex = start;
    found += pattern.test(text) ? 1 : 0;
  }
  return found;
};
export const spread = (text) => [...text].length;
export const spreads = (text) => { const list = Array.from(text); let length = 0; for (let start = 0; start < text.length; start += 1) length += [...list].length; return length; };
export const sets = (text) => { const list = Array.from(text); let size = 0; for (let start = 0; start < text.length; start += 1) size += new Set(list).size; return size; };
export const maps = (text) => {
  const entries = Array.from(text, (character, index) => [index, character]);
  let size = 0;
  for (let start = 0; start < text.length; start += 1) size += new Map(entries).size;
  return size;
};
export const unlisted = (text) => text.isWellFormed();
export const unread = (text) => /\\ba*b/y.test(text);
`;

test('the work count passes linear work and fails quadratic work of every kind it counts, an uncharged method and an unread pattern', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'muxui-linear-work-'));
  try {
    const module = pathToFileURL(join(directory, 'work.mjs'));
    writeFileSync(module, SOURCE);
    const check = (name) => assertLinearWork(name, module, (size) => [[name, 'a'.repeat(size)]], 400);
    await Promise.all(['loop', 'steps', 'search', 'pattern', 'sticky', 'spread'].map((name) => check(name)));
    await Promise.all(['loops', 'diluted', 'sparse', 'searches', 'behind', 'patterns', 'copies', 'stickies', 'spreads', 'sets', 'maps'].map((name) => assert.rejects(check(name), /more than twice/u, name)));
    await assert.rejects(check('unlisted'), /does not charge: String\.prototype\.isWellFormed/u);
    await assert.rejects(check('unread'), /does not charge: RegExp \/\\ba\*b\/y: a failed sticky search the pattern reader cannot measure/u);
    // A sticky search that fails costs the text it could still have matched: here all of it.
    const [shorter, longer] = await Promise.all([400, 800].map((size) => countWork(module, [['sticky', 'a'.repeat(size)]])));
    assert.equal(longer.charged - shorter.charged, 400);
    // A run may charge only the string slicing methods as a constant.
    const [whole, sliced] = await Promise.all([[], ['String.prototype.slice']].map((slices) => countWork(module, [['copies', 'a'.repeat(400)]], { slices })));
    assert.ok(sliced.charged < whole.charged);
    await assert.rejects(countWork(module, [['loop', 'a']], { slices: ['Array.prototype.slice'] }), /slices may name only .*, not Array\.prototype\.slice/u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
