import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmod, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const affectedTaskRunner = resolve(
  import.meta.dirname,
  '../src/run-workspace-task.mjs',
);

function run(command, args, options) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    ...options,
  });
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`,
  );
  return result;
}

// The runner reads the root manifest to exclude the workspace root from
// affected checks, so every fixture workspace needs one.
function writeRootManifest(root, fields = {}) {
  return writeFile(join(root, 'package.json'), JSON.stringify({ name: '@fixture/workspace', private: true, ...fields }));
}

test('full check boundary overrides inherited focused Storybook selection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-task-full-'));
  await mkdir(join(root, 'packages/app'), { recursive: true });
  await mkdir(join(root, 'tooling/audits/repository-policy'), { recursive: true });
  await mkdir(join(root, 'bin'), { recursive: true });

  await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  await writeRootManifest(root);
  await writeFile(
    join(root, 'tooling/audits/repository-policy/repository-policy.json'),
    JSON.stringify({ globalTaskInputs: [] }),
  );
  await writeFile(
    join(root, 'packages/app/package.json'),
    JSON.stringify({ name: '@fixture/app', version: '0.0.0', private: true, scripts: { check: 'true' } }),
  );
  await writeFile(
    join(root, 'bin/pnpm'),
    [
      '#!/usr/bin/env node',
      "import { writeFileSync } from 'node:fs';",
      "writeFileSync(process.env.MUXUI_TASK_LOG, JSON.stringify({ args: process.argv.slice(2), event: process.env.MUXUI_STORYBOOK_AUDIT_EVENT, force: process.env.MUXUI_STORYBOOK_AUDIT_FORCE, families: process.env.MUXUI_STORYBOOK_FAMILIES, shard: process.env.MUXUI_TEST_SHARD, storybookUrl: process.env.MUXUI_STORYBOOK_URL, docsDist: process.env.MUXUI_DOCS_DIST }));",
      '',
    ].join('\n'),
  );
  await chmod(join(root, 'bin/pnpm'), 0o755);

  run('git', ['init', '--quiet'], { cwd: root });
  run('git', ['config', 'user.name', 'Mux UI fixture'], { cwd: root });
  run('git', ['config', 'user.email', 'fixture@example.invalid'], { cwd: root });
  run('git', ['add', '.'], { cwd: root });
  run('git', ['commit', '--quiet', '-m', 'fixture base'], { cwd: root });

  const logPath = join(await mkdtemp(join(tmpdir(), 'muxui-task-full-log-')), 'runner-environment.json');
  const result = run(
    process.execPath,
    [affectedTaskRunner, 'check'],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${join(root, 'bin')}:${process.env.PATH}`,
        MUXUI_TASK_LOG: logPath,
        MUXUI_TASK_REPOSITORY_ROOT: root,
        MUXUI_STORYBOOK_AUDIT_EVENT: 'pull_request',
        MUXUI_STORYBOOK_AUDIT_FORCE: '0',
        MUXUI_STORYBOOK_FAMILIES: 'DatePicker',
        MUXUI_TEST_SHARD: '1/20',
        MUXUI_STORYBOOK_URL: 'http://127.0.0.1:9',
        MUXUI_DOCS_DIST: '/elsewhere/dist',
      },
    },
  );

  assert.match(result.stdout, /\[workspace-task\] check: full graph/);
  assert.deepEqual(await readFile(logPath, 'utf8').then(JSON.parse), {
    args: ['--recursive', '--sort', '--workspace-concurrency=2', '--if-present', '--no-bail', 'run', 'check'],
    event: 'check:all',
    force: '1',
  });
});

test('a failing isolated React check still runs the later check stage and exits non-zero', async () => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-task-stages-'));
  await mkdir(join(root, 'tooling/audits/repository-policy'), { recursive: true });
  await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  await writeRootManifest(root);
  await writeFile(join(root, 'tooling/audits/repository-policy/repository-policy.json'), JSON.stringify({ globalTaskInputs: [] }));
  await writeFile(join(root, 'touch.mjs'), "import { writeFileSync } from 'node:fs';\nwriteFileSync('ran', '');\n");
  for (const [directory, name, check] of [['react', '@muxui/react', 'exit 1'], ['app', '@fixture/app', 'node ../../touch.mjs']]) {
    await mkdir(join(root, `packages/${directory}`), { recursive: true });
    await writeFile(
      join(root, `packages/${directory}/package.json`),
      JSON.stringify({ name, version: '0.0.0', private: true, scripts: { check } }),
    );
  }

  const result = spawnSync(process.execPath, [affectedTaskRunner, 'check', '--full'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, MUXUI_TASK_REPOSITORY_ROOT: root },
  });
  assert.match(result.stdout, /check stage 1: pnpm .*--filter @muxui\/react run check/u);
  assert.match(result.stdout, /check stage 2: pnpm .*--filter !@muxui\/react/u);
  assert.notEqual(result.status, 0);
  await readFile(join(root, 'packages/app/ran'), 'utf8');
});

for (const [signal, status] of [['SIGTERM', 143], ['SIGHUP', 129]]) test(`a ${signal} to the runner stops its live pnpm child, the scripts under it, and starts no later stage`, async () => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-task-signal-'));
  const pids = await mkdtemp(join(tmpdir(), 'muxui-task-signal-pids-'));
  await mkdir(join(root, 'tooling/audits/repository-policy'), { recursive: true });
  await mkdir(join(root, 'bin'), { recursive: true });
  await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  await writeRootManifest(root);
  await writeFile(join(root, 'tooling/audits/repository-policy/repository-policy.json'), JSON.stringify({ globalTaskInputs: [] }));
  // React checks in a stage of its own, so a second stage waits behind the first.
  for (const [directory, name] of [['react', '@muxui/react'], ['app', '@fixture/app']]) {
    await mkdir(join(root, `packages/${directory}`), { recursive: true });
    await writeFile(
      join(root, `packages/${directory}/package.json`),
      JSON.stringify({ name, version: '0.0.0', private: true, scripts: { check: 'true' } }),
    );
  }
  // Each pnpm call starts a script of its own, as pnpm runs `sh -c`, records
  // both PIDs and waits until a signal ends it. The script gives up on its own
  // after a minute so a failed run leaves nothing behind for long.
  await writeFile(
    join(root, 'bin/pnpm'),
    [
      '#!/usr/bin/env node',
      "import { spawn } from 'node:child_process';",
      "import { writeFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "const script = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'ignore' });",
      'writeFileSync(join(process.env.MUXUI_TASK_PIDS, String(process.pid)), JSON.stringify({ argv: process.argv.slice(2), script: script.pid }));',
      'setInterval(() => {}, 1000);',
      '',
    ].join('\n'),
  );
  await chmod(join(root, 'bin/pnpm'), 0o755);

  const runner = spawn(process.execPath, [affectedTaskRunner, 'check', '--full'], {
    cwd: root,
    stdio: 'ignore',
    env: {
      ...process.env,
      PATH: `${join(root, 'bin')}:${process.env.PATH}`,
      MUXUI_TASK_PIDS: pids,
      MUXUI_TASK_REPOSITORY_ROOT: root,
    },
  });
  const closed = new Promise((resolveClose) => runner.on('close', (status, signal) => resolveClose({ status, signal })));
  // A process that has exited can answer as a zombie until it is reaped.
  const gone = async (pid) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error.code === 'ESRCH') return true;
        throw error;
      }
      await delay(50);
    }
    return false;
  };
  let started = [];
  const scripts = [];
  try {
    for (let attempt = 0; attempt < 600 && started.length === 0; attempt += 1) {
      started = await readdir(pids);
      if (started.length === 0) await delay(50);
    }
    assert.equal(started.length, 1, 'the first stage started one pnpm child');
    const call = JSON.parse(await readFile(join(pids, started[0]), 'utf8'));
    scripts.push(call.script);
    runner.kill(signal);
    assert.deepEqual(await closed, { status, signal: null });
    assert.ok(await gone(Number(started[0])), 'the pnpm child is gone');
    assert.ok(await gone(call.script), 'the script pnpm started is gone');
    const calls = await readdir(pids);
    assert.equal(calls.length, 1, 'no later stage started');
    assert.deepEqual(call.argv.slice(call.argv.indexOf('--filter'), call.argv.indexOf('--filter') + 2), ['--filter', '@muxui/react']);
  } finally {
    runner.kill('SIGKILL');
    for (const pid of [...started.map(Number), ...scripts]) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    await Promise.all([root, pids].map((path) => rm(path, { recursive: true, force: true })));
  }
});
