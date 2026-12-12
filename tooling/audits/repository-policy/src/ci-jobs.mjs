// The one list of what CI and `pnpm verify` run: every tracked test file as one task per engine (and per shard), plus
// the named commands, grouped into CI jobs. It reads only `git ls-files` and the text of tracked files, so the job names
// are the same before and after Generate.
//
//   node ci-jobs.mjs matrix    GitHub output lines: browser=<json>, run=<json>, built=<json>, consumer-node=<version>
//   node ci-jobs.mjs names     every CI job name this module owns, one per line
//
// Two header markers, in the comment lines at the top of a test file:
//   // ci-shards: n                 n tasks, each run with MUXUI_TEST_SHARD=i/n (i from 1); the file splits its own list
//   // ci-needs: docs-dist          the built docs site, passed as MUXUI_DOCS_DIST (CI's run-built jobs)
//   // ci-needs: storybook          one running Storybook per job, passed as MUXUI_STORYBOOK_URL
// Without those variables every file runs whole, as `pnpm check` runs it.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { browserTestFiles } from './browser-test-files.mjs';

export const repositoryRoot = resolve(import.meta.dirname, '../../../..');

/** Kill limits in CI, in milliseconds; localLimitMs gives the local ones. */
export const LIMITS = Object.freeze({
  // Every test file, WebKit's too, and every named command. On GitHub's runners a browser file takes a median 18 s and
  // one in ten over 36 s; in the first run of these jobs the slowest file took 53.7 s. A false stop costs a whole CI
  // round, so the limit sits above them.
  task: 90_000,
  storybookStart: 35_000,
  docsBuild: 90_000,
  // The release pack and the Node 26 consumer (a named exception).
  node26: 220_000,
  // A Figma Chrome run in its own CI jobs (FIGMA_CHROME_IN_CI), not locally: about 4 times its time alone on this Mac,
  // whose slowest runs (one record family each) took up to 36 s.
  figmaChrome: 150_000,
  // A pooled job's runner stops its tasks here. With 23 browser files a job, as now, four live runs measured Firefox
  // jobs at 6.6-9.3 minutes, Chromium at 5.7-7.4 and WebKit at 6.1-8.1, setup included, and the same job varied by a
  // third between runs. No file stalls for this long (each has its own limit), so this only stops a job that has grown
  // too big: 13 minutes leaves the slowest job seen 40% of room.
  jobDeadline: 780_000,
});
/**
 * A limit on this machine: twice the CI limit, at most 120 s; a named exception above 120 s keeps its own value.
 * Measured on 2026-12-11, CI ran single files 1.5-2.2 times slower than this machine idle, and this machine under
 * other work ran 2-7 times slower than idle, so no local limit predicts CI. Locally a limit only guarantees an answer
 * within two minutes; the summary's list of tasks over the target is what predicts CI.
 */
export const localLimitMs = (ciMs) => (ciMs > 120_000 ? ciMs : Math.min(2 * ciMs, 120_000));
/** The time a file is split to: 25 s in CI, 20 s locally. */
export const TARGET_MS = Object.freeze({ ci: 25_000, local: 20_000 });
/** The newest Node the published packages claim, where the release consumer runs. */
export const CONSUMER_NODE = '26.13.1';
/**
 * Per kind of group: the tasks one CI job runs side by side (lanes) and the most tasks it holds. A browser job runs its
 * files one at a time, so no file's time depends on another's. GitHub runs 20 jobs at once: with 15 or 16 browser files
 * a job, 27 long jobs (3.8-5.7 minutes each) needed a second wave and the run took 11.4 minutes; an earlier run with 23
 * a job had 19 long jobs in one wave and took about 10, its slowest job 8.7. 23 a job now gives 20 long jobs (browser,
 * browser scale docs and Storybook served). Storybook served (14 a job) took 4.4-6.2 minutes, the unit jobs 1.7-2.8
 * and storybook 2.2.
 */
export const JOB_SHAPES = Object.freeze({
  browser: { lanes: 1, perJob: 23 },
  unit: { lanes: 3, perJob: 54 },
  storybook: { lanes: 1, perJob: 18 },
  storybookServed: { lanes: 1, perJob: 14 },
  // One at a time (they share a mutex), and few enough that a job whose every task reached its 150 s limit (750 s)
  // still ends before the deadline.
  figmaChrome: { lanes: 1, perJob: 5 },
});
/** GitHub's cap on the jobs one matrix may expand to. */
export const MATRIX_CAP = 256;
/**
 * A matrix job's `timeout-minutes` in ci.yml: its deadline in whole minutes plus three for setup (up to 52 s in the
 * WebKit container and once 74 s on the host) and the log upload, so the runner names a stalled file before GitHub
 * cancels the job.
 */
export const timeoutMinutes = (deadlineMs) => Math.ceil(deadlineMs / 60_000) + 3;

/** Tracked test files no task runs, with the reason. */
export const SKIPPED_TEST_FILES = Object.freeze({});
/**
 * Test files that are each a CI job of its own, stopped 5 s after their limit as a named command is. Pooled, the catalog
 * example types would share a three-lane unit job and slow with its neighbours: they measured 60 s beside two other files.
 */
const SINGLE_FILES = new Set([
  'packages/react/test/catalog-examples-types.test.mjs',
]);
/** Files a local run runs one at a time before the pool. code-block-highlight holds a time budget that failed under load and passed alone. */
const LOCAL_EXCLUSIVE_FILES = new Set([
  'packages/react/test/code-block-highlight.test.mjs',
]);
/**
 * Whether CI runs the `figma chrome` group, in jobs of its own on the runner's Chrome. Off: on a hosted runner these
 * files took 3 to 5 times their local time even one at a time (measure-browser 62 s against 11-27 s here). Measured
 * alone on this Mac on 2026-12-12 (load 7 to 33), the 58 runs took 1,021 s, 18 s on average and up to 36 s; at 4 times
 * that is 68 runner-minutes. 13 runs would pass the 90 s task limit, some of them a single record family that no shard
 * count splits, hence LIMITS.figmaChrome; 5 runs a job keep a job of runs at that limit inside the deadline (12 more
 * jobs on every run, or 10 at 6 a job). Turning it on also needs the tests' own timeouts (60 s in measure-*, 110 s in
 * value parity) raised to fit it.
 */
export const FIGMA_CHROME_IN_CI = false;
/**
 * The Figma Chrome tests: each launches Chrome and measures in four modes, and skips without MUXUI_CHROME_EXECUTABLE,
 * which the runner sets locally (Playwright's headless shell, else any Chrome) and refuses to run them without. Locally they take turns
 * (the `figma-chrome` mutex) while the pool runs. They form the `figma chrome` group, which CI leaves out unless
 * FIGMA_CHROME_IN_CI is on.
 */
export const FIGMA_CHROME_FILES = new Set([
  'tooling/generators/figma/test/measure-browser.test.mjs',
  'tooling/generators/figma/test/measure-pages.test.mjs',
  'tooling/generators/figma/test/measure-switch.test.mjs',
  'tooling/generators/figma/test/value-parity-composites.test.mjs',
  'tooling/generators/figma/test/value-parity-fields.test.mjs',
  'tooling/generators/figma/test/value-parity-overlays.test.mjs',
  'tooling/generators/figma/test/value-parity-scenarios.test.mjs',
  'tooling/generators/figma/test/value-parity-simple-controls.test.mjs',
]);

/**
 * The only MUXUI_* variables a child inherits: the Chromium build and the consumer Node. Every other one is what the
 * runner sets, so an inherited value can never narrow a task or point it (or Generate) at another folder.
 */
export const INHERITED_MUXUI_ENV = Object.freeze(['MUXUI_CHROME_EXECUTABLE', 'MUXUI_CONSUMER_NODE_DIR']);

// Variables that point git at another repository, index or config. Git exports GIT_DIR (and GIT_INDEX_FILE) to hooks, so
// a run started from a hook would otherwise read and reset the caller's repository instead of the one in its cwd.
const GIT_REDIRECT = /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|PREFIX|NAMESPACE)$/u;
/** `env` (default: this process's) without the variables that redirect git. */
export function withoutGitRedirects(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !GIT_REDIRECT.test(name)));
}
// The full Storybook audit, as CI's storybook jobs run it.
const storybookEnv = { MUXUI_STORYBOOK_AUDIT_EVENT: 'check:all', MUXUI_STORYBOOK_AUDIT_FORCE: '1', MUXUI_STORYBOOK_A11Y_WORKERS: '2' };

const isTestFile = (path) => /\.test\.[cm]?[jt]sx?$/u.test(path);

/** Tracked paths under `root`, from git's index. */
export function trackedFiles(root = repositoryRoot) {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, env: withoutGitRedirects(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (listed.status !== 0) throw new Error(`git ls-files failed in ${root}: ${listed.stderr}`);
  return listed.stdout.split('\0').filter(Boolean);
}

/**
 * The `ci-shards` and `ci-needs` markers from a file's leading comment lines (before its first line of code). A marker
 * line anywhere else, or one these patterns do not read, throws: it would otherwise be ignored and the file run whole.
 */
export function readMarkers(source) {
  const markers = { shards: 1, needs: [] };
  let read = 0;
  for (const line of source.split('\n')) {
    const text = line.trim();
    if (text === '' || text.startsWith('#!')) continue;
    if (!text.startsWith('//')) break;
    const shards = /^\/\/\s*ci-shards:\s*(\S+)$/u.exec(text);
    if (shards) {
      const count = Number(shards[1]);
      if (!Number.isInteger(count) || count < 1) throw new Error(`ci-shards must be a whole number of 1 or more, got ${shards[1]}`);
      markers.shards = count;
      read += 1;
    }
    const needs = /^\/\/\s*ci-needs:\s*(\S+)$/u.exec(text);
    if (needs) {
      if (!['docs-dist', 'storybook'].includes(needs[1])) throw new Error(`ci-needs must be docs-dist or storybook, got ${needs[1]}`);
      markers.needs.push(needs[1]);
      read += 1;
    }
  }
  const written = source.match(/^[ \t]*\/\/[ \t]*ci-(?:shards|needs)\b/gmu)?.length ?? 0;
  if (written !== read) throw new Error('a ci marker must be a `// ci-shards: n` or `// ci-needs: docs-dist|storybook` line in the comment lines before the first line of code');
  return markers;
}

/**
 * Every task, sorted by name. A task is
 * { name, group, kind: 'file' | 'command' | 'build', cwd (repository-relative), file (relative to cwd) or command,
 *   engine?, shard?, env, needs, limitMs, mutex?, covers?, single? (a CI job of its own), exclusive? (alone locally) }.
 */
export function discoverTasks(root = repositoryRoot) {
  const tracked = trackedFiles(root);
  const trackedSet = new Set(tracked);
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const packageDirs = new Set(tracked.filter((path) => posix.basename(path) === 'package.json').map((path) => posix.dirname(path)));
  const packageOf = (path) => {
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) if (packageDirs.has(dir)) return dir;
    return '.';
  };

  // Until the docs readers carry `ci-needs: docs-dist`, a package script that builds the docs before its tests names them.
  const docsReaders = new Set();
  for (const dir of packageDirs) {
    const manifest = JSON.parse(read(posix.join(dir, 'package.json')));
    for (const script of Object.values(manifest.scripts ?? {})) {
      if (!/--filter @muxui\/docs build\b/u.test(script)) continue;
      for (const file of script.match(/\S+\.test\.mjs/gu) ?? []) docsReaders.add(posix.normalize(posix.join(dir, file)));
    }
  }

  const commands = namedCommands(root, tracked, read);
  const covered = new Set(commands.flatMap((task) => task.covers ?? []));
  const crossEngine = new Set(browserTestFiles(join(root, 'packages/react'))['cross-engine'].map((file) => `packages/react/${file}`));

  const tasks = [...commands];
  for (const path of tracked) {
    if (!isTestFile(path) || covered.has(path) || Object.hasOwn(SKIPPED_TEST_FILES, path)) continue;
    let markers;
    try { markers = readMarkers(read(path)); } catch (error) { throw new Error(`${path}: ${error.message}`); }
    const needs = [...new Set([...markers.needs, ...(docsReaders.has(path) ? ['docs-dist'] : [])])].sort();
    const cwd = packageOf(path);
    const base = {
      kind: 'file', cwd, file: posix.relative(cwd === '.' ? '' : cwd, path), path, needs, env: {}, limitMs: LIMITS.task,
      ...(SINGLE_FILES.has(path) ? { single: true } : {}), ...(LOCAL_EXCLUSIVE_FILES.has(path) ? { exclusive: true } : {}),
    };
    const variants = [];
    if (path.startsWith('packages/react/test/browser/')) {
      if (crossEngine.has(path)) {
        for (const engine of ['chromium', 'firefox', 'webkit']) variants.push({ group: `browser ${engine}`, engine, env: { MUXUI_BROWSER_ENGINES: engine } });
      } else variants.push({ group: 'browser chromium-only', engine: 'chromium', env: { MUXUI_BROWSER_ENGINES: '' } });
    } else if (path.startsWith('apps/scale/test/browser/')) variants.push({ group: 'browser scale', engine: 'chromium' });
    else if (path.startsWith('apps/react-storybook/test/')) {
      // A file that starts its own Storybook runs alone among them locally (mutex); one served by the runner does not.
      variants.push(needs.includes('storybook')
        ? { group: 'storybook served', env: storybookEnv }
        : { group: 'storybook', env: storybookEnv, mutex: 'storybook' });
    } else if (FIGMA_CHROME_FILES.has(path)) variants.push({ group: 'figma chrome', mutex: 'figma-chrome' });
    else variants.push({ group: `${unitArea(path)} unit` });
    for (const variant of variants) {
      for (let shard = 1; shard <= markers.shards; shard += 1) {
        const sharded = markers.shards > 1;
        const name = [path, variant.group.startsWith('browser ') && crossEngine.has(path) ? `[${variant.engine}]` : '', sharded ? `${shard}/${markers.shards}` : ''].filter(Boolean).join(' ');
        tasks.push({
          ...base,
          ...variant,
          // docs-dist readers form their own groups, which CI runs after the docs build.
          group: needs.includes('docs-dist') ? `${variant.group} docs` : variant.group,
          name,
          shard: sharded ? `${shard}/${markers.shards}` : undefined,
          env: { ...variant.env, ...(sharded ? { MUXUI_TEST_SHARD: `${shard}/${markers.shards}` } : {}) },
        });
      }
    }
  }
  // CI's run-built jobs download the docs build; the Node 26 consumer alone keeps its explicit `matrix: null`.
  for (const task of tasks) if (task.needs.includes('docs-dist') && task.matrix === undefined) task.matrix = 'built';
  return tasks.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const unitArea = (path) => (path.startsWith('packages/react/') ? 'react' : path.startsWith('packages/') ? 'packages' : path.startsWith('apps/') ? 'apps' : 'tooling');

/** The named commands. Each is a CI job of its own; `covers` lists the test files it runs. */
function namedCommands(root, tracked, read) {
  const command = (name, cwd, commandLine, extra = {}) => ({ name, group: name, kind: 'command', cwd, command: commandLine, needs: [], env: {}, limitMs: LIMITS.task, single: true, ...extra });
  // The docs check runs the test files its script passes to `node --test` (comment lines are not code).
  const docsCheck = 'apps/docs/scripts/check.mjs';
  const docsCode = read(docsCheck).split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  const docsTests = [...docsCode.matchAll(/'--test',\s*resolve\(docsRoot,\s*'(test\/[\w.-]+\.test\.mjs)'\)/gu)].map((match) => `apps/docs/${match[1]}`).filter((path) => tracked.includes(path)).sort();
  // `tsc -p test/tsconfig.json` checks only the files its `include` names (`./name.tsx` or `./*.suffix.tsx` patterns).
  const typeConfig = 'packages/react/test/tsconfig.json';
  const typeIncludes = JSON.parse(read(typeConfig)).include.map((pattern) => new RegExp(`^packages/react/test/${pattern.replace(/^\.\//u, '').replace(/[.]/gu, '\\.').replace(/\*/gu, '[^/]*')}$`, 'u'));
  const typeTests = tracked.filter((path) => isTestFile(path) && typeIncludes.some((pattern) => pattern.test(path)));
  return [
    command('react types', 'packages/react', 'tsc --noEmit -p test/tsconfig.json', { covers: typeTests }),
    // Astro type check, the docs tests and the contracts of the shared docs build (its `ci-needs` marker), passed as MUXUI_DOCS_DIST.
    command('docs check', 'apps/docs', 'node scripts/check.mjs', { covers: docsTests, needs: readMarkers(read(docsCheck)).needs }),
    command('scale build', 'apps/scale', 'out=$(mktemp -d) && { vite build --logLevel warn --outDir "$out" --emptyOutDir; status=$?; rm -rf "$out"; exit $status; }'),
    // Packs the release candidate as the release does (with its import budget, so it runs alone locally), then installs
    // and runs it on the newest claimed Node, found in MUXUI_CONSUMER_NODE_DIR. The candidate folder is removed after.
    command('node-26-consumer', '.', [
      'set -o pipefail',
      'log=$(mktemp)',
      'node tooling/audits/repository-policy/src/release-prepare.mjs 2>&1 | tee "$log" || exit 1',
      'dir=$(sed -n "s/^Release candidate written to //p" "$log" | tail -n 1); rm -f "$log"',
      '[ -n "$dir" ] || { echo "release-prepare printed no candidate folder"; exit 1; }',
      '[ -x "$MUXUI_CONSUMER_NODE_DIR/bin/node" ] || { echo "no Node ' + CONSUMER_NODE + ' in MUXUI_CONSUMER_NODE_DIR; run pnpm verify --setup"; exit 1; }',
      'PATH="$MUXUI_CONSUMER_NODE_DIR/bin:$PATH" node tooling/audits/repository-policy/src/release-node-consumer.mjs "$dir"; status=$?',
      'case "$dir" in */muxui-release-candidate-*) rm -rf "$dir" ;; esac',
      'exit $status',
    ].join('\n'), { limitMs: LIMITS.node26, exclusive: true, matrix: null }),
  ];
}

/** The docs build that `ci-needs: docs-dist` tasks read, at apps/docs/dist (where the Scale docs proofs look). */
export function docsBuildTask() {
  return { name: 'docs build', group: 'docs build', kind: 'build', cwd: 'apps/docs', command: 'astro build', needs: [], env: {}, limitMs: LIMITS.docsBuild };
}

/** The CI matrix a group's jobs belong to, its lanes, how many tasks one job holds, and when the job stops them. */
function groupShape(group, tasks) {
  const first = tasks[0];
  const matrix = first.matrix !== undefined ? first.matrix : group.startsWith('browser ') ? 'browser' : 'run';
  // A task that is a job on its own stops 5 s after its own limit.
  if (first.single) return { matrix, lanes: 1, perJob: 1, deadlineMs: first.limitMs + 5_000 };
  const shape = group.startsWith('storybook served') ? JOB_SHAPES.storybookServed : group.startsWith('storybook') ? JOB_SHAPES.storybook
    : group.startsWith('browser ') ? JOB_SHAPES.browser : group === 'figma chrome' ? JOB_SHAPES.figmaChrome : JOB_SHAPES.unit;
  return { matrix, ...shape, deadlineMs: LIMITS.jobDeadline };
}

/** Groups that must never be empty: an empty list would make `node --test` run everything. */
const REQUIRED_GROUPS = ['browser chromium', 'browser firefox', 'browser webkit', 'browser chromium-only', 'browser scale', 'react unit', 'packages unit', 'tooling unit', 'apps unit'];

/**
 * The CI jobs: { name, group, matrix ('browser' | 'run' | 'built' | null), lanes, deadlineMs, timeout? (minutes, a
 * matrix job's only: ci.yml times the node-26-consumer job itself), engine?, tasks }. A `single` task is a job named
 * after itself; any other group of n tasks becomes ceil(n / perJob) jobs, dealt round-robin over its sorted tasks. The
 * `figma chrome` group is left out unless `figmaChromeInCi`, and then its tasks take LIMITS.figmaChrome.
 */
export function ciJobs(tasks = discoverTasks(), { figmaChromeInCi = FIGMA_CHROME_IN_CI } = {}) {
  const inCi = figmaChromeInCi ? tasks.map((task) => (task.group === 'figma chrome' ? { ...task, limitMs: LIMITS.figmaChrome } : task))
    : tasks.filter((task) => task.group !== 'figma chrome');
  const groups = Map.groupBy(inCi, (task) => task.group);
  for (const group of [...REQUIRED_GROUPS, ...(figmaChromeInCi ? ['figma chrome'] : [])]) if (!groups.has(group)) throw new Error(`CI_GROUP_EMPTY: no tasks in ${group}`);
  const jobs = [];
  const job = (name, group, { matrix, lanes, deadlineMs }, own) => ({
    name, group, matrix, lanes, deadlineMs, ...(matrix ? { timeout: timeoutMinutes(deadlineMs) } : {}), engine: own[0].engine, tasks: own,
  });
  for (const [group, members] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const task of members.filter((member) => member.single)) jobs.push(job(task.name, group, groupShape(group, [task]), [task]));
    const pooled = members.filter((member) => !member.single);
    if (pooled.length === 0) continue;
    const shape = groupShape(group, pooled);
    const count = Math.ceil(pooled.length / shape.perJob);
    for (let index = 0; index < count; index += 1) {
      jobs.push(job(`${group} ${index + 1}/${count}`, group, shape, pooled.filter((_, position) => position % count === index)));
    }
  }
  return jobs;
}

/** The matrices ci.yml expands: each entry names a job and its timeout in minutes; browser entries also the engine. */
export function ciMatrices(jobs = ciJobs()) {
  const matrices = { browser: [], run: [], built: [] };
  for (const job of jobs) {
    if (job.matrix) matrices[job.matrix].push(job.matrix === 'browser' ? { name: job.name, engine: job.engine, timeout: job.timeout } : { name: job.name, timeout: job.timeout });
  }
  for (const [matrix, entries] of Object.entries(matrices)) {
    // An empty matrix fails its workflow job instead of running nothing.
    if (entries.length === 0) throw new Error(`CI_MATRIX_EMPTY: no jobs in ${matrix}`);
    if (entries.length > MATRIX_CAP) throw new Error(`CI_MATRIX_TOO_LARGE: ${matrix} has ${entries.length} jobs, over GitHub's ${MATRIX_CAP}`);
  }
  return matrices;
}

/** Every CI job name this module owns, plus the aggregate `check`, for the release proof's expected list. */
export function ciJobNames(jobs = ciJobs()) {
  return [...jobs.map((job) => job.name), 'check'];
}

if (import.meta.main) {
  const [action] = process.argv.slice(2);
  if (action === 'matrix') {
    for (const [matrix, entries] of Object.entries(ciMatrices())) console.log(`${matrix}=${JSON.stringify(entries)}`);
    // The Node the release consumer job installs.
    console.log(`consumer-node=${CONSUMER_NODE}`);
  } else if (action === 'names') console.log(ciJobNames().join('\n'));
  else {
    console.error('usage: node ci-jobs.mjs matrix | names');
    process.exit(2);
  }
}
