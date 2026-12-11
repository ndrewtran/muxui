// Which tasks `pnpm verify` runs for a change. Cheap tasks always run; dear tasks run when their owner package, or a
// package that depends on it, changed; anything in doubt runs everything. A pure function: the caller reads git.
import { changedPackageSelection, dependentClosure } from './scoped-verification.mjs';

const REACT = '@muxui/react';
const DOCS = '@muxui/docs';
const REACT_TESTS = 'packages/react/test/';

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
const isFullInput = (path, policy) => {
  const name = path.split('/').at(-1);
  return name === 'package.json' || /^tsconfig.*\.json$/u.test(name) || listed(path, [...(policy.globalTaskInputs ?? []), ...(policy.verifyFullInputs ?? [])]);
};

/**
 * selectTasks({ tasks, changes, packages, policy, publishSet, full })
 *   -> { scope: 'full' | 'scoped', reason, tasks, why: Map<task name, rule> }
 * `changes` is `[{ status, path }]` from `git diff --name-status --no-renames`, or null when there is no usable base.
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
    why.clear();
    for (const task of tasks) why.set(task.name, 'full run');
    return result('full', reason);
  };

  if (full) return everything('a full run was asked for');
  if (changes === null) return everything('no base to compare with: origin/main is missing or not an ancestor');
  if (changes.length === 0) return everything('no changed files against the base');

  const fullInputs = changes.filter(({ path }) => isFullInput(path, policy)).map(({ path }) => path);
  if (fullInputs.length > 0) return everything(`full-run inputs changed: ${fullInputs.join(', ')}`);

  // A path no workspace package folder contains is placed only on purpose: it has declared consumers, or no browser,
  // Storybook or command task reads it (`verifyLoosePaths`). Any other one, a new shared helper say, runs everything,
  // because the catch-all owners in `affectedPathOwners` would give it unit tasks alone. Compared case-sensitively.
  const loose = changes.map(({ path }) => path).filter((path) => !packages.some((item) => path.startsWith(`${item.path}/`)));
  const consumed = (path) => listed(path, Object.keys(policy.affectedPathConsumers ?? {}));
  const unread = new Set(loose.filter((path) => !consumed(path) && listed(path, policy.verifyLoosePaths ?? [])));
  const unplaced = loose.filter((path) => !consumed(path) && !unread.has(path));
  if (unplaced.length > 0) return everything(`paths outside every package with no declared consumers and not in verifyLoosePaths: ${unplaced.join(', ')}`);

  // A changed React test file that is a task runs only its own tasks. Any status but added or modified (a type change)
  // runs everything; in a run a deleted file has no task left, so it reaches React's owner below and runs everything there.
  const ownTasks = (path) => tasks.filter((task) => task.path === path || task.covers?.includes(path));
  const reactTests = changes.filter(({ path }) => path.startsWith(REACT_TESTS) && ownTasks(path).length > 0);
  const odd = reactTests.filter(({ status }) => status !== 'A' && status !== 'M').map(({ status, path }) => `${status} ${path}`);
  if (odd.length > 0) return everything(`React test files neither added nor modified: ${odd.join(', ')}`);
  const testPaths = new Set(reactTests.map(({ path }) => path));

  const rest = changes.map(({ path }) => path).filter((path) => !testPaths.has(path) && !unread.has(path));
  let closure = [];
  if (rest.length > 0) {
    let owners;
    try {
      owners = changedPackageSelection({ changedPaths: rest, packages, policy });
    } catch (error) {
      return everything(error.message);
    }
    if (owners.mode === 'full') return everything(owners.reason);
    closure = dependentClosure(packages, owners.directPackages.map(({ name }) => name)).map(({ name }) => name);
    // React has one stylesheet for every component and hub source files, so nothing inside it narrows soundly.
    if (closure.includes(REACT)) return everything(`${owners.reason} (${REACT} or upstream of it)`);
  }

  const inClosure = new Set(closure);
  const testTasks = new Set([...testPaths].flatMap(ownTasks));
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
  // A task with no owner would never run in a scoped run, so its presence makes every run full.
  if (ownerless.length > 0) return everything(`tasks with no owner package: ${ownerless.join(', ')}`);

  const parts = [
    closure.length > 0 ? `owners and dependents: ${closure.join(', ')}` : '',
    testPaths.size > 0 ? `React test files: ${[...testPaths].join(', ')}` : '',
    unread.size > 0 ? `paths only unit tasks read: ${[...unread].join(', ')}` : '',
  ];
  return result('scoped', parts.filter(Boolean).join('; '));
}
