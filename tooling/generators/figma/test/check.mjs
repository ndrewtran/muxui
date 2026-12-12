/*
 * The package check: every test file, and a file with a `// ci-shards: n`
 * header as n runs with MUXUI_TEST_SHARD=i/n, as CI and `pnpm verify` run it,
 * so a value parity group stays within its per-test limit. Runs go a few at
 * a time; each run's output is printed when it ends, and the check fails if
 * any run fails.
 */
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const folder = import.meta.dirname;
// Browser runs share the machine; more at once makes each slower than its limit allows.
const CONCURRENCY = 3;

const runs = [];
for (const file of (await readdir(folder)).filter((name) => name.endsWith('.test.mjs')).sort()) {
  const header = (await readFile(join(folder, file), 'utf8')).split('\n').filter((line) => line.startsWith('//'));
  const shards = Number(header.map((line) => /^\/\/\s*ci-shards:\s*(\d+)$/u.exec(line)?.[1]).find(Boolean) ?? 1);
  for (let shard = 1; shard <= shards; shard += 1) runs.push({ file, shard: shards > 1 ? `${shard}/${shards}` : undefined });
}

const run = ({ file, shard }) => new Promise((done) => {
  const started = Date.now();
  const env = { ...process.env, ...(shard ? { MUXUI_TEST_SHARD: shard } : {}) };
  const child = spawn(process.execPath, ['--test', join(folder, file)], { cwd: join(folder, '..'), env });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.on('close', (code) => {
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    process.stdout.write(`${output}\n# ${code === 0 ? 'ok' : 'FAILED'} ${file}${shard ? ` (shard ${shard})` : ''} in ${seconds} s\n`);
    done(code === 0);
  });
});

const queue = [...runs];
const results = await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  const passed = [];
  while (queue.length) passed.push(await run(queue.shift()));
  return passed;
}));
const failed = results.flat().filter((passed) => !passed).length;
console.log(`# ${runs.length - failed} of ${runs.length} runs passed`);
process.exitCode = failed ? 1 : 0;
