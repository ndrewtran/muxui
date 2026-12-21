// The declaration reader (Decision 0031 typed rendering): what it reads of each construct, under TypeScript 7, the
// production host. What it refuses by name, and its printer, ownership and host contract, are in
// reference-reader-refusals.test.mjs.
// The synthetic declarations in support/reference-inputs.mjs hold every construct the reader admits.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ReferenceReadError } from '../reference-reader/errors.mjs';
import { typescript7Host } from '../reference-reader/host-typescript7.mjs';
import { printDeclaration, printType } from '../reference-reader/printer.mjs';
import { readReference } from '../reference-reader/read.mjs';
import { CONFORMANCE, fixtureManifest, ownedByFixture, single, withHeaders } from './support/reference-inputs.mjs';
import { read, printed, modelOf, REACT, partOf } from './support/reference-reader-cases.mjs';

function conformanceModel(host) {
  const graph = read(CONFORMANCE, host);
  return readReference({ declarations: CONFORMANCE, manifest: fixtureManifest, host, families: [], exceptions: ownedByFixture(graph), untypedEntries: {} });
}

// ---- what the reader reads ------------------------------------------------------------------------

test('every type construct prints as the declaration wrote it, in the order it wrote it', () => {
  const text = printed(read(CONFORMANCE));
  assert.equal(text.Literals, "type Literals = 'a' | 'b\\'c' | 1 | -2 | true | false | null;");
  assert.equal(text.Templates, "type Templates = `${number}${'px' | 'rem'}` | `var(${string})`;");
  assert.equal(text.Nested, "type Nested = 'a' | 'b' | 'c' | 'd' | 'e';");
  assert.equal(text.Tuples, 'type Tuples = [string, number?, ...boolean[]] | readonly [a: string, b?: number] | [first: string, ...rest: number[]];');
  assert.equal(text.Indexed, "type Indexed = Keywords['s'] | Keywords['n'];");
  assert.equal(text.Query, 'type Query = typeof Count;');
  assert.equal(text.Mapped, "type Mapped = { readonly [K in 'a' | 'b']?: string } & { -readonly [K in keyof Keywords as Exclude<K, 'a'>]-?: Keywords[K] };");
  assert.equal(text.Arrays, 'type Arrays = {\n  list: string[];\n  ro: readonly string[];\n  fn: (() => void)[];\n  un: (string | number)[];\n  k: keyof Keywords;\n};');
  assert.equal(text.Keywords, 'type Keywords = {\n  s: string;\n  n: number;\n  b: boolean;\n  big: bigint;\n  sym: symbol;\n  o: object;\n  v: void;\n  u: undefined;\n  nu: null;\n  ne: never;\n  unk: unknown;\n  a: any;\n};');
  assert.equal(text.Functions, [
    'type Functions = {',
    '  plain: (a: string, b?: number, ...rest: boolean[]) => void;',
    "  generic: <T extends string = 'x', U = T>(value: T, other: U) => [T, U];",
    '  nested: (callback: (event: Size) => void) => () => void;',
    '  guard: (value: unknown) => value is string;',
    '  asserts: (value: unknown) => asserts value is string;',
    '  assertsOnly: (value: unknown) => asserts value;',
    '};',
  ].join('\n'));
  assert.equal(text.Members, [
    'type Members = {',
    '  required: string;',
    '  optional?: number;',
    '  readonly frozen: string;',
    '  readonly frozenOptional?: string;',
    "  'quoted-name'?: boolean;",
    '  method(a: string): void;',
    '  optionalMethod?(): number;',
    '  genericMethod<T>(value: T): T;',
    '  explicit?: string | undefined;',
    '  declaredNever?: never;',
    '  [key: string]: unknown;',
    '  (call: string): number;',
    '};',
  ].join('\n'));
  assert.equal(text.Generic, "interface Generic<T extends string = 'a', U = T> extends Named {\n  value: T;\n  other: U;\n}");
  assert.equal(text.Extends, "interface Extends extends Generic<'b'>, React.HTMLAttributes<HTMLDivElement> {\n  extra: number;\n}");
});

test('a host type is named as React or the library spells it, however the file imported it', () => {
  const hosts = read(CONFORMANCE).types.find(({ name }) => name === 'Hosts');
  assert.equal(printDeclaration(hosts), [
    'type Hosts = {',
    '  node: React.ReactNode;',
    '  qualified: React.ReactNode;',
    '  format: Intl.NumberFormatOptions;',
    '  promise: Promise<void>;',
    '  list: Array<string>;',
    '  record: Record<string, number>;',
    '  element: HTMLDivElement;',
    '  exclude: Exclude<React.ReactNode, null | undefined | boolean>;',
    '};',
  ].join('\n'));
});

test('functions and constants keep their signatures, and a destructured parameter reads as the props it is', () => {
  const graph = read(CONFORMANCE);
  const value = (name) => graph.values.find((declaration) => declaration.name === name);
  assert.equal(value('Destructured').parameters[0].name, 'props');
  assert.deepEqual(value('read').parameters.map(({ name, rest }) => [name, rest ?? false]), [['input', false], ['more', true]]);
  assert.equal(value('read').doc, 'Reads the value.');
  assert.equal(value('isSized').returnType.kind, 'predicate');
  assert.equal(printType(value('Fixed').type), "readonly ['a', 'b']");
});

test('the graph names each export of each entry point, with the declaration it resolves to', () => {
  const graph = read(CONFORMANCE);
  const [entry] = graph.entries;
  assert.equal(entry.key, '.');
  const byName = Object.fromEntries(entry.exports.map((item) => [item.name, item]));
  assert.equal(byName.Size.type, 'shared#Size');
  assert.equal(byName.Box.value, 'parts#Box:value');
  assert.equal(byName.BoxProps.type, 'parts#BoxProps');
  assert.deepEqual(entry.exports.map(({ name }) => name), [...entry.exports.map(({ name }) => name)].sort());
});

// ---- the model: components, alternatives, refs ----------------------------------------------------

const exportsOf = (model) => Object.fromEntries(model.files.get('shared.json').exports.map((item) => [item.name, item]));
const names = (members) => members.map(({ name }) => name);

test('a forwardRef component names its ref, its members, and the host surface it passes through', () => {
  const { Box } = exportsOf(conformanceModel());
  const [part] = Box.parts;
  assert.deepEqual([part.member, part.form, part.ref], [null, 'forwardRef', { type: 'HTMLDivElement' }]);
  assert.deepEqual(names(part.members), ['label', 'size', 'onPick', 'tone']);
  assert.deepEqual(part.natives, [{ type: 'React.HTMLAttributes<HTMLDivElement>', omit: ['label', 'size', 'onPick', 'tone'] }]);
  const [label, size, , tone] = part.members;
  assert.equal(label.doc, 'The shown label.');
  assert.equal('doc' in size, false, 'a member without a comment has none');
  assert.deepEqual(size.values, ['sm', 'md', 'lg']);
  assert.deepEqual(tone.values, ['calm', 'loud']);
});

test('alternatives keep what every arm shares once, and "not declared" apart from a declared never', () => {
  const { Chooser } = exportsOf(conformanceModel());
  const [part] = Chooser.parts;
  assert.deepEqual(names(part.members), ['label', 'size', 'onPick', 'tone']);
  assert.equal(part.alternatives.length, 3);
  const [first, second, third] = part.alternatives.map(({ members }) => Object.fromEntries(members.map((member) => [member.name, member])));
  assert.deepEqual(first['aria-label'], { name: 'aria-label', type: 'string' });
  assert.deepEqual(first['aria-labelledby'], { name: 'aria-labelledby', optional: true, never: true, type: 'never' });
  assert.deepEqual(Object.keys(third), ['title'], 'the title arm does not declare the aria members at all');
  assert.equal(second['aria-label'].never, true);
});

test('a ref that differs per alternative is recorded per alternative, with a declared never kept', () => {
  const { Layout } = exportsOf(conformanceModel());
  const [part] = Layout.parts;
  assert.equal('ref' in part, false);
  assert.deepEqual(part.alternatives.map(({ ref }) => ref), [{ type: 'HTMLDivElement' }, { never: true }]);
  assert.deepEqual(part.alternatives.map(({ members }) => names(members)), [['layout', 'rows'], ['layout', 'columns']]);
});

test('every component form is read: FC, ComponentType, functions, call signatures, compounds and self reference', () => {
  const model = exportsOf(conformanceModel());
  assert.equal(model.Fc.parts[0].form, 'FC');
  assert.equal(model.Ct.parts[0].form, 'ComponentType');
  assert.equal(model.functionComponent.kind, 'component');
  assert.equal(model.Destructured.parts[0].form, 'function');
  const [call, item] = model.List.parts;
  assert.deepEqual([call.member, call.form, item.member, item.form], [null, 'call', 'Item', 'forwardRef']);
  assert.deepEqual(call.typeParameters, [{ name: 'T', constraint: '{ id: string }', default: '{ id: string }' }]);
  assert.deepEqual(call.members.map(({ type }) => type), ['T[]', '(item: T) => React.ReactNode']);
  assert.deepEqual(model.Panel.parts.map(({ member, form }) => [member, form]), [['Root', 'forwardRef'], ['Title', 'FC'], ['Close', 'function']]);
  assert.deepEqual(model.Self.parts[1], { member: 'Root', sameAs: 'Self' });
  assert.equal(model.hook.kind, 'function');
  assert.equal(model.hook.signature, 'hook(): { size: Size }');
});

test('Omit and Pick of Mux UI types are evaluated, and of host types are kept as exact applications', () => {
  const model = exportsOf(conformanceModel());
  const picked = model.PickedComponent.parts[0];
  assert.deepEqual(names(picked.members), ['label', 'size']);
  assert.deepEqual(picked.natives, [{ type: "Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className'>" }]);
  const agreed = model.AgreeComponent.parts[0];
  assert.deepEqual(names(agreed.members), ['a'], 'Omit over arms that agree once the key is gone is one arm');
  assert.equal('alternatives' in agreed, false);
});

test('a duplicate member in an intersection is kept only when both declarations spell one type', () => {
  const model = exportsOf(conformanceModel());
  const dup = model.DupComponent.parts[0].members;
  assert.deepEqual(dup.map(({ name, optional }) => [name, optional ?? false]), [['size', false], ['flag', false], ['run', false]], 'required wins, as TypeScript intersects it');
  // A required `{}` only makes the optional callback required: `F & {}` is `F`.
  assert.equal(dup.find(({ name }) => name === 'run').type, '(value: string) => void');
  const docs = Object.fromEntries(model.DocComponent.parts[0].members.map(({ name, doc }) => [name, doc]));
  assert.deepEqual(docs, { both: 'left doc', onlyLeft: undefined, onlyRight: 'right only' }, 'the first declaration with a comment wins; none is invented');
});

test('every public type is in its owner file with its printed declaration, members and finite values', () => {
  const file = conformanceModel().files.get('shared.json');
  const byName = Object.fromEntries(file.types.map((type) => [type.name, type]));
  assert.deepEqual(byName.Size.values, ['sm', 'md', 'lg']);
  assert.equal(byName.Size.text, "type Size = 'sm' | 'md' | 'lg';");
  assert.deepEqual(byName.Size.public, [{ entry: '.', name: 'Size' }]);
  assert.equal('public' in byName.Own, false, 'a type the entry points do not export is internal and says so');
  assert.deepEqual(byName.Members.members.map(({ name }) => name), ['required', 'optional', 'frozen', 'frozenOptional', 'quoted-name', 'method', 'optionalMethod', 'genericMethod', 'explicit', 'declaredNever']);
  const members = Object.fromEntries(byName.Members.members.map((member) => [member.name, member]));
  assert.equal(members.required.doc, 'A documented property.');
  assert.equal(members.frozen.readonly, true);
  assert.equal(members.method.method, true);
  assert.equal(members.method.type, '(a: string): void');
  assert.deepEqual([members.explicit.explicitUndefined, members.declaredNever.never], [true, true]);
  assert.deepEqual(file.sources, {
    index: 'packages/react/src/fixture/index.ts',
    parts: 'packages/react/src/fixture/parts.ts',
    shared: 'packages/react/src/fixture/shared.ts',
  });
});

test('an interface lists its bases, and an alias of Base & { ... } lists the same, so no member is repeated or lost', () => {
  const declarations = single(`
export interface Base { id: string; label?: string }
export interface Extended extends Base { extra: number }
export type Mixed = Base & { color?: 'a' | 'b' };
export type Opaque<T> = Base & T;
`);
  const graph = read(declarations);
  const { files } = readReference({ declarations, manifest: fixtureManifest, families: [], exceptions: ownedByFixture(graph), untypedEntries: {} });
  const byName = Object.fromEntries(files.get('shared.json').types.map((type) => [type.name, type]));
  assert.deepEqual(byName.Extended.extends, [{ type: 'Base', refs: ['index#Base'] }]);
  assert.deepEqual(byName.Extended.members.map(({ name }) => name), ['extra']);
  assert.deepEqual(byName.Mixed.extends, [{ type: 'Base', refs: ['index#Base'] }]);
  assert.deepEqual(byName.Mixed.members.map(({ name, values }) => [name, values]), [['color', ['a', 'b']]]);
  assert.equal('extends' in byName.Opaque, false, 'an intersection with a type parameter is text only');
  assert.equal(byName.Opaque.members, undefined);
});

test('a forwarded ref keeps whether it is required, and Omit and Pick take it away like any other key', () => {
  const file = modelOf(`${REACT}
type Optional = { a?: string; ref?: never };
type Required = { a?: string; ref: never };
export declare function Loose(props: Optional): ReactElement | null;
export declare function Strict(props: Required): ReactElement | null;
type Forwarded = { a: string } & React.RefAttributes<HTMLDivElement>;
export declare function Kept(props: Forwarded): ReactElement | null;
export declare function Omitted(props: Omit<Forwarded, 'ref'>): ReactElement | null;
export declare function Picked(props: Pick<Forwarded, 'a'>): ReactElement | null;
export declare function PickedWithRef(props: Pick<Forwarded, 'a' | 'ref'>): ReactElement | null;
`);
  assert.deepEqual(partOf(file, 'Loose').ref, { never: true });
  assert.deepEqual(partOf(file, 'Strict').ref, { never: true, required: true });
  assert.deepEqual(partOf(file, 'Kept').ref, { type: 'HTMLDivElement' });
  assert.equal(partOf(file, 'Omitted').ref, null, 'Omit<..., "ref"> leaves no ref');
  assert.equal(partOf(file, 'Picked').ref, null, 'a Pick that leaves ref out leaves no ref');
  assert.deepEqual(partOf(file, 'PickedWithRef').ref, { type: 'HTMLDivElement' });
  assert.deepEqual(partOf(file, 'Omitted').members.map(({ name }) => name), ['a']);
});

test('keyof a type with a forwarded ref includes ref, so Omit and Pick of those keys take it away or keep it', () => {
  for (const host of [typescript7Host]) {
    const file = modelOf(`${REACT}
type P = { a: string } & React.RefAttributes<HTMLDivElement>;
type Q = { b?: string; ref?: never };
export declare function OmitAll(props: Omit<P, keyof P>): ReactElement | null;
export declare function PickAll(props: Pick<P, keyof P>): ReactElement | null;
export declare function OmitAllNever(props: Omit<Q, keyof Q>): ReactElement | null;
export declare function PickAllNever(props: Pick<Q, keyof Q>): ReactElement | null;
`, host);
    const at = (name) => partOf(file, name);
    assert.equal(at('OmitAll').ref, null, `${host.name}: Omit<P, keyof P> leaves no ref`);
    assert.deepEqual(at('OmitAll').members, [], host.name);
    assert.deepEqual(at('PickAll').ref, { type: 'HTMLDivElement' }, `${host.name}: Pick<P, keyof P> keeps the ref`);
    assert.deepEqual(at('PickAll').members.map(({ name }) => name), ['a'], host.name);
    assert.equal(at('OmitAllNever').ref, null, `${host.name}: a declared ref?: never is a key too`);
    assert.deepEqual(at('PickAllNever').ref, { never: true }, host.name);
  }
});

test('props that overload a method are refused as OVERLOAD instead of keeping one signature', () => {
  assert.throws(() => modelOf(`${REACT}
export interface Props { onPick(value: string): void; onPick(value: number): void }
export declare function Picker(props: Props): ReactElement | null;
`), (error) => error instanceof ReferenceReadError && error.code === 'MUXUI_REACT_REFERENCE_OVERLOAD' && /onPick is declared more than once/u.test(error.message));
  // A method the interface redeclares over a base's is an override, not an overload.
  const file = modelOf(`${REACT}
interface Base { onPick(value: string): void }
export interface Derived extends Base { onPick(value: 'a'): void }
export declare function Picker(props: Derived): ReactElement | null;
`);
  assert.equal(partOf(file, 'Picker').members[0].type, "(value: 'a'): void");
});

test('a value a type reaches through typeof is printed with it, with its provenance', () => {
  const file = modelOf(`
declare const Internal: { readonly tag: 'ok' };
declare function makeProps(label: string): { label: string };
export type X = typeof Internal;
export type Y = ReturnType<typeof makeProps>;
export {};
`);
  const byName = Object.fromEntries(file.values.map((value) => [value.name, value]));
  assert.deepEqual(Object.keys(byName), ['Internal', 'makeProps']);
  assert.equal(byName.Internal.text, "declare const Internal: {\n  readonly tag: 'ok';\n};");
  assert.equal(byName.Internal.kind, 'const');
  assert.equal('public' in byName.Internal, false, 'an internal value says so');
  assert.equal(byName.makeProps.text, 'declare function makeProps(label: string): { label: string };');
  assert.deepEqual(file.sources, { index: 'packages/react/src/fixture/index.ts' });
  assert.deepEqual(file.types.find(({ name }) => name === 'X').refs, ['index#Internal:value']);
  // A value no type reaches is not listed, so existing files do not change.
  assert.equal('values' in modelOf('export type Z = string;\nexport {};'), false);
});

test('a type and a value that share a name stay two declarations, internal or exported', () => {
  const hosts = [typescript7Host];
  for (const host of hosts) {
    // Internal: `Internal` reaches the interface, `typeof Internal` the constant, and the model holds both.
    const internal = modelOf(`
interface Internal { readonly tag: 'type' }
declare const Internal: { readonly tag: 'value' };
export type Both = { type: Internal; value: typeof Internal };
export {};
`, host);
    const types = Object.fromEntries(internal.types.map((type) => [type.id, type]));
    assert.deepEqual(Object.keys(types).sort(), ['index#Both', 'index#Internal'], host.name);
    assert.match(types['index#Internal'].text, /^interface Internal \{/u, host.name);
    assert.deepEqual(internal.values.map(({ id, name, kind }) => [id, name, kind]), [['index#Internal:value', 'Internal', 'const']], host.name);
    assert.deepEqual(types['index#Both'].refs, ['index#Internal', 'index#Internal:value'], host.name);
    assert.equal(internal.values[0].text, "declare const Internal: {\n  readonly tag: 'value';\n};", host.name);

    // Exported: one public name for both, listed once in the inventory as a type and a value, both reachable.
    const declarations = single(`
export interface Shared { readonly tag: 'type' }
export declare const Shared: Readonly<Record<string, string>>;
export type Reach = { type: Shared; value: typeof Shared };
`);
    const { files, inventory } = readReference({ declarations, manifest: fixtureManifest, host, families: [], exceptions: ownedByFixture(read(declarations, host)), untypedEntries: {} });
    const exported = files.get('shared.json');
    assert.deepEqual(inventory.entries[0].exports.map(({ name, kind }) => [name, kind]), [['Reach', 'type'], ['Shared', 'type and value']], host.name);
    assert.deepEqual(exported.types.map(({ id }) => id), ['index#Reach', 'index#Shared'], host.name);
    assert.deepEqual(exported.values.map(({ id, public: where }) => [id, where]), [['index#Shared:value', [{ entry: '.', name: 'Shared' }]]], host.name);
    assert.deepEqual(exported.exports.map(({ name, kind }) => [name, kind]), [['Shared', 'value']], host.name);
  }
});

// A declaration file cannot import and declare one name, so a package that moves a type to its own module and keeps
// the public name where it was writes `import type { X as Renamed }` and `export type X = Renamed`. That alias adds
// nothing, and read as a declaration it would make two types called X in one model whose text reads `type X = X`.
test('a bare alias that gives another module\'s type its own name again is that type, and any other alias stays a declaration', () => {
  const part = "export type X = { kind: 'x' };\nexport interface Box<T> { value: T }\nexport type Defaulted<T = string> = { value: T };\nexport type Pair<A = string, B = number> = { a: A; b: B };\nexport type Mandatory<T> = { value: T };";
  const graphOf = (index, host) => read(withHeaders({ 'part.d.ts': part, 'index.d.ts': `import type { X as Renamed, Box as RenamedBox, Defaulted as RenamedDefaulted, Pair as RenamedPair, Mandatory as RenamedMandatory } from './part.js';\n${index}` }), host);
  for (const host of [typescript7Host]) {
    const same = graphOf('export type X = Renamed;\nexport type Uses = { event: X };', host);
    assert.deepEqual(same.types.map(({ id }) => id), ['index#Uses', 'part#X'], host.name);
    assert.deepEqual(same.entries[0].exports, [{ name: 'Uses', type: 'index#Uses' }, { name: 'X', type: 'part#X' }], host.name);
    assert.deepEqual(printed(same), { Uses: 'type Uses = {\n  event: X;\n};', X: "type X = {\n  kind: 'x';\n};" }, host.name);
    assert.deepEqual(same.types[0].type.members[0].type, { kind: 'reference', id: 'part#X', name: 'X' }, host.name);

    // Each near miss breaks one of the three conditions (the alias's body is a bare reference, to a package type, of its own
    // name) or one of the two it states (no type parameters, no type arguments), and stays a declaration of its own.
    const idsOfIndex = (text) => graphOf(text, host).types.map(({ id }) => id);
    const renamed = graphOf('export type Y = Renamed;', host);
    assert.deepEqual(renamed.types.map(({ id }) => id), ['index#Y', 'part#X'], `${host.name}: another name`);
    assert.equal(printed(renamed).Y, 'type Y = X;', host.name);
    assert.deepEqual(idsOfIndex('export type X<T = string> = Renamed;'), ['index#X', 'part#X'], `${host.name}: a type parameter`);
    assert.deepEqual(idsOfIndex('export type Box = RenamedBox<string>;'), ['index#Box', 'part#Box'], `${host.name}: a type argument`);
    assert.deepEqual(idsOfIndex('export type Box<T> = RenamedBox<T>;'), ['index#Box', 'part#Box'], `${host.name}: both`);
    const wider = graphOf('export type X = Renamed & { extra: 1 };', host);
    assert.deepEqual(wider.types.map(({ id }) => id), ['index#X', 'part#X'], `${host.name}: more than the reference`);
    assert.match(printDeclaration(wider.types.find(({ id }) => id === 'index#X')), /extra: 1/u, host.name);
    assert.deepEqual(idsOfIndex('export type X = (Renamed);'), ['index#X', 'part#X'], `${host.name}: parenthesized`);
    // A generic target is no collapse either: `type Defaulted = RenamedDefaulted` fixes the default, and `Defaulted<number>` is an error
    // on the alias, which a collapsed `Defaulted<T = string>` would hide. Defaults on one or on every parameter alike.
    const fixed = graphOf('export type Defaulted = RenamedDefaulted;', host);
    assert.deepEqual(fixed.types.map(({ id }) => id), ['index#Defaulted', 'part#Defaulted'], `${host.name}: a defaulted generic target`);
    assert.deepEqual(idsOfIndex('export type Pair = RenamedPair;'), ['index#Pair', 'part#Pair'], `${host.name}: every parameter defaulted`);
    // A generic target with a parameter that has no default cannot be named bare at all: the compiler refuses it, so the read fails by name.
    assert.throws(() => graphOf('export type Mandatory = RenamedMandatory;', host), (error) => error instanceof ReferenceReadError && error.code === 'MUXUI_REACT_REFERENCE_DIAGNOSTICS', `${host.name}: a generic target without defaults`);
    // A type of React or the library is no package type, even under the alias's own name.
    const hostAlias = graphOf("import type { ReactNode as Node } from 'react';\nexport type ReactNode = Node;", host);
    assert.deepEqual(hostAlias.types.map(({ id }) => id), ['index#ReactNode'], `${host.name}: a host type`);
    assert.equal(printed(hostAlias).ReactNode, 'type ReactNode = React.ReactNode;', host.name);
  }
});
