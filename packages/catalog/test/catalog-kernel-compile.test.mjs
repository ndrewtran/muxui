import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { catalogJson } from '../generated/catalog.mjs';
import { compileCatalog } from '../src/compiler.mjs';

// The catalog-kernel tests that compile the real catalog more than once, apart so each file stays short.
const repositoryRoot = resolve(import.meta.dirname, '../../..');
const baseBundle = JSON.parse(catalogJson);

test('E-G0.2-01: declared sources compile to byte-identical ordered bundles', async () => {
  const first = await compileCatalog({ repositoryRoot });
  const second = await compileCatalog({ repositoryRoot });
  assert.equal(first.bytes, second.bytes);
  assert.equal(first.bundle.catalogDigest, second.bundle.catalogDigest);
  assert.deepEqual(
    first.bundle.artifacts.map(({ id }) => id),
    [...first.bundle.artifacts.map(({ id }) => id)].sort(),
  );
  assert.deepEqual(
    first.bundle.relations,
    [...first.bundle.relations].sort((left, right) => (
      (left.type < right.type ? -1 : left.type > right.type ? 1 : 0)
      || (left.source < right.source ? -1 : left.source > right.source ? 1 : 0)
      || (left.target < right.target ? -1 : left.target > right.target ? 1 : 0)
    )),
  );

  const temporaryRoot = await mkdtemp(join(tmpdir(), 'muxui-catalog-order-'));
  try {
    const manifest = JSON.parse(await readFile(
      join(repositoryRoot, 'packages/catalog/catalog-sources.json'),
      'utf8',
    ));
    manifest.records.reverse();
    const manifestPath = join(temporaryRoot, 'catalog-sources.json');
    await writeFile(manifestPath, JSON.stringify(manifest));
    const reordered = await compileCatalog({ repositoryRoot, sourceManifestPath: manifestPath });
    assert.equal(reordered.bytes, first.bytes);
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});

test('compiler reads content from each record source and rejects bad sources', async () => {
  const manifest = JSON.parse(await readFile(
    join(repositoryRoot, 'packages/catalog/catalog-sources.json'),
    'utf8',
  ));
  assert.equal(manifest.records.some((entry) => 'sourcePath' in entry), false);
  const withSource = baseBundle.artifacts.filter(({ record }) => record.source !== undefined);
  assert.deepEqual([...new Set(withSource.map(({ kind }) => kind))].sort(), ['example', 'guide']);
  for (const { record, source } of withSource) {
    assert.equal(source.content, record.source);
    const bytes = await readFile(join(repositoryRoot, record.source), 'utf8');
    assert.equal(source.contentDigest, `sha256:${createHash('sha256').update(bytes).digest('hex')}`);
  }

  // A root of symlinks to the real repository plus one rewritten example
  // record lets the compiler read a bad source without touching the checkout.
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'muxui-catalog-source-'));
  try {
    for (const name of await readdir(repositoryRoot)) {
      if (name !== '.git') await symlink(join(repositoryRoot, name), join(temporaryRoot, name));
    }
    const index = manifest.records.findIndex(({ family }) => family === 'example');
    const example = JSON.parse(await readFile(join(repositoryRoot, manifest.records[index].path), 'utf8'));
    const fixturePath = 'fixture/bad.example.json';
    await mkdir(join(temporaryRoot, 'fixture'));
    manifest.records[index] = { family: 'example', path: fixturePath };
    await writeFile(join(temporaryRoot, 'catalog-sources.json'), JSON.stringify(manifest));
    const compileWithSource = async (source) => {
      await writeFile(join(temporaryRoot, fixturePath), JSON.stringify({ ...example, source }));
      return compileCatalog({ repositoryRoot: temporaryRoot, sourceManifestPath: 'catalog-sources.json' });
    };
    await assert.rejects(compileWithSource('catalog/components/missing/basic.tsx'), { code: 'ENOENT' });
    await assert.rejects(compileWithSource('../outside.tsx'), /MUXUI_SCHEMA_INVALID/);
    await assert.rejects(compileWithSource('/etc/hosts'), /MUXUI_SCHEMA_INVALID/);
    // The manifest no longer accepts a restated source path.
    manifest.records[index] = { ...manifest.records[index], sourcePath: example.source };
    await writeFile(join(temporaryRoot, 'catalog-sources.json'), JSON.stringify(manifest));
    await assert.rejects(
      compileCatalog({ repositoryRoot: temporaryRoot, sourceManifestPath: 'catalog-sources.json' }),
      new RegExp(`MUXUI_CATALOG_SOURCE_INVALID: invalid records/${index}$`),
    );
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
