import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolvePnpmProjectCatalog } from '../src/pnpm-adapter.mjs';

test('pnpm list answers are kept per process only while the files it reads are unchanged', async () => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-pnpm-list-memo-'));
  const previous = { cwd: process.cwd(), path: process.env.PATH };
  try {
    await mkdir(join(root, 'bin'));
    await mkdir(join(root, 'app/node_modules'), { recursive: true });
    const manifest = JSON.stringify({ name: 'app', private: true, packageManager: 'pnpm@10.33.0', dependencies: { '@muxui/catalog': '1.0.0' } });
    await writeFile(join(root, 'app/package.json'), manifest);
    await writeFile(join(root, 'app/pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    // The shim logs each call and answers as `mode` says: found, missing or fail.
    await writeFile(join(root, 'mode'), 'found');
    await writeFile(join(root, 'bin/pnpm'), [
      '#!/usr/bin/env node',
      "import { appendFileSync, readFileSync } from 'node:fs';",
      `const root = ${JSON.stringify(root)};`,
      "appendFileSync(`${root}/calls`, `${process.argv.includes('--lockfile-only') ? 'locked' : 'installed'}\\n`);",
      "const mode = readFileSync(`${root}/mode`, 'utf8');",
      "if (mode === 'fail') process.exit(1);",
      "const dependencies = mode === 'found' ? { '@muxui/catalog': { version: '1.0.0', path: `${root}/none` } } : {};",
      'console.log(JSON.stringify([{ dependencies }]));',
      '',
    ].join('\n'));
    await chmod(join(root, 'bin/pnpm'), 0o755);
    process.env.PATH = `${join(root, 'bin')}:${previous.path}`;
    process.chdir(root);

    const calls = async () => (await readFile(join(root, 'calls'), 'utf8').catch(() => '')).split('\n').filter(Boolean);
    const resolve = () => resolvePnpmProjectCatalog({ project: 'app' });
    const later = new Date(Date.now() + 60_000);

    resolve();
    assert.deepEqual(await calls(), ['installed', 'locked']);
    resolve();
    assert.equal((await calls()).length, 2, 'an unchanged project is not listed again');

    await utimes(join(root, 'app/pnpm-lock.yaml'), later, later);
    resolve();
    assert.equal((await calls()).length, 4, 'a touched lockfile is listed again');
    await writeFile(join(root, 'app/package.json'), manifest);
    resolve();
    assert.equal((await calls()).length, 6, 'a rewritten manifest is listed again');
    await writeFile(join(root, 'app/node_modules/.modules.yaml'), 'layoutVersion: 5\n');
    resolve();
    assert.equal((await calls()).length, 8, 'a new install is listed again');

    // A missing dependency or a failed listing always runs pnpm again.
    for (const mode of ['missing', 'fail']) {
      await writeFile(join(root, 'mode'), mode);
      await utimes(join(root, 'app/pnpm-lock.yaml'), later, new Date(later.getTime() + 1_000));
      const before = (await calls()).length;
      resolve();
      resolve();
      assert.equal((await calls()).length, before + 4, `a ${mode} answer is not kept`);
    }
  } finally {
    process.chdir(previous.cwd);
    process.env.PATH = previous.path;
    await rm(root, { recursive: true, force: true });
  }
});
