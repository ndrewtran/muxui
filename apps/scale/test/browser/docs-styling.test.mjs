// ci-needs: docs-dist
// Browser proof for the Styling section of the built docs. Run after `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST set to a build.
//
// The docs check proves what the section says against its sources. This proves how it behaves for a reader: the headings and the legacy
// fragment, the tables' header associations, keyboard focus on the collapsed groups, print with every closed group showing, the contrast of
// the quiet text in both schemes, the headings of the examples kept out of the page's outline, and the state rows read once a preview shows
// the state. The other Styling proofs are their own files: 360 px (docs-styling-narrow), the values the previews measure
// (docs-styling-measured), the shared script and the previews in either order (docs-styling-late-script), the contrast of everything the
// previews paint (docs-styling-contrast), and the reserved heights of the previews (docs-styling-heights, -intrinsic, -record, -shift).
import assert from 'node:assert/strict';
import test from 'node:test';
import { measured } from './docs-site.mjs';
import { computedRows, sample, withSite } from './docs-styling-page.mjs';

test('the Styling section has one heading structure, and the earlier fragment reaches it', async () => {
	await withSite(async ({ origin, newPage }) => {
		for (const slug of sample) {
			const page = await newPage();
			await page.goto(`${origin}/components/${slug}/`);
			const structure = await page.evaluate(() => {
				const section = document.getElementById('styling');
				const headings = [...section.querySelectorAll('h2, h3, h4, h5, h6')].filter((node) => node.closest('.styling-frame') === null).map((node) => [Number(node.tagName.slice(1)), node.id, node.textContent.trim()]);
				return { section: section.tagName, headings, aliases: [...document.querySelectorAll('[id="anatomy-and-styling"]')].map((node) => ({ tag: node.tagName, inH2: node.parentElement?.tagName === 'H2' && node.parentElement.parentElement === section, text: node.textContent, tabindex: node.getAttribute('tabindex'), href: node.getAttribute('href') })) };
			});
			assert.equal(structure.section, 'SECTION', slug);
			assert.deepEqual(structure.headings[0].filter((_, index) => index !== 1), [2, 'Styling'], `${slug} section opens with its h2`);
			const ids = structure.headings.slice(1).map(([, id]) => id);
			assert.equal(new Set(ids).size, ids.length, `${slug} heading ids are unique`);
			assert.ok(ids.every((id) => id.startsWith('styling-')), `${slug} headings are named styling-*`);
			// Levels never skip: an h4 follows an h3 and an h3 an h2.
			let previous = 1;
			for (const [level, id] of structure.headings) {
				assert.ok(level <= previous + 1, `${slug} ${id || 'h2'} is an h${level} after an h${previous}`);
				previous = level;
			}
			assert.deepEqual(structure.headings.filter(([level]) => level === 3).map(([, id]) => id), ['styling-hooks', 'styling-tokens', 'styling-override-rules', 'styling-recipe'], slug);
			assert.deepEqual(structure.aliases.length, 1, `${slug} has one #anatomy-and-styling`);
			assert.deepEqual(structure.aliases[0], { tag: 'A', inH2: true, text: '', tabindex: null, href: null }, `${slug} the alias is an empty anchor with no href, inside the Styling heading`);
		}
		// Both fragments bring the same heading into view, and the alias takes no focus.
		for (const fragment of ['styling', 'anatomy-and-styling']) {
			const page = await newPage();
			await page.goto(`${origin}/components/button/#${fragment}`);
			await page.waitForFunction(() => window.scrollY > 100);
			const shown = await page.evaluate(() => {
				const { top, bottom } = document.querySelector('#styling > h2').getBoundingClientRect();
				return { top, bottom, viewport: innerHeight };
			});
			assert.ok(shown.top >= 0 && shown.bottom <= shown.viewport, `#${fragment} brings the Styling heading into view: ${JSON.stringify(shown)}`);
			const focusable = await page.evaluate(() => { const alias = document.getElementById('anatomy-and-styling'); alias.focus(); return document.activeElement === alias; });
			assert.equal(focusable, false, 'the alias takes no focus');
		}
		// The outline lists the section and its four blocks.
		const page = await newPage();
		await page.goto(`${origin}/components/tag-group/`);
		const outline = await page.evaluate(() => [...document.querySelectorAll('starlight-toc a')].map((link) => link.getAttribute('href')).filter((href) => href.startsWith('#styling')));
		assert.deepEqual([...new Set(outline)], ['#styling', '#styling-hooks', '#styling-tokens', '#styling-override-rules', '#styling-recipe']);
	});
});

test('every table has a caption, column headers and row headers, and a closed group is a details element around a whole table', async () => {
	await withSite(async ({ origin, newPage }) => {
		for (const slug of sample) {
			const page = await newPage();
			await page.goto(`${origin}/components/${slug}/`);
			const problems = await page.evaluate(() => {
				const out = [];
				for (const table of document.querySelectorAll('#styling table')) {
					const name = table.dataset.stylingTable;
					const caption = table.querySelector(':scope > caption');
					if (caption === null || caption.textContent.trim() === '') out.push(`${name} has no caption`);
					const columns = [...table.querySelectorAll(':scope > thead > tr > th')];
					if (columns.length === 0 || columns.some((th) => th.getAttribute('scope') !== 'col')) out.push(`${name} column headers are not scope=col`);
					const body = [...table.querySelectorAll(':scope > tbody')];
					if (body.length === 0) out.push(`${name} has no tbody`);
					for (const row of table.querySelectorAll(':scope > tbody > tr')) {
						const [first, ...rest] = row.children;
						const rowgroup = first.tagName === 'TH' && first.getAttribute('scope') === 'rowgroup';
						const header = first.tagName === 'TH' && first.getAttribute('scope') === 'row';
						if (!rowgroup && !header) out.push(`${name} row "${row.textContent.trim().slice(0, 30)}" has no row header`);
						if (rest.some((cell) => cell.tagName === 'TH')) out.push(`${name} row "${first.textContent.trim().slice(0, 30)}" has a second header cell`);
						const span = [...row.children].filter((cell) => !cell.hidden).reduce((total, cell) => total + Number(cell.getAttribute('colspan') ?? 1), 0);
						if (span !== columns.length) out.push(`${name} row "${first.textContent.trim().slice(0, 30)}" fills ${span} of ${columns.length} columns`);
					}
					// A table is never inside a table row group's details: a details element wraps a whole table, never rows.
					if (table.closest('tbody, thead, tr, td') !== null) out.push(`${name} is nested in a table`);
				}
				for (const details of document.querySelectorAll('#styling details')) {
					if (details.querySelector(':scope > summary > h4') === null) out.push('a group disclosure has no heading in its summary');
					if (details.querySelectorAll(':scope > .styling-scroll > table').length !== 1) out.push('a group disclosure does not hold exactly one table');
				}
				return out;
			});
			assert.deepEqual(problems, [], slug);
		}
		// Only the three long secondary groups are closed; the principal group of TagGroup is a plain, open table.
		const closed = {};
		for (const slug of sample) {
			const page = await newPage();
			await page.goto(`${origin}/components/${slug}/`);
			closed[slug] = await page.evaluate(() => [...document.querySelectorAll('#styling details.styling-group')].map((node) => [node.dataset.stylingGroup, node.open, node.querySelectorAll('tbody tr').length]));
		}
		assert.deepEqual(closed, {
			button: [], 'text-field': [], 'date-picker': [], 'alert-dialog': [], separator: [], 'tag-group': [],
			'code-block': [['semantic', false, 30]], 'data-diff': [['semantic', false, 25]], text: [['semantic', false, 50]],
		});
		const page = await newPage();
		await page.goto(`${origin}/components/tag-group/`);
		assert.equal(await page.evaluate(() => document.querySelectorAll('#styling [data-styling-group="component"] tbody tr').length), 155);
	});
});

test('a group opens with Enter and Space, shows its focus ring, and opens for the fragment that names it', async () => {
	await withSite(async ({ origin, newPage }) => {
		const page = await newPage();
		await page.goto(`${origin}/components/code-block/`);
		const details = page.locator('#styling details.styling-group');
		const summary = details.locator('> summary');
		const scopeLink = page.locator('#styling [data-styling-alias-scope] a');
		assert.equal(await scopeLink.getAttribute('href'), '/foundations/component-tokens/', 'the token-scope link leads to its guide');
		assert.equal(await scopeLink.textContent(), 'Component token scope');
		// From the Tokens heading, Tab reaches the scope link, then the closed group's summary.
		await page.locator('#styling-tokens').click();
		await page.keyboard.press('Tab');
		assert.equal(await scopeLink.evaluate((node) => document.activeElement === node), true, 'Tab reaches the token-scope link');
		await page.keyboard.press('Tab');
		assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#styling details.styling-group > summary')), true, 'Tab reaches the summary');
		const ring = await summary.evaluate((node) => { const style = getComputedStyle(node); return { style: style.outlineStyle, width: style.outlineWidth, matches: node.matches(':focus-visible') }; });
		assert.deepEqual(ring, { style: 'solid', width: '2px', matches: true }, 'the summary shows a focus ring for keyboard focus');
		assert.equal(await details.evaluate((node) => node.open), false);
		await page.keyboard.press('Enter');
		assert.equal(await details.evaluate((node) => node.open), true, 'Enter opens it');
		await page.keyboard.press('Space');
		assert.equal(await details.evaluate((node) => node.open), false, 'Space closes it');
		await page.keyboard.press('Space');
		assert.equal(await details.evaluate((node) => node.open), true, 'Space opens it');
		// A fragment that names the group's heading opens it, a second time too.
		const fresh = await newPage();
		await fresh.goto(`${origin}/components/code-block/#styling-tokens-semantic`);
		await fresh.waitForFunction(() => document.querySelector('#styling details.styling-group').open);
		const shown = await fresh.evaluate(() => { const { top, bottom } = document.getElementById('styling-tokens-semantic').getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; });
		assert.equal(shown, true, 'the heading of the group is in view');
		await fresh.locator('#styling details.styling-group > summary').click();
		assert.equal(await fresh.evaluate(() => document.querySelector('#styling details.styling-group').open), false, 'a click closes it');
		await fresh.evaluate(() => { location.hash = ''; location.hash = '#styling-tokens-semantic'; });
		await fresh.waitForFunction(() => document.querySelector('#styling details.styling-group').open);
	});
});

test('printing shows every row of every closed group, and the scrollers do not clip', async () => {
	await withSite(async ({ origin, newPage }) => {
		for (const slug of ['code-block', 'data-diff', 'text', 'tag-group']) {
			const page = await newPage({ width: 1000, height: 800 });
			await page.goto(`${origin}/components/${slug}/`);
			await page.emulateMedia({ media: 'print' });
			const hidden = await page.evaluate(() => [...document.querySelectorAll('#styling tbody tr')].filter((row) => !row.checkVisibility()).map((row) => row.textContent.trim().slice(0, 40)));
			assert.deepEqual(hidden, [], `${slug}: every row of every table is visible in print`);
			const closed = await page.evaluate(() => [...document.querySelectorAll('#styling details.styling-group')].map((node) => node.open));
			assert.ok(closed.every((open) => open === false), `${slug}: the groups were closed, and the print rule alone shows them`);
			const clipped = await page.evaluate(() => [...document.querySelectorAll('#styling .styling-scroll')].filter((node) => getComputedStyle(node).overflowX !== 'visible').length);
			assert.equal(clipped, 0, `${slug}: a scroller does not clip in print`);
		}
	});
});

test('the quiet text of the section has at least 4.5:1 contrast in light and dark', async () => {
	await withSite(async ({ origin, newPage }) => {
		const measure = (page) => page.evaluate(() => {
			const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
			const rgba = (css) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = '#000'; canvas.fillStyle = css; canvas.fillRect(0, 0, 1, 1); const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
			const luminance = ([r, g, b]) => 0.2126 * ((r / 255) <= 0.04045 ? r / 255 / 12.92 : (((r / 255) + 0.055) / 1.055) ** 2.4) + 0.7152 * ((g / 255) <= 0.04045 ? g / 255 / 12.92 : (((g / 255) + 0.055) / 1.055) ** 2.4) + 0.0722 * ((b / 255) <= 0.04045 ? b / 255 / 12.92 : (((b / 255) + 0.055) / 1.055) ** 2.4);
			const backdrop = (node) => { for (let current = node; current !== null; current = current.parentElement) { const [r, g, b, a] = rgba(getComputedStyle(current).backgroundColor); if (a > 0.99) return [r, g, b]; } return [255, 255, 255]; };
			const ratio = (node, color) => { const foreground = rgba(color); const background = backdrop(node); const [high, low] = [luminance(foreground), luminance(background)].sort((left, right) => right - left); return (high + 0.05) / (low + 0.05); };
			const targets = [
				['hint', '#styling .styling-hint'], ['sub line', '#styling .styling-sub'], ['caption', '#styling .styling-caption'], ['note', '#styling .styling-note'],
				['legend', '#styling .styling-legend li'], ['evidence', '#styling .styling-evidence'], ['not set row', '#styling .styling-not-set td'],
				['table head', '#styling .styling-table thead th'], ['alias', '#styling .styling-alias'], ['scheme', '#styling .styling-scheme'], ['cell', '#styling .styling-table td'],
				['row header', '#styling .styling-table th[scope="row"]'], ['policy fixed', '#styling .styling-fixed'],
			];
			const results = [];
			for (const [label, selector] of targets) {
				for (const node of [...document.querySelectorAll(selector)].slice(0, 3)) {
					if (node.closest('details:not([open])') !== null || node.getClientRects().length === 0) continue;
					results.push({ label, ratio: ratio(node, getComputedStyle(node).color), text: node.textContent.trim().slice(0, 30) });
				}
			}
			const mark = document.querySelector('#styling .styling-checks li');
			if (mark !== null) results.push({ label: 'pass mark', ratio: ratio(mark, getComputedStyle(mark, '::before').color), text: 'pass' });
			return results;
		});
		for (const colorScheme of ['dark', 'light']) {
			for (const slug of ['button', 'text-field', 'tag-group']) {
				const page = await newPage({ colorScheme });
				await page.goto(`${origin}/components/${slug}/`);
				const results = await measure(page);
				assert.ok(results.length >= 10, `${slug} ${colorScheme}: the text was found (${results.length})`);
				const low = results.filter(({ ratio }) => ratio < 4.5);
				assert.deepEqual(low, [], `${slug} ${colorScheme}: text under 4.5:1`);
			}
		}
	});
});

test('the examples in the previews keep their headings out of the outline, once they have rendered', async () => {
	await withSite(async ({ origin, newPage }) => {
		for (const slug of ['text', 'button', 'tag-group']) {
			const page = await newPage();
			await page.goto(`${origin}/components/${slug}/`);
			await measured(page);
			// Text's example is a page of headings: they are on screen in the frames, and must not be in the outline.
			const inFrames = await page.locator('#styling .styling-frame :is(h1, h2, h3, h4, h5, h6)').count();
			if (slug === 'text') assert.ok(inFrames >= 4, `Text's previews render their example headings (${inFrames})`);
			// The accessibility tree is what an outline reads: the headings of #styling in Chromium's own computation.
			const client = await page.context().newCDPSession(page);
			await client.send('DOM.enable');
			await client.send('Accessibility.enable');
			const { root } = await client.send('DOM.getDocument', { depth: 0 });
			const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#styling' });
			const { node } = await client.send('DOM.describeNode', { nodeId });
			const { nodes } = await client.send('Accessibility.queryAXTree', { backendNodeId: node.backendNodeId, role: 'heading' });
			const outline = nodes.filter(({ ignored }) => !ignored).map((entry) => [entry.properties.find(({ name }) => name === 'level').value.value, entry.name.value.trim()]);
			const own = await page.evaluate(() => [...document.querySelectorAll('#styling :is(h2, h3, h4, h5, h6)')].filter((heading) => heading.closest('.styling-frame') === null).map((heading) => [Number(heading.tagName.slice(1)), heading.textContent.trim()]));
			assert.deepEqual(outline, own, `${slug}: the outline of the section is the page's own headings`);
			let previous = 1;
			for (const [level, name] of outline) {
				assert.ok(level >= 2 && level <= previous + 1, `${slug}: "${name}" is an h${level} after an h${previous}`);
				previous = level;
			}
		}
	});
});

test('a step that needs a state is read once both previews show it, and says so again when one stops', async () => {
	await withSite(async ({ origin, newPage }) => {
		const page = await newPage({ colorScheme: 'light' });
		await page.goto(`${origin}/components/disclosure/`);
		await measured(page);
		const stateRow = async () => (await computedRows(page)).find((row) => row.scope === 'unavailable');
		const visibleCells = (count) => page.waitForFunction((wanted) => [...document.querySelector('#styling [data-step-scope="unavailable"]').querySelectorAll('td')].filter((cell) => !cell.hidden).length === wanted, count, { timeout: 10000 });
		const initial = await stateRow();
		assert.equal(initial.cells.length, 1, 'one cell over both columns while no preview shows the state');
		assert.match(initial.cells[0], /^needs the state/u);
		const trigger = (pane) => page.locator(`#styling [data-styling-pane="${pane}"] .muxui-disclosure__trigger`).first();
		// One preview open is not enough to compare, and the cell says which one has it.
		await trigger('default').click();
		await page.waitForFunction(() => /preview only/u.test(document.querySelector('#styling [data-step-scope="unavailable"] td').textContent), undefined, { timeout: 10000 });
		assert.match((await stateRow()).cells[0], /^the state is on in the Default preview only/u);
		await trigger('recipe').click();
		await visibleCells(2);
		const measuredRow = await stateRow();
		const declared = measuredRow.declaration.slice(measuredRow.declaration.indexOf(':') + 1).trim();
		assert.notEqual(measuredRow.cells[0], declared, 'the Default preview does not have the recipe value');
		assert.equal(measuredRow.cells[1], declared, 'the preview with the recipe has it');
		assert.equal(await page.locator('#styling [data-step-scope="unavailable"] td[hidden]').count(), 0, 'both cells are shown');
		await trigger('recipe').click();
		await visibleCells(1);
		assert.match((await stateRow()).cells[0], /^the state is on in the Default preview only/u, 'closing the state in the preview with the recipe says so');
	});
});
