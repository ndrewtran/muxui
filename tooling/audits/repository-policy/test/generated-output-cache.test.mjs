import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import {
  generatedOutputDirectories,
  generationInputKey,
  generationInputs,
  manifestPath,
  outputManifest,
  restoredOutputMatches,
} from '../src/generated-output-cache.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const workflow = readFileSync(resolve(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');

/** The `- name:` or `- uses:` step blocks of the run job, by their first line. */
const steps = workflow.split(/\n(?= {6}- )/u);
const step = (name) => {
  const found = steps.find((block) => block.includes(`name: ${name}\n`));
  assert.ok(found, `ci.yml has a "${name}" step`);
  return found;
};

test('ci.yml restores generated output by exact key before Generate and saves it straight after', () => {
  const restore = step('Restore generated output');
  assert.match(restore, /uses: actions\/cache\/restore@v4\n/u);
  assert.match(restore, /path: \$\{\{ steps\.generated-key\.outputs\.paths \}\}\n/u);
  assert.match(restore, /key: \$\{\{ steps\.generated-key\.outputs\.key \}\}/u);
  assert.doesNotMatch(restore, /restore-keys/u, 'a prefix restore could return stale output');

  const generate = step('Generate');
  assert.match(generate, /id: generate\n/u);
  assert.match(generate, /RESTORED: \$\{\{ steps\.generated-restore\.outputs\.cache-hit \}\}/u);
  assert.match(generate, /run: node tooling\/audits\/repository-policy\/src\/generated-output-cache\.mjs generate\n/u);
  assert.doesNotMatch(generate, /\n {8}if:/u, 'every check step requires a successful Generate step');

  const save = step('Save generated output');
  assert.match(save, /uses: actions\/cache\/save@v4\n/u);
  assert.match(save, /if: steps\.generated-key\.outputs\.key != '' && steps\.generate\.outputs\.save == 'true' && /u);
  assert.match(save, /path: \$\{\{ steps\.generated-key\.outputs\.paths \}\}\n/u);

  const order = ['Generated output key', 'Restore generated output', 'Generate', 'Save generated output', 'Package checks']
    .map((name) => steps.indexOf(step(name)));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('generated output directories are the ignored generated roots', () => {
  const ignored = readFileSync(resolve(repositoryRoot, '.gitignore'), 'utf8')
    .split('\n')
    .filter((line) => /^\/.+\/generated\/$/u.test(line))
    .map((line) => line.slice(1, -1));
  assert.deepEqual([...generatedOutputDirectories].sort(), ignored.sort());
});

/** The relative specifiers a module imports or re-exports, statically or by a literal dynamic import. */
function relativeImports(path) {
  let source = readFileSync(resolve(repositoryRoot, path), 'utf8');
  if (/\.tsx?$/u.test(path)) source = stripTypeScriptTypes(source);
  const specifiers = [];
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (/^(?:Import|ExportNamed|ExportAll)Declaration$|^ImportExpression$/u.test(node.type) && typeof node.source?.value === 'string') {
      specifiers.push(node.source.value);
    }
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object') visit(child);
    }
  };
  visit(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }));
  return specifiers.filter((specifier) => specifier.startsWith('./') || specifier.startsWith('../'));
}

// Static imports only; file reads are covered by keying whole directories.
test('every repository module a generator imports is under a cache key input', () => {
  const entries = [
    ...readdirSync(resolve(repositoryRoot, 'packages'))
      .map((name) => `packages/${name}/src/generate.mjs`)
      .filter((path) => spawnSync('git', ['ls-files', '--error-unmatch', path], { cwd: repositoryRoot }).status === 0),
    'apps/react-storybook/src/generate-stories.mjs',
  ];
  assert.ok(entries.length >= 5);
  const covered = (path) => generationInputs.some((input) => path === input || path.startsWith(`${input}/`));
  const seen = new Set();
  const pending = [...entries];
  while (pending.length > 0) {
    const path = pending.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    assert.ok(covered(path), `${path} is imported by generation but is not a cache key input`);
    if (!/\.(?:mjs|js|ts|tsx)$/u.test(path)) continue;
    for (const specifier of relativeImports(path)) {
      pending.push(relative(repositoryRoot, resolve(repositoryRoot, dirname(path), specifier)).replaceAll('\\', '/'));
    }
  }
  assert.ok(seen.has('tooling/audits/repository-policy/src/policy.mjs'));
});

function git(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}

async function write(root, path, text) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}

async function commit(root, files) {
  for (const [path, text] of Object.entries(files)) await write(root, path, text);
  git(root, 'add', '--all');
  git(root, '-c', 'user.name=Mux UI fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture');
}

test('the key changes with any generation input and the workspace set, and with nothing else', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-generated-output-key-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  git(root, 'init', '--quiet');
  // Every input exists; a directory input gets one file.
  await commit(root, Object.fromEntries(generationInputs.map((path) => [/\.[a-z]+$|^\.[a-z-]+$|^package\.json$/u.test(path) ? path : `${path}/index.mjs`, `${path}\n`])));
  const first = generationInputKey(root);
  assert.match(first, new RegExp(`^generated-output-${process.platform}-${process.arch}-node${process.versions.node}-[0-9a-f]{64}$`, 'u'));
  assert.equal(generationInputKey(root), first);

  await commit(root, { 'docs/notes.md': 'unrelated\n', 'apps/docs/src/page.astro': 'unrelated\n', 'tooling/audits/repository-policy/test/a.test.mjs': '\n' });
  assert.equal(generationInputKey(root), first, 'paths generation never reads leave the key alone');

  const changes = [
    { 'catalog/components/button/component.json': '{}\n' },
    { 'packages/react/test/support/new.mjs': '\n' },
    { 'pnpm-lock.yaml': 'changed\n' },
    { 'tooling/audits/repository-policy/src/policy.mjs': 'changed\n' },
    { 'apps/docs/package.json': '{"name":"@muxui/docs"}\n' },
  ];
  const keys = new Set([first]);
  for (const files of changes) {
    await commit(root, files);
    keys.add(generationInputKey(root));
  }
  assert.equal(keys.size, changes.length + 1, 'each input change gives a new key');
});

test('restored output is accepted only when it matches its manifest exactly', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'muxui-generated-output-manifest-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(await restoredOutputMatches(root), false, 'nothing restored');

  for (const directory of generatedOutputDirectories) await write(root, `${directory}/nested/output.json`, `${directory}\n`);
  assert.equal(await restoredOutputMatches(root), false, 'no manifest');

  const manifest = await outputManifest(root);
  assert.equal(Object.keys(manifest).length, generatedOutputDirectories.length);
  await write(root, manifestPath, JSON.stringify(manifest));
  assert.equal(await restoredOutputMatches(root), true);

  const [first] = Object.keys(manifest);
  await write(root, first, 'tampered\n');
  assert.equal(await restoredOutputMatches(root), false, 'changed bytes');
  await write(root, first, `${first.split('/nested/')[0]}\n`);
  assert.equal(await restoredOutputMatches(root), true);

  await write(root, `${generatedOutputDirectories[0]}/extra.json`, '{}\n');
  assert.equal(await restoredOutputMatches(root), false, 'an extra file');
  await rm(join(root, generatedOutputDirectories[0], 'extra.json'));

  await rm(join(root, generatedOutputDirectories[1]), { recursive: true });
  assert.equal(await restoredOutputMatches(root), false, 'a missing directory');

  await write(root, manifestPath, '{"truncated');
  assert.equal(await restoredOutputMatches(root), false, 'a corrupt manifest');
});
