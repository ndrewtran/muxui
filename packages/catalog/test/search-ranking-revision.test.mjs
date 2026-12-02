import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sha256Digest } from '@muxui/schema';

const sourceDirectory = new URL('../src/', import.meta.url);

// The source that orders search results. Each piece is a whole file, or the text of `file` from the one occurrence of
// `from` through the first `to` after it. A new function or constant that changes scores, grouping, exceptions or
// tie-breaks belongs here. The search index's terms (collectSearchFields in compiler.mjs) are left out: they are part
// of the bundle, so changing them changes the catalog digest, which already refuses every older cursor.
const RANKING_SOURCE = [
  // Query parsing and term matching: parseSearchQuery, matchSearchTerm and their limits.
  { name: 'search grammar', file: 'search.mjs' },
  // The tie-break compare used by the score sort.
  { name: 'compareText', file: 'index.mjs', from: 'function compareText(left, right) {', to: '\n}\n' },
  // Example families, their id and name words, and the family grouping with its exceptions.
  {
    name: 'family grouping',
    file: 'index.mjs',
    from: "  // Each component example's family",
    to: '    return [...kept, ...further];\n  }',
  },
  // searchArtifacts' filters, points per match, score sort and the grouping call.
  { name: 'scoring', file: 'index.mjs', from: '    const matches = [];', to: '      SEARCH_RANKING_REVISION,\n    );' },
];

// The digest of each RANKING_SOURCE piece, under the SEARCH_RANKING_REVISION they were taken at.
const PINNED = {
  revision: 1,
  digests: {
    'search grammar': '8d1cc46a8e1c2b3944654630ac074c3524c53589891e52a52886d1f2ab30a130',
    compareText: '81c48a2d91255b5330474c79924334cfab8cc5352646ccbff6d0531134a3c713',
    'family grouping': '0bfd6f5a5564b3d149f5472a718aacb82999b990608ca4ad3dc7ef86cc4309c4',
    scoring: '44ba242d5e5de07c54bf3b28895b856d290d906b341ace75b2bee76a5fa5771d',
  },
};

function piece(text, { name, from, to }) {
  if (from === undefined) return text;
  const start = text.indexOf(from);
  assert.ok(
    start !== -1 && text.indexOf(from, start + 1) === -1,
    `The start of the "${name}" ranking source is gone or repeated: update RANKING_SOURCE in this test.`,
  );
  const end = text.indexOf(to, start + from.length);
  assert.ok(end !== -1, `The end of the "${name}" ranking source is gone: update RANKING_SOURCE in this test.`);
  return text.slice(start, end + to.length);
}

// Search cursors bind SEARCH_RANKING_REVISION, so a saved cursor is refused under another ranking instead of skipping
// or repeating results. That only holds when a ranking code change bumps the revision, which this test asks for.
test('a search ranking code change is pinned with SEARCH_RANKING_REVISION', async () => {
  const files = new Map();
  const read = async (file) => {
    if (!files.has(file)) files.set(file, await readFile(new URL(file, sourceDirectory), 'utf8'));
    return files.get(file);
  };
  const revision = Number((await read('index.mjs')).match(/^const SEARCH_RANKING_REVISION = (\d+);$/mu)?.[1]);
  assert.ok(Number.isInteger(revision), 'SEARCH_RANKING_REVISION is no longer an integer constant in src/index.mjs.');
  const digests = {};
  for (const source of RANKING_SOURCE) {
    digests[source.name] = sha256Digest(piece(await read(source.file), source)).slice('sha256:'.length);
  }
  const changed = Object.keys(digests).filter((name) => digests[name] !== PINNED.digests[name]);
  const pin = JSON.stringify({ revision, digests }, null, 2);
  assert.ok(
    changed.length === 0 && revision === PINNED.revision,
    changed.length === 0
      ? `SEARCH_RANKING_REVISION is ${revision} but this test pins ${PINNED.revision}. Set PINNED to:\n${pin}`
      : `You changed search ranking code (${changed.join(', ')}) at SEARCH_RANKING_REVISION ${revision}. If results `
        + 'can reorder, bump SEARCH_RANKING_REVISION in packages/catalog/src/index.mjs. Either way, set PINNED in '
        + `this test to the revision and these digests:\n${pin}`,
  );
});
