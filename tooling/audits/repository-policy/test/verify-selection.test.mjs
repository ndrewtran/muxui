import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { discoverTasks, repositoryRoot, trackedFiles } from '../src/ci-jobs.mjs';
import { loadPolicy } from '../src/policy.mjs';
import { isAlwaysRun, selectTasks, taskOwners } from '../src/verify-selection.mjs';
import { discoverWorkspacePackages } from '../src/workspace-packages.mjs';

const names = (tasks) => tasks.map(({ name }) => name).sort();
const modified = (...paths) => paths.map((path) => ({ status: 'M', path }));

// A small workspace in the real shape: schema and tokens sit upstream of React; docs, Storybook, Scale and Figma below it.
const pkg = (name, path, ...deps) => ({ name, path, manifest: { dependencies: Object.fromEntries(deps.map((dep) => [dep, 'workspace:*'])) } });
const fakePackages = [
  pkg('@muxui/docs', 'apps/docs', '@muxui/react'),
  pkg('@muxui/react-storybook', 'apps/react-storybook', '@muxui/react'),
  pkg('@muxui/scale', 'apps/scale', '@muxui/react'),
  pkg('@muxui/react', 'packages/react', '@muxui/schema', '@muxui/tokens'),
  pkg('@muxui/schema', 'packages/schema'),
  pkg('@muxui/tokens', 'packages/tokens', '@muxui/schema'),
  pkg('@muxui/repository-policy', 'tooling/audits/repository-policy', '@muxui/schema'),
  pkg('@muxui/figma', 'tooling/generators/figma', '@muxui/react'),
];
const fakePolicy = {
  globalTaskInputs: ['pnpm-lock.yaml'],
  verifyFullInputs: ['catalog/', 'tests/'],
  affectedPathOwners: { 'AGENTS.md': ['@muxui/repository-policy'], 'tooling/': ['@muxui/repository-policy'] },
  affectedPathConsumers: { 'apps/scale/src/': ['@muxui/docs'] },
};
const fakePublishSet = ['@muxui/schema', '@muxui/react'];

const file = (path, group, cwd, extra = {}) => ({ name: path, path, group, kind: 'file', cwd, needs: [], ...extra });
const command = (name, cwd, extra = {}) => ({ name, group: name, kind: 'command', cwd, needs: [], single: true, ...extra });
const wide = 'packages/react/test/browser/wide.test.mjs';
// Deliberately not sorted by name, so the order kept is the input's.
const fakeTasks = [
  file('tooling/audits/repository-policy/test/policy.test.mjs', 'tooling unit', 'tooling/audits/repository-policy'),
  file('packages/react/test/unit.test.mjs', 'react unit', 'packages/react'),
  file('packages/react/test/slow.test.mjs', 'react unit', 'packages/react', { single: true }),
  file('tooling/generators/figma/test/measure.test.mjs', 'tooling unit', 'tooling/generators/figma', { single: true, exclusive: true }),
  file('tooling/generators/figma/test/alone.test.mjs', 'tooling unit', 'tooling/generators/figma', { exclusive: true }),
  ...['chromium', 'firefox', 'webkit'].flatMap((engine) => ['1/2', '2/2'].map((shard) => ({ ...file(wide, `browser ${engine}`, 'packages/react'), name: `${wide} [${engine}] ${shard}`, engine, shard }))),
  file('packages/react/test/browser/other.test.mjs', 'browser chromium-only', 'packages/react'),
  command('react types', 'packages/react', { covers: ['packages/react/test/types.test.tsx'] }),
  command('docs check', 'apps/docs', { needs: ['docs-dist'], covers: ['apps/docs/test/docs.test.mjs'] }),
  file('apps/scale/test/browser/docs-page.test.mjs', 'browser scale docs', 'apps/scale', { needs: ['docs-dist'] }),
  file('apps/scale/test/browser/builder.test.mjs', 'browser scale', 'apps/scale'),
  file('apps/react-storybook/test/stories.test.mjs', 'storybook', 'apps/react-storybook'),
  command('generation identity', '.'),
  command('tailwind consumer', '.'),
  command('node-26-consumer', '.', { exclusive: true }),
];
const fakeAlways = ['generation identity', 'packages/react/test/unit.test.mjs', 'tooling/audits/repository-policy/test/policy.test.mjs'];

const fake = (changes, options = {}) => selectTasks({ tasks: fakeTasks, changes, packages: fakePackages, policy: fakePolicy, publishSet: fakePublishSet, ...options });
const assertFull = (result, reason) => {
  assert.equal(result.scope, 'full');
  assert.match(result.reason, reason);
  assert.equal(result.tasks.length, fakeTasks.length);
};

test('a full request, no base and no changes each run everything', () => {
  assertFull(fake(modified('AGENTS.md'), { full: true }), /asked for/u);
  assertFull(fake(null), /no base/u);
  assertFull(fake([]), /no changed files/u);
});

test('full-run inputs run everything, at any depth for manifests and TypeScript configs', () => {
  for (const path of ['pnpm-lock.yaml', 'catalog/guides/a.md', 'tests/fixtures/x.mjs', 'apps/docs/package.json', 'packages/react/test/tsconfig.json', 'apps/scale/tsconfig.app.json']) {
    assertFull(fake(modified('AGENTS.md', path)), new RegExp(path.replaceAll('.', '\\.'), 'u'));
  }
  // Only the exact file or a folder prefix counts.
  assert.equal(fake(modified('apps/docs/src/package.json.md')).scope, 'scoped');
});

test('a changed React test file selects its own tasks, every engine and shard, and the always-run set', () => {
  for (const status of ['M', 'A']) {
    const result = fake([{ status, path: wide }]);
    assert.equal(result.scope, 'scoped');
    assert.deepEqual(names(result.tasks), [...fakeAlways, ...fakeTasks.filter((task) => task.path === wide).map(({ name }) => name)].sort());
    assert.equal(result.why.get(`${wide} [webkit] 2/2`), 'its React test file changed');
  }
  // A file a command covers selects that command.
  assert.deepEqual(names(fake(modified('packages/react/test/types.test.tsx')).tasks), [...fakeAlways, 'react types'].sort());
});

test('a deleted React test file runs everything, whether or not a task still names it', () => {
  assertFull(fake([{ status: 'D', path: wide }]), /deleted or retyped: .*wide\.test\.mjs/u);
  assertFull(fake([{ status: 'D', path: 'packages/react/test/browser/gone.test.mjs' }]), /@muxui\/react or upstream of it/u);
});

test('a React test file that is no task (a fixture, the harness, support) runs everything through React', () => {
  for (const path of ['packages/react/test/fixtures/x.json', 'packages/react/test/browser/harness.mjs', 'packages/react/test/support/x.mjs']) {
    assertFull(fake(modified(path)), /@muxui\/react or upstream of it/u);
  }
});

test('an unmapped path, and packages upstream of React, run everything', () => {
  assertFull(fake(modified('nowhere/file.txt')), /MUXUI_AFFECTED_PATH_UNMAPPED: nowhere\/file\.txt/u);
  assertFull(fake(modified('packages/schema/src/a.mjs')), /@muxui\/react or upstream of it/u);
  assertFull(fake(modified('packages/tokens/src/a.mjs')), /@muxui\/react or upstream of it/u);
});

test('a package change selects its own tasks; docs adds its check and the docs build readers', () => {
  const figma = fake(modified('tooling/generators/figma/src/a.mjs'));
  assert.deepEqual(names(figma.tasks), [...fakeAlways, 'tooling/generators/figma/test/alone.test.mjs', 'tooling/generators/figma/test/measure.test.mjs'].sort());
  assert.match(figma.reason, /@muxui\/figma/u);

  const docs = fake(modified('apps/docs/src/page.astro'));
  assert.deepEqual(names(docs.tasks), [...fakeAlways, 'apps/scale/test/browser/docs-page.test.mjs', 'docs check'].sort());
  assert.equal(docs.why.get('apps/scale/test/browser/docs-page.test.mjs'), 'reads the docs build');

  // A declared consumer path: Scale's source is embedded by the docs.
  assert.deepEqual(names(fake(modified('apps/scale/src/App.jsx')).tasks), [...fakeAlways, 'apps/scale/test/browser/builder.test.mjs', 'apps/scale/test/browser/docs-page.test.mjs', 'docs check'].sort());
});

test('single and exclusive unit tasks stay out of the always-run set', () => {
  const result = fake(modified('AGENTS.md'));
  assert.equal(result.scope, 'scoped');
  assert.deepEqual(names(result.tasks), fakeAlways);
  assert.ok(!isAlwaysRun(fakeTasks.find(({ name }) => name.endsWith('slow.test.mjs'))));
  assert.ok(!isAlwaysRun(fakeTasks.find(({ name }) => name.endsWith('alone.test.mjs'))));
});

test('the result keeps input order and identity, and why covers exactly the returned tasks', () => {
  for (const result of [fake(modified('apps/docs/a.mjs', wide)), fake(null)]) {
    assert.deepEqual(result.tasks, fakeTasks.filter((task) => result.tasks.includes(task)));
    assert.ok(result.tasks.every((task) => fakeTasks.includes(task)));
    assert.deepEqual([...result.why.keys()].sort(), names(result.tasks));
  }
});

test('an empty selection is an error, and a task with no owner runs everything', () => {
  const only = [file('apps/docs/test/browser.test.mjs', 'browser chromium-only', 'apps/docs')];
  assert.throws(() => selectTasks({ tasks: only, changes: modified('AGENTS.md'), packages: fakePackages, policy: fakePolicy, publishSet: [] }), /VERIFY_SELECTION_EMPTY/u);
  const orphan = command('mystery', '.');
  const result = selectTasks({ tasks: [...fakeTasks, orphan], changes: modified('AGENTS.md'), packages: fakePackages, policy: fakePolicy, publishSet: fakePublishSet });
  assert.equal(result.scope, 'full');
  assert.match(result.reason, /no owner package: mystery/u);
});

// The real repository: structural checks that hold as test files come and go.
const tasks = discoverTasks();
const packages = await discoverWorkspacePackages(repositoryRoot);
const policy = await loadPolicy(repositoryRoot);
const publishSet = JSON.parse(readFileSync(new URL('../publish-set.json', import.meta.url), 'utf8')).packages.map(({ name }) => name);
const tracked = trackedFiles();
const real = (changes) => selectTasks({ tasks, changes, packages, policy, publishSet });
const always = tasks.filter((task) => isAlwaysRun(task) || task.name === 'generation identity');
const expect = (predicate) => names(tasks.filter((task) => always.includes(task) || predicate(task)));
const readsDocs = (task) => task.cwd === 'apps/docs' || task.needs.includes('docs-dist');

test('real: a repository note runs only the always-run set', () => {
  const result = real(modified('AGENTS.md'));
  assert.equal(result.scope, 'scoped');
  assert.deepEqual(names(result.tasks), names(always));
  assert.ok(always.length < tasks.length);
});

test('real: a docs file adds the docs check and every docs build reader', () => {
  const result = real(modified('apps/docs/src/lib/preview-heights.json'));
  assert.equal(result.scope, 'scoped');
  assert.deepEqual(names(result.tasks), expect(readsDocs));
  const scaleDocs = tasks.filter(({ group }) => group === 'browser scale docs');
  assert.ok(scaleDocs.length > 0 && scaleDocs.every((task) => result.tasks.includes(task)));
  assert.ok(result.tasks.some(({ name }) => name === 'docs check'));
  assert.ok(result.tasks.some(({ name }) => name === 'apps/scale/test/shard.test.mjs'));
});

test('real: a Figma generator file adds its own dear tasks', () => {
  const result = real(modified('tooling/generators/figma/src/measure.mjs'));
  assert.deepEqual(names(result.tasks), expect((task) => task.cwd === 'tooling/generators/figma'));
  assert.ok(result.tasks.some((task) => task.cwd === 'tooling/generators/figma' && task.exclusive && !always.includes(task)));
});

test('real: a Storybook source file adds every Storybook task', () => {
  const path = tracked.find((item) => item.startsWith('apps/react-storybook/src/'));
  const result = real(modified(path));
  assert.deepEqual(names(result.tasks), expect((task) => task.cwd === 'apps/react-storybook'));
  assert.ok(result.tasks.some(({ group }) => group.startsWith('storybook')));
});

test('real: declared consumer paths add their consumers', () => {
  assert.deepEqual(names(real(modified('apps/scale/src/App.jsx')).tasks), expect((task) => task.cwd === 'apps/scale' || readsDocs(task)));
  assert.deepEqual(names(real(modified('apps/guide-links.mjs')).tasks), expect((task) => task.cwd === 'apps/react-storybook' || readsDocs(task)));
});

test('real: React source and styles run everything', () => {
  for (const path of ['packages/react/src/supplemental/badge.ts', 'packages/react/src/styles/overlays.css']) {
    assert.ok(tracked.includes(path), path);
    const result = real(modified(path));
    assert.equal(result.scope, 'full');
    assert.equal(result.tasks.length, tasks.length);
  }
});

test('real: a React browser test file alone adds only its own tasks', () => {
  const { path } = tasks.find((task) => task.engine === 'webkit' && task.path.startsWith('packages/react/test/browser/'));
  const result = real(modified(path));
  assert.equal(result.scope, 'scoped');
  const own = tasks.filter((task) => task.path === path);
  assert.deepEqual(new Set(own.map(({ engine }) => engine)), new Set(['chromium', 'firefox', 'webkit']));
  assert.deepEqual(names(result.tasks), expect((task) => own.includes(task)));
});

test('real: every task outside the always-run set has an owner, and the Node 26 consumer is owned by the publish set', () => {
  assert.deepEqual(tasks.filter((task) => !always.includes(task) && taskOwners(task, packages, publishSet).length === 0).map(({ name }) => name), []);
  assert.deepEqual(taskOwners(tasks.find(({ name }) => name === 'node-26-consumer'), packages, publishSet).sort(), [...publishSet].sort());
});

test('real: the change that broke a pattern test runs everything; its test-only fix runs that test', () => {
  const pattern = 'packages/react/test/browser/pattern-workspace-navigation.test.mjs';
  const patternTasks = tasks.filter((task) => task.path === pattern);
  assert.ok(patternTasks.length > 0);
  // #537
  const broke = real(modified('catalog/guides/sidebar-usage.md', 'packages/catalog/test/derived-api-prose.test.mjs', 'packages/react/src/supplemental/sidebar.ts', 'packages/react/src/supplemental/styles.css', 'packages/react/test/browser/sidebar-rows.test.mjs', 'packages/react/test/browser/sidebar.test.mjs'));
  assert.equal(broke.scope, 'full');
  assert.ok(patternTasks.every((task) => broke.tasks.includes(task)));
  // Without the catalog paths, the React source alone still runs everything.
  const source = real(modified('packages/react/src/supplemental/sidebar.ts', 'packages/react/src/supplemental/styles.css'));
  assert.equal(source.scope, 'full');
  assert.match(source.reason, /@muxui\/react or upstream of it/u);
  // #543
  const fix = real(modified(pattern));
  assert.equal(fix.scope, 'scoped');
  assert.deepEqual(names(fix.tasks), expect((task) => patternTasks.includes(task)));
});

test('real: a tracked path under each full-run input runs everything', () => {
  // Listed here, not read from the policy, so dropping an entry there fails.
  for (const entry of ['.github/', '.gitignore', '.gitattributes', 'LICENSE', 'catalog/', 'packages/catalog/', 'packages/tooling/', 'tests/', 'tooling/audits/repository-policy/']) {
    const path = tracked.find((item) => (entry.endsWith('/') ? item.startsWith(entry) : item === entry));
    assert.ok(path, entry);
    const result = real(modified(path));
    assert.equal(result.scope, 'full', path);
    assert.match(result.reason, /^full-run inputs changed/u, path);
  }
});

test('real: every tracked path runs everything or has an owner, so a new folder cannot be skipped silently', () => {
  const unmapped = tracked.filter((path) => /MUXUI_AFFECTED_PATH/u.test(real(modified(path)).reason));
  assert.deepEqual(unmapped, []);
});
