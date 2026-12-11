// ci-needs: docs-dist
// ci-shards: 2
// Browser proof that a component page reserves the height of each Styling preview before it renders. Run after
// `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST. MUXUI_TEST_SHARD=i/n walks one part of the families (shard.mjs); without it the
// walk covers all of them.
//
// A preview is empty until its example hydrates, so the page reserves the example's height up front (apps/docs/src/lib/preview-heights.json,
// recorded by record-preview-heights.mjs). The reserved heights are held in four files: every family reserves the height of its example
// (docs-styling-heights), the reservation is the example's intrinsic height plus the fixed margin (docs-styling-intrinsic), recording again gives
// the committed file (docs-styling-record), and the page does not shift when its scripts come late (docs-styling-shift). The rest of the
// Styling section is docs-styling.test.mjs.
//
// Every wait has a deadline that names the family and the step (deadlines.mjs), and the walk one as a whole (300s, or 120s for a shard), so a
// stalled browser fails the file instead of holding the job until it is cancelled; pages close in `finally`, the browser and the server in
// `withSite`.
//
// Pages open with motion off, as the recording does: a reservation is the settled height, and a resize spring (Activity's content-resize spring
// overshoots by about 3px after its 1280px rewrap) is motion in flight, not a taller example.
import assert from 'node:assert/strict';
import test from 'node:test';
import { step } from './deadlines.mjs';
import { families } from './docs-lists.mjs';
import { pool, previewsRendered } from './docs-site.mjs';
import { motionOff } from './preview-heights.mjs';
import { after, renderedWithin, withSite } from './docs-styling-page.mjs';
import { shard, shardLimit, shardVariable } from './shard.mjs';

test('every family reserves the height of its example: a preview does not grow when it renders', async () => {
	await withSite(async ({ origin, withPage }) => {
		const grown = [];
		// This task's families: all of them, or one shard's.
		await pool(shard(import.meta.filename, families, shardVariable), 6, (slug) => withPage(motionOff, async (page) => {
			await step(`${slug}: opening the page`, page.goto(`${origin}/components/${slug}/`), after(30_000));
			await step(`${slug}: rendering the previews`, previewsRendered(page, renderedWithin), after(renderedWithin));
			for (const width of [360, 768, 1280]) {
				await step(`${slug} at ${width}px: resizing`, async () => {
					await page.setViewportSize({ width, height: 900 });
					await page.waitForTimeout(250);
				});
				const frames = await step(`${slug} at ${width}px: reading the frames`, page.evaluate(() => [...document.querySelectorAll('#styling .styling-frame')].map((frame) => ({ height: frame.getBoundingClientRect().height, reserved: Number.parseFloat(getComputedStyle(frame).minHeight) }))));
				for (const frame of frames) if (frame.height > frame.reserved + 0.5) grown.push(`${slug} at ${width}px: the frame is ${frame.height}px, it reserves ${frame.reserved}px`);
			}
		}));
		assert.deepEqual(grown, [], 'record-preview-heights.mjs records the heights again when an example changes');
	}, { within: shardLimit(300_000) });
});
