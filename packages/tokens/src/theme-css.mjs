/*
 * Writes a theme document's compiled stylesheet with a provenance header.
 * The compiler (`compileThemeStylesheet`) is browser-safe; the hashes and the
 * Mux UI commit need Node, so they are added here.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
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
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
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
