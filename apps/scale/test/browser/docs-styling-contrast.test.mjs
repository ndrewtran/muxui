// ci-needs: docs-dist
// ci-shards: 4
// Browser proof that the recipe of the Styling section lowers nothing a preview paints under the contrast rule. Run after
// `pnpm --filter @muxui/docs build`, or with MUXUI_DOCS_DIST. MUXUI_TEST_SHARD=i/n walks one part of the families (shard.mjs); without it the
// walk covers all of them. The rest of the section is docs-styling.test.mjs.
//
// Each quarter holds its own share of the families to the 90% threshold below. That is stricter than the whole walk, never looser: quarters
// that each pass add up to a walk that passes, but two families that paint nothing in one quarter can fail it where the whole walk would not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { step } from './deadlines.mjs';
import { families as allFamilies } from './docs-lists.mjs';
import { measured, pool } from './docs-site.mjs';
import { withSite } from './docs-styling-page.mjs';
import { shard, shardLimit, shardVariable } from './shard.mjs';

test('the recipe lowers nothing a preview paints under the contrast rule, in light and dark: 4.5:1 for normal text, 3:1 for large text, a glyph and a fill', async () => {
	await withSite(async ({ origin, withPage }) => {
		// Every element of the two previews of every family that has them, with the rule 4a's guard holds a recipe step to: text by its own
		// computed size and weight (4.5:1, or 3:1 from 24px or 18.66px bold), a glyph (an svg) and a fill that holds no text 3:1 against
		// what is behind them. The Default preview is what Mux paints without the recipe, so nothing is held to more than it had there:
		// an element that is already under the rule (Mux's own, not the recipe's) has to stay where it was.
		const worse = [];
		const painted = new Map();
		// This task's families: all of them, or one shard's.
		const families = shard(import.meta.filename, allFamilies, shardVariable);
		// Every wait has a deadline that names the family and the step (deadlines.mjs), and the walk one as a whole (480s, or 120s for a shard).
		await pool(families, 6, async (slug) => {
			for (const colorScheme of ['light', 'dark']) await withPage({ colorScheme }, async (page) => {
				// A CodeBlock highlights within a 500 ms budget and falls back to plain code past it, which a slow runner can do in one
				// preview and not the other. Then the two previews paint different elements, so load the page again, at most twice.
				let found;
				for (let attempt = 1; ; attempt += 1) {
					await step(`${slug} ${colorScheme}: opening the page`, page.goto(`${origin}/components/${slug}/`), 45_000);
					await step(`${slug} ${colorScheme}: measuring the previews`, measured(page), 30_000);
					// A CodeBlock paints its tokens only once its client highlighter settles; read colours after that.
					await step(`${slug} ${colorScheme}: highlighting code`, page.waitForFunction(() => document.querySelector('#styling [data-styling-pane] .muxui-code-block[data-muxui-highlight="pending"]') === null), 30_000);
					found = await step(`${slug} ${colorScheme}: reading what the previews paint`, page.evaluate(() => {
						const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
						const rgba = (css) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = '#000'; canvas.fillStyle = css; canvas.fillRect(0, 0, 1, 1); const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
						const linear = (value) => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4; };
						const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
						const over = ([fr, fg, fb, fa], [br, bg, bb]) => [fr * fa + br * (1 - fa), fg * fa + bg * (1 - fa), fb * fa + bb * (1 - fa)];
						// What is behind an element: every translucent background from it up to the first opaque one, laid over each other.
						const backdrop = (node) => {
							const layers = [];
							for (let current = node; current !== null; current = current.parentElement) {
								const layer = rgba(getComputedStyle(current).backgroundColor);
								if (layer[3] > 0) layers.push(layer);
								if (layer[3] >= 0.99) break;
							}
							return layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255]);
						};
						const ratioOf = (foreground, surface) => { const [high, low] = [luminance(over(foreground, surface)), luminance(surface)].sort((left, right) => right - left); return (high + 0.05) / (low + 0.05); };
						const holdsText = (node) => [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim() !== '');
						/** What a pane paints, in document order: text, glyphs and fills with the contrast each has and the rule for it. */
						const measure = (pane) => [...document.querySelectorAll(`#styling [data-styling-pane="${pane}"] .styling-frame *`)].flatMap((node) => {
							const style = getComputedStyle(node);
							// An inactive control is exempt (WCAG 1.4.3, 1.4.11); an element without a box paints nothing.
							if (node.closest('[disabled], [aria-disabled="true"], [data-muxui-state-disabled]') !== null || style.visibility !== 'visible') return [];
							const box = node.getBoundingClientRect();
							if (box.width < 2 || box.height < 2 || ['script', 'style', 'template', 'astro-island'].includes(node.tagName.toLowerCase())) return [];
							const label = `${node.tagName.toLowerCase()}${typeof node.className === 'string' && node.className ? `.${node.className.split(' ')[0]}` : ''}`;
							if (holdsText(node)) {
								const size = Number.parseFloat(style.fontSize);
								const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
								return [{ label: `${label} "${node.textContent.trim().slice(0, 24)}"`, kind: 'text', ratio: ratioOf(rgba(style.color), backdrop(node)), required: large ? 3 : 4.5 }];
							}
							if (node instanceof SVGSVGElement) {
								// A glyph is what its shapes paint: every path, line, circle... with its fill and with its stroke, as the browser computes them (currentColor
								// resolved), at the opacity they are drawn with, in paint order. Each is read against what is behind it: the surface under the svg, and the
								// fills of earlier shapes of the same svg that cover its middle.
								const base = backdrop(node.parentElement);
								const filled = [];
								const opacityOf = (shape) => {
									let drawn = 1;
									for (let current = shape; current !== null; current = current.parentElement) {
										drawn *= Number(getComputedStyle(current).opacity);
										if (current === node) break;
									}
									return drawn;
								};
								return [...node.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')].flatMap((shape, index) => {
									const painted = getComputedStyle(shape);
									if (painted.visibility !== 'visible' || painted.display === 'none') return [];
									const area = shape.getBoundingClientRect();
									const middle = [area.left + area.width / 2, area.top + area.height / 2];
									const behind = filled.filter(({ rect }) => middle[0] >= rect.left && middle[0] <= rect.right && middle[1] >= rect.top && middle[1] <= rect.bottom).reduce((under, { color }) => over(color, under), base);
									return [['fill', 'fill-opacity'], ['stroke', 'stroke-opacity']].flatMap(([channel, opacity]) => {
										const paint = painted.getPropertyValue(channel);
										if (paint === 'none' || paint.startsWith('url(') || (channel === 'stroke' && !(Number.parseFloat(painted.strokeWidth) > 0))) return [];
										const ink = rgba(paint);
										ink[3] *= Number(painted.getPropertyValue(opacity)) * opacityOf(shape);
										if (!(ink[3] > 0)) return [];
										if (channel === 'fill') filled.push({ rect: area, color: ink });
										return [{ label: `${label} > ${shape.tagName.toLowerCase()}[${index}] (${channel})`, kind: 'glyph', ratio: ratioOf(ink, behind), required: 3 }];
									});
								});
							}
							const fill = rgba(style.backgroundColor);
							return fill[3] > 0 ? [{ label: `${label} (fill)`, kind: 'fill', ratio: ratioOf(fill, backdrop(node.parentElement)), required: 3 }] : [];
						}).concat([...document.querySelectorAll(`#styling [data-styling-pane="${pane}"] .styling-frame *`)].flatMap((node) => {
							// A box a pseudo-element paints (a Switch's track) is a fill too, drawn over the host's own background.
							if (node.closest('[disabled], [aria-disabled="true"], [data-muxui-state-disabled]') !== null) return [];
							return ['::before', '::after'].flatMap((pseudo) => {
								const style = getComputedStyle(node, pseudo);
								const fill = rgba(style.backgroundColor);
								if (['none', 'normal'].includes(style.content) || fill[3] === 0 || style.display === 'none' || !(Number.parseFloat(style.width) >= 2 && Number.parseFloat(style.height) >= 2)) return [];
								return [{ label: `${node.tagName.toLowerCase()}${typeof node.className === 'string' && node.className ? `.${node.className.split(' ')[0]}` : ''}${pseudo} (fill)`, kind: 'fill', ratio: ratioOf(fill, backdrop(node)), required: 3 }];
							});
						}));
						const plain = measure('default');
						const recipe = measure('recipe');
						return {
							highlight: ['default', 'recipe'].map((pane) => [...document.querySelectorAll(`#styling [data-styling-pane="${pane}"] .muxui-code-block`)].map((block) => block.dataset.muxuiHighlight).join(' ')),
							count: recipe.length,
							same: plain.length === recipe.length && plain.every(({ label }, index) => label === recipe[index].label),
							// Nothing lowered under the rule, and nothing lowered at all where it was already under it.
							worse: recipe.flatMap((entry, index) => (plain[index] !== undefined && entry.ratio + 0.005 < Math.min(entry.required, plain[index].ratio) ? [`${entry.label} ${entry.ratio.toFixed(2)}:1, needs ${Math.min(entry.required, plain[index].ratio).toFixed(2)}:1 (${plain[index].ratio.toFixed(2)}:1 without the recipe)`] : [])),
						};
					}));
					if (found.highlight[1] === found.highlight[0] || attempt === 3) break;
					console.log(`${slug} ${colorScheme}: one preview's code fell back to plain past the highlight budget (${found.highlight.join(' / ')}); loading the page again`);
				}
				// "plain" beside "highlighted" three times running: one preview's highlighter ran past its 500 ms budget each time.
				assert.equal(found.highlight[1], found.highlight[0], `${slug} ${colorScheme}: both previews' code blocks settle alike`);
				assert.ok(found.same, `${slug} ${colorScheme}: the two previews paint the same elements`);
				painted.set(slug, (painted.get(slug) ?? 0) + found.count);
				for (const entry of found.worse) worse.push(`${slug} ${colorScheme} ${entry}`);
			});
		});
		// A part drawn only by a background image or a border (ColorModeToggle's icon) is not an element this reads; the selector must still find most
		// of this walk's families (a shard's own share: see the top of the file).
		assert.ok([...painted.values()].filter((count) => count > 0).length >= families.length * 0.9, `most previews paint elements this reads: ${[...painted].filter(([, count]) => count === 0).map(([slug]) => slug)} paint none`);
		assert.deepEqual(worse, [], 'the recipe lowers what a preview paints under the contrast rule');
	}, { within: shardLimit(480_000) });
});
