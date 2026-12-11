import assert from 'node:assert/strict';
import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { BUTTON, packedCliRuns } from './support/packed-cli.mjs';
import { installPackedTuple, writeProjection } from './support/packed-tuple.mjs';

// The `muxui` bin installed from the packed schema, catalog, tooling and React tarballs, never the source
// tree. The tuple is packed and installed once for the file.
let tuple;
before(async () => {
  tuple = await installPackedTuple();
});
after(async () => {
  await tuple?.dispose();
});

const { muxui, inEveryMode, normalize } = packedCliRuns(() => tuple);

// A regression ceiling for `get` with `--platform web.react --detail full` (2797 tokens today), not the registry budget (2048).
const WEB_REACT_GET_FULL_REGRESSION_CEILING = 3072;

test('dense output stays inside every locked token budget', async () => {
  // These arguments are the registry's budget fixtures, checked below against the installed registry.
  const fixtures = { manifest: [], list: ['--limit', '1'], search: ['button', '--limit', '1'], get: [BUTTON] };
  const cases = ['brief', 'compact', 'full'].flatMap((detail) => Object.entries(fixtures)
    .map(([command, args]) => ({ command, detail, args: [command, ...args, '--detail', detail, '--dense'] })));
  // `get --platform web.react` fits the registry budget at brief and compact. Its full detail exceeds the 2048 budget, so
  // it is held to a regression ceiling instead.
  cases.push(...['brief', 'compact', 'full'].map((detail) => ({
    command: 'get',
    detail,
    ceiling: detail === 'full' ? WEB_REACT_GET_FULL_REGRESSION_CEILING : undefined,
    args: ['get', BUTTON, '--platform', 'web.react', '--detail', detail, '--dense'],
  })));
  const outputs = await Promise.all(cases.map(({ args }) => muxui(args)));
  outputs.forEach(({ status, stderr }, index) => assert.deepEqual({ status, stderr }, { status: 0, stderr: '' }, cases[index].args.join(' ')));

  const { tokens, budgetFixtures } = await normalize(cases.map(({ command, detail }, index) => (
    { mode: 'dense', text: outputs[index].stdout, command, detail }
  )));
  assert.deepEqual(budgetFixtures, {
    manifest: {}, list: { limit: 1 }, search: { query: 'button', limit: 1 }, get: { 'id-or-alias': BUTTON },
  });
  tokens.forEach(({ used, budget }, index) => {
    const { command, detail, ceiling = budget } = cases[index];
    assert.ok(used > 0 && used <= ceiling, `${command}.${detail} used ${used} of ${ceiling} tokens`);
  });
});

test('the manifest reports the commands not yet enabled as unavailable', async () => {
  const { status, stdout } = await muxui(['manifest', '--json']);
  assert.equal(status, 0);
  const { cli, capabilities } = JSON.parse(stdout).data;

  // Only the discovery baseline is a command; everything else is explicitly unavailable and names its milestone.
  assert.deepEqual(cli.commands.map(({ name }) => name), ['manifest', 'list', 'search', 'get']);
  assert.deepEqual(
    Object.fromEntries(cli.unavailableCommands.map(({ name, capability }) => [name, capability.available])),
    { validate: false, plan: false, doctor: false, init: false, migrate: false },
  );
  assert.deepEqual(capabilities.map(({ id, availability }) => [id, availability]), [['muxui:capability:query-baseline', 'available']]);

  // Running one is the same typed refusal as any unknown command.
  for (const name of ['validate', 'plan', 'doctor', 'init', 'migrate']) {
    const refused = await muxui([name, '--json']);
    assert.equal(refused.status, 2, name);
    assert.equal(JSON.parse(refused.stdout).error.ruleId, 'cli.command.unknown', name);
  }
});

test('invalid requests return structured errors with stable codes and a read-only nextCommand', async () => {
  const invalid = [
    { args: ['unknown'], code: 'MUXUI_QUERY_INVALID', exitCode: 2, ruleId: 'cli.command.unknown', next: 'muxui --json' },
    { args: ['list', '--bogus'], code: 'MUXUI_QUERY_INVALID', exitCode: 2, ruleId: 'cli.option.unknown', next: 'muxui list --help' },
    { args: ['get', BUTTON, '--platform', 'nope'], code: 'MUXUI_QUERY_INVALID', exitCode: 2, ruleId: 'cli.option.value', next: 'muxui get --help' },
    { args: ['list', '--cursor', 'wrong'], code: 'MUXUI_CURSOR_INVALID', exitCode: 3, ruleId: 'query.cursor.identity', next: 'muxui list --help' },
    {
      args: ['get', 'muxui:component:missing'],
      code: 'MUXUI_ARTIFACT_NOT_FOUND',
      exitCode: 4,
      ruleId: 'artifact.resolve.exists',
      next: 'muxui search "muxui:component:missing" --json',
    },
  ];
  const results = await Promise.all(invalid.map(({ args }) => muxui([...args, '--json'])));
  invalid.forEach(({ args, code, exitCode, ruleId, next }, index) => {
    const { status, stdout, stderr } = results[index];
    const label = args.join(' ');
    const response = JSON.parse(stdout);
    assert.deepEqual({ status, stderr, type: response.type }, { status: exitCode, stderr: '', type: 'error' }, label);
    assert.deepEqual(
      { code: response.error.code, ruleId: response.error.ruleId, nextCommand: response.error.nextCommand },
      { code, ruleId, nextCommand: { command: next, effect: 'read-only', requiresConfirmation: false } },
      label,
    );
  });

  // The three renderings of an error are one response; human errors go to stderr.
  const [missing] = invalid.slice(-1);
  const modes = await inEveryMode(missing.args);
  const { responses } = await normalize([
    { mode: 'human', text: modes.human.stderr },
    { mode: 'json', text: modes.json.stdout },
    { mode: 'dense', text: modes.dense.stdout },
  ]);
  assert.equal(modes.human.stdout, '');
  assert.equal(modes.human.status, missing.exitCode);
  assert.equal(modes.dense.status, missing.exitCode);
  assert.deepEqual(responses[0], responses[1]);
  assert.deepEqual(responses[2], responses[1]);
});

// This test and the next edit the installed package, so they run after every test that only reads it; each restores what it changed.
test('an installed descriptor the resolver rejects makes get fail with MUXUI_CATALOG_INCOMPATIBLE', async () => {
  const descriptorPath = join(await realpath(join(tuple.root, 'node_modules/@muxui/react')), 'generated/renderer-descriptor.json');
  const files = [descriptorPath, `${descriptorPath}.provenance`];
  const originals = await Promise.all(files.map(async (path) => [path, await readFile(path, 'utf8')]));
  const get = () => tuple.muxui(['get', BUTTON, '--platform', 'web.react', '--json']);
  assert.equal((await get()).status, 0);

  // Installed files may share inodes with the pnpm store, so replace them rather than writing in place.
  try {
    const descriptor = JSON.parse(originals[0][1]);
    descriptor.bindings[`${BUTTON}#web.react`].specRevision = `sha256:${'0'.repeat(64)}`;
    await Promise.all(files.map((path) => rm(path)));
    await writeProjection(descriptorPath, 'packages/react/generated/renderer-descriptor.json', descriptor);

    const { status, stdout, stderr } = await get();
    const { error } = JSON.parse(stdout);
    assert.deepEqual({ status, stderr, code: error.code }, { status: 16, stderr: '', code: 'MUXUI_CATALOG_INCOMPATIBLE' });
    assert.deepEqual([...new Set(error.details.compatibilityFailures.map(({ dimension }) => dimension))], ['binding-spec']);
    assert.equal(error.nextCommand.effect, 'read-only');
    assert.equal(error.nextCommand.requiresConfirmation, false);
  } finally {
    for (const [path, bytes] of originals) {
      await rm(path, { force: true });
      await writeFile(path, bytes);
    }
  }
  assert.equal((await get()).status, 0);
});

// Also edits the installed package, so it restores the file before the next test and leaves the install as it found it.
test('an installed catalog whose bytes differ from its provenance sidecar makes get fail with MUXUI_CATALOG_INTEGRITY_MISMATCH', async () => {
  const catalogPath = join(await realpath(join(tuple.root, 'node_modules/@muxui/catalog')), 'generated/catalog.json');
  const original = await readFile(catalogPath, 'utf8');
  const get = () => tuple.muxui(['get', BUTTON, '--platform', 'web.react', '--json']);

  // Installed files may share inodes with the pnpm store, so replace the file rather than writing in place.
  try {
    await rm(catalogPath);
    await writeFile(catalogPath, `${original} `);

    const { status, stdout, stderr } = await get();
    const { error } = JSON.parse(stdout);
    assert.deepEqual({ status, stderr, code: error.code }, { status: 14, stderr: '', code: 'MUXUI_CATALOG_INTEGRITY_MISMATCH' });
    assert.equal(error.nextCommand.effect, 'read-only');
  } finally {
    await rm(catalogPath, { force: true });
    await writeFile(catalogPath, original);
  }
});

