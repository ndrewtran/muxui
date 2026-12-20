// Finds test files that register a test before a module-scope `await`.
//
// The runner starts each file with `node --test --test-force-exit` (run-ci.mjs), and with that flag Node exits as soon
// as every test it knows of has finished. A test the file registers only after a module-scope `await` (a top-level
// `await`, or an awaited `test()` in a top-level loop) is unknown until that await settles, so it is lost whenever the
// earlier tests finish first, and the file usually still passes (a test caught as it starts is cancelled instead, which
// fails it). A file must therefore finish its module-scope awaits before its first test; awaits inside a test, a hook or
// a `describe` body are safe, and so is a `test()` awaited inside another test, which becomes its subtest.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse } from 'acorn';

const REGISTERS = new Set(['test', 'it', 'describe', 'suite']);

/** Calls each node of `node`'s tree that runs at module scope: function bodies are skipped. */
function moduleScope(node, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  if (/Function/u.test(node.type)) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type') continue;
    for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child.type === 'string') moduleScope(child, visit);
  }
}

/** Calls each node of `node`'s whole tree, function bodies included. */
function everywhere(node, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type') continue;
    for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child.type === 'string') everywhere(child, visit);
  }
}

const calleeRoot = (callee) => (callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' ? calleeRoot(callee.object) : undefined);
const callsOneOf = (node, names, walk) => {
  let found = false;
  walk(node, (child) => { if (child.type === 'CallExpression' && names.has(calleeRoot(child.callee))) found = true; });
  return found;
};

/** The local names a module binds to node:test's test, it, describe and suite (the default import is `test`). */
function nodeTestNames(program) {
  const names = new Set();
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== 'node:test') continue;
    for (const specifier of statement.specifiers) {
      if (specifier.type !== 'ImportSpecifier' || REGISTERS.has(specifier.imported.name)) names.add(specifier.local.name);
    }
  }
  return names;
}

const parseModule = (source) => parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });

/**
 * The module-scope awaits of a test file that come at or after its first test registration, as `line:column` strings.
 * A registration is a module-scope call to node:test's test, it, describe or suite (under any local name), to a
 * function of the file that calls one, or to a name imported from a relative module that imports one from node:test.
 * `readImport(specifier)` returns that module's source, or undefined.
 */
export function lateAwaits(source, readImport = () => undefined) {
  const program = parseModule(source);
  const registers = nodeTestNames(program);
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || !/^\..*\.m?js$/u.test(statement.source.value)) continue;
    const imported = readImport(statement.source.value);
    if (imported === undefined || nodeTestNames(parseModule(imported)).size === 0) continue;
    for (const specifier of statement.specifiers) registers.add(specifier.local.name);
  }
  // The file's own helpers that register a test, to a fixed point.
  const helpers = program.body.flatMap((statement) => {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type === 'FunctionDeclaration') return [[declaration.id.name, declaration]];
    if (declaration?.type !== 'VariableDeclaration') return [];
    return declaration.declarations.filter(({ id, init }) => id.type === 'Identifier' && /Function/u.test(init?.type ?? '')).map(({ id, init }) => [id.name, init]);
  });
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, body] of helpers) {
      if (!registers.has(name) && callsOneOf(body, registers, everywhere)) {
        registers.add(name);
        grew = true;
      }
    }
  }
  const late = [];
  let registered = false;
  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') continue;
    registered ||= callsOneOf(statement, registers, moduleScope);
    if (!registered) continue;
    moduleScope(statement, (node) => {
      if (node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await)) late.push(`${node.loc.start.line}:${node.loc.start.column + 1}`);
    });
  }
  return late;
}

/** `lateAwaits` for a file on disk, reading its relative imports beside it. */
export function lateAwaitsInFile(path) {
  return lateAwaits(readFileSync(path, 'utf8'), (specifier) => {
    try {
      return readFileSync(resolve(dirname(path), specifier), 'utf8');
    } catch {
      return undefined;
    }
  });
}
