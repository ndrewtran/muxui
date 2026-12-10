// A consumer reads every declaration the package ships, so each must stand alone: name only React,
// the package itself, and its own files, and compile with nothing it names missing. The import scan
// and the compile each catch what the other cannot, so both run on all of generated/*.d.ts.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { STRICT_CONSUMER_COMPILER_OPTIONS, consumerTsc, tscDiagnostics, typeScript7Tsc } from './support/declaration-surface.mjs';
import { generatedDeclarations, upstreamImports } from './support/declarations.mjs';

const generated = resolve(import.meta.dirname, '../generated');

// TypeScript 7 removed the interop flags and the deprecation switch the strict consumer sets for 6.
const COMPILERS = {
  'TypeScript 7': { tsc: typeScript7Tsc(), options: { module: 'ESNext', moduleResolution: 'Bundler' } },
  'TypeScript 6': { tsc: consumerTsc(), options: STRICT_CONSUMER_COMPILER_OPTIONS },
};

/** The diagnostics of compiling `files` as roots, with library checking on so a declaration's own errors count. */
function rootDiagnostics(files, { tsc, options }, directory) {
  const config = join(directory, 'tsconfig.json');
  writeFileSync(config, `${JSON.stringify({ compilerOptions: { ...options, strict: true, noEmit: true, skipLibCheck: false, types: [] }, files })}\n`);
  return tscDiagnostics({ tsc, config, directory });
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

test('every shipped declaration compiles as a root, with library checking on, under both compilers', () => {
  const files = Object.keys(generatedDeclarations()).map((file) => join(generated, file));
  for (const [name, compiler] of Object.entries(COMPILERS)) {
    assert.deepEqual(withDirectory((directory) => rootDiagnostics(files, compiler, directory)), [], name);
  }
});
