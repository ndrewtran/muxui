// Which tasks `pnpm verify` runs for a change. Cheap tasks always run; dear tasks run when their owner package, or a
// package that depends on it, changed; anything in doubt runs every task on Chromium only. Every task on every engine
// (full) needs `--full`, no base, or a changed toolchain input or engine input (everyEngineReason). Pure functions: the
// caller reads git.
import { changedPackageSelection, dependentClosure } from './scoped-verification.mjs';

const REACT = '@muxui/react';
const DOCS = '@muxui/docs';
const REACT_TESTS = 'packages/react/test/';
const CHROMIUM_ONLY = 'every task on Chromium only';

/** A Firefox or WebKit task: a local run leaves it to GitHub CI unless its own React test file changed. */
export const leftToCi = (task) => task.engine === 'firefox' || task.engine === 'webkit';

/** Whether a scoped `selection` holds every task of `tasks` that is not a Firefox or WebKit one. */
export function isChromiumOnly(selection, tasks) {
  const kept = new Set(selection.tasks.map(({ name }) => name));
  return selection.scope === 'scoped' && tasks.every((task) => leftToCi(task) || kept.has(task.name));
}

// Named commands that run from the repository root, with the packages whose change they prove.
const ROOT_COMMAND_OWNERS = {
  'tailwind consumer': () => ['@muxui/tokens', REACT],
  'node-26-consumer': (publishSet) => publishSet,
};

/** Unit tasks run on every change: every repository-wide scan is one, and they are cheap. */
export const isAlwaysRun = (task) => task.group.endsWith(' unit') && !task.single && !task.exclusive;

/** The packages a task proves: the workspace package at its cwd, or a root command's named owners. */
export function taskOwners(task, packages, publishSet) {
  if (Object.hasOwn(ROOT_COMMAND_OWNERS, task.name)) return ROOT_COMMAND_OWNERS[task.name](publishSet);
  const owner = packages.find((item) => item.path === task.cwd);
  return owner ? [owner.name] : [];
}

// A trailing `/` is a folder prefix; anything else names one file.
const listed = (path, patterns) => patterns.some((pattern) => (pattern.endsWith('/') ? path.startsWith(pattern) : path === pattern));
const isWideInput = (path, policy) => {
  const name = path.split('/').at(-1);
  return name === 'package.json' || /^tsconfig.*\.json$/u.test(name) || listed(path, policy.verifyEveryTaskInputs ?? []);
};

/**
 * Why a run of `changes` needs every task on every engine, or null when it does not: `full` (`--full`), no base
 * (`changes` null), a changed toolchain input (`globalTaskInputs`), or a changed file that decides how the engines or the
 * run itself behave (`verifyEveryEngineInputs`). The selector and the runner's "already passed" shortcut both ask it.
 */
export function everyEngineReason({ changes, policy, full = false }) {
  if (full) return 'a full run was asked for';
  if (changes === null) return 'no base to compare with: no origin/main, or no common ancestor with it';
  const matching = (key) => changes.filter(({ path }) => listed(path, policy[key] ?? [])).map(({ path }) => path);
  const toolchain = matching('globalTaskInputs');
  const engines = matching('verifyEveryEngineInputs').filter((path) => !toolchain.includes(path));
  const parts = [
    toolchain.length > 0 ? `toolchain inputs changed: ${toolchain.join(', ')}` : '',
    engines.length > 0 ? `engine and runner inputs changed: ${engines.join(', ')}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

/**
 * selectTasks({ tasks, changes, packages, policy, publishSet, full })
 *   -> { scope: 'full' | 'scoped', reason, tasks, why: Map<task name, rule> }
 * `changes` is `[{ status, path }]` from `git diff --name-status --no-renames`, or null when there is no usable base.
 * `full` is every task on every engine; every other selection, every task on Chromium only included, is `scoped`.
 * The tasks returned are the input objects, in input order.
 */
export function selectTasks({ tasks, changes, packages, policy, publishSet, full = false }) {
  const why = new Map();
  const result = (scope, reason) => {
    const selected = tasks.filter((task) => why.has(task.name));
    if (selected.length === 0) throw new Error(`VERIFY_SELECTION_EMPTY: no tasks selected (${reason})`);
    return { scope, reason, tasks: selected, why };
  };
  const everything = (reason) => {
    for (const task of tasks) why.set(task.name, 'full run');
    return result('full', reason);
  };

  // Only these run Firefox and WebKit locally for every task.
  const everyEngine = everyEngineReason({ changes, policy, full });
  if (everyEngine !== null) return everything(everyEngine);

  // A changed (added or modified) React test file that is a task runs its own tasks on every engine and shard.
  const ownTasks = (path) => tasks.filter((task) => task.path === path || task.covers?.includes(path));
  const reactTests = changes.filter(({ path }) => path.startsWith(REACT_TESTS) && ownTasks(path).length > 0);
  const testPaths = new Set(reactTests.filter(({ status }) => status === 'A' || status === 'M').map(({ path }) => path));
  const testTasks = new Set([...testPaths].flatMap(ownTasks));
  // Any other doubt: every task but the Firefox and WebKit ones, which GitHub CI runs.
  const chromiumOnly = (cause) => {
    why.clear();
    for (const task of tasks) {
      if (testTasks.has(task)) why.set(task.name, 'its React test file changed');
      else if (!leftToCi(task)) why.set(task.name, CHROMIUM_ONLY);
    }
    const ownEngines = testPaths.size > 0 ? `; on every engine, the React test files ${[...testPaths].join(', ')}` : '';
    return result('scoped', `${CHROMIUM_ONLY}, Firefox and WebKit left to GitHub CI: ${cause}${ownEngines}`);
  };

  if (changes.length === 0) return chromiumOnly('no changed files against the base');
  const wide = changes.filter(({ path }) => isWideInput(path, policy)).map(({ path }) => path);
  if (wide.length > 0) return chromiumOnly(`inputs that reach every task changed: ${wide.join(', ')}`);

  // A path no workspace package folder contains is placed only on purpose: it has declared consumers, or no browser,
  // Storybook or command task reads it (`verifyLoosePaths`). Any other one, a new shared helper say, is in doubt,
  // because the catch-all owners in `affectedPathOwners` would give it unit tasks alone. Compared case-sensitively.
  const loose = changes.map(({ path }) => path).filter((path) => !packages.some((item) => path.startsWith(`${item.path}/`)));
  const consumed = (path) => listed(path, Object.keys(policy.affectedPathConsumers ?? {}));
  const unread = new Set(loose.filter((path) => !consumed(path) && listed(path, policy.verifyLoosePaths ?? [])));
  const unplaced = loose.filter((path) => !consumed(path) && !unread.has(path));
  if (unplaced.length > 0) return chromiumOnly(`paths outside every package with no declared consumers and not in verifyLoosePaths: ${unplaced.join(', ')}`);

  // Any status but added or modified (a type change) is in doubt; in a run a deleted file has no task left, so it
  // reaches React's owner below.
  const odd = reactTests.filter(({ path }) => !testPaths.has(path)).map(({ status, path }) => `${status} ${path}`);
  if (odd.length > 0) return chromiumOnly(`React test files neither added nor modified: ${odd.join(', ')}`);

  const rest = changes.map(({ path }) => path).filter((path) => !testPaths.has(path) && !unread.has(path));
  let closure = [];
  if (rest.length > 0) {
    let owners;
    try {
      owners = changedPackageSelection({ changedPaths: rest, packages, policy });
    } catch (error) {
      return chromiumOnly(error.message);
    }
    // Only a toolchain input, already handled above.
    if (owners.mode === 'full') return everything(owners.reason);
    closure = dependentClosure(packages, owners.directPackages.map(({ name }) => name)).map(({ name }) => name);
    // React has one stylesheet for every component and hub source files, so nothing inside it narrows soundly.
    if (closure.includes(REACT)) return chromiumOnly(`${owners.reason} (${REACT} or upstream of it)`);
  }

  const inClosure = new Set(closure);
  const ownerless = [];
  for (const task of tasks) {
    const owners = taskOwners(task, packages, publishSet);
    const changedOwners = owners.filter((name) => inClosure.has(name));
    if (isAlwaysRun(task) || task.name === 'generation identity') why.set(task.name, 'always runs');
    else if (testTasks.has(task)) why.set(task.name, 'its React test file changed');
    else if (changedOwners.length > 0) why.set(task.name, `its owner changed or depends on a change: ${changedOwners.join(', ')}`);
    else if (inClosure.has(DOCS) && (task.name === 'docs check' || task.needs.includes('docs-dist'))) why.set(task.name, 'reads the docs build');
    else if (owners.length === 0) ownerless.push(task.name);
  }
  // A task with no owner would never run in a narrower scoped run.
  if (ownerless.length > 0) return chromiumOnly(`tasks with no owner package: ${ownerless.join(', ')}`);

  const parts = [
    closure.length > 0 ? `owners and dependents: ${closure.join(', ')}` : '',
    testPaths.size > 0 ? `React test files: ${[...testPaths].join(', ')}` : '',
    unread.size > 0 ? `paths only unit tasks read: ${[...unread].join(', ')}` : '',
  ];
  return result('scoped', parts.filter(Boolean).join('; '));
}
