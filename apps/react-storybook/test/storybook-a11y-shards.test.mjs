import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { auditedFamilies } from './helpers/storybook-audit.mjs';
import { assertShareNotEmpty, declaredShards, fileShard, shardOf, shardedTests, testShard } from './helpers/test-shard.mjs';
import { lateCaseNames, typedReferenceFamilies } from './helpers/typed-reference-session.mjs';

const testDirectory = import.meta.dirname;
const familyAudit = resolve(testDirectory, 'storybook-a11y.test.mjs');

/** The titles of a file's top-level tests, read from its source, since importing it would register them here. */
function topLevelTitles(file) {
  const source = readFileSync(file, 'utf8');
  const titles = [...source.matchAll(/^test\(\s*'((?:\\.|[^'\\])*)'/gmu)].map(([, title]) => title);
  assert.equal(titles.length, source.match(/^test\(/gmu)?.length ?? 0, `${file}: every top-level test has a quoted title`);
  return titles;
}

/** The shares `total` shards of `file` take of `list`, through the same code the file runs. */
function shares(file, list, total, sharded) {
  return Array.from({ length: total }, (_, position) => {
    const shard = fileShard(file, { MUXUI_TEST_SHARD: `${position + 1}/${total}` });
    if (!sharded) return shardOf(list, shard);
    const registered = [];
    const { test: declare, registerShard } = shardedTests((title) => registered.push(title), shard);
    list.forEach((title) => declare(title));
    registerShard();
    return registered;
  });
}

// Every file that declares `// ci-shards: n`, with the real list its shards deal out.
const shardedFiles = {
  'storybook-a11y.test.mjs': { list: auditedFamilies },
  'storybook-typed-reference-a11y.test.mjs': { list: typedReferenceFamilies },
  'storybook-typed-reference-late.test.mjs': { list: lateCaseNames },
  'storybook.test.mjs': { list: topLevelTitles(resolve(testDirectory, 'storybook.test.mjs')), sharded: true },
};

test('every sharded file\'s shards each check something and together check every item once', () => {
  const declaring = readdirSync(testDirectory).filter((name) => name.endsWith('.test.mjs') && declaredShards(resolve(testDirectory, name)) !== null);
  assert.deepEqual(declaring.toSorted(), Object.keys(shardedFiles).toSorted(), 'each file that declares ci-shards has its list here');
  assert.equal(declaredShards(familyAudit), 20, 'the family audit declares 20 shards');
  assert.equal(declaredShards(resolve(testDirectory, 'storybook.test.mjs')), 4, 'storybook.test.mjs declares 4 shards');
  for (const [name, { list, sharded }] of Object.entries(shardedFiles)) {
    const file = resolve(testDirectory, name);
    const total = declaredShards(file);
    assert.ok(list.length >= total, `${name}: the list has an item for each of its ${total} shards`);
    const all = shares(file, list, total, sharded);
    all.forEach((share, position) => assert.ok(share.length > 0, `${name}: shard ${position + 1}/${total} checks at least one item`));
    assert.deepEqual(all.flat().toSorted(), list.toSorted(), `${name}: together the shards check exactly the list`);
    assert.equal(new Set(all.flat()).size, all.flat().length, `${name}: no item is in two shards`);
  }
  assert.deepEqual(shardOf(auditedFamilies, testShard({})), auditedFamilies.toSorted(), 'without a shard every family is audited');
});

// The test above deals each list through the helper itself, so it passes even when a file never calls it: such a file runs its whole
// list in every shard, and storybook.test.mjs without its final registerShard() registers nothing in any shard and passes.
test('every sharded file takes its own shard, and storybook.test.mjs registers its share last', () => {
  for (const name of Object.keys(shardedFiles)) {
    // Comment lines dropped, so a call that is commented out does not count.
    const code = readFileSync(resolve(testDirectory, name), 'utf8').split('\n').filter((line) => !/^\s*\/\//u.test(line)).join('\n');
    assert.match(code, /\bfileShard\(import\.meta\.filename\)/u, `${name} calls fileShard(import.meta.filename)`);
  }
  const storybook = readFileSync(resolve(testDirectory, 'storybook.test.mjs'), 'utf8').trimEnd();
  assert.ok(storybook.endsWith('\nregisterShard();'), 'the last statement of storybook.test.mjs is registerShard();');
});

test('a shard that is not i/n with 1 <= i <= n fails by name', () => {
  for (const value of ['0/20', '21/20', '1/0', '1', 'a/b', '1/20/3']) {
    assert.throws(() => testShard({ MUXUI_TEST_SHARD: value }), /MUXUI_TEST_SHARD_INVALID/u, value);
  }
});

test('a shard total other than the file\'s own ci-shards fails by name, and an empty share fails', () => {
  assert.deepEqual(fileShard(familyAudit, { MUXUI_TEST_SHARD: '3/20' }), { index: 3, total: 20 });
  assert.equal(fileShard(familyAudit, {}), null);
  for (const value of ['1/19', '95/100', '1/1']) {
    assert.throws(() => fileShard(familyAudit, { MUXUI_TEST_SHARD: value }), /MUXUI_TEST_SHARD_MISMATCH: storybook-a11y\.test\.mjs declares ci-shards: 20/u, value);
  }
  const unsharded = resolve(testDirectory, 'storybook-typed-reference-fragments.test.mjs');
  assert.throws(() => fileShard(unsharded, { MUXUI_TEST_SHARD: '1/1' }), /MUXUI_TEST_SHARD_MISMATCH: .* declares ci-shards: none/u);
  assert.throws(() => assertShareNotEmpty([], { index: 2, total: 3 }, 'family'), /MUXUI_TEST_SHARD_EMPTY: shard 2\/3 has no family/u);
  assert.doesNotThrow(() => assertShareNotEmpty([], null, 'family'));
  const { registerShard } = shardedTests(() => {}, { index: 1, total: 4 });
  assert.throws(() => registerShard(), /MUXUI_TEST_SHARD_EMPTY/u, 'a sharded file with no tests fails');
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
