import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

/** How long one setup step or child process a test helper starts may run by default, so a hung one fails by name. */
export const STEP_TIMEOUT_MS = 30_000;

/**
 * Runs a setup step (`pnpm pack`, `pnpm install`, `tar`) to completion and returns its stdout. Its stderr, and its stdout
 * unless `captureStdout` is set, stream to the test's stderr as it runs, so a slow or failing step shows its progress.
 * A non-zero exit, or outliving `timeout`, fails with the command's name; a captured stdout is part of that message,
 * since `pnpm pack --json` reports its errors there.
 */
export function runStep(command, args, { cwd, captureStdout = false, timeout = STEP_TIMEOUT_MS } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', captureStdout ? 'pipe' : 2, 2],
    timeout,
  });
  const outcome = result.error?.code === 'ETIMEDOUT'
    ? `did not finish within ${timeout / 1000} s`
    : result.error?.message ?? `exit ${result.status}${result.signal ? `, signal ${result.signal}` : ''}`;
  const output = captureStdout ? `; its stderr is above and its stdout was:\n${result.stdout?.trimEnd() ?? ''}` : '; its output is above';
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed (${outcome})${output}`);
  return result.stdout;
}
