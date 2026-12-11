// The `// ci-shards: n` partition of the Scale docs proofs (test/browser/shard.mjs): the shards of a list hold every item exactly once, so a
// sharded file covers what it covers unsharded. The contrast walk is a protected accessibility check, so its own partition is proven here too.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { parseShard, shard } from './browser/shard.mjs';

const families = Object.keys(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../docs/src/lib/preview-heights.json'), 'utf8')));

/** Every shard of `items` over `count` shards, in shard order. */
const shardsOf = (items, count) => Array.from({ length: count }, (_, index) => shard(items, `${index + 1}/${count}`));

test('without MUXUI_TEST_SHARD a file runs every item; a malformed shard is an error', () => {
	assert.equal(parseShard(undefined), null);
	assert.equal(parseShard(''), null);
	assert.deepEqual(shard(['b', 'c', 'a'], undefined), ['a', 'b', 'c']);
	assert.deepEqual(parseShard('2/3'), { index: 2, count: 3 });
	for (const value of ['0/3', '4/3', '1/0', '1', '1/3/4', 'a/b', ' 1/3']) assert.throws(() => parseShard(value), /MUXUI_TEST_SHARD must be i\/n/u, value);
});

test('the shards of a list hold every item exactly once and differ in size by at most one', () => {
	const items = Array.from({ length: 23 }, (_, index) => `item-${String(index).padStart(2, '0')}`).reverse();
	for (let count = 1; count <= 8; count += 1) {
		const shards = shardsOf(items, count);
		assert.deepEqual(shards.flat().sort(), [...items].sort(), `${count} shards hold every item once`);
		const sizes = shards.map((part) => part.length);
		assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count} shards are even: ${sizes}`);
	}
});

test('the quarters of the contrast walk check exactly the family and scheme pairs the whole walk checks', () => {
	assert.ok(families.length > 0, 'the docs record preview heights');
	const pairs = (slugs) => slugs.flatMap((slug) => ['light', 'dark'].map((scheme) => `${slug} ${scheme}`));
	const quarters = shardsOf(families, 4);
	assert.ok(quarters.every((quarter) => quarter.length > 0), 'every quarter walks some families');
	const walked = quarters.flatMap(pairs);
	assert.equal(new Set(walked).size, walked.length, 'no pair is walked twice');
	assert.deepEqual(walked.sort(), pairs(shard(families, undefined)).sort());
});
