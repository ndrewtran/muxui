// The `// ci-shards: n` partition of the Scale docs proofs (test/browser/shard.mjs). For each sharded file it reads the file's own header and
// proves that every shard of the list registered for it here (from test/browser/docs-lists.mjs) checks something, and that the shards
// together hold every item exactly once, so a sharded file covers what it covers unsharded. It proves the partition, not the proofs: a file's thresholds and what
// it does with each item are its own. Every value is passed explicitly, so this passes whatever MUXUI_TEST_SHARD holds.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { families, recordSample, shiftPages, widthChecks } from './browser/docs-lists.mjs';
import { declaredShards, parseShard, shard } from './browser/shard.mjs';

const browserTests = resolve(import.meta.dirname, 'browser');
/** The list each sharded file walks. */
const walked = {
	'docs-blocks-overflow.test.mjs': widthChecks,
	'docs-styling-contrast.test.mjs': families,
	'docs-styling-heights.test.mjs': families,
	'docs-styling-intrinsic.test.mjs': families,
	'docs-styling-record.test.mjs': recordSample,
	'docs-styling-shift.test.mjs': shiftPages,
};

/** Every shard of `items` over `count` shards, in shard order. */
const shardsOf = (file, items, count) => Array.from({ length: count }, (_, index) => shard(file, items, `${index + 1}/${count}`));

test('without MUXUI_TEST_SHARD a file runs every item; a malformed shard is an error', () => {
	const file = resolve(browserTests, 'docs-styling-contrast.test.mjs');
	assert.equal(parseShard(undefined), null);
	assert.equal(parseShard(''), null);
	assert.deepEqual(shard(file, ['b', 'c', 'a'], ''), ['a', 'b', 'c']);
	assert.deepEqual(parseShard('2/3'), { index: 2, count: 3 });
	for (const value of ['0/3', '4/3', '1/0', '1', '1/3/4', 'a/b', ' 1/3']) assert.throws(() => parseShard(value), /MUXUI_TEST_SHARD must be i\/n/u, value);
});

test('a shard total other than the file\'s own // ci-shards, or a share left empty, fails naming the file', () => {
	const file = resolve(browserTests, 'docs-styling-contrast.test.mjs');
	const declared = declaredShards(file);
	assert.throws(() => shard(file, families, `1/${declared + 1}`), new RegExp(`MUXUI_TEST_SHARD is 1/${declared + 1}, but docs-styling-contrast\\.test\\.mjs declares // ci-shards: ${declared}`, 'u'));
	assert.throws(() => shard(resolve(browserTests, 'docs-blocks.test.mjs'), ['a'], '1/1'), /docs-blocks\.test\.mjs declares no \/\/ ci-shards/u);
	assert.throws(() => shard(file, ['a', 'b'], `${declared}/${declared}`), /leaves docs-styling-contrast\.test\.mjs nothing to check of its 2 items/u);
});

test('every sharded file declares its shards, and each shard of its own list checks something', () => {
	const sharded = readdirSync(browserTests).filter((name) => name.endsWith('.test.mjs') && declaredShards(resolve(browserTests, name)) !== null).sort();
	assert.deepEqual(sharded, Object.keys(walked).sort(), 'every file with // ci-shards has its list here, and every list here has a file that declares it');
	for (const [name, items] of Object.entries(walked)) {
		const file = resolve(browserTests, name);
		const count = declaredShards(file);
		assert.ok(items.length > 0, `${name} walks a list`);
		const shards = shardsOf(file, items, count);
		assert.ok(shards.every((part) => part.length > 0), `every one of the ${count} shards of ${name} checks something: ${shards.map((part) => part.length)}`);
		const all = shards.flat();
		assert.equal(new Set(all).size, all.length, `no shard of ${name} repeats another's item`);
		assert.deepEqual(all.sort(), shard(file, items, ''), `the ${count} shards of ${name} hold every item`);
	}
});

test('the shards of a list hold every item exactly once and differ in size by at most one', () => {
	const items = Array.from({ length: 23 }, (_, index) => `item-${String(index).padStart(2, '0')}`).reverse();
	// The count is checked against a file's header, so each count gets a file of its own that declares it.
	const directory = mkdtempSync(join(tmpdir(), 'muxui-scale-shard-'));
	try {
		for (let count = 1; count <= 8; count += 1) {
			const file = join(directory, `${count}.test.mjs`);
			writeFileSync(file, `// ci-shards: ${count}\n`);
			const shards = shardsOf(file, items, count);
			assert.deepEqual(shards.flat().sort(), [...items].sort(), `${count} shards hold every item once`);
			const sizes = shards.map((part) => part.length);
			assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count} shards are even: ${sizes}`);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
