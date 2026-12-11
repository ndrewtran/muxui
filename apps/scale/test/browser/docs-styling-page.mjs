// What the Styling proofs of the built docs share (docs-styling*.test.mjs): the sample of pages, the site they open, and how they read the
// computed-change table.
import { withSite as withDocsSite } from './docs-site.mjs';

// One page for each risk the section has: a plain component, a shared field, a portal, a provider with no element, a textless root, the long
// collapsed groups and the long principal group.
export const sample = ['button', 'text-field', 'date-picker', 'alert-dialog', 'separator', 'code-block', 'data-diff', 'text', 'tag-group'];
export const withSite = (run, options) => withDocsSite('components/button/index.html', run, options);
// How long a page may take to measure its computed table, and to render both previews: these run three files at a time beside the other docs
// files on a shared runner, so the waits are two to three times what an idle machine needs. Every wait also has a deadline (deadlines.mjs)
// that names the family and the step.
export const measuredWithin = 30_000;
export const renderedWithin = 60_000;
/** The deadline of a wait that has a timeout of its own: long enough for that timeout's own error to come first. */
export const after = (timeout) => timeout + 15_000;

/** The rows of the computed-change table: the declaration each prints, and the text of the cells a reader sees (a hidden cell is not one). */
export const computedRows = (page) => page.evaluate(() => [...document.querySelectorAll('#styling [data-styling-table="computed"] tbody > tr')].map((row) => ({
	property: row.dataset.stepProperty,
	target: row.dataset.stepTarget,
	scope: row.dataset.stepScope,
	kind: row.dataset.stepKind,
	text: row.dataset.stepText,
	declaration: row.querySelectorAll('th code')[1].textContent,
	cells: [...row.querySelectorAll('td')].filter((cell) => !cell.hidden).map((cell) => cell.textContent),
})));

/** What a recipe declaration (`--role: #7e62c9`, `letter-spacing: 0.04em`) computes to, where a browser reports it as the same value or as rgb(); null where it does not. */
export function computedOf(declaration) {
	const value = declaration.slice(declaration.indexOf(':') + 1).trim();
	const hex = /^#([0-9a-f]{6})$/iu.exec(value)?.[1];
	if (hex !== undefined) return `rgb(${[0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`;
	return /^\d+(\.\d+)?px$/u.test(value) ? value : null;
}
