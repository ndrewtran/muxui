/*
 * Writes a theme document's compiled stylesheet with a provenance header.
 * The compiler (`compileThemeStylesheet`) is browser-safe; the hashes and the
 * Mux UI commit need Node, so they are added here.
 *
 *   pnpm --filter @muxui/tokens theme:css <document.json> [--out <theme.css>] [--scope <selector>]
 *
 * Paths resolve from the directory pnpm was run in. Without --out the file
 * goes to stdout, after pnpm's own script banner unless pnpm runs --silent.
 * Compiler diagnostics go to stderr; any error exits 1, bad arguments exit 2.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseJsonStrict } from '@muxui/schema';
import { compileThemeStylesheet } from './authoring.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
const sourcePath = resolve(repositoryRoot, 'catalog/tokens/default-theme.json');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/**
 * The Mux UI commit this compiler runs from: the HEAD commit, with `+dirty`
 * when a tracked file differs from it (untracked files are ignored), or
 * `unknown` outside a git checkout of Mux UI. Only a clean commit identifies
 * the compiler exactly.
 */
export function muxCommit(root = repositoryRoot) {
  // Read only: no index refresh, so this never takes the index lock from a git command running beside it.
  const git = (...args) => spawnSync('git', ['--no-optional-locks', ...args], { cwd: root, encoding: 'utf8' });
  const top = git('rev-parse', '--show-toplevel');
  if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(root)) return 'unknown';
  const head = git('rev-parse', '--verify', 'HEAD');
  const status = git('status', '--porcelain', '--untracked-files=no');
  if (head.status !== 0 || status.status !== 0) return 'unknown';
  return `${head.stdout.trim()}${status.stdout.trim() === '' ? '' : '+dirty'}`;
}

/**
 * The stylesheet file for a theme document, in Mux's generated form. Line 1
 * names the document id, line 2 is the sha256 of everything after line 2 (the
 * other header lines and the CSS), so an edit anywhere below it shows. The
 * hashes of the token source and the document are over their file bytes, as
 * `compatibility.mjs` hashes the token source.
 *
 * @param {string | Uint8Array} documentText the theme document file's bytes
 * @param {{ scope?: string, sourceText?: string | Uint8Array, commit?: string }} [options] defaults: the document's own scope, the canonical token source, `muxCommit()`
 */
export function themeStylesheetFile(documentText, { scope, sourceText = readFileSync(sourcePath), commit = muxCommit() } = {}) {
  const document = parseJsonStrict(Buffer.from(documentText).toString('utf8'));
  const source = parseJsonStrict(Buffer.from(sourceText).toString('utf8'));
  const { css, diagnostics } = compileThemeStylesheet(document, { source, scope });
  const digestBody = [
    ` * token-contract: ${source.tokenContractVersion}`,
    ` * token-source-sha256: ${sha256(sourceText)}`,
    ` * document-sha256: ${sha256(documentText)}`,
    ` * muxui-commit: ${commit}`,
    ' * Do not edit: regenerate from the document on every Mux UI upgrade.',
    ' */',
    css,
  ].join('\n');
  return {
    text: `/* @generated-from: ${document.id}\n * @generated-content-sha256: sha256:${sha256(digestBody)}\n${digestBody}`,
    diagnostics,
  };
}

if (import.meta.main) {
  const usage = 'usage: theme:css <document.json> [--out <theme.css>] [--scope <selector>]';
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, scope: { type: 'string' } } });
  } catch {
    parsed = null;
  }
  if (parsed?.positionals.length !== 1) {
    console.error(usage);
    process.exit(2);
  }
  // pnpm runs scripts in the package directory and records where it was invoked.
  const from = process.env.INIT_CWD ?? process.cwd();
  try {
    const { text, diagnostics } = themeStylesheetFile(readFileSync(resolve(from, parsed.positionals[0])), { scope: parsed.values.scope });
    for (const diagnostic of diagnostics) console.error(`warning: ${JSON.stringify(diagnostic)}`);
    if (parsed.values.out === undefined) process.stdout.write(text);
    else writeFileSync(resolve(from, parsed.values.out), text);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
