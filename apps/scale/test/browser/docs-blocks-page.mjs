// What the Blocks proofs of the built docs share (docs-blocks*.test.mjs): the site and one page on it, the rail, the preview and the toolbar.
import assert from 'node:assert/strict';
import { toolbarPresets } from '../../../docs/src/lib/block-presets.ts';
import { openSite } from './docs-site.mjs';

/** Opens the Blocks page and runs `run({ page, origin, errors })`. Pass the test's `signal`: its timeout closes the site (openSite). */
export async function withSite(run, signal) {
	const { origin, browser, close } = await openSite('blocks/index.html', signal);
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	try {
		await run({ page, origin, errors });
		assert.deepEqual(errors, [], 'the Blocks section raised no page errors');
	} finally {
		await close();
	}
}

// The rail is Sidebar navigation. A block is a link group: a row holding the block link and its toggle, and the list of
// its variants beside the row. Groups are the Sidebar sections.
export const railRows = '[data-blocks-rail] .muxui-sidebar__nav-row';
export const railVariantLink = (page, href) => page.locator(`[data-blocks-rail] .muxui-sidebar__nav-children .muxui-sidebar__nav-children a[href="${href}"]`);
export const railBlockToggle = (page, href) => page.locator(railRows, { has: page.locator(`a[href="${href}"]`) }).getByRole('button');

/** Blocks and variants as the built rail lists them, with each block's derived group. */
export async function railVariants(page) {
	return page.evaluate(() => [...document.querySelectorAll('[data-blocks-rail] [data-group]')].flatMap((section) => [...section.querySelectorAll('.muxui-sidebar__nav-row')].flatMap((row) => {
		const block = new URL(row.querySelector('a').href).pathname.split('/')[2];
		return [...row.parentElement.querySelectorAll(':scope > ul a[href]')].map((link) => ({
			block,
			group: section.dataset.group,
			name: link.textContent.trim(),
			href: link.getAttribute('href'),
		}));
	})));
}

/** Waits for Astro to initialize the page's islands; React's first commit can still be pending. */
export const islandsReady = (page) => page.waitForFunction(() => document.querySelector('astro-island[ssr]') === null);

/** Waits until the page's islands have hydrated and the preview document is loaded with its example island hydrated. */
export async function previewReady(page) {
	await islandsReady(page);
	await page.waitForFunction(() => {
		const doc = document.querySelector('[data-iframe]')?.contentDocument;
		return doc?.readyState === 'complete' && doc.querySelector('astro-island') !== null && doc.querySelector('astro-island[ssr]') === null;
	});
}

export const previewDocument = (page) => page.locator('[data-iframe]').evaluate((frame) => frame.contentDocument.documentElement.dataset.theme);

// The toolbar's three groups are Mux ToggleButtonGroups: single-selection radio groups of radio buttons.
export const toolbarGroup = (page, name) => page.getByRole('radiogroup', { name, exact: true });
export const toolbarButton = (page, group, name) => toolbarGroup(page, group).getByRole('radio', { name, exact: true });
export const widthButton = (page, name) => toolbarButton(page, 'Preview width', name);
export const widthLabels = toolbarPresets.map(({ key, width }) => `${key} ${width}`);
/** Whether a radio group shows its selection: exactly the named radio is checked. */
export const checkedRadios = (group) => group.getByRole('radio').evaluateAll((radios) => radios.filter((radio) => radio.getAttribute('aria-checked') === 'true').map((radio) => radio.textContent.trim()));

/** Waits until the standalone preview page's example island is hydrated. */
export const standalonePreviewReady = (page) => page.waitForFunction(() => document.querySelector('astro-island') !== null && document.querySelector('astro-island[ssr]') === null);
