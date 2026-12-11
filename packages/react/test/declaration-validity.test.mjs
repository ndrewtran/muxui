// A consumer reads every declaration the package ships, so each must stand alone: name only React,
// the package itself, and its own files, and compile with nothing it names missing. The import scan
// and the compile each catch what the other cannot, so both run on all of generated/*.d.ts.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { tscDiagnostics, typeScript7Tsc } from './support/declaration-surface.mjs';
import { generatedDeclarations, upstreamImports } from './support/declarations.mjs';

const generated = resolve(import.meta.dirname, '../generated');

/** The diagnostics of compiling `files` as roots under TypeScript 7, with library checking on so a declaration's own errors count. */
function rootDiagnostics(files, directory) {
  const config = join(directory, 'tsconfig.json');
  writeFileSync(config, `${JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, skipLibCheck: false, types: [] }, files })}\n`);
  return tscDiagnostics({ tsc: typeScript7Tsc(), config, directory });
}

function withDirectory(run) {
  const directory = mkdtempSync(join(tmpdir(), 'muxui-declaration-validity-'));
  try {
    return run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('no shipped declaration names a package other than React and this one', () => {
  const declarations = generatedDeclarations();
  assert.ok(Object.keys(declarations).length > 20, 'the shipped declarations were found');
  for (const [file, text] of Object.entries(declarations)) assert.deepEqual(upstreamImports(text, file), [], file);
});

test('every shipped declaration compiles as a root, with library checking on', () => {
  const files = Object.keys(generatedDeclarations()).map((file) => join(generated, file));
  assert.deepEqual(withDirectory((directory) => rootDiagnostics(files, directory)), []);
});
