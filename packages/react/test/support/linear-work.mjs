import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./linear-work-child.mjs', import.meta.url));
// Regular expression steps a run may take before it stops: loading a module takes a fixed number (the editor's takes
// about 230,000), and linear work a few dozen per input character. A quadratic pattern passes the budget within the
// sizes counted, so the run stops there rather than tracing hundreds of megabytes.
const FIXED_STEPS = 1_000_000;
const STEPS_PER_CHARACTER = 200;
const STEP = '\npc = ';

const FLAGS = ['--no-warnings', '--regexp-interpret-all', '--no-regexp-peephole-optimization', '--trace-regexp-bytecodes'];

/**
 * Whether this Node traces each regular expression step. Node 26 does; Node 24 accepts the flag but traces nothing, so
 * there the counts leave regular expressions out, which `assertLinearWork` reports. On Node 26 or later a trace that
 * comes back empty fails instead, so a run there, as CI's, cannot lose the count without saying so.
 */
let probe;
export async function tracesRegularExpressionSteps() {
  probe ??= new Promise((resolve) => {
    const run = spawn(process.execPath, [...FLAGS, '--eval', '/^a*$/.test("aaaa")'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [run.stdout, run.stderr]) stream.on('data', (chunk) => { output += chunk; });
    run.on('close', () => resolve(output.includes(STEP)));
    run.on('error', () => resolve(false));
  });
  const traced = await probe;
  const major = Number(process.versions.node.split('.')[0]);
  assert.ok(traced || major < 26, `Node ${process.versions.node} traced no regular expression steps, which Node 26 does`);
  return traced;
}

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
 * The work one run of `calls` does in a process of its own: the blocks of the source beside `module` that run, the
 * characters its string searches scan, and every regular expression step in the process, which V8 traces in its
 * interpreter, unoptimized so that a step that skips characters takes one step for each. Each call is `[exportName, ...arguments]`, or `[exportName]` to take the previous call's result. Resolves to null
 * when the steps pass `budget`.
 */
function countWork(module, calls, budget) {
  return new Promise((resolve, reject) => {
    const run = spawn(process.execPath, [...FLAGS, child], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    let steps = 0;
    let over = false;
    let result = '';
    let errors = '';
    // Each traced step starts a line with `pc = `; the streams are scanned as they come, a few characters kept across chunks.
    const scan = (stream) => {
      let tail = '\n';
      stream.setEncoding('latin1');
      stream.on('data', (chunk) => {
        const text = tail + chunk;
        for (let at = text.indexOf(STEP); at >= 0; at = text.indexOf(STEP, at + STEP.length)) steps += 1;
        tail = text.slice(-(STEP.length - 1));
        if (errors.length < 4000) errors += chunk.replace(/^pc = .*$\n?/gmu, '');
        if (steps > budget && !over) {
          over = true;
          run.kill();
        }
      });
    };
    scan(run.stdout);
    scan(run.stderr);
    // The child reports its own counts on a fourth stream, apart from the trace.
    run.stdio[3].setEncoding('utf8');
    run.stdio[3].on('data', (chunk) => { result += chunk; });
    run.on('error', reject);
    run.on('close', (code) => {
      if (over) {
        resolve(null);
      } else if (code !== 0 || result === '') {
        reject(new Error(`the work count run failed (${code}):\n${errors.trim().slice(-2000)}`));
      } else {
        const { blocks, scanned } = JSON.parse(result);
        resolve({ total: blocks + scanned + steps, blocks, scanned, steps });
      }
    });
    run.stdin.end(JSON.stringify({ module: module.href, calls }));
  });
}

/**
 * Checks that the work of `prepare(size)`'s calls grows linearly with `size` by counting it, rather than timing it, at
 * `size`, twice and four times that. Counts barely depend on the machine or its load, so a busy machine cannot fail the
 * check and a fast one cannot hide a quadratic step. A fixed cost such as loading the module drops out of the
 * differences: linear work adds twice as much from twice to four times the size as from once to twice, and quadratic
 * work four times as much, so the check fails above three. `log`, when given, receives the counts, and
 * `stepsPerCharacter` raises the step budget for work that runs many expressions over each character.
 */
export async function assertLinearWork(label, module, prepare, size, { log, stepsPerCharacter = STEPS_PER_CHARACTER } = {}) {
  const sizes = [size, size * 2, size * 4];
  if (!(await tracesRegularExpressionSteps())) log?.(`${label}: this Node does not trace regular expression steps, so the counts leave them out`);
  const counts = await Promise.all(sizes.map((each) => inSlot(() => countWork(module, prepare(each), FIXED_STEPS + stepsPerCharacter * each))));
  log?.(`${label}: ${counts.map((count, index) => (count === null ? `over budget at ${sizes[index]}` : `${count.total} at ${sizes[index]} (${count.blocks} blocks, ${count.scanned} scanned, ${count.steps} regular expression steps)`)).join('; ')}`);
  assert.ok(counts.every((count) => count !== null), `${label}: regular expressions took over ${FIXED_STEPS} steps and ${stepsPerCharacter} per input character`);
  const [once, twice, four] = counts.map((count) => count.total);
  assert.ok(twice > once, `${label}: twice the input did no more work (${once}, ${twice}, ${four})`);
  assert.ok(four - twice <= 3 * (twice - once), `${label}: from twice to four times the input the work grew by ${four - twice}, over three times the ${twice - once} it grew from once to twice (${once}, ${twice}, ${four})`);
}
