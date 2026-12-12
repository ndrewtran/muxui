import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./linear-work-child.mjs', import.meta.url));
// A run that has not answered by then is stopped and fails.
const RUN_LIMIT_MS = 60_000;

// Runs share the machine's cores with each other, across every check in the process.
let running = 0;
const waiting = [];
const slots = Math.max(1, Math.floor(availableParallelism() / 2));
async function inSlot(work) {
  if (running >= slots) await new Promise((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/**
 * The work one run of `calls` does in a process of its own: the blocks of the source beside `module` that run, plus
 * what the built-in methods they call cost by `linear-work-child.mjs`'s table, and the methods that table does not
 * name. Each call is `[exportName, ...arguments]`, or `[exportName]` to take the previous call's result. `slices` names
 * string methods to charge as a constant, `String.prototype.substring`, `slice` or `substr` only, where code cuts what
 * it read off a flat source, which the engine makes as a slice rather than a copy; see `linear-work-child.mjs`.
 */
export function countWork(module, calls, { slices = [] } = {}) {
  return new Promise((resolve, reject) => {
    const run = spawn(process.execPath, ['--no-warnings', child], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    let result = '';
    let errors = '';
    const timer = setTimeout(() => run.kill(), RUN_LIMIT_MS);
    for (const stream of [run.stdout, run.stderr]) stream.on('data', (chunk) => { if (errors.length < 4000) errors += chunk; });
    // The child reports its counts on a fourth stream, apart from anything the module prints.
    run.stdio[3].setEncoding('utf8');
    run.stdio[3].on('data', (chunk) => { result += chunk; });
    run.on('error', reject);
    run.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code !== 0 || result === '') reject(new Error(`the work count run failed (${signal ?? code}):\n${errors.trim().slice(-2000)}`));
      else {
        const { blocks, charged, unlisted } = JSON.parse(result);
        resolve({ total: blocks + charged, blocks, charged, unlisted });
      }
    });
    run.stdin.end(JSON.stringify({ module: module.href, calls, slices }));
  });
}

/**
 * How much more than linear work may add from twice to four times the input, in units of work. A term that steps with
 * the size, such as one pass per 1,024 characters, adds a unit or two; a quadratic scan over one character in fifty,
 * under a five-hundredth of the work, adds about 190 at 400 characters.
 */
export const EXCESS_LIMIT = 16;

/**
 * Checks that the work of `prepare(size)`'s calls grows linearly with `size` by counting it, rather than timing it, at
 * `size`, twice and four times that. The counts are exact, so a busy machine cannot change them: linear work adds
 * exactly twice as much from twice to four times the size as from once to twice, and any step that grows faster adds
 * more, which fails past `EXCESS_LIMIT`. Every fixture of the converters, the editor and Markdown adds exactly twice as
 * much. A fixed cost such as loading the module drops out of the differences, so `prepare` must make inputs that grow in
 * proportion to `size`. `log`, when given, receives the counts, and `slices` goes to countWork.
 */
export async function assertLinearWork(label, module, prepare, size, { log, slices } = {}) {
  const sizes = [size, size * 2, size * 4];
  const counts = await Promise.all(sizes.map((each) => inSlot(() => countWork(module, prepare(each), { slices }))));
  const [once, twice, four] = counts.map((count) => count.total);
  const excess = four - twice - 2 * (twice - once);
  log?.(`${label}: ${counts.map((count, index) => `${count.total} at ${sizes[index]} (${count.blocks} blocks, ${count.charged} in built-in methods)`).join('; ')}; excess ${excess}`);
  const unlisted = [...new Set(counts.flatMap((count) => count.unlisted))];
  assert.deepEqual(unlisted, [], `${label}: built-in methods the work count does not charge: ${unlisted.join(', ')}`);
  assert.ok(twice > once, `${label}: twice the input did no more work (${once}, ${twice}, ${four})`);
  assert.ok(excess <= EXCESS_LIMIT, `${label}: from twice to four times the input the work grew by ${four - twice}, ${excess} more than twice the ${twice - once} it grew from once to twice (${once}, ${twice}, ${four})`);
}
