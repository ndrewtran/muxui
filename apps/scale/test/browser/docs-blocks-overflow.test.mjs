// ci-needs: docs-dist
// ci-shards: 3
// Browser proof E-BL1-06 for the private Blocks section of the built docs site: every variant fits every width preset, light and dark, and
// marketing variants fit every page width. Run after `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST set to a build.
// MUXUI_TEST_SHARD=i/n measures one part of the widths (shard.mjs); without it, all of them.
//
// MUXUI_BLOCKS_CAPTURE_DIR=<dir> also writes the E-BL1-06 captures and overflow report there, each image at the full height of the block (with
// MUXUI_TEST_SHARD, the report holds that shard's measurements). The test reads blocks from the built rail, so it covers any number of patterns
// and categories without naming one.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { pageWidths } from '../../../docs/src/lib/block-presets.ts';
import { islandsReady, previewReady, railVariants, standalonePreviewReady, toolbarButton, toolbarGroup, withSite } from './docs-blocks-page.mjs';
import { presetKeys, widthChecks as allWidthChecks } from './docs-lists.mjs';
import { shard, shardLimit, shardVariable } from './shard.mjs';

const captureDir = process.env.MUXUI_BLOCKS_CAPTURE_DIR;
// The toolbar presets and the marketing page widths come from the one module the toolbar reads.
const THEMES = ['light', 'dark'];
// What the proof measures, one entry per width (docs-lists.mjs): each toolbar preset by its key (its pixel width, or `full`, as in the capture
// file names), and each page width a marketing variant is judged at. A shard measures its own entries for every variant and theme.
const widthChecks = shard(import.meta.filename, allWidthChecks, shardVariable);
const presets = presetKeys.filter((key) => widthChecks.includes(`preset-${key}`));
const marketingWidths = pageWidths.filter((width) => widthChecks.includes(`page-${width}`));

/**
 * Writes the standalone preview of a variant at `width` as one full-height image. The toolbar's frame is only as tall as the window
 * and scrolls the preview inside it, so a screenshot of the frame would clip a long block; the standalone route scrolls the page.
 */
async function capturePreview(page, url, width, path) {
	await page.setViewportSize({ width, height: 900 });
	await page.goto(url);
	await standalonePreviewReady(page);
	await page.screenshot({ path, fullPage: true });
}

// Its steps have no deadlines of their own, so the test has one (600s, or 120s for a shard), and its timeout closes the site (withSite).
test('E-BL1-06: every variant fits every width preset, light and dark, and marketing variants fit every page width', { timeout: shardLimit(600_000) }, async (t) => {
	await withSite(async ({ page, origin }) => {
		if (captureDir) await mkdir(captureDir, { recursive: true });
		await page.goto(`${origin}/blocks/`);
		await islandsReady(page);
		const variants = await railVariants(page);
		assert.ok(variants.length > 0, 'the rail lists variants');
		const report = [];
		// Preset images come from a second page, so the toolbar page keeps its theme and preset while each is captured.
		const capturePage = captureDir ? await page.context().newPage() : null;
		const record = async (entry, screenshot, name) => {
			report.push(entry);
			assert.equal(entry.overflowX, false, `${name} overflows horizontally (${entry.scrollWidth} > ${entry.clientWidth})`);
			if (captureDir) await screenshot(join(captureDir, `${name}.png`));
		};
		const measure = (frame) => frame.evaluate((node) => {
			const root = node.contentDocument.documentElement;
			return { clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, overflowX: root.scrollWidth > root.clientWidth };
		});

		for (const variant of variants) {
			const slug = `${variant.block}--${variant.href.split('/').at(-2)}`;
			for (const theme of presets.length > 0 ? THEMES : []) {
				await page.goto(`${origin}${variant.href}`);
				await previewReady(page);
				await toolbarButton(page, 'Preview theme', `${theme === 'light' ? 'Light' : 'Dark'} preview`).click();
				await page.waitForFunction((expected) => document.querySelector('[data-iframe]').contentDocument.documentElement.dataset.muxuiColorScheme === expected, theme);
				const radios = toolbarGroup(page, 'Preview width').getByRole('radio');
				const widths = (await radios.allTextContents()).map((label) => (label === 'Full' ? 'full' : label.split(' ').at(-1)));
				assert.deepEqual(widths, presetKeys, 'the toolbar offers the presets block-presets.ts lists, then Full');
				for (const [index, width] of widths.entries()) {
					if (!presets.includes(width)) continue;
					await radios.nth(index).click();
					await page.waitForFunction(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
					const name = `${slug}--${theme}--preset-${width}`;
					const entry = { kind: 'preset', block: variant.block, variant: variant.href, theme, preset: width, ...await measure(page.locator('[data-iframe]')) };
					entry.logicalWidth = await page.locator('[data-iframe]').evaluate((frame) => frame.contentWindow.innerWidth);
					await record(entry, (path) => capturePreview(capturePage, `${origin}${variant.href}preview/?theme=${theme}`, entry.logicalWidth, path), name);
				}
			}

			// A marketing section is judged as a page: the standalone preview at each page width.
			if (variant.group === 'marketing' && marketingWidths.length > 0) {
				for (const theme of THEMES) {
					for (const width of marketingWidths) {
						await page.setViewportSize({ width, height: 900 });
						await page.goto(`${origin}${variant.href}preview/?theme=${theme}`);
						await standalonePreviewReady(page);
						const entry = await page.evaluate(() => {
							const root = document.documentElement;
							return { clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, overflowX: root.scrollWidth > root.clientWidth };
						});
						await record({ kind: 'page-width', block: variant.block, variant: variant.href, theme, pageWidth: width, ...entry }, (path) => page.screenshot({ path, fullPage: true }), `${slug}--${theme}--page-${width}`);
					}
				}
				await page.setViewportSize({ width: 1440, height: 900 });
			}
		}
		assert.ok(report.length >= variants.length * THEMES.length * presets.length, 'every variant was measured at every preset in both themes');
		// A shard of page widths only measures marketing variants: it must still have measured something.
		assert.ok(report.length > 0, `${widthChecks.join(', ')} measured nothing`);
		await capturePage?.close();
		if (captureDir) await writeFile(join(captureDir, 'overflow-report.json'), `${JSON.stringify({ pageWidths, measurements: report }, null, 2)}\n`);
	}, t.signal);
});
