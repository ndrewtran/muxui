import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { auditedFamilies } from './helpers/storybook-audit.mjs';
import { declaredShards, shardOf, shardedTests, testShard } from './helpers/test-shard.mjs';

const familyAudit = resolve(import.meta.dirname, 'storybook-a11y.test.mjs');

test('the family audit shards cover every family exactly once, and none is empty', () => {
  const total = declaredShards(familyAudit);
  assert.equal(total, 20, 'storybook-a11y.test.mjs declares its shard count in its first lines');
  assert.ok(auditedFamilies.length >= total, 'the manifest has a family for every shard');
  const shards = Array.from({ length: total }, (_, position) => shardOf(auditedFamilies, testShard({ MUXUI_TEST_SHARD: `${position + 1}/${total}` })));
  shards.forEach((families, position) => assert.ok(families.length > 0, `shard ${position + 1}/${total} audits at least one family`));
  const audited = shards.flat();
  assert.deepEqual(audited.toSorted(), auditedFamilies.toSorted(), 'together the shards audit exactly the manifest families');
  assert.equal(new Set(audited).size, audited.length, 'no family is audited by two shards');
  assert.deepEqual(shardOf(auditedFamilies, testShard({})), auditedFamilies.toSorted(), 'without a shard every family is audited');
});

test('a shard that is not i/n with 1 <= i <= n fails by name', () => {
  for (const value of ['0/20', '21/20', '1/0', '1', 'a/b', '1/20/3']) {
    assert.throws(() => testShard({ MUXUI_TEST_SHARD: value }), /MUXUI_TEST_SHARD_INVALID/u, value);
  }
});

test('a file that shards its own tests registers each of them in exactly one shard, in declaration order', () => {
  const titles = ['b', 'a', 'd', 'c', 'a', 'e'];
  const run = (shard) => {
    const registered = [];
    const { test: declare, registerShard } = shardedTests((title, body) => registered.push([title, body]), shard);
    titles.forEach((title, position) => declare(title, position));
    registerShard();
    return registered;
  };
  const shards = [1, 2, 3].map((index) => run({ index, total: 3 }));
  shards.forEach((registered) => assert.ok(registered.length > 0));
  shards.forEach((registered) => assert.deepEqual(registered.map(([, position]) => position), registered.map(([, position]) => position).toSorted((a, b) => a - b)));
  assert.deepEqual(shards.flat().map(([, position]) => position).toSorted((a, b) => a - b), titles.map((_, position) => position));
  assert.deepEqual(run(null).map(([title]) => title), titles, 'without a shard every test registers as declared');
});
