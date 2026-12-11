import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { assertLinearWork } from './support/linear-work.mjs';

// Each kind of work the count sees, done once per character and done again from every position: a loop, a string
// search, a regular expression search and a copy. The diluted kind does the quadratic loop under a hundred times its
// linear work, which a check of the growth ratio alone passed (2.32 against a limit of 3).
const SOURCE = `
export const loop = (text) => { let sum = 0; for (let index = 0; index < text.length; index += 1) sum += text.charCodeAt(index); return sum; };
export const loops = (text) => { let sum = 0; for (let start = 0; start < text.length; start += 1) for (let index = start; index < text.length; index += 1) sum += 1; return sum; };
export const diluted = (text) => {
  let sum = 0;
  for (let index = 0; index < text.length * 100; index += 1) sum += 1;
  for (let start = 0; start < text.length; start += 8) for (let index = start; index < text.length; index += 8) sum += 1;
  return sum;
};
export const search = (text) => text.indexOf('b');
export const searches = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += text.indexOf('b'); return found; };
export const behind = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += text.lastIndexOf('b', start); return found; };
export const pattern = (text) => /b/.test(text);
export const patterns = (text) => { let found = 0; for (let start = 0; start < text.length; start += 1) found += /b/.test(text) ? 1 : 0; return found; };
export const copies = (text) => { let length = 0; for (let start = 0; start < text.length; start += 1) length += text.slice(start).length; return length; };
export const unlisted = (text) => text.isWellFormed();
`;

test('the work count passes linear work and fails quadratic work of every kind it counts, and an uncharged method', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'muxui-linear-work-'));
  try {
    const module = pathToFileURL(join(directory, 'work.mjs'));
    writeFileSync(module, SOURCE);
    const check = (name) => assertLinearWork(name, module, (size) => [[name, 'a'.repeat(size)]], 400);
    await Promise.all(['loop', 'search', 'pattern'].map((name) => check(name)));
    await Promise.all(['loops', 'diluted', 'searches', 'behind', 'patterns', 'copies'].map((name) => assert.rejects(check(name), /bending by/u, name)));
    await assert.rejects(check('unlisted'), /does not charge: String\.prototype\.isWellFormed/u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
