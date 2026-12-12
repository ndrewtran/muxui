/*
 * The package check: every test file, and a file with a `// ci-shards: n`
 * header as n runs with MUXUI_TEST_SHARD=i/n, as CI and `pnpm verify` run it,
 * so a value parity group stays within its per-test limit. Runs go a few at
 * a time, the Figma Chrome files one at a time among themselves; each run is
 * stopped at two minutes, its output printed when it ends, and the failed
 * runs listed again at the end.
 */
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { FIGMA_CHROME_FILES, readMarkers, repositoryRoot } from '../../../audits/repository-policy/src/ci-jobs.mjs';

const folder = import.meta.dirname;
// Browser runs share the machine; more at once makes each slower than its limit allows.
const CONCURRENCY = 3;
const LIMIT_MS = 120_000;
const KILL_GRACE_MS = 5_000;

const runs = [];
for (const file of (await readdir(folder)).filter((name) => name.endsWith('.test.mjs')).sort()) {
  const path = join(folder, file);
  const { shards } = readMarkers(await readFile(path, 'utf8'));
  const chrome = FIGMA_CHROME_FILES.has(relative(repositoryRoot, path));
  for (let shard = 1; shard <= shards; shard += 1) runs.push({ file, chrome, shard: shards > 1 ? `${shard}/${shards}` : undefined });
}
if (!process.env.MUXUI_CHROME_EXECUTABLE) console.log('# MUXUI_CHROME_EXECUTABLE is not set: the Figma Chrome files skip (`pnpm verify` finds a Chrome, and fails them unrun without one; CI leaves them out)');

const run = ({ file, shard }) => new Promise((done) => {
  const started = Date.now();
  const label = `${file}${shard ? ` (shard ${shard})` : ''}`;
  const env = { ...process.env, ...(shard ? { MUXUI_TEST_SHARD: shard } : {}) };
  // Its own process group, so a stop reaches the test runner and every file process it forks. Playwright launches
  // Chrome detached, in a group of its own, and closes it when the file's process ends.
  const child = spawn(process.execPath, ['--test', join(folder, file)], { cwd: join(folder, '..'), env, detached: true });
  let output = '';
  let timedOut = false;
  const stop = (signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };
  let kill;
  const limit = setTimeout(() => {
    timedOut = true;
    stop('SIGTERM');
    kill = setTimeout(() => stop('SIGKILL'), KILL_GRACE_MS);
  }, LIMIT_MS);
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.on('close', (code) => {
    // The runner has exited; a member of its group that outlived it (one that ignored SIGTERM) goes too, as run-ci's endGroup does.
    clearTimeout(limit);
    clearTimeout(kill);
    stop('SIGKILL');
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    const verdict = timedOut ? `TIMED OUT at ${LIMIT_MS / 1000} s` : code === 0 ? 'ok' : 'FAILED';
    process.stdout.write(`${output}\n# ${verdict} ${label} in ${seconds} s\n`);
    done({ label, verdict, passed: !timedOut && code === 0 });
  });
});

// Figma Chrome runs first, so their one-at-a-time chain starts while the rest share the other places.
const queue = [...runs.filter(({ chrome }) => chrome), ...runs.filter(({ chrome }) => !chrome)];
const results = [];
await new Promise((finish) => {
  let running = 0;
  let chromeRunning = false;
  const pump = () => {
    while (running < CONCURRENCY) {
      const index = queue.findIndex(({ chrome }) => !(chrome && chromeRunning));
      if (index < 0) break;
      const [item] = queue.splice(index, 1);
      running += 1;
      if (item.chrome) chromeRunning = true;
      run(item).then((result) => {
        running -= 1;
        if (item.chrome) chromeRunning = false;
        results.push(result);
        pump();
      });
    }
    if (running === 0 && queue.length === 0) finish();
  };
  pump();
});
const failed = results.filter(({ passed }) => !passed);
for (const { label, verdict } of failed) console.log(`# ${verdict} ${label}`);
console.log(`# ${runs.length - failed.length} of ${runs.length} runs passed`);
process.exitCode = failed.length ? 1 : 0;
