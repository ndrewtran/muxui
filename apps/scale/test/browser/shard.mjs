// The `// ci-shards: n` contract: the CI runner runs a file that declares it as n tasks, each with MUXUI_TEST_SHARD=i/n (i from 1), and
// the file partitions its own sorted list with `shard`. Without the variable the file runs every item, as `pnpm check` does.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/** MUXUI_TEST_SHARD as this process has it. The helpers take the value as an argument, so a test can pass its own. */
export const shardVariable = process.env.MUXUI_TEST_SHARD;

/** Reads `i/n` (1 <= i <= n), or null when `value` is unset or empty. */
export function parseShard(value) {
	if (value === undefined || value === '') return null;
	const match = /^(\d+)\/(\d+)$/u.exec(value);
	const index = Number(match?.[1]);
	const count = Number(match?.[2]);
	if (match === null || count < 1 || index < 1 || index > count) throw new Error(`MUXUI_TEST_SHARD must be i/n with 1 <= i <= n, not "${value}".`);
	return { index, count };
}

/** The shard count `file` declares with `// ci-shards: n` in its first lines, or null. */
export function declaredShards(file) {
	const match = /^\/\/ ci-shards: (\d+)$/mu.exec(readFileSync(file, 'utf8').split('\n', 5).join('\n'));
	return match === null ? null : Number(match[1]);
}

/**
 * The items of shard i/n of `file` (the test file's own path): every n-th item of the sorted list, starting at the i-th, so that the shards are
 * disjoint, together hold every item once, and differ in size by at most one. All of them when `value` is unset. A shard must check something:
 * n other than the file's own `// ci-shards` count, or a share left empty, is an error that names the file.
 */
export function shard(file, items, value) {
	const sorted = [...items].sort();
	const selected = parseShard(value);
	if (selected === null) return sorted;
	const declared = declaredShards(file);
	if (selected.count !== declared) throw new Error(`MUXUI_TEST_SHARD is ${value}, but ${basename(file)} declares ${declared === null ? 'no // ci-shards' : `// ci-shards: ${declared}`}.`);
	const share = sorted.filter((_, position) => position % selected.count === selected.index - 1);
	if (share.length === 0) throw new Error(`MUXUI_TEST_SHARD=${value} leaves ${basename(file)} nothing to check of its ${sorted.length} items.`);
	return share;
}

/** A sharded file's limit for its whole test: `whole` unsharded, as before the split, and 120s for one shard. */
export const shardLimit = (whole, value = shardVariable) => (parseShard(value) === null ? whole : 120_000);
