// ci-needs: docs-dist
// ci-shards: 4
// Proof that recording the Styling preview heights again gives the committed file. Run after `pnpm --filter @muxui/docs build`, or with
// MUXUI_DOCS_DIST (the recorder reads the same build). MUXUI_TEST_SHARD=i/n records one part of the sample (shard.mjs); without it, all of it.
//
// A preview is empty until its example hydrates, so the page reserves the example's height up front (apps/docs/src/lib/preview-heights.json,
// recorded by record-preview-heights.mjs). The reserved heights are held in four files: every family reserves the height of its example
// (docs-styling-heights), the reservation is the example's intrinsic height plus the fixed margin (docs-styling-intrinsic), recording again gives
// the committed file (docs-styling-record), and the page does not shift when its scripts come late (docs-styling-shift). The rest of the
// Styling section is docs-styling.test.mjs.
//
// The recorder gives every wait a deadline that names the page and the step (the longest, rendering the previews, is 75s). spawnSync blocks
// the event loop, so its own timeout is what bounds the run: 280s unsharded, as before the split, and 105s for a shard, longer than any one
// step's deadline so that a slow step fails by its name, and under the test's 120s.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { recordSample } from './docs-lists.mjs';
import { parseShard, shard, shardLimit, shardVariable } from './shard.mjs';

const recordWithin = parseShard(shardVariable) === null ? 280_000 : 105_000;

test('recording the preview heights again gives the committed file', { timeout: shardLimit(300_000) }, () => {
	// The sample (docs-lists.mjs) has the tall, the wrapping, the short and the two-column families; the page already reserves its heights, which is
	// what a re-recording measures: it has to read the example and not its own reservation, or each recording would grow the file.
	const sample = shard(import.meta.filename, recordSample, shardVariable);
	const run = spawnSync(process.execPath, [resolve(import.meta.dirname, 'record-preview-heights.mjs'), '--check', sample.join(',')], { encoding: 'utf8', timeout: recordWithin });
	assert.equal(run.status, 0, `${run.error?.code === 'ETIMEDOUT' ? `the recorder did not finish within ${recordWithin / 1000}s and was stopped\n` : ''}${run.stdout}${run.stderr}`);
	assert.match(run.stdout, new RegExp(`gives the committed heights for ${sample.length} pages`, 'u'));
});
