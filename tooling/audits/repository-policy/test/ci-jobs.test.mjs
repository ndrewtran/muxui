import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { pbkdf2 } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { CONSUMER_NODE, FIGMA_CHROME_FILES, FIGMA_CHROME_IN_CI, JOB_SHAPES, LIMITS, MATRIX_CAP, SKIPPED_TEST_FILES, ciJobNames, ciJobs, ciMatrices, discoverTasks, localLimitMs, readMarkers, repositoryRoot, trackedFiles, withoutGitRedirects } from '../src/ci-jobs.mjs';
import {
  addProofCommit, clearStaleLock, flagProblem, headlessShell, heaviestFirst, needsEveryEngine, passedScope, proofCovers, proveScope, readChanges, recordPass, requireCommittedRunner, resetRunTree, runTask, runTasks, runTreeDir,
  scopeLine, selectionInputs, selectionMisses, takeLock, verifiedTrailer,
} from '../src/run-ci.mjs';

const tasks = discoverTasks();
const tracked = trackedFiles();
// A lock test that would otherwise wait forever on a regression fails at this instead.
const LOCK_TEST_MS = 15_000;

/** A temporary folder that only this test removes. */
function scratch(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'muxui-ci-jobs-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const write = (root, path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
// Scrubbed like the runner's own git calls, so a run from a git hook never writes into the caller's repository.
const git = (cwd, ...args) => {
  const result = spawnSync('git', args, { cwd, env: withoutGitRedirects(), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
function repository(t, files) {
  const root = scratch(t);
  for (const [path, text] of Object.entries(files)) write(root, path, text);
  git(root, 'init', '--quiet', '--initial-branch=main');
  git(root, 'config', 'user.name', 'Repository Owner');
  git(root, 'config', 'user.email', 'owner@example.com');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'fixture');
  return root;
}
/** Runs `run` with `values` in process.env (undefined deletes), then restores the environment. */
function withEnv(values, run) {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const apply = (entries) => { for (const [name, value] of Object.entries(entries)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } };
  apply(values);
  try { return run(); } finally { apply(saved); }
}

test('every tracked test file runs in exactly its tasks, or is on the skip list', () => {
  for (const path of tracked.filter((file) => /\.test\.[cm]?[jt]sx?$/u.test(file))) {
    const commands = tasks.filter((task) => task.covers?.includes(path));
    const own = tasks.filter((task) => task.path === path);
    if (Object.hasOwn(SKIPPED_TEST_FILES, path)) {
      assert.deepEqual([commands.length, own.length], [0, 0], `${path} is skipped but still runs`);
      continue;
    }
    if (commands.length > 0) {
      assert.deepEqual([commands.length, own.length], [1, 0], `${path} runs in more than one task`);
      continue;
    }
    const source = readFileSync(join(repositoryRoot, path), 'utf8');
    const { shards } = readMarkers(source);
    // The file's own shard helper reads `// ci-shards: n` exactly, in its first five lines, and fails any other total.
    if (shards > 1) assert.match(source.split('\n', 5).join('\n'), new RegExp(`^// ci-shards: ${shards}$`, 'mu'), `${path} declares its shards where its helper cannot read them`);
    // Read from the file itself, not from discoverTasks or its list: a React browser file that calls browserEngines()
    // runs in all three engines, any other in Chromium alone.
    const engines = !path.startsWith('packages/react/test/browser/') ? [undefined]
      : /\bbrowserEngines\(\)/u.test(source) ? ['chromium', 'firefox', 'webkit'] : [''];
    assert.equal(own.length, engines.length * shards, `${path} has ${own.length} tasks`);
    assert.deepEqual([...new Set(own.map((task) => task.env.MUXUI_BROWSER_ENGINES))].sort(), engines, `${path} runs in the wrong engines`);
  }
});

// A cross-engine file found only through a helper would drop out of the Firefox and WebKit lists.
test('only harness.mjs defines or wraps browserEngines()', () => {
  const offenders = tracked.filter((path) => /^(packages|apps)\//u.test(path) && /\.[cm]?[jt]sx?$/u.test(path) && !/\.test\./u.test(path)
    && path !== 'packages/react/test/browser/harness.mjs' && /\bbrowserEngines\b/u.test(readFileSync(join(repositoryRoot, path), 'utf8')));
  assert.deepEqual(offenders, []);
});

test('CI jobs: no empty group, unique names, matrices within GitHub’s cap', () => {
  const jobs = ciJobs(tasks);
  assert.throws(() => ciJobs(tasks.filter((task) => task.group !== 'apps unit')), /CI_GROUP_EMPTY: no tasks in apps unit/u);
  const names = ciJobNames(jobs);
  assert.equal(new Set(names).size, names.length);
  for (const [matrix, entries] of Object.entries(ciMatrices(jobs))) assert.ok(entries.length > 0 && entries.length <= MATRIX_CAP, `${matrix} has ${entries.length} jobs`);
  assert.throws(() => ciMatrices(jobs.filter((job) => job.matrix !== 'built')), /CI_MATRIX_EMPTY: no jobs in built/u);
  // Every task is in one job. A browser job runs at most 23 files one at a time, a Storybook served job 14 tasks, a
  // unit job three lanes; every pooled job stops at the job deadline.
  assert.equal(jobs.flatMap((job) => job.tasks).length, tasks.filter((task) => FIGMA_CHROME_IN_CI || task.group !== 'figma chrome').length);
  const most = { browser: [23, 1], 'storybook served': [14, 1], storybook: [18, 1], 'figma chrome': [JOB_SHAPES.figmaChrome.perJob, 1], unit: [54, 3] };
  for (const job of jobs) {
    // Each task fits inside its job's deadline, which `run-ci --job` enforces.
    for (const task of job.tasks) assert.ok(task.limitMs < job.deadlineMs, `${task.name} in ${job.name}`);
    if (job.tasks[0].single) {
      assert.deepEqual([job.tasks.length, job.lanes, job.deadlineMs], [1, 1, job.tasks[0].limitMs + 5_000], job.name);
      continue;
    }
    const kind = job.group.startsWith('browser ') ? 'browser' : job.group.startsWith('storybook') || job.group === 'figma chrome' ? job.group : 'unit';
    assert.ok(job.tasks.length <= most[kind][0], `${job.name} holds ${job.tasks.length} tasks`);
    assert.deepEqual([job.lanes, job.deadlineMs], [most[kind][1], LIMITS.jobDeadline], job.name);
  }
  // A browser job runs one engine, so it restores one browser cache.
  for (const job of jobs.filter((entry) => entry.matrix === 'browser')) assert.equal(new Set(job.tasks.map((task) => task.engine)).size, 1, job.name);
  // Every file has the one limit, WebKit's included.
  assert.deepEqual([...new Set(tasks.filter((task) => task.kind === 'file').map((task) => task.limitMs))], [LIMITS.task]);
});

test('every matrix job carries its timeout in whole minutes: its deadline rounded up, plus three for setup and the log upload', () => {
  const jobs = ciJobs(tasks);
  for (const job of jobs.filter((entry) => entry.matrix)) assert.equal(job.timeout, Math.ceil(job.deadlineMs / 60_000) + 3, job.name);
  // A pooled job (780 s) gets 16 minutes and a job of its own (90 s and 5 s) 5. The Node 26 consumer is in no
  // matrix: its timeout is ci.yml's own, which the workflow test holds.
  assert.deepEqual([...new Set(Object.values(ciMatrices(jobs)).flat().map((entry) => entry.timeout))].sort((a, b) => a - b), [5, 16]);
  assert.deepEqual(jobs.filter((job) => !job.matrix).map((job) => [job.name, job.timeout]), [['node-26-consumer', undefined]]);
  for (const entries of Object.values(ciMatrices(jobs))) {
    for (const entry of entries) assert.equal(entry.timeout, jobs.find((job) => job.name === entry.name).timeout, entry.name);
  }
  // The docs check reads the shared docs build, so CI runs it where the build is downloaded.
  assert.deepEqual(jobs.filter((job) => job.name === 'docs check').map((job) => [job.matrix, job.tasks[0].needs]), [['built', ['docs-dist']]]);
});

test('`ci-jobs.mjs matrix` prints the lines ci.yml reads', () => {
  const printed = spawnSync(process.execPath, [join(repositoryRoot, 'tooling/audits/repository-policy/src/ci-jobs.mjs'), 'matrix'], { encoding: 'utf8' });
  assert.equal(printed.status, 0, printed.stderr);
  const lines = Object.fromEntries(printed.stdout.trim().split('\n').map((line) => line.split(/=(.*)/su).slice(0, 2)));
  assert.deepEqual(Object.keys(lines), ['browser', 'run', 'built', 'consumer-node']);
  assert.deepEqual(Object.fromEntries(['browser', 'run', 'built'].map((key) => [key, JSON.parse(lines[key])])), ciMatrices(ciJobs(tasks)));
  assert.equal(lines['consumer-node'], CONSUMER_NODE);
});

test('the catalog example types are a CI job of their own, stopped 5 s after their limit', () => {
  const path = 'packages/react/test/catalog-examples-types.test.mjs';
  assert.deepEqual(tasks.filter((task) => task.kind === 'file' && task.single).map((task) => task.path), [path]);
  const task = tasks.find((entry) => entry.path === path);
  const job = ciJobs(tasks).find((entry) => entry.tasks.includes(task));
  assert.deepEqual([task.limitMs, job.name, job.tasks.length, job.lanes, job.deadlineMs, job.matrix], [LIMITS.task, path, 1, 1, LIMITS.task + 5_000, 'run']);
});

test('local limits are twice CI’s, at most 120 s, and only the Node 26 consumer check runs alone locally', () => {
  assert.equal(localLimitMs(LIMITS.task), 120_000);
  assert.deepEqual([35_000, 60_000, 90_000, 120_000, 220_000, 300_000].map(localLimitMs), [70_000, 120_000, 120_000, 120_000, 220_000, 300_000]);
  assert.deepEqual(tasks.filter((task) => task.exclusive).map((task) => task.name).sort(), ['node-26-consumer']);
  // The highlighter's time budget is an ordinary task, in CI in the react unit jobs.
  const highlight = ciJobs(tasks).find((job) => job.tasks.some((task) => task.path === 'packages/react/test/code-block-highlight.test.mjs'));
  assert.match(highlight.name, /^react unit \d+\/\d+$/u);
});

test('the Figma Chrome files, every shard, take turns locally, and CI runs them only in jobs of their own', () => {
  const figma = tasks.filter((task) => task.group === 'figma chrome');
  // Every measuring file the generator has: a new one must join the list, or it would run beside the others.
  const measuring = tracked.filter((path) => /^tooling\/generators\/figma\/test\/[^/]+\.test\.mjs$/u.test(path) && /\bMUXUI_CHROME_EXECUTABLE\b/u.test(readFileSync(join(repositoryRoot, path), 'utf8')));
  assert.deepEqual([...new Set(figma.map((task) => task.path))].sort(), [...FIGMA_CHROME_FILES].sort());
  assert.deepEqual(measuring.sort(), [...FIGMA_CHROME_FILES].sort());
  assert.ok(figma.length > FIGMA_CHROME_FILES.size);
  assert.ok(figma.every((task) => task.mutex === 'figma-chrome' && !task.exclusive && !task.single), 'they share the mutex and run in the pool');
  assert.deepEqual(tasks.filter((task) => task.mutex === 'figma-chrome'), figma);
  // Locally each answers within two minutes like any file.
  assert.ok(figma.every((task) => task.limitMs === LIMITS.task));
  assert.equal(ciJobs(tasks).some((job) => job.group === 'figma chrome'), FIGMA_CHROME_IN_CI);
  // Switched on, they are jobs of their own, one run at a time at the raised limit.
  const jobs = ciJobs(tasks, { figmaChromeInCi: true }).filter((job) => job.group === 'figma chrome');
  assert.equal(jobs.length, Math.ceil(figma.length / JOB_SHAPES.figmaChrome.perJob));
  for (const job of jobs) {
    assert.deepEqual([job.matrix, job.lanes, job.deadlineMs, job.tasks.length <= JOB_SHAPES.figmaChrome.perJob], ['run', 1, LIMITS.jobDeadline, true], job.name);
    assert.ok(job.tasks.every((task) => task.limitMs === LIMITS.figmaChrome), job.name);
  }
  // A job whose every task ran to its limit still ends before the job deadline.
  assert.ok(JOB_SHAPES.figmaChrome.perJob * LIMITS.figmaChrome < LIMITS.jobDeadline);
  assert.equal(ciJobNames(ciJobs(tasks, { figmaChromeInCi: true })).length, ciJobNames(ciJobs(tasks, { figmaChromeInCi: false })).length + jobs.length);
});

test('ci-jobs.mjs imports only node builtins and the browser file list', () => {
  const source = readFileSync(join(repositoryRoot, 'tooling/audits/repository-policy/src/ci-jobs.mjs'), 'utf8');
  const imports = [...source.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gmu)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  assert.deepEqual(imports.filter((specifier) => !specifier.startsWith('node:') && specifier !== './browser-test-files.mjs'), []);
});

test('markers: ci-shards and ci-needs in the leading comment lines only', () => {
  assert.deepEqual(readMarkers('#!/usr/bin/env node\n// About this file.\n// ci-shards: 4\n//   ci-needs: storybook\nimport x from "y";\n'), { shards: 4, needs: ['storybook'] });
  assert.deepEqual(readMarkers('import x from "y";\nconst text = "// ci-shards: 4";\n'), { shards: 1, needs: [] });
  assert.throws(() => readMarkers('// ci-shards: 0\n'), /ci-shards must be a whole number/u);
  assert.throws(() => readMarkers('// ci-needs: docs\n'), /ci-needs must be docs-dist or storybook/u);
  // A marker that would be ignored is refused rather than running the file whole.
  for (const misplaced of ['import x from "y";\n// ci-shards: 4\n', '/* ci */\n// ci-needs: storybook\n', '// ci-shards 4\n', '// ci-needs: storybook docs-dist\n']) {
    assert.throws(() => readMarkers(misplaced), /a ci marker must be/u, misplaced);
  }
});

test('markers make shard tasks, docs-dist and Storybook tasks', (t) => {
  const root = repository(t, {
    'packages/react/package.json': '{"name":"react"}',
    'packages/react/test/browser/harness.mjs': 'export function browserEngines() {}\n',
    'packages/react/test/browser/wide.test.mjs': '// ci-shards: 2\nimport { browserEngines } from "./harness.mjs";\nfor (const engine of browserEngines()) {}\n',
    'packages/react/test/browser/plain.test.mjs': 'export {};\n',
    'packages/react/test/tsconfig.json': '{"include":["./types.test.tsx","./*.types.test.tsx"]}',
    'packages/react/test/types.test.tsx': 'export {};\n',
    'packages/react/test/button.types.test.tsx': 'export {};\n',
    'packages/react/test/unchecked.test.tsx': 'export {};\n',
    'apps/docs/package.json': '{"name":"docs"}',
    'apps/docs/scripts/check.mjs': "// ci-needs: docs-dist\n// Not run: test/comment.test.mjs\nrunNode('One', ['--test', resolve(docsRoot, 'test/one.test.mjs')]);\n",
    'apps/docs/test/one.test.mjs': 'export {};\n',
    'apps/docs/test/comment.test.mjs': 'export {};\n',
    'apps/scale/package.json': '{"name":"scale","scripts":{"check:browser:docs":"pnpm --filter @muxui/docs build && node --test test/browser/old-reader.test.mjs"}}',
    'apps/scale/test/browser/old-reader.test.mjs': 'export {};\n',
    'apps/scale/test/browser/reader.test.mjs': '// ci-needs: docs-dist\nexport {};\n',
    'apps/react-storybook/package.json': '{"name":"storybook"}',
    'apps/react-storybook/test/served.test.mjs': '// ci-needs: storybook\n// ci-shards: 3\nexport {};\n',
    'apps/react-storybook/test/own.test.mjs': 'export {};\n',
    'tooling/x/package.json': '{"name":"x"}',
    'tooling/x/test/unit.test.mjs': 'export {};\n',
  });
  write(root, 'packages/react/test/browser/untracked.test.mjs', 'browserEngines();\n');
  const found = new Map(discoverTasks(root).map((task) => [task.name, task]));
  const pick = (name) => {
    const task = found.get(name);
    assert.ok(task, `no task ${name}`);
    return { group: task.group, cwd: task.cwd, file: task.file, env: task.env, needs: task.needs, matrix: task.matrix, mutex: task.mutex };
  };
  assert.ok(!found.has('packages/react/test/browser/untracked.test.mjs'));
  assert.deepEqual(pick('packages/react/test/browser/wide.test.mjs [webkit] 2/2'), {
    group: 'browser webkit', cwd: 'packages/react', file: 'test/browser/wide.test.mjs', env: { MUXUI_BROWSER_ENGINES: 'webkit', MUXUI_TEST_SHARD: '2/2' }, needs: [], matrix: undefined, mutex: undefined,
  });
  assert.equal([...found.keys()].filter((name) => name.startsWith('packages/react/test/browser/wide.test.mjs')).length, 6);
  assert.deepEqual(pick('packages/react/test/browser/plain.test.mjs').env, { MUXUI_BROWSER_ENGINES: '' });
  for (const reader of ['old-reader', 'reader']) {
    assert.deepEqual(pick(`apps/scale/test/browser/${reader}.test.mjs`), { group: 'browser scale docs', cwd: 'apps/scale', file: `test/browser/${reader}.test.mjs`, env: {}, needs: ['docs-dist'], matrix: 'built', mutex: undefined });
  }
  const served = pick('apps/react-storybook/test/served.test.mjs 3/3');
  assert.deepEqual([served.group, served.needs, served.env.MUXUI_TEST_SHARD, served.mutex], ['storybook served', ['storybook'], '3/3', undefined]);
  assert.deepEqual([pick('apps/react-storybook/test/own.test.mjs').group, pick('apps/react-storybook/test/own.test.mjs').mutex], ['storybook', 'storybook']);
  assert.equal(pick('tooling/x/test/unit.test.mjs').group, 'tooling unit');
  // The docs check claims only what it passes to `node --test`, and reads the shared build its marker names.
  assert.deepEqual([found.get('docs check').covers, found.get('docs check').needs, found.get('docs check').matrix], [['apps/docs/test/one.test.mjs'], ['docs-dist'], 'built']);
  assert.ok(!found.has('apps/docs/test/one.test.mjs'));
  assert.ok(found.has('apps/docs/test/comment.test.mjs'));
  // `react types` claims only the files its tsconfig includes; any other .tsx test is left to run as its own task.
  assert.deepEqual(found.get('react types').covers, ['packages/react/test/button.types.test.tsx', 'packages/react/test/types.test.tsx']);
  assert.ok(found.has('packages/react/test/unchecked.test.tsx'));
});

test('a task past its limit is stopped with its whole process group', async (t) => {
  const root = scratch(t);
  const pidFile = join(root, 'child.pid');
  // The test runner cannot interrupt a spawnSync, so only the group kill ends this one.
  write(root, 'stuck.test.mjs', `import { spawnSync } from 'node:child_process';\nimport test from 'node:test';\ntest('stuck', () => { spawnSync('bash', ['-c', 'echo $$ > ${pidFile}; exec sleep 60']); });\n`);
  const result = await runTask({ name: 'stuck', kind: 'file', cwd: '.', file: 'stuck.test.mjs', needs: [], env: {}, limitMs: 1_500 }, { root, logFile: join(root, 'stuck.log') });
  assert.equal(result.timedOut, true);
  assert.ok(result.ms < 10_000, `stopped after ${result.ms} ms`);
  const pid = Number(readFileSync(pidFile, 'utf8'));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.match(readFileSync(join(root, 'stuck.log'), 'utf8'), /limit of .* reached: stopping process group/u);
});

test('a hung test is named by node’s own timeout before the kill', async (t) => {
  const root = scratch(t);
  write(root, 'hung.test.mjs', "import test from 'node:test';\ntest('waits for a frame that never comes', () => new Promise(() => setInterval(() => {}, 1_000)));\n");
  const result = await runTask({ name: 'hung', kind: 'file', cwd: '.', file: 'hung.test.mjs', needs: [], env: {}, limitMs: 4_000 }, { root, logFile: join(root, 'hung.log') });
  const log = readFileSync(join(root, 'hung.log'), 'utf8');
  assert.equal(result.timedOut, true);
  assert.match(result.stoppedBy, /node's test timeout/u);
  assert.match(log, /waits for a frame that never comes/u);
  assert.match(log, /timed out after/u);
  assert.doesNotMatch(log, /stopping process group/u);
});

const loudTask = { name: 'loud', kind: 'command', cwd: '.', command: 'head -c 400000 /dev/zero | tr "\\0" x; echo; echo end-of-output', needs: [], env: {}, limitMs: 10_000 };

test('a task’s result comes after its whole log is written', async (t) => {
  const root = scratch(t);
  // Work on each of libuv's four default threads holds back the log's file writes until after the task has exited,
  // as a busy runner can; a result reported before the log stream finishes then reads a cut-off or empty log.
  const busy = Promise.all(Array.from({ length: 4 }, () => promisify(pbkdf2)('x', 'y', 3_000_000, 32, 'sha256')));
  const result = await runTask(loudTask, { root, logFile: join(root, 'loud.log') });
  const log = readFileSync(join(root, 'loud.log'), 'utf8');
  await busy;
  assert.equal(result.exitCode, 0);
  assert.ok(log.endsWith('\nend-of-output\n'), `the log ends with the last line printed (it has ${log.length} characters)`);
});

test('a log that cannot be written still gives the task’s result', async (t) => {
  const root = scratch(t);
  const result = await runTask(loudTask, { root, logFile: join(root, 'missing/loud.log') });
  assert.equal(result.exitCode, 0);
});

test('at the job deadline the running task is stopped and the rest are named as never started', async (t) => {
  const root = scratch(t);
  const sleeper = (name) => ({ name, group: 'probe', kind: 'command', cwd: '.', command: 'sleep 30', needs: [], env: {}, limitMs: 30_000 });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 500);
  const results = await runTasks([sleeper('first'), sleeper('second')], { root, logDir: join(root, 'logs'), size: 1, signal: controller.signal });
  assert.deepEqual(results.map(({ name, timedOut, stoppedBy, notRun }) => ({ name, timedOut, stoppedBy, notRun })), [
    { name: 'first', timedOut: true, stoppedBy: 'job deadline reached', notRun: undefined },
    { name: 'second', timedOut: false, stoppedBy: undefined, notRun: 'never started: job deadline reached' },
  ]);
});

test('without Chrome a Figma Chrome task fails unrun instead of skipping its tests', async (t) => {
  const root = scratch(t);
  const task = (name, env) => ({ name, group: 'figma chrome', kind: 'command', cwd: '.', command: 'true', needs: [], env, limitMs: 10_000, mutex: 'figma-chrome' });
  const results = await withEnv({ MUXUI_CHROME_EXECUTABLE: undefined }, () => runTasks([task('bare', {}), task('given', { MUXUI_CHROME_EXECUTABLE: '/chrome' })], { root, logDir: join(root, 'logs'), size: 2 }));
  assert.deepEqual(results.map(({ name, exitCode, notRun }) => [name, exitCode, notRun]).sort(), [
    ['bare', null, 'no Chrome found (run `pnpm verify --setup`, or set MUXUI_CHROME_EXECUTABLE), so its tests would skip'],
    ['given', 0, undefined],
  ]);
});

test('a pass is recorded in the ledger, and the proof commit lands only on the tested HEAD', async (t) => {
  const repo = repository(t, { 'a.txt': 'a\n' });
  const dir = scratch(t);
  const tested = git(repo, 'rev-parse', 'HEAD');
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
  assert.equal(passedScope(dir, tree), null);
  recordPass(dir, tree, 61_000, 'full');
  assert.equal(passedScope(dir, tree), 'full');
  assert.match(readFileSync(join(dir, 'passed'), 'utf8'), new RegExp(`^${tree} \\d{4}-\\d\\d-\\d\\dT\\S+ 61s full\\n$`, 'u'));

  // Staged work stays staged and out of the commit; an inherited identity is never used.
  write(repo, 'b.txt', 'b\n');
  git(repo, 'add', 'b.txt');
  const { commit: proof } = withEnv({ GIT_AUTHOR_NAME: 'Someone Else', GIT_CONFIG_PARAMETERS: "'user.name'='Someone Else'" }, () => addProofCommit(repo, tested, 'full'));
  assert.equal(git(repo, 'rev-parse', 'HEAD'), proof);
  assert.equal(git(repo, 'rev-parse', 'HEAD^'), tested);
  assert.equal(git(repo, 'rev-parse', 'HEAD^{tree}'), tree);
  assert.equal(git(repo, 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%B'), `Repository Owner <owner@example.com>|Repository Owner <owner@example.com>|Verified locally\n\nVerified-tree: ${tree}\nVerified-scope: full`);
  assert.deepEqual([verifiedTrailer(repo), verifiedTrailer(repo, 'HEAD', 'Verified-scope')], [tree, 'full']);
  assert.equal(git(repo, 'diff', '--cached', '--name-only'), 'b.txt');
  // HEAD has moved past the tested commit, so nothing is added.
  assert.deepEqual(addProofCommit(repo, tested), { reason: 'HEAD moved during the run' });
  assert.equal(git(repo, 'rev-parse', 'HEAD'), proof);
});

test('no proof commit on a detached HEAD or during a merge', (t) => {
  const repo = repository(t, { 'a.txt': 'a\n' });
  const tested = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '--quiet', '--detach');
  assert.match(addProofCommit(repo, tested).reason, /detached/u);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), tested);

  git(repo, 'checkout', '--quiet', '-b', 'side');
  write(repo, 'a.txt', 'side\n');
  git(repo, 'commit', '--quiet', '-am', 'side');
  git(repo, 'checkout', '--quiet', 'main');
  write(repo, 'a.txt', 'main\n');
  git(repo, 'commit', '--quiet', '-am', 'main');
  const head = git(repo, 'rev-parse', 'HEAD');
  assert.notEqual(spawnSync('git', ['merge', 'side'], { cwd: repo, env: withoutGitRedirects() }).status, 0);
  assert.match(addProofCommit(repo, head).reason, /in progress \(MERGE_HEAD\)/u);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
});

test('the ledger keeps the scope: a --full run accepts only a full pass, and a line with no scope is full', (t) => {
  const dir = scratch(t);
  recordPass(dir, 'tree1', 1_000, 'scoped');
  assert.match(readFileSync(join(dir, 'passed'), 'utf8'), /^tree1 \S+ 1s scoped\n$/u);
  assert.deepEqual([passedScope(dir, 'tree1'), passedScope(dir, 'tree1', { full: true })], ['scoped', null]);
  recordPass(dir, 'tree1', 1_000, 'full');
  assert.deepEqual([passedScope(dir, 'tree1'), passedScope(dir, 'tree1', { full: true })], ['full', 'full']);
  // A line from before the scope was recorded, when every run was full.
  appendFileSync(join(dir, 'passed'), 'tree2 2026-12-01T00:00:00.000Z 800s\n');
  assert.equal(passedScope(dir, 'tree2', { full: true }), 'full');
  assert.equal(passedScope(dir, 'tree'), null);
});

test('a scoped pass of a tree does not satisfy another change to that tree that needs every engine', (t) => {
  const policyPath = 'tooling/audits/repository-policy/repository-policy.json';
  const committedPolicy = JSON.stringify({ globalTaskInputs: ['pnpm-lock.yaml'], verifyEveryEngineInputs: ['harness.mjs'] });
  const repo = repository(t, { 'pnpm-lock.yaml': 'v1\n', [policyPath]: committedPolicy });
  const dir = scratch(t);
  const old = git(repo, 'rev-parse', 'HEAD');
  // main bumps the lockfile; a pass at main's own HEAD has no change, so it is scoped.
  write(repo, 'pnpm-lock.yaml', 'v2\n');
  git(repo, 'commit', '--quiet', '-am', 'bump');
  const main = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'update-ref', 'refs/remotes/origin/main', main);
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
  assert.equal(needsEveryEngine(repo, main, readChanges(repo, main)), false);
  recordPass(dir, tree, 1_000, 'scoped');
  // A branch from the older main makes the same bump: the same tree, but its change holds the lockfile.
  git(repo, 'checkout', '--quiet', '-b', 'feature', old);
  write(repo, 'pnpm-lock.yaml', 'v2\n');
  git(repo, 'commit', '--quiet', '-am', 'same bump');
  const feature = git(repo, 'rev-parse', 'HEAD');
  assert.equal(git(repo, 'rev-parse', 'HEAD^{tree}'), tree);
  assert.deepEqual(readChanges(repo, feature), [{ status: 'M', path: 'pnpm-lock.yaml' }]);
  // An uncommitted policy edit does not count: the committed one decides.
  write(repo, policyPath, JSON.stringify({ globalTaskInputs: [] }));
  assert.equal(needsEveryEngine(repo, feature, readChanges(repo, feature)), true);
  assert.equal(passedScope(dir, tree, { full: needsEveryEngine(repo, feature, readChanges(repo, feature)) }), null);
  assert.equal(passedScope(dir, tree, { full: needsEveryEngine(repo, main, readChanges(repo, main)) }), 'scoped');
  // No base, or --full, needs every engine too.
  assert.equal(needsEveryEngine(repo, main, null), true);
  assert.equal(needsEveryEngine(repo, main, [], true), true);
  recordPass(dir, tree, 1_000, 'full');
  assert.equal(passedScope(dir, tree, { full: needsEveryEngine(repo, feature, readChanges(repo, feature)) }), 'full');
});

test('a scoped proof gets a full one on top when a full pass lands; a proof with no scope is full', (t) => {
  const repo = repository(t, { 'a.txt': 'a\n' });
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
  const head = () => git(repo, 'rev-parse', 'HEAD');
  const tested = head();
  assert.match(proveScope(repo, tested, tree, 'scoped'), /^proof commit \w+ \(scoped\)$/u);
  const scoped = head();
  assert.deepEqual([git(repo, 'rev-parse', 'HEAD^'), verifiedTrailer(repo), verifiedTrailer(repo, 'HEAD', 'Verified-scope')], [tested, tree, 'scoped']);
  assert.equal(proveScope(repo, scoped, tree, 'scoped'), 'HEAD already carries its proof');
  assert.equal(head(), scoped);
  assert.match(proveScope(repo, scoped, tree, 'full'), /\(full\)$/u);
  assert.deepEqual([git(repo, 'rev-parse', 'HEAD^'), verifiedTrailer(repo), verifiedTrailer(repo, 'HEAD', 'Verified-scope')], [scoped, tree, 'full']);
  // A full proof covers a scoped pass.
  assert.equal(proveScope(repo, head(), tree, 'scoped'), 'HEAD already carries its proof');
  // A proof written before the scope was recorded.
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'Verified locally', '-m', `Verified-tree: ${tree}`);
  assert.equal(proofCovers(repo, 'HEAD', tree, 'full'), true);
  assert.equal(proofCovers(repo, 'HEAD', 'another tree', 'scoped'), false);
});

test('the change list is HEAD since it left origin/main, null without a common ancestor, for any file name', (t) => {
  const repo = repository(t, { 'kept.txt': 'k\n', 'gone.txt': 'g\n', 'edit.txt': 'e\n' });
  const head = () => git(repo, 'rev-parse', 'HEAD');
  const base = head();
  assert.equal(readChanges(repo, base), null, 'no origin/main');
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  assert.deepEqual(readChanges(repo, base), []);
  write(repo, 'edit.txt', 'changed\n');
  rmSync(join(repo, 'gone.txt'));
  for (const path of ['with space.txt', 'line\nbreak.txt', 'dir/new.mjs']) write(repo, path, 'new\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', 'feature');
  const feature = head();
  // Uncommitted work is never part of it, and no inherited base is read.
  write(repo, 'kept.txt', 'uncommitted\n');
  write(repo, 'untracked.txt', 'x\n');
  const expected = [
    { status: 'A', path: 'dir/new.mjs' }, { status: 'M', path: 'edit.txt' }, { status: 'D', path: 'gone.txt' },
    { status: 'A', path: 'line\nbreak.txt' }, { status: 'A', path: 'with space.txt' },
  ];
  assert.deepEqual(withEnv({ MUXUI_BASE_REF: base }, () => readChanges(repo, feature)), expected);
  // origin/main moves on: the old base is behind it and the feature has diverged; each is compared from where it left
  // main, so main's own change is in neither list.
  git(repo, 'stash', '--include-untracked', '--quiet');
  git(repo, 'checkout', '--quiet', '-b', 'later', base);
  write(repo, 'main-only.txt', 'm\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', 'later main');
  git(repo, 'update-ref', 'refs/remotes/origin/main', head());
  assert.deepEqual([readChanges(repo, base), readChanges(repo, feature)], [[], expected]);
  // Merging main in moves the base up, and the list is still the feature's own changes.
  git(repo, 'checkout', '--quiet', 'main');
  git(repo, 'merge', '--quiet', '--no-edit', 'later');
  assert.deepEqual(readChanges(repo, head()), expected);
  // A main with no common ancestor gives no base.
  git(repo, 'checkout', '--quiet', '--orphan', 'unrelated');
  git(repo, 'commit', '--quiet', '-m', 'unrelated');
  git(repo, 'update-ref', 'refs/remotes/origin/main', head());
  assert.equal(readChanges(repo, feature), null);
});

test('the self-check names failed tasks a scoped selection leaves out, apart from the engine rule’s', () => {
  const task = (name, needs = [], engine) => ({ name, needs, engine });
  const results = [
    { name: 'kept', exitCode: 1 }, { name: 'left out', exitCode: 1 }, { name: 'left out, passed', exitCode: 0 },
    { name: 'left out, timed out', exitCode: null, timedOut: true }, { name: 'not run', exitCode: null, notRun: 'the docs build failed' },
    { name: 'docs build', exitCode: 1 }, { name: 'a [webkit]', exitCode: 1 },
  ];
  const all = [task('kept'), task('left out'), task('left out, passed'), task('left out, timed out'), task('not run'), task('a [webkit]', [], 'webkit')];
  const scoped = { scope: 'scoped', tasks: [task('kept')] };
  // A narrow selection: a Firefox or WebKit task it leaves out is a possible miss like any other.
  assert.deepEqual(selectionMisses(results, scoped, all), { misses: ['left out', 'left out, timed out', 'docs build', 'a [webkit]'], unlooked: [] });
  // The docs build runs whenever a selected task reads it.
  assert.deepEqual(selectionMisses(results, { scope: 'scoped', tasks: [task('kept'), task('reader', ['docs-dist'])] }, all).misses, ['left out', 'left out, timed out', 'a [webkit]']);
  // Every task on Chromium only: a WebKit failure is where the local run does not look, not a selection miss.
  const chromium = { scope: 'scoped', tasks: all.filter((item) => !item.engine) };
  assert.deepEqual(selectionMisses(results, chromium, all), { misses: ['docs build'], unlooked: ['a [webkit]'] });
  // A full selection, or none, has nothing to compare.
  const none = { misses: [], unlooked: [] };
  assert.deepEqual([selectionMisses(results, { ...scoped, scope: 'full' }, all), selectionMisses(results, undefined, all)], [none, none]);
  // A Chromium-only run that also holds a changed React test file's own WebKit task says so.
  assert.deepEqual([scopeLine(scoped, all), scopeLine(chromium, all), scopeLine({ scope: 'scoped', tasks: all }, all), scopeLine({ ...scoped, scope: 'full' }, all)], [
    'the tasks the change can affect (scoped): 1 of 6 tasks; GitHub CI runs every task but the figma chrome group on Chromium, Firefox and WebKit on the pull request',
    'every task on Chromium only (scoped): 5 of 6 tasks; GitHub CI runs every task but the figma chrome group on Chromium, Firefox and WebKit on the pull request',
    'every task on Chromium only, plus 1 on Firefox and WebKit (scoped): 6 of 6 tasks; GitHub CI runs every task but the figma chrome group on Chromium, Firefox and WebKit on the pull request',
    'every task on every engine (full): 6 tasks',
  ]);
});

test('--full and --plan refuse --only, --job, --list and --setup', () => {
  for (const flag of ['full', 'plan']) {
    for (const [other, value] of [['only', 'a'], ['job', 'b'], ['list', true], ['setup', true]]) {
      assert.equal(flagProblem({ [flag]: true, [other]: value }), `--${flag} cannot be combined with --${other}`);
    }
  }
  assert.equal(flagProblem({ full: true, plan: true, 'no-record': true, jobs: '4' }), undefined);
  assert.equal(flagProblem({ only: 'a', list: true }), undefined);
  // The command line refuses before any mode starts (--list would print every task).
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const refused = spawnSync(process.execPath, [join(repositoryRoot, 'tooling/audits/repository-policy/src/run-ci.mjs'), '--full', '--list'], { env, encoding: 'utf8' });
  assert.deepEqual([refused.status, refused.stdout, refused.stderr], [2, '', '--full cannot be combined with --list\n']);
});

test('the selector reads the packages, the policy and the publish set names from the tree it is given', async () => {
  const inputs = await selectionInputs(repositoryRoot);
  assert.ok(inputs.packages.some((entry) => entry.name === '@muxui/react' && entry.path === 'packages/react'));
  assert.ok(Array.isArray(inputs.policy.globalTaskInputs));
  const publishSet = JSON.parse(readFileSync(join(repositoryRoot, 'tooling/audits/repository-policy/publish-set.json'), 'utf8'));
  assert.deepEqual(inputs.publishSet, publishSet.packages.map((entry) => entry.name));
});

test('a full run refuses runner code or a Node pin other than its commit’s', (t) => {
  const repo = repository(t, { '.node-version': '24.0.0\n', 'tooling/audits/repository-policy/src/run-ci.mjs': 'export {};\n', 'other.txt': 'x\n' });
  const first = git(repo, 'rev-parse', 'HEAD');
  requireCommittedRunner(repo, first);
  write(repo, 'other.txt', 'changed\n');
  requireCommittedRunner(repo, first);
  write(repo, 'tooling/audits/repository-policy/src/new.mjs', 'export {};\n');
  assert.throws(() => requireCommittedRunner(repo, first), /commit these changes first[\s\S]*new\.mjs/u);
  git(repo, 'add', '.');
  git(repo, 'commit', '--quiet', '-m', 'runner');
  const second = git(repo, 'rev-parse', 'HEAD');
  requireCommittedRunner(repo, second);
  // The loaded runner is the second commit's, so the first (read before a commit landed) is refused.
  assert.throws(() => requireCommittedRunner(repo, first), /commit these changes first[\s\S]*new\.mjs/u);
  write(repo, '.node-version', '26.0.0\n');
  assert.throws(() => requireCommittedRunner(repo, second), /\.node-version/u);
});

test('the lock is taken atomically and a dead holder’s lock is cleared', async (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'lock'));
  // A process id that cannot be running.
  writeFileSync(join(dir, 'lock', 'owner'), '{"pid":2147483646,"started":"","token":"dead"}\n');
  const first = await takeLock(dir, { pollMs: 10, signal: AbortSignal.timeout(LOCK_TEST_MS) });
  assert.equal(JSON.parse(readFileSync(join(dir, 'lock', 'owner'), 'utf8')).pid, process.pid);
  assert.equal(first.held(), true);
  let second = false;
  const waiting = takeLock(dir, { pollMs: 10, signal: AbortSignal.timeout(LOCK_TEST_MS) }).then((lock) => { second = true; lock.release(); });
  await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  assert.equal(second, false, 'a second run waits for a live holder');
  first.release();
  await waiting;
  assert.equal(second, true);
  assert.deepEqual(readdirSync(dir), []);
});

test('a lock whose pid now names a later process is cleared', async (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'lock'));
  // This process is alive, but it did not start at that time, so the pid was reused.
  writeFileSync(join(dir, 'lock', 'owner'), `${JSON.stringify({ pid: process.pid, started: 'Thu Jan  1 00:00:00 1970', token: 'old' })}\n`);
  const lock = await takeLock(dir, { pollMs: 10, signal: AbortSignal.timeout(LOCK_TEST_MS) });
  assert.equal(lock.held(), true);
  lock.release();
  // A live holder whose start time could not be read is never taken for a reused pid.
  mkdirSync(join(dir, 'lock'));
  writeFileSync(join(dir, 'lock', 'owner'), `${JSON.stringify({ pid: process.pid, started: '', token: 'unread' })}\n`);
  await assert.rejects(takeLock(dir, { pollMs: 10, signal: AbortSignal.timeout(300) }), /stopped while waiting/u);
  assert.equal(JSON.parse(readFileSync(join(dir, 'lock', 'owner'), 'utf8')).token, 'unread');
});

test('a holder whose lock was taken from it knows', async (t) => {
  const dir = scratch(t);
  const lock = await takeLock(dir, { pollMs: 10, signal: AbortSignal.timeout(LOCK_TEST_MS) });
  renameSync(join(dir, 'lock'), join(dir, 'gone'));
  mkdirSync(join(dir, 'lock'));
  writeFileSync(join(dir, 'lock', 'owner'), '{"pid":1,"token":"other"}\n');
  assert.equal(lock.held(), false);
  // Releasing leaves the other holder's lock alone.
  lock.release();
  assert.ok(existsSync(join(dir, 'lock', 'owner')));
});

test('waiters clearing one stale lock at once hold it one at a time', { timeout: LOCK_TEST_MS * 2 }, async (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'lock'));
  writeFileSync(join(dir, 'lock', 'owner'), '{"pid":2147483646,"started":"","token":"dead"}\n');
  const log = join(dir, 'log');
  const script = join(scratch(t), 'waiter.mjs');
  writeFileSync(script, [
    `import { appendFileSync } from 'node:fs';`,
    `import { takeLock } from ${JSON.stringify(pathToFileURL(join(repositoryRoot, 'tooling/audits/repository-policy/src/run-ci.mjs')).href)};`,
    'const [dir, log, name] = process.argv.slice(2);',
    `const lock = await takeLock(dir, { pollMs: 5, signal: AbortSignal.timeout(${LOCK_TEST_MS}) });`,
    'appendFileSync(log, `enter ${name}\\n`);',
    'await new Promise((resolve) => setTimeout(resolve, 200));',
    'appendFileSync(log, `leave ${name}\\n`);',
    'lock.release();',
  ].join('\n'));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const names = ['a', 'b', 'c', 'd'];
  const codes = await Promise.all(names.map((name) => new Promise((done) => {
    spawn(process.execPath, [script, dir, log, name], { env, stdio: 'ignore' }).on('close', done);
  })));
  assert.deepEqual(codes, [0, 0, 0, 0]);
  const lines = readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(lines.length, 8);
  // Each enter is followed by the same waiter's leave: no two ever held it together.
  for (let index = 0; index < lines.length; index += 2) assert.equal(lines[index + 1], lines[index].replace('enter', 'leave'), lines.join(', '));
  assert.deepEqual(readdirSync(dir).filter((name) => name !== 'log'), []);
});

test('clearing a stale lock never removes a live lock that replaced it', (t) => {
  const dir = scratch(t);
  const lock = join(dir, 'lock');
  mkdirSync(lock);
  writeFileSync(join(lock, 'owner'), '{"pid":1,"started":"","token":"live"}\n');
  // A waiter saw the dead holder "dead" before "live" took the lock.
  assert.equal(clearStaleLock(lock, 'dead'), false);
  assert.equal(JSON.parse(readFileSync(join(lock, 'owner'), 'utf8')).token, 'live');
  assert.equal(clearStaleLock(lock, undefined), false);
  assert.ok(existsSync(join(lock, 'owner')));
  // Only the holder it saw is cleared, and the clearing mutex is left behind by neither call.
  assert.equal(clearStaleLock(lock, 'live'), true);
  assert.deepEqual(readdirSync(dir), []);
});

test('a live holder in another time zone keeps its lock', { timeout: LOCK_TEST_MS * 2 }, async (t) => {
  const dir = scratch(t);
  const script = join(scratch(t), 'holder.mjs');
  writeFileSync(script, [
    `import { takeLock } from ${JSON.stringify(pathToFileURL(join(repositoryRoot, 'tooling/audits/repository-policy/src/run-ci.mjs')).href)};`,
    `await takeLock(process.argv[2], { pollMs: 5, signal: AbortSignal.timeout(${LOCK_TEST_MS}) });`,
    'console.log("held");',
    'setInterval(() => {}, 1_000);',
  ].join('\n'));
  // ps prints a start time in local time: the holder and the waiter read it under different TZ values.
  const childEnv = (tz) => { const env = { ...process.env, TZ: tz }; delete env.NODE_TEST_CONTEXT; return env; };
  const holder = spawn(process.execPath, [script, dir], { env: childEnv('Asia/Tokyo'), stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => holder.kill('SIGKILL'));
  await new Promise((held, failed) => {
    holder.stdout.on('data', (chunk) => { if (String(chunk).includes('held')) held(); });
    holder.on('close', (code) => failed(new Error(`the holder exited with ${code}`)));
  });
  const waiter = join(scratch(t), 'waiter.mjs');
  writeFileSync(waiter, [
    `import { takeLock } from ${JSON.stringify(pathToFileURL(join(repositoryRoot, 'tooling/audits/repository-policy/src/run-ci.mjs')).href)};`,
    'try { await takeLock(process.argv[2], { pollMs: 5, signal: AbortSignal.timeout(500) }); console.log("took"); }',
    'catch (error) { console.log(error.message); }',
  ].join('\n'));
  const waited = spawnSync(process.execPath, [waiter, dir], { env: childEnv('UTC'), encoding: 'utf8' });
  assert.match(waited.stdout, /stopped while waiting for the verify lock/u, waited.stdout + waited.stderr);
  assert.equal(JSON.parse(readFileSync(join(dir, 'lock', 'owner'), 'utf8')).pid, holder.pid);
});

test('a task inherits no git redirect and no MUXUI_* variable but the Chromium build and consumer Node', async (t) => {
  const root = scratch(t);
  const inherited = {
    GIT_DIR: '/elsewhere/.git', GIT_INDEX_FILE: '/elsewhere/.git/index', MUXUI_TEST_SHARD: '1/9', MUXUI_STORYBOOK_GENERATED_ROOT: '/elsewhere',
    MUXUI_RELEASE_VERSIONS: 'x', MUXUI_CHROME_EXECUTABLE: '/chrome', MUXUI_CONSUMER_NODE_DIR: '/node',
  };
  const task = { name: 'env', kind: 'command', cwd: '.', command: 'env', needs: [], env: { MUXUI_BROWSER_ENGINES: 'webkit' }, limitMs: 10_000 };
  const result = await withEnv(inherited, () => runTask(task, { root, logFile: join(root, 'env.log') }));
  assert.equal(result.exitCode, 0);
  const names = readFileSync(join(root, 'env.log'), 'utf8').split('\n').map((line) => line.split('=')[0]);
  assert.deepEqual(names.filter((name) => name.startsWith('GIT_DIR') || name.startsWith('GIT_INDEX') || name.startsWith('MUXUI_')).sort(), [
    'MUXUI_BROWSER_ENGINES', 'MUXUI_CHROME_EXECUTABLE', 'MUXUI_CONSUMER_NODE_DIR', 'MUXUI_PREREQUISITES_READY',
  ]);
});

test('the run tree must be an absolute folder outside every worktree', (t) => {
  const caller = repository(t, { 'a.txt': 'a\n' });
  const commit = git(caller, 'rev-parse', 'HEAD');
  assert.throws(() => resetRunTree(caller, commit, { cacheRoot: 'Library/Caches' }), /not an absolute path/u);
  // An empty HOME makes the default cache folder relative.
  assert.throws(() => withEnv({ HOME: '', XDG_CACHE_HOME: undefined }, () => runTreeDir(caller)), /not an absolute path/u);
  assert.throws(() => resetRunTree(caller, commit, { cacheRoot: join(caller, 'cache') }), /overlaps the worktree/u);
  assert.equal(git(caller, 'worktree', 'list').split('\n').length, 1);
  // A link on the way to the tree is refused before `worktree add` creates anything at its target.
  const cacheRoot = scratch(t);
  const target = scratch(t);
  mkdirSync(dirname(dirname(runTreeDir(caller, cacheRoot))), { recursive: true });
  symlinkSync(target, dirname(runTreeDir(caller, cacheRoot)));
  assert.throws(() => resetRunTree(caller, commit, { cacheRoot }), /reached through a link/u);
  assert.deepEqual(readdirSync(target), []);
  assert.equal(git(caller, 'worktree', 'list').split('\n').length, 1);
});

test('the run tree reset refuses a plain folder or a worktree with a branch at its path', (t) => {
  const caller = repository(t, { 'a.txt': 'a\n' });
  const commit = git(caller, 'rev-parse', 'HEAD');
  const plainRoot = scratch(t);
  const plain = runTreeDir(caller, plainRoot);
  write(plain, 'keep.txt', 'mine\n');
  assert.throws(() => resetRunTree(caller, commit, { cacheRoot: plainRoot }), /refusing to reset .*not the top of a git worktree/u);
  assert.equal(readFileSync(join(plain, 'keep.txt'), 'utf8'), 'mine\n');

  const branchRoot = scratch(t);
  const branched = runTreeDir(caller, branchRoot);
  git(caller, 'worktree', 'add', '--quiet', '-b', 'work', branched);
  write(branched, 'draft.txt', 'draft\n');
  assert.throws(() => resetRunTree(caller, commit, { cacheRoot: branchRoot }), /has a branch checked out/u);
  assert.equal(readFileSync(join(branched, 'draft.txt'), 'utf8'), 'draft\n');
});

test('the run tree reset moves only the run tree, even with an inherited GIT_DIR', (t) => {
  const caller = repository(t, { 'a.txt': 'a\n', 'package.json': '{}\n', 'app/package.json': '{}\n' });
  const other = repository(t, { 'o.txt': 'o\n' });
  write(other, 'staged.txt', 'staged\n');
  git(other, 'add', 'staged.txt');
  write(other, 'o.txt', 'edited\n');
  const snapshot = () => [git(other, 'symbolic-ref', 'HEAD'), git(other, 'rev-parse', 'HEAD'), git(other, 'diff', '--cached', '--name-only'), git(other, 'status', '--porcelain'), git(other, 'for-each-ref'), git(other, 'worktree', 'list', '--porcelain')].join('\n');
  const before = snapshot();
  const cacheRoot = scratch(t);
  const first = git(caller, 'rev-parse', 'HEAD');
  // As a git hook exports them.
  const hook = { GIT_DIR: join(other, '.git'), GIT_INDEX_FILE: join(other, '.git/index'), GIT_WORK_TREE: other };
  const tree = withEnv(hook, () => resetRunTree(caller, first, { cacheRoot }));
  assert.equal(snapshot(), before);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), first);
  assert.equal(readFileSync(join(tree, 'a.txt'), 'utf8'), 'a\n');

  // A later reset moves it to the new commit and removes what a run left, keeping node_modules for the same lockfile.
  write(caller, 'a.txt', 'second\n');
  git(caller, 'commit', '--quiet', '-am', 'second');
  const second = git(caller, 'rev-parse', 'HEAD');
  write(tree, 'left.txt', 'x\n');
  write(tree, 'node_modules/kept.txt', 'x\n');
  // Vite's and Storybook's dependency caches go, in the root and in each package, so no run starts warm.
  const caches = ['node_modules/.vite', 'node_modules/.cache', 'app/node_modules/.vite'];
  for (const cache of caches) write(tree, `${cache}/deps/_metadata.json`, 'x\n');
  write(tree, 'app/node_modules/kept.txt', 'x\n');
  assert.equal(withEnv(hook, () => resetRunTree(caller, second, { cacheRoot })), tree);
  assert.equal(snapshot(), before);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), second);
  assert.deepEqual([existsSync(join(tree, 'left.txt')), existsSync(join(tree, 'node_modules/kept.txt')), existsSync(join(tree, 'app/node_modules/kept.txt'))], [false, true, true]);
  assert.deepEqual(caches.filter((cache) => existsSync(join(tree, cache))), []);
  assert.equal(git(caller, 'symbolic-ref', 'HEAD'), 'refs/heads/main');

  // A purged cache leaves the tree registered but missing; the next reset adds it again.
  rmSync(tree, { recursive: true, force: true });
  assert.equal(resetRunTree(caller, second, { cacheRoot }), tree);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), second);
});

test('the local pool starts the Figma Chrome chain before every other task', () => {
  const ordered = heaviestFirst(tasks).map(({ group }) => group);
  const chain = ordered.filter((group) => group === 'figma chrome').length;
  assert.ok(chain > 0);
  assert.deepEqual([...new Set(ordered.slice(0, chain))], ['figma chrome']);
  assert.equal(ordered[chain], 'storybook');
});

test('the local run takes the headless shell build the pinned driver names, else the newest cached one', (t) => {
  const cache = scratch(t);
  const shell = (build) => join(cache, `chromium_headless_shell-${build}`, `chrome-headless-shell-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}`, 'chrome-headless-shell');
  for (const build of ['1248', '1259']) write(cache, shell(build).slice(cache.length + 1), '');
  assert.equal(headlessShell(cache, '1248'), shell('1248'));
  assert.equal(headlessShell(cache, '1300'), shell('1259'));
  assert.equal(headlessShell(join(cache, 'missing'), '1248'), undefined);
});
