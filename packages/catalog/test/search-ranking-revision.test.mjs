import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { sha256Digest } from '@muxui/schema';
import { catalogJson } from '../generated/catalog.mjs';
import { createCatalogApi } from '../src/index.mjs';

const sourceDirectory = new URL('../src/', import.meta.url);
const bundle = JSON.parse(catalogJson);

// The search ranking lives in these two files, and every search cursor binds SEARCH_RANKING_REVISION from index.mjs,
// so a cursor saved under another ranking is refused instead of skipping or repeating results. Each file is pinned
// whole, with its line endings normalised, next to the revision it was taken at. Any edit to either file asks whether
// the revision needs a bump.
const PINNED = {
  revision: 1,
  files: {
    'index.mjs': '9f7cd0c18b1fd3dbfea84dea49a00319a80b48540af397ca6f737887f49ee314',
    'search.mjs': '8d1cc46a8e1c2b3944654630ac074c3524c53589891e52a52886d1f2ab30a130',
  },
};

const readSource = async (file) => (await readFile(new URL(file, sourceDirectory), 'utf8')).replaceAll('\r\n', '\n');
const REVISION_DECLARATION = /^const SEARCH_RANKING_REVISION = (\d+);/mu;

test('an edit to the search ranking source is pinned with SEARCH_RANKING_REVISION', async () => {
  const revisionMatch = (await readSource('index.mjs')).match(REVISION_DECLARATION);
  assert.ok(revisionMatch, 'SEARCH_RANKING_REVISION is no longer an integer constant in src/index.mjs.');
  const revision = Number(revisionMatch[1]);
  const files = {};
  for (const file of Object.keys(PINNED.files)) {
    files[file] = sha256Digest(await readSource(file)).slice('sha256:'.length);
  }
  const actual = { revision, files };
  if (isDeepStrictEqual(actual, PINNED)) return;
  const pin = JSON.stringify(actual, null, 2);
  const changed = Object.keys(files).filter((file) => files[file] !== PINNED.files[file]);
  assert.fail(revision === PINNED.revision
    ? `${changed.map((file) => `packages/catalog/src/${file}`).join(' and ')} changed at SEARCH_RANKING_REVISION `
      + `${revision}. If the change can reorder search results, bump SEARCH_RANKING_REVISION in `
      + `packages/catalog/src/index.mjs and rerun this test for the pin to paste. Otherwise set PINNED in this test to this pin and rerun:\n${pin}`
    : `SEARCH_RANKING_REVISION is ${revision} and this test pins ${PINNED.revision}. Set PINNED in this test to this `
      + `pin and rerun:\n${pin}`);
});

// The real module next to a copy of it whose only difference is the next ranking revision. The copy lives in its own
// temporary directory, with its imports pointed back at the files the real module imports.
async function withNextRevision(use) {
  const indexUrl = new URL('index.mjs', sourceDirectory);
  const source = await readFile(indexUrl, 'utf8');
  const revision = Number(source.match(REVISION_DECLARATION)[1]);
  const copy = source
    .replace(REVISION_DECLARATION, `const SEARCH_RANKING_REVISION = ${revision + 1};`)
    .replaceAll(/ from '([^']+)';/gu, (_, specifier) => (
      ` from '${specifier.startsWith('.') ? new URL(specifier, indexUrl).href : import.meta.resolve(specifier)}';`
    ));
  const directory = await mkdtemp(join(tmpdir(), 'muxui-search-ranking-'));
  try {
    const path = join(directory, 'index.mjs');
    await writeFile(path, copy);
    return await use(await import(pathToFileURL(path).href));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('a search cursor is refused under another ranking revision and resumes under its own', async () => {
  const request = { query: 'tool calls', limit: 5, detail: 'brief' };
  const current = createCatalogApi(bundle);
  const { nextCursor } = current.searchArtifacts(request).meta;
  assert.notEqual(nextCursor, null, `"${request.query}" spans more than one page`);
  assert.equal(current.searchArtifacts({ ...request, cursor: nextCursor }).type, 'artifact.search');
  await withNextRevision((next) => {
    const nextApi = next.createCatalogApi(bundle);
    assert.equal(
      nextApi.searchArtifacts({ ...request, cursor: nextCursor }).error?.code,
      'MUXUI_CURSOR_INVALID',
      'A search cursor from the previous ranking revision must be refused: paginate binds SEARCH_RANKING_REVISION.',
    );
    const ownCursor = nextApi.searchArtifacts(request).meta.nextCursor;
    assert.equal(nextApi.searchArtifacts({ ...request, cursor: ownCursor }).type, 'artifact.search');
  });
});
