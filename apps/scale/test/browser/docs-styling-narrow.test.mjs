// ci-needs: docs-dist
// Browser proof that the Styling section of the built docs fits 360 px. Run after `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST.
// The rest of the section is docs-styling.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { measured, reservedHeights } from './docs-site.mjs';
import { measuredWithin, sample, withSite } from './docs-styling-page.mjs';

test('at 360 px the section does not overflow the page, and a scroller is named and reachable only where it scrolls', async () => {
	await withSite(async ({ origin, newPage }) => {
		for (const slug of sample) {
			for (const [width, narrow] of [[360, true], [1280, false]]) {
				const page = await newPage({ width, height: 800 });
				await page.goto(`${origin}/components/${slug}/`);
				// The layout is measured once the computed table holds its values (they follow the previews and their animations, and can widen the
				// table); a family with no previews has nothing to wait for.
				if (Object.hasOwn(reservedHeights, slug)) await measured(page, measuredWithin);
				const layout = await page.evaluate(() => ({
					// The section alone: a live example elsewhere on a page (the DataDiff table) can be wider than 360 px on main too.
					overflow: Math.max(document.getElementById('styling').scrollWidth - document.getElementById('styling').clientWidth, document.getElementById('styling').getBoundingClientRect().right - document.documentElement.clientWidth, 0),
					regions: [...document.querySelectorAll('#styling [data-styling-scroll]')].map((node) => ({
						scrolls: node.scrollWidth > node.clientWidth + 1,
						role: node.getAttribute('role'),
						label: node.getAttribute('aria-label'),
						tabindex: node.getAttribute('tabindex'),
					})),
				}));
				assert.equal(layout.overflow, 0, `${slug} at ${width}px: nothing in the Styling section reaches past the page`);
				for (const region of layout.regions) {
					if (region.scrolls) {
						assert.equal(region.role, 'region', `${slug} ${width}px: a scroller is a region`);
						assert.match(region.label, /\S \(scrollable\)$/u, `${slug} ${width}px: a scroller is named`);
						assert.equal(region.tabindex, '0', `${slug} ${width}px: a scroller is reachable from the keyboard`);
					} else {
						assert.deepEqual([region.role, region.label, region.tabindex], [null, null, null], `${slug} ${width}px: a region that fits adds no tab stop`);
					}
				}
				if (narrow) assert.ok(layout.regions.some(({ scrolls }) => scrolls), `${slug}: at 360 px the tables scroll in a region`);
			}
		}
		// A scroller takes keyboard focus and shows it.
		const page = await newPage({ width: 360, height: 800 });
		await page.goto(`${origin}/components/button/`);
		await page.locator('#styling-hooks').click();
		await page.keyboard.press('Tab');
		const focused = await page.evaluate(() => { const node = document.activeElement; const style = getComputedStyle(node); return { region: node.getAttribute('aria-label'), outline: style.outlineStyle, focusVisible: node.matches(':focus-visible') }; });
		assert.deepEqual(focused, { region: 'Button hooks (scrollable)', outline: 'solid', focusVisible: true });
	});
});
