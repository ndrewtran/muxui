import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalDigest } from '@muxui/schema';
import { catalogJson } from '../generated/catalog.mjs';
import { searchArtifacts } from '../src/index.mjs';

const { apiVersion } = JSON.parse(catalogJson);

// The search ranking these fingerprints were taken under: SEARCH_RANKING_REVISION in src/index.mjs, which every
// search cursor binds. Each fingerprint is a short digest of one query's first PINNED_DEPTH results, by id: id queries
// match several hundred examples, so pinning a whole result list would move on any example added. The queries cover
// the score order and the family grouping: discovery queries that #522 moved or measured, a family name, and id and
// name queries, some of which do not rank their own example first.
const PINNED_DEPTH = 20;
const PINNED = {
  revision: 1,
  fingerprints: {
    'tool calls': 'e52ee43214116b44',
    'command palette': '1f8ee6f0a3886e23',
    'billing toggle': 'bb43a7792c208db8',
    tooltip: '6579e483ac24fba7',
    'button-basic-react': '68cea7602ba39661',
    'button-hierarchy-react': 'b7fcadad1d5ca886',
    'table-sorting-react': '48482089d9c8087c',
    'agent-trace-thinking': '65fa19f9428ba1df',
    'TokenField in a form': 'e711470858d8c7ff',
    Popover: '48e8b4a390d7ed7a',
  },
};

const fingerprint = (ids) => canonicalDigest(ids).slice('sha256:'.length, 'sha256:'.length + 16);

// A search cursor's request digest includes the ranking revision, so a cursor shows which revision ranked it.
function cursorRevisionIs(revision) {
  const request = { query: 'tool calls', limit: 1, detail: 'brief', platform: null, purpose: null, uses: null };
  const { nextCursor } = searchArtifacts(request).meta;
  const { requestDigest } = JSON.parse(Buffer.from(nextCursor, 'base64url').toString('utf8'));
  return requestDigest === canonicalDigest({
    operation: 'searchArtifacts',
    request: { ...request, section: null, cursor: null, queryApiVersion: apiVersion },
    ranking: revision,
  });
}

// Search cursors are refused across catalogs (by digest) and across rankings (by revision), so a change to the
// ranking code that reorders results must bump the revision, or a saved cursor would skip or repeat results. This
// test fails when the pinned queries reorder while the revision stays the same.
test('a search ranking change bumps SEARCH_RANKING_REVISION', () => {
  assert.ok(
    cursorRevisionIs(PINNED.revision),
    `Search cursors no longer carry ranking revision ${PINNED.revision}. If SEARCH_RANKING_REVISION was bumped, set `
      + 'PINNED.revision to it and update the fingerprints this test reports.',
  );
  const actual = Object.fromEntries(Object.keys(PINNED.fingerprints).map((query) => {
    const { items } = searchArtifacts({ query, limit: PINNED_DEPTH, detail: 'brief' }).data;
    return [query, fingerprint(items.map(({ id }) => id))];
  }));
  const moved = Object.keys(actual).filter((query) => actual[query] !== PINNED.fingerprints[query]);
  assert.deepEqual(
    moved,
    [],
    `The search ranking of ${moved.map((query) => JSON.stringify(query)).join(', ')} changed under ranking revision `
      + `${PINNED.revision}. If ranking code reordered them, bump SEARCH_RANKING_REVISION in `
      + 'packages/catalog/src/index.mjs, then set PINNED.revision to it and PINNED.fingerprints to the values below. '
      + 'If only catalog content moved them, the catalog digest already refuses old cursors: update the fingerprints '
      + `alone.\n${JSON.stringify(actual, null, 2)}`,
  );
});
