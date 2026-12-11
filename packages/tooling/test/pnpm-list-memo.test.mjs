import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pnpmList, resolvePnpmProjectCatalog } from '../src/pnpm-adapter.mjs';

test('pnpm list answers are kept per process only while the files it reads are unchanged', async () => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-pnpm-list-memo-'));
  const previous = { cwd: process.cwd(), path: process.env.PATH };
  try {
    // A workspace whose project is not its root, so the root's files are stamped apart from the project's.
    const app = join(root, 'packages/app');
    await mkdir(join(root, 'bin'));
    await mkdir(join(app, 'node_modules'), { recursive: true });
    await mkdir(join(root, 'node_modules/.pnpm'), { recursive: true });
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'workspace', private: true, packageManager: 'pnpm@10.33.0' }));
    await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    await writeFile(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    await writeFile(join(root, 'node_modules/.pnpm/lock.yaml'), "lockfileVersion: '9.0'\n");
    const manifest = (range) => JSON.stringify({ name: 'app', private: true, dependencies: { '@muxui/catalog': range } });
    await writeFile(join(app, 'package.json'), manifest('1.0.0'));
    // The shim logs each call and answers for the package asked as `mode` says: found, missing or fail.
    await writeFile(join(root, 'mode'), 'found');
    await writeFile(join(root, 'bin/pnpm'), [
      '#!/usr/bin/env node',
      "import { appendFileSync, readFileSync } from 'node:fs';",
      `const root = ${JSON.stringify(root)};`,
      "const name = process.argv[process.argv.indexOf('list') + 1];",
      "appendFileSync(`${root}/calls`, `${process.argv.includes('--lockfile-only') ? 'locked' : 'installed'} ${name}\\n`);",
      "const mode = readFileSync(`${root}/mode`, 'utf8');",
      "if (mode === 'fail') process.exit(1);",
      "const version = name === '@muxui/catalog' ? '1.0.0' : '2.0.0';",
      "const dependencies = mode === 'found' ? { [name]: { version, path: `${root}/none/${name}` } } : {};",
      'console.log(JSON.stringify([{ dependencies }]));',
      '',
    ].join('\n'));
    await chmod(join(root, 'bin/pnpm'), 0o755);
    process.env.PATH = `${join(root, 'bin')}:${previous.path}`;
    process.chdir(root);

    const calls = async () => (await readFile(join(root, 'calls'), 'utf8').catch(() => '')).split('\n').filter(Boolean);
    const resolve = () => resolvePnpmProjectCatalog({ project: 'packages/app' });
    const later = new Date(Date.now() + 60_000);

    resolve();
    assert.deepEqual(await calls(), ['installed @muxui/catalog', 'locked @muxui/catalog']);
    resolve();
    assert.equal((await calls()).length, 2, 'an unchanged project is not listed again');

    await utimes(join(root, 'pnpm-lock.yaml'), later, later);
    resolve();
    assert.equal((await calls()).length, 4, 'a touched lockfile is listed again');
    await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n  - tools/*\n');
    resolve();
    assert.equal((await calls()).length, 6, "a changed root's workspace file is listed again");
    await writeFile(join(root, 'node_modules/.pnpm/lock.yaml'), "lockfileVersion: '9.1'\n");
    resolve();
    assert.equal((await calls()).length, 8, "a changed root's installed lockfile is listed again");
    await writeFile(join(app, 'node_modules/.modules.yaml'), 'layoutVersion: 5\n');
    resolve();
    assert.equal((await calls()).length, 10, 'a new install in the project is listed again');
    // Same inode, size and modification time: only the change time tells.
    await utimes(join(app, 'package.json'), later, later);
    resolve();
    await writeFile(join(app, 'package.json'), manifest('1.0.1'));
    await utimes(join(app, 'package.json'), later, later);
    resolve();
    assert.equal((await calls()).length, 14, 'a manifest rewritten under its old size and time is listed again');

    // Each package is kept apart, and a kept answer cannot be changed by a caller.
    const catalog = pnpmList(app, root, '@muxui/catalog', false);
    const renderer = pnpmList(app, root, '@muxui/react', false);
    assert.equal(catalog.version, '1.0.0');
    assert.equal(renderer.version, '2.0.0');
    assert.deepEqual((await calls()).at(-1), 'installed @muxui/react');
    assert.ok(Object.isFrozen(renderer));
    assert.throws(() => {
      renderer.version = '9.9.9';
    }, TypeError);
    assert.equal(pnpmList(app, root, '@muxui/react', false).version, '2.0.0');

    // A missing dependency or a failed listing always runs pnpm again.
    for (const mode of ['missing', 'fail']) {
      await writeFile(join(root, 'mode'), mode);
      await utimes(join(root, 'pnpm-lock.yaml'), later, new Date(later.getTime() + 1_000));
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
