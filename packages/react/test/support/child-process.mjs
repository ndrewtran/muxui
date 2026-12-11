// Every child process a unit test starts has a deadline, so a child that hangs fails with its command line instead of
// holding the test run until something outside it is killed. `runChild` is the usual way; `runTsc` in
// declaration-surface.mjs and the `git ls-files` calls in styling-reference and styling-tokens pass CHILD_TIMEOUT_MS
// themselves.
import { spawnSync } from 'node:child_process';

/**
 * How long any one child process a unit test starts may run. The slowest seen, a full reference probe compile during
 * the whole package run on a heavily loaded machine, took 28 s, so only a child that hangs reaches this.
 */
export const CHILD_TIMEOUT_MS = 90_000;

/**
 * `spawnSync(command, args, options)` with `encoding: 'utf8'` by default and always the deadline. A child that could not
 * start, ran past the deadline or was stopped by a signal throws, naming its command and holding what it printed
 * before it stopped; any other result is returned for the caller to check.
 */
export function runChild(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options, timeout: CHILD_TIMEOUT_MS });
  if (result.error === undefined && result.signal === null) return result;
  const label = [command, ...args].join(' ').replace(/\s+/gu, ' ').slice(0, 200);
  const reason = result.error?.code === 'ETIMEDOUT' ? `did not finish within ${CHILD_TIMEOUT_MS / 1000} s` : result.error ? `did not run: ${result.error.message}` : `was stopped by ${result.signal}`;
  throw new Error(`${label} ${reason}\n${result.stdout ?? ''}\n${result.stderr ?? ''}`.trimEnd(), { cause: result.error });
}
