// Runs the tasks of ci-jobs.mjs, each in its own process group with a kill limit, for CI and for `pnpm verify`.
//
//   node run-ci.mjs --job <name>        one CI job's tasks in this checkout (CI)
//   node run-ci.mjs                     the local run (`pnpm verify`): the tasks HEAD's change since it left origin/main
//                                       can affect (verify-selection.mjs), every task on Chromium only on any doubt, or
//                                       every task on every engine when the change needs it, in one reused checkout
//   node run-ci.mjs --full              the local run with every task on every engine
//   node run-ci.mjs --plan              what the local run would select for HEAD, with each task's rule; runs nothing
//   node run-ci.mjs --only <a,b,...>    the named tasks in this checkout, for diagnosis; never records a pass
//   node run-ci.mjs --list              every task with its group, job and limit
//   node run-ci.mjs --setup             once per machine: the Playwright browsers and the consumer Node
//
// --jobs N sets the local pool size; --no-record skips the ledger and the proof commit.
// No task is ever retried. Off CI every limit is localLimitMs of its CI limit. Chromium (MUXUI_CHROME_EXECUTABLE), unless
// one is already set, is the pinned playwright-core's headless shell off CI (else the newest cached one), and on CI the
// runner's Chrome in the `figma chrome` jobs only.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { finished } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { CONSUMER_NODE, INHERITED_MUXUI_ENV, LIMITS, TARGET_MS, ciJobs, discoverTasks, docsBuildTask, localLimitMs, repositoryRoot, withoutGitRedirects } from './ci-jobs.mjs';
import { loadPolicy } from './policy.mjs';
import { readPublishSet } from './release-set.mjs';
import { everyEngineReason, isChromiumOnly, leftToCi, selectTasks } from './verify-selection.mjs';
import { discoverWorkspacePackages } from './workspace-packages.mjs';

const local = !process.env.CI;
const HEARTBEAT_MS = 30_000;
const KILL_GRACE_MS = 5_000;
const SETUP_LIMIT_MS = 300_000;
// node's own --test-timeout fires this long before the kill, so a hung test is named in the log before its group dies.
const TEST_TIMEOUT_MARGIN_MS = 3_000;
const stamp = () => new Date().toTimeString().slice(0, 8);
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
const say = (line) => console.log(`${stamp()} ${line}`);
export const limitOf = (task) => (local ? localLimitMs(task.limitMs) : task.limitMs);
const testTimeoutOf = (task) => Math.max(1_000, limitOf(task) - TEST_TIMEOUT_MARGIN_MS);
/** Why `signal` stopped a task: the string it was aborted with, or the job deadline. */
const reasonOf = (signal) => (typeof signal?.reason === 'string' ? signal.reason : 'job deadline reached');

/** Runs git with no inherited variable that would point it at another repository (a hook exports GIT_DIR). */
function gitResult(args, cwd, env = withoutGitRedirects()) {
  return spawnSync('git', args, { cwd, env, encoding: 'utf8' });
}
function git(args, { cwd, env } = {}) {
  const result = gitResult(args, cwd, env);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr?.trim() || result.error?.message}`);
  return result.stdout.trim();
}

/** The calling checkout's git directory shared by every worktree. */
const gitCommonDir = (cwd) => realpathSync(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd }));
/** Where the lock, the ledger and the logs live. */
const verifyDir = (cwd) => join(gitCommonDir(cwd), 'muxui-verify');

/** The headless shell revision the pinned playwright-core drives, from its browsers.json (which its exports leave out). */
function pinnedHeadlessShellRevision() {
  const playwright = dirname(createRequire(join(repositoryRoot, 'packages/react/package.json')).resolve('playwright-core/package.json'));
  return JSON.parse(readFileSync(join(playwright, 'browsers.json'), 'utf8')).browsers.find((browser) => browser.name === 'chromium-headless-shell')?.revision;
}

/**
 * Playwright's headless shell in `cache`: the build `revision` names when it is installed, else the newest one. The
 * default is this checkout's pinned build, so its measurements do not follow whatever another checkout installed last.
 */
export function headlessShell(cache = join(homedir(), 'Library/Caches/ms-playwright'), revision = pinnedHeadlessShellRevision()) {
  if (!existsSync(cache)) return undefined;
  const platform = `mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
  const newestFirst = readdirSync(cache)
    .filter((name) => /^chromium_headless_shell-\d+$/u.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  return [...(revision ? [`chromium_headless_shell-${revision}`] : []), ...newestFirst]
    .map((name) => join(cache, name, `chrome-headless-shell-${platform}`, 'chrome-headless-shell'))
    .find((path) => existsSync(path));
}

/** The consumer Node that `--setup` installs. */
const consumerNodeDir = () => join(homedir(), 'Library/Caches/muxui-local-ci', `node-v${CONSUMER_NODE}-${process.platform}-${process.arch}`);

// ---------- one task ----------

const live = new Set();
const stopGroup = (child, signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };

/** SIGTERM to the child's group, SIGKILL after the grace; resolves once the child has exited and its group is gone. */
function endGroup(child) {
  return new Promise((done) => {
    let timer;
    const finish = () => { clearTimeout(timer); stopGroup(child, 'SIGKILL'); live.delete(child); done(); };
    if (child.exitCode !== null || child.signalCode !== null) return finish();
    child.once('exit', finish);
    stopGroup(child, 'SIGTERM');
    timer = setTimeout(() => stopGroup(child, 'SIGKILL'), KILL_GRACE_MS);
  });
}

/**
 * The environment every child starts from: no variable that redirects git, no MUXUI_* one but INHERITED_MUXUI_ENV (the
 * runner sets the rest, so nothing inherited narrows or redirects a task), and none of the runner's own `node --test`
 * or package-script context.
 */
function baseEnv() {
  const env = withoutGitRedirects();
  for (const name of Object.keys(env)) if (name.startsWith('MUXUI_') && !INHERITED_MUXUI_ENV.includes(name)) delete env[name];
  // Set when the runner itself runs under `node --test`; a task's own `node --test` must report as a top-level run.
  delete env.NODE_TEST_CONTEXT;
  // What `pnpm verify` adds as a package script, so a task sees the same environment however the runner started.
  for (const name of Object.keys(env)) if (/^(?:npm_|PNPM_SCRIPT_SRC_DIR$|INIT_CWD$)/iu.test(name)) delete env[name];
  return env;
}

/** A task's environment: the base, with the runner's own variables and the task's. */
function taskEnv(task, root, shared) {
  const env = baseEnv();
  const cwd = join(root, task.cwd);
  // As `pnpm run` would: the package's and the workspace's bins, and this Node ahead of any version shim.
  env.PATH = [join(cwd, 'node_modules/.bin'), join(root, 'node_modules/.bin'), dirname(process.execPath), env.PATH].join(':');
  env.MUXUI_PREREQUISITES_READY = '1';
  if (task.needs.includes('docs-dist') && shared.docsDist) env.MUXUI_DOCS_DIST = shared.docsDist;
  if (task.needs.includes('storybook') && shared.storybookUrl) env.MUXUI_STORYBOOK_URL = shared.storybookUrl;
  if (task.name === 'node-26-consumer') env.MUXUI_CONSUMER_NODE_DIR ??= consumerNodeDir();
  return { ...env, ...task.env };
}

/** The process a task starts: `node --test` for a file, bash for a command. */
function taskArgv(task) {
  if (task.kind === 'file') return [process.execPath, ['--test', `--test-timeout=${testTimeoutOf(task)}`, '--test-force-exit', task.file]];
  return ['bash', ['-c', task.command]];
}

/**
 * Runs one task in its own process group, logging to `logFile`. At its limit the group gets SIGTERM, then SIGKILL
 * after a grace, and the result is a timeout. `signal` stops it the same way (the job deadline or an interrupt).
 */
export function runTask(task, { root, logFile, shared = {}, signal }) {
  return new Promise((done) => {
    const log = createWriteStream(logFile);
    // A log that cannot be written must not crash the runner; the result is still reported once the stream ends.
    log.on('error', () => {});
    const started = Date.now();
    let lastOutput = started;
    let maxSilenceMs = 0;
    let stopped;
    const [command, args] = taskArgv(task);
    const child = spawn(command, args, { cwd: join(root, task.cwd), env: taskEnv(task, root, shared), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    live.add(child);
    const seen = (chunk) => {
      const now = Date.now();
      maxSilenceMs = Math.max(maxSilenceMs, now - lastOutput);
      lastOutput = now;
      log.write(chunk);
    };
    child.stdout.on('data', seen);
    child.stderr.on('data', seen);
    const stop = (reason) => {
      if (stopped) return;
      stopped = reason;
      log.write(`\n[run-ci] ${reason}: stopping process group ${child.pid}\n`);
      stopGroup(child, 'SIGTERM');
      setTimeout(() => stopGroup(child, 'SIGKILL'), KILL_GRACE_MS).unref();
    };
    const timer = setTimeout(() => stop(`limit of ${seconds(limitOf(task))} reached`), limitOf(task));
    const onAbort = () => stop(reasonOf(signal));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (error) => log.write(`\n[run-ci] could not start: ${error.message}\n`));
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // Anything the task left behind in its group goes with it.
      stopGroup(child, 'SIGKILL');
      live.delete(child);
      const ms = Date.now() - started;
      maxSilenceMs = Math.max(maxSilenceMs, Date.now() - lastOutput);
      // A file that fails once node's own test timeout has passed most likely hit it: still a timeout, named in its log.
      const atTestTimeout = !stopped && task.kind === 'file' && exitCode !== 0 && ms >= testTimeoutOf(task);
      const result = { name: task.name, exitCode, ms, maxSilenceMs, timedOut: Boolean(stopped) || atTestTimeout, stoppedBy: stopped ?? (atTestTimeout ? `node's test timeout of ${seconds(testTimeoutOf(task))}` : undefined), logFile };
      // Reported once the log is fully written (or has failed), so a reader of the log sees all of it.
      log.end();
      finished(log, () => done(result));
    });
  });
}

// ---------- shared services: the docs build and Storybook ----------

const freePort = () => new Promise((resolvePort, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen({ host: '127.0.0.1', port: 0 }, () => {
    const { port } = server.address();
    server.close(() => resolvePort(port));
  });
});

/** Starts one Storybook dev server for the `ci-needs: storybook` tasks. Resolves { url, stop } or throws by its limit. */
async function startStorybook(root, logFile, signal) {
  const appRoot = join(root, 'apps/react-storybook');
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const log = createWriteStream(logFile);
  const env = { ...baseEnv(), MUXUI_PREREQUISITES_READY: '1' };
  env.PATH = [dirname(process.execPath), env.PATH].join(':');
  const child = spawn(join(appRoot, 'node_modules/.bin/storybook'), ['dev', '--ci', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: appRoot, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  live.add(child);
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  // A binary that cannot start emits 'error' (unhandled, it would crash the runner) and then 'close'.
  let startError;
  child.on('error', (error) => { startError = error; log.write(`\n[run-ci] could not start: ${error.message}\n`); });
  const stop = () => endGroup(child);
  const deadline = Date.now() + limitOf({ limitMs: LIMITS.storybookStart });
  while (Date.now() < deadline && !signal?.aborted) {
    if (child.exitCode !== null || startError) break;
    try { if ((await fetch(`${url}/index.json`)).ok) return { url, stop }; } catch { /* not up yet */ }
    await delay(250);
  }
  await stop();
  if (startError) throw new Error(`Storybook could not start: ${startError.message}`);
  throw new Error(signal?.aborted ? `Storybook start stopped: ${reasonOf(signal)}` : `Storybook did not answer at ${url} within ${seconds(limitOf({ limitMs: LIMITS.storybookStart }))} (log: ${logFile})`);
}

// ---------- the pool ----------

/**
 * Runs `tasks` at most `size` at a time, in order, with three constraints: tasks that share a `mutex` never overlap,
 * `ci-needs: docs-dist` tasks wait for the docs build task, and `ci-needs: storybook` tasks for the shared Storybook.
 * A task whose service failed, or a Figma Chrome task without Chrome, is reported as failed without running. Resolves
 * every result.
 */
async function runPool(tasks, { size, root, logDir, shared, signal, onStart = () => {}, onEnd = () => {} }) {
  const results = [];
  const pending = [...tasks];
  const running = new Map();
  const heldMutexes = new Set();
  let docsState = shared.docsDist && !tasks.some((task) => task.kind === 'build') ? 'done' : 'pending';
  const ready = (task) => {
    if (task.mutex && heldMutexes.has(task.mutex)) return false;
    if (task.needs.includes('docs-dist') && docsState === 'pending') return false;
    return true;
  };
  // A Figma Chrome test skips without Chrome, which would pass vacuously.
  const blocked = (task) => (task.needs.includes('docs-dist') && docsState === 'failed' ? 'the docs build failed'
    : task.needs.includes('storybook') && !shared.storybookUrl ? 'Storybook did not start'
      : task.group === 'figma chrome' && !taskEnv(task, root, shared).MUXUI_CHROME_EXECUTABLE ? 'no Chrome found (run `pnpm verify --setup`, or set MUXUI_CHROME_EXECUTABLE), so its tests would skip' : null);
  await new Promise((finish) => {
    const pump = () => {
      while (running.size < size && !signal?.aborted) {
        const index = pending.findIndex(ready);
        if (index < 0) break;
        const [task] = pending.splice(index, 1);
        const why = blocked(task);
        if (why) { const result = { name: task.name, exitCode: null, ms: 0, maxSilenceMs: 0, timedOut: false, notRun: why }; results.push(result); onEnd(task, result); continue; }
        if (task.mutex) heldMutexes.add(task.mutex);
        onStart(task);
        const started = runTask(task, { root, logFile: join(logDir, `${task.name.replace(/[^\w.-]+/gu, '_')}.log`), shared, signal }).then((result) => {
          running.delete(task.name);
          if (task.mutex) heldMutexes.delete(task.mutex);
          if (task.kind === 'build') docsState = result.exitCode === 0 && !result.timedOut ? 'done' : 'failed';
          results.push(result);
          onEnd(task, result);
          pump();
        });
        running.set(task.name, { task, started: Date.now(), promise: started });
      }
      if (running.size === 0 && (pending.length === 0 || signal?.aborted)) finish();
    };
    pump();
  });
  for (const task of pending) results.push({ name: task.name, exitCode: null, ms: 0, maxSilenceMs: 0, timedOut: false, notRun: `never started: ${reasonOf(signal)}` });
  return results;
}

/** START, finish and heartbeat lines around a pool or a setup step. */
function reporter() {
  const running = new Map();
  const timer = setInterval(() => {
    if (running.size === 0) return;
    say(`running: ${[...running].map(([name, started]) => `${name} (${Math.round((Date.now() - started) / 1000)}s)`).join(', ')}`);
  }, HEARTBEAT_MS);
  timer.unref();
  return {
    onStart: (task) => { running.set(task.name, Date.now()); say(`START ${task.name}`); },
    onEnd: (task, result) => {
      running.delete(task.name);
      const verdict = result.notRun ? `NOT RUN (${result.notRun})` : result.timedOut ? `TIMEOUT (${result.stoppedBy})` : result.exitCode === 0 ? 'PASS' : `FAIL (exit ${result.exitCode})`;
      say(`${verdict.split(' ')[0]} ${task.name} ${seconds(result.ms)}${verdict.includes(' ') ? ` ${verdict.slice(verdict.indexOf(' ') + 1)}` : ''}`);
    },
    stop: () => clearInterval(timer),
  };
}

const failedResult = (result) => result.notRun || result.timedOut || result.exitCode !== 0;

/** The end summary; `problems` are run-level failures that are not tasks. Returns whether everything passed. */
function summarize(results, { wallMs, problems = [] }) {
  const failed = results.filter(failedResult);
  const timedOut = failed.filter((result) => result.timedOut);
  console.log(`\n== ${results.length} tasks: ${results.length - failed.length} passed, ${failed.length - timedOut.length} failed, ${timedOut.length} timed out`);
  for (const result of failed) {
    // A stopped `node --test` reports its unfinished test as "Promise resolution is still pending": the stop, not a fault.
    const why = result.notRun ?? (result.timedOut ? `${result.stoppedBy}; any "still pending" test below was cut off by this stop` : undefined);
    console.log(`\n-- ${result.timedOut ? 'TIMEOUT' : result.notRun ? 'NOT RUN' : 'FAIL'} ${result.name} (${seconds(result.ms)})${why ? `: ${why}` : ''}`);
    if (result.logFile && existsSync(result.logFile)) {
      console.log(readFileSync(result.logFile, 'utf8').trimEnd().split('\n').slice(-40).join('\n'));
      console.log(`   log: ${result.logFile}`);
    }
  }
  for (const problem of problems) console.log(`\n-- FAIL ${problem}`);
  const ran = results.filter((result) => !result.notRun);
  console.log('\nslowest:');
  for (const result of [...ran].sort((a, b) => b.ms - a.ms).slice(0, 10)) console.log(`  ${seconds(result.ms).padStart(7)}  ${result.name}`);
  const target = local ? TARGET_MS.local : TARGET_MS.ci;
  const over = ran.filter((result) => result.ms > target).sort((a, b) => b.ms - a.ms);
  console.log(`\nover the ${seconds(target)} target (next to split): ${over.length}`);
  for (const result of over) console.log(`  ${seconds(result.ms).padStart(7)}  ${result.name}`);
  const quietest = [...ran].sort((a, b) => b.maxSilenceMs - a.maxSilenceMs)[0];
  if (quietest) console.log(`\nlongest silence: ${seconds(quietest.maxSilenceMs)} in ${quietest.name}`);
  console.log(`wall time ${seconds(wallMs)}, machine time ${seconds(ran.reduce((sum, result) => sum + result.ms, 0))}`);
  return failed.length === 0 && problems.length === 0;
}

/** Runs `tasks` in `root`: the docs build first where a task reads it, Storybook once where a task needs it. */
export async function runTasks(tasks, { root, logDir, size, signal }) {
  mkdirSync(logDir, { recursive: true });
  const shared = {};
  if (tasks.some((task) => task.needs.includes('docs-dist'))) {
    // CI downloads the build and names it; otherwise it is built here from the tree under test. Readers get an absolute
    // path, since each resolves it from its own folder.
    if (process.env.MUXUI_DOCS_DIST) shared.docsDist = resolve(process.env.MUXUI_DOCS_DIST);
    else {
      shared.docsDist = join(root, 'apps/docs/dist');
      tasks = [docsBuildTask(), ...tasks];
    }
  }
  let storybook;
  if (tasks.some((task) => task.needs.includes('storybook')) && !signal?.aborted) {
    say('START Storybook');
    try {
      storybook = await startStorybook(root, join(logDir, 'storybook-server.log'), signal);
      shared.storybookUrl = storybook.url;
      say(`Storybook at ${storybook.url}`);
    } catch (error) {
      say(`FAIL Storybook: ${error.message}`);
    }
  }
  const report = reporter();
  try {
    return await runPool(tasks, { size, root, logDir, shared, signal, onStart: report.onStart, onEnd: report.onEnd });
  } finally {
    report.stop();
    // Awaited, so a Storybook slow to stop never serves from a tree the next run is already cleaning.
    await storybook?.stop();
  }
}

// ---------- the clean tree ----------

const treeStatus = (root) => git(['status', '--porcelain', '--untracked-files=all'], { cwd: root });

/** CI's guard after Generate: nothing tracked changed and nothing untracked that .gitignore does not cover. */
function requireCleanTree(root) {
  const diff = gitResult(['diff', '--exit-code', '--stat'], root);
  const status = treeStatus(root);
  if (diff.status !== 0 || status !== '') throw new Error(`the tree is not clean after Generate:\n${diff.stdout}${status}`);
}

/** Names every file a run wrote that git sees, against the status taken before it. */
function writtenFiles(root, before) {
  const seen = new Set(before.split('\n'));
  return treeStatus(root).split('\n').filter((line) => line && !seen.has(line));
}

/**
 * A recorded pass must come from the runner of the commit it verifies: uncommitted job rules or Node pin, or those of
 * another commit, would decide what it covers. Compares the working tree (what this process loaded) with `commit`.
 */
export function requireCommittedRunner(repo, commit) {
  const paths = ['--', 'tooling/audits/repository-policy', '.node-version'];
  const untracked = git(['ls-files', '--others', '--exclude-standard', ...paths], { cwd: repo });
  const changed = [git(['diff', '--name-status', commit, ...paths], { cwd: repo }), untracked && untracked.split('\n').map((path) => `?? ${path}`).join('\n')].filter(Boolean).join('\n');
  if (changed) throw new Error(`commit these changes first: a verified pass must come from the runner and job list of the commit it verifies (${commit})\n${changed}`);
}

// ---------- lock, ledger and proof commit ----------

let heldLock;
const processAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
/**
 * A process's start time as ps prints it, or '' when ps cannot say; with the pid it names one process. ps prints local
 * time, so it runs in UTC: two runs with different TZ values must read the same text.
 */
const processStart = (pid) => spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC0' } }).stdout?.trim() ?? '';
const readOwner = (lock) => { try { return JSON.parse(readFileSync(join(lock, 'owner'), 'utf8')); } catch { return undefined; } };
/**
 * A reused pid runs a process that started later, so the start time tells a dead owner from a live one. A start time
 * either side cannot read counts as alive: a live holder must never look reused.
 */
const ownerAlive = (owner) => {
  if (!processAlive(owner.pid)) return false;
  const now = processStart(owner.pid);
  return !now || !owner.started || now === owner.started;
};

/** Moves `path` aside under a unique name and removes it there; a rename is atomic, a recursive removal is not. */
function removeAside(path) {
  const aside = `${path}.removed-${randomUUID()}`;
  try { renameSync(path, aside); } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  rmSync(aside, { recursive: true, force: true });
  return true;
}

/**
 * Clears the lock of a holder that is gone, inside a short mutex of its own (`lock.clearing`), and only while the lock
 * still names that holder (`token`; undefined for a lock with no readable owner), so a waiter never removes a lock
 * another waiter took after it looked.
 */
export function clearStaleLock(lock, token) {
  const clearing = `${lock}.clearing`;
  try { mkdirSync(clearing); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // A clearer that died inside its few milliseconds here.
    try { if (Date.now() - statSync(clearing).mtimeMs > 60_000) rmSync(clearing, { recursive: true, force: true }); } catch { /* just removed */ }
    return false;
  }
  try {
    return existsSync(lock) && readOwner(lock)?.token === token && removeAside(lock);
  } finally {
    rmSync(clearing, { recursive: true, force: true });
  }
}

/**
 * Takes the machine-wide lock, waiting while a live process holds it. The lock is a folder with an owner file, made
 * whole beside it and renamed into place, so it never exists without its owner.
 * Resolves { release, held }: `held()` says whether the lock still names this acquisition.
 */
export async function takeLock(dir, { pollMs = 5_000, signal } = {}) {
  const lock = join(dir, 'lock');
  mkdirSync(dir, { recursive: true });
  const me = { pid: process.pid, started: processStart(process.pid), token: randomUUID(), cwd: process.cwd(), at: new Date().toISOString() };
  const held = () => readOwner(lock)?.token === me.token;
  let lastSaid = 0;
  for (;;) {
    if (signal?.aborted) throw new Error(`stopped while waiting for the verify lock: ${reasonOf(signal)}`);
    const fresh = `${lock}.new-${me.token}`;
    mkdirSync(fresh, { recursive: true });
    writeFileSync(join(fresh, 'owner'), `${JSON.stringify(me)}\n`);
    try {
      renameSync(fresh, lock);
      const release = () => {
        if (heldLock === release) heldLock = undefined;
        if (held()) removeAside(lock);
      };
      heldLock = release;
      return { release, held };
    } catch (error) {
      rmSync(fresh, { recursive: true, force: true });
      if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error;
    }
    const owner = readOwner(lock);
    let unreadable = false;
    try { unreadable = !owner && Date.now() - statSync(lock).mtimeMs > 60_000; } catch { continue; /* just released */ }
    if (((owner && !ownerAlive(owner)) || unreadable) && clearStaleLock(lock, owner?.token)) {
      say(`cleared the lock of ${owner ? `process ${owner.pid}, which is no longer running` : 'a run with no readable owner'}`);
      continue;
    }
    if (Date.now() - lastSaid >= HEARTBEAT_MS) {
      say(`waiting for the verify lock, held by ${owner ? `process ${owner.pid} in ${owner.cwd} since ${owner.at}` : 'a process starting up'}`);
      lastSaid = Date.now();
    }
    try { await delay(pollMs, undefined, { signal }); } catch { /* aborted: the loop's first line says so */ }
  }
}

const ledgerFile = (dir) => join(dir, 'passed');
/**
 * The ledger's pass that lets a run of `tree` stop at once, 'full' or 'scoped', or null: a run that needs every engine
 * (`full`: `--full`, or needsEveryEngine) accepts only a full pass, any other run either. A line is
 * `<tree> <time> <seconds>s <scope>`; a line written before the scope was recorded has three fields, and is full, since
 * every run then was.
 */
export function passedScope(dir, tree, { full = false } = {}) {
  if (!existsSync(ledgerFile(dir))) return null;
  const scopes = readFileSync(ledgerFile(dir), 'utf8').split('\n').map((line) => line.split(' ')).filter((fields) => fields[0] === tree).map((fields) => fields[3] ?? 'full');
  return scopes.includes('full') ? 'full' : !full && scopes.includes('scoped') ? 'scoped' : null;
}
export const recordPass = (dir, tree, ms, scope = 'full') => appendFileSync(ledgerFile(dir), `${tree} ${new Date().toISOString()} ${Math.round(ms / 1000)}s ${scope}\n`);

/** A commit's `Verified-tree` trailer (the tree it proves), or another `Verified-` trailer by `key`; '' when absent. */
export const verifiedTrailer = (repo, rev = 'HEAD', key = 'Verified-tree') => git(['log', '-1', `--format=%(trailers:key=${key},valueonly,separator=)`, rev], { cwd: repo });

/**
 * Whether `rev` already carries a proof of `tree` that says at least `scope`: a full proof covers a scoped pass, never
 * the reverse. A proof from before the scope was recorded has no `Verified-scope` trailer and is full, like its pass.
 */
export function proofCovers(repo, rev, tree, scope) {
  if (verifiedTrailer(repo, rev) !== tree) return false;
  return scope === 'scoped' || (verifiedTrailer(repo, rev, 'Verified-scope') || 'full') === 'full';
}

// Present in the git directory while an operation that rewrites or joins history is stopped part way.
const IN_PROGRESS = ['MERGE_HEAD', 'REBASE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'sequencer'];

/**
 * Adds the empty proof commit on top of `tested` in `repo`, only while a branch's HEAD is still `tested` and no merge,
 * rebase, cherry-pick or revert is under way: same tree, staged work untouched, the repository's own configured
 * identity. Its trailers name the tree and the scope of the pass ('full' or 'scoped'). Returns { commit } or { reason }
 * saying why none was added.
 */
export function addProofCommit(repo, tested, scope = 'full') {
  if (git(['rev-parse', 'HEAD'], { cwd: repo }) !== tested) return { reason: 'HEAD moved during the run' };
  if (gitResult(['symbolic-ref', '-q', 'HEAD'], repo).status !== 0) return { reason: 'HEAD is detached, so no branch would keep it' };
  const gitDir = git(['rev-parse', '--absolute-git-dir'], { cwd: repo });
  const busy = IN_PROGRESS.find((name) => existsSync(join(gitDir, name)));
  if (busy) return { reason: `a merge, rebase, cherry-pick or revert is in progress (${busy})` };
  const tree = git(['rev-parse', `${tested}^{tree}`], { cwd: repo });
  const env = withoutGitRedirects();
  for (const name of Object.keys(env)) if (/^GIT_(AUTHOR|COMMITTER)_/u.test(name)) delete env[name];
  // Both trailers in one paragraph: git reads trailers from the last paragraph only.
  const commit = git(['commit-tree', tree, '-p', tested, '-m', 'Verified locally', '-m', `Verified-tree: ${tree}\nVerified-scope: ${scope}`], { cwd: repo, env });
  git(['update-ref', '-m', 'verify: proof commit', 'HEAD', commit, tested], { cwd: repo });
  return { commit };
}

// ---------- the reused run tree ----------

const defaultCacheRoot = () => (process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache'));

/**
 * The one reused run worktree, one per repository. Not under the git directory: Vite refuses to serve any path with a
 * `.git` segment (its default `server.fs.deny`), so it lives in the user's cache folder (`cacheRoot`).
 */
export function runTreeDir(caller, cacheRoot = defaultCacheRoot()) {
  // An empty HOME makes the default relative, which would put the tree inside whatever folder the run started in.
  if (!isAbsolute(cacheRoot)) throw new Error(`refusing a run tree under ${JSON.stringify(cacheRoot)}: not an absolute path (is HOME set?)`);
  mkdirSync(cacheRoot, { recursive: true });
  return join(realpathSync(cacheRoot), 'muxui-verify', createHash('sha256').update(gitCommonDir(caller)).digest('hex').slice(0, 12), 'tree');
}

const realOr = (path) => { try { return realpathSync(path); } catch { return path; } };
const isLink = (path) => { try { return lstatSync(path).isSymbolicLink(); } catch { return false; } };
const within = (path, folder) => path === folder || path.startsWith(`${folder}${sep}`);
const worktreePaths = (caller) => git(['worktree', 'list', '--porcelain'], { cwd: caller }).split('\n')
  .filter((line) => line.startsWith('worktree ')).map((line) => realOr(line.slice('worktree '.length)));

/** Throws unless `tree` is the run worktree: a detached worktree of the caller's repository, at its own path. */
function assertRunTree(caller, tree) {
  const refuse = (why) => { throw new Error(`refusing to reset ${tree}: ${why}`); };
  if (realpathSync(tree) !== tree) refuse('it is reached through a link');
  if (tree === realpathSync(git(['rev-parse', '--show-toplevel'], { cwd: caller }))) refuse('it is the calling checkout');
  const top = gitResult(['rev-parse', '--show-toplevel'], tree);
  if (top.status !== 0 || realOr(top.stdout.trim()) !== tree) refuse('it is not the top of a git worktree');
  const gitDir = realOr(git(['rev-parse', '--absolute-git-dir'], { cwd: tree }));
  if (dirname(gitDir) !== join(gitCommonDir(caller), 'worktrees')) refuse(`it is not a worktree registered with ${gitCommonDir(caller)} (${gitDir})`);
  if (gitResult(['symbolic-ref', '-q', 'HEAD'], tree).status === 0) refuse('it has a branch checked out, and the run tree is always detached');
}

/**
 * Dependency caches inside each package's node_modules: Vite's own and Storybook's (`.cache/storybook/<version>/<hash>/sb-vite`).
 * A warm one skips Vite's dependency scan, so an import it lacks (a new deep import) re-optimises mid-run and reloads
 * every open Storybook page; without them each run starts cold, as every CI job does.
 */
const DEPENDENCY_CACHES = Object.freeze(['node_modules/.vite', 'node_modules/.cache']);

/**
 * Moves the run worktree (under `cacheRoot`) to `commit` and removes everything untracked, keeping node_modules while
 * the lockfile is unchanged, less its dependency caches. Refuses any path that is not that worktree. Returns its path.
 */
export function resetRunTree(caller, commit, { cacheRoot } = {}) {
  const tree = runTreeDir(caller, cacheRoot);
  const registered = worktreePaths(caller);
  for (const other of registered.filter((path) => path !== tree)) {
    if (within(tree, other) || within(other, tree)) throw new Error(`refusing a run tree at ${tree}: it overlaps the worktree ${other}`);
  }
  // Checked before `worktree add`, which would otherwise create the checkout at a link's target before the refusal.
  mkdirSync(dirname(tree), { recursive: true });
  if (realpathSync(dirname(tree)) !== dirname(tree) || isLink(tree)) throw new Error(`refusing a run tree at ${tree}: it is reached through a link`);
  // A purged cache leaves the tree registered but missing; -f re-adds it at exactly that registered path.
  if (!existsSync(tree)) git(['worktree', 'add', ...(registered.includes(tree) ? ['-f'] : []), '--detach', tree, commit], { cwd: caller });
  assertRunTree(caller, tree);
  const lockfile = () => gitResult(['rev-parse', 'HEAD:pnpm-lock.yaml'], tree).stdout.trim();
  const lockBefore = lockfile();
  git(['checkout', '--quiet', '--force', '--detach', commit], { cwd: tree });
  // Installs stay between runs only while the lockfile is the same: an install over another lockfile's node_modules
  // once left a package out.
  git(['clean', '-ffdxq', ...(lockBefore === lockfile() ? ['-e', 'node_modules'] : [])], { cwd: tree });
  const packageFolders = git(['ls-files', '-z', '--', '*package.json'], { cwd: tree }).split('\0')
    .filter((path) => path.split('/').at(-1) === 'package.json').map((path) => dirname(path));
  for (const folder of packageFolders) for (const cache of DEPENDENCY_CACHES) rmSync(join(tree, folder, cache), { recursive: true, force: true });
  return tree;
}

/**
 * What the run tree gets before its tasks. The install's `prepare` script would copy the tested commit's pre-push hook
 * into the clone's shared hooks folder; MUXUI_SKIP_HOOK_INSTALL makes tooling/git-hooks/install.sh exit at once.
 */
export const RUN_TREE_STEPS = Object.freeze([
  { name: 'install', command: 'pnpm install --frozen-lockfile --prefer-offline', env: { MUXUI_SKIP_HOOK_INSTALL: '1' } },
  { name: 'generate', command: 'pnpm --recursive --sort --workspace-concurrency=1 --if-present run generate', env: {} },
]);

/** Resets the run tree to `commit`, installs and generates. Returns the tree; throws with the step that failed. */
async function prepareRunTree(caller, commit, logDir, signal) {
  const tree = resetRunTree(caller, commit);
  mkdirSync(logDir, { recursive: true });
  const report = reporter();
  try {
    for (const step of RUN_TREE_STEPS) {
      // Over 120 s, so localLimitMs keeps it as it is.
      const task = { ...step, kind: 'command', cwd: '.', needs: [], limitMs: SETUP_LIMIT_MS };
      report.onStart(task);
      const result = await runTask(task, { root: tree, logFile: join(logDir, `00-${step.name}.log`), signal });
      report.onEnd(task, result);
      if (failedResult(result)) throw new Error(`${step.name} failed; log: ${result.logFile}\n${readFileSync(result.logFile, 'utf8').trimEnd().split('\n').slice(-40).join('\n')}`);
    }
  } finally {
    report.stop();
  }
  requireCleanTree(tree);
  return tree;
}

// ---------- the selection ----------

/**
 * What `commit` changes since it left origin/main (their merge-base) as `[{ status, path }]`, from `git diff
 * --name-status`, or null when there is no usable base: no fetched origin/main, or no common ancestor with it. A branch
 * behind main is compared from where it left main. It compares commits, never the working tree, reads no variable such
 * as MUXUI_BASE_REF, and fetches nothing.
 */
export function readChanges(repo, commit) {
  const main = 'refs/remotes/origin/main';
  if (gitResult(['rev-parse', '-q', '--verify', `${main}^{commit}`], repo).status !== 0) return null;
  // Exit 1 with no output: unrelated histories.
  const mergeBase = gitResult(['merge-base', main, commit], repo);
  if (mergeBase.status === 1 && mergeBase.stdout.trim() === '') return null;
  if (mergeBase.status !== 0) throw new Error(`git merge-base ${main} ${commit} failed: ${mergeBase.stderr.trim()}`);
  const base = mergeBase.stdout.trim();
  // -z: `status NUL path NUL` pairs, with no quoting, so any file name survives.
  const diff = gitResult(['diff', '--name-status', '--no-renames', '--no-color', '-z', base, commit], repo);
  if (diff.status !== 0) throw new Error(`git diff ${base} ${commit} failed: ${diff.stderr.trim()}`);
  const fields = diff.stdout.split('\0').slice(0, -1);
  return Array.from({ length: fields.length / 2 }, (_, index) => ({ status: fields[2 * index], path: fields[2 * index + 1] }));
}

/** What the selector reads besides the tasks and the changes, from `root`: in a run, the tested commit's own files. */
export async function selectionInputs(root) {
  return { packages: await discoverWorkspacePackages(root), policy: await loadPolicy(root), publishSet: readPublishSet(root).packages.map((entry) => entry.name) };
}

/**
 * Whether a run of `commit` with `changes` (readChanges) needs every task on every engine, by the selector's own rule
 * and the policy file as committed at `commit`, the one its run tree's selector reads; never the working tree's.
 */
export function needsEveryEngine(repo, commit, changes, full = false) {
  const policy = JSON.parse(git(['show', `${commit}:tooling/audits/repository-policy/repository-policy.json`], { cwd: repo }));
  return everyEngineReason({ changes, policy, full }) !== null;
}

/** Which of the three a selection of `tasks` is, in plain words, with its count; the ledger keeps `full` or `scoped`. */
export function scopeLine(selection, tasks) {
  if (selection.scope === 'full') return `every task on every engine (full): ${tasks.length} tasks`;
  // A Chromium-only run still holds a changed React test file's own Firefox and WebKit tasks.
  const others = selection.tasks.filter(leftToCi).length;
  const kind = !isChromiumOnly(selection, tasks) ? 'the tasks the change can affect'
    : others > 0 ? `every task on Chromium only, plus ${others} on Firefox and WebKit` : 'every task on Chromium only';
  return `${kind} (scoped): ${selection.tasks.length} of ${tasks.length} tasks; GitHub CI runs every task but the figma chrome group on Chromium, Firefox and WebKit on the pull request`;
}

/**
 * The failed tasks of a full run of `tasks` that `selection` (the scoped one its change would have had) leaves out.
 * `misses` may each be a wrong selection rule, or a red main, a flaky timeout or an interrupt. `unlooked` are the
 * Firefox and WebKit tasks a Chromium-only selection leaves to GitHub CI: the engine rule, not a selection miss. Only
 * tasks that ran count, so a change that stops a shared start (Storybook, the docs build) leaves its tasks unlisted;
 * the docs build is in the selection when a task it selects reads the build.
 */
export function selectionMisses(results, selection, tasks) {
  if (selection?.scope !== 'scoped') return { misses: [], unlooked: [] };
  const kept = new Set(selection.tasks.map((task) => task.name));
  if (selection.tasks.some((task) => task.needs.includes('docs-dist'))) kept.add(docsBuildTask().name);
  const failed = results.filter((result) => !result.notRun && failedResult(result) && !kept.has(result.name)).map((result) => result.name);
  const byEngine = new Set(isChromiumOnly(selection, tasks) ? tasks.filter(leftToCi).map((task) => task.name) : []);
  return { misses: failed.filter((name) => !byEngine.has(name)), unlooked: failed.filter((name) => byEngine.has(name)) };
}

/** Why parsed flags cannot run together, or undefined: `--full` and `--plan` are for the local run alone. */
export function flagProblem(values) {
  for (const flag of ['full', 'plan']) {
    const other = values[flag] && ['only', 'job', 'list', 'setup'].find((name) => values[name] !== undefined);
    if (other) return `--${flag} cannot be combined with --${other}`;
  }
  return undefined;
}

// ---------- modes ----------

/** Pool size: half the cores, at most 9. */
const defaultPool = () => Math.max(1, Math.min(9, Math.floor(availableParallelism() / 2)));
// Heaviest first: the one-at-a-time Storybook chain and the browser engines start before the quick unit files.
// The local pool's start order, heaviest first. The Figma Chrome chain runs its files one at a time under one mutex
// (about 17 minutes alone), so it starts first, beside the docs build.
const order = ['figma chrome', 'docs build', 'storybook', 'storybook served', 'browser firefox', 'browser webkit', 'browser chromium', 'browser chromium-only', 'browser scale', 'browser scale docs'];
const weight = (task) => { const index = order.findIndex((group) => task.group === group || task.group.startsWith(`${group} `)); return index < 0 ? order.length + (task.single ? 0 : 1) : index; };
export const heaviestFirst = (tasks) => [...tasks].sort((a, b) => weight(a) - weight(b));

/** The local order: each `exclusive` task alone first (a time budget or an import budget), then the pool. */
async function runLocally(tasks, { root, logDir, size, signal }) {
  const results = await runTasks(tasks.filter((task) => task.exclusive), { root, logDir, size: 1, signal });
  results.push(...await runTasks(heaviestFirst(tasks.filter((task) => !task.exclusive)), { root, logDir, size, signal }));
  return results;
}

const runLogDir = (base, label) => join(base, 'runs', `${new Date().toISOString().replace(/[:.]/gu, '-')}-${label.replace(/[^\w.-]+/gu, '_')}`);

/** Keeps the newest `keep` run log folders under `base/runs`, all written by this runner. */
function pruneRunLogs(base, keep = 10) {
  const runs = join(base, 'runs');
  if (!existsSync(runs)) return;
  for (const name of readdirSync(runs).sort().slice(0, -keep)) rmSync(join(runs, name), { recursive: true, force: true });
}

async function runJob(name, signal) {
  const job = ciJobs().find((entry) => entry.name === name);
  if (!job) throw new Error(`no CI job named ${JSON.stringify(name)}; see --list`);
  if (job.tasks.length === 0) throw new Error(`CI job ${name} has no tasks`);
  if (job.group === 'figma chrome') process.env.MUXUI_CHROME_EXECUTABLE ||= findChrome() ?? '';
  const logDir = join(process.env.RUNNER_TEMP || tmpdir(), 'run-ci-logs', name.replace(/[^\w.-]+/gu, '_'));
  const deadline = new AbortController();
  const timer = setTimeout(() => { say(`job deadline of ${seconds(job.deadlineMs)} reached`); deadline.abort('job deadline reached'); }, job.deadlineMs);
  const started = Date.now();
  const results = await runTasks(job.tasks, { root: repositoryRoot, logDir, size: job.lanes, signal: AbortSignal.any([signal, deadline.signal]) });
  clearTimeout(timer);
  return summarize(results, { wallMs: Date.now() - started });
}

async function runOnly(names, size, signal) {
  if (names.length === 0) throw new Error('--only needs at least one task name; see --list');
  const all = discoverTasks();
  const unknown = names.filter((name) => !all.some((task) => task.name === name));
  if (unknown.length > 0) throw new Error(`no task named ${unknown.map((name) => JSON.stringify(name)).join(', ')}; see --list`);
  const tasks = all.filter((task) => names.includes(task.name));
  const before = treeStatus(repositoryRoot);
  const started = Date.now();
  const logBase = join(tmpdir(), 'muxui-run-ci');
  const logDir = runLogDir(logBase, 'only');
  mkdirSync(logDir, { recursive: true });
  pruneRunLogs(logBase);
  const results = await runLocally(tasks, { root: repositoryRoot, logDir, size, signal });
  const written = writtenFiles(repositoryRoot, before);
  const passed = summarize(results, { wallMs: Date.now() - started, problems: written.length > 0 ? [`the tasks changed the tree:\n${written.join('\n')}`] : [] });
  console.log('no pass recorded (--only)');
  return passed;
}

/** Adds a proof commit for `scope` unless HEAD (`commit`) already carries one that covers it; says which. */
export function proveScope(caller, commit, tree, scope) {
  if (proofCovers(caller, commit, tree, scope)) return 'HEAD already carries its proof';
  const proof = addProofCommit(caller, commit, scope);
  return proof.commit ? `proof commit ${proof.commit} (${scope})` : `no proof commit: ${proof.reason}`;
}

/** The local run: the selected tasks (every task with `full`) against HEAD, in the run tree; records a pass. */
async function runFull({ size, record, full, signal }) {
  const caller = repositoryRoot;
  // Read before the lock's wait, so a commit that lands meanwhile is not verified under this commit's job rules.
  const commit = git(['rev-parse', 'HEAD'], { cwd: caller });
  requireCommittedRunner(caller, commit);
  const changes = readChanges(caller, commit);
  // A scoped pass of this tree, recorded for another change that reached it, never stands in for a change that needs
  // every engine.
  const everyEngine = needsEveryEngine(caller, commit, changes, full);
  const pinned = readFileSync(join(caller, '.node-version'), 'utf8').trim();
  if (process.version !== `v${pinned}`) throw new Error(`this is Node ${process.version}, but the repository pins ${pinned}: run \`pnpm verify\` from the repository root`);
  const base = verifyDir(caller);
  const lock = await takeLock(base, { signal });
  try {
    // From the commit, not HEAD again: HEAD may move between the two reads.
    const tree = git(['rev-parse', `${commit}^{tree}`], { cwd: caller });
    // A pass is kept for its tree whatever main does later. A scoped pass says the tasks its change since its merge-base
    // with origin/main could affect passed (or every task on Chromium only), with that merge-base assumed green.
    const passedAs = passedScope(base, tree, { full: everyEngine });
    if (passedAs) {
      say(`tree ${tree} has already passed (${passedAs})`);
      // An amend, a reset or another branch with the same tree can leave HEAD without its proof, or with a scoped one
      // where a full pass is recorded.
      if (record) console.log(proveScope(caller, commit, tree, passedAs));
      return true;
    }
    const logDir = runLogDir(base, commit.slice(0, 12));
    mkdirSync(logDir, { recursive: true });
    pruneRunLogs(base);
    say(`verifying ${commit} (tree ${tree}); logs in ${logDir}`);
    const started = Date.now();
    const runTree = await prepareRunTree(caller, commit, logDir, signal);
    const before = treeStatus(runTree);
    const all = discoverTasks(runTree);
    const inputs = await selectionInputs(runTree);
    const selection = selectTasks({ tasks: all, changes, full, ...inputs });
    say(scopeLine(selection, all));
    say(selection.reason);
    // The self-check: on --full, what a scoped run would have selected, so a failure it would have skipped is named.
    let wouldSelect;
    if (full) {
      try { wouldSelect = selectTasks({ tasks: all, changes, ...inputs }); } catch (error) { say(`self-check skipped: ${error.message}`); }
    }
    const results = await runLocally(selection.tasks, { root: runTree, logDir, size, signal });
    const written = writtenFiles(runTree, before);
    const passed = summarize(results, { wallMs: Date.now() - started, problems: written.length > 0 ? [`the tasks changed the tree:\n${written.join('\n')}`] : [] });
    if (wouldSelect?.scope === 'scoped') {
      const { misses, unlooked } = selectionMisses(results, wouldSelect, all);
      const failures = misses.length + unlooked.length;
      console.log(`self-check: ${failures} failure${failures === 1 ? '' : 's'} outside what a run without --full would have run, ${scopeLine(wouldSelect, all)}`);
      if (misses.length > 0) console.log('a possible selection miss can also be a red main, a flaky timeout or an interrupt; a task that did not run is not listed');
      for (const name of misses) console.log(`possible selection miss: ${name}`);
      // Firefox and WebKit tasks the Chromium-only rule leaves to GitHub CI: not a miss, but counted.
      for (const name of unlooked) console.log(`failed only where the local run does not look: ${name}`);
    }
    console.log(`ran ${scopeLine(selection, all)}`);
    if (!passed) { console.log('no pass recorded: not every task passed'); return false; }
    if (!record) { console.log('no pass recorded (--no-record)'); return true; }
    if (!lock.held()) { console.log('no pass recorded: the verify lock was taken from this run, so another run may have reset its tree'); return false; }
    recordPass(base, tree, Date.now() - started, selection.scope);
    console.log(`${selection.scope} pass recorded for tree ${tree}; ${proveScope(caller, commit, tree, selection.scope)}`);
    return true;
  } finally {
    lock.release();
  }
}

/** `--plan`: the selection for HEAD's change since it left origin/main, in this checkout, with each task's rule. Runs and records nothing. */
async function plan(full) {
  const changes = readChanges(repositoryRoot, git(['rev-parse', 'HEAD'], { cwd: repositoryRoot }));
  const all = discoverTasks();
  const selection = selectTasks({ tasks: all, changes, full, ...await selectionInputs(repositoryRoot) });
  console.log(scopeLine(selection, all));
  console.log(selection.reason);
  for (const task of selection.tasks) console.log(`${task.name}\t${selection.why.get(task.name)}`);
}

/** Once per machine: Playwright's headless shell, Firefox and WebKit at the pinned driver, and the consumer Node. */
async function setup() {
  const install = spawnSync('pnpm', ['--filter', '@muxui/react', 'exec', 'playwright-core', 'install', 'chromium-headless-shell', 'firefox', 'webkit'], {
    cwd: repositoryRoot, stdio: 'inherit', env: { ...withoutGitRedirects(), PLAYWRIGHT_SKIP_BROWSER_GC: '1' },
  });
  if (install.status !== 0) throw new Error('the Playwright browser install failed');
  const target = consumerNodeDir();
  if (existsSync(join(target, 'bin/node'))) return say(`Node ${CONSUMER_NODE} is already in ${target}`);
  const platform = process.platform === 'darwin' ? 'darwin' : 'linux';
  const archive = `node-v${CONSUMER_NODE}-${platform}-${process.arch}.tar.gz`;
  const origin = `https://nodejs.org/dist/v${CONSUMER_NODE}`;
  const sums = await (await fetch(`${origin}/SHASUMS256.txt`)).text();
  const expected = sums.split('\n').find((line) => line.endsWith(`  ${archive}`))?.split(' ')[0];
  if (!expected) throw new Error(`SHASUMS256.txt lists no ${archive}`);
  const bytes = Buffer.from(await (await fetch(`${origin}/${archive}`)).arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) throw new Error(`${archive} has sha256 ${actual}, expected ${expected}`);
  mkdirSync(dirname(target), { recursive: true });
  const file = join(dirname(target), archive);
  writeFileSync(file, bytes);
  const untar = spawnSync('tar', ['-xzf', file, '-C', dirname(target)], { stdio: 'inherit' });
  rmSync(file, { force: true });
  if (untar.status !== 0) throw new Error(`could not unpack ${archive}`);
  say(`Node ${CONSUMER_NODE} installed in ${target}`);
}

function list() {
  const tasks = discoverTasks();
  const jobOf = new Map(ciJobs(tasks).flatMap((job) => job.tasks.map((task) => [task.name, job.name])));
  for (const task of tasks) console.log([task.name, task.group, jobOf.get(task.name) ?? '-', seconds(limitOf(task)), task.needs.join(',') || '-'].join('\t'));
  const build = docsBuildTask();
  console.log([build.name, build.group, '- (CI: build-docs)', seconds(limitOf(build)), '-'].join('\t'));
  console.log(`${tasks.length} tasks, and the docs build before its readers`);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      job: { type: 'string' }, only: { type: 'string' }, jobs: { type: 'string' },
      list: { type: 'boolean' }, setup: { type: 'boolean' }, 'no-record': { type: 'boolean' },
      full: { type: 'boolean' }, plan: { type: 'boolean' },
    },
  });
  const refused = flagProblem(values);
  if (refused) {
    console.error(refused);
    process.exit(2);
  }
  // An empty value must not fall through to the recorded full run.
  for (const name of ['job', 'only', 'jobs']) {
    if (values[name] !== undefined && values[name].trim() === '') {
      console.error(`--${name} needs a value`);
      process.exit(2);
    }
  }
  // A first interrupt stops starting tasks and ends every running group with its grace; a second, or a run that
  // has not finished by then, exits at once. Any exit, a crash included, kills what is left and gives up the lock.
  const interrupt = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(name, () => {
      if (interrupt.signal.aborted) process.exit(130);
      say(`${name}: stopping every task`);
      interrupt.abort('interrupted');
      setTimeout(() => process.exit(130), KILL_GRACE_MS + 2_000);
    });
  }
  process.on('exit', () => {
    for (const child of live) stopGroup(child, 'SIGKILL');
    heldLock?.();
  });
  // Only a CI job is handed a docs build (the downloaded one); every other run builds its own from the tree it tests.
  if (values.job === undefined) delete process.env.MUXUI_DOCS_DIST;
  // Every browser test finds its Chrome itself; the Figma measurement tests run only when one is named, which the local
  // run does (the pinned headless shell, else the newest cached one, else any Chrome) and CI only in their own jobs (FIGMA_CHROME_IN_CI in
  // ci-jobs.mjs, see runJob).
  if (local) process.env.MUXUI_CHROME_EXECUTABLE ||= headlessShell() ?? findChrome() ?? '';
  if (!process.env.MUXUI_CHROME_EXECUTABLE) delete process.env.MUXUI_CHROME_EXECUTABLE;
  const size = values.jobs !== undefined ? Number(values.jobs) : defaultPool();
  let ok = true;
  try {
    if (!Number.isInteger(size) || size < 1) throw new Error(`--jobs must be a whole number of 1 or more, got ${values.jobs}`);
    const signal = interrupt.signal;
    if (values.list) list();
    else if (values.setup) await setup();
    else if (values.plan) await plan(Boolean(values.full));
    else {
      if (local) say(`chromium: ${process.env.MUXUI_CHROME_EXECUTABLE ?? 'an installed Chrome'}`);
      if (values.job !== undefined) ok = await runJob(values.job, signal);
      else if (values.only !== undefined) ok = await runOnly(values.only.split(',').map((name) => name.trim()).filter(Boolean), size, signal);
      else ok = await runFull({ size, record: !values['no-record'], full: Boolean(values.full), signal });
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    ok = false;
  }
  process.exit(interrupt.signal.aborted ? 130 : ok ? 0 : 1);
}
