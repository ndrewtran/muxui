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
const themeDocument = (id, overrides) => ({
	schema: 'muxui-theme-authoring-v1',
	id: `muxui:theme:${id}`,
	source: source.id,
	tokenContractVersion: source.tokenContractVersion,
	modes: structuredClone(source.theme.modeAxes),
	overrides,
});
const type = themeDocument('example-type', {
	'semantic.typography.text-m-line-height': px(28),
	'semantic.typography.heading-l-line-height': px(44),
	'semantic.typography.text-m-font-size': px(18),
});
const theme = [
	compileThemeStylesheet(type, { source }).css,
	// The same theme on a compound class scope, one class more specific than the attribute.
	compileThemeStylesheet(type, { source, scope: '.brand.wide' }).css,
	// A second custom theme with a Text/M line of its own.
	compileThemeStylesheet(themeDocument('example-other', { 'semantic.typography.text-m-line-height': px(32) }), { source }).css,
].join('\n');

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
<div class="probe brand wide" id="compound" data-muxui-responsive></div>
<div class="probe" id="fixed" data-muxui-theme="example-type">
	<div class="probe" id="nested" data-muxui-responsive></div>
	<div data-muxui-color-scheme="dark"><div><div class="probe" id="nested-deep" data-muxui-responsive></div></div></div>
	<div data-muxui-theme="standard-harbour"><div class="probe" id="nested-preset" data-muxui-responsive></div></div>
</div>
<div data-muxui-theme="example-type" data-muxui-responsive>
	<div class="probe" id="nested-preset-responsive" data-muxui-theme="standard-harbour" data-muxui-responsive></div>
	<div class="probe" id="nested-custom" data-muxui-theme="example-other"><div class="probe" id="nested-custom-inner" data-muxui-responsive></div></div>
</div>`;

let browser;
test.before(async () => {
	browser = await chromium.launch({ executablePath: requireChrome(), headless: true });
});
test.after(() => browser?.close());

const nearest = (value, step) => Math.round(value / step) * step;

/** Each probe's computed lengths at each width, on a page with `rootFontSize` px at the root. */
async function readProbes(rootFontSize, widths) {
	const styles = await readFile(fileURLToPath(import.meta.resolve('@muxui/react/styles.css')), 'utf8');
	const context = await deadline('new context', browser.newContext(), stepWithin);
	try {
		const page = await deadline('new page', context.newPage(), stepWithin);
		const root = `html { font-size: ${rootFontSize}px; }`;
		await deadline('set content', page.setContent(`<!doctype html><html><head><style>${styles}</style><style>${theme}</style><style>${probe}${root}</style></head><body>${markup}</body></html>`), stepWithin);
		const readings = {};
		for (const width of widths) {
			await deadline(`viewport ${width}`, page.setViewportSize({ width, height: 800 }), stepWithin);
			readings[width] = await deadline(`read ${width}`, page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.probe')].map((element) => {
				const style = getComputedStyle(element);
				return [element.id, Object.fromEntries(['lineHeight', 'fontSize', 'paddingTop', 'paddingLeft', 'paddingRight'].map((key) => [key, Number.parseFloat(style[key])]))];
			}))), stepWithin);
		}
		return readings;
	} finally {
		await deadline('close context', context.close(), stepWithin);
	}
}

test("a theme's line heights and font sizes scale under responsive sizes as Mux's do, into nested themes", { timeout: 120_000 }, async () => {
	const readings = await readProbes(16, [375, 1280]);
	for (const [width, read] of Object.entries(readings)) {
		const at = `at ${width}px`;
		// Mux's recipe with the theme's values: each line height keeps its ratio to its text step on the 4 px grid, and the
		// font size keeps its ratio to its own. A nested preset sets no typography, so it keeps the theme's.
		const scaled = ['on-scope', 'on-dark-more', 'under-responsive', 'under-dark', 'compound', 'nested', 'nested-deep', 'nested-preset', 'nested-preset-responsive'];
		for (const id of scaled) {
			const { lineHeight, fontSize, paddingTop, paddingLeft: textM, paddingRight: text4xl } = read[id];
			assert.equal(lineHeight, nearest((textM * 28) / 16, 4), `${id} text-m line height ${at}`);
			assert.equal(paddingTop, nearest((text4xl * 44) / 32, 4), `${id} heading-l line height ${at}`);
			assert.ok(Math.abs(fontSize - (textM * 18) / 16) < 0.01, `${id} text-m font size ${at}: ${fontSize}`);
		}
		// Without responsive sizes the theme's values are fixed.
		assert.deepEqual([read.fixed.lineHeight, read.fixed.paddingTop, read.fixed.fontSize], [28, 44, 18], `fixed ${at}`);
		// A nested custom theme's own line wins, inside it too; what it does not set comes from the theme around it.
		for (const id of ['nested-custom', 'nested-custom-inner']) {
			const { lineHeight, fontSize, paddingTop, paddingLeft: textM, paddingRight: text4xl } = read[id];
			assert.equal(lineHeight, nearest((textM * 32) / 16, 4), `${id} text-m line height ${at}`);
			assert.equal(paddingTop, nearest((text4xl * 44) / 32, 4), `${id} heading-l line height ${at}`);
			assert.ok(Math.abs(fontSize - (textM * 18) / 16) < 0.01, `${id} text-m font size ${at}: ${fontSize}`);
		}
	}
	// The phone width scales the text down, so the responsive values are not the fixed ones there.
	assert.equal(readings[375]['on-scope'].lineHeight, 24);
});

test('at a 20 px root the fixed values are in rem too, so the responsive ones never exceed them', { timeout: 120_000 }, async () => {
	for (const [width, read] of Object.entries(await readProbes(20, [375, 1280, 1920]))) {
		assert.deepEqual([read.fixed.lineHeight, read.fixed.paddingTop, read.fixed.fontSize], [35, 55, 22.5], `fixed at ${width}px`);
		const { lineHeight, fontSize, paddingTop } = read['on-scope'];
		assert.ok(lineHeight <= 35 && paddingTop <= 55 && fontSize <= 22.5, `responsive at ${width}px: ${lineHeight}, ${paddingTop}, ${fontSize}`);
	}
});

// A theme's lengths that do not scale, Text/S and Text/XS lines and the body utility line, are written in rem as Mux's own
// are, so they follow the root font size: at a 20 px root they keep the ratio to Mux's that they have at 16 px.
const small = compileThemeStylesheet(themeDocument('example-small', {
	'semantic.typography.text-s-line-height': px(18),
	'semantic.typography.text-xs-line-height': px(20),
	'semantic.typography.body-line-height': px(28),
}), { source }).css;
const smallProbe = `.small {
	line-height: var(--muxui-semantic-typography-text-s-line-height);
	padding-top: var(--muxui-semantic-typography-text-xs-line-height);
	padding-left: var(--muxui-semantic-typography-body-line-height);
}`;
const smallMarkup = `
<div class="small" id="mux"></div>
<div class="small" id="theme" data-muxui-theme="example-small"></div>
<div class="small" id="theme-responsive" data-muxui-theme="example-small" data-muxui-responsive></div>`;

async function readSmall(rootFontSize) {
	const styles = await readFile(fileURLToPath(import.meta.resolve('@muxui/react/styles.css')), 'utf8');
	const context = await deadline('new context', browser.newContext(), stepWithin);
	try {
		const page = await deadline('new page', context.newPage(), stepWithin);
		await deadline('set content', page.setContent(`<!doctype html><html><head><style>${styles}</style><style>${small}</style><style>${smallProbe}html { font-size: ${rootFontSize}px; }</style></head><body>${smallMarkup}</body></html>`), stepWithin);
		return await deadline('read', page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.small')].map((element) => {
			const style = getComputedStyle(element);
			return [element.id, ['lineHeight', 'paddingTop', 'paddingLeft'].map((key) => Number.parseFloat(style[key]))];
		}))), stepWithin);
	} finally {
		await deadline('close context', context.close(), stepWithin);
	}
}

test("a theme's xs and s lines and utility line follow the root font size as Mux's do", { timeout: 120_000 }, async () => {
	const ratios = [18 / 20, 20 / 16, 28 / 24];
	for (const rootFontSize of [16, 20]) {
		const read = await readSmall(rootFontSize);
		const root = rootFontSize / 16;
		assert.deepEqual(read.mux, [20, 16, 24].map((value) => value * root), `Mux's at a ${rootFontSize} px root`);
		for (const id of ['theme', 'theme-responsive']) {
			read[id].forEach((value, index) => assert.ok(Math.abs(value - read.mux[index] * ratios[index]) < 0.01, `${id} at a ${rootFontSize} px root: ${read[id]}`));
		}
	}
});
