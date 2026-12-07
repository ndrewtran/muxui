// Runs the calls `linear-work.mjs` sends on standard input and reports the JavaScript work they did on a fourth stream:
// how many times each block of the source beside the module ran, and how many characters string searches scanned. The
// parent runs this file with V8 tracing every regular expression step, which it counts itself.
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

// A forward search costs the characters it passes over, which a block count sees as one step.
let scanned = 0;
const { indexOf, includes } = String.prototype;
const searched = (text, needle, from) => {
  const start = Math.max(0, Math.min(Math.trunc(Number(from) || 0), text.length));
  const found = indexOf.call(text, needle, start);
  scanned += (found < 0 ? text.length : found) - start;
  return found;
};
String.prototype.indexOf = function indexOfCounted(needle, from) { return searched(String(this), needle, from); };
String.prototype.includes = function includesCounted(needle, from) { return searched(String(this), needle, from) >= 0; };
post('Profiler.takePreciseCoverage');
let value;
for (const [name, ...args] of calls) value = exported[name](...(args.length > 0 ? args : [value]));
const { result } = post('Profiler.takePreciseCoverage');
Object.assign(String.prototype, { indexOf, includes });
let blocks = 0;
for (const script of result) {
  if (!script.url.startsWith(source)) continue;
  for (const fn of script.functions) for (const range of fn.ranges) blocks += range.count;
}
writeSync(3, JSON.stringify({ blocks, scanned }));
