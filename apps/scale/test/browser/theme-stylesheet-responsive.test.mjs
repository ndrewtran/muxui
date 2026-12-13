// Browser proof of a compiled theme stylesheet's responsive block: a theme's own line heights and font sizes scale under
// data-muxui-responsive as Mux's do, on the theme element and on responsive elements inside it, and stop at a nested theme.
// Needs no docs build: the page is Mux UI's generated stylesheet and the compiled theme.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileThemeStylesheet } from '@muxui/tokens/authoring';
import { chromium } from 'playwright-core';
import source from '../../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { requireChrome } from '../../../../tests/fixtures/chrome-path.mjs';
import { deadline, stepWithin } from './deadlines.mjs';

const px = (value) => ({ type: 'dimension', unit: 'px', value });
const theme = compileThemeStylesheet({
	schema: 'muxui-theme-authoring-v1',
	id: 'muxui:theme:example-type',
	source: source.id,
	tokenContractVersion: source.tokenContractVersion,
	modes: structuredClone(source.theme.modeAxes),
	overrides: {
		'semantic.typography.text-m-line-height': px(28),
		'semantic.typography.heading-l-line-height': px(40),
		'semantic.typography.text-m-font-size': px(18),
	},
}, { source }).css;

// Each probe paints the three tokens as lengths, beside the text steps they scale with.
const probe = `.probe {
	line-height: var(--muxui-semantic-typography-text-m-line-height);
	font-size: var(--muxui-semantic-typography-text-m-font-size);
	padding-top: var(--muxui-semantic-typography-heading-l-line-height);
	padding-left: var(--muxui-reference-dimension-text-m);
	padding-right: var(--muxui-reference-dimension-text-4xl);
}`;
const markup = `
<div class="probe" id="on-scope" data-muxui-theme="example-type" data-muxui-responsive></div>
<div class="probe" id="on-dark-more" data-muxui-theme="example-type" data-muxui-color-scheme="dark" data-muxui-contrast="more" data-muxui-responsive></div>
<div data-muxui-responsive><div class="probe" id="under-responsive" data-muxui-theme="example-type"></div></div>
<div data-muxui-color-scheme="dark" data-muxui-responsive><div class="probe" id="under-dark" data-muxui-theme="example-type" data-muxui-contrast="more"></div></div>
<div class="probe" id="fixed" data-muxui-theme="example-type">
	<div class="probe" id="nested" data-muxui-responsive></div>
	<div data-muxui-color-scheme="dark"><div><div class="probe" id="nested-deep" data-muxui-responsive></div></div></div>
	<div data-muxui-theme="standard-harbour"><div class="probe" id="nested-theme" data-muxui-responsive></div></div>
</div>
<div data-muxui-theme="example-type" data-muxui-responsive>
	<div class="probe" id="nested-theme-responsive" data-muxui-theme="standard-harbour" data-muxui-responsive></div>
</div>`;

let browser;
test.before(async () => {
	browser = await chromium.launch({ executablePath: requireChrome(), headless: true });
});
test.after(() => browser?.close());

const nearest4 = (value) => Math.round(value / 4) * 4;

test("a theme's line heights and font sizes scale under responsive sizes as Mux's do, and stop at a nested theme", { timeout: 120_000 }, async () => {
	const styles = await readFile(fileURLToPath(import.meta.resolve('@muxui/react/styles.css')), 'utf8');
	const context = await deadline('new context', browser.newContext(), stepWithin);
	try {
		const page = await deadline('new page', context.newPage(), stepWithin);
		await deadline('set content', page.setContent(`<!doctype html><html><head><style>${styles}</style><style>${theme}</style><style>${probe}</style></head><body>${markup}</body></html>`), stepWithin);
		for (const width of [375, 1280]) {
			await deadline(`viewport ${width}`, page.setViewportSize({ width, height: 800 }), stepWithin);
			const read = await deadline(`read ${width}`, page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.probe')].map((element) => {
				const style = getComputedStyle(element);
				return [element.id, Object.fromEntries(['lineHeight', 'fontSize', 'paddingTop', 'paddingLeft', 'paddingRight'].map((key) => [key, Number.parseFloat(style[key])]))];
			}))), stepWithin);
			const at = `at ${width}px`;
			// Mux's recipe with the theme's values: each line height keeps its ratio to its text step on the 4 px grid, and the
			// font size keeps its ratio to its own.
			for (const id of ['on-scope', 'on-dark-more', 'under-responsive', 'under-dark', 'nested', 'nested-deep']) {
				const { lineHeight, fontSize, paddingTop, paddingLeft: textM, paddingRight: text4xl } = read[id];
				assert.equal(lineHeight, nearest4((textM * 28) / 16), `${id} text-m line height ${at}`);
				assert.equal(paddingTop, nearest4((text4xl * 40) / 32), `${id} heading-l line height ${at}`);
				assert.ok(Math.abs(fontSize - (textM * 18) / 16) < 0.01, `${id} text-m font size ${at}: ${fontSize}`);
			}
			// Without responsive sizes the theme's values are fixed.
			assert.deepEqual([read.fixed.lineHeight, read.fixed.paddingTop, read.fixed.fontSize], [28, 40, 18], `fixed ${at}`);
			// A nested theme that is responsive takes Mux's own ratios.
			for (const id of ['nested-theme', 'nested-theme-responsive']) {
				const { lineHeight, fontSize, paddingTop, paddingLeft: textM, paddingRight: text4xl } = read[id];
				assert.equal(lineHeight, nearest4((textM * 24) / 16), `${id} text-m line height ${at}`);
				assert.equal(paddingTop, nearest4((text4xl * 40) / 32), `${id} heading-l line height ${at}`);
				assert.equal(fontSize, textM, `${id} text-m font size ${at}`);
			}
		}
		// The phone width scales the text down, so the responsive values are not the fixed ones there.
		await deadline('viewport 375', page.setViewportSize({ width: 375, height: 800 }), stepWithin);
		assert.equal(await deadline('read on-scope', page.evaluate(() => getComputedStyle(document.getElementById('on-scope')).lineHeight), stepWithin), '24px');
	} finally {
		await deadline('close context', context.close(), stepWithin);
	}
});
