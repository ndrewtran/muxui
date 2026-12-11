// The gate: tooling/git-hooks/pre-push, the installer the root `prepare` script runs, and ci.yml's `verified` job, each
// run for real in scratch repositories with a local bare origin.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { repositoryRoot, withoutGitRedirects } from '../src/ci-jobs.mjs';
import { RUN_TREE_STEPS, addProofCommit, recordPass } from '../src/run-ci.mjs';

const sources = join(repositoryRoot, 'tooling/git-hooks');
const prepare = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8')).scripts.prepare;
const workflow = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
const hookSource = readFileSync(join(sources, 'pre-push'), 'utf8');
/** How every refusal line of the hook, and the verified job's line, ends. */
const see = '; see The gate in tooling/audits/repository-policy/README.md';

/**
 * A temporary folder that only this test removes, and the environment every process in it gets: no variable that
 * points git at another repository (a hook exports GIT_DIR), no system or user config, and no repository discovery
 * above the folder.
 */
function scratch(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'muxui-pre-push-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const globalConfig = join(dir, 'gitconfig');
  writeFileSync(globalConfig, '');
  const env = { ...withoutGitRedirects(), GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: dir };
  const run = (cwd, command, args, { env: extraEnv = {}, input } = {}) => {
    assert.ok(cwd === dir || cwd.startsWith(`${dir}/`), `${cwd} is outside the scratch folder`);
    return spawnSync(command, args, { cwd, env: { ...env, ...extraEnv }, input, encoding: 'utf8' });
  };
  const git = (cwd, ...args) => {
    const result = run(cwd, 'git', args);
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  return { dir, globalConfig, run, git };
}

/** Copies the installer and the hook into `root`'s tooling/git-hooks, as a checkout of this repository has them. */
function addSources(root) {
  mkdirSync(join(root, 'tooling/git-hooks'), { recursive: true });
  for (const name of ['install.sh', 'pre-push']) copyFileSync(join(sources, name), join(root, 'tooling/git-hooks', name));
}
/** Runs the root `prepare` script in `cwd`, as `pnpm install` does. */
function runPrepare(box, cwd, options) {
  const { status, stdout, stderr } = box.run(cwd, 'sh', ['-c', prepare], options);
  return { status, output: stdout + stderr };
}
const hooksDir = ({ git }, repo) => join(git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'hooks');

/** A repository `work` cloned from a bare `origin` whose main has one commit, with the hook installed by `prepare`. */
function fixture(t) {
  const box = scratch(t);
  const { dir, git } = box;
  const origin = join(dir, 'origin.git');
  const work = join(dir, 'work');
  mkdirSync(work);
  git(dir, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  git(work, 'init', '--quiet', '--initial-branch=main');
  git(work, 'config', 'user.name', 'Repository Owner');
  git(work, 'config', 'user.email', 'owner@example.com');
  git(work, 'remote', 'add', 'origin', origin);
  // The sources stay out of the commits these tests make.
  appendFileSync(join(work, '.git/info/exclude'), 'tooling/\n');
  addSources(work);
  commit(box, work, 'base');
  git(work, 'push', '--quiet', 'origin', 'main');
  assert.deepEqual(runPrepare(box, work), { status: 0, output: '' });
  return { ...box, origin, work, hook: join(hooksDir(box, work), 'pre-push') };
}

function commit({ git }, repo, name) {
  writeFileSync(join(repo, `${name}.txt`), `${name}\n`);
  git(repo, 'add', '.');
  git(repo, 'commit', '--quiet', '-m', name);
  return git(repo, 'rev-parse', 'HEAD');
}

const treeOf = ({ git }, repo, rev = 'HEAD') => git(repo, 'rev-parse', `${rev}^{tree}`);
/** The ledger folder `pnpm verify` writes, shared by every worktree. */
function ledgerDir({ git }, repo) {
  const dir = join(git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'muxui-verify');
  mkdirSync(dir, { recursive: true });
  return dir;
}
/** The proof commit a full `pnpm verify` pass adds to HEAD, without the ledger line. */
function proofCommit(box, repo) {
  const { commit: proof, reason } = addProofCommit(repo, box.git(repo, 'rev-parse', 'HEAD'));
  assert.ok(proof, reason);
  return proof;
}
/** What a full `pnpm verify` pass leaves: the tree in the ledger and the proof commit on HEAD. */
function verify(box, repo) {
  recordPass(ledgerDir(box, repo), treeOf(box, repo), 1_000);
  return proofCommit(box, repo);
}

/**
 * Pushes `refspec` to `remote` through the hook. Returns the exit status, the hook's lines (git adds its own "failed
 * to push" line) and what the remote then has at the refspec's destination ('' for nothing).
 */
function push(box, repo, refspec, remote = 'origin') {
  const { status, stderr } = box.run(repo, 'git', ['push', '--quiet', remote, refspec]);
  const said = stderr.split('\n').filter((line) => line.startsWith('pre-push: ')).join('\n');
  const listed = box.run(repo, 'git', ['ls-remote', remote, refspec.split(':').at(-1)]).stdout.split(/\s/u)[0];
  return { status, said, remote: listed };
}

test('a verified tip is pushed', (t) => {
  const box = fixture(t);
  box.git(box.work, 'switch', '--quiet', '-c', 'feature');
  commit(box, box.work, 'change');
  const proof = verify(box, box.work);
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/feature'), { status: 0, said: '', remote: proof });
});

test('a tip with no Verified-tree trailer is refused, on main as on any branch', (t) => {
  const box = fixture(t);
  const base = box.git(box.work, 'rev-parse', 'HEAD');
  commit(box, box.work, 'change');
  recordPass(ledgerDir(box, box.work), treeOf(box, box.work), 1_000);
  for (const [branch, remote] of [['feature', ''], ['main', base]]) {
    assert.deepEqual(push(box, box.work, `HEAD:refs/heads/${branch}`), {
      status: 1, said: `pre-push: ${branch} has no Verified-tree trailer for its tip's tree; run pnpm verify and push the commit it adds${see}`, remote,
    });
  }
});

test('on a detached HEAD the hook says to check out a branch first', (t) => {
  const box = fixture(t);
  commit(box, box.work, 'change');
  box.git(box.work, 'switch', '--quiet', '--detach');
  assert.deepEqual(push(box, box.work, 'HEAD:refs/heads/feature'), {
    status: 1,
    said: `pre-push: feature has no Verified-tree trailer for its tip's tree; check out a branch, run pnpm verify there and push the commit it adds${see}`,
    remote: '',
  });
});

test('the advice names the branch being pushed when another one is checked out', (t) => {
  const box = fixture(t);
  box.git(box.work, 'switch', '--quiet', '-c', 'a');
  const tip = commit(box, box.work, 'change');
  // The same commit as the checked-out branch: verifying here would put the proof on a, not b.
  box.git(box.work, 'branch', 'b');
  const refused = (branch, advice) => ({ status: 1, said: `pre-push: ${branch} has no Verified-tree trailer for its tip's tree; ${advice}${see}`, remote: '' });
  const elsewhere = 'check out b, run pnpm verify there and push the commit it adds';
  assert.deepEqual(push(box, box.work, 'b:refs/heads/b'), refused('b', elsewhere));
  assert.deepEqual(push(box, box.work, 'b:refs/heads/other'), refused('other', elsewhere));
  assert.deepEqual(push(box, box.work, 'a:refs/heads/other'), refused('other', 'run pnpm verify and push the commit it adds'));
  assert.deepEqual(push(box, box.work, `${tip}:refs/heads/other`), refused('other', 'check out a branch, run pnpm verify there and push the commit it adds'));
  // A proof commit whose tree is not in the ledger.
  const tree = treeOf(box, box.work);
  box.git(box.work, 'branch', 'c', box.git(box.work, 'commit-tree', tree, '-p', tip, '-m', 'proof', '-m', `Verified-tree: ${tree}`));
  assert.deepEqual(push(box, box.work, 'c:refs/heads/c'), {
    status: 1, said: `pre-push: c's tree ${tree} is not in this clone's ledger of passes; check out c, run pnpm verify there and push the commit it adds${see}`, remote: '',
  });
  box.git(box.work, 'switch', '--quiet', '--detach');
  assert.deepEqual(push(box, box.work, 'b:refs/heads/b'), refused('b', elsewhere));
});

test('a trailer that names another tree is refused', (t) => {
  const box = fixture(t);
  const other = treeOf(box, box.work);
  writeFileSync(join(box.work, 'change.txt'), 'change\n');
  box.git(box.work, 'add', '.');
  box.git(box.work, 'commit', '--quiet', '-m', 'change', '-m', `Verified-tree: ${other}`);
  recordPass(ledgerDir(box, box.work), treeOf(box, box.work), 1_000);
  const result = push(box, box.work, 'HEAD:refs/heads/feature');
  assert.equal(result.status, 1);
  assert.match(result.said, /no Verified-tree trailer for its tip's tree/u);
  assert.equal(result.remote, '');
});

test('a tree missing from the ledger is refused: no ledger, other trees, or a line that only contains the tree', (t) => {
  const box = fixture(t);
  commit(box, box.work, 'change');
  proofCommit(box, box.work);
  const tree = treeOf(box, box.work);
  const expected = `pre-push: feature's tree ${tree} is not in this clone's ledger of passes; run pnpm verify and push the commit it adds${see}`;
  assert.deepEqual(push(box, box.work, 'HEAD:refs/heads/feature'), { status: 1, said: expected, remote: '' });
  const ledger = join(ledgerDir(box, box.work), 'passed');
  recordPass(ledgerDir(box, box.work), treeOf(box, box.work, 'origin/main'), 1_000);
  // A line whose tree only ends with this one, and one whose tree only starts with it.
  appendFileSync(ledger, `0${tree} 2026-12-11T00:00:00.000Z 1s\n${tree}0 2026-12-11T00:00:00.000Z 1s\n`);
  assert.deepEqual(push(box, box.work, 'HEAD:refs/heads/feature'), { status: 1, said: expected, remote: '' });
});

test('one unverified branch refuses a push of several, wherever git lists it', (t) => {
  const box = fixture(t);
  box.git(box.work, 'switch', '--quiet', '-c', 'feature');
  commit(box, box.work, 'change');
  const proof = verify(box, box.work);
  const unverified = commit(box, box.work, 'unverified');
  const zero = '0'.repeat(40);
  const good = `refs/heads/feature ${proof} refs/heads/good ${zero}\n`;
  const bad = `refs/heads/feature ${unverified} refs/heads/bad ${zero}\n`;
  // Git's order on stdin is not the command line's, so the hook reads both orders directly.
  const hook = (input) => box.run(box.work, 'sh', [box.hook, 'origin', box.origin], { input });
  assert.equal(hook(good).status, 0);
  for (const input of [bad + good, good + bad]) {
    const { status, stderr } = hook(input);
    assert.deepEqual([status, stderr], [1, `pre-push: bad has no Verified-tree trailer for its tip's tree; run pnpm verify and push the commit it adds${see}\n`]);
  }
  // And through git: nothing is pushed.
  box.git(box.work, 'branch', 'verified', proof);
  const { status } = box.run(box.work, 'git', ['push', '--quiet', 'origin', 'verified:refs/heads/good', 'feature:refs/heads/bad']);
  assert.equal(status, 1);
  assert.equal(box.git(box.work, 'ls-remote', 'origin', 'refs/heads/good', 'refs/heads/bad'), '');
});

test('a verified branch behind the fetched origin/main is pushed, and one with no origin/main; a commit on top is refused', (t) => {
  const box = fixture(t);
  box.git(box.work, 'switch', '--quiet', '-c', 'feature');
  commit(box, box.work, 'change');
  const proof = verify(box, box.work);
  // main moves on from a second clone, and this repository fetches it.
  const other = join(box.dir, 'other');
  box.git(box.dir, 'clone', '--quiet', box.origin, other);
  box.git(other, 'config', 'user.name', 'Repository Owner');
  box.git(other, 'config', 'user.email', 'owner@example.com');
  commit(box, other, 'main-moves');
  box.git(other, 'push', '--quiet', 'origin', 'main');
  box.git(box.work, 'fetch', '--quiet', 'origin');
  // feature no longer contains origin/main.
  assert.equal(box.run(box.work, 'git', ['merge-base', '--is-ancestor', 'origin/main', 'feature']).status, 1);
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/feature'), { status: 0, said: '', remote: proof });
  box.git(box.work, 'update-ref', '-d', 'refs/remotes/origin/main');
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/other'), { status: 0, said: '', remote: proof });
  commit(box, box.work, 'unverified');
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/feature'), {
    status: 1, said: `pre-push: feature has no Verified-tree trailer for its tip's tree; run pnpm verify and push the commit it adds${see}`, remote: proof,
  });
});

test('a push to another named remote or to a URL is checked like any other', (t) => {
  const box = fixture(t);
  box.git(box.work, 'remote', 'rename', 'origin', 'upstream');
  box.git(box.work, 'switch', '--quiet', '-c', 'feature');
  commit(box, box.work, 'change');
  const proof = verify(box, box.work);
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/feature', 'upstream'), { status: 0, said: '', remote: proof });
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/url', box.origin), { status: 0, said: '', remote: proof });
  commit(box, box.work, 'unverified');
  assert.deepEqual(push(box, box.work, 'feature:refs/heads/url', box.origin), {
    status: 1, said: `pre-push: url has no Verified-tree trailer for its tip's tree; run pnpm verify and push the commit it adds${see}`, remote: proof,
  });
});

test('a local ref typed with spaces is read from the right, so its push is checked', (t) => {
  const box = fixture(t);
  box.git(box.work, 'switch', '--quiet', '-c', 'feature');
  commit(box, box.work, 'change');
  const proof = verify(box, box.work);
  const unverified = commit(box, box.work, 'one  two   three');
  const elsewhere = 'check out a branch, run pnpm verify there and push the commit it adds';
  const refused = (branch, remote = '') => ({ status: 1, said: `pre-push: ${branch} has no Verified-tree trailer for its tip's tree; ${elsewhere}${see}`, remote });
  // In a new repository every reflog entry is younger than a minute, so git takes the oldest: the unverified base.
  assert.deepEqual(push(box, box.work, 'HEAD@{1 minute ago}:refs/heads/x'), refused('x'));
  // A message search, its text holding several spaces, through git.
  assert.deepEqual(push(box, box.work, 'feature^{/one  two   three}:refs/heads/y'), refused('y'));
  assert.deepEqual(push(box, box.work, 'feature^{/Verified locally}:refs/heads/z'), { status: 0, said: '', remote: proof });
  // The same expression on a verified tip, as git hands it to the hook.
  const zero = '0'.repeat(40);
  const hook = (oid) => box.run(box.work, 'sh', [box.hook, 'origin', box.origin], { input: `HEAD@{1 minute ago} ${oid} refs/heads/x ${zero}\n` });
  assert.deepEqual([hook(proof).status, hook(proof).stderr], [0, '']);
  assert.deepEqual([hook(unverified).status, hook(unverified).stderr], [1, `${refused('x').said}\n`]);
});

test('a delete and a tag pass without a proof', (t) => {
  const box = fixture(t);
  const tip = commit(box, box.work, 'unverified');
  box.git(box.work, 'tag', 'v0');
  assert.deepEqual(push(box, box.work, 'refs/tags/v0'), { status: 0, said: '', remote: tip });
  box.git(box.work, 'push', '--quiet', '--no-verify', 'origin', 'HEAD:refs/heads/backup');
  assert.deepEqual(push(box, box.work, ':refs/heads/backup'), { status: 0, said: '', remote: '' });
});

test('a linked worktree runs the same hook and reads the shared ledger', (t) => {
  const box = fixture(t);
  const linked = join(box.dir, 'linked');
  box.git(box.work, 'worktree', 'add', '--quiet', '-b', 'feature', linked);
  commit(box, linked, 'change');
  const proof = verify(box, linked);
  assert.equal(ledgerDir(box, linked), ledgerDir(box, box.work));
  assert.deepEqual(push(box, linked, 'feature:refs/heads/feature'), { status: 0, said: '', remote: proof });
  commit(box, linked, 'unverified');
  assert.equal(push(box, linked, 'feature:refs/heads/feature').status, 1);
});

test('muxui.gate off turns the installed hook off, and unsetting it turns the hook back on', (t) => {
  const box = fixture(t);
  commit(box, box.work, 'unverified');
  box.git(box.work, 'config', 'muxui.gate', 'off');
  assert.equal(push(box, box.work, 'HEAD:refs/heads/feature').status, 0);
  box.git(box.work, 'config', '--unset', 'muxui.gate');
  assert.equal(push(box, box.work, 'HEAD:refs/heads/other').status, 1);
});

test('the installer copies the hook into the shared hooks folder, from any worktree, and refreshes its copy', (t) => {
  const box = scratch(t);
  const repo = join(box.dir, 'repo');
  mkdirSync(repo);
  box.git(repo, 'init', '--quiet');
  addSources(repo);
  const installed = join(hooksDir(box, repo), 'pre-push');
  const samples = readdirSync(hooksDir(box, repo));
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: '' });
  assert.equal(readFileSync(installed, 'utf8'), hookSource);
  assert.equal(statSync(installed).mode & 0o777, 0o755);
  // No temporary file is left beside it.
  assert.deepEqual(readdirSync(hooksDir(box, repo)).sort(), [...samples, 'pre-push'].sort());

  // An install in a linked worktree replaces this copy with one of the same version.
  box.git(repo, 'config', 'user.name', 'Repository Owner');
  box.git(repo, 'config', 'user.email', 'owner@example.com');
  box.git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'base');
  const linked = join(box.dir, 'linked');
  box.git(repo, 'worktree', 'add', '--quiet', '--detach', linked);
  addSources(linked);
  appendFileSync(join(linked, 'tooling/git-hooks/pre-push'), '# an edit\n');
  assert.deepEqual(runPrepare(box, linked), { status: 0, output: '' });
  assert.equal(readFileSync(installed, 'utf8'), `${hookSource}# an edit\n`);
  assert.ok(!existsSync(join(box.git(linked, 'rev-parse', '--absolute-git-dir'), 'hooks')));

  // A GIT_DIR exported by a calling hook does not redirect it to another repository.
  const other = join(box.dir, 'other');
  mkdirSync(other);
  box.git(other, 'init', '--quiet');
  assert.equal(runPrepare(box, repo, { env: { GIT_DIR: join(other, '.git') } }).status, 0);
  assert.ok(!existsSync(join(other, '.git/hooks/pre-push')));
});

test('the install of a pnpm verify run leaves the hooks folder untouched', (t) => {
  const box = scratch(t);
  const repo = join(box.dir, 'repo');
  mkdirSync(repo);
  box.git(repo, 'init', '--quiet');
  addSources(repo);
  const hooks = hooksDir(box, repo);
  const before = readdirSync(hooks).sort();
  // The environment the runner gives its install step.
  const { env } = RUN_TREE_STEPS.find(({ name }) => name === 'install');
  const skipped = runPrepare(box, repo, { env });
  assert.equal(skipped.status, 0);
  // One line, so a developer whose own shell carries the variable can see why no hook was installed.
  assert.match(skipped.output, /MUXUI_SKIP_HOOK_INSTALL is set, so the pre-push hook is not installed/u);
  assert.deepEqual(readdirSync(hooks).sort(), before);
});

test('the installer never replaces a hook of a higher version; a hook with no version line is version 1', (t) => {
  const box = scratch(t);
  const repo = join(box.dir, 'repo');
  mkdirSync(repo);
  box.git(repo, 'init', '--quiet');
  addSources(repo);
  const installed = join(hooksDir(box, repo), 'pre-push');
  const source = join(repo, 'tooling/git-hooks/pre-push');
  const [version] = hookSource.match(/^# muxui-gate-version: \d+$/mu) ?? [];
  assert.equal(version, '# muxui-gate-version: 2');
  const older = hookSource.replace(`${version}\n`, '');
  // An older source, as on a branch from before the version line, leaves the newer installed hook as it is.
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: '' });
  writeFileSync(source, older);
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: `muxui gate: ${installed} is version 2, newer than this checkout's 1, so it is left as it is\n` });
  assert.equal(readFileSync(installed, 'utf8'), hookSource);
  // A newer source replaces an older installed hook.
  writeFileSync(installed, older);
  writeFileSync(source, hookSource);
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: '' });
  assert.equal(readFileSync(installed, 'utf8'), hookSource);
});

test('the installer leaves another pre-push hook, a hooks path and a gate turned off alone', (t) => {
  const box = scratch(t);
  const repo = join(box.dir, 'repo');
  mkdirSync(repo);
  box.git(repo, 'init', '--quiet');
  addSources(repo);
  const installed = join(hooksDir(box, repo), 'pre-push');

  writeFileSync(installed, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: `muxui gate: ${installed} is another hook, so it is left as it is\n` });
  assert.equal(readFileSync(installed, 'utf8'), '#!/bin/sh\nexit 0\n');
  rmSync(installed);

  box.git(repo, 'config', 'core.hooksPath', 'elsewhere');
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: 'muxui gate: core.hooksPath is set, so the pre-push hook is not installed\n' });
  assert.ok(!existsSync(installed));
  assert.ok(!existsSync(join(repo, 'elsewhere')));
  box.git(repo, 'config', '--unset', 'core.hooksPath');

  box.git(repo, 'config', 'muxui.gate', 'off');
  assert.deepEqual(runPrepare(box, repo), { status: 0, output: '' });
  assert.ok(!existsSync(installed));
});

test('the installer writes nothing outside a repository, inside an unrelated one, or in a read-only hooks folder', (t) => {
  const box = scratch(t);
  const listing = (dir) => readdirSync(dir, { recursive: true }).sort();

  const outside = join(box.dir, 'outside');
  addSources(outside);
  const before = listing(outside);
  assert.deepEqual(runPrepare(box, outside), { status: 0, output: '' });
  assert.deepEqual(listing(outside), before);
  assert.equal(readFileSync(box.globalConfig, 'utf8'), '');

  // A copy of this source inside another repository.
  const unrelated = join(box.dir, 'unrelated');
  mkdirSync(unrelated);
  box.git(unrelated, 'init', '--quiet');
  const copy = join(unrelated, 'muxui');
  addSources(copy);
  const gitBefore = listing(join(unrelated, '.git'));
  assert.deepEqual(runPrepare(box, copy), { status: 0, output: '' });
  assert.deepEqual(listing(join(unrelated, '.git')), gitBefore);

  // Root writes through any mode, so there is nothing to refuse.
  if (process.getuid?.() === 0) return;
  const repo = join(box.dir, 'repo');
  mkdirSync(repo);
  box.git(repo, 'init', '--quiet');
  addSources(repo);
  const hooks = hooksDir(box, repo);
  const samples = readdirSync(hooks);
  chmodSync(hooks, 0o555);
  try {
    assert.deepEqual(runPrepare(box, repo), { status: 0, output: `muxui gate: could not write ${hooks}/pre-push\n` });
    assert.deepEqual(readdirSync(hooks).sort(), samples.sort());
  } finally {
    // Writable again, or the scratch folder could not be removed.
    chmodSync(hooks, 0o755);
  }
});

/** The lines of one job in ci.yml, up to the next job. */
function workflowJob(name) {
  const match = new RegExp(`^ {2}${name}:\\n(?:(?: {4}.*)?\\n)+`, 'mu').exec(workflow);
  assert.ok(match, `ci.yml has a job named ${name}`);
  return match[0];
}

/** The shell of one `run: |` step in ci.yml, found by its name. */
function workflowStep(name) {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.ok(start >= 0, `ci.yml has a step named ${name}`);
  const runAt = lines.findIndex((line, index) => index > start && /^\s+run: \|$/u.test(line));
  const indent = lines[runAt].search(/\S/u);
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() !== '' && line.search(/\S/u) <= indent) break;
    body.push(line);
  }
  const margin = Math.min(...body.filter((line) => line.trim()).map((line) => line.search(/\S/u)));
  return body.map((line) => line.slice(margin)).join('\n');
}

test('the verified job comes first, runs only for a pull request and reads its head commit', () => {
  assert.match(workflow, /^ {2}generate:\n {4}needs: verified$/mu);
  assert.match(workflow, /^ {2}run:\n {4}name: .+\n {4}needs: generate$/mu);
  const job = workflowJob('verified');
  assert.match(job, /^ {4}runs-on: ubuntu-latest\n {4}timeout-minutes: 2\n {4}steps:\n/mu);
  // A job-level `if:` would skip it on a push or a manual run, and every job after it with it.
  assert.doesNotMatch(job, /^ {4}if:/mu);
  // Both steps are skipped on a push or a manual run, so the job passes there and `check` still reports main.
  const head = String.raw`\$\{\{ github\.event\.pull_request\.head\.sha \}\}`;
  const forPullRequests = String.raw` {8}if: github\.event_name == 'pull_request'\n`;
  assert.match(job, new RegExp(String.raw`^ {6}- uses: actions/checkout@v\d+\n${forPullRequests} {8}with:\n {10}ref: ${head}\n`, 'mu'));
  assert.match(job, new RegExp(String.raw`^ {6}- name: Require a local pass for the head commit\n${forPullRequests} {8}env:\n {10}HEAD_SHA: ${head}\n {8}run: \|\n`, 'mu'));
  assert.equal(job.match(/^ {6}- /gmu).length, 2);
});

test('the verified job passes only a head whose trailer names its tree', (t) => {
  const script = workflowStep('Require a local pass for the head commit');
  const box = fixture(t);
  const unverified = commit(box, box.work, 'change');
  const proof = verify(box, box.work);
  // As the workflow runs it: `bash -e {0}`, with the pull request's head in HEAD_SHA.
  const check = (sha) => {
    const { status, stdout, stderr } = box.run(box.work, 'bash', ['-e', '-c', script], { env: { HEAD_SHA: sha } });
    return { status, output: stdout + stderr };
  };
  assert.deepEqual(check(proof), { status: 0, output: '' });
  const refused = { status: 1, output: `Run pnpm verify and push the commit it adds${see}\n` };
  assert.deepEqual(check(unverified), refused);
  // A trailer for another tree: the proof's own tree, on a commit that changes it.
  writeFileSync(join(box.work, 'later.txt'), 'later\n');
  box.git(box.work, 'add', '.');
  box.git(box.work, 'commit', '--quiet', '-m', 'later', '-m', `Verified-tree: ${treeOf(box, box.work, proof)}`);
  assert.deepEqual(check(box.git(box.work, 'rev-parse', 'HEAD')), refused);
});
