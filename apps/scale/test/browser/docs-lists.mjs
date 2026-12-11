// The lists the sharded docs proofs walk (`// ci-shards: n`, shard.mjs), in one module without a browser, so test/shard.test.mjs can prove
// that every shard of each real list checks something.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pageWidths, toolbarPresets } from '../../../docs/src/lib/block-presets.ts';

/** The families whose page has previews, and the heights their previews reserve. */
export const reservedHeights = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../docs/src/lib/preview-heights.json'), 'utf8'));
export const families = Object.keys(reservedHeights);

/** The pages docs-styling-shift opens: the tallest examples, and the two a review measured moving the page most before the heights were reserved. */
export const shiftPages = [...new Set([
	...Object.entries(reservedHeights).sort(([, left], [, right]) => right.narrow - left.narrow).slice(0, 4).map(([slug]) => slug),
	'calendar',
	'code-block',
])];

// The sample docs-styling-record records again: the tall, the wrapping (Text at 320px), the short and the two-column families.
export const recordSample = ['text', 'calendar', 'sidebar', 'disclosure-group', 'activity', 'button', 'tag-group', 'separator'];

/** Each toolbar preset of the Blocks toolbar by its key (its pixel width, or `full`, as in the capture file names). */
export const presetKeys = [...toolbarPresets.map(({ width }) => String(width)), 'full'];
/** What docs-blocks-overflow measures, one entry per width: each toolbar preset, and each page width a marketing variant is judged at. */
export const widthChecks = [...presetKeys.map((key) => `preset-${key}`), ...pageWidths.map((width) => `page-${width}`)];
