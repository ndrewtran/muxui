import assert from 'node:assert/strict';

const elapsed = (run) => {
  const started = performance.now();
  const result = run();
  return { result, time: performance.now() - started };
};

/**
 * Checks that work grows linearly with its input, by timing it at `small` and at ten times that in this process, rather
 * than against a deadline a slow or busy machine can miss. `prepare(size)` builds the input untimed and returns the work
 * to time. Linear work takes about ten times as long at ten times the size and quadratic work about a hundred, so the
 * check fails above `limit` times. The small run is warmed up and timed as the best of three, and counts as at least
 * `floor` ms, so a tiny timing does not divide by noise. A machine under load can slow one run and not the other, so a
 * pair over the limit is timed again, up to three times; a quadratic step fails every time. Returns the large run's result.
 */
export function assertLinearTime(label, prepare, small, { limit = 40, floor = 20 } = {}) {
  const smallRun = prepare(small);
  const largeRun = prepare(small * 10);
  smallRun();
  const ratios = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let base = Infinity;
    for (let repeat = 0; repeat < 3; repeat += 1) base = Math.min(base, elapsed(smallRun).time);
    const { result, time } = elapsed(largeRun);
    const ratio = time / Math.max(base, floor);
    if (ratio <= limit) return result;
    ratios.push(`${Math.round(time)} ms against ${Math.round(base)} ms`);
  }
  assert.fail(`${label}: ten times the input took over ${limit} times as long, each time: ${ratios.join('; ')}`);
}
