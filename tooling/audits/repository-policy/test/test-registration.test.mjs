import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { discoverTasks, repositoryRoot } from '../src/ci-jobs.mjs';
import { lateAwaits, lateAwaitsInFile } from '../src/test-registration.mjs';

const lines = (...code) => code.join('\n');

test('a module-scope await after the first test registration is late, under any local name for node:test', () => {
  assert.deepEqual(lateAwaits(lines("import test from 'node:test';", "test('a', () => {});", 'const x = await read();', "test('b', () => {});")), ['3:11']);
  assert.deepEqual(lateAwaits(lines("import nodeTest, { describe as group } from 'node:test';", "group('a', () => {});", 'await read();')), ['3:1']);
  // An awaited test in a top-level loop registers the next one only after it ends.
  assert.deepEqual(lateAwaits(lines("import { it } from 'node:test';", "for (const name of ['a', 'b']) await it(name, () => {});")), ['2:32']);
  assert.deepEqual(lateAwaits(lines("import test from 'node:test';", "test('a', () => {});", 'for await (const line of lines()) {}')), ['3:1']);
});

test('awaits before the first registration, or inside a test, a hook or a function, are not late', () => {
  assert.deepEqual(lateAwaits(lines(
    "import test, { before, mock } from 'node:test';",
    'const x = await read();',
    'before(async () => { await read(); });',
    'mock.fn();',
    "test('a', async (t) => { await read(); await t.test('b', () => {}); });",
    'const later = async () => { await read(); };',
  )), []);
});

test('a local or imported helper that registers a test counts as a registration; a collector that is not node:test does not', () => {
  assert.deepEqual(lateAwaits(lines(
    "import test from 'node:test';",
    'const check = (name) => test(name, () => {});',
    "check('a');",
    'await read();',
  )), ['4:1']);
  const helper = "import test from 'node:test';\nexport const agree = () => test('a', () => {});";
  assert.deepEqual(lateAwaits(lines("import { agree } from './helper.mjs';", 'agree();', 'await read();'), (specifier) => (specifier === './helper.mjs' ? helper : undefined)), ['3:1']);
  // A module that imports only hooks registers no test.
  assert.deepEqual(lateAwaits(lines("import { data } from './fixture.mjs';", 'data();', 'await read();'), () => "import { after } from 'node:test';"), []);
  // A sharding collector (`test` from a helper) registers its tests at the end, after every await.
  assert.deepEqual(lateAwaits(lines(
    "import nodeTest from 'node:test';",
    "import { shardedTests } from './test-shard.mjs';",
    'const { test, registerShard } = shardedTests(nodeTest);',
    "test('a', () => {});",
    'await read();',
    'registerShard();',
  )), []);
});

// The runner's `--test-force-exit` drops a test registered after a module-scope await once the earlier tests end.
test('every test file the runner starts registers its tests after its last module-scope await', () => {
  const files = [...new Set(discoverTasks().filter(({ kind }) => kind === 'file').map(({ path }) => path))];
  assert.ok(files.length > 100, `${files.length} test files`);
  const late = files.flatMap((path) => lateAwaitsInFile(resolve(repositoryRoot, path)).map((at) => `${path}:${at}`));
  assert.deepEqual(late, [], 'move each module-scope await above the file\'s first test, or into a test or a before() hook');
});
