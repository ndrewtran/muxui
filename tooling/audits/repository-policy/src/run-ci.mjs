// Runs the tasks of ci-jobs.mjs, each in its own process group with a kill limit, for CI and for `pnpm verify`.
//
//   node run-ci.mjs --job <name>        one CI job's tasks in this checkout (CI)
//   node run-ci.mjs                     the full local run (`pnpm verify`): every task, in one reused checkout
//   node run-ci.mjs --only <a,b,...>    the named tasks in this checkout, for diagnosis; never records a pass
//   node run-ci.mjs --list              every task with its group, job and limit
//   node run-ci.mjs --setup             once per machine: the Playwright browsers and the consumer Node
//
// --jobs N sets the local pool size; --no-record skips the ledger and the proof commit.
// No task is ever retried. Off CI every limit is multiplied by LOCAL_FACTOR, and Chromium is Playwright's headless
// shell (MUXUI_CHROME_EXECUTABLE) unless one is already set.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { CONSUMER_NODE, LIMITS, LOCAL_FACTOR, RUNNER_ONLY_ENV, TARGET_MS, ciJobs, discoverTasks, docsBuildTask, repositoryRoot } from './ci-jobs.mjs';

const local = !process.env.CI;
const HEARTBEAT_MS = 30_000;
const KILL_GRACE_MS = 5_000;
const SETUP_LIMIT_MS = 300_000;
const stamp = () => new Date().toTimeString().slice(0, 8);
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
const say = (line) => console.log(`${stamp()} ${line}`);
export const limitOf = (task) => Math.round(task.limitMs * (local ? LOCAL_FACTOR : 1));

/** The calling checkout's git directory shared by every worktree. */
const gitCommonDir = (cwd) => realpathSync(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd }));
/** Where the lock, the ledger, the run tree and the logs live; MUXUI_VERIFY_DIR moves them (tests). */
export const verifyDir = (cwd = repositoryRoot) => process.env.MUXUI_VERIFY_DIR || join(gitCommonDir(cwd), 'muxui-verify');
/**
 * The one reused run worktree. Not under the git directory: Vite refuses to serve any path with a `.git` segment
 * (its default `server.fs.deny`), so it lives in the user's cache folder, one per repository.
 */
function runTreeDir(cwd) {
  if (process.env.MUXUI_VERIFY_DIR) return join(process.env.MUXUI_VERIFY_DIR, 'tree');
  const cache = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(cache, 'muxui-verify', createHash('sha256').update(gitCommonDir(cwd)).digest('hex').slice(0, 12), 'tree');
}

function git(args, { cwd, env } = {}) {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** The newest Playwright headless shell in the user's browser cache, if one is installed. */
function newestHeadlessShell() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (!existsSync(cache)) return undefined;
  const platform = `mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
  return readdirSync(cache)
    .filter((name) => /^chromium_headless_shell-\d+$/u.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((name) => join(cache, name, `chrome-headless-shell-${platform}`, 'chrome-headless-shell'))
    .find((path) => existsSync(path));
}

/** The consumer Node that `--setup` installs. */
const consumerNodeDir = () => join(homedir(), 'Library/Caches/muxui-local-ci', `node-v${CONSUMER_NODE}-${process.platform}-${process.arch}`);

// ---------- one task ----------

const live = new Set();
const stopGroup = (child, signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };

/** A task's environment: the runner's own variables replace anything inherited, so nothing narrows a task. */
function taskEnv(task, root, shared) {
  const env = { ...process.env };
  for (const name of RUNNER_ONLY_ENV) delete env[name];
  // Set when the runner itself runs under `node --test`; a task's own `node --test` must report as a top-level run.
  delete env.NODE_TEST_CONTEXT;
  // What `pnpm verify` adds as a package script, so a task sees the same environment however the runner started.
  for (const name of Object.keys(env)) if (/^(?:npm_|PNPM_SCRIPT_SRC_DIR$|INIT_CWD$)/iu.test(name)) delete env[name];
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
  if (task.kind === 'file') return [process.execPath, ['--test', `--test-timeout=${limitOf(task)}`, '--test-force-exit', task.file]];
  return ['bash', ['-c', task.command]];
}

/**
 * Runs one task in its own process group, logging to `logFile`. At its limit the group gets SIGTERM, then SIGKILL
 * after a grace, and the result is a timeout. `signal` aborts it the same way (the job deadline).
 */
export function runTask(task, { root, logFile, shared = {}, signal }) {
  return new Promise((done) => {
    const log = createWriteStream(logFile);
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
    const onAbort = () => stop('job deadline reached');
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (error) => log.write(`\n[run-ci] could not start: ${error.message}\n`));
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // Anything the task left behind in its group goes with it.
      stopGroup(child, 'SIGKILL');
      live.delete(child);
      const ms = Date.now() - started;
      maxSilenceMs = Math.max(maxSilenceMs, Date.now() - lastOutput);
      log.end();
      // node's own --test-timeout equals the limit, so a file can fail by itself a moment before the kill: still a timeout.
      const atLimit = !stopped && exitCode !== 0 && ms >= limitOf(task) - 1_000;
      done({ name: task.name, exitCode, ms, maxSilenceMs, timedOut: Boolean(stopped) || atLimit, stoppedBy: stopped ?? (atLimit ? `node's test timeout at the ${seconds(limitOf(task))} limit` : undefined), logFile });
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
async function startStorybook(root, logFile) {
  const appRoot = join(root, 'apps/react-storybook');
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const log = createWriteStream(logFile);
  const child = spawn(join(appRoot, 'node_modules/.bin/storybook'), ['dev', '--ci', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: appRoot, env: { ...process.env, MUXUI_PREREQUISITES_READY: '1' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  live.add(child);
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const stop = () => { stopGroup(child, 'SIGTERM'); setTimeout(() => stopGroup(child, 'SIGKILL'), KILL_GRACE_MS).unref(); live.delete(child); };
  const deadline = Date.now() + limitOf({ limitMs: LIMITS.storybookStart });
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    try { if ((await fetch(`${url}/index.json`)).ok) return { url, stop }; } catch { /* not up yet */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  stop();
  throw new Error(`Storybook did not answer at ${url} within ${seconds(limitOf({ limitMs: LIMITS.storybookStart }))} (log: ${logFile})`);
}

// ---------- the pool ----------

/**
 * Runs `tasks` at most `size` at a time, in order, with three constraints: tasks that share a `mutex` never overlap,
 * `ci-needs: docs-dist` tasks wait for the docs build task, and `ci-needs: storybook` tasks for the shared Storybook.
 * A task whose service failed is reported as failed without running. Resolves every result.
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
  const blocked = (task) => (task.needs.includes('docs-dist') && docsState === 'failed' ? 'the docs build failed'
    : task.needs.includes('storybook') && !shared.storybookUrl ? 'Storybook did not start' : null);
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
  for (const task of pending) results.push({ name: task.name, exitCode: null, ms: 0, maxSilenceMs: 0, timedOut: false, notRun: 'never started before the job deadline' });
  return results;
}

/** START, finish and heartbeat lines around a pool. */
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

/** The end summary; returns whether every task passed. */
function summarize(results, { wallMs }) {
  const failed = results.filter(failedResult);
  const timedOut = failed.filter((result) => result.timedOut);
  console.log(`\n== ${results.length} tasks: ${results.length - failed.length} passed, ${failed.length - timedOut.length} failed, ${timedOut.length} timed out`);
  for (const result of failed) {
    console.log(`\n-- ${result.timedOut ? 'TIMEOUT' : result.notRun ? 'NOT RUN' : 'FAIL'} ${result.name} (${seconds(result.ms)})${result.notRun ? `: ${result.notRun}` : ''}`);
    if (result.logFile && existsSync(result.logFile)) {
      console.log(readFileSync(result.logFile, 'utf8').trimEnd().split('\n').slice(-40).join('\n'));
      console.log(`   log: ${result.logFile}`);
    }
  }
  const ran = results.filter((result) => !result.notRun);
  console.log('\nslowest:');
  for (const result of [...ran].sort((a, b) => b.ms - a.ms).slice(0, 10)) console.log(`  ${seconds(result.ms).padStart(7)}  ${result.name}`);
  const target = Math.round(TARGET_MS * (local ? LOCAL_FACTOR : 1));
  const over = ran.filter((result) => result.ms > target).sort((a, b) => b.ms - a.ms);
  console.log(`\nover the ${seconds(target)} target (next to split): ${over.length}`);
  for (const result of over) console.log(`  ${seconds(result.ms).padStart(7)}  ${result.name}`);
  const quietest = [...ran].sort((a, b) => b.maxSilenceMs - a.maxSilenceMs)[0];
  if (quietest) console.log(`\nlongest silence: ${seconds(quietest.maxSilenceMs)} in ${quietest.name}`);
  console.log(`wall time ${seconds(wallMs)}, machine time ${seconds(ran.reduce((sum, result) => sum + result.ms, 0))}`);
  return failed.length === 0;
}

/** Runs `tasks` in `root`: the docs build first where a task reads it, Storybook once where a task needs it. */
export async function runTasks(tasks, { root, logDir, size, signal }) {
  mkdirSync(logDir, { recursive: true });
  const shared = {};
  if (tasks.some((task) => task.needs.includes('docs-dist'))) {
    // CI downloads the build and names it; otherwise it is built here, where the Scale docs proofs read it.
    if (process.env.MUXUI_DOCS_DIST) shared.docsDist = process.env.MUXUI_DOCS_DIST;
    else {
      shared.docsDist = join(root, 'apps/docs/dist');
      tasks = [docsBuildTask(), ...tasks];
    }
  }
  let storybook;
  if (tasks.some((task) => task.needs.includes('storybook'))) {
    say('START Storybook');
    try {
      storybook = await startStorybook(root, join(logDir, 'storybook-server.log'));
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
    storybook?.stop();
  }
}

// ---------- the clean tree ----------

const treeStatus = (root) => git(['status', '--porcelain', '--untracked-files=all'], { cwd: root });

/** CI's guard after Generate: nothing tracked changed and nothing untracked that .gitignore does not cover. */
function requireCleanTree(root) {
  const diff = spawnSync('git', ['diff', '--exit-code', '--stat'], { cwd: root, encoding: 'utf8' });
  const status = treeStatus(root);
  if (diff.status !== 0 || status !== '') throw new Error(`the tree is not clean after Generate:\n${diff.stdout}${status}`);
}

/** Names every file a run wrote that git sees, against the status taken before it. */
function writtenFiles(root, before) {
  const seen = new Set(before.split('\n'));
  return treeStatus(root).split('\n').filter((line) => line && !seen.has(line));
}

// ---------- lock, ledger and proof commit ----------

let heldLock;
const processAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/** Takes the machine-wide lock (an atomic mkdir with a pid file), waiting while a live process holds it. */
export async function takeLock(dir, { pollMs = 5_000 } = {}) {
  const lock = join(dir, 'lock');
  mkdirSync(dir, { recursive: true });
  let announced = false;
  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, 'owner'), `${process.pid} ${process.cwd()} ${new Date().toISOString()}\n`);
      heldLock = () => { rmSync(lock, { recursive: true, force: true }); heldLock = undefined; };
      return heldLock;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    let owner = '';
    try { owner = readFileSync(join(lock, 'owner'), 'utf8').trim(); } catch { /* being written or removed */ }
    const pid = Number(owner.split(' ')[0]);
    // A lock with no owner after a minute was left by a run that died between taking it and naming itself.
    let ownerless = false;
    try { ownerless = !owner && Date.now() - statSync(lock).mtimeMs > 60_000; } catch { /* just removed */ }
    if ((owner && !processAlive(pid)) || ownerless) {
      say(`clearing the lock of ${owner ? `process ${pid}, which is no longer running` : 'a run that never named itself'}`);
      rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (!announced) { say(`waiting for the verify lock, held by ${owner || 'a process starting up'}`); announced = true; }
    await new Promise((resolveWait) => setTimeout(resolveWait, pollMs));
  }
}

const ledgerFile = (dir) => join(dir, 'passed');
/** Whether a full run has passed this tree. */
export const treePassed = (dir, tree) => existsSync(ledgerFile(dir)) && readFileSync(ledgerFile(dir), 'utf8').split('\n').some((line) => line.split(' ')[0] === tree);
export const recordPass = (dir, tree, ms) => appendFileSync(ledgerFile(dir), `${tree} ${new Date().toISOString()} ${Math.round(ms / 1000)}s\n`);

/** The tree a commit's `Verified-tree` trailer names, or ''. */
export const verifiedTrailer = (repo, rev = 'HEAD') => git(['log', '-1', '--format=%(trailers:key=Verified-tree,valueonly,separator=)', rev], { cwd: repo });

/**
 * Adds the empty proof commit on top of `tested` in `repo`, only while HEAD is still `tested`: same tree, staged work
 * untouched, the repository's own configured identity. Returns the new commit, or null when HEAD moved.
 */
export function addProofCommit(repo, tested) {
  if (git(['rev-parse', 'HEAD'], { cwd: repo }) !== tested) return null;
  const tree = git(['rev-parse', `${tested}^{tree}`], { cwd: repo });
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^GIT_(AUTHOR|COMMITTER)_/u.test(name)) delete env[name];
  const commit = git(['commit-tree', tree, '-p', tested, '-m', 'Verified locally', '-m', `Verified-tree: ${tree}`], { cwd: repo, env });
  git(['update-ref', '-m', 'verify: proof commit', 'HEAD', commit, tested], { cwd: repo });
  return commit;
}

// ---------- the reused run tree ----------

/** Moves the one reused run worktree to `commit`, installs and generates. Throws with the step that failed. */
export async function prepareRunTree(caller, tree, commit, logDir) {
  if (!existsSync(tree)) git(['worktree', 'add', '--detach', tree, commit], { cwd: caller });
  // Only ever reset the runner's own tree, never the checkout that called it.
  const top = realpathSync(git(['rev-parse', '--show-toplevel'], { cwd: tree }));
  if (top !== realpathSync(tree) || top === realpathSync(git(['rev-parse', '--show-toplevel'], { cwd: caller }))) {
    throw new Error(`refusing to reset ${tree}: it is not the run worktree (${top})`);
  }
  const lockfile = () => spawnSync('git', ['rev-parse', 'HEAD:pnpm-lock.yaml'], { cwd: tree, encoding: 'utf8' }).stdout.trim();
  const lockBefore = lockfile();
  git(['checkout', '--quiet', '--force', '--detach', commit], { cwd: tree });
  // Installs stay between runs only while the lockfile is the same: an install over another lockfile's node_modules
  // once left a package out.
  git(['clean', '-ffdxq', ...(lockBefore === lockfile() ? ['-e', 'node_modules'] : [])], { cwd: tree });
  mkdirSync(logDir, { recursive: true });
  const steps = [
    { name: 'install', command: 'pnpm install --frozen-lockfile --prefer-offline' },
    { name: 'generate', command: 'pnpm --recursive --sort --workspace-concurrency=1 --if-present run generate' },
  ];
  for (const step of steps) {
    say(`START ${step.name}`);
    const result = await runTask({ ...step, kind: 'command', cwd: '.', needs: [], env: {}, limitMs: SETUP_LIMIT_MS / (local ? LOCAL_FACTOR : 1) }, { root: tree, logFile: join(logDir, `00-${step.name}.log`) });
    say(`${failedResult(result) ? 'FAIL' : 'PASS'} ${step.name} ${seconds(result.ms)}`);
    if (failedResult(result)) throw new Error(`${step.name} failed; log: ${result.logFile}\n${readFileSync(result.logFile, 'utf8').trimEnd().split('\n').slice(-40).join('\n')}`);
  }
  requireCleanTree(tree);
}

// ---------- modes ----------

/** Pool size: half the cores, at most 9. */
const defaultPool = () => Math.max(1, Math.min(9, Math.floor(availableParallelism() / 2)));
// Heaviest first: the one-at-a-time Storybook chain and the browser engines start before the quick unit files.
const order = ['docs build', 'storybook', 'storybook served', 'browser firefox', 'browser webkit', 'browser chromium', 'browser chromium-only', 'browser scale', 'browser scale docs'];
const weight = (task) => { const index = order.findIndex((group) => task.group === group || task.group.startsWith(`${group} `)); return index < 0 ? order.length + (task.single ? 0 : 1) : index; };
const heaviestFirst = (tasks) => [...tasks].sort((a, b) => weight(a) - weight(b));

const runLogDir = (base, label) => join(base, 'runs', `${new Date().toISOString().replace(/[:.]/gu, '-')}-${label.replace(/[^\w.-]+/gu, '_')}`);

/** Keeps the newest `keep` run log folders under `base/runs`, all written by this runner. */
function pruneRunLogs(base, keep = 10) {
  const runs = join(base, 'runs');
  if (!existsSync(runs)) return;
  for (const name of readdirSync(runs).sort().slice(0, -keep)) rmSync(join(runs, name), { recursive: true, force: true });
}

async function runJob(name) {
  const job = ciJobs().find((entry) => entry.name === name);
  if (!job) throw new Error(`no CI job named ${JSON.stringify(name)}; see --list`);
  if (job.tasks.length === 0) throw new Error(`CI job ${name} has no tasks`);
  const logDir = join(process.env.RUNNER_TEMP || tmpdir(), 'run-ci-logs', name.replace(/[^\w.-]+/gu, '_'));
  const controller = new AbortController();
  const deadline = setTimeout(() => { say(`job deadline of ${seconds(job.deadlineMs)} reached`); controller.abort(); }, job.deadlineMs);
  const started = Date.now();
  const results = await runTasks(job.tasks, { root: repositoryRoot, logDir, size: job.lanes, signal: controller.signal });
  clearTimeout(deadline);
  return summarize(results, { wallMs: Date.now() - started });
}

async function runOnly(names, size) {
  const all = discoverTasks();
  const unknown = names.filter((name) => !all.some((task) => task.name === name));
  if (unknown.length > 0) throw new Error(`no task named ${unknown.map((name) => JSON.stringify(name)).join(', ')}; see --list`);
  const tasks = heaviestFirst(all.filter((task) => names.includes(task.name)));
  const before = treeStatus(repositoryRoot);
  const started = Date.now();
  const logBase = join(tmpdir(), 'muxui-run-ci');
  const logDir = runLogDir(logBase, 'only');
  mkdirSync(logDir, { recursive: true });
  pruneRunLogs(logBase);
  const results = await runTasks(tasks, { root: repositoryRoot, logDir, size });
  const passed = summarize(results, { wallMs: Date.now() - started });
  const written = writtenFiles(repositoryRoot, before);
  if (written.length > 0) console.log(`\nthe tasks changed the tree:\n${written.join('\n')}`);
  console.log('no pass recorded (--only)');
  return passed && written.length === 0;
}

async function runFull({ size, record }) {
  const pinned = readFileSync(join(repositoryRoot, '.node-version'), 'utf8').trim();
  if (process.version !== `v${pinned}`) throw new Error(`this is Node ${process.version}, but the repository pins ${pinned}: run \`pnpm verify\` from the repository root`);
  const caller = repositoryRoot;
  const base = verifyDir(caller);
  const release = await takeLock(base);
  try {
    const commit = git(['rev-parse', 'HEAD'], { cwd: caller });
    const tree = git(['rev-parse', 'HEAD^{tree}'], { cwd: caller });
    if (treePassed(base, tree)) {
      say(`tree ${tree} has already passed`);
      return true;
    }
    const logDir = runLogDir(base, commit.slice(0, 12));
    mkdirSync(logDir, { recursive: true });
    pruneRunLogs(base);
    say(`verifying ${commit} (tree ${tree}); logs in ${logDir}`);
    const runTree = runTreeDir(caller);
    const started = Date.now();
    await prepareRunTree(caller, runTree, commit, logDir);
    const before = treeStatus(runTree);
    const tasks = discoverTasks(runTree);
    // The release pack measures an import time against a budget, so it runs alone first.
    const exclusive = tasks.filter((task) => task.exclusive);
    const results = [...await runTasks(exclusive, { root: runTree, logDir, size: 1 })];
    results.push(...await runTasks(heaviestFirst(tasks.filter((task) => !task.exclusive)), { root: runTree, logDir, size }));
    const written = writtenFiles(runTree, before);
    if (written.length > 0) results.push({ name: 'clean tree after the run', exitCode: 1, ms: 0, maxSilenceMs: 0, timedOut: false, notRun: `tasks wrote ${written.join(', ')}` });
    const passed = summarize(results, { wallMs: Date.now() - started });
    if (!passed) { console.log('no pass recorded: not every task passed'); return false; }
    if (!record) { console.log('no pass recorded (--no-record)'); return true; }
    recordPass(base, tree, Date.now() - started);
    const proof = addProofCommit(caller, commit);
    console.log(`pass recorded for tree ${tree}; ${proof ? `proof commit ${proof}` : 'no proof commit: HEAD moved during the run'}`);
    return true;
  } finally {
    release();
  }
}

/** Once per machine: Playwright's headless shell, Firefox and WebKit at the pinned driver, and the consumer Node. */
async function setup() {
  const install = spawnSync('pnpm', ['--filter', '@muxui/react', 'exec', 'playwright-core', 'install', 'chromium-headless-shell', 'firefox', 'webkit'], {
    cwd: repositoryRoot, stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_GC: '1' },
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
    },
  });
  // An interrupted run stops every task's group and gives up the lock.
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(name, () => {
      for (const child of live) stopGroup(child, 'SIGTERM');
      setTimeout(() => { for (const child of live) stopGroup(child, 'SIGKILL'); heldLock?.(); process.exit(130); }, KILL_GRACE_MS);
    });
  }
  // Only a CI job is handed a docs build (the downloaded one); every other run builds its own from the tree it tests.
  if (!values.job) delete process.env.MUXUI_DOCS_DIST;
  if (local) process.env.MUXUI_CHROME_EXECUTABLE ||= newestHeadlessShell() ?? '';
  if (!process.env.MUXUI_CHROME_EXECUTABLE) delete process.env.MUXUI_CHROME_EXECUTABLE;
  const size = values.jobs ? Number(values.jobs) : defaultPool();
  if (!Number.isInteger(size) || size < 1) throw new Error(`--jobs must be a whole number of 1 or more, got ${values.jobs}`);
  let ok = true;
  try {
    if (values.list) list();
    else if (values.setup) await setup();
    else {
      if (local) say(`chromium: ${process.env.MUXUI_CHROME_EXECUTABLE ?? 'an installed Chrome'}`);
      if (values.job) ok = await runJob(values.job);
      else if (values.only) ok = await runOnly(values.only.split(',').map((name) => name.trim()).filter(Boolean), size);
      else ok = await runFull({ size, record: !values['no-record'] });
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    ok = false;
  }
  process.exit(ok ? 0 : 1);
}
