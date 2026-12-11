import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { MATRIX_CAP, SKIPPED_TEST_FILES, ciJobNames, ciJobs, ciMatrices, discoverTasks, readMarkers, repositoryRoot, trackedFiles } from '../src/ci-jobs.mjs';
import { addProofCommit, recordPass, runTask, runTasks, takeLock, treePassed, verifiedTrailer } from '../src/run-ci.mjs';

const tasks = discoverTasks();
const tracked = trackedFiles();

/** A temporary folder that only this test removes. */
function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'muxui-ci-jobs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const write = (root, path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const git = (cwd, ...args) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
function repository(t, files) {
  const root = scratch(t);
  for (const [path, text] of Object.entries(files)) write(root, path, text);
  git(root, 'init', '--quiet');
  git(root, 'config', 'user.name', 'Repository Owner');
  git(root, 'config', 'user.email', 'owner@example.com');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'fixture');
  return root;
}

test('every tracked test file runs in exactly its tasks, or is on the skip list', () => {
  const crossEngine = new Set(tasks.filter((task) => task.engine && task.name.includes(' [')).map((task) => task.path));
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
    const { shards } = readMarkers(readFileSync(join(repositoryRoot, path), 'utf8'));
    assert.equal(own.length, (crossEngine.has(path) ? 3 : 1) * shards, `${path} has ${own.length} tasks`);
  }
});

test('the browser lists come from tracked files', () => {
  const browser = tracked.filter((path) => /^packages\/react\/test\/browser\/[^/]+\.test\.mjs$/u.test(path));
  assert.deepEqual([...new Set(tasks.filter((task) => task.group.startsWith('browser ') && task.path.startsWith('packages/react/')).map((task) => task.path))].sort(), browser);
  for (const engine of ['chromium', 'firefox', 'webkit']) {
    assert.ok(tasks.filter((task) => task.group === `browser ${engine}`).every((task) => task.env.MUXUI_BROWSER_ENGINES === engine));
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
  assert.ok(jobs.every((job) => job.tasks.length > 0));
  assert.throws(() => ciJobs(tasks.filter((task) => task.group !== 'apps unit')), /CI_GROUP_EMPTY: no tasks in apps unit/u);
  const names = ciJobNames(jobs);
  assert.equal(new Set(names).size, names.length);
  for (const [matrix, entries] of Object.entries(ciMatrices(jobs))) assert.ok(entries.length > 0 && entries.length <= MATRIX_CAP, `${matrix} has ${entries.length} jobs`);
  // Every task is in one job, and a job holds at most two tasks per lane, or one task where Storybook starts per job.
  assert.equal(jobs.flatMap((job) => job.tasks).length, tasks.length);
  for (const job of jobs) assert.ok(job.tasks.length <= (job.group === 'storybook served' || job.tasks[0].single ? 1 : 2 * job.lanes), job.name);
  // A browser job runs one engine, so it restores one browser cache.
  for (const job of jobs.filter((entry) => entry.matrix === 'browser')) assert.equal(new Set(job.tasks.map((task) => task.engine)).size, 1, job.name);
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
    'packages/react/test/types.test.tsx': 'export {};\n',
    'apps/docs/package.json': '{"name":"docs"}',
    'apps/docs/scripts/check.mjs': "run(['--test', 'test/one.test.mjs']);\n",
    'apps/docs/test/one.test.mjs': 'export {};\n',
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
  assert.deepEqual(found.get('docs check').covers, ['apps/docs/test/one.test.mjs']);
  assert.deepEqual(found.get('react types').covers, ['packages/react/test/types.test.tsx']);
  assert.ok(!found.has('apps/docs/test/one.test.mjs'));
});

test('a task past its limit is stopped with its whole process group', async (t) => {
  const root = scratch(t);
  const pidFile = join(root, 'child.pid');
  // The test runner cannot interrupt a spawnSync, so only the group kill ends this one.
  write(root, 'stuck.test.mjs', `import { spawnSync } from 'node:child_process';\nimport test from 'node:test';\ntest('stuck', () => { spawnSync('bash', ['-c', 'echo $$ > ${pidFile}; exec sleep 60']); });\n`);
  const result = await runTask({ name: 'stuck', kind: 'file', cwd: '.', file: 'stuck.test.mjs', needs: [], env: {}, limitMs: 3_000 }, { root, logFile: join(root, 'stuck.log') });
  assert.equal(result.timedOut, true);
  assert.ok(result.ms < 10_000, `stopped after ${result.ms} ms`);
  const pid = Number(readFileSync(pidFile, 'utf8'));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.match(readFileSync(join(root, 'stuck.log'), 'utf8'), /limit of .* reached: stopping process group/u);
});

test('at the job deadline the running task is stopped and the rest are named as never started', async (t) => {
  const root = scratch(t);
  const sleeper = (name) => ({ name, group: 'probe', kind: 'command', cwd: '.', command: 'sleep 30', needs: [], env: {}, limitMs: 30_000 });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 500);
  const results = await runTasks([sleeper('first'), sleeper('second')], { root, logDir: join(root, 'logs'), size: 1, signal: controller.signal });
  assert.deepEqual(results.map(({ name, timedOut, stoppedBy, notRun }) => ({ name, timedOut, stoppedBy, notRun })), [
    { name: 'first', timedOut: true, stoppedBy: 'job deadline reached', notRun: undefined },
    { name: 'second', timedOut: false, stoppedBy: undefined, notRun: 'never started before the job deadline' },
  ]);
});

test('a pass is recorded in the ledger, and the proof commit lands only on the tested HEAD', async (t) => {
  const repo = repository(t, { 'a.txt': 'a\n' });
  const dir = scratch(t);
  const tested = git(repo, 'rev-parse', 'HEAD');
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
  assert.equal(treePassed(dir, tree), false);
  recordPass(dir, tree, 61_000);
  assert.equal(treePassed(dir, tree), true);
  assert.match(readFileSync(join(dir, 'passed'), 'utf8'), new RegExp(`^${tree} \\d{4}-\\d\\d-\\d\\dT\\S+ 61s\\n$`, 'u'));

  // Staged work stays staged and out of the commit; an inherited identity is never used.
  write(repo, 'b.txt', 'b\n');
  git(repo, 'add', 'b.txt');
  process.env.GIT_AUTHOR_NAME = 'Someone Else';
  t.after(() => { delete process.env.GIT_AUTHOR_NAME; });
  const proof = addProofCommit(repo, tested);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), proof);
  assert.equal(git(repo, 'rev-parse', 'HEAD^'), tested);
  assert.equal(git(repo, 'rev-parse', 'HEAD^{tree}'), tree);
  assert.equal(git(repo, 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%B'), `Repository Owner <owner@example.com>|Repository Owner <owner@example.com>|Verified locally\n\nVerified-tree: ${tree}`);
  assert.equal(verifiedTrailer(repo), tree);
  assert.equal(git(repo, 'diff', '--cached', '--name-only'), 'b.txt');
  // HEAD has moved past the tested commit, so nothing is added.
  assert.equal(addProofCommit(repo, tested), null);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), proof);
});

test('the lock is taken atomically and a dead holder’s lock is cleared', async (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'lock'));
  // A process id that cannot be running.
  writeFileSync(join(dir, 'lock', 'owner'), '2147483646 /nowhere 2026-01-01T00:00:00.000Z\n');
  const release = await takeLock(dir, { pollMs: 10 });
  assert.match(readFileSync(join(dir, 'lock', 'owner'), 'utf8'), new RegExp(`^${process.pid} `, 'u'));
  let second = false;
  const waiting = takeLock(dir, { pollMs: 10 }).then((releaseSecond) => { second = true; releaseSecond(); });
  await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  assert.equal(second, false, 'a second run waits for a live holder');
  release();
  await waiting;
  assert.equal(second, true);
});
