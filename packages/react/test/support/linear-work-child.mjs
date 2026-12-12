// Runs the calls `linear-work.mjs` sends on standard input and reports the work they did on a fourth stream: how many
// times each block of the source beside the module ran, and what the built-in methods they called cost. Every method of
// strings, arrays, typed arrays and regular expressions, each step of an array, string, Set or Map iterator, and the few
// constructors and static functions that scale with their input, is charged by a fixed table; a method the table does
// not name is reported, so the parent fails rather than miss its work.
import { Session } from 'node:inspector';
import { readFileSync, realpathSync, writeSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prefixPattern } from './pattern-shapes.mjs';

const { module, calls, slices = [] } = JSON.parse(readFileSync(0, 'utf8'));
// The string methods a run may charge as a constant: the engine makes a long substring of a flat string as a slice of
// it, so cutting what was read off a source costs nothing to copy, as the parser does. It copies a string made by
// concatenation (a cons string) first, so this is only for code that slices a flat source.
const SLICES = ['String.prototype.substring', 'String.prototype.slice', 'String.prototype.substr'];
const other = slices.filter((name) => !SLICES.includes(name));
if (other.length > 0) throw new Error(`slices may name only ${SLICES.join(', ')}, not ${other.join(', ')}`);
// Scripts carry their real path, as the loader resolves links.
const source = pathToFileURL(`${realpathSync(fileURLToPath(new URL('./', module)))}/`).href;
const session = new Session();
session.connect();
const post = (method, params) => {
  let failure;
  let answer;
  // A session on the same thread answers synchronously.
  session.post(method, params, (error, result) => { failure = error; answer = result; });
  if (failure) throw failure;
  return answer;
};
post('Profiler.enable');
// Block counts cover only code compiled after this, so the module loads next.
post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
const exported = await import(module);
const { indexOf } = String.prototype;

let charged = 0;
const unlisted = new Set();
const size = (item) => (typeof item === 'string' || Array.isArray(item) || ArrayBuffer.isView(item) ? item.length : item instanceof Map || item instanceof Set ? item.size : 0);
const position = (from, length, fallback) => (from === undefined ? fallback : Math.max(0, Math.min(Math.trunc(Number(from) || 0), length)));
// Charges per method, from its receiver, arguments and result. A method absent from its table is unlisted.
const forward = (self, args, result) => {
  const [needle, from] = args;
  const start = position(from, self.length, 0);
  return (result < 0 ? self.length : result) - start + String(needle).length;
};
const backward = (self, args, result) => {
  const start = position(args[1], self.length, self.length);
  return (result < 0 ? start : start - result) + 1;
};
const whole = (self) => self.length + 1;
const wholeAndResult = (self, args, result) => self.length + size(result) + 1;
const constant = () => 0;
const STRING = {
  at: constant, charAt: constant, charCodeAt: constant, codePointAt: constant, toString: constant, valueOf: constant,
  indexOf: forward, includes: (self, args, result) => forward(self, args, result ? Reflect.apply(indexOf, self, args) : -1),
  lastIndexOf: backward,
  startsWith: (self, args) => String(args[0]).length + 1, endsWith: (self, args) => String(args[0]).length + 1,
  slice: (self, args, result) => result.length + 1, substring: (self, args, result) => result.length + 1, substr: (self, args, result) => result.length + 1,
  trim: whole, trimStart: whole, trimEnd: whole,
  replace: wholeAndResult, replaceAll: wholeAndResult, split: wholeAndResult, match: wholeAndResult, matchAll: wholeAndResult, search: whole,
  normalize: wholeAndResult, toLowerCase: wholeAndResult, toUpperCase: wholeAndResult, concat: wholeAndResult, repeat: wholeAndResult,
  padStart: wholeAndResult, padEnd: wholeAndResult, localeCompare: (self, args) => self.length + String(args[0]).length + 1,
  // An iterator costs nothing to make; each step of it is charged on its `next`.
  [Symbol.iterator]: constant,
};
const ARRAY = {
  at: constant, pop: constant, push: (self, args) => args.length, keys: constant, values: constant, entries: constant, [Symbol.iterator]: constant,
  indexOf: (self, args, result) => (result < 0 ? self.length : result + 1), lastIndexOf: whole, includes: whole,
  find: whole, findIndex: whole, findLast: whole, findLastIndex: whole, some: whole, every: whole, forEach: whole,
  map: whole, filter: whole, flatMap: wholeAndResult, flat: wholeAndResult, reduce: whole, reduceRight: whole,
  slice: (self, args, result) => result.length + 1, concat: wholeAndResult, join: wholeAndResult, reverse: whole, fill: whole,
  sort: whole, splice: whole, shift: whole, unshift: whole, toSorted: whole, toReversed: whole, toSpliced: whole, with: whole,
};
const TYPED = { fill: whole, at: constant, [Symbol.iterator]: constant, slice: (self, args, result) => result.length + 1, indexOf: whole, includes: whole };
const REGEXP = {
  // A search scans from where it starts to the end of its match, or to the end of the text. A sticky attempt that fails
  // scans as far as a match could still have begun, so a sticky pattern that scans far and fails, tried again from many
  // positions, costs what it scans each time.
  exec(self, args, result, lastIndex) {
    const text = String(args[0]);
    const start = self.global || self.sticky ? lastIndex : 0;
    if (result !== null) return result.index + result[0].length - start + 1;
    return self.sticky ? reach(self, text, start) + 1 : text.length - start + 1;
  },
  // These run `exec`, which is charged.
  test: constant, toString: constant, [Symbol.replace]: constant, [Symbol.split]: constant, [Symbol.match]: constant,
  [Symbol.matchAll]: constant, [Symbol.search]: constant,
};

const prefixes = new Map();
/**
 * How far from `start` the text goes on as the start of a match of the sticky `pattern`, by `prefixPattern`. Text a
 * match could begin with is closed under taking a shorter start of it, so the length doubles until the text stops
 * fitting and is then halved down to the longest that fits.
 */
function reach(pattern, text, start) {
  const key = `${pattern.flags}/${pattern.source}`;
  if (!prefixes.has(key)) {
    try {
      prefixes.set(key, prefixPattern(pattern));
    } catch {
      // Reported rather than thrown, so code under test that catches errors cannot hide it.
      prefixes.set(key, null);
    }
  }
  const prefix = prefixes.get(key);
  if (prefix === null) {
    unlisted.add(`RegExp /${pattern.source}/${pattern.flags}: a failed sticky search the pattern reader cannot measure`);
    return 0;
  }
  const fits = (length) => {
    prefix.lastIndex = start;
    return prefix.test(text.slice(0, start + length));
  };
  const rest = text.length - start;
  if (!fits(0)) return 0;
  let low = 0;
  let high = 1;
  while (high <= rest && fits(high)) [low, high] = [high, high * 2];
  if (high > rest) {
    if (fits(rest)) return rest;
    high = rest;
  }
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}

const originals = [];
// While a charge is worked out, the built-in methods it calls run uncounted.
let charging = false;
function wrap(target, table, label) {
  for (const key of Reflect.ownKeys(target)) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (key === 'constructor' || typeof descriptor.value !== 'function') continue;
    const original = descriptor.value;
    const name = `${label}.${String(key)}`;
    const charge = slices.includes(name) ? constant : table[key];
    originals.push([target, key, descriptor]);
    Object.defineProperty(target, key, { ...descriptor, value: function counted(...args) {
      if (charging) return Reflect.apply(original, this, args);
      const lastIndex = this instanceof RegExp ? this.lastIndex : 0;
      const result = Reflect.apply(original, this, args);
      if (charge === undefined) unlisted.add(name);
      else {
        charging = true;
        try {
          charged += charge(this, args, result, lastIndex);
        } finally {
          charging = false;
        }
      }
      return result;
    } });
  }
}
function wrapStatic(target, key, charge) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  originals.push([target, key, descriptor]);
  Object.defineProperty(target, key, { ...descriptor, value: function counted(...args) {
    const result = Reflect.apply(descriptor.value, this, args);
    if (!charging) charged += charge(args, result);
    return result;
  } });
}
function wrapConstructor(name, charge) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  const Original = descriptor.value;
  const Counted = class extends Original {
    constructor(...args) {
      super(...args);
      if (!charging) charged += charge(args);
    }
  };
  originals.push([globalThis, name, descriptor]);
  Object.defineProperty(globalThis, name, { ...descriptor, value: Counted });
}

wrap(String.prototype, STRING, 'String.prototype');
wrap(Array.prototype, ARRAY, 'Array.prototype');
wrap(Object.getPrototypeOf(Int32Array.prototype), TYPED, 'TypedArray.prototype');
wrap(RegExp.prototype, REGEXP, 'RegExp.prototype');
// A loop, a spread, destructuring and `new Set` or `new Map` from a list all step an iterator.
for (const [iterator, label] of [[[][Symbol.iterator](), 'ArrayIterator'], [''[Symbol.iterator](), 'StringIterator'], [new Set()[Symbol.iterator](), 'SetIterator'], [new Map()[Symbol.iterator](), 'MapIterator']]) {
  wrap(Object.getPrototypeOf(iterator), { next: () => 1 }, label);
}
wrapStatic(Array, 'from', ([items]) => size(items) + 1);
wrapStatic(String, 'fromCodePoint', (args) => args.length);
wrapStatic(String, 'fromCharCode', (args) => args.length);
wrapStatic(Object, 'keys', (args, result) => result.length + 1);
wrapStatic(Object, 'values', (args, result) => result.length + 1);
wrapStatic(Object, 'entries', (args, result) => result.length + 1);
wrapStatic(JSON, 'stringify', (args, result) => (result?.length ?? 0) + 1);
wrapConstructor('URL', ([input]) => String(input).length + 1);
wrapConstructor('Int32Array', ([length]) => (typeof length === 'number' ? length : size(length)) + 1);

post('Profiler.takePreciseCoverage');
let result;
let failure = null;
try {
  for (const [name, ...args] of calls) result = exported[name](...(args.length > 0 ? args : [result]));
} catch (error) {
  failure = error;
}
const { result: coverage } = post('Profiler.takePreciseCoverage');
// Charged before the methods are restored, which steps an iterator itself.
const work = { charged, unlisted: [...unlisted] };
for (const [target, key, descriptor] of originals.reverse()) Object.defineProperty(target, key, descriptor);
if (failure) throw failure;
let blocks = 0;
for (const script of coverage) {
  if (!script.url.startsWith(source)) continue;
  for (const fn of script.functions) for (const range of fn.ranges) blocks += range.count;
}
writeSync(3, JSON.stringify({ blocks, ...work }));
