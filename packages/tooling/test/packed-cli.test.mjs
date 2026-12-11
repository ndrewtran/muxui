import assert from 'node:assert/strict';
import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { after, before, test } from 'node:test';
import { BUTTON, MODES, packedCliRuns, reportedAs, reportedVersions } from './support/packed-cli.mjs';
import { installPackedTuple } from './support/packed-tuple.mjs';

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

// Each case is a CLI invocation and the catalog API request it stands for.
const DISCOVERY = [
  { name: 'manifest-brief', args: ['manifest', '--detail', 'brief'], request: { detail: 'brief' } },
  {
    name: 'list-brief',
    args: ['list', 'component', '--platform', 'web.react', '--detail', 'brief', '--limit', '2'],
    request: { kind: 'component', platform: 'web.react', detail: 'brief', limit: 2, purpose: null, cursor: null, uses: null },
  },
  {
    name: 'search-brief',
    args: ['search', 'button', '--platform', 'web.react', '--detail', 'brief', '--limit', '2'],
    request: { query: 'button', platform: 'web.react', detail: 'brief', limit: 2, purpose: null, cursor: null, uses: null },
  },
  {
    name: 'get-compact',
    args: ['get', BUTTON, '--platform', 'web.react', '--detail', 'compact'],
    request: { id: BUTTON, platform: 'web.react', detail: 'compact', purpose: null, section: null },
  },
].map((discovery) => ({ ...discovery, command: discovery.args[0], detail: discovery.request.detail }));

// Runs inside the consumer, so every import below is the installed package.
const REFERENCE = `
  import { join } from 'node:path';
  import { pathToFileURL } from 'node:url';
  import * as catalog from '@muxui/catalog';
  // The pnpm adapter is internal to tooling, so it is loaded by path rather than through the export map.
  const { resolvePnpmProjectCatalog } = await import(
    pathToFileURL(join(process.cwd(), 'node_modules/@muxui/tooling/src/pnpm-adapter.mjs')).href
  );
  const operations = { manifest: 'getManifest', list: 'listArtifacts', search: 'searchArtifacts', get: 'getArtifact' };
  console.log(JSON.stringify(input.map(({ command, request }) => {
    const resolved = resolvePnpmProjectCatalog({
      platform: request.platform ?? null,
      artifact: command === 'get' ? request.id : null,
      filterBindings: command === 'list' || command === 'search',
    });
    if (resolved.type !== 'success') throw new Error(JSON.stringify(resolved));
    return {
      project: resolved.api[operations[command]](request),
      plain: catalog[operations[command]](request),
    };
  })));
`;

function once(make) {
  let value;
  return () => (value ??= make());
}

/** The discovery cases run in every mode; a success writes JSON or dense text to stdout and nothing to stderr. */
const discover = once(() => Promise.all(DISCOVERY.map(async (discovery) => {
  const outputs = await inEveryMode(discovery.args);
  for (const [mode, { status, stderr }] of Object.entries(outputs)) {
    assert.deepEqual({ mode, status, stderr }, { mode, status: 0, stderr: '' }, discovery.name);
  }
  assert.equal(outputs.json.stdout.trimEnd().split('\n').length, 1, `${discovery.name} JSON is one value`);
  return { ...discovery, outputs };
})));

test('the muxui bin and every package it reads are the installed tarballs', async () => {
  const modules = await realpath(join(tuple.root, 'node_modules'));
  const inside = (path) => path.startsWith(`${modules}${sep}`);
  const installed = async (name) => realpath(join(modules, name));

  for (const name of ['@muxui/catalog', '@muxui/react', '@muxui/tooling']) {
    const root = await installed(name);
    assert.ok(inside(root), `${name} resolves outside the consumer: ${root}`);
    assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, tuple.versions[name]);
  }
  // Tooling reads the packed schema next to it, not the checkout's.
  assert.ok(inside(await realpath(join(await installed('@muxui/tooling'), '../schema'))));

  const tooling = await installed('@muxui/tooling');
  const { bin } = JSON.parse(await readFile(join(tooling, 'package.json'), 'utf8'));
  const binPath = await realpath(join(tooling, bin.muxui));
  assert.ok(inside(binPath));
  const shim = await readFile(join(modules, '.bin/muxui'), 'utf8');
  assert.ok(shim.includes(`../${relative(modules, binPath).split(sep).join('/')}`), 'the .bin shim runs the installed bin');

  // The CLI read the installed tuple: project-local authority over the installed catalog and renderer versions.
  const get = (await discover()).find(({ name }) => name === 'get-compact');
  const { resolution } = JSON.parse(get.outputs.json.stdout).meta;
  assert.deepEqual(
    { authority: resolution.authority, catalogSource: resolution.catalogSource, compatibility: resolution.compatibility },
    { authority: 'installed-local', catalogSource: 'project', compatibility: 'exact' },
  );
  assert.deepEqual(resolution.targetPackages, {
    '@muxui/catalog': tuple.versions['@muxui/catalog'],
    '@muxui/react': tuple.versions['@muxui/react'],
  });
});

test('responses, the manifest, and help report the installed tooling version', async () => {
  const version = tuple.versions['@muxui/tooling'];
  assert.deepEqual(await reportedVersions(muxui), reportedAs(version));
});

test('list, search, and get discover and retrieve the installed React tuple', async () => {
  const react = await realpath(join(tuple.root, 'node_modules/@muxui/react'));
  const { bindings } = JSON.parse(await readFile(join(react, 'generated/renderer-descriptor.json'), 'utf8'));
  const ids = Object.keys(bindings).map((binding) => binding.split('#')[0]).sort();
  assert.ok(ids.includes(BUTTON));

  // Every component binding the installed descriptor carries is listed for the platform, and no other.
  const listed = await muxui(['list', 'component', '--platform', 'web.react', '--limit', '100', '--detail', 'brief', '--json']);
  assert.equal(listed.status, 0);
  assert.deepEqual(JSON.parse(listed.stdout).data.items.map(({ id }) => id).sort(), ids);

  const cases = Object.fromEntries((await discover()).map(({ name, outputs }) => [name, JSON.parse(outputs.json.stdout)]));
  assert.equal(cases['search-brief'].data.items[0].id, BUTTON);
  assert.equal(cases['get-compact'].data.artifact.id, BUTTON);
  assert.equal(cases['get-compact'].meta.platform, 'web.react');
  assert.match(cases['get-compact'].meta.revisions.bindingSpec, /^sha256:[0-9a-f]{64}$/u);
});

test('human, JSON, and dense output normalize to the catalog API response', async () => {
  const discovered = await discover();
  const references = await tuple.inConsumer(REFERENCE, discovered);
  const { responses } = await normalize(discovered.flatMap(({ command, detail, outputs }) => (
    Object.entries(outputs).map(([mode, { stdout }]) => ({ mode, text: stdout, command, detail }))
  )));

  discovered.forEach(({ name }, index) => {
    const { project, plain } = references[index];
    for (const [offset, mode] of Object.keys(MODES).entries()) {
      assert.deepEqual(responses[index * 3 + offset], project, `${name} ${mode}`);
    }
    // Project resolution adds installed-tuple authority; the artifact record is the catalog's own.
    if (name === 'get-compact') assert.deepEqual(project.data.artifact, plain.data.artifact);
  });
});

// Last, because it edits the installed package; it restores the file. Release preparation rewrites the packed version to an rc,
// and the CLI must report that one, not the version it was packed with.
test('a version rewritten in the installed package.json is the version the CLI reports', async () => {
  const manifestPath = join(await realpath(join(tuple.root, 'node_modules/@muxui/tooling')), 'package.json');
  const original = await readFile(manifestPath, 'utf8');
  const rewritten = '1.1.0-rc.2';
  assert.notEqual(JSON.parse(original).version, rewritten);

  // Installed files may share inodes with the pnpm store, so replace the file rather than writing in place.
  try {
    await rm(manifestPath);
    await writeFile(manifestPath, `${JSON.stringify({ ...JSON.parse(original), version: rewritten }, null, 2)}\n`);
    assert.deepEqual(await reportedVersions((args) => tuple.muxui(args)), reportedAs(rewritten));
  } finally {
    await rm(manifestPath, { force: true });
    await writeFile(manifestPath, original);
  }
});
