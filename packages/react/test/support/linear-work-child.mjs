// Runs the calls `linear-work.mjs` sends on standard input and reports the work they did on a fourth stream: how many
// times each block of the source beside the module ran, and what the built-in methods they called cost. Every method of
// strings, arrays, typed arrays and regular expressions, and the few constructors and static functions that scale with
// their input, is charged by a fixed table; a method the table does not name is reported, so the parent fails rather
// than miss its work.
import { Session } from 'node:inspector';
import { readFileSync, realpathSync, writeSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { module, calls } = JSON.parse(readFileSync(0, 'utf8'));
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
  // An iterator costs nothing to make; a loop over it is counted in its blocks, a spread of it is not.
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
  // is charged one step, as what it scanned before failing is not known: a sticky pattern that scans far and fails,
  // tried again from many positions, is not seen here or by the pattern shapes, which pass any sticky search.
  exec(self, args, result, lastIndex) {
    const text = String(args[0]);
    const start = self.global || self.sticky ? lastIndex : 0;
    if (result !== null) return result.index + result[0].length - start + 1;
    return self.sticky ? 1 : text.length - start + 1;
  },
  // These run `exec`, which is charged.
  test: constant, toString: constant, [Symbol.replace]: constant, [Symbol.split]: constant, [Symbol.match]: constant,
  [Symbol.matchAll]: constant, [Symbol.search]: constant,
};

const originals = [];
function wrap(target, table, label) {
  for (const key of Reflect.ownKeys(target)) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (key === 'constructor' || typeof descriptor.value !== 'function') continue;
    const original = descriptor.value;
    const charge = table[key];
    const name = `${label}.${String(key)}`;
    originals.push([target, key, descriptor]);
    Object.defineProperty(target, key, { ...descriptor, value: function counted(...args) {
      const lastIndex = this instanceof RegExp ? this.lastIndex : 0;
      const result = Reflect.apply(original, this, args);
      if (charge === undefined) unlisted.add(name);
      else charged += charge(this, args, result, lastIndex);
      return result;
    } });
  }
}
function wrapStatic(target, key, charge) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  originals.push([target, key, descriptor]);
  Object.defineProperty(target, key, { ...descriptor, value: function counted(...args) {
    const result = Reflect.apply(descriptor.value, this, args);
    charged += charge(args, result);
    return result;
  } });
}
function wrapConstructor(name, charge) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  const Original = descriptor.value;
  const Counted = class extends Original {
    constructor(...args) {
      super(...args);
      charged += charge(args);
    }
  };
  originals.push([globalThis, name, descriptor]);
  Object.defineProperty(globalThis, name, { ...descriptor, value: Counted });
}

wrap(String.prototype, STRING, 'String.prototype');
wrap(Array.prototype, ARRAY, 'Array.prototype');
wrap(Object.getPrototypeOf(Int32Array.prototype), TYPED, 'TypedArray.prototype');
wrap(RegExp.prototype, REGEXP, 'RegExp.prototype');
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
for (const [target, key, descriptor] of originals.reverse()) Object.defineProperty(target, key, descriptor);
if (failure) throw failure;
let blocks = 0;
for (const script of coverage) {
  if (!script.url.startsWith(source)) continue;
  for (const fn of script.functions) for (const range of fn.ranges) blocks += range.count;
}
writeSync(3, JSON.stringify({ blocks, charged, unlisted: [...unlisted] }));
