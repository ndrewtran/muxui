import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript-6';
import { backtrackingShapes } from './support/pattern-shapes.mjs';

// The work count charges a regular expression search by the text it passes over, not by the steps a backtracking
// engine takes, so the patterns of the modules it counts (the converters, the address rule and the editor's document
// checks) are held to shapes that cannot backtrack more than linearly instead.
const SOURCES = ['../src/text-editor/text-editor-markdown.ts', '../src/text-editor/text-editor-address.ts', '../src/text-editor/index.ts'];

/** Every regular expression literal in those sources, and any pattern built at run time. */
function patterns() {
  const literals = [];
  const built = [];
  for (const path of SOURCES) {
    const file = new URL(path, import.meta.url);
    const source = ts.createSourceFile(file.pathname, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        const [, body, flags] = /^\/(.*)\/(\w*)$/su.exec(node.text);
        literals.push(new RegExp(body, flags));
      }
      if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && node.expression.getText(source) === 'RegExp') built.push(node.getText(source));
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { literals, built };
}

// The two patterns that read an HTML tag repeat its attributes, each of which starts with spaces and a name, and then
// take the spaces before `>`: the repeat and the spaces after it can both take a run of spaces, and the spaces before an
// attribute's `=` are tried again as the next attribute's. Names, values and the tag's end cannot hold a space, so each
// run of spaces is tried a fixed number of times, and a sticky or anchored search starts once.
const ARGUED = new Map([
  ['<[A-Za-z][A-Za-z0-9-]*(?:[ \\t\\n]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \\t\\n]*=[ \\t\\n]*(?:[^ \\t\\n"\'=<>`]+|\'[^\']*\'|"[^"]*"))?)*[ \\t\\n]*\\/?>', 'an inline tag'],
  ['^(?:<[A-Za-z][A-Za-z0-9-]*(?:[ \\t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \\t]*=[ \\t]*(?:[^ \\t"\'=<>`]+|\'[^\']*\'|"[^"]*"))?)*[ \\t]*\\/?>|<\\/[A-Za-z][A-Za-z0-9-]*[ \\t]*>)[ \\t]*$', 'an HTML block\'s first line'],
]);

test('every pattern the counted modules use is a literal without a shape that backtracks more than linearly, but the two argued for', () => {
  const { literals, built } = patterns();
  assert.deepEqual(built, [], 'a pattern built at run time cannot be read here');
  assert.equal(literals.length, 54, 'a pattern was added or removed: check its shape here');
  const shaped = literals.map((pattern) => [pattern.source, backtrackingShapes(pattern)]).filter(([, shapes]) => shapes.length > 0);
  assert.deepEqual(shaped.map(([source]) => source).sort(), [...ARGUED.keys()].sort(), shaped.map(([source, shapes]) => `/${source}/: ${shapes.join('; ')}`).join('\n'));
});

test('the shape check finds the patterns that backtrack more than linearly, and passes those that do not', () => {
  // A repeat inside a repeat, two neighbouring repeats over one class (the mailto user-name pattern the editor replaced),
  // also where a group of one alternative holds either, a repeat of alternatives that start alike, and an unanchored
  // repeat that something must follow, an end included.
  for (const pattern of [
    /(a+)+$/, /^(?:-[ \t]*){3,}$/, /^mailto:[^/?#]*:[^]*@/iu, /^mailto:([^/?#]*):[^]*@/iu, /^a*a*$/, /^(?:a*)a*b/, /^a*(?:a*)b/,
    /^(?:a|ab)*$/, /\s*x/, /a*$/,
  ]) assert.notDeepEqual(backtrackingShapes(pattern), [], String(pattern));
  // A bounded repeat inside one, repeats over classes apart, an unanchored repeat that ends the pattern or that only
  // a character it cannot match may start, and a sticky one.
  for (const pattern of [/^(?:\.[a-z](?:[a-z-]{0,61}[a-z])?)*$/, /^[a-z]*[ \t]*=$/, /\s+/, /(^|[ \t])(#+)$/, /<[a-z]*>/y]) assert.deepEqual(backtrackingShapes(pattern), [], String(pattern));
});
