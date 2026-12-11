// The `// ci-shards: n` contract: the CI runner runs a file that declares it as n tasks, each with MUXUI_TEST_SHARD=i/n (i from 1), and
// the file partitions its own sorted list with `shard`. Without the variable the file runs every item, as `pnpm check` does.

/** Reads `i/n` (1 <= i <= n), or null when `value` is unset or empty. */
export function parseShard(value = process.env.MUXUI_TEST_SHARD) {
	if (value === undefined || value === '') return null;
	const match = /^(\d+)\/(\d+)$/u.exec(value);
	const index = Number(match?.[1]);
	const count = Number(match?.[2]);
	if (match === null || count < 1 || index < 1 || index > count) throw new Error(`MUXUI_TEST_SHARD must be i/n with 1 <= i <= n, not "${value}".`);
	return { index, count };
}

/**
 * The items of shard i/n: every n-th item of the sorted list, starting at the i-th, so that the shards are disjoint, together hold every
 * item once, and differ in size by at most one. All of them without the variable.
 */
export function shard(items, value = process.env.MUXUI_TEST_SHARD) {
	const sorted = [...items].sort();
	const selected = parseShard(value);
	return selected === null ? sorted : sorted.filter((_, position) => position % selected.count === selected.index - 1);
}
