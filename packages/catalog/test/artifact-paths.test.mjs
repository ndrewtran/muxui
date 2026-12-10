import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { compileCatalog } from '../src/compiler.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../../..');

// Links every entry of `from` into the new directory `to`.
async function linkEntries(from, to) {
  await mkdir(to, { recursive: true });
  for (const name of await readdir(from)) await symlink(join(from, name), join(to, name));
}

// Compiles the real catalog with one component or pattern record replaced by a
// copy at `catalog/<root>/<directory>/artifact.json`. The scratch root links to
// the checkout, with catalog/components and catalog/patterns as real directories
// of links so the copy can sit beside the real records.
async function compileWithRecord({ family, directory, edit }) {
  const manifest = JSON.parse(await readFile(join(repositoryRoot, 'packages/catalog/catalog-sources.json'), 'utf8'));
  const root = await mkdtemp(join(tmpdir(), 'muxui-catalog-artifact-paths-'));
  try {
    for (const name of await readdir(repositoryRoot)) {
      if (name !== '.git' && name !== 'catalog') await symlink(join(repositoryRoot, name), join(root, name));
    }
    await mkdir(join(root, 'catalog'));
    for (const name of await readdir(join(repositoryRoot, 'catalog'))) {
      const source = join(repositoryRoot, 'catalog', name);
      const target = join(root, 'catalog', name);
      if (name === 'components' || name === 'patterns') await linkEntries(source, target);
      else await symlink(source, target);
    }
    const index = manifest.records.findIndex((entry) => entry.family === family);
    const record = JSON.parse(await readFile(join(repositoryRoot, manifest.records[index].path), 'utf8'));
    const path = `catalog/${family}s/${directory}/artifact.json`;
    await mkdir(join(root, `catalog/${family}s/${directory}`));
    await writeFile(join(root, path), JSON.stringify(edit(record)));
    manifest.records[index] = { family, path };
    await writeFile(join(root, 'catalog-sources.json'), JSON.stringify(manifest));
    return await compileCatalog({ repositoryRoot: root, sourceManifestPath: 'catalog-sources.json' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('a component record in a directory its slug does not name fails the compile', async () => {
  await assert.rejects(
    compileWithRecord({ family: 'component', directory: 'not-the-slug', edit: (record) => record }),
    { code: 'MUXUI_CATALOG_SOURCE_INVALID', reason: 'artifact-path-drift', path: 'catalog/components/not-the-slug/artifact.json' },
  );
});

test('a pattern that claims a component slug fails the compile', async () => {
  await assert.rejects(
    compileWithRecord({ family: 'pattern', directory: 'button', edit: (record) => ({ ...record, id: 'muxui:pattern:button' }) }),
    { code: 'MUXUI_CATALOG_SOURCE_INVALID', reason: 'slug-collision', path: 'catalog/patterns/button/artifact.json' },
  );
});
