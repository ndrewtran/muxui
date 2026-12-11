import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { constants } from 'node:os';
import { resolve } from 'node:path';
import { loadPolicy, normalizePath } from './policy.mjs';
import { discoverWorkspacePackages } from './workspace-packages.mjs';
import { prerequisitesReadyVariable } from './prepare-prerequisites.mjs';
import {
  checkStages,
  generationArgs,
  loadReactFamilyRecords,
  parseTaskArguments,
  planScopedTask,
} from './scoped-verification.mjs';

const repositoryRoot = resolve(
  process.env.MUXUI_TASK_REPOSITORY_ROOT ?? resolve(import.meta.dirname, '../../../..'),
);

function gitLines(args) {
  const result = spawnSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) {
    return { paths: [], error: result.error?.message ?? `git ${args.join(' ')} exited with ${result.status ?? 'unknown status'}` };
  }
  return {
    paths: result.stdout.split('\n').map((line) => normalizePath(line.trim())).filter(Boolean),
    error: null,
  };
}

const baseRef = process.env.MUXUI_BASE_REF || 'origin/main';

function collectChangedPaths() {
  const verified = gitLines(['rev-parse', '--verify', `${baseRef}^{commit}`]);
  if (verified.error) {
    throw new Error(`MUXUI_BASE_REF_UNAVAILABLE: ${baseRef} could not be resolved (${verified.error})`);
  }
  const commands = [
    ['diff', '--name-only', '--no-renames', `${baseRef}...HEAD`],
    ['diff', '--name-only', '--no-renames'],
    ['diff', '--cached', '--name-only', '--no-renames'],
    ['diff', '--name-only', 'HEAD'],
    ['ls-files', '--others', '--exclude-standard'],
  ];
  const paths = [];
  for (const command of commands) {
    const result = gitLines(command);
    if (result.error) throw new Error(`MUXUI_CHANGED_PATHS_UNAVAILABLE: ${result.error}`);
    paths.push(...result.paths);
  }
  return [...new Set(paths)].sort();
}

function packageNames(items) {
  return items.map(({ name }) => name).join(', ') || '(none)';
}

function commandText(command, args) {
  return [command, ...args].map((value) => (/\s/u.test(value) ? JSON.stringify(value) : value)).join(' ');
}

function run(command, args, env) {
  const result = spawnSync(command, args, { cwd: repositoryRoot, stdio: 'inherit', env });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function environmentFor(plan, options) {
  const environment = { ...process.env };
  // Only this runner's own generation step may mark prerequisites ready.
  delete environment[prerequisitesReadyVariable];
  // An inherited selection, shard, Storybook address or docs build never narrows or redirects a package check.
  const selectionKeys = [
    'MUXUI_STORYBOOK_AUDIT_PROOF',
    'MUXUI_STORYBOOK_FAMILIES',
    'MUXUI_STORYBOOK_FAMILY_FILTER',
    'MUXUI_STORYBOOK_FAMILY',
    'MUXUI_STORYBOOK_STORY_IDS',
    'MUXUI_TEST_SHARD',
    'MUXUI_STORYBOOK_URL',
    'MUXUI_DOCS_DIST',
  ];
  for (const key of selectionKeys) delete environment[key];
  if (plan.full) {
    if (options.task === 'check') {
      environment.MUXUI_STORYBOOK_AUDIT_EVENT = 'check:all';
      environment.MUXUI_STORYBOOK_AUDIT_FORCE = '1';
    }
  } else if (plan.focusedComponent) {
    environment.MUXUI_STORYBOOK_FAMILIES = plan.storybookFamilySelection.join(',');
    environment.MUXUI_STORYBOOK_AUDIT_EVENT = 'component';
    environment.MUXUI_STORYBOOK_AUDIT_FORCE = '0';
    environment.MUXUI_STORYBOOK_AUDIT_PROOF = 'component';
  }
  return environment;
}

// A component check runs React's whole unit check and only the selected
// families' Storybook pages, the long audit a component change can narrow.
function focusedCheckCommands(plan) {
  const commands = [];
  if (plan.checkPackages.some(({ name }) => name === '@muxui/react')) {
    commands.push({
      command: 'pnpm',
      args: ['--filter', '@muxui/react', 'run', 'check'],
      label: '@muxui/react check',
    });
  }
  if (plan.checkPackages.some(({ name }) => name === '@muxui/react-storybook')) {
    commands.push({
      command: 'pnpm',
      args: ['--filter', '@muxui/react-storybook', 'run', 'check:scoped'],
      label: '@muxui/react-storybook selected-family audits',
    });
  }
  return commands;
}

const options = parseTaskArguments(process.argv.slice(2));
const packages = await discoverWorkspacePackages(repositoryRoot);
if (packages.length === 0) {
  console.log(`No workspace packages own the ${options.task} task.`);
  process.exit(0);
}
const policy = await loadPolicy(repositoryRoot);
// The root manifest names the workspace root that affected checks must exclude.
const rootManifestPath = resolve(repositoryRoot, 'package.json');
const rootManifest = await readFile(rootManifestPath, 'utf8').then(JSON.parse).catch((error) => {
  throw new Error(`MUXUI_ROOT_MANIFEST_UNREADABLE: ${rootManifestPath} (${error.message})`);
});
const hasExplicitScope = options.components.length > 0 || options.packages.length > 0 || options.files.length > 0;
const changedPaths = options.affected && !hasExplicitScope ? collectChangedPaths() : [];
const familyRecords = options.components.length > 0 ? await loadReactFamilyRecords(repositoryRoot) : [];
const plan = planScopedTask({ options, packages, policy, familyRecords, changedPaths });

const planLabel = plan.full
  ? 'full graph'
  : plan.scope === 'affected'
    ? 'changed packages plus dependents'
    : `${plan.scope} scope`;
console.log(`[workspace-task] ${options.task}: ${planLabel}`);
console.log(`[workspace-task] reason: ${plan.reason}`);
if (changedPaths.length > 0) console.log(`[workspace-task] changed paths: ${changedPaths.join(', ')}`);
if (plan.storybookFamilySelection.length > 0) console.log(`[workspace-task] Storybook families: ${plan.storybookFamilySelection.join(', ')}`);
console.log(`[workspace-task] generation packages: ${packageNames(plan.generationPackages)}`);
console.log(`[workspace-task] check packages: ${packageNames(plan.checkPackages)}`);

const environment = environmentFor(plan, options);
const shouldGenerate = options.task === 'generate' || options.generate;
if (shouldGenerate) {
  const args = generationArgs(plan);
  console.log(`[workspace-task] generate command: ${commandText('pnpm', args)}`);
  if (!options.preview) {
    // The plan generates every prerequisite of its checks, so package scripts
    // skip their standalone prerequisite generation (prepare-prerequisites.mjs).
    environment[prerequisitesReadyVariable] = '1';
    const status = run('pnpm', args, environment);
    if (status !== 0) process.exit(status);
  }
}

if (options.task === 'generate') {
  if (options.preview) console.log('[workspace-task] preview complete; no commands executed');
  process.exit(0);
}

if (plan.focusedComponent) {
  const commands = focusedCheckCommands(plan);
  if (commands.length === 0) throw new Error('MUXUI_COMPONENT_CHECK_EMPTY: no focused component package checks are available');
  const failures = [];
  for (const { command, args, label } of commands) {
    console.log(`[workspace-task] ${label}: ${commandText(command, args)}`);
    if (options.preview) continue;
    const status = run(command, args, environment);
    if (status !== 0) failures.push({ label, status });
  }
  if (options.preview) console.log('[workspace-task] preview complete; no commands executed');
  for (const { label, status } of failures) console.error(`[workspace-task] failed (exit ${status}): ${label}`);
  process.exit(failures[0]?.status ?? 0);
}

// The concurrent stages' live children, each leading a process group of its
// own: pnpm signals only the `sh -c` it runs a script in, so a stop signals the
// whole group, which reaches the checks and any server they started. A SIGINT,
// SIGTERM or SIGHUP starts no later step, a second one or the grace's end sends
// SIGKILL, and the runner exits with 128 plus the signal number once every
// child has closed. Anything a closed child leaves in its group goes with it.
// Under `pnpm run`, one Ctrl-C arrives twice within a millisecond (from the
// terminal and from pnpm), so a repeat inside REPEAT_MS is the same signal.
// Any other exit, a crash included, kills every group still running.
// A script may see one stop signal twice (as a group member, and again from
// pnpm). The groups sit outside the runner's own group, so a SIGKILL of the
// runner, or of the group it started in, leaves them running, as in run-ci.mjs.
const KILL_GRACE_MS = 5_000;
const REPEAT_MS = 500;
const liveChildren = new Set();
let stopSignal = null;
let stoppedAt = 0;
let killTimer;

function signalGroup(child, signal) {
  // A negative PID names the group; never 0, which would be the runner's own.
  if (!(child.pid > 0)) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group is already gone.
  }
}

function stop(signal) {
  if (stopSignal) {
    if (performance.now() - stoppedAt < REPEAT_MS) return;
    for (const child of liveChildren) signalGroup(child, 'SIGKILL');
    return;
  }
  stopSignal = signal;
  stoppedAt = performance.now();
  for (const child of liveChildren) signalGroup(child, signal);
  killTimer = setTimeout(() => {
    for (const child of liveChildren) signalGroup(child, 'SIGKILL');
  }, KILL_GRACE_MS);
}

function runConcurrently(command, args, env) {
  return new Promise((resolveStatus, reject) => {
    // stdin stays closed: a background group that reads the terminal is stopped.
    const child = spawn(command, args, { cwd: repositoryRoot, stdio: ['ignore', 'inherit', 'inherit'], env, detached: true });
    liveChildren.add(child);
    child.on('error', (error) => {
      liveChildren.delete(child);
      reject(error);
    });
    child.on('close', (status) => {
      signalGroup(child, 'SIGKILL');
      liveChildren.delete(child);
      resolveStatus(status ?? 1);
    });
  });
}

const stages = checkStages(plan, { task: options.task, workspaceRootName: rootManifest.name });
stages.forEach((lanes, index) => {
  for (const { args } of lanes.flat()) console.log(`[workspace-task] check stage ${index + 1}: ${commandText('pnpm', args)}`);
});
if (options.preview) {
  console.log('[workspace-task] preview complete; no commands executed');
  process.exit(0);
}

// Runs a lane's steps in order and reports every step, like --no-bail.
async function runLane(steps) {
  const laneStatuses = [];
  for (const step of steps) {
    if (stopSignal) break;
    laneStatuses.push(await runConcurrently('pnpm', step.args, environment));
  }
  return laneStatuses;
}

// Run every stage, even after a failure, then exit with the first failure.
const stopSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
for (const name of stopSignals) process.on(name, stop);
process.on('exit', () => {
  for (const child of liveChildren) signalGroup(child, 'SIGKILL');
});
const statuses = [];
try {
  for (const lanes of stages) {
    if (stopSignal) break;
    statuses.push(...(await Promise.all(lanes.map(runLane))).flat());
  }
} finally {
  for (const name of stopSignals) process.off(name, stop);
  clearTimeout(killTimer);
}
if (stopSignal) process.exit(128 + constants.signals[stopSignal]);
process.exit(statuses.find((status) => status !== 0) ?? 0);
