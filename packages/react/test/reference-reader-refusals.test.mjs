// The declaration reader (Decision 0031 typed rendering): what it refuses by name, and its printer, ownership and host
// contract, under TypeScript 7, the production host. What it reads of each construct is in reference-reader.test.mjs.
// The synthetic declarations in support/reference-inputs.mjs hold every construct the reader admits.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { API } from 'typescript/unstable/sync';
import { ReferenceReadError } from '../reference-reader/errors.mjs';
import { createExpander } from '../reference-reader/expand.mjs';
import { assertSession } from '../reference-reader/host.mjs';
import { typescript7Host } from '../reference-reader/host-typescript7.mjs';
import { formatJson } from '../reference-reader/json.mjs';
import { assignOwners } from '../reference-reader/ownership.mjs';
import { printType } from '../reference-reader/printer.mjs';
import { readGraph } from '../reference-reader/graph.mjs';
import { readReference } from '../reference-reader/read.mjs';
import { CONFORMANCE, realInputs, single } from './support/reference-inputs.mjs';
import { read, printed, modelOf, REACT, partOf } from './support/reference-reader-cases.mjs';

const rejection = (declarations, code) => assert.throws(() => read(declarations), (error) => error instanceof ReferenceReadError && error.code === `MUXUI_REACT_REFERENCE_${code}`, code);

test('a host application the reader does not evaluate is refused instead of shown as an attribute envelope', () => {
  const refused = (props) => assert.throws(() => modelOf(`${REACT}declare function makeProps(label: string): { label: string };\nexport declare const Widget: React.FC<${props}>;\n`),
    (error) => error instanceof ReferenceReadError && error.code === 'MUXUI_REACT_REFERENCE_UNSUPPORTED' && /host type the reader does not evaluate/u.test(error.message), props);
  refused('ReturnType<typeof makeProps>');
  refused('Awaited<ReturnType<typeof makeProps>>');
  refused('Pick<ReturnType<typeof makeProps>, "label">');
  refused('Intl.NumberFormatOptions');
  // React's attribute surfaces are the terminal case: they pass through, named exactly.
  const surfaces = modelOf(`${REACT}export declare const Widget: React.FC<React.HTMLAttributes<HTMLDivElement> & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { label: string }>;\n`);
  assert.deepEqual(partOf(surfaces, 'Widget').natives.map(({ type }) => type), ['React.HTMLAttributes<HTMLDivElement>', "Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'>"]);
});

test('an attribute surface passes through as native only when it is applied to a native element', () => {
  const refused = (text, fragment) => assert.throws(() => modelOf(`${REACT}${text}`),
    (error) => error instanceof ReferenceReadError && error.code === 'MUXUI_REACT_REFERENCE_UNSUPPORTED' && error.message.includes('is not a native element') && error.message.includes(fragment), text);
  // A package component is not a native element: its props are declared, so a "native" envelope would hide them.
  refused(`declare const Inner: React.FC<{ label: string }>;
export declare const Outer: React.FC<React.ComponentPropsWithoutRef<typeof Inner>>;
`, 'typeof Inner');
  refused(`export declare function Generic<T extends React.ElementType>(props: React.ComponentPropsWithoutRef<T>): ReactElement | null;
`, 'T');
  refused(`declare const Inner: React.FC<{ label: string }>;
export declare const Outer: React.FC<Pick<React.ComponentPropsWithoutRef<typeof Inner>, 'label'>>;
`, 'typeof Inner');
  // The real thing is accepted: an intrinsic element name, a DOM element type, a parameter constrained to element names.
  const file = modelOf(`${REACT}
type Tag = 'a' | 'button';
export declare function ByName(props: React.ComponentPropsWithoutRef<'div'> & { label: string }): ReactElement | null;
export declare function ByDom(props: React.HTMLAttributes<HTMLDivElement> & { label: string }): ReactElement | null;
export declare function ByParameter<T extends Tag = 'a'>(props: Omit<React.ComponentPropsWithoutRef<T>, 'color'> & { as?: T }): ReactElement | null;
export declare function ByInlineNames<T extends 'p' | 'span'>(props: React.ComponentPropsWithoutRef<T> & { as?: T }): ReactElement | null;
`);
  const natives = (name) => partOf(file, name).natives.map(({ type, omit }) => [type, omit]);
  assert.deepEqual(natives('ByName'), [["React.ComponentPropsWithoutRef<'div'>", undefined]]);
  assert.deepEqual(natives('ByDom'), [['React.HTMLAttributes<HTMLDivElement>', undefined]]);
  assert.deepEqual(natives('ByParameter'), [['React.ComponentPropsWithoutRef<T>', ['color']]]);
  assert.deepEqual(natives('ByInlineNames'), [['React.ComponentPropsWithoutRef<T>', undefined]]);
});

// TextEditor (Decision 0031 tranche 11a): a forwardRef component whose `Root` is the component's own type, props whose
// documents are tuples with a rest, nested method signatures, and a callback that returns a Promise of unknown.
test('a component whose Root is its own type, with tuples, nested methods and a Promise of unknown, reads exactly', () => {
  for (const host of [typescript7Host]) {
    const file = modelOf(`${REACT}
type Block = { type: 'p'; content?: Block[] };
export type Doc = { type: 'doc'; content: [Block, ...Block[]] };
export type Handle = { focus(): void; execute(command: string): boolean };
type OwnProps = {
  value?: Doc;
  onImageRequest?: (actions: { insertImage(src: string, alt?: string): boolean }) => void;
  onRequest?: (request: string, actions: Handle) => void | Promise<unknown>;
};
export type EditorProps = Omit<React.HTMLAttributes<HTMLDivElement>, 'value'> & OwnProps;
type EditorComponent = React.ForwardRefExoticComponent<EditorProps & React.RefAttributes<Handle>> & { Root: EditorComponent };
export declare const Editor: EditorComponent;
`, host);
    const parts = file.exports.find(({ name }) => name === 'Editor').parts;
    assert.deepEqual(parts.map(({ member, form, sameAs }) => [member, form, sameAs]), [[null, 'forwardRef', undefined], ['Root', undefined, 'Editor']], host.name);
    assert.deepEqual(parts[0].ref, { type: 'Handle', refs: ['index#Handle'] }, host.name);
    const members = Object.fromEntries(parts[0].members.map((member) => [member.name, member.type]));
    assert.equal(members.value, 'Doc', host.name);
    assert.equal(members.onImageRequest, '(actions: { insertImage(src: string, alt?: string): boolean }) => void', host.name);
    assert.equal(members.onRequest, '(request: string, actions: Handle) => void | Promise<unknown>', host.name);
    const types = Object.fromEntries(file.types.map((type) => [type.name, type.text]));
    assert.equal(types.Doc, "type Doc = {\n  type: 'doc';\n  content: [Block, ...Block[]];\n};", host.name);
    assert.equal(types.Handle, 'type Handle = {\n  focus(): void;\n  execute(command: string): boolean;\n};', host.name);
  }
  // A part that is another component, not this one, is still not a single component.
  assert.throws(() => modelOf(`${REACT}
type Inner = React.ForwardRefExoticComponent<{ a?: string }> & { Deep: React.ForwardRefExoticComponent<{ b?: string }> };
type Outer = React.ForwardRefExoticComponent<{ c?: string }> & { Inner: Inner };
export declare const Widget: Outer;
`), (error) => error instanceof ReferenceReadError && /a part that is not a single component/u.test(error.message));
});

test('every printed type compiles again: optional unnamed tuple elements are parenthesized', () => {
  const declarations = single(`
type A = { a: 1 };
type B = { b: 2 };
export type Union = [(string | number)?];
export type Fn = [(() => void)?, ...(string | number)[]];
export type Both = [(A & B)?];
export type Keys = [(keyof A)?];
export type Frozen = readonly [(readonly string[])?];
export type Plain = [string[]?, A?];
export type Named = [first?: string | number, ...rest: (A | B)[]];
export {};
`);
  const graph = read(declarations);
  const text = printed(graph);
  assert.equal(text.Union, 'type Union = [(string | number)?];');
  assert.equal(text.Fn, 'type Fn = [(() => void)?, ...(string | number)[]];');
  assert.equal(text.Both, 'type Both = [(A & B)?];');
  assert.equal(text.Plain, 'type Plain = [string[]?, A?];');
  assert.equal(text.Named, 'type Named = [first?: string | number, ...rest: (A | B)[]];');
  const source = `${Object.values(text).join('\n')}\n`;
  const directory = mkdtempSync(join(tmpdir(), 'muxui-roundtrip-'));
  try {
    writeFileSync(join(directory, 'printed.d.ts'), source);
    for (const host of [typescript7Host]) {
      assert.deepEqual(host.open({ directory, files: [join(directory, 'printed.d.ts')] }, (session) => session.diagnostics()), [], `${host.name} compiles what the printer wrote`);
    }
    // The bug this holds off: an unparenthesized union element is not valid TypeScript.
    writeFileSync(join(directory, 'broken.d.ts'), 'type Broken = [string | number?];\n');
    assert.notDeepEqual(typescript7Host.open({ directory, files: [join(directory, 'broken.d.ts')] }, (session) => session.diagnostics()), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

// ---- what the reader refuses, by name -------------------------------------------------------------

const REFUSED = [
  ['an overloaded function', 'OVERLOAD', 'export declare function f(a: string): void;\nexport declare function f(a: number): void;'],
  ['merged interface declarations', 'MERGED', 'export interface M { a: string }\nexport interface M { b: string }'],
  ['a conditional type', 'UNSUPPORTED', 'export type C<T> = T extends string ? 1 : 2;'],
  ['an infer type', 'UNSUPPORTED', 'export type I<T> = T extends Array<infer U> ? U : never;'],
  ['a template literal type with a boolean placeholder', 'UNSUPPORTED', 'export type T = `a${boolean}`;'],
  ['a bigint literal type', 'UNSUPPORTED', 'export type B = 1n;'],
  ['an enum', 'UNSUPPORTED', 'export declare enum E { A }'],
  ['a class', 'UNSUPPORTED', 'export declare class K {}'],
  ['a namespace', 'UNSUPPORTED', 'export declare namespace N { const a: string }'],
  ['a constructor type', 'UNSUPPORTED', 'export type Ctor = new () => object;'],
  ['a construct signature', 'UNSUPPORTED', 'export type S = { new (): object };'],
  ['an import type', 'UNSUPPORTED', "export type I = import('react').ReactNode;"],
  ['a unique symbol', 'UNSUPPORTED', 'export declare const u: unique symbol;'],
  ['a this type', 'UNSUPPORTED', 'export interface T { self(): this }'],
  ['an accessor member', 'UNSUPPORTED', 'export interface A { get x(): string }'],
  ['a computed member name', 'UNSUPPORTED', 'declare const key: unique symbol;\nexport type C = { [key]: string };\nexport {};'],
  ['a constant with no type annotation', 'UNSUPPORTED', 'export declare const k = 1;'],
  ['a nested React namespace', 'UNSUPPORTED', "import type * as React from 'react';\nexport type J = React.JSX.Element;"],
  ['a renamed React namespace', 'UNSUPPORTED', "import type * as R from 'react';\nexport type X = R.ReactNode;"],
  ['a name that does not resolve', 'DIAGNOSTICS', 'export type U = Missing;'],
  ['a module that is not installed', 'DIAGNOSTICS', "import type { Foo } from 'not-installed';\nexport type U = Foo;"],
  ['a syntax error', 'DIAGNOSTICS', 'export type = ;'],
  ['an implicit any', 'DIAGNOSTICS', 'export declare const k;'],
];

for (const [name, code, text] of REFUSED) {
  test(`refuses ${name} with ${code}`, () => rejection(single(text), code));
}

test('a refusal names the chain to the construct, and a diagnostic names its file relative to the package', () => {
  assert.throws(() => read(single('export type C<T> = T extends string ? 1 : 2;')), /MUXUI_REACT_REFERENCE_UNSUPPORTED: index#C: a ConditionalType type$/u);
  assert.throws(() => read(single('export type U = Missing;')), /MUXUI_REACT_REFERENCE_DIAGNOSTICS: program: 1 diagnostics, first: generated\/index\.d\.ts@\d+: TS2304: Cannot find name 'Missing'\.$/u);
});

const declare = (...declarations) => new Map(declarations.map((declaration) => [declaration.id, declaration]));
const member = (name, type, optional = false) => ({ member: 'property', name, optional, readonly: false, type });
const keyword = (name) => ({ kind: 'keyword', name });
const refTo = (id) => ({ kind: 'reference', id, name: id.split('#')[1] });
const expandFrom = (types, type) => createExpander(types).expand(type, 'test');
const refusal = (code) => (error) => error instanceof ReferenceReadError && error.code === `MUXUI_REACT_REFERENCE_${code}`;

test('props the reader cannot read exactly are refused: cycles, differing duplicates, unbound parameters, utility types', () => {
  const alias = (id, type) => ({ id, name: id.split('#')[1], kind: 'alias', type });
  assert.throws(() => expandFrom(declare(alias('x#A', refTo('x#B')), alias('x#B', refTo('x#A'))), refTo('x#A')), refusal('CYCLE'));
  const duplicate = { kind: 'intersection', members: [{ kind: 'object', members: [member('a', keyword('string'))] }, { kind: 'object', members: [member('a', keyword('number'))] }] };
  assert.throws(() => expandFrom(new Map(), duplicate), /UNSUPPORTED.*declares a twice, as string and number/u);
  assert.throws(() => expandFrom(new Map(), { kind: 'parameter', name: 'T' }), /UNSUPPORTED.*type parameter \(T\)/u);
  const host = (name, ...typeArguments) => ({ kind: 'host', name, origin: 'library', typeArguments });
  assert.throws(() => expandFrom(new Map(), host('Partial', { kind: 'object', members: [] })), /UNSUPPORTED.*Partial is a utility type/u);
  const arms = { kind: 'union', members: [{ kind: 'object', members: [member('a', keyword('string')), member('mode', { kind: 'literal', value: 'x' })] }, { kind: 'object', members: [member('b', keyword('string')), member('mode', { kind: 'literal', value: 'y' })] }] };
  assert.throws(() => expandFrom(new Map(), host('Omit', arms, { kind: 'literal', value: 'mode' })), /UNSUPPORTED.*Omit over 2 alternatives that still differ/u);
  assert.throws(() => expandFrom(new Map(), keyword('string')), /UNSUPPORTED.*keyword type where props are declared/u);
});

test('an export that resolves outside the package, React and the library is refused as ORIGIN', () => {
  const stub = Object.fromEntries(['diagnostics', 'sourceFile', 'exportsOf', 'resolve', 'kind', 'optional', 'hasModifier', 'defaultOf', 'operator', 'literalOf', 'doc', 'fileOf', 'startOf'].map((name) => [name, () => []]));
  const session = { ...stub, exportsOf: () => [{ name: 'Foreign', resolved: { kind: 'declared', name: 'Foreign', declarations: [{}], origin: 'other' } }] };
  assert.throws(() => readGraph(assertSession(session), [{ key: '.', path: 'x' }]), refusal('ORIGIN'));
});

// ---- the printer ----------------------------------------------------------------------------------

test('the printer parenthesizes exactly what the grammar needs', () => {
  const fn = { kind: 'function', parameters: [], returnType: keyword('void') };
  const union = { kind: 'union', members: [keyword('string'), keyword('number')] };
  const intersection = { kind: 'intersection', members: [refTo('x#A'), refTo('x#B')] };
  assert.equal(printType({ kind: 'array', element: union }), '(string | number)[]');
  assert.equal(printType({ kind: 'array', element: fn }), '(() => void)[]');
  assert.equal(printType({ kind: 'union', members: [fn, intersection] }), '(() => void) | (A & B)');
  assert.equal(printType({ kind: 'intersection', members: [union, refTo('x#C')] }), '(string | number) & C');
  assert.equal(printType({ kind: 'keyof', type: union }), 'keyof (string | number)');
  assert.equal(printType({ kind: 'readonly', type: { kind: 'array', element: keyword('string') } }), 'readonly string[]');
  assert.equal(printType({ kind: 'indexed', object: union, index: { kind: 'literal', value: 0 } }), '(string | number)[0]');
  assert.equal(printType({ kind: 'template', parts: [{ kind: 'literal', value: '`${' }, keyword('number')] }), '`\\`\\${${number}`');
  assert.equal(printType({ kind: 'object', members: [] }), '{}');
});

// ---- ownership ------------------------------------------------------------------------------------

const ownershipEntries = [{ key: '.', exports: [{ name: 'Menu', value: 'menu#Menu' }, { name: 'MenuItemProps', type: 'menu#MenuItemProps' }, { name: 'CheckboxGroupProps', type: 'fields#CheckboxGroupProps' }, { name: 'ControlSize', type: 'fields#ControlSize' }, { name: 'SelectNativeProps', type: 'select-native#SelectNativeProps' }] }];
const ownershipFamilies = [
  { slug: 'menu', exportName: 'Menu', source: 'packages/react/src/menu.ts', module: '.' },
  { slug: 'checkbox', exportName: 'Checkbox', source: 'packages/react/src/fields.ts', module: '.' },
  { slug: 'checkbox-group', exportName: 'CheckboxGroup', source: 'packages/react/src/fields.ts', module: '.' },
  { slug: 'select-native', exportName: 'SelectNative', source: 'packages/react/src/supplemental/select-native.ts', module: '.' },
];
const ownershipSources = new Map([['menu', 'packages/react/src/menu.ts'], ['fields', 'packages/react/src/fields.ts'], ['select-native', 'packages/react/src/supplemental/select-native.ts']]);
const exceptionFor = { '.': { ControlSize: { owner: 'shared', reason: 'every field family uses it' } } };

test('ownership: a name, a file, the longest family prefix, then an explicit exception with its reason', () => {
  const owners = assignOwners({ entries: ownershipEntries, families: ownershipFamilies, sources: ownershipSources, exceptions: exceptionFor });
  const ownerOf = (name) => owners.get(`.\0${name}`);
  assert.deepEqual([ownerOf('Menu').owner, ownerOf('Menu').rule], ['menu', 'name']);
  assert.deepEqual([ownerOf('MenuItemProps').owner, ownerOf('MenuItemProps').rule], ['menu', 'file']);
  assert.deepEqual([ownerOf('CheckboxGroupProps').owner, ownerOf('CheckboxGroupProps').rule], ['checkbox-group', 'prefix'], 'the longest prefix is CheckboxGroup, not Checkbox');
  assert.deepEqual([ownerOf('ControlSize').owner, ownerOf('ControlSize').reason], ['shared', 'every field family uses it']);
});

test('ownership: an export no rule reaches, a stale exception, and a made-up owner all fail by name', () => {
  const owned = (exceptions, entries = ownershipEntries) => () => assignOwners({ entries, families: ownershipFamilies, sources: ownershipSources, exceptions });
  assert.throws(owned({}), /OWNERSHIP.*1 public exports have no owner.*\. ControlSize/u);
  assert.throws(owned({ '.': { ...exceptionFor['.'], Menu: { owner: 'shared', reason: 'x' } } }), /OWNERSHIP.*\. Menu: the exception is stale: the name rule already gives menu/u);
  assert.throws(owned({ '.': { ControlSize: { owner: 'nobody', reason: 'x' } } }), /OWNERSHIP.*names nobody, which is not a family/u);
  assert.throws(owned({ '.': { ...exceptionFor['.'], Gone: { owner: 'shared', reason: 'x' } } }), /OWNERSHIP.*exceptions for exports that no longer exist: \. Gone/u);
});

// ---- the compiler host ----------------------------------------------------------------------------

test('the production host is TypeScript 7 at the exact version the manifest pins', () => {
  const manifest = JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'));
  assert.match(manifest.devDependencies.typescript, /^\d+\.\d+\.\d+$/u, 'the unstable API is pinned exactly');
  assert.equal(typescript7Host.version, manifest.devDependencies.typescript);
  assert.match(typescript7Host.version, /^7\./u);
});

test('a host that lacks part of the contract is refused', () => {
  assert.throws(() => assertSession({ diagnostics: () => [] }), /MUXUI_REACT_REFERENCE_HOST: the session lacks sourceFile/u);
});

test('the compiler session closes and the scratch directories go when reading succeeds and when it fails', () => {
  const closes = [];
  const close = API.prototype.close;
  API.prototype.close = function observed() {
    closes.push(this);
    return close.call(this);
  };
  // Test files run side by side and the others read declarations too, so this one watches a temporary directory of its own.
  const outer = process.env.TMPDIR;
  const own = mkdtempSync(join(tmpdir(), 'muxui-scratch-watch-'));
  process.env.TMPDIR = own;
  try {
    read(CONFORMANCE);
    assert.equal(closes.length, 1);
    assert.throws(() => read(single('export type C<T> = T extends string ? 1 : 2;')));
    assert.equal(closes.length, 2, 'a refusal closes the session too');
    let during = 0;
    assert.throws(() => typescript7Host.open({ directory: own, files: [] }, () => { during = readdirSync(own).length; throw new Error('inside'); }), /inside/u);
    assert.equal(closes.length, 3);
    assert.ok(during > 0, 'the host did make a scratch directory');
    assert.deepEqual(readdirSync(own), [], 'no scratch directory is left behind');
  } finally {
    API.prototype.close = close;
    if (outer === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = outer;
    rmSync(own, { recursive: true, force: true });
  }
});

// ---- the same bytes on every read ----------------------------------------------------------------

const serialize = ({ inventory, files }) => [formatJson(inventory), ...[...files].map(([name, file]) => `${name}\n${formatJson(file)}`)].join('\n');

test('the model holds no absolute path, no scratch directory and no compiler version, and reads the same twice', () => {
  const inputs = realInputs();
  const first = serialize(readReference(inputs));
  assert.equal(serialize(readReference(inputs)), first);
  assert.doesNotMatch(first, /\/(?:Users|home|private|var|tmp)\/|muxui-reference-|node_modules|typescript/u);
});
