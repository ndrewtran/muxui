// ci-needs: docs-dist
// Browser proof that the Styling measurement waits for whichever comes last, the shared script or the previews. Run after
// `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST. The rest of the section is docs-styling.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { measured } from './docs-site.mjs';
import { computedRows, withSite } from './docs-styling-page.mjs';

test('the measurement waits for whichever comes last, the shared script or the previews, and a page without the script says "Not measured yet."', async () => {
	await withSite(async ({ origin, newPage }) => {
		const delayed = async (pattern, milliseconds) => {
			const page = await newPage({ colorScheme: 'light' });
			await page.route(pattern, async (route) => {
				await new Promise((done) => setTimeout(done, milliseconds));
				await route.continue();
			});
			return page;
		};
		const values = (page) => computedRows(page).then((rows) => rows.filter((row) => row.scope !== 'unavailable').map((row) => row.cells));
		// The script arrives after the previews rendered, then before them.
		for (const pattern of ['**/_muxui/styling-measure.*.js', '**/_astro/*.js']) {
			const page = await delayed(pattern, 2500);
			await page.goto(`${origin}/components/button/`);
			await measured(page);
			const rows = await values(page);
			assert.ok(rows.length > 0 && rows.every(([before, after]) => before !== 'Not measured yet.' && after !== 'Not measured yet.'), `${pattern}: every step is measured`);
			assert.ok(rows.some(([, after]) => after !== 'unchanged'), `${pattern}: a step changed`);
		}
		// Without the script nothing is measured, and nothing else claims a measurement.
		const bare = await newPage({ colorScheme: 'light' });
		await bare.route('**/_muxui/styling-measure.*.js', (route) => route.abort());
		await bare.goto(`${origin}/components/button/`);
		await bare.waitForFunction(() => [...document.querySelectorAll('#styling [data-styling-pane] astro-island')].every((island) => island.firstElementChild !== null && island.querySelector('.example-loading') === null), undefined, { timeout: 15000 });
		await bare.waitForTimeout(500);
		const rows = await values(bare);
		assert.ok(rows.length > 0 && rows.every((cells) => cells.every((cell) => cell === 'Not measured yet.')), `without the script every cell reads "Not measured yet.": ${JSON.stringify(rows)}`);
	});
});
