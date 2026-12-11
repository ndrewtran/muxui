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
// Every wait has a deadline that names the family and the step (deadlines.mjs), so a stalled browser fails the file instead of holding the job
// until it is cancelled; pages close in `finally`, the browser and the server in `withSite`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { parseShard, shard } from './shard.mjs';

/** How long the recorder may take for one shard's pages, under the task's own limit. Unsharded it has no limit, as before: each of its steps has a deadline. */
const recordWithin = parseShard() === null ? undefined : 30_000;

test('recording the preview heights again gives the committed file', () => {
	// A sample that has the tall, the wrapping (Text at 320px), the short and the two-column families; the page already reserves its heights, which is what
	// a re-recording measures: it has to read the example and not its own reservation, or each recording would grow the file.
	const sample = shard(['text', 'calendar', 'sidebar', 'disclosure-group', 'activity', 'button', 'tag-group', 'separator']);
	const run = spawnSync(process.execPath, [resolve(import.meta.dirname, 'record-preview-heights.mjs'), '--check', sample.join(',')], { encoding: 'utf8', ...(recordWithin === undefined ? {} : { timeout: recordWithin }) });
	assert.equal(run.status, 0, `${run.error?.code === 'ETIMEDOUT' ? `the recorder did not finish within ${recordWithin / 1000}s and was stopped\n` : ''}${run.stdout}${run.stderr}`);
	assert.match(run.stdout, new RegExp(`gives the committed heights for ${sample.length} pages`, 'u'));
});
