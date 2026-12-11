// ci-needs: docs-dist
// ci-shards: 3
// Browser proof that a component page does not move when its Styling previews render, even when its scripts come late. Run after
// `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST. MUXUI_TEST_SHARD=i/n opens one part of the pages (shard.mjs); without it, all
// of them.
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
import test from 'node:test';
import { step } from './deadlines.mjs';
import { measured, pool, reservedHeights } from './docs-site.mjs';
import { after, measuredWithin, withSite } from './docs-styling-page.mjs';
import { parseShard, shard } from './shard.mjs';

test('the page does not move when the previews render, even when its scripts come late', async () => {
	await withSite(async ({ origin, withPage }) => {
		// The tallest examples, and the two a review measured moving the page most before the heights were reserved.
		const tallest = Object.entries(reservedHeights).sort(([, left], [, right]) => right.narrow - left.narrow).slice(0, 4).map(([slug]) => slug);
		// This task's pages (all of them, or one shard's), each at both widths. A page spends its time waiting for its late scripts, so a shard opens
		// its four at once; unsharded they open one at a time, as they always have.
		const visits = shard(new Set([...tallest, 'calendar', 'code-block'])).flatMap((slug) => [360, 1280].map((width) => ({ slug, width })));
		const moved = [];
		await pool(visits, parseShard() === null ? 1 : 4, ({ slug, width }) => withPage({ width, height: 800, colorScheme: 'light' }, async (page) => {
			await step(`${slug} at ${width}px: delaying the scripts`, async () => {
				await page.route('**/*.js', async (route) => {
					await new Promise((done) => setTimeout(done, 1800));
					// The page may have closed meanwhile, after a failure.
					await route.continue().catch(() => {});
				});
				await page.addInitScript(() => {
					window.__shift = 0;
					new PerformanceObserver((list) => {
						for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value;
					}).observe({ type: 'layout-shift', buffered: true });
				});
			});
			// Open on the previews, so that they are on screen when they render.
			await step(`${slug} at ${width}px: opening the page`, page.goto(`${origin}/components/${slug}/#styling-pane-default`), after(30_000));
			await step(`${slug} at ${width}px: measuring the previews`, measured(page, measuredWithin), after(measuredWithin));
			await step(`${slug} at ${width}px: waiting out the last shift`, page.waitForTimeout(300));
			const shift = await step(`${slug} at ${width}px: reading the shift`, page.evaluate(() => window.__shift));
			if (shift >= 0.1) moved.push(`${slug} at ${width}px: ${shift.toFixed(3)}`);
		}));
		assert.deepEqual(moved, [], 'a shift of 0.1 or more');
	});
});
