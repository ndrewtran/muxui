import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve as resolvePath } from 'node:path';
import test from 'node:test';
import { parseJsonStrict } from '@muxui/schema';
import { resolvePnpmProjectCatalog } from '../src/pnpm-adapter.mjs';
import { runCli } from '../src/cli.mjs';
import { packWorkspacePackage, writeProjection } from './support/packed-tuple.mjs';
import { writeJson } from './support/renderer-project.mjs';
import { runStep, STEP_TIMEOUT_MS } from './support/run-step.mjs';

// The local-resolver tests over a real @muxui/react, packed or from the workspace, apart so each file stays short.

const reactPackageRoot = resolvePath(import.meta.dirname, '../../react');

/**
 * A consumer that has only the tarball and the runtime `dependencies` and `peerDependencies` it declares, in a fresh
 * directory under the OS temp directory (no checkout `node_modules` above it). Each dependency is linked on its own
 * from the checkout's install, whose store layout resolves its transitive dependencies.
 */
async function createIsolatedConsumer(tarball) {
  const root = await mkdtemp(join(tmpdir(), 'muxui-packed-consumer-'));
  const modules = join(root, 'node_modules');
  const packageRoot = join(modules, '@muxui/react');
  await mkdir(packageRoot, { recursive: true });
  runStep('tar', ['-xzf', tarball, '-C', packageRoot, '--strip-components=1']);
  const { dependencies = {}, peerDependencies = {} } = parseJsonStrict(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  for (const name of Object.keys({ ...dependencies, ...peerDependencies })) {
    await mkdir(dirname(join(modules, name)), { recursive: true });
    await symlink(await realpath(join(reactPackageRoot, 'node_modules', name)), join(modules, name));
  }
  await writeJson(join(root, 'package.json'), { type: 'module' });
  return root;
}

/** Imports each `[specifier, names]` from the consumer through Node's own resolution, reporting missing names or the import error. */
function importFromConsumer(root, checks) {
  const script = `
    const report = [];
    for (const [specifier, names] of ${JSON.stringify(checks)}) {
      try {
        const loaded = await import(specifier);
        report.push({ specifier, missing: names.filter((name) => loaded[name] === undefined) });
      } catch (error) {
        report.push({ specifier, error: error.code, message: error.message });
      }
    }
    console.log(JSON.stringify(report));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8', timeout: STEP_TIMEOUT_MS });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split('\n').at(-1));
}

/**
 * A pnpm project over this repository's own generated catalog, copied as an installed package is, and a `@muxui/react`
 * linked from `rendererRoot`. Nothing about the release tuple is fixture data: the catalog's own release record lists
 * the renderer's bindings, and the descriptor under test is the one at `rendererRoot`.
 */
async function createReactProject(fixtureRoot, rendererRoot) {
  const catalogSource = resolvePath(import.meta.dirname, '../../catalog/generated');
  const catalogRoot = join(fixtureRoot, 'catalog');
  await mkdir(join(catalogRoot, 'generated'), { recursive: true });

  const manifest = parseJsonStrict(await readFile(join(rendererRoot, 'package.json'), 'utf8'));
  const bundle = parseJsonStrict(await readFile(join(catalogSource, 'catalog.json'), 'utf8'));
  const identity = parseJsonStrict(await readFile(join(catalogSource, 'catalog-package.json'), 'utf8'));
  // The canonical binding set is the release record's, and each binding's module is its packed binding record's.
  const contract = JSON.parse((await readFile(join(rendererRoot, 'generated/r1-6-contract.json'), 'utf8'))
    .split('\n').filter((line) => !line.startsWith('// @generated-')).join('\n'));
  const moduleOf = new Map(contract.components.map(({ binding, module }) => [binding, module]));
  const nameOf = new Map(bundle.artifacts.map(({ id, name }) => [`${id}#web.react`, name]));
  const canonical = identity.releaseManifest.bindings
    .map(({ binding }) => {
      const module = moduleOf.get(binding);
      assert.ok(module, `${binding} has a binding record`);
      const name = nameOf.get(binding);
      return { binding, module, name, export: `${manifest.name}${module === '.' ? '' : module.slice(1)}#${name}` };
    })
    .sort((left, right) => compareBindings(left.binding, right.binding));

  await writeJson(join(fixtureRoot, 'package.json'), {
    name: 'react-packed-fixture',
    version: '1.0.0',
    private: true,
    packageManager: 'pnpm@10.33.0',
    dependencies: { '@muxui/catalog': 'workspace:*', [manifest.name]: `link:./${relative(fixtureRoot, rendererRoot)}` },
  });
  await writeFile(join(fixtureRoot, 'pnpm-workspace.yaml'), 'packages:\n  - catalog\n');
  await writeJson(join(catalogRoot, 'package.json'), {
    name: '@muxui/catalog',
    version: identity.version,
    private: true,
    muxUi: { catalogPackage: './generated/catalog-package.json' },
  });
  for (const file of ['catalog.json', 'catalog-package.json']) {
    for (const name of [file, `${file}.provenance`]) await cp(join(catalogSource, name), join(catalogRoot, 'generated', name));
  }
  runStep('pnpm', ['install', '--offline', '--ignore-scripts'], { cwd: fixtureRoot });
  return { path: relative(process.cwd(), fixtureRoot).split('\\').join('/'), manifest, canonical };
}

/** The same project over the packed `@muxui/react`: `pnpm pack` output extracted with its manifest untouched. */
async function createPackedReactProject(fixtureRoot) {
  const packedRoot = join(fixtureRoot, 'renderer');
  await mkdir(packedRoot);
  const tarball = packWorkspacePackage('react', fixtureRoot);
  runStep('tar', ['-xzf', tarball, '-C', packedRoot, '--strip-components=1']);
  const project = await createReactProject(fixtureRoot, packedRoot);

  const descriptorFile = 'generated/renderer-descriptor.json';
  const originals = Object.fromEntries(await Promise.all([descriptorFile, `${descriptorFile}.provenance`].map(
    async (file) => [file, await readFile(join(packedRoot, file), 'utf8')],
  )));
  return {
    ...project,
    tarball,
    descriptor: parseJsonStrict(originals[descriptorFile]),
    /** Replaces the packed descriptor with `value`, under a provenance sidecar that matches it. */
    writeDescriptor: (value) => writeProjection(
      join(packedRoot, descriptorFile),
      'packages/react/generated/renderer-descriptor.json',
      value,
    ),
    async restoreDescriptor() {
      for (const [file, text] of Object.entries(originals)) await writeFile(join(packedRoot, file), text);
    },
    dropPointer: () => {
      const { muxUi: _pointer, ...withoutPointer } = project.manifest;
      return writeJson(join(packedRoot, 'package.json'), withoutPointer);
    },
  };
}

function compareBindings(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

test('E-G0.4 pnpm adapter reads the packed @muxui/react renderer descriptor', async () => {
  await mkdir(join(process.cwd(), 'fixtures'), { recursive: true });
  const fixtureRoot = await mkdtemp(join(process.cwd(), 'fixtures/.g0-4-react-packed-'));
  let consumer;
  try {
    const fixture = await createPackedReactProject(fixtureRoot);
    const { canonical, descriptor, manifest, path: project } = fixture;
    const bindings = canonical.map(({ binding }) => binding);

    // The packed descriptor describes exactly the bindings the catalog's own release record lists, and the packed
    // manifest points at it. The descriptor names no catalog release.
    assert.ok(bindings.length > 0);
    assert.equal(manifest.muxUi.rendererDescriptor, './generated/renderer-descriptor.json');
    assert.deepEqual(Object.keys(descriptor.bindings).sort(compareBindings), bindings);
    assert.equal(Object.hasOwn(descriptor, 'releaseProvenance'), false);

    // Every indexed export loads through the public specifiers (the package root and each subpath a binding uses),
    // by Node's own resolution of the export map, in a consumer that has only the tarball and its declared dependencies.
    const checks = new Map();
    for (const { export: identity, name } of canonical) {
      const [specifier] = identity.split('#');
      checks.set(specifier, [...(checks.get(specifier) ?? []), name]);
    }
    consumer = await createIsolatedConsumer(fixture.tarball);
    assert.deepEqual(
      importFromConsumer(consumer, [...checks]),
      [...checks.keys()].map((specifier) => ({ specifier, missing: [] })),
    );

    const resolved = resolvePnpmProjectCatalog({ project, bindings });
    assert.equal(resolved.type, 'success');
    assert.equal(
      resolved.api.getArtifact({
        id: 'muxui:component:button',
        platform: 'web.react',
        detail: 'compact',
        purpose: null,
        section: null,
      }).meta.resolution.targetPackages['@muxui/react'],
      manifest.version,
    );

    const compatibilityFailure = (dimension) => {
      const result = resolvePnpmProjectCatalog({ project, bindings });
      assert.equal(result.type, 'error');
      assert.equal(result.error.code, 'MUXUI_CATALOG_INCOMPATIBLE');
      assert.deepEqual(
        [...new Set(result.error.details.compatibilityFailures.map((failure) => failure.dimension))],
        [dimension],
      );
    };
    const mutated = (mutate) => {
      const value = structuredClone(descriptor);
      mutate(value);
      return fixture.writeDescriptor(value);
    };

    await mutated((value) => { value.extra = true; });
    assert.throws(() => resolvePnpmProjectCatalog({ project, bindings }), /MUXUI_RESOLVER_INPUT_INVALID: .* unknown field extra/u);

    await mutated((value) => { value.bindings[bindings[0]].specRevision = `sha256:${'0'.repeat(64)}`; });
    compatibilityFailure('binding-spec');
    await mutated((value) => { delete value.bindings[bindings[0]].specRevision; });
    compatibilityFailure('binding-spec');

    // An export identity the package's export map does not name hides the whole descriptor.
    await mutated((value) => { value.bindings[bindings[0]].export = '@muxui/react/unmapped#Button'; });
    compatibilityFailure('renderer-package');
    await mutated((value) => { delete value.bindings[bindings[0]].export; });
    compatibilityFailure('renderer-package');

    // A member of the package's export map that is not the binding's component: another real member, or none at all.
    for (const member of ['Slider', 'DefinitelyMissing']) {
      await mutated((value) => { value.bindings[bindings[0]].export = `${manifest.name}#${member}`; });
      compatibilityFailure('export');
    }

    await fixture.restoreDescriptor();
    assert.equal(resolvePnpmProjectCatalog({ project, bindings }).type, 'success');
    await fixture.dropPointer();
    compatibilityFailure('renderer-package');
  } finally {
    if (consumer) await rm(consumer, { recursive: true, force: true });
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

test('the real catalog resolves the workspace @muxui/react with no injected release bindings', async () => {
  await mkdir(join(process.cwd(), 'fixtures'), { recursive: true });
  const fixtureRoot = await mkdtemp(join(process.cwd(), 'fixtures/.react-workspace-'));
  try {
    const { canonical, manifest, path: project } = await createReactProject(fixtureRoot, reactPackageRoot);
    const button = runCli(['get', 'muxui:component:button', '--project', project, '--platform', 'web.react', '--json']);
    assert.equal(button.exitCode, 0);
    assert.equal(JSON.parse(button.stdout).meta.resolution.targetPackages['@muxui/react'], manifest.version);

    // Every binding the catalog lists resolves against the descriptor: its spec revision, digests and export member all agree.
    const everything = resolvePnpmProjectCatalog({ project, bindings: canonical.map(({ binding }) => binding) });
    assert.equal(everything.type, 'success');
    assert.ok(canonical.length > 1);

    // Project-wide discovery keeps the component now that the installed renderer provides its binding.
    const listed = JSON.parse(runCli(['list', '--project', project, '--platform', 'web.react', '--json']).stdout);
    assert.ok(listed.data.items.some(({ id }) => id === 'muxui:component:button'));
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});
