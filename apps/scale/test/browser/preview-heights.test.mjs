// Browser proof of the settle step in preview-heights.mjs on a page that stops producing animation frames, as a headless Chrome under load
// sometimes does while its timers still run (issue #574). Needs no docs build: the page is the Styling markup the step reads.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { requireChrome } from '../../../../tests/fixtures/chrome-path.mjs';
import { deadline } from './deadlines.mjs';
import { motionOff, settle } from './preview-heights.mjs';

const styling = `<section id="styling"><div data-styling-compare style="display: grid; grid-template-columns: 1fr">
	<div data-styling-pane><div class="demo-frame" style="height: 100px"></div></div>
</div></section>`;

/**
 * Gives the page `frames` animation frames, then no more. They come at once (from a zero timeout), so that even on a slow machine they end
 * well inside the 200ms quiet window. With `growing`, the example starts growing on a timer once frames stop, so its readings keep changing
 * although no frame shows it.
 */
const stopFrames = (page, frames, growing = false) => page.evaluate(({ frames, growing }) => {
	let left = frames;
	let grow;
	window.requestAnimationFrame = (callback) => {
		if (left-- > 0) return setTimeout(callback, 0);
		if (growing && !grow) grow = setInterval(() => {
			const frame = document.querySelector('.demo-frame');
			frame.style.height = `${frame.offsetHeight + 1}px`;
		}, 40);
		return 0;
	};
}, { frames, growing });

let browser;
test.before(async () => {
	browser = await chromium.launch({ executablePath: requireChrome(), headless: true });
});
test.after(() => browser?.close());

async function withPage(run) {
	const context = await browser.newContext({ ...motionOff, viewport: { width: 600, height: 900 } });
	try {
		const page = await context.newPage();
		await page.setContent(styling);
		await run(page);
	} finally {
		await context.close();
	}
}

test('a layout that stays the same settles within about the quiet window after frames stop', { timeout: 60_000 }, async () => {
	await withPage(async (page) => {
		await stopFrames(page, 4);
		// Generous for a shared machine, and far below the 45s the step waited for before (it settles in about 200ms).
		const layout = await deadline('settling without frames', settle(page, 'settling'), 5000);
		assert.deepEqual(layout, { columns: 1, height: 100 });
	});
});

test('a layout still changing without frames does not settle, and gives up on time with the report of the page', { timeout: 60_000 }, async () => {
	await withPage(async (page) => {
		await stopFrames(page, 4, true);
		const failure = await deadline('giving up without frames', settle(page, 'settling', 1000).then(() => null, (error) => error), 10_000);
		assert.ok(failure instanceof Error, 'a changing layout settled');
		assert.match(failure.message, /^settling: .*the previews had not settled after 1s \(\d+px, 1 columns, 4 frames\)/u);
		const report = JSON.parse(failure.message.slice(failure.message.lastIndexOf('; the page: ') + '; the page: '.length));
		assert.equal(report.framesIn500ms, 0);
		assert.equal(report.settleFrames, 4);
		assert.ok(report.readings.length > 0);
		for (const key of ['msSinceStart', 'msSinceLastFrame', 'visibility', 'focused', 'animations']) assert.ok(key in report, `the report has ${key}`);
	});
});
