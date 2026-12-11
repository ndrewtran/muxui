import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./linear-work-child.mjs', import.meta.url));
// A run that has not answered by then is stopped and fails.
const RUN_LIMIT_MS = 60_000;
/**
 * How far the work may bend upward, as a share of all the work from the smallest run to the largest: linear work bends
 * by nothing, as its counts are exact, and quadratic work by 0.4. Every fixture of the converters and the editor bends
 * by nothing; a quadratic loop under a hundred times its linear work bends by 0.05.
 */
export const CURVATURE_LIMIT = 0.01;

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
 * name. Each call is `[exportName, ...arguments]`, or `[exportName]` to take the previous call's result.
 */
export function countWork(module, calls) {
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
    run.stdin.end(JSON.stringify({ module: module.href, calls }));
  });
}

/**
 * Checks that the work of `prepare(size)`'s calls grows linearly with `size` by counting it, rather than timing it, at
 * `size`, twice and four times that. The counts are exact, so a busy machine cannot change them: linear work adds
 * exactly twice as much from twice to four times the size as from once to twice, and any step that grows faster adds
 * more, which the check bounds by `CURVATURE_LIMIT` of the work from once to four times. A fixed cost such as loading
 * the module drops out of the differences. `log`, when given, receives the counts.
 */
export async function assertLinearWork(label, module, prepare, size, { log } = {}) {
  const sizes = [size, size * 2, size * 4];
  const counts = await Promise.all(sizes.map((each) => inSlot(() => countWork(module, prepare(each)))));
  const [once, twice, four] = counts.map((count) => count.total);
  const bend = (four - twice - 2 * (twice - once)) / (four - once);
  log?.(`${label}: ${counts.map((count, index) => `${count.total} at ${sizes[index]} (${count.blocks} blocks, ${count.charged} in built-in methods)`).join('; ')}; bend ${bend.toFixed(5)}`);
  const unlisted = [...new Set(counts.flatMap((count) => count.unlisted))];
  assert.deepEqual(unlisted, [], `${label}: built-in methods the work count does not charge: ${unlisted.join(', ')}`);
  assert.ok(twice > once, `${label}: twice the input did no more work (${once}, ${twice}, ${four})`);
  assert.ok(bend <= CURVATURE_LIMIT, `${label}: from twice to four times the input the work grew by ${four - twice}, more than twice the ${twice - once} it grew from once to twice, bending by ${bend.toFixed(4)} of the whole (${once}, ${twice}, ${four})`);
}
