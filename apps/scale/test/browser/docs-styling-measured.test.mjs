// ci-needs: docs-dist
// Browser proof that the previews of the Styling section are measured in the browser. Run after `pnpm --filter @muxui/docs build`, or with
// MUXUI_DOCS_DIST. The rest of the section is docs-styling.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { measured } from './docs-site.mjs';
import { computedOf, computedRows, withSite } from './docs-styling-page.mjs';

test('the previews are measured in the browser: every step the table claims changes a value, and a step it cannot show says so', async () => {
	await withSite(async ({ origin, newPage }) => {
		const families = ['button', 'text-field', 'date-picker', 'separator', 'tag-group', 'data-diff', 'code-block', 'text', 'icon-button', 'tabs', 'checkbox'];
		const withTokenStep = new Set();
		const withoutTokenStep = new Set();
		for (const colorScheme of ['light', 'dark']) {
			for (const slug of families) {
				const page = await newPage({ colorScheme });
				await page.goto(`${origin}/components/${slug}/`);
				await measured(page);
				const rows = await computedRows(page);
				const opening = await page.locator('#styling [data-styling-recipe-count]').textContent();
				assert.equal(Number(/(\d+) changes?:/u.exec(opening)?.[1]), rows.length, `${slug}: the opening sentence counts the rows of the table ("${opening}")`);
				// A family whose recipe has no token step says why, and shows no token row; one that has token steps shows only measured ones.
				const tokenSteps = rows.filter((row) => row.kind === 'token').length;
				const noTokenNotes = (await page.locator('#styling [data-styling-recipe-note]').allTextContents()).filter((note) => /^No token step/u.test(note.trim()));
				if (tokenSteps === 0) assert.ok(noTokenNotes.length > 0, `${slug}: a recipe with no token step says why`);
				(tokenSteps === 0 ? withoutTokenStep : withTokenStep).add(slug);
				const notMeasured = ['Not measured yet.', 'no matching element in the example'];
				for (const row of rows) {
					const label = `${slug} ${colorScheme} ${row.kind} ${row.property}`;
					if (row.scope === 'unavailable') {
						assert.equal(row.cells.length, 1, `${label}: one cell for a step the example cannot show`);
						assert.match(row.cells[0], /^needs the state/u, label);
						continue;
					}
					const [before, after] = row.cells;
					assert.ok(!notMeasured.includes(before) && !before.startsWith('not measured'), `${label}: measured, not "${before}"`);
					const value = after.replace(/ \(computed only: no text in the target\)$/u, '');
					assert.notEqual(value, 'unchanged', `${label}: the step changes the value`);
					assert.ok(!notMeasured.includes(value) && !value.startsWith('not measured'), `${label}: measured, not "${after}"`);
					assert.notEqual(value, before, `${label}: ${before} to ${value}`);
					// What the recipe declares is what the browser reports, where it reports it the same way (a hex color as rgb(), a length).
					const wanted = row.kind === 'token' ? computedOf(row.declaration) : null;
					if (wanted !== null) assert.equal(value, wanted, `${label}: the recipe declares ${row.declaration}`);
					assert.equal(after.endsWith('(computed only: no text in the target)'), row.text === 'no-text', `${label}: a target with no text says the change is computed only`);
				}
				// The example of the preview with the recipe is inside the wrapper the recipe's rules name; the Default one is outside it.
				const scoped = await page.evaluate(() => ({
					recipe: document.querySelectorAll('#styling [data-styling-pane="recipe"] .my-scope astro-island').length,
					default: document.querySelectorAll('#styling [data-styling-pane="default"] .my-scope, #styling [data-styling-pane="default"] astro-island').length === 1 && document.querySelectorAll('#styling [data-styling-pane="default"] .my-scope').length === 0,
					wrappers: document.querySelectorAll('.my-scope').length,
				}));
				assert.deepEqual(scoped, { recipe: 1, default: true, wrappers: 1 }, `${slug}: the my-scope wrapper holds the example of the preview with the recipe, and only that`);
			}
		}

		// AlertDialog is a provider with no element: no previews, no table.
		const dialog = await newPage();
		await dialog.goto(`${origin}/components/alert-dialog/`);
		assert.equal(await dialog.locator('#styling [data-styling-pane]').count(), 0);
		assert.equal(await dialog.locator('#styling [data-styling-table="computed"]').count(), 0);

		assert.ok(withTokenStep.size > 0 && withoutTokenStep.size > 0, `the sample has families with a token step (${[...withTokenStep]}) and without one (${[...withoutTokenStep]})`);
		// TextField and Tabs paint text on the page, which no fixed color reads on both schemes: their recipes drop the token step and say so.
		for (const slug of ['text-field', 'tabs']) {
			assert.ok(withoutTokenStep.has(slug), `${slug} has no token step`);
			const page = await newPage({ colorScheme: 'light' });
			await page.goto(`${origin}/components/${slug}/`);
			const notes = await page.locator('#styling [data-styling-recipe-note]').allTextContents();
			assert.ok(notes.some((note) => note.startsWith(`No token step for --muxui-component-${slug.replace('-', '')}-`) && /4\.5:1/u.test(note)), `${slug} says why: ${JSON.stringify(notes)}`);
			assert.equal(await page.locator('#styling [data-step-kind="token"]').count(), 0, `${slug} shows no token row`);
		}

		// The cell tells the truth when an element goes missing, and the theme changes the value that is read: on IconButton, whose recipe
		// paints a surface (its Basic example is a primary button) in the Default preview and in the preview with the recipe.
		const page = await newPage({ colorScheme: 'light' });
		await page.goto(`${origin}/components/icon-button/`);
		await measured(page);
		const surface = (await computedRows(page)).find((row) => row.kind === 'token' && row.property === 'background-color');
		assert.ok(surface !== undefined, 'IconButton has a token step that paints its background');
		const surfaceRow = async () => (await computedRows(page)).find((row) => row.kind === 'token' && row.property === 'background-color' && row.target === surface.target);
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.waitForFunction(([target, previous]) => {
			const row = [...document.querySelectorAll('#styling [data-styling-table="computed"] tbody > tr')].find((candidate) => candidate.dataset.stepKind === 'token' && candidate.dataset.stepProperty === 'background-color' && candidate.dataset.stepTarget === target);
			return row.querySelector('td[data-measure="before"]').textContent !== previous;
		}, [surface.target, surface.cells[0]], { timeout: 10000 });
		assert.equal((await surfaceRow()).cells[1].replace(/ \(computed only: no text in the target\)$/u, ''), computedOf(surface.declaration), 'the recipe color is the same in both schemes');
		await page.evaluate((target) => { for (const node of document.querySelectorAll(`#styling [data-styling-pane="default"] ${target}`)) node.remove(); }, surface.target);
		await page.waitForFunction(() => [...document.querySelectorAll('#styling [data-styling-table="computed"] td[data-measure]')].some((cell) => cell.textContent === 'no matching element in the example'), undefined, { timeout: 10000 });
		assert.deepEqual((await surfaceRow()).cells, ['no matching element in the example', 'no matching element in the example']);
	});
});
