import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

/** The longest one child process a test helper starts may run, kept under the 35 s a test file is given. */
export const STEP_TIMEOUT_MS = 30_000;

/**
 * Runs a setup step (`pnpm pack`, `pnpm install`, `tar`) to completion and returns its stdout. Its stderr, and its stdout
 * unless `captureStdout` is set, stream to the test's stderr as it runs, so a slow or failing step shows its progress.
 * A non-zero exit, or outliving STEP_TIMEOUT_MS, fails with the command's name.
 */
export function runStep(command, args, { cwd, captureStdout = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', captureStdout ? 'pipe' : 2, 2],
    timeout: STEP_TIMEOUT_MS,
  });
  const outcome = result.error?.message ?? `exit ${result.status}${result.signal ? `, signal ${result.signal}` : ''}`;
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed (${outcome}); its output is above`);
  return result.stdout;
}
