import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { discoverTasks, repositoryRoot, trackedFiles } from '../src/ci-jobs.mjs';
import { loadPolicy } from '../src/policy.mjs';
import { everyEngineReason, isAlwaysRun, isChromiumOnly, leftToCi, selectTasks, taskOwners } from '../src/verify-selection.mjs';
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
  globalTaskInputs: ['.node-version', 'package.json', 'pnpm-lock.yaml'],
  verifyEveryEngineInputs: ['packages/react/test/browser/harness.mjs', 'tooling/audits/repository-policy/src/run-ci.mjs'],
  verifyEveryTaskInputs: ['catalog/', 'tests/'],
  verifyLoosePaths: ['AGENTS.md', 'tooling/git-hooks/'],
  affectedPathOwners: { 'AGENTS.md': ['@muxui/repository-policy'], 'packages/': ['@muxui/repository-policy'], 'tooling/': ['@muxui/repository-policy'] },
  affectedPathConsumers: { 'apps/scale/src/': ['@muxui/docs'], 'apps/guide-links.mjs': ['@muxui/react-storybook'] },
};
const fakePublishSet = ['@muxui/schema', '@muxui/react'];

const file = (path, group, cwd, extra = {}) => ({ name: path, path, group, kind: 'file', cwd, needs: [], ...extra });
const command = (name, cwd, extra = {}) => ({ name, group: name, kind: 'command', cwd, needs: [], single: true, ...extra });
const REACT_TESTS = 'packages/react/test/';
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
// Every task but the Firefox and WebKit ones, plus `extra` of those (a changed React test file's own).
const fakeChromium = names(fakeTasks.filter((task) => !leftToCi(task)));
const assertChromium = (result, reason, extra = []) => {
  assert.equal(result.scope, 'scoped');
  assert.match(result.reason, /^every task on Chromium only, Firefox and WebKit left to GitHub CI: /u);
  assert.match(result.reason, reason);
  assert.deepEqual(names(result.tasks), [...fakeChromium, ...extra].sort());
  assert.ok(isChromiumOnly(result, fakeTasks));
};

test('only a full request, no base, a toolchain input or an engine input runs every task on every engine', () => {
  assertFull(fake(modified('AGENTS.md'), { full: true }), /asked for/u);
  assertFull(fake(null), /no base/u);
  for (const path of ['pnpm-lock.yaml', '.node-version', 'package.json']) {
    assertFull(fake(modified('AGENTS.md', 'packages/react/src/a.mjs', path)), new RegExp(`toolchain inputs changed: ${path.replaceAll('.', '\\.')}$`, 'u'));
  }
  for (const path of fakePolicy.verifyEveryEngineInputs) {
    assertFull(fake(modified('AGENTS.md', path)), new RegExp(`^engine and runner inputs changed: ${path.replaceAll('.', '\\.')}$`, 'u'));
  }
  assertFull(fake(modified('pnpm-lock.yaml', 'packages/react/test/browser/harness.mjs')), /^toolchain inputs changed: pnpm-lock\.yaml; engine and runner inputs changed: packages\/react\/test\/browser\/harness\.mjs$/u);
  assert.ok(!isChromiumOnly(fake(null), fakeTasks));
  // The rule the runner's "already passed" shortcut asks too.
  assert.equal(everyEngineReason({ changes: modified('AGENTS.md', 'packages/react/src/a.mjs'), policy: fakePolicy }), null);
  assert.equal(everyEngineReason({ changes: [], policy: fakePolicy }), null);
  assert.match(everyEngineReason({ changes: [], policy: fakePolicy, full: true }), /asked for/u);
});

test('no change, the inputs that reach every task, and manifests or TypeScript configs at any depth run every task on Chromium only', () => {
  assertChromium(fake([]), /no changed files/u);
  for (const path of ['catalog/guides/a.md', 'tests/fixtures/x.mjs', 'apps/docs/package.json', 'packages/react/test/tsconfig.json', 'apps/scale/tsconfig.app.json']) {
    assertChromium(fake(modified('AGENTS.md', path)), new RegExp(`inputs that reach every task changed: ${path.replaceAll('.', '\\.')}$`, 'u'));
  }
  assert.equal(fake(modified('AGENTS.md', 'catalog/guides/a.md')).why.get('generation identity'), 'every task on Chromium only');
  // Only the exact file or a folder prefix counts.
  assert.equal(fake(modified('apps/docs/src/package.json.md')).scope, 'scoped');
  assert.ok(!isChromiumOnly(fake(modified('apps/docs/src/package.json.md')), fakeTasks));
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

test('React source with a changed React test file runs every task on Chromium only and that file on every engine', () => {
  const result = fake([{ status: 'M', path: 'packages/react/src/a.mjs' }, { status: 'A', path: wide }]);
  const ownElsewhere = fakeTasks.filter((task) => task.path === wide && leftToCi(task)).map(({ name }) => name);
  assert.equal(ownElsewhere.length, 4);
  assertChromium(result, /@muxui\/react or upstream of it\); on every engine, the React test files packages\/react\/test\/browser\/wide\.test\.mjs$/u, ownElsewhere);
  assert.equal(result.why.get(`${wide} [firefox] 1/2`), 'its React test file changed');
});

test('a React test file neither added nor modified runs every task on Chromium only', () => {
  assertChromium(fake([{ status: 'T', path: wide }]), /neither added nor modified: T .*wide\.test\.mjs/u);
  // A deleted file has no task left in the tested tree, so it reaches React's owner.
  assertChromium(fake([{ status: 'D', path: 'packages/react/test/browser/gone.test.mjs' }]), /@muxui\/react or upstream of it/u);
});

test('a React test file that is no task (a fixture, a probe, support) runs every task on Chromium only through React', () => {
  for (const path of ['packages/react/test/fixtures/x.json', 'packages/react/test/browser/grid-list-probes.mjs', 'packages/react/test/support/x.mjs']) {
    assertChromium(fake(modified(path)), /@muxui\/react or upstream of it/u);
  }
});

test('a path outside every package runs every task on Chromium only unless it is placed on purpose', () => {
  // A catch-all owner (`tooling/`, `packages/`) does not place a path; a different case is a different path.
  for (const path of ['nowhere/file.txt', 'tooling/shared/chrome.mjs', 'packages/shared/fixture.mjs', 'packages/React/src/badge.ts', 'agents.md', 'apps/guide-links.mjs.bak']) {
    assertChromium(fake(modified('AGENTS.md', path)), new RegExp(`not in verifyLoosePaths: ${path.replaceAll('.', '\\.')}$`, 'u'));
  }
  const note = fake([{ status: 'D', path: 'tooling/git-hooks/pre-push' }]);
  assert.deepEqual(names(note.tasks), fakeAlways);
  assert.match(note.reason, /paths only unit tasks read: tooling\/git-hooks\/pre-push/u);
  // A path with declared consumers adds them.
  assert.deepEqual(names(fake(modified('apps/guide-links.mjs')).tasks), [...fakeAlways, 'apps/react-storybook/test/stories.test.mjs'].sort());
});

test('React and the packages upstream of it run every task on Chromium only', () => {
  assertChromium(fake(modified('packages/react/src/a.mjs')), /changed owners: @muxui\/react \(@muxui\/react or upstream of it\)$/u);
  assertChromium(fake(modified('packages/schema/src/a.mjs')), /@muxui\/react or upstream of it/u);
  assertChromium(fake(modified('packages/tokens/src/a.mjs')), /@muxui\/react or upstream of it/u);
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
  for (const result of [fake(modified('apps/docs/a.mjs', wide)), fake(null), fake(modified('packages/react/src/a.mjs', wide))]) {
    assert.deepEqual(result.tasks, fakeTasks.filter((task) => result.tasks.includes(task)));
    assert.ok(result.tasks.every((task) => fakeTasks.includes(task)));
    assert.deepEqual([...result.why.keys()].sort(), names(result.tasks));
  }
});

test('an empty selection is an error, and a task with no owner runs every task on Chromium only', () => {
  const only = [file('apps/docs/test/browser.test.mjs', 'browser chromium-only', 'apps/docs')];
  assert.throws(() => selectTasks({ tasks: only, changes: modified('AGENTS.md'), packages: fakePackages, policy: fakePolicy, publishSet: [] }), /VERIFY_SELECTION_EMPTY/u);
  const orphan = command('mystery', '.');
  const result = selectTasks({ tasks: [...fakeTasks, orphan], changes: modified('AGENTS.md'), packages: fakePackages, policy: fakePolicy, publishSet: fakePublishSet });
  assert.equal(result.scope, 'scoped');
  assert.match(result.reason, /^every task on Chromium only, .*no owner package: mystery$/u);
  assert.deepEqual(names(result.tasks), [...fakeChromium, 'mystery'].sort());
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

// Every task but the Firefox and WebKit ones, which a Chromium-only run leaves to GitHub CI.
const assertRealChromium = (result, label) => {
  assert.equal(result.scope, 'scoped', label);
  assert.match(result.reason, /^every task on Chromium only, Firefox and WebKit left to GitHub CI: /u, label);
  assert.deepEqual(names(result.tasks), names(tasks.filter((task) => !leftToCi(task))), label);
  assert.ok(!result.tasks.some(({ name }) => /\[(?:firefox|webkit)\]/u.test(name)), label);
};

test('real: React source and styles run every task on Chromium only', () => {
  for (const path of ['packages/react/src/supplemental/badge.ts', 'packages/react/src/styles/overlays.css']) {
    assert.ok(tracked.includes(path), path);
    assertRealChromium(real(modified(path)), path);
  }
  assert.ok(tasks.some((task) => task.engine === 'firefox') && tasks.some((task) => task.engine === 'webkit'));
});

test('real: each toolchain input runs every task on every engine', () => {
  // Listed here, not read from the policy, so dropping an entry there fails.
  for (const path of ['.node-version', '.npmrc', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) {
    assert.ok(tracked.includes(path), path);
    const result = real(modified(path));
    assert.equal(result.scope, 'full', path);
    assert.match(result.reason, /^toolchain inputs changed/u, path);
    assert.equal(result.tasks.length, tasks.length, path);
  }
});

test('real: each engine and runner input runs every task on every engine, and each is a tracked file', () => {
  // Listed here, not read from the policy, so dropping an entry there fails.
  const inputs = [
    'packages/react/test/browser/harness.mjs', 'tooling/audits/repository-policy/src/browser-test-files.mjs',
    'tooling/audits/repository-policy/src/ci-jobs.mjs', 'tooling/audits/repository-policy/src/run-ci.mjs', 'tooling/audits/repository-policy/src/verify-selection.mjs',
  ];
  assert.deepEqual([...policy.verifyEveryEngineInputs].sort(), [...inputs].sort());
  for (const path of inputs) {
    assert.ok(tracked.includes(path), path);
    const result = real(modified(path));
    assert.equal(result.scope, 'full', path);
    assert.match(result.reason, /^engine and runner inputs changed/u, path);
    assert.equal(result.tasks.length, tasks.length, path);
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

test('real: the change that broke a pattern test runs it on Chromium; its test-only fix runs that test on every engine', () => {
  const pattern = 'packages/react/test/browser/pattern-workspace-navigation.test.mjs';
  const patternTasks = tasks.filter((task) => task.path === pattern);
  assert.ok(patternTasks.some((task) => !leftToCi(task)));
  // #537
  const sidebarTests = ['packages/react/test/browser/sidebar-rows.test.mjs', 'packages/react/test/browser/sidebar.test.mjs'];
  const broke = real(modified('catalog/guides/sidebar-usage.md', 'packages/catalog/test/derived-api-prose.test.mjs', 'packages/react/src/supplemental/sidebar.ts', 'packages/react/src/supplemental/styles.css', ...sidebarTests));
  assert.ok(isChromiumOnly(broke, tasks));
  assert.ok(patternTasks.filter((task) => !leftToCi(task)).every((task) => broke.tasks.includes(task)));
  // The changed test files still run on every engine they have.
  assert.ok(tasks.filter((task) => sidebarTests.includes(task.path)).every((task) => broke.tasks.includes(task)));
  // Without the catalog paths, the React source alone still runs every task on Chromium only.
  const source = real(modified('packages/react/src/supplemental/sidebar.ts', 'packages/react/src/supplemental/styles.css'));
  assertRealChromium(source);
  assert.match(source.reason, /@muxui\/react or upstream of it/u);
  // #543
  const fix = real(modified(pattern));
  assert.equal(fix.scope, 'scoped');
  assert.deepEqual(names(fix.tasks), expect((task) => patternTasks.includes(task)));
});

test('real: a tracked path under each input that reaches every task runs every task on Chromium only', () => {
  // Listed here, not read from the policy, so dropping an entry there fails.
  for (const entry of ['.github/', '.gitignore', '.gitattributes', 'LICENSE', 'catalog/', 'packages/catalog/', 'packages/tooling/', 'tests/', 'tooling/audits/repository-policy/']) {
    const path = tracked.find((item) => (entry.endsWith('/') ? item.startsWith(entry) : item === entry) && !policy.verifyEveryEngineInputs.includes(item));
    assert.ok(path, entry);
    const result = real(modified(path));
    assertRealChromium(result, path);
    assert.match(result.reason, /: inputs that reach every task changed/u, path);
  }
});

test('real: a path outside every package that is not placed runs every task on Chromium only', () => {
  for (const path of ['tooling/shared/chrome.mjs', 'packages/shared/fixture.mjs', 'packages/React/src/badge.ts']) {
    assert.ok(!tracked.includes(path), path);
    const result = real(modified(path));
    assertRealChromium(result, path);
    assert.match(result.reason, /not in verifyLoosePaths/u, path);
  }
});

test('real: every tracked path is placed, and every verifyLoosePaths entry still matches a tracked path', () => {
  // Placed: an input that reaches every task, inside a workspace package, a declared consumer path or in verifyLoosePaths. A new loose
  // file fails here until it is placed; misses a path that is placed wrongly (a verifyLoosePaths file a dear task reads).
  assert.deepEqual(tracked.filter((path) => /: paths outside every package/u.test(real(modified(path)).reason)), []);
  const loose = tracked.filter((path) => !packages.some((item) => path.startsWith(`${item.path}/`)));
  assert.deepEqual(policy.verifyLoosePaths.filter((entry) => !loose.some((path) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry))), []);
});

// What the next two guards read: each tracked script outside the runner (which names test files and apps/docs to find
// tasks), as the path-like tokens on its lines that are not comments, each also resolved against the file's folder.
// They cannot see a path built at run time (joined from parts, read from a list, a glob), a path on a line that starts
// as a comment, or a reader that is not a script (JSON, YAML, CSS, shell, Markdown); they count a path a string merely
// mentions, which can only fail them.
const scripts = tracked.filter((path) => /\.(?:[cm]?[jt]sx?|astro)$/u.test(path) && !path.startsWith('tooling/audits/repository-policy/'));
const mentions = new Map(scripts.map((path) => [path, new Set(readFileSync(posix.join(repositoryRoot, path), 'utf8').split('\n')
  .filter((line) => !/^\s*(?:\/\/|\/?\*)/u.test(line))
  .flatMap((line) => line.match(/[\w.@-]*(?:\/[\w.@-]+)+|[\w-]+(?:\.[\w-]+)+/gu) ?? [])
  .flatMap((token) => [token, posix.join(posix.dirname(path), token)]))]));
const taskByPath = new Map(tasks.filter((task) => task.path).map((task) => [task.path, task]));

test('real: no script reads a React test file that is a task, except the file itself', () => {
  // A changed React test file selects only its own tasks, so another file that imported or read it would go unrun.
  // A bare file name counts wherever it appears, since a folder can be joined to it.
  const testFiles = new Set(tasks.flatMap((task) => [task.path, ...(task.covers ?? [])]).filter((path) => path?.startsWith(REACT_TESTS)));
  const fileNames = new Set([...testFiles].map((path) => posix.basename(path)));
  const readers = scripts.flatMap((path) => [...mentions.get(path)].filter((token) => (testFiles.has(token) || fileNames.has(token)) && token !== path && token !== posix.basename(path)).map((token) => `${path} -> ${token}`));
  assert.deepEqual([...new Set(readers)], []);
});

test('real: every script outside apps/docs that reads apps/docs is a unit task, a docs-dist reader or imported only by them', () => {
  // A docs change selects the docs check and the `ci-needs: docs-dist` readers; unit tasks always run. A helper counts
  // through the scripts that name it, which must exist and all count; misses an importer that builds the path.
  const readsDocs = scripts.filter((path) => !path.startsWith('apps/docs/') && [...mentions.get(path)].some((token) => /^apps\/docs(?:\/|$)/u.test(token)));
  // Memoised per path; a path met again while it is still being decided (a cycle) does not count.
  const decided = new Map();
  const counts = (path) => {
    const task = taskByPath.get(path);
    if (task) return isAlwaysRun(task) || task.needs.includes('docs-dist');
    if (!decided.has(path)) {
      decided.set(path, false);
      const importers = scripts.filter((other) => other !== path && mentions.get(other).has(path));
      decided.set(path, importers.length > 0 && importers.every(counts));
    }
    return decided.get(path);
  };
  assert.ok(readsDocs.length > 0);
  assert.deepEqual(readsDocs.filter((path) => !counts(path)), []);
});
