// ci-needs: docs-dist
// ci-shards: 3
// Browser proof that each family reserves the intrinsic height of its Styling example plus the fixed margin. Run after
// `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST. MUXUI_TEST_SHARD=i/n walks one part of the families (shard.mjs); without it the
// walk covers all of them.
//
// A preview is empty until its example hydrates, so the page reserves the example's height up front (apps/docs/src/lib/preview-heights.json,
// recorded by record-preview-heights.mjs). The reserved heights are held in four files: every family reserves the height of its example
// (docs-styling-heights), the reservation is the example's intrinsic height plus the fixed margin (docs-styling-intrinsic), recording again gives
// the committed file (docs-styling-record), and the page does not shift when its scripts come late (docs-styling-shift). The rest of the
// Styling section is docs-styling.test.mjs.
//
// Every wait has a deadline that names the family and the step (deadlines.mjs), and the walk one as a whole (480s, or 120s for a shard), so a
// stalled browser fails the file instead of holding the job until it is cancelled; pages close in `finally`, the browser and the server in
// `withSite`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { step } from './deadlines.mjs';
import { families } from './docs-lists.mjs';
import { pool, previewsRendered, reservedHeights } from './docs-site.mjs';
import { after, renderedWithin, withSite } from './docs-styling-page.mjs';
import { measureIntrinsicHeights, motionOff, previewMargin } from './preview-heights.mjs';
import { shard, shardLimit, shardVariable } from './shard.mjs';

test('a family reserves the intrinsic height of its example plus the fixed margin, not the height of its own reservation', async () => {
	await withSite(async ({ origin, withPage }) => {
		// Measured with the rule record-preview-heights.mjs records with (preview-heights.mjs: the reservation taken off, motion off), against what the
		// page prints.
		const off = [];
		// This task's families: all of them, or one shard's.
		await pool(shard(import.meta.filename, families, shardVariable), 6, (slug) => withPage(motionOff, async (page) => {
			await step(`${slug}: opening the page`, page.goto(`${origin}/components/${slug}/`), after(30_000));
			await step(`${slug}: rendering the previews`, previewsRendered(page, renderedWithin), after(renderedWithin));
			const printed = await step(`${slug}: reading the reserved heights`, page.evaluate(() => {
				const style = document.querySelector('#styling [data-styling-compare]').style;
				return { narrow: Number.parseFloat(style.getPropertyValue('--preview-h-narrow')), wide: Number.parseFloat(style.getPropertyValue('--preview-h-wide')) };
			}));
			// Each of its steps has a deadline of its own; this one only adds the family to the message.
			const intrinsic = await step(`${slug}: measuring the intrinsic heights`, measureIntrinsicHeights(page), Number.POSITIVE_INFINITY);
			const wanted = { narrow: intrinsic.narrow + previewMargin, wide: intrinsic.wide + previewMargin };
			for (const key of ['narrow', 'wide']) if (Math.abs(printed[key] - wanted[key]) > 1) off.push(`${slug} ${key}: reserves ${printed[key]}px, the example needs ${wanted[key] - previewMargin}px (+${previewMargin}px)`);
			assert.deepEqual(printed, reservedHeights[slug], `${slug}: the page prints the recorded heights`);
		}));
		assert.deepEqual(off, [], 'a reservation that is not the example\'s own height plus the margin within 1px');
	}, { within: shardLimit(480_000) });
});
