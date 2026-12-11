import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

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
