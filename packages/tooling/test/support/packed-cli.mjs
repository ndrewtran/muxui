export const BUTTON = 'muxui:component:button';
export const MODES = { human: [], json: ['--json'], dense: ['--dense'] };

const NORMALIZE = `
  import { countTokens, parseDense, parseHuman, tokenBudgetFor } from '@muxui/tooling';
  import { commandRegistry } from '@muxui/tooling/registry';
  const parse = { json: JSON.parse, dense: parseDense, human: parseHuman };
  console.log(JSON.stringify({
    responses: input.map(({ mode, text }) => parse[mode](text)),
    tokens: input.map(({ mode, text, command, detail }) => (mode === 'dense' && command
      ? { used: countTokens(text), budget: tokenBudgetFor(commandRegistry, command, detail) }
      : null)),
    budgetFixtures: Object.fromEntries(commandRegistry.commands.map(({ name, budgetFixture }) => [name, budgetFixture])),
  }));
`;

/**
 * The runs the packed-CLI test files share over `currentTuple()`, the tuple their `before` hook installed. Tests that
 * only read the install share one run of each distinct invocation through `muxui`; a test that edits the install calls
 * `tuple.muxui` for fresh runs.
 */
export function packedCliRuns(currentTuple) {
  const invocations = new Map();
  function muxui(args) {
    const key = JSON.stringify(args);
    if (!invocations.has(key)) invocations.set(key, currentTuple().muxui(args));
    return invocations.get(key);
  }

  /** Runs `args` in each output mode and returns the three results by mode. */
  async function inEveryMode(args) {
    const results = await Promise.all(Object.values(MODES).map((flags) => muxui([...args, ...flags])));
    return Object.fromEntries(Object.keys(MODES).map((mode, index) => [mode, results[index]]));
  }

  /** Normalizes each rendering back to its response inside the consumer, with its dense token use. */
  const normalize = (renderings) => currentTuple().inConsumer(NORMALIZE, renderings);

  return { muxui, inEveryMode, normalize };
}

/** The tooling version `run` reports in response meta, in each manifest detail, and in the help title. */
export async function reportedVersions(run) {
  const [brief, compact, full, help] = await Promise.all([
    ...['brief', 'compact', 'full'].map((detail) => run(['manifest', '--detail', detail, '--json'])),
    run(['--help']),
  ]);
  const [briefResponse, compactResponse, fullResponse] = [brief, compact, full].map(({ stdout }) => JSON.parse(stdout));
  return {
    meta: [briefResponse, compactResponse, fullResponse].map(({ meta }) => meta.muxuiVersion),
    manifest: [briefResponse.data.cli.version, compactResponse.data.cli.cli.version, fullResponse.data.cli.cli.version],
    help: help.stdout.split('\n')[0],
  };
}

export const reportedAs = (version) => ({
  meta: [version, version, version],
  manifest: [version, version, version],
  help: `muxui ${version}`,
});
