// The API extraction (Decision 0031), one group of its tests: writes through a wrapped component or a binding it is read through.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ownProps, extract, writeForms, accepted, compoundDeclarations } from './support/api-extraction-fixtures.mjs';

test('a destructuring or loop target that writes through a wrapped component fails extraction', () => {
  const declarations = ownProps("  size?: 'sm' | 'md';");
  const render = "function ({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; }";
  const imports = "import { forwardRef } from 'react';\ndeclare const replacement: unknown;\n";
  const wrapper = (after, inside = '') => `${imports}export const Thing = (() => {
  const component = forwardRef(function ({ size = 'sm' }: Record<string, unknown>) { ${inside} return size; });
  component.displayName = 'Thing';
  return component;
})();
${after}`;
  const compound = (after) => `${imports}const ThingRoot = forwardRef(${render});\nexport const Thing = Object.freeze({ Root: ThingRoot });\n${after}`;
  const cases = [
    // The exported wrapper binding, a wrapper const written from its own render function, and a compound binding.
    ...Object.entries(writeForms('Thing', 'render')).map(([label, statement]) => [`export: ${label}`, () => extract({ declarations, source: wrapper(statement) }), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u]),
    ...Object.entries(writeForms('component', 'render')).map(([label, statement]) => [`const: ${label}`, () => extract({ declarations, source: wrapper('', statement) }), /Thing: the source writes to component beyond the wrapper's displayName and part assignments; /u]),
    ...Object.entries(writeForms('Thing', 'Root')).map(([label, statement]) => [`compound: ${label}`, () => extract({ declarations: compoundDeclarations, source: compound(statement), part: 'Root' }), /Thing\.Root: the source writes to the compound Thing after declaring it/u]),
  ];
  assert.deepEqual(accepted(cases), []);
  // The same syntax writing to other bindings is not a write to the component.
  const unrelated = "let other: unknown;\nlet rest: unknown;\n[other] = [replacement];\n({ a: other, ...rest } = { a: replacement });\nfor (other of [replacement]) {}\nfor (const item of [replacement]) { void item; }\nconst [first] = [replacement];\nvoid first;\n";
  assert.deepEqual(extract({ declarations, source: wrapper(unrelated) }).defaults, { size: 'sm' });
});

test('every binding a component is read through is checked for writes, and only literal displayName writes pass', () => {
  const declarations = ownProps("  size?: 'sm' | 'md';");
  const render = "function ({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; }";
  const imports = "import { forwardRef, memo } from 'react';\ndeclare const replacement: unknown;\ndeclare const label: string;\n";
  const through = (name, chain = 'Thing') => new RegExp(`${chain.replace('.', '\\.')}: the source writes to ${name}, which the component's defaults are read through, beyond a literal displayName assignment; `, 'u');
  const wrapper = (before, call, after = '') => `${imports}${before}export const Thing = /*#__PURE__*/ (() => {
  const component = ${call};
  component.displayName = 'Thing';
  return component;
})();
${after}`;
  const plain = (before, exported, after = '') => `${imports}${before}export const Thing = ${exported};\n${after}`;
  const outer = `const Actual = forwardRef(${render});\n`;
  const layers = `const Inner = forwardRef(${render});\nconst Middle = memo(Inner);\n`;

  // Literal displayName writes stay allowed, wherever the binding is followed from.
  const allowed = [
    ['a followed const through a plain memo', plain(outer, 'memo(Actual)', "Actual.displayName = 'Actual';\n")],
    ['a followed const through a wrapper memo', wrapper(outer, 'memo(Actual)', "(Actual as { displayName?: string }).displayName = 'Actual';\n")],
    ['every layer of a followed chain', plain(layers, 'memo(Middle)', "Inner.displayName = 'Inner';\nMiddle.displayName = 'Middle';\n")],
    ['the plain export itself', plain('', `forwardRef(${render})`, "Thing.displayName = 'Thing';\n")],
  ];
  for (const [label, text] of allowed) assert.deepEqual(extract({ declarations, source: text }).defaults, { size: 'sm' }, label);

  const forms = (name) => ({ ...writeForms(name, 'render'), 'a non-literal displayName': `${name}.displayName = label;`, 'an Object.assign': `Object.assign(${name}, { render: replacement });`, 'a delete': `delete (${name} as { render?: unknown }).render;` });
  const cases = [
    ...Object.entries(forms('Actual')).flatMap(([label, statement]) => [
      [`plain memo: ${label}`, () => extract({ declarations, source: plain(outer, 'memo(Actual)', statement) }), through('Actual')],
      [`wrapper memo: ${label}`, () => extract({ declarations, source: wrapper(outer, 'memo(Actual)', statement) }), through('Actual')],
    ]),
    // Every layer of a chain, not only the one the export names.
    ...Object.entries(forms('Inner')).map(([label, statement]) => [`inner layer: ${label}`, () => extract({ declarations, source: plain(layers, 'memo(Middle)', statement) }), through('Inner')]),
    ...Object.entries(forms('Middle')).map(([label, statement]) => [`middle layer: ${label}`, () => extract({ declarations, source: wrapper(layers, 'memo(Middle)', statement) }), through('Middle')]),
    // The plain export is itself a binding the component is read through.
    ...Object.entries(forms('Thing')).map(([label, statement]) => [`plain export: ${label}`, () => extract({ declarations, source: plain('', `forwardRef(${render})`, statement) }), through('Thing')]),
  ];
  // A compound part and the const its memo wraps.
  const compound = (statement) => `${imports}const ActualRoot = forwardRef(${render});\nconst ThingRoot = memo(ActualRoot);\nexport const Thing = Object.freeze({ Root: ThingRoot });\n${statement}`;
  const read = (statement) => extract({ declarations: compoundDeclarations, source: compound(statement), part: 'Root' });
  assert.deepEqual(read("ActualRoot.displayName = 'Actual';\nThingRoot.displayName = 'Root';\n").defaults, { size: 'sm' });
  for (const name of ['ActualRoot', 'ThingRoot']) {
    for (const [label, statement] of Object.entries(forms(name))) cases.push([`compound ${name}: ${label}`, () => read(statement), through(name, 'Thing.Root')]);
  }
  assert.deepEqual(accepted(cases), []);
});
