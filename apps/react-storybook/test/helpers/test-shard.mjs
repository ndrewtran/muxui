import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/**
 * The shard this process runs, from `MUXUI_TEST_SHARD=i/n` (i from 1), or null when the variable is unset and the file runs
 * everything. A file that carries `// ci-shards: n` in its first lines is run as n tasks, one per shard.
 */
export function testShard(environment = process.env) {
  const raw = environment.MUXUI_TEST_SHARD;
  if (raw === undefined || raw === '') return null;
  const match = /^(\d+)\/(\d+)$/u.exec(raw);
  const [index, total] = match ? [Number(match[1]), Number(match[2])] : [];
  if (!match || total < 1 || index < 1 || index > total) {
    throw new Error(`MUXUI_TEST_SHARD_INVALID: expected i/n with 1 <= i <= n, got ${raw}`);
  }
  return { index, total };
}

/**
 * The shard `file` runs. Its total must be the `// ci-shards: n` the file declares: any other n deals the list differently,
 * so the shards a runner starts would not cover it, or one would check nothing.
 */
export function fileShard(file, environment = process.env) {
  const shard = testShard(environment);
  if (!shard) return null;
  const declared = declaredShards(file);
  if (shard.total !== declared) {
    throw new Error(`MUXUI_TEST_SHARD_MISMATCH: ${basename(file)} declares ci-shards: ${declared ?? 'none'}, got MUXUI_TEST_SHARD=${environment.MUXUI_TEST_SHARD}`);
  }
  return shard;
}

/** Fails when a shard has nothing to check, so it never passes empty. A file whose selection explains an empty share skips first. */
export function assertShareNotEmpty(share, shard, what) {
  if (shard && share.length === 0) {
    throw new Error(`MUXUI_TEST_SHARD_EMPTY: shard ${shard.index}/${shard.total} has no ${what} to check`);
  }
}

/** The items of `list` that `shard` runs: every nth item of the sorted list, starting at the shard's own index. All of it without a shard. */
export function shardOf(list, shard) {
  const sorted = [...list].sort();
  if (!shard) return sorted;
  return sorted.filter((_, position) => position % shard.total === shard.index - 1);
}

/** The shard count a test file declares with `// ci-shards: n` in its first lines, or null. */
export function declaredShards(file) {
  const head = readFileSync(file, 'utf8').split('\n', 5).join('\n');
  const match = /^\/\/ ci-shards: (\d+)$/mu.exec(head);
  return match ? Number(match[1]) : null;
}

/**
 * A `test` for a file that shards its own tests, given that file's `fileShard()`. With a shard it only collects the file's
 * tests, and `registerShard()`, called once after the last of them, registers this shard's share of the tests sorted by title,
 * in the order the file declares them. The shards together run each test exactly once. Without a shard `test` is node's own
 * and `registerShard()` does nothing.
 */
export function shardedTests(test, shard) {
  if (!shard) return { test, registerShard() {} };
  const declared = [];
  let registered = false;
  return {
    test(...args) {
      if (registered) throw new Error('MUXUI_TEST_SHARD_LATE_TEST: declare every test before registerShard()');
      declared.push(args);
    },
    registerShard() {
      registered = true;
      const titles = shardOf(declared.map(([title], position) => `${title}\u0000${String(position).padStart(6, '0')}`), shard);
      assertShareNotEmpty(titles, shard, 'test');
      const chosen = new Set(titles.map((key) => Number(key.split('\u0000')[1])));
      declared.forEach((args, position) => {
        if (chosen.has(position)) test(...args);
      });
    },
  };
}
