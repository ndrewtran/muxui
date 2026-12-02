// The CI cache of generated output (.github/workflows/ci.yml). Every CI job
// needs the same ignored generated directories; this module keys them by
// everything generation reads, so a job whose key was saved before restores them
// instead of generating, and any other job generates as before.
//
//   key       prints `key=` and `paths=` for $GITHUB_OUTPUT. Outside a clean Git
//             checkout it prints no key, and the job generates without the cache.
//   generate  with RESTORED=true, accepts the restored output only when it
//             matches the manifest written beside it; otherwise it removes the
//             generated directories and generates. After generating on a clean
//             tracked tree it writes the manifest and prints `save=true`.
//
// Restores are exact-key only, never a prefix match. The generation identity
// proof (generation-identity.mjs) generates in fresh worktrees and never reads
// this cache.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');

/** The ignored directories generation writes; the cache holds exactly these. */
export const generatedOutputDirectories = [
  'apps/react-storybook/.storybook/generated',
  'packages/catalog/generated',
  'packages/react/generated',
  'packages/schema/generated',
  'packages/tooling/generated',
];

/** Lists every restored file with its sha256; outside the generated directories, which reject unexpected files. */
export const manifestPath = 'node_modules/.cache/muxui-generated-output.json';

export const generationCommand = ['pnpm', '--recursive', '--sort', '--workspace-concurrency=1', '--if-present', 'run', 'generate'];

/**
 * Tracked paths whose committed content keys the cache: the toolchain, install
 * and checkout line-ending rules, the catalog, every package (sources, tracked generated files, and the
 * test support React's generator imports), the shared app modules and Storybook
 * sources the story generator reads, and the policy sources generation imports,
 * this module among them. Every workspace package.json joins them
 * (`workspacePackageManifests`), since the workspace set decides what runs.
 */
export const generationInputs = [
  '.gitattributes',
  '.node-version',
  '.npmrc',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'catalog',
  'packages',
  'apps/component-navigation.mjs',
  'apps/component-reference.mjs',
  'apps/guide-links.mjs',
  'apps/react-storybook',
  'tooling/audits/repository-policy/package.json',
  'tooling/audits/repository-policy/repository-policy.json',
  'tooling/audits/repository-policy/src',
];

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`MUXUI_GENERATED_CACHE_GIT_FAILED: git ${args.join(' ')}: ${result.stderr.trim()}`);
  return result.stdout;
}

function isCleanCheckout(root) {
  const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
  return !inside.error && inside.status === 0 && inside.stdout.trim() === 'true' && git(root, ['status', '--porcelain']) === '';
}

/** `<mode> <object> <path>` for every tracked package.json under apps/ and tooling/ (packages/ is an input already). */
function workspacePackageManifests(root) {
  return git(root, ['ls-tree', '-r', 'HEAD', '--', 'apps', 'tooling'])
    .split('\n')
    .filter((line) => line.endsWith('/package.json'));
}

/**
 * The cache key for HEAD: platform, architecture and exact Node version, then a
 * sha256 over each input's Git object id, the workspace manifests, and the
 * generation command. A missing input fails, so a moved input is renamed here.
 */
export function generationInputKey(root = repositoryRoot) {
  const hash = createHash('sha256');
  for (const path of generationInputs) hash.update(`${path}\t${git(root, ['rev-parse', `HEAD:${path}`]).trim()}\n`);
  for (const line of workspacePackageManifests(root)) hash.update(`${line}\n`);
  hash.update(`${generationCommand.join(' ')}\n`);
  return `generated-output-${process.platform}-${process.arch}-node${process.versions.node}-${hash.digest('hex')}`;
}

async function listFiles(root, directory) {
  const entries = await readdir(resolve(root, directory), { recursive: true, withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(resolve(root).length + 1).replaceAll('\\', '/'))
    .sort();
}

/** `{ path: sha256 }` for every file in the generated directories. */
export async function outputManifest(root = repositoryRoot) {
  const files = {};
  for (const directory of generatedOutputDirectories) {
    for (const path of await listFiles(root, directory)) {
      files[path] = createHash('sha256').update(await readFile(resolve(root, path))).digest('hex');
    }
  }
  return files;
}

/** True when the generated directories hold exactly the manifest's files and bytes. */
export async function restoredOutputMatches(root = repositoryRoot) {
  let recorded;
  try {
    recorded = JSON.parse(await readFile(resolve(root, manifestPath), 'utf8'));
  } catch {
    return false;
  }
  const actual = await outputManifest(root);
  const paths = Object.keys(actual);
  return paths.length > 0
    && paths.length === Object.keys(recorded).length
    && paths.every((path) => recorded[path] === actual[path]);
}

async function removeOutput(root) {
  for (const path of [...generatedOutputDirectories, manifestPath]) await rm(resolve(root, path), { recursive: true, force: true });
}

function writeOutputs(lines) {
  const text = `${lines.join('\n')}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text);
  else process.stdout.write(text);
}

async function generate(root) {
  if (process.env.RESTORED === 'true') {
    if (await restoredOutputMatches(root)) {
      console.log('[generated-output] restored from the cache and matches its manifest; generation skipped');
      return 0;
    }
    console.log('[generated-output] the restored output does not match its manifest; generating');
  }
  // A failed or partial restore can leave files behind, so generation starts empty.
  await removeOutput(root);
  const [command, ...args] = generationCommand;
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) return result.status ?? 1;
  // Only output generated from current tracked files is saved, so a hit implies
  // the committed generated files under the inputs were current too.
  if (!isCleanCheckout(root)) {
    console.log('[generated-output] generation changed tracked files or this is not a Git checkout; not saving the cache');
    return 0;
  }
  await mkdir(dirname(resolve(root, manifestPath)), { recursive: true });
  await writeFile(resolve(root, manifestPath), `${JSON.stringify(await outputManifest(root), null, 2)}\n`);
  writeOutputs(['save=true']);
  return 0;
}

if (import.meta.main) {
  const [task] = process.argv.slice(2);
  if (task === 'key') {
    if (isCleanCheckout(repositoryRoot)) {
      const delimiter = `MUXUI_PATHS_${randomUUID()}`;
      writeOutputs([`key=${generationInputKey()}`, `paths<<${delimiter}`, ...generatedOutputDirectories, manifestPath, delimiter]);
    } else {
      console.log('[generated-output] not a clean Git checkout; generating without the cache');
    }
  } else if (task === 'generate') {
    process.exitCode = await generate(repositoryRoot);
  } else {
    console.error('MUXUI_GENERATED_CACHE_USAGE: pass key or generate');
    process.exitCode = 2;
  }
}
