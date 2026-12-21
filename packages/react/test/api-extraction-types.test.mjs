// The API extraction (Decision 0031), one group of its tests: named, recursive, record, heritage, tuple, method and Promise types, compound exports and component wrappers.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { ApiExtractionError, HOST_ALLOWLIST, extractApis, hostEntryKey } from '../api-extraction/extract.mjs';
import { packageRoot, header, ownProps, extract, rejects, host, keyword } from './support/api-extraction-fixtures.mjs';

test('a recursive Mux UI-owned type is defined once and referenced by name', () => {
  const api = extract({ declarations: ownProps('  items?: readonly ThingItem[];', 'export interface ThingItem { id: string; children?: ThingItem[]; }\n') });
  assert.deepEqual(api.propDetails.items.type, { kind: 'array', element: { kind: 'reference', name: 'ThingItem' }, readonly: true });
  assert.deepEqual(api.types, {
    ThingItem: {
      type: {
        kind: 'object',
        members: [
          { name: 'id', type: { kind: 'string' }, required: true, readonly: false },
          { name: 'children', type: { kind: 'array', element: { kind: 'reference', name: 'ThingItem' }, readonly: false }, required: false, readonly: false },
        ],
      },
    },
  });
});

test('a record is an object type whose one member is a string index signature', () => {
  const api = extract({
    declarations: ownProps('  values?: ThingValues;\n  counts?: { [key: string]: number };', 'export type ThingValues = { readonly [column: string]: string | null };\n'),
  });
  assert.deepEqual(api.propDetails.values.type, { kind: 'reference', name: 'ThingValues' });
  assert.deepEqual(api.types.ThingValues.type, { kind: 'record', value: { kind: 'union', members: [{ kind: 'string' }, { kind: 'null' }] }, readonly: true });
  assert.deepEqual(api.propDetails.counts.type, { kind: 'record', value: { kind: 'number' }, readonly: false });
  // An interface holds a record the same way.
  assert.deepEqual(extract({ declarations: ownProps('  values?: ThingValues;', 'export interface ThingValues { readonly [column: string]: boolean }\n') }).types.ThingValues.type,
    { kind: 'record', value: { kind: 'boolean' }, readonly: true });
  const cases = [
    ['  bad?: { [key: number]: string };', '', /Thing\.bad: an index signature takes one string key/u],
    ['  bad?: { [key: symbol]: string };', '', /Thing\.bad: an index signature takes one string key/u],
    ['  bad?: { [key: `id-${string}`]: string };', '', /Thing\.bad: an index signature takes one string key/u],
    ['  bad?: { [key: string]: string; id: string };', '', /Thing\.bad: an index signature is in the grammar only as the one member of its object type/u],
    ['  bad?: { [key: string]: string; [key: number]: string };', '', /Thing\.bad: an index signature is in the grammar only as the one member/u],
    ['  bad?: Mixed;', 'export interface Mixed { [key: string]: string; id: string }\n', /Thing\.bad -> Mixed: an index signature is in the grammar only as the one member/u],
    // The value is read by the same grammar, with the chain naming the key.
    ['  bad?: { [key: string]: any };', '', /Thing\.bad\[string\]: any is not in the grammar/u],
  ];
  for (const [members, extra, pattern] of cases) rejects(ownProps(members, extra), pattern);
  // OwnProps itself takes only named props.
  rejects(ownProps('  size?: string;\n  [key: string]: string | undefined;'), /Thing\.<member>: only property signatures, and required methods of a nested object type, are in the grammar/u);
});

test('beside named properties, exactly one mutable [key: string]: unknown marks an open item', () => {
  const item = 'export interface ThingItem {\n  /** The stable id. */\n  id?: string;\n  label?: React.ReactNode;\n  [key: string]: unknown;\n}\n';
  const members = [
    { name: 'id', type: { kind: 'string' }, required: false, readonly: false, description: 'The stable id.' },
    { name: 'label', type: { kind: 'host', name: 'React.ReactNode' }, required: false, readonly: false },
  ];
  const api = extract({ declarations: ownProps('  items?: (ThingItem | string)[];\n  inline?: { id: string; [key: string]: unknown };', item) });
  assert.deepEqual(api.types.ThingItem.type, { kind: 'object', members, additional: 'unknown' });
  assert.deepEqual(api.propDetails.items.type, { kind: 'array', element: { kind: 'union', members: [{ kind: 'reference', name: 'ThingItem' }, { kind: 'string' }] }, readonly: false });
  // A type literal holds the marker the same way, and a type alias of one does too.
  assert.deepEqual(api.propDetails.inline.type, { kind: 'object', members: [{ name: 'id', type: { kind: 'string' }, required: true, readonly: false }], additional: 'unknown' });
  assert.deepEqual(extract({ declarations: ownProps('  item?: ThingItem;', 'export type ThingItem = { id?: string; [key: string]: unknown };\n') }).types.ThingItem.type.additional, 'unknown');
  // An ordinary object carries no marker, so no existing block changes.
  const plain = extract({ declarations: ownProps('  item?: ThingItem;', 'export interface ThingItem { id?: string }\n') });
  assert.equal(Object.hasOwn(plain.types.ThingItem.type, 'additional'), false);
  assert.equal(Object.hasOwn(extract({ declarations: ownProps('  bag?: { [key: string]: string };') }).propDetails.bag.type, 'additional'), false);

  const cases = [
    // Beside named properties the signature is the one mutable string-keyed unknown, and nothing else.
    ['two signatures', 'export interface Bad { id?: string; [key: string]: unknown; [key: number]: unknown }\n', /Thing\.bad -> Bad: an index signature is in the grammar only as the one member of its object type, or as the one mutable/u],
    ['a number key', 'export interface Bad { id?: string; [key: number]: unknown }\n', /Thing\.bad -> Bad: an index signature takes one string key/u],
    ['a symbol key', 'export interface Bad { id?: string; [key: symbol]: unknown }\n', /Thing\.bad -> Bad: an index signature takes one string key/u],
    ['a template key', 'export interface Bad { id?: string; [key: `data-${string}`]: unknown }\n', /Thing\.bad -> Bad: an index signature takes one string key/u],
    ['a readonly signature beside members', 'export interface Bad { id?: string; readonly [key: string]: unknown }\n', /Thing\.bad -> Bad: .*beside named properties it must be mutable/u],
    ['another value type', 'export interface Bad { id?: string; [key: string]: string | undefined }\n', /Thing\.bad -> Bad: .*its value is written as the keyword unknown, not an alias, union, or other type/u],
    ['an alias of unknown', 'export type Anything = unknown;\nexport interface Bad { id?: string; [key: string]: Anything }\n', /Thing\.bad -> Bad: .*its value is written as the keyword unknown/u],
    ['a union holding unknown', 'export interface Bad { id?: string; [key: string]: unknown | string }\n', /Thing\.bad -> Bad: .*its value is written as the keyword unknown/u],
    ['a parenthesized unknown', 'export interface Bad { id?: string; [key: string]: (unknown) }\n', /Thing\.bad -> Bad: .*its value is written as the keyword unknown/u],
    ['any', 'export interface Bad { id?: string; [key: string]: any }\n', /Thing\.bad -> Bad: .*its value is written as the keyword unknown/u],
    ['Record<string, unknown>', 'export interface Bad { id?: string; extra?: Record<string, unknown> }\n', /Thing\.bad -> Bad\.extra -> Record<1>: unknown is not in the grammar/u],
    // unknown is not in the grammar on a named member, in a callback, or as the value of a sole signature.
    ['a named member of unknown', 'export interface Bad { id?: string; extra?: unknown; [key: string]: unknown }\n', /Thing\.bad -> Bad\.extra: unknown is not in the grammar/u],
    ['a callback parameter of unknown', 'export interface Bad { id?: string; [key: string]: unknown; onX?: (value: unknown) => void }\n', /Thing\.bad -> Bad\.onX\(value\): unknown is not in the grammar/u],
    ['a method beside the marker', 'export interface Bad { id?: string; call(): void; [key: string]: unknown }\n', /Thing\.bad -> Bad\.call: a method is in the grammar only as a member of a nested object type or interface that has no base/u],
    ['a method beside the marker, in a type literal', 'export type Bad = { id?: string; call(): void; [key: string]: unknown };\n', /Thing\.bad -> Bad\.call: a method is in the grammar only as a member of a nested object type or interface that has no base/u],
    ['a sole signature of unknown', 'export interface Bad { [key: string]: unknown }\n', /Thing\.bad -> Bad\[string\]: unknown is not in the grammar/u],
    ['a sole readonly signature of unknown', 'export interface Bad { readonly [key: string]: unknown }\n', /Thing\.bad -> Bad\[string\]: unknown is not in the grammar/u],
  ];
  for (const [label, extra, pattern] of cases) {
    assert.throws(() => extract({ declarations: ownProps('  bad?: Bad;', extra) }), (error) => error instanceof ApiExtractionError && pattern.test(error.message), label);
  }
  // unknown stays out of every other position.
  rejects(ownProps('  bad?: unknown;'), /Thing\.bad: unknown is not in the grammar/u);
  rejects(ownProps('  bad?: unknown[];'), /Thing\.bad\[\]: unknown is not in the grammar/u);
  rejects(ownProps('  bad?: string | unknown;'), /Thing\.bad: unknown is not in the grammar/u);
});

// The members an item type lists, read as one object type: what an interface with a base, or an intersection alias, must equal.
const itemMembers = [
  { name: 'id', type: { kind: 'string' }, required: false, readonly: false, description: 'The stable id.' },
  { name: 'label', type: { kind: 'host', name: 'React.ReactNode' }, required: false, readonly: false },
  { name: 'color', type: { kind: 'string' }, required: false, readonly: false },
];
const openItem = 'export interface Item {\n  /** The stable id. */\n  id?: string;\n  label?: React.ReactNode;\n  [key: string]: unknown;\n}\n';

test('an interface reads its one Mux UI-owned base, and an alias its whole-body intersection, as one object type with the base first', () => {
  const flat = extract({ declarations: ownProps('  item?: Row;', openItem.replace('Item', 'Row').replace('  [key', '  color?: string;\n  [key')) }).types.Row;
  const flatType = { kind: 'object', members: itemMembers, additional: 'unknown' };
  assert.deepEqual(flat.type, flatType);
  const forms = {
    'one base': `${openItem}export interface Row extends Item { color?: string }\n`,
    // The chain's members run from its root down, and a base at any depth may carry the marker.
    'several levels': `${openItem}export interface Mid extends Item { }\nexport interface Row extends Mid { color?: string }\n`,
    'an interface and a literal': `${openItem}export type Row = Item & { color?: string };\n`,
    'a literal and an interface': `export type Row = { color?: string } & Item;\n${openItem}`,
    'two interfaces and a literal': `${openItem}export interface Tint { color?: string }\nexport type Row = Item & Tint & { };\n`,
    'an interface with a base, as an operand': `${openItem}export interface Mid extends Item { }\nexport type Row = Mid & { color?: string };\n`,
  };
  for (const [form, extra] of Object.entries(forms)) {
    const api = extract({ declarations: ownProps('  item?: Row;', extra) });
    const { type } = api.types.Row;
    // The members are the flat ones, in base-first order and with the marker; the description of a base member is kept.
    assert.deepEqual(type.members.map(({ name }) => name).sort(), ['color', 'id', 'label'], form);
    assert.equal(type.additional, 'unknown', form);
    assert.equal(type.members.find(({ name }) => name === 'id').description, 'The stable id.', form);
    if (form === 'one base' || form === 'an interface and a literal') assert.deepEqual(type, flatType, form);
    // The base is flattened into the child's record; it is no type of its own in the block.
    assert.deepEqual(Object.keys(api.types), ['Row'], form);
  }
  // A base that is also a prop's type of its own stays one, with the child as another.
  const both = extract({ declarations: ownProps('  base?: Item;\n  row?: Row;', `${openItem}export interface Row extends Item { color?: string }\n`) });
  assert.deepEqual(Object.keys(both.types), ['Item', 'Row']);
  // A recursive member of the child (a tree item's children) still refers to the child by name.
  const tree = extract({ declarations: ownProps('  items?: Node[];', `${openItem}export interface Node extends Item { children?: Node[] }\n`) });
  assert.deepEqual(tree.types.Node.type.members.at(-1), { name: 'children', type: { kind: 'array', element: { kind: 'reference', name: 'Node' }, readonly: false }, required: false, readonly: false });
  // A base reached through an import, and through an import alias, from another file.
  const other = "import type * as React from 'react';\nexport interface Source { id?: string; [key: string]: unknown }\n";
  const imported = extract({
    declarations: ownProps('  item?: Row;', "import type { Source as Renamed } from './other.js';\nexport interface Row extends Renamed { color?: string }\n"),
    files: { 'other.d.ts': other },
  });
  assert.deepEqual(imported.types.Row.type.members.map(({ name }) => name), ['id', 'color']);
  assert.equal(imported.types.Row.type.additional, 'unknown');
  const throughIntersection = extract({
    declarations: ownProps('  item?: Row;', "import type { Source as Renamed } from './other.js';\nexport type Row = Renamed & { color?: string };\n"),
    files: { 'other.d.ts': other },
  });
  assert.deepEqual(throughIntersection.types.Row, imported.types.Row);
  // An interface with no base is read as it was: no marker is added.
  assert.equal(Object.hasOwn(extract({ declarations: ownProps('  item?: Plain;', 'export interface Plain { id?: string }\n') }).types.Plain.type, 'additional'), false);
});

test('the heritage and intersection rule refuses everything but one non-generic Mux UI-owned base and a whole-body intersection of owned types', () => {
  const generic = 'export interface Box<T> { value?: T }\n';
  const library = "import type { HTMLAttributes } from 'react';\n";
  const cases = [
    // An interface has at most one base, whichever clause form lists them.
    ['two bases', `${openItem}export interface Tint { color?: string }\nexport interface Row extends Item, Tint { }\n`, /Thing\.item -> Row: Row extends 2 types; an interface has at most one base/u],
    ['a base with type arguments', `${generic}export interface Row extends Box<string> { }\n`, /Thing\.item -> Row -> Box: Box is written with type arguments; a base takes none/u],
    ['a generic base, even without arguments', `${generic}export interface Row extends Box { }\n`, /Thing\.item -> Row -> Box: Box is generic; a base is not/u],
    ['an alias base', 'export type Shape = { id?: string };\nexport interface Row extends Shape { }\n', /Thing\.item -> Row -> Shape: Shape is not an interface; a base is a Mux UI-owned interface, not an alias, class, or enum/u],
    ['a qualified base', "export interface Row extends React.HTMLAttributes<HTMLElement> { }\n", /Thing\.item -> Row -> React\.HTMLAttributes: React\.HTMLAttributes is not a plain identifier; a base is one naming a Mux UI-owned interface/u],
    ['a qualified base from a Mux UI-owned namespace', 'export declare namespace Ns { interface Item { id?: string } }\nexport interface Row extends Ns.Item { }\n', /Thing\.item -> Row -> Ns\.Item: Ns\.Item is not a plain identifier/u],
    ['a host base by name, with arguments', `${library}export interface Row extends HTMLAttributes<HTMLElement> { }\n`, /Thing\.item -> Row -> HTMLAttributes: HTMLAttributes is written with type arguments/u],
    ['a host base by name, bare', "import type { Component } from 'react';\nexport interface Row extends Component { }\n", /Thing\.item -> Row -> Component: Component is outside @muxui\/react, or also declared there; a base is a Mux UI-owned interface/u],
    ['a library base', 'export interface Row extends Event { }\n', /Thing\.item -> Row -> Event: Event is outside @muxui\/react, or also declared there; a base is a Mux UI-owned interface/u],
    ['a library base with a Mux UI-owned declaration merged in', 'declare global { interface Event { extra?: string } }\nexport interface Row extends Event { }\n', /Thing\.item -> Row -> Event: Event is outside @muxui\/react, or also declared there/u],
    ['a base declared twice', `${openItem}export interface Item { color?: string }\nexport interface Row extends Item { }\n`, /Thing\.item -> Row -> Item: Item has 2 declarations; a Mux UI-owned type has one/u],
    ['an unresolved base', 'export interface Row extends Missing { }\n', /Thing\.item -> Row -> Missing: Missing does not resolve/u],
    // A redeclaration could narrow a base member, which the grammar cannot express.
    ['a redeclared member', `${openItem}export interface Row extends Item { id?: 'a' | 'b' }\n`, /Thing\.item -> Row\.id: id is declared twice among the joined members/u],
    ['a redeclared member two levels up', `${openItem}export interface Mid extends Item { }\nexport interface Row extends Mid { label?: string }\n`, /Thing\.item -> Row\.label: label is declared twice/u],
    ['a second index signature', `${openItem}export interface Row extends Item { [key: string]: unknown }\n`, /Thing\.item -> Row: an index signature is in the grammar only as the one member of its object type, or as the one mutable/u],
    ['a base with a readonly signature beside members', "export interface Item { id?: string; readonly [key: string]: unknown }\nexport interface Row extends Item { color?: string }\n", /Thing\.item -> Row: .*beside named properties it must be mutable/u],
    ['a base with another signature value', "export interface Item { id?: string; [key: string]: string | undefined }\nexport interface Row extends Item { color?: string }\n", /Thing\.item -> Row: .*its value is written as the keyword unknown/u],
    ['a method in the base', "export interface Item { id?: string; call(): void }\nexport interface Row extends Item { color?: string }\n", /Thing\.item -> Row\.call: a method is in the grammar only as a member of a nested object type or interface that has no base/u],
    // The chain is walked by resolved symbol, so no spelling or distance escapes the cycle check.
    ['a base cycle of one', 'export interface Row extends Row { id?: string }\n', /Thing\.item -> Row -> Row: Row extends itself through its bases/u],
    ['a base cycle of two', 'export interface Row extends Other { id?: string }\nexport interface Other extends Row { color?: string }\n', /Thing\.item -> Row -> Other -> Row: Row extends itself through its bases/u],
    ['a base cycle of three', 'export interface Row extends A { id?: string }\nexport interface A extends B { }\nexport interface B extends A { }\n', /extends itself through its bases/u],
    // An intersection is read only as the whole body of a named alias, of type literals and owned interfaces.
    ['an intersection with a host type', `${openItem}export type Row = Item & React.HTMLAttributes<HTMLElement>;\n`, /Thing\.item -> Row -> React\.HTMLAttributes: React\.HTMLAttributes is not a plain identifier; an intersection operand is one/u],
    ['an intersection with a library type', `${openItem}export type Row = Item & Event;\n`, /Thing\.item -> Row -> Event: Event is outside @muxui\/react, or also declared there; an intersection operand is a Mux UI-owned interface/u],
    ['an intersection with a union', `${openItem}export type Row = Item & ({ color?: string } | { size?: string });\n`, /Thing\.item -> Row: a parenthesized type is not an operand of an intersection/u],
    ['a union that holds an intersection', `${openItem}export type Row = Item & { color?: string } | number;\n`, /Thing\.item -> Row: an intersection type is not in the grammar/u],
    ['an intersection with an alias of an object', `${openItem}export type Shape = { color?: string };\nexport type Row = Item & Shape;\n`, /Thing\.item -> Row -> Shape: Shape is not an interface; an intersection operand is a Mux UI-owned interface, not an alias, class, or enum/u],
    ['an intersection with an applied generic', `${openItem}${generic}export type Row = Item & Box<string>;\n`, /Thing\.item -> Row -> Box: Box is written with type arguments; an intersection operand takes none/u],
    ['an intersection with a generic interface', `${openItem}${generic}export type Row = Item & Box;\n`, /Thing\.item -> Row -> Box: Box is generic; an intersection operand is not/u],
    ['an intersection with an inline intersection', `${openItem}export type Row = Item & ({ color?: string } & { size?: string });\n`, /Thing\.item -> Row: a parenthesized type is not an operand of an intersection/u],
    ['an intersection with a primitive', `${openItem}export type Row = Item & string;\n`, /Thing\.item -> Row: string is not an operand of an intersection; an operand is a type literal or a Mux UI-owned interface/u],
    ['an intersection with an interface that has a host base', `export interface Mid extends Event { }\nexport type Row = Mid & { color?: string };\n`, /Thing\.item -> Row -> Mid -> Event: Event is outside @muxui\/react/u],
    ['an intersection member named twice', `${openItem}export type Row = Item & { id?: string };\n`, /Thing\.item -> Row\.id: id is declared twice among the joined members/u],
    ['an intersection of two interfaces that share a base', `${openItem}export interface A extends Item { }\nexport interface B extends Item { }\nexport type Row = A & B;\n`, /Thing\.item -> Row\.id: id is declared twice/u],
    ['an intersection with two index signatures', `${openItem}export type Row = Item & { [key: string]: unknown };\n`, /Thing\.item -> Row: an index signature is in the grammar only as the one member of its object type, or as the one mutable/u],
    ['an intersection with an operand cycle', 'export interface A extends B { }\nexport interface B extends A { }\nexport type Row = A & { color?: string };\n', /extends itself through its bases/u],
    ['a generic alias intersection', `${openItem}export type Row<T> = Item & { value?: T };\n`, /Thing\.item -> Row: Row is generic/u],
  ];
  for (const [label, extra, pattern] of cases) {
    assert.throws(() => extract({ declarations: ownProps('  item?: Row;', extra) }), (error) => {
      assert.ok(error instanceof ApiExtractionError, `${label}: ${error.stack}`);
      assert.match(error.message, pattern, label);
      return true;
    }, label);
  }
  // A cycle through another file is found by symbol too.
  assert.throws(() => extract({
    declarations: ownProps('  item?: Row;', "import type { Other } from './other.js';\nexport interface Row extends Other { id?: string }\n"),
    files: { 'other.d.ts': "import type { Row } from './thing.js';\nexport interface Other extends Row { color?: string }\n" },
  }), /extends itself through its bases/u);
  // An intersection anywhere but the whole body of an alias is still not in the grammar: a member, an argument, an element, a union arm.
  const inline = ['  bad?: Item & Tint;', '  bad?: (Item & Tint)[];', '  bad?: Item & Tint | string;', '  onBad?: (value: Item & Tint) => void;'];
  for (const members of inline) rejects(ownProps(members, `${openItem}export interface Tint { color?: string }\n`), /Thing\.(?:bad|onBad)(?:\[\]|\(value\))?: an intersection type is not in the grammar/u);
  // An alias of an intersection is not an alias base, and OwnProps may extend nothing.
  rejects(ownProps('  size?: string;').replace('export interface ThingOwnProps {', `${openItem}export interface ThingOwnProps extends Item {`), /Thing: ThingOwnProps extends another type/u);
  rejects(ownProps('  size?: string;').replace('export interface ThingOwnProps {', `${openItem}export type Mixed = Item & { size?: string };\nexport interface ThingOwnProps extends Mixed {`), /Thing: ThingOwnProps extends another type/u);
  rejects(`${header}${openItem}export type ThingOwnProps = Item & { size?: string };\nexport interface ThingProps extends ThingOwnProps { }\nexport declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLButtonElement>>;\n`, /Thing: ThingOwnProps must be an object type/u);
});

test('never is in the grammar only as an optional member\'s type, a member that must be absent', () => {
  const rows = `export type ThingRow =
  | { readonly kind: 'added'; readonly values: string; readonly before?: never }
  | { readonly kind: 'updated'; readonly before: string; readonly values?: never };
`;
  const api = extract({ declarations: ownProps('  rows?: readonly ThingRow[];', rows) });
  assert.deepEqual(api.types.ThingRow.type.members.map(({ members }) => members.map(({ name, type, required }) => `${name}${required ? '' : '?'}: ${type.kind}`)), [
    ['kind: literal', 'values: string', 'before?: never'],
    ['kind: literal', 'before: string', 'values?: never'],
  ]);
  const cases = [
    ['  bad?: { gone: never };', /Thing\.bad\.gone: never is in the grammar only as an optional member's type/u],
    ['  bad?: never;', /Thing\.bad: a member that must be absent is no prop; leave bad to the host part/u],
    ['  bad?: string | never;', /Thing\.bad: never is not in the grammar/u],
    ['  bad?: readonly never[];', /Thing\.bad\[\]: never is not in the grammar/u],
    ['  onBad?: (value: never) => void;', /Thing\.onBad\(value\): never is not in the grammar/u],
    ['  bad?: { [key: string]: never };', /Thing\.bad\[string\]: never is not in the grammar/u],
  ];
  for (const [members, pattern] of cases) rejects(ownProps(members), pattern);
});

const toolsTuple = `export type ThingParagraph = { type: 'paragraph' };
export type ThingQuote = { type: 'quote'; content: [ThingBlock, ...ThingBlock[]] };
export type ThingBlock = ThingParagraph | ThingQuote;
`;

test('a tuple is a non-empty prefix of required elements and at most one terminal rest array', () => {
  const api = extract({
    declarations: ownProps(`  pair?: [string, number];
  head?: [string, ...(number | null)[]];
  quote?: ThingQuote;
  onPick?: (value: [ThingBlock, ...ThingBlock[]]) => void;`, toolsTuple),
  });
  assert.deepEqual(api.propDetails.pair.type, { kind: 'tuple', elements: [keyword('string'), keyword('number')] });
  assert.deepEqual(api.propDetails.head.type, { kind: 'tuple', elements: [keyword('string')], rest: { kind: 'union', members: [keyword('number'), keyword('null')] } });
  // A recursive tuple refers to its own type by name, as any recursive type does.
  const ref = { kind: 'reference', name: 'ThingBlock' };
  const content = api.types.ThingQuote.type.members.find(({ name }) => name === 'content');
  assert.deepEqual(content.type, { kind: 'tuple', elements: [ref], rest: ref });
  assert.deepEqual(api.eventDetails.pick.type.parameters[0].type, { kind: 'tuple', elements: [ref], rest: ref });
  assert.deepEqual(Object.keys(api.types), ['ThingBlock', 'ThingParagraph', 'ThingQuote']);
  // A tuple is no list of options: its literals are not an enum.
  assert.equal(extract({ declarations: ownProps("  pair?: ['a', 'b'];") }).propDetails.pair.enum, undefined);

  const cases = [
    ['  bad?: [];', '', /Thing\.bad: an empty tuple is not in the grammar/u],
    ['  bad?: [...string[]];', '', /Thing\.bad: a tuple needs a required first element before its rest/u],
    ['  bad?: [string?];', '', /Thing\.bad: an optional tuple element is not in the grammar/u],
    ['  bad?: [string, number?];', '', /Thing\.bad: an optional tuple element is not in the grammar/u],
    ['  bad?: [a: string, b: number];', '', /Thing\.bad: a named tuple element is not in the grammar/u],
    ['  bad?: [first: string, ...rest: string[]];', '', /Thing\.bad: a named tuple element is not in the grammar/u],
    ['  bad?: [string, ...string[], number];', '', /Thing\.bad: a rest element before the last is not in the grammar/u],
    ['  bad?: [...string[], string];', '', /Thing\.bad: a rest element before the last is not in the grammar/u],
    ['  bad?: [string, ...string[], ...number[]];', '', /Thing\.bad: a rest element before the last is not in the grammar/u],
    // A spread of anything but an array is a generic spread.
    ['  bad?: [string, ...Tail];', 'export type Tail = string[];\n', /Thing\.bad: a rest element that is not an array \(a generic spread\) is not in the grammar/u],
    ['  bad?: [string, ...readonly string[]];', '', /Thing\.bad: a rest element that is not an array/u],
    ['  bad?: readonly [string, ...string[]];', '', /Thing\.bad: a type operator other than readonly T\[\] is not in the grammar/u],
    // Every element is read by the grammar, with the chain naming its place.
    ['  bad?: [never, ...string[]];', '', /Thing\.bad\[0\]: never is not in the grammar/u],
    ['  bad?: [string, ...never[]];', '', /Thing\.bad\[\.\.\.\]: never is not in the grammar/u],
    ['  bad?: [unknown];', '', /Thing\.bad\[0\]: unknown is not in the grammar/u],
    ['  bad?: [string, ...unknown[]];', '', /Thing\.bad\[\.\.\.\]: unknown is not in the grammar/u],
    ['  bad?: [any];', '', /Thing\.bad\[0\]: any is not in the grammar/u],
    ['  onBad?: () => [Promise<unknown>];', '', /Thing\.onBad=>\[0\] -> Promise<0>: unknown is not in the grammar/u],
  ];
  for (const [members, extra, pattern] of cases) rejects(ownProps(members, extra), pattern);
});

test('a required method of a nested object type reads as its function with method: true, and in no other position', () => {
  const declared = `/** The link controls. */
export type ThingLinks = {
  /** Sets the link. */
  setLink(href: string): boolean;
  unsetLink(): boolean;
};
export interface ThingActions {
  readonly label: string;
  replace(content: string | ThingDoc): boolean;
  close(): void;
  onDone?: () => void;
}
export type ThingDoc = { type: 'doc' };
`;
  const api = extract({
    declarations: ownProps(`  links?: ThingLinks;
  actions?: ThingActions;
  onImage?: (actions: { insertImage(src: string, alt?: string): boolean }) => void;`, declared),
  });
  const method = (name, parameters, returns, extra = {}) => ({ name, type: { kind: 'function', parameters, returns }, required: true, readonly: false, method: true, ...extra });
  assert.deepEqual(api.types.ThingLinks, {
    type: {
      kind: 'object',
      members: [
        method('setLink', [{ name: 'href', type: keyword('string'), required: true }], keyword('boolean'), { description: 'Sets the link.' }),
        method('unsetLink', [], keyword('boolean')),
      ],
    },
    description: 'The link controls.',
  });
  assert.deepEqual(api.types.ThingActions.type.members, [
    { name: 'label', type: keyword('string'), required: true, readonly: true },
    method('replace', [{ name: 'content', type: { kind: 'union', members: [keyword('string'), { kind: 'reference', name: 'ThingDoc' }] }, required: true }], keyword('boolean')),
    method('close', [], keyword('void')),
    // A function-typed property stays a property, beside methods.
    { name: 'onDone', type: { kind: 'function', parameters: [], returns: keyword('void') }, required: false, readonly: false },
  ]);
  // An inline object type in a callback's parameter holds its methods the same way, with a parameter optional where the source says so.
  assert.deepEqual(api.eventDetails.image.type.parameters[0].type, {
    kind: 'object',
    members: [method('insertImage', [{ name: 'src', type: keyword('string'), required: true }, { name: 'alt', type: keyword('string'), required: false }], keyword('boolean'))],
  });
  // A function property beside the D1 marker is still a property.
  const open = extract({ declarations: ownProps('  item?: Open;', 'export interface Open { id?: string; onX?: () => void; readonly run: () => void; [key: string]: unknown }\n') });
  assert.deepEqual(open.types.Open.type.members.slice(1), [
    { name: 'onX', type: { kind: 'function', parameters: [], returns: keyword('void') }, required: false, readonly: false },
    { name: 'run', type: { kind: 'function', parameters: [], returns: keyword('void') }, required: true, readonly: true },
  ]);
  assert.equal(open.types.Open.type.additional, 'unknown');

  const base = 'export interface Base { read(): void }\n';
  const here = (type) => `export type Bad = ${type};\n`;
  const nested = /Thing\.bad -> Bad\.read: a method is in the grammar only as a member of a nested object type or interface that has no base, is no operand of an intersection, and has no index signature/u;
  const cases = [
    // The method itself.
    ['optional', here('{ read?(): void }'), /Thing\.bad -> Bad\.read: an optional method is not in the grammar; a method is required/u],
    ['generic', here('{ read<T>(value: T): void }'), /Thing\.bad -> Bad\.read: a generic function is not in the grammar/u],
    ['overloaded', here('{ read(value: string): void; read(value: number): void }'), /Thing\.bad -> Bad\.read: read is declared twice in its object type/u],
    ['a method and a property', here('{ read(): void; read: string }'), /Thing\.bad -> Bad\.read: read is declared twice in its object type/u],
    ['a property and a method', here('{ read: string; read(): void }'), /Thing\.bad -> Bad\.read: read is declared twice in its object type/u],
    ['a quoted name', here("{ 'read'(): void }"), /Thing\.bad -> Bad\.read: a method needs a plain identifier name/u],
    ['a computed name', `export declare const key: unique symbol;\n${here('{ [key](): void }')}`, /Thing\.bad -> Bad\.<member>: a method needs a plain identifier name/u],
    ['a readonly modifier', here('{ readonly read(): void }'), /Thing\.bad -> Bad\.read: a method cannot be readonly/u],
    ['no declared return type', here('{ read(value: string) }'), /Thing\.bad -> Bad\.read: a method needs a declared return type/u],
    ['a this parameter', here('{ read(this: Bad): void }'), /Thing\.bad -> Bad\.read\(this\): a this parameter is not in the grammar/u],
    ['a rest parameter', here('{ read(...values: string[]): void }'), /Thing\.bad -> Bad\.read: a rest parameter is not in the grammar/u],
    ['a parameter without a type', here('{ read(value): void }'), /Thing\.bad -> Bad\.read: each callback parameter needs a name and a type/u],
    ['an accessor', here('{ get read(): string }'), /Thing\.bad -> Bad\.read: only property signatures, and required methods of a nested object type, are in the grammar/u],
    ['a call signature', here('{ (value: string): void }'), /Thing\.bad -> Bad\.<member>: only property signatures, and required methods/u],
    ['a construct signature', here('{ new (): Bad }'), /Thing\.bad -> Bad\.<member>: only property signatures, and required methods/u],
    // Where it is held: a method of a declaration the object type is not read from alone is refused, whichever way it got there.
    ['beside the marker, in an interface', 'export interface Bad { id?: string; read(): void; [key: string]: unknown }\n', nested],
    ['beside the marker, in a type literal', here('{ id?: string; read(): void; [key: string]: unknown }'), nested],
    ['in an interface base', `${base}export interface Bad extends Base { label?: string }\n`, nested],
    ['in an interface that has a base', 'export interface Base { id?: string }\nexport interface Bad extends Base { read(): void }\n', nested],
    ['in a base two levels up', `${base}export interface Mid extends Base { }\nexport interface Bad extends Mid { label?: string }\n`, nested],
    ['in an imported base', "import type { Base } from './other.js';\nexport interface Bad extends Base { label?: string }\n", nested, { files: { 'other.d.ts': base } }],
    ['in an intersection interface operand', `${base}${here('Base & { label?: string }')}`, nested],
    ['in an intersection type-literal operand', here('{ read(): void } & { label?: string }'), nested],
    ['in an interface operand that has a base', `${base}export interface Mid extends Base { }\n${here('Mid & { label?: string }')}`, nested],
    // A name that a base and its interface both use, as a property and a method, is refused whichever is first.
    ['a base property redeclared as a method', 'export interface Base { read: string }\nexport interface Bad extends Base { read(): void }\n', /Thing\.bad -> Bad\.read: read is declared twice among the joined members/u],
    ['a base method redeclared as a property', `${base}export interface Bad extends Base { read: string }\n`, /Thing\.bad -> Bad\.read: read is declared twice among the joined members/u],
    ['an intersection operand method and property', `${base}${here('Base & { read: string }')}`, /Thing\.bad -> Bad\.read: read is declared twice among the joined members/u],
  ];
  for (const [label, extra, pattern, options] of cases) {
    assert.throws(() => extract({ declarations: ownProps('  bad?: Bad;', extra), ...options }), (error) => {
      assert.ok(error instanceof ApiExtractionError, `${label}: ${error.stack}`);
      assert.match(error.message, pattern, label);
      return true;
    }, label);
  }
  // A method at the top level of the props type, as a prop or as an event, is no member of a nested object type.
  rejects(ownProps('  read(): void;'), /Thing\.read: a method is in the grammar only as a member of a nested object type/u);
  rejects(ownProps('  onRead?(value: string): void;'), /Thing\.onRead: a method is in the grammar only as a member of a nested object type/u);
  // A method is no member of an array element, a union arm, or a record: each is an object type read like any other, so a literal there holds it.
  assert.equal(extract({ declarations: ownProps('  list?: { read(): void }[];\n  either?: { read(): void } | string;') }).propDetails.list.type.element.members[0].method, true);
});

test('Promise<unknown> is read only where a function returns it, as the default library\'s Promise and an exact allowlist entry', () => {
  const promiseUnknown = host('Promise', keyword('unknown'));
  // The shipped allowlist holds the entry (TextEditor's selection request); the controls below that need it absent start from the rest.
  const allowlist = HOST_ALLOWLIST;
  const withoutPromiseUnknown = HOST_ALLOWLIST.filter((entry) => hostEntryKey(entry) !== hostEntryKey(promiseUnknown));
  assert.equal(withoutPromiseUnknown.length, HOST_ALLOWLIST.length - 1, 'the shipped allowlist holds Promise<unknown> once');
  const api = extract({
    declarations: ownProps(`  onRequest?: (text: string) => void | Promise<unknown>;
  onLater?: () => Promise<unknown>;
  onWrapped?: () => (void | (Promise<unknown>)) | string;
  onHandler?: (run: () => Promise<unknown>) => void;
  actions?: { run(): Promise<unknown>; check: () => void | Promise<unknown> };`),
    hostAllowlist: allowlist,
  });
  assert.deepEqual(api.eventDetails.request.type.returns, { kind: 'union', members: [keyword('void'), promiseUnknown] });
  assert.deepEqual(api.eventDetails.later.type.returns, promiseUnknown);
  // Parentheses are dropped; a union nested in a union stays nested, as in the source.
  assert.deepEqual(api.eventDetails.wrapped.type.returns, { kind: 'union', members: [{ kind: 'union', members: [keyword('void'), promiseUnknown] }, keyword('string')] });
  // A function in a parameter restarts the context: its own return may be the promise.
  assert.deepEqual(api.eventDetails.handler.type.parameters[0].type.returns, promiseUnknown);
  assert.deepEqual(api.propDetails.actions.type.members.map(({ type }) => type.returns), [promiseUnknown, { kind: 'union', members: [keyword('void'), promiseUnknown] }]);

  const rejectedHere = [
    // unknown is read nowhere but as that one argument.
    ['as a prop type', '  bad?: Promise<unknown>;', '', /Thing\.bad -> Promise<0>: unknown is not in the grammar/u],
    ['as a parameter type', '  onBad?: (value: Promise<unknown>) => void;', '', /Thing\.onBad\(value\) -> Promise<0>: unknown is not in the grammar/u],
    ['as a parameter, beside a returned one', '  onBad?: (value: Promise<unknown>) => Promise<unknown>;', '', /Thing\.onBad\(value\) -> Promise<0>: unknown is not in the grammar/u],
    ['bare, as a return', '  onBad?: () => unknown;', '', /Thing\.onBad=>: unknown is not in the grammar/u],
    ['bare, in a return union', '  onBad?: () => void | unknown;', '', /Thing\.onBad=>: unknown is not in the grammar/u],
    ['as the argument of another host', '  onBad?: () => Promise<Promise<unknown>>;', '', /Thing\.onBad=> -> Promise<0> -> Promise<0>: unknown is not in the grammar/u],
    ['aliased', '  onBad?: () => Promise<Anything>;', 'export type Anything = unknown;\n', /Thing\.onBad=> -> Promise<0> -> Anything: unknown is not in the grammar/u],
    ['spelled in a union', '  onBad?: () => Promise<unknown | void>;', '', /Thing\.onBad=> -> Promise<0>: unknown is not in the grammar/u],
    ['spelled in a union, bare', '  onBad?: () => Promise<void | unknown>;', '', /Thing\.onBad=> -> Promise<0>: unknown is not in the grammar/u],
    ['as a parenthesized argument', '  onBad?: () => Promise<(unknown)>;', '', /Thing\.onBad=> -> Promise<0>: unknown is not in the grammar/u],
    ['hidden in an alias of the promise', '  onBad?: () => Pending;', 'export type Pending = Promise<unknown>;\n', /Thing\.onBad=> -> Pending -> Promise<0>: unknown is not in the grammar/u],
    ['hidden in an alias of the union', '  onBad?: () => Outcome;', 'export type Outcome = void | Promise<unknown>;\n', /Thing\.onBad=> -> Outcome -> Promise<0>: unknown is not in the grammar/u],
    ['in an array return', '  onBad?: () => Promise<unknown>[];', '', /Thing\.onBad=>\[\] -> Promise<0>: unknown is not in the grammar/u],
    ['in a tuple return', '  onBad?: () => [Promise<unknown>, string];', '', /Thing\.onBad=>\[0\] -> Promise<0>: unknown is not in the grammar/u],
    ['in a tuple rest return', '  onBad?: () => [string, ...Promise<unknown>[]];', '', /Thing\.onBad=>\[\.\.\.\] -> Promise<0>: unknown is not in the grammar/u],
    ['in an object return', '  onBad?: () => { done: Promise<unknown> };', '', /Thing\.onBad=>\.done -> Promise<0>: unknown is not in the grammar/u],
    ['in a record return', '  onBad?: () => { [key: string]: Promise<unknown> };', '', /Thing\.onBad=>\[string\] -> Promise<0>: unknown is not in the grammar/u],
    ['as the property of an object type', '  bad?: { done: Promise<unknown> };', '', /Thing\.bad\.done -> Promise<0>: unknown is not in the grammar/u],
    // The argument is exactly the keyword, and the host exactly Promise.
    ['Promise<any>', '  onBad?: () => Promise<any>;', '', /Thing\.onBad=> -> Promise<0>: any is not in the grammar/u],
    ['PromiseLike<unknown>', '  onBad?: () => PromiseLike<unknown>;', '', /Thing\.onBad=> -> PromiseLike<0>: unknown is not in the grammar/u],
    ['a qualified Promise', '  onBad?: () => globalThis.Promise<unknown>;', '', /Thing\.onBad=> -> globalThis\.Promise<0>: unknown is not in the grammar/u],
    ['Promise with two arguments', '  onBad?: () => Promise<unknown, string>;', '', /Thing\.onBad=> -> Promise<0>: unknown is not in the grammar/u],
    // The symbol is the default library's alone: nothing local, imported, merged, or augmented is it.
    ['a local Promise', '  onBad?: () => Promise<unknown>;', 'export interface Promise<T> { readonly value: T }\n', /Thing\.onBad=> -> Promise: this Promise is not the default library's/u],
    ['an augmented Promise', '  onBad?: () => Promise<unknown>;', 'declare global { interface Promise<T> { extra?: string } }\n', /Thing\.onBad=> -> Promise: this Promise is not the default library's/u],
    ['an augmented Promise whose member is required', '  onBad?: () => Promise<unknown>;', 'declare global { interface Promise<T> { extra: string } }\n', /Thing\.onBad=> -> Promise: this Promise is not the default library's/u],
    ['a Promise augmented from a local declaration file', '  onBad?: () => Promise<unknown>;', "import './augment.js';\n", /Thing\.onBad=> -> Promise: this Promise is not the default library's/u, { files: { 'augment.d.ts': 'export {};\ndeclare global { interface Promise<T> { extra: string } }\n' } }],
    ['a Promise whose var is redeclared from a local declaration file', '  onBad?: () => Promise<unknown>;', "import './augment.js';\n", /Thing\.onBad=> -> Promise: this Promise is not the default library's/u, { files: { 'augment.d.ts': 'export {};\ndeclare global { var Promise: PromiseConstructor }\n' } }],
    ['an imported Promise', '  onBad?: () => Promise<unknown>;', "import type { Promise } from './other.js';\n", /Thing\.onBad=> -> Promise: this Promise is not the default library's/u, { files: { 'other.d.ts': 'export interface Promise<T> { readonly value: T }\n' } }],
    ['a renamed import of a local Promise', '  onBad?: () => Promise<unknown>;', "import type { Later as Promise } from './other.js';\n", /Thing\.onBad=> -> Promise: this Promise is not the default library's/u, { files: { 'other.d.ts': 'export interface Later<T> { readonly value: T }\n' } }],
  ];
  for (const [label, members, extra, pattern, options] of rejectedHere) {
    assert.throws(() => extract({ declarations: ownProps(members, extra), hostAllowlist: allowlist, ...options }), (error) => {
      assert.ok(error instanceof ApiExtractionError, `${label}: ${error.stack}`);
      assert.match(error.message, pattern, label);
      return true;
    }, label);
  }
  // The same fixture reads when the Promise is the library's: the rejections above are about the symbol and the place.
  extract({ declarations: ownProps('  onGood?: () => Promise<unknown>;', 'declare global { interface Other { extra?: string } }\n'), hostAllowlist: allowlist });

  // React's types may augment library types, and the host reader admits that for the types React extends. For Promise<unknown> it would
  // serialize the host and drop a member the augmentation requires, so every declaration of Promise must be the default library's:
  // the @types/react stand-in below augments it and is refused, and the same stand-in without the augmentation reads.
  const reactStandIn = (body) => ({
    'node_modules/@types/react/package.json': JSON.stringify({ name: '@types/react', version: '0.0.0', types: 'index.d.ts' }),
    'node_modules/@types/react/index.d.ts': `export {};\n${body}\n`,
  });
  const standInRun = "import type {} from 'react';\nexport interface ThingOwnProps { onRun?: () => Promise<unknown>; }\nexport interface ThingProps extends ThingOwnProps {}\nexport declare const Thing: (props: ThingProps) => null;\n";
  assert.deepEqual(extract({ declarations: standInRun, outside: reactStandIn('export interface Marker {}'), hostAllowlist: allowlist }).eventDetails.run.type.returns, promiseUnknown);
  for (const [label, body] of [
    ['an interface member', 'declare global { interface Promise<T> { extra: string } }'],
    ['an optional member', 'declare global { interface Promise<T> { extra?: string } }'],
    ['a redeclared var', 'declare global { var Promise: PromiseConstructor }'],
  ]) {
    assert.throws(() => extract({ declarations: standInRun, outside: reactStandIn(body), hostAllowlist: allowlist }), (error) => {
      assert.ok(error instanceof ApiExtractionError, `${label}: ${error.stack}`);
      assert.match(error.message, /Thing\.onRun=> -> Promise: this Promise is not the default library's/u, label);
      return true;
    }, label);
  }

  // The application is an allowlist entry like any other: without it Promise<unknown> is refused, and it admits nothing broader.
  rejects(ownProps('  onLater?: () => Promise<unknown>;'), /Thing\.onLater=> -> Promise: Promise<unknown> is not an application on the host allowlist/u, { hostAllowlist: ['React.ReactNode'] });
  rejects(ownProps('  onLater?: () => Promise<number>;'), /Thing\.onLater=> -> Promise: Promise<number> is not an application on the host allowlist/u, { hostAllowlist: allowlist });
  // Promise<void> is another application, kept as the entry spells it: it never reads as unknown, and unknown never reads as void.
  const promiseVoid = host('Promise', keyword('void'));
  rejects(ownProps('  onLater?: () => Promise<void>;'), /Thing\.onLater=> -> Promise: Promise<void> is not an application on the host allowlist/u, { hostAllowlist: allowlist });
  rejects(ownProps('  onLater?: () => Promise<unknown>;'), /Promise<unknown> is not an application on the host allowlist/u, { hostAllowlist: [...withoutPromiseUnknown, promiseVoid] });
  const both = extract({ declarations: ownProps('  onDone?: () => Promise<void>;\n  onLater?: () => Promise<unknown>;'), hostAllowlist: [...allowlist, promiseVoid] });
  assert.deepEqual(both.eventDetails.done.type.returns, promiseVoid);
  assert.deepEqual(both.eventDetails.later.type.returns, promiseUnknown);
  // A void argument is no unknown for the schema either, and the allowlist keeps unknown to that one entry.
  for (const [entry, pattern] of [
    [host('Set', keyword('unknown')), /has a "unknown" type argument/u],
    [host('Promise', keyword('unknown'), keyword('string')), /has a "unknown" type argument/u],
    [host('Promise', { kind: 'union', members: [keyword('string'), keyword('unknown')] }), /has a "unknown" type argument/u],
    [host('Promise', { kind: 'unknown', extra: 1 }), /holds a unknown type that is not written as exactly kind/u],
  ]) rejects(ownProps('  label?: string;'), pattern, { hostAllowlist: [entry] });
});

test('a compound export derives the API of its named root part', () => {
  const declarations = `${header}export interface ThingOwnProps {
  size?: 'sm' | 'md';
}
export interface ThingRootProps extends ThingOwnProps, React.HTMLAttributes<HTMLSpanElement> {}
export interface ThingImageProps extends React.ImgHTMLAttributes<HTMLImageElement> { alt: string }
export declare const Thing: {
  Root: React.ForwardRefExoticComponent<ThingRootProps & React.RefAttributes<HTMLSpanElement>>;
  Image: React.ForwardRefExoticComponent<ThingImageProps & React.RefAttributes<HTMLImageElement>>;
};
`;
  const source = (exported, before = '', after = '', keyword = 'const') => `import React, { forwardRef, memo } from 'react';
const ThingRoot = forwardRef(function ThingRoot({ size = 'md', ...props }: Record<string, unknown>) { return [size, props]; });
const OtherRoot = forwardRef(function OtherRoot({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; });
const ThingImage = forwardRef(function ThingImage({ alt }: { alt: string }) { return alt; });
${before}export ${keyword} Thing = ${exported};
${after}`;
  const read = (exported, { part = 'Root', before, after, keyword, text } = {}) => {
    mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
    const root = mkdtempSync(join(packageRoot, 'build', 'api-extraction-'));
    try {
      writeFileSync(join(root, 'thing.d.ts'), declarations);
      writeFileSync(join(root, 'thing.ts'), text ?? source(exported, before, after, keyword));
      return extractApis({ declarationRoot: root, components: [{ name: 'Thing', part, declarations: join(root, 'thing.d.ts'), source: join(root, 'thing.ts') }] }).get('Thing');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const api = read('Object.freeze({ Root: ThingRoot, Image: ThingImage })');
  assert.deepEqual([api.props, api.defaults], [['size'], { size: 'md' }]);
  // The part's component is the wrapper's first argument, not its comparator.
  const memoized = "function ActualRoot({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; }\nconst MemoRoot = React.memo(ActualRoot, ({ size = 'md' }: Record<string, unknown>) => size === 'md');\n";
  assert.deepEqual(read('Object.freeze({ Root: MemoRoot })', { before: memoized }).defaults, { size: 'sm' });
  assert.deepEqual(read('Object.freeze({ Root: MemoRoot })', { before: "const MemoRoot = memo(forwardRef(function ActualRoot({ size = 'sm' }: Record<string, unknown>) { return size; }));\n" }).defaults, { size: 'sm' });
  // A part's own properties, such as its displayName, may still be set.
  assert.deepEqual(read("Object.freeze({ 'Root': ThingRoot, Image: ThingImage })", { after: "(ThingRoot as { displayName?: string }).displayName = 'Thing.Root';\n" }).defaults, { size: 'md' });
  assert.throws(() => read('Object.freeze({ Root: ThingRoot })', { part: 'Body' }), /Thing\.Body: the exported Thing has no Body part/u);
  // Only a frozen literal of Name: value parts, bound once to a const the source never writes,
  // fixes the part the extraction reads; anything else could run another root.
  const cases = [
    ['Object.freeze({ Root: ThingRoot, ...overrides })', { before: 'const overrides = { Root: OtherRoot };\n' }, /Thing\.Root: the compound Thing holds only Name: value parts; a spread/u],
    ['{ Root: ThingRoot, Image: ThingImage }', {}, /Thing\.Root: the compound Thing must be Object\.freeze\(\{ \.\.\. \}\) of its parts/u],
    ['wrap({ Root: ThingRoot })', { before: 'const wrap = <T,>(value: T) => value;\n' }, /Thing\.Root: the compound Thing must be Object\.freeze/u],
    ['Object.freeze(parts)', { before: 'const parts = { Root: ThingRoot };\n' }, /Thing\.Root: the compound Thing must be Object\.freeze/u],
    ['Object.freeze({ [key]: ThingRoot })', { before: "const key = 'Root';\n" }, /Thing\.Root: the compound Thing holds only Name: value parts; .*computed key/u],
    ['Object.freeze({ ThingRoot })', {}, /Thing\.Root: the compound Thing holds only Name: value parts; .*shorthand/u],
    ['Object.freeze({ get Root() { return OtherRoot; } })', {}, /Thing\.Root: the compound Thing holds only Name: value parts; .*accessor/u],
    // A reassigned member: a second Root, a write after the freeze, or a binding that is not const.
    ['Object.freeze({ Root: ThingRoot, Root: OtherRoot })', {}, /Thing\.Root: the compound Thing assigns Root twice/u],
    ['Object.freeze({ Root: ThingRoot })', { after: '(Thing as { Root: unknown }).Root = OtherRoot;\n' }, /Thing\.Root: the source writes to the compound Thing after declaring it/u],
    ['Object.freeze({ Root: ThingRoot })', { after: 'Object.defineProperty(Thing, \'Root\', { value: OtherRoot });\n' }, /Thing\.Root: the source writes to the compound Thing/u],
    ['Object.freeze({ Root: LetRoot })', { before: 'let LetRoot = ThingRoot;\nLetRoot = OtherRoot;\n' }, /Thing\.Root: LetRoot is not a top-level const in the component's source/u],
    ['Object.freeze({ Image: ThingImage })', {}, /Thing\.Root: the compound Thing has no Root part/u],
    // A part reads defaults only through React's forwardRef and memo, from the first argument.
    ['Object.freeze({ Root: LocalRoot })', { before: "const wrap = (render: unknown, ...rest: unknown[]) => render;\nconst LocalRoot = wrap(function LocalRoot({ size = 'sm' }: Record<string, unknown>) { return size; });\n" }, /Thing\.Root: wrap is not React's forwardRef or memo/u],
    ['Object.freeze({ Root: MemoRoot })', { before: "let LetRoot = function LetRoot({ size = 'sm' }: Record<string, unknown>) { return size; };\nconst MemoRoot = memo(LetRoot, ({ size = 'md' }: Record<string, unknown>) => size === 'md');\n" }, /Thing\.Root: LetRoot is not a top-level function declaration or const/u],
    // The compound binding itself could be reassigned, and a function is no compound.
    ['Object.freeze({ Root: ThingRoot })', { keyword: 'let' }, /Thing\.Root: the compound Thing must be a top-level const/u],
    ['', { text: "export function Thing({ size = 'sm' }: Record<string, unknown>) { return size; }\n" }, /Thing\.Root: the compound Thing must be a top-level const/u],
  ];
  for (const [exported, options, pattern] of cases) {
    assert.throws(() => read(exported, options), (error) => error instanceof ApiExtractionError && pattern.test(error.message), exported);
  }
});

// A part typed React.ComponentType<P> (Sidebar.Provider, NavItem and MobileTrigger) is a union of a function and a class component, so it has no
// one call signature. It is read as P only when its type is React's own ComponentType alias; the by-shape guard stays, fail-closed, for the arms.
const componentDeclarations = (type, extra = '') => `${header}${extra}
export interface ThingOwnProps { collapsed?: boolean; }
export interface ThingProviderProps extends ThingOwnProps {}
export declare const Thing: { Provider: ${type}; Other: React.ForwardRefExoticComponent<ThingProviderProps & React.RefAttributes<HTMLDivElement>>; };
`;

test('a part typed React.ComponentType<P> reads as P, and no other union of a function and a class component does', () => {
  const read = (type, extra) => extract({ declarations: componentDeclarations(type, extra), part: 'Provider' });
  // React's alias, and every other form the extraction already read, give the same props.
  for (const type of ['React.ComponentType<ThingProviderProps>', 'React.FunctionComponent<ThingProviderProps>', '(props: ThingProviderProps) => React.ReactNode', 'React.ForwardRefExoticComponent<ThingProviderProps>', 'React.ExoticComponent<ThingProviderProps>']) {
    const api = read(type);
    assert.deepEqual([api.props, api.propDetails.collapsed.type], [['collapsed'], { kind: 'boolean' }], type);
  }
  // A union the alias does not name, or one with another shape, is a component the reader cannot tell from a stranger.
  const refused = /Thing: the exported Thing\.Provider must be a component with one call signature that takes props, or React's ComponentType<P>/u;
  for (const [rule, type, extra] of [
    ['a class component alone', 'React.ComponentClass<ThingProviderProps>'],
    ['the two arms written by hand', 'React.FunctionComponent<ThingProviderProps> | React.ComponentClass<ThingProviderProps>'],
    ['arms of other props', 'React.ComponentType<ThingProviderProps> | React.ComponentType<{ other: true }>'],
    ['arms of other props, one each', 'React.FunctionComponent<ThingProviderProps> | React.ComponentClass<{ other: true }>'],
    ['an intersection', 'React.ComponentType<ThingProviderProps> & { extra: number }'],
    ['an empty object intersected', 'React.ComponentType<ThingProviderProps> & {}'],
    ['a nullable type', 'React.ComponentType<ThingProviderProps> | null'],
    ['an undefined arm', 'React.ComponentType<ThingProviderProps> | undefined'],
    ['a local alias of the same name', 'ComponentType<ThingProviderProps>', 'export type ComponentType<P> = React.ComponentClass<P> | React.FunctionComponent<P>;\n'],
    ['a local alias of the real one', 'LocalComponent<ThingProviderProps>', 'export type LocalComponent<P> = React.ComponentType<P>;\n'],
  ]) {
    assert.throws(() => read(type, extra), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, refused, rule);
      return true;
    }, rule);
  }
  // Without the props it takes, or typed any, it reaches the check that the props carry the owned members.
  rejects(componentDeclarations('React.ComponentType'), /Thing\.collapsed: the exported Thing's props do not include collapsed/u, { part: 'Provider' });
  rejects(componentDeclarations('React.ComponentType<any>'), /Thing\.collapsed: the exported Thing's props do not include collapsed/u, { part: 'Provider' });
  // The props are the argument's, so a type that lost an owned member fails the same way.
  rejects(componentDeclarations('React.ComponentType<{ other?: boolean }>'), /Thing\.collapsed: the exported Thing's props do not include collapsed/u, { part: 'Provider' });
  rejects(componentDeclarations('React.ComponentType<{ collapsed: boolean }>'), /Thing\.collapsed: the exported Thing's props redeclare collapsed as required boolean; ThingOwnProps declares optional boolean \| undefined/u, { part: 'Provider' });
});

// A stand-in React: a type declared in a node_modules/@types/react directory is React's, so the arms of its ComponentType can be varied one rule at a time.
const standInComponent = ({
  alias = 'export type ComponentType<P = {}> = ComponentClass<P> | FunctionComponent<P>;',
  functionComponent = 'export interface FunctionComponent<P = {}> { (props: P): ReactNode | Promise<ReactNode>; displayName?: string; }',
  componentClass = 'export interface ComponentClass<P = {}> { new (props: P, context?: any): Component<P>; displayName?: string; }',
  node = 'export type ReactNode = ReactElement | string | number | boolean | null | undefined | Iterable<ReactNode>;',
  extra = '',
  // The arms are declared in another package, which React's alias then imports.
  elsewhere = false,
} = {}) => ({
  'node_modules/@types/react/package.json': JSON.stringify({ name: '@types/react', version: '0.0.0', types: 'index.d.ts' }),
  'node_modules/@types/react/index.d.ts': `${elsewhere ? "import type { FunctionComponent, ComponentClass } from 'elsewhere';\nimport type { ReactNode } from 'elsewhere';" : `${functionComponent}\n${componentClass}`}
export interface ReactElement { readonly type: unknown }
${elsewhere ? '' : node}
export declare class Component<P = {}> { readonly props: P; }
${alias}
${extra}
`,
  ...(elsewhere ? {
    'node_modules/elsewhere/package.json': JSON.stringify({ name: 'elsewhere', version: '0.0.0', types: 'index.d.ts' }),
    'node_modules/elsewhere/index.d.ts': `export type ReactNode = string | number | boolean | null | undefined;
export declare class Component<P = {}> { readonly props: P; }
${functionComponent}
${componentClass}
`,
  } : {}),
});
const standInProvider = (type = 'ComponentType<ThingProviderProps>') => `import type { ComponentType, FunctionComponent, ComponentClass, Strange, Fine } from 'react';
export interface ThingOwnProps { collapsed?: boolean; }
export interface ThingProviderProps extends ThingOwnProps {}
export declare const Thing: { Provider: ${type}; };
`;

test('the arms of React\'s ComponentType are guarded: one signature each of a call and a construct, props first and nothing else required, and what React renders', () => {
  const read = (variant, type) => extract({ declarations: standInProvider(type), outside: standInComponent(variant), part: 'Provider' });
  // The faithful shape reads, with the optional context parameter and the statics the real components have.
  assert.deepEqual(read().props, ['collapsed']);
  assert.deepEqual(read({ functionComponent: 'export interface FunctionComponent<P = {}> { (props: P, legacyContext?: any): ReactNode; displayName?: string; defaultProps?: Partial<P> }' }).props, ['collapsed']);
  const refused = /Thing: the exported Thing\.Provider must be a component with one call signature that takes props, or React's ComponentType<P>/u;
  for (const [rule, variant] of [
    ['a call with another required argument', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: P, required: number): ReactNode; }' }],
    ['a construct with another required argument', { componentClass: 'export interface ComponentClass<P = {}> { new (props: P, required: number): Component<P>; }' }],
    ['a call that returns a Date', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: P): Date; }' }],
    ['a construct of a Date', { componentClass: 'export interface ComponentClass<P = {}> { new (props: P): Date; }' }],
    ['a generic call', { functionComponent: 'export interface FunctionComponent<P = {}> { <Q>(props: P): ReactNode; }' }],
    ['a generic construct', { componentClass: 'export interface ComponentClass<P = {}> { new <Q>(props: P): Component<P>; }' }],
    ['a rest parameter', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: P, ...rest: unknown[]): ReactNode; }' }],
    ['two calls', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: P): ReactNode; (props: P, other: string): ReactNode; }' }],
    ['a call that takes no props', { functionComponent: 'export interface FunctionComponent<P = {}> { (): ReactNode; }' }],
    ['a call of other props', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: { other: true }): ReactNode; }' }],
    ['arms written inline', { alias: 'export type ComponentType<P = {}> = ((props: P) => ReactNode) | (new (props: P) => Component<P>);' }],
    ['one arm alone', { alias: 'export type ComponentType<P = {}> = ComponentClass<P>;' }],
    ['a third arm that is not a React type', { alias: 'export type ComponentType<P = {}> = ComponentClass<P> | FunctionComponent<P> | null;' }],
    ['a third arm that is a React type', { alias: 'export type ComponentType<P = {}> = ComponentClass<P> | FunctionComponent<P> | ExoticComponent<P>;', extra: 'export interface ExoticComponent<P = {}> { (props: P): ReactNode; readonly $$typeof: symbol }' }],
    ['an arm that does not take the alias\'s parameter', { alias: 'export type ComponentType<P = {}> = ComponentClass<{}> | FunctionComponent<P>;' }],
    ['an alias that takes two parameters', { alias: 'export type ComponentType<P = {}, Q = {}> = ComponentClass<P> | FunctionComponent<P>;' }],
    // Each of these is the faithful alias and arms but for the one thing named.
    ['an arm the alias gives another argument than its parameter', { alias: 'export type ComponentType<P = {}> = ComponentClass<P & {}> | FunctionComponent<P>;' }],
    ['arms React imports from another package', { elsewhere: true }],
    ['no ReactNode to compare a result with', { node: '' }],
    ['a call with a this parameter', { functionComponent: 'export interface FunctionComponent<P = {}> { (this: Date, props: P): ReactNode; }' }],
    ['a function component that can also be constructed', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: P): ReactNode; new (props: P): Component<P>; }' }],
    ['one arm that is both, and the other neither', { functionComponent: 'export interface FunctionComponent<P = {}> { (props: P): ReactNode; new (props: P): Component<P>; }', componentClass: 'export interface ComponentClass<P = {}> { displayName?: string; }' }],
  ]) {
    assert.throws(() => read(variant), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, refused, rule);
      return true;
    }, rule);
  }
  // What a package merges into React's Component or into either arm makes the type no longer React's alone.
  for (const merged of ['interface Component<P> { merged: P }', 'interface FunctionComponent<P> { merged: P }', 'interface ComponentClass<P> { merged: P }']) {
    assert.throws(() => extract({ declarations: `declare module 'react' { ${merged} }\n${standInProvider()}`, outside: standInComponent(), part: 'Provider' }), refused, merged);
  }
  // A union of this shape under another name is not React's alias, even where React declares it.
  const strange = { extra: 'export type Strange<P> = ((props: P, required: number) => string) | (new (props: P, required: number) => Date);\nexport type Fine<P> = ComponentClass<P> | FunctionComponent<P>;' };
  for (const name of ['Strange', 'Fine']) {
    assert.throws(() => read(strange, `${name}<ThingProviderProps>`), refused, name);
  }
  // The alias is React's only where React declares it: the same declarations in the package are not.
  assert.throws(() => extract({
    declarations: standInProvider().replace("import type { ComponentType, FunctionComponent, ComponentClass, Strange, Fine } from 'react';", "import type { FunctionComponent, ComponentClass, ReactNode } from 'react';\nexport type ComponentType<P = {}> = ComponentClass<P> | FunctionComponent<P>;"),
    outside: standInComponent(),
    part: 'Provider',
  }), refused);
});

test('an exported component may be a zero-argument wrapper that returns one forwardRef or memo const', () => {
  const declarations = ownProps("  size?: 'sm' | 'md';\n  count?: number;");
  const imports = "import { forwardRef, memo } from 'react';\n";
  const renderOf = (size) => `function ({ size = '${size}', count = 2, ...props }: Record<string, unknown>) { return [size, count, props]; }`;
  const render = renderOf('sm');
  const wrapped = (body, { before = '', head = imports, call = '(() => {\n  %BODY%\n})()', after = '', pure = true } = {}) => `${head}${before}export const Thing = ${pure ? '/*#__PURE__*/ ' : ''}${call.replace('%BODY%', body)};\n${after}`;
  const standard = `const component = forwardRef(${render});\n  component.displayName = 'Thing';\n  return component;`;
  const read = (text) => extract({ declarations, source: text });

  // The wrapper is the shape the Disclosure and fields IIFEs share, with or without the pure annotation.
  assert.deepEqual(read(wrapped(standard)).defaults, { size: 'sm', count: 2 });
  assert.deepEqual(read(wrapped(standard, { pure: false })).defaults, { size: 'sm', count: 2 });
  assert.deepEqual(read(wrapped(standard, { call: '(function () {\n  %BODY%\n})()' })).defaults, { size: 'sm', count: 2 });
  // The returned const is read as an unwrapped component is: a memo's first argument, not its comparator.
  assert.deepEqual(read(wrapped(`const component = memo(forwardRef(${renderOf('md')}), ({ size = 'sm' }: Record<string, unknown>) => size === 'sm');\n  component.displayName = 'Thing';\n  return component;`)).defaults, { size: 'md', count: 2 });
  // Another const may sit beside it; the one returned supplies the defaults.
  assert.deepEqual(read(wrapped(`const other = forwardRef(${renderOf('md')});\n  const component = forwardRef(${render});\n  other.displayName = 'Other';\n  component.displayName = 'Thing';\n  return component;`)).defaults, { size: 'sm', count: 2 });

  const component = `const component = forwardRef(${render});`;
  const rejections = [
    ['a parameter', wrapped(standard, { call: '((flag: boolean) => {\n  %BODY%\n})(true)' }), /Thing: the wrapper is called with arguments; an exported component's wrapper is called with no arguments, takes no parameters/u],
    ['a parameter without an argument', wrapped(standard, { call: '((flag?: boolean) => {\n  %BODY%\n})()' }), /Thing: the wrapper takes parameters; /u],
    ['an argument', wrapped(standard, { call: '(() => {\n  %BODY%\n})(1)' }), /Thing: the wrapper is called with arguments; /u],
    ['an expression body', wrapped('', { call: '(() => forwardRef(function Thing() { return null; }))()' }), /Thing: the wrapper has an expression body; /u],
    ['an async wrapper', wrapped(standard, { call: '(async () => {\n  %BODY%\n})()' }), /Thing: the wrapper is generic, async, or a generator; /u],
    ['a side-effecting statement', wrapped(`${component}\n  register(component);\n  component.displayName = 'Thing';\n  return component;`, { before: 'declare function register(value: unknown): void;\n' }),
      /Thing: the wrapper runs a statement that is not a displayName or part assignment to one of its consts; /u],
    ['a side-effecting const', wrapped(`const hit = register();\n  ${component}\n  return component;`, { before: 'declare function register(): number;\n' }), /Thing: register is not React's forwardRef or memo; /u],
    ['a conditional return', wrapped(`${component}\n  const other = forwardRef(function Other() { return null; });\n  return flag ? component : other;`, { before: 'declare const flag: boolean;\n' }),
      /Thing: the wrapper does not end by returning one of its consts; /u],
    ['a return of something other than a const', wrapped(`${component}\n  return { Root: component };`), /Thing: the wrapper does not end by returning one of its consts; /u],
    ['a return of an outer binding', wrapped(`${component}\n  return outer;`, { before: 'declare const outer: unknown;\n' }), /Thing: the wrapper does not end by returning one of its consts; /u],
    ['no return', wrapped(`${component}\n  component.displayName = 'Thing';`), /Thing: the wrapper does not end by returning one of its consts; /u],
    ['a return before the end', wrapped(`${component}\n  return component;\n  component.displayName = 'Thing';`), /Thing: the wrapper holds a statement that is not a const, a displayName or part assignment, or its final return; /u],
    ['a non-literal displayName', wrapped(`${component}\n  component.displayName = label;\n  return component;`, { before: "declare const label: string;\n" }), /Thing: the wrapper sets component\.displayName to something other than a string literal; /u],
    ['a render assignment', wrapped(`${component}\n  component.render = () => null;\n  return component;`), /Thing: the wrapper assigns component\.render, which is neither displayName nor a part named in PascalCase; /u],
    ['a displayName assignment before its const', wrapped(`component.displayName = 'Thing';\n  ${component}\n  return component;`), /Thing: the wrapper runs a statement that is not a displayName or part assignment to one of its consts; /u],
    ['a let binding', wrapped(`let component = forwardRef(${render});\n  return component;`), /Thing: the wrapper declares a binding that is not const; /u],
    ['a var binding', wrapped(`var component = forwardRef(${render});\n  return component;`), /Thing: the wrapper declares a binding that is not const; /u],
    ['a destructured const', wrapped(`const { component } = { component: forwardRef(${render}) };\n  return component;`), /Thing: the wrapper declares a const that is not a named, initialized binding; /u],
    ['a const that is not a React wrapper', wrapped(`const component = ${render.replace('function (', '(').replace(') {', ') =>  {')};\n  return component;`), /Thing: component is not a forwardRef or memo call; /u],
    ['a local forwardRef', wrapped(`${component}\n  return component;`, { head: 'function forwardRef(render: unknown) { return render; }\n' }), /Thing: forwardRef is not React's forwardRef or memo; /u],
    ['a write after the wrapper to its export', wrapped(standard, { after: "Thing.displayName = 'Other';\n" }), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u],
    ['a write after the wrapper to its const through the export', wrapped(standard, { after: 'Object.defineProperty(Thing, \'render\', { value: null });\n' }), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u],
    ['a write to a wrapper const from its component', wrapped(`const component = forwardRef(function Thing({ size = 'sm', count = 2 }: Record<string, unknown>) { (component as { render?: unknown }).render = null; return [size, count]; });\n  return component;`), /Thing: the source writes to component beyond the wrapper's displayName and part assignments; /u],
  ];
  for (const [label, text, pattern] of rejections) {
    assert.throws(() => read(text), (error) => error instanceof ApiExtractionError && pattern.test(error.message), label);
  }
});

// A compound a wrapper builds: the three field modules return `Object.freeze({ Root, ... })` of their own consts from a
// private factory. The rule is a restricted shape, not a proof of purity: an extra evaluated argument to forwardRef or
// memo is never read, so the author's PURE annotation, not the extractor, asserts the factory is safe to drop.
test('an exported wrapper may return a frozen compound of its own consts', () => {
  const declarations = `${header}export interface ThingOwnProps {
  size?: 'sm' | 'md';
}
export interface ThingRootProps extends ThingOwnProps, React.HTMLAttributes<HTMLSpanElement> {}
export interface ThingImageProps extends React.ImgHTMLAttributes<HTMLImageElement> { alt: string }
export declare const Thing: {
  Root: React.ForwardRefExoticComponent<ThingRootProps & React.RefAttributes<HTMLSpanElement>>;
  Image: React.ForwardRefExoticComponent<ThingImageProps & React.RefAttributes<HTMLImageElement>>;
};
`;
  const imports = "import { forwardRef } from 'react';\n";
  const consts = (size = 'sm') => `const Root = forwardRef(function Root({ size = '${size}', ...props }: Record<string, unknown>) { return [size, props]; });\n  const Image = forwardRef(function Image({ alt }: { alt: string }) { return alt; });\n  `;
  const standard = `${consts()}return Object.freeze({ Root, Image });`;
  const read = (text, part = 'Root') => extract({ declarations, source: text, part });
  const arrow = (body, { before = '', after = '', call = '(() => {\n  %BODY%\n})()' } = {}) => `${imports}${before}export const Thing = /*#__PURE__*/ ${call.replace('%BODY%', body)};\n${after}`;
  const factory = (body, { before = '', after = '', declare = 'function makeThing()', call = 'makeThing()' } = {}) => `${imports}${before}${declare} {\n  ${body}\n}\nexport const Thing = /*#__PURE__*/ ${call};\n${after}`;

  // The three shapes: an arrow or function-expression IIFE, and a private top-level factory declaration.
  assert.deepEqual(read(arrow(standard)).defaults, { size: 'sm' });
  assert.deepEqual(read(arrow(standard, { call: '(function () {\n  %BODY%\n})()' })).defaults, { size: 'sm' });
  assert.deepEqual(read(factory(standard)).defaults, { size: 'sm' });
  // A property or member that only shares the factory's name is no reference to it.
  assert.deepEqual(read(factory(standard, { after: 'export const table = { makeThing: 1 };\nexport const read = table.makeThing;\n' })).defaults, { size: 'sm' });
  // The PURE annotation is optional to the reader, and string keys, shorthand and displayName statements are plain.
  assert.deepEqual(read(arrow(standard).replace('/*#__PURE__*/ ', '')).defaults, { size: 'sm' });
  assert.deepEqual(read(factory(`${consts()}Root.displayName = 'Thing.Root';\n  return Object.freeze({ 'Root': Root, Image: Image });`)).defaults, { size: 'sm' });
  // The key names the part, not the const: Root here is the second const.
  assert.deepEqual(read(arrow(`const Wide = forwardRef(function Wide({ size = 'md' }: Record<string, unknown>) { return size; });\n  ${consts()}return Object.freeze({ Root: Wide, Image });`)).defaults, { size: 'md' });
  assert.throws(() => read(arrow(standard), 'Body'), /Thing\.Body: the exported Thing has no Body part/u);

  const wrapperRule = / an exported component's wrapper is called with no arguments/u;
  const rejections = [
    // What the frozen object may hold.
    ['a spread', arrow(`${consts()}const rest = { Root };\n  return Object.freeze({ ...rest, Image });`), /Thing\.Root: the frozen compound holds only Name: const parts; a spread, method, accessor, or computed key could replace a part; /u],
    ['a computed key', arrow(`${consts()}const key = 'Root';\n  return Object.freeze({ [key]: Root, Image });`), /Thing\.Root: the frozen compound holds only Name: const parts; /u],
    ['a method', arrow(`${consts()}return Object.freeze({ Root, Image() { return Root; } });`), /Thing\.Root: the frozen compound holds only Name: const parts; /u],
    ['an accessor', arrow(`${consts()}return Object.freeze({ get Root() { return Image; }, Image });`), /Thing\.Root: the frozen compound holds only Name: const parts; /u],
    ['a part named twice', arrow(`${consts()}return Object.freeze({ Root, Root: Image });`), /Thing\.Root: the frozen compound assigns Root twice; /u],
    ['a part not in PascalCase', arrow(`${consts()}return Object.freeze({ root: Root, Image });`), /Thing\.Root: the frozen compound names root, which is not a part named in PascalCase; /u],
    ['an inline part', arrow(`${consts()}return Object.freeze({ Root: forwardRef(function Inline() { return null; }), Image });`), /Thing\.Root: the frozen compound's Root is not one of the wrapper's consts; /u],
    ['an outer binding', arrow(`${consts()}return Object.freeze({ Root: Outer, Image });`, { before: 'declare const Outer: unknown;\n' }), /Thing\.Root: the frozen compound's Root is Outer, which is not one of the wrapper's consts; /u],
    // What is returned.
    ['an Object.assign return', arrow(`${consts()}return Object.assign({}, { Root, Image });`), /Thing\.Root: the wrapper does not end by returning one of its consts; /u],
    ['a frozen call', arrow(`${consts()}return Object.freeze(Root());`), /Thing\.Root: the wrapper freezes something other than an object literal of its consts; /u],
    ['a frozen array', arrow(`${consts()}return Object.freeze([Root, Image]);`), /Thing\.Root: the wrapper freezes something other than an object literal of its consts; /u],
    ['an expression body, which T10a and T10b replace with an annotated Object.freeze', arrow('', { call: '(() => Object.freeze({}))()' }), /Thing\.Root: the wrapper has an expression body; /u],
    // What else the wrapper runs, and what the source does to the compound afterwards.
    ['a part assigned beside the freeze', arrow(`${consts()}Root.Image = Image;\n  return Object.freeze({ Root, Image });`), /Thing\.Root: the wrapper assigns Root\.Image, but a frozen compound's parts are named in its Object\.freeze; /u],
    ['a call on a part', arrow(`${consts()}Root.register();\n  return Object.freeze({ Root, Image });`), /Thing\.Root: the wrapper runs a statement that is not a displayName or part assignment to one of its consts; /u],
    ['a write to the compound', arrow(standard, { after: '(Thing as { Root: unknown }).Root = null;\n' }), /Thing\.Root: the source writes to Thing beyond the wrapper's displayName and part assignments; /u],
    ['an alias of a part', arrow(`${consts()}const alias = Root;\n  return Object.freeze({ Root: alias, Image });`), /Thing\.Root: alias is not a forwardRef or memo call; /u],
    ['a part used as a value', arrow(standard, { after: 'export const leaked = Thing.Root;\n' }), /Thing\.Root: the source uses Thing as a value, which could hand an alias of the component to code that replaces a part; /u],
    // A factory is private and called once, with no arguments or parameters.
    ['a factory called twice', factory(standard, { after: 'export const Other = makeThing();\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; a type-only reference such as typeof makeThing counts; /u],
    ['a factory called with an argument', factory(standard, { call: 'makeThing(1)' }), /Thing\.Root: the factory makeThing is called with arguments; /u],
    ['a factory with a parameter', factory(standard, { declare: 'function makeThing(flag?: boolean)' }), /Thing\.Root: the factory makeThing takes parameters; /u],
    ['an exported factory declaration', factory(standard, { declare: 'export function makeThing()' }), /Thing\.Root: the factory makeThing is exported, so another module could call it again; /u],
    ['a factory re-exported in a clause', factory(standard, { after: 'export { makeThing };\n' }), /Thing\.Root: the factory makeThing is exported, so another module could call it again; /u],
    ['a factory re-exported under another name', factory(standard, { after: 'export { makeThing as make };\n' }), /Thing\.Root: the factory makeThing is exported, so another module could call it again; /u],
    ['a default export of the factory', factory(standard, { after: 'export default makeThing;\n' }), /Thing\.Root: the factory makeThing is exported, so another module could call it again; /u],
    // A shorthand property reads the factory, though the checker resolves its name to the property it declares.
    ['a factory read through a shorthand property', factory(standard, { after: 'const leaked = { makeThing };\nexport const Other = leaked.makeThing();\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; /u],
    ['a factory read through an exported shorthand property', factory(standard, { after: 'export const leaked = { makeThing };\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; /u],
    ['a factory read through a shorthand property of a default export', factory(standard, { after: 'export default { makeThing };\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; /u],
    ['a factory read through a spread shorthand property', factory(standard, { after: 'export const leaked = { ...{ makeThing } };\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; /u],
    ['a factory written through a destructuring assignment', factory(standard, { after: 'declare const source: Record<string, never>;\n({ makeThing } = source);\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; /u],
    ['a factory held in an array', factory(standard, { after: 'export const leaked = [...[makeThing]];\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; /u],
    ['a type-only reference, refused though it adds no runtime call', factory(standard, { after: 'export type Factory = typeof makeThing;\n' }), /Thing\.Root: the factory makeThing is referenced more than once, so it could build a second compound; a type-only reference such as typeof makeThing counts; /u],
  ];
  for (const [label, text, pattern] of rejections) {
    assert.throws(() => read(text), (error) => error instanceof ApiExtractionError && pattern.test(error.message) && wrapperRule.test(error.message), label);
  }
});

test('a template literal type keeps its text and placeholders in order, and is no enum', () => {
  const api = extract({ declarations: ownProps("  size?: ThingSize;", "export type ThingSize = 'sm' | `${number}${'px' | 'rem'}` | `var(${string})`;\n") });
  assert.deepEqual(api.types.ThingSize.type.members, [
    { kind: 'literal', value: 'sm' },
    { kind: 'template', parts: [keyword('number'), { kind: 'union', members: [{ kind: 'literal', value: 'px' }, { kind: 'literal', value: 'rem' }] }] },
    { kind: 'template', parts: [{ kind: 'literal', value: 'var(' }, keyword('string'), { kind: 'literal', value: ')' }] },
  ]);
  assert.equal(api.propDetails.size.enum, undefined);
});
