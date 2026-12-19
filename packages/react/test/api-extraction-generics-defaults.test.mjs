// The API extraction (Decision 0031), one group of its tests: type parameters, the exact input attribute entries, and defaults read from the source.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { ApiExtractionError, HOST_ALLOWLIST, hostEntryKey } from '../api-extraction/extract.mjs';
import { packageRoot, ownProps, extract, rejects, host, keyword, ROW, genericThing } from './support/api-extraction-fixtures.mjs';

/**
 * Every host type a derived type reaches, as its allowlist key: a bare host type by name, an
 * application as its serialized form. An application's arguments are reached too.
 */
function hostTypes(value, found = new Set()) {
  if (Array.isArray(value)) value.forEach((item) => hostTypes(item, found));
  else if (value !== null && typeof value === 'object') {
    if (value.kind === 'host') found.add(hostEntryKey(value.typeArguments === undefined ? value.name : value));
    Object.values(value).forEach((item) => hostTypes(item, found));
  }
  return found;
}

// The input props a field owns, in the order FieldInputProps omits them, and the entries built on them.
const OWNED_INPUT_PROPS = ['children', 'dangerouslySetInnerHTML', 'slot', 'type', 'id', 'name', 'value', 'defaultValue', 'checked', 'defaultChecked', 'disabled', 'readOnly', 'required', 'onChange', 'onInput', 'aria-label', 'aria-labelledby', 'aria-describedby', 'aria-errormessage', 'aria-invalid', 'aria-required', 'aria-disabled', 'aria-readonly'];
const INPUT_ATTRIBUTES = host('React.InputHTMLAttributes', host('HTMLInputElement'));
const omitted = (names) => host('Omit', INPUT_ATTRIBUTES, { kind: 'union', members: names.map((value) => ({ kind: 'literal', value })) });
const OMITTED_INPUT_ATTRIBUTES = omitted(OWNED_INPUT_PROPS);
const OWNED_TEXTAREA_PROPS = ['value', 'defaultValue', 'children', 'dangerouslySetInnerHTML'];
const OMITTED_TEXTAREA_ATTRIBUTES = host('Omit', host('React.TextareaHTMLAttributes', host('HTMLTextAreaElement')), { kind: 'union', members: OWNED_TEXTAREA_PROPS.map((value) => ({ kind: 'literal', value })) });

// ---- D3: type parameters (Decision 0031 tranche 10b) ----------------------------------------------------------------------
//
// A props type may declare type parameters, and the exported component must keep them: the same count, constraint and default by
// position, with every member that mentions one carrying the exported signature's parameter in its place. The catalog records each
// occurrence at the parameter's constraint. The fixture is the shape of MultiSelect and TagSelect: OwnProps generic over a row, a
// public alias that intersects it with the host's attributes, and a call signature that is generic over the row again.
const GENERIC_MEMBERS = `  /** The rows. */
  items?: T[];
  pick?: T;
  onPick?: (item: T, index?: number) => void;
  choice?: T | 'all';
  size?: 'sm' | 'md';`;
const rowReference = { kind: 'reference', name: 'Row' };
const ROW_TYPE = {
  type: {
    kind: 'object',
    members: [{ name: 'id', type: keyword('string'), required: true, readonly: false }],
    additional: 'unknown',
  },
};
const rowIterable = host('Iterable', rowReference);

test('type parameters are read at their constraint, and the exported signature keeps them by position', () => {
  const api = extract({ declarations: genericThing({ members: `${GENERIC_MEMBERS}\n  rows?: Iterable<T>;` }), hostAllowlist: [rowIterable] });
  assert.deepEqual(api.props, ['items', 'pick', 'choice', 'size', 'rows']);
  assert.deepEqual(api.events, ['pick']);
  assert.deepEqual(api.propDetails.items, { type: { kind: 'array', element: rowReference, readonly: false }, required: false, description: 'The rows.' });
  assert.deepEqual(api.propDetails.pick.type, rowReference);
  assert.deepEqual(api.propDetails.choice.type, { kind: 'union', members: [rowReference, { kind: 'literal', value: 'all' }] });
  assert.deepEqual(api.propDetails.rows.type, rowIterable);
  assert.deepEqual(api.eventDetails.pick.type, {
    kind: 'function',
    parameters: [{ name: 'item', type: rowReference, required: true }, { name: 'index', type: keyword('number'), required: false }],
    returns: keyword('void'),
  });
  assert.deepEqual(api.types, { Row: ROW_TYPE });
  // Nothing of the parameter is in the block but its constraint: the same block, whatever the parameters are called.
  const renamed = genericThing({ members: `${GENERIC_MEMBERS}\n  rows?: Iterable<T>;`, signature: '<U extends Row = Row>', call: '<U>' });
  assert.deepEqual(extract({ declarations: renamed, hostAllowlist: [rowIterable] }), api, 'a renamed signature parameter');
  assert.deepEqual(extract({ declarations: genericThing({ members: GENERIC_MEMBERS, own: '<Item extends Row = Row>'.replaceAll('Item', 'T'), props: '<P extends Row = Row>', args: '<P>' }) }).propDetails.pick.type, rowReference, 'a renamed props parameter');
  // Spelled another way, a union is the same union: the arms in another order, written through an alias, or flattened from several.
  const reordered = (choice) => genericThing({
    declarations: `${ROW}export type AllOr<T> = 'all' | T;\n`,
    members: GENERIC_MEMBERS,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, 'choice'> & { choice?: ${choice} }`,
  });
  for (const choice of ["'all' | T", 'AllOr<T>', "T | ('all')", "('all' | T) | 'all'"]) assert.deepEqual(extract({ declarations: reordered(choice) }).props, ['items', 'pick', 'choice', 'size'], choice);
  // A binder no member uses is still compared, and a callable that never was generic is a count of none.
  assert.deepEqual(extract({ declarations: genericThing({ members: "  size?: 'sm' | 'md';" }) }).props, ['size']);
  assert.deepEqual(extract({ declarations: genericThing({ own: '', members: "  size?: 'sm' | 'md';", props: '', args: '', signature: '', call: '' }) }).props, ['size']);
});

test('the default library\'s NoInfer is read as its argument, so a member written NoInfer<T> is recorded as T is', () => {
  const plain = extract({ declarations: genericThing({ members: '  pick?: T;\n  choice?: T | \'all\';' }) });
  const noInfer = extract({ declarations: genericThing({ members: '  pick?: NoInfer<T>;\n  choice?: NoInfer<T> | \'all\';' }) });
  assert.deepEqual(noInfer, plain);
  assert.deepEqual(noInfer.propDetails.pick.type, rowReference);
  // A local type named NoInfer is Mux UI-owned, so it takes no type arguments.
  rejects(genericThing({ declarations: `${ROW}export type NoInfer<T> = T;\n`, members: '  pick?: NoInfer<T>;' }), /Thing\.pick -> NoInfer: NoInfer is a Mux UI-owned type; it takes no type arguments/u);
});

test('a lost, added, or changed type parameter fails extraction, whether or not a member uses it', () => {
  const lostBinder = /Thing: ThingOwnProps declares 1 type parameters and the exported Thing 0/u;
  // A constraint and a default that are unions, as OwnProps declares them and as the signature does; the parameter is unused.
  const union = ({ own, twin, ownDefault = own.split(' | ')[0], twinDefault = twin.split(' | ')[0] }) => ({
    own: `<T extends ${own} = ${ownDefault}>`,
    members: "  size?: 'sm';",
    props: `<T extends ${own} = ${ownDefault}>`,
    signature: `<T extends ${twin} = ${twinDefault}>`,
  });
  // The same union spelled another way, through an alias or flattened from two, is accepted.
  const spelled = (own, twin, declarations = '') => extract({ declarations: genericThing({ declarations: `${ROW}${declarations}`, ...union({ own, twin, ownDefault: "'a'", twinDefault: "'a'" }) }) }).props;
  assert.deepEqual(spelled("'a' | 'b' | 'c'", 'AB | Cee', "type AB = 'b' | 'a';\ntype Cee = 'c';\n"), ['size']);
  assert.deepEqual(spelled("'a' | 'b'", "'b' | 'a'"), ['size']);
  const cases = [
    // The signature loses its parameter, or the props alias does and the signature keeps it.
    ['the signature lost the parameter', { signature: '', call: '<Row>' }, lostBinder],
    ['the signature lost the parameter of a member-free props type', { members: "  size?: 'sm';", signature: '', call: '<Row>' }, lostBinder],
    ['the signature gained a parameter', { signature: '<T extends Row = Row, U = unknown>' }, /Thing: ThingOwnProps declares 1 type parameters and the exported Thing 2/u],
    ['the props alias lost the parameter', { props: '', args: '<Row>', call: '' }, /Thing\.items: the exported Thing's props redeclare items as optional Row\[\] \| undefined; ThingOwnProps declares optional T\[\] \| undefined/u],
    // The constraint and the default are compared even when no member uses the parameter.
    ['a changed constraint', { members: "  size?: 'sm';", signature: '<T extends SubRow = SubRow>' }, /Thing<T>: type parameter 1 is T in ThingOwnProps and T in the exported Thing, and they differ in their constraint$/u],
    ['a changed constraint of a used parameter', { signature: '<T extends SubRow = SubRow>' }, /differ in their constraint$/u],
    ['a constraint on one side only', { members: "  size?: 'sm';", props: '', args: '', call: '', signature: '<T = Row>' }, /differ in their constraint \(one has none\)/u],
    ['a changed default', { members: "  size?: 'sm';", signature: '<T extends Row = SubRow>' }, /Thing<T>: type parameter 1 is T in ThingOwnProps and T in the exported Thing, and they differ in their default$/u],
    ['a default on one side only', { members: "  size?: 'sm';", signature: '<T extends Row>' }, /differ in their default \(one has none\)/u],
    ['a default on the other side only', { own: '<T extends Row>', members: "  size?: 'sm';" }, /differ in their default \(one has none\)/u],
    // A union is the same union only with the same arms: one arm more or fewer, in the constraint or the default, whichever side has it.
    ['a constraint with an arm more', union({ own: "'a' | 'b'", twin: "'a' | 'b' | 'c'" }), /differ in their constraint$/u],
    ['a constraint with an arm less', union({ own: "'a' | 'b' | 'c'", twin: "'a' | 'b'" }), /differ in their constraint$/u],
    ['a constraint with an arm swapped', union({ own: "'a' | 'b'", twin: "'a' | 'c'" }), /differ in their constraint$/u],
    ['a default with an arm more', union({ own: 'string', twin: 'string', ownDefault: "'a' | 'b'", twinDefault: "'a' | 'b' | 'c'" }), /differ in their default$/u],
    ['a default with an arm less', union({ own: 'string', twin: 'string', ownDefault: "'a' | 'b' | 'c'", twinDefault: "'a' | 'b'" }), /differ in their default$/u],
    // A default outside the grammar fails whether or not a member uses the parameter.
    ['a default outside the grammar', { own: '<T = Promise<number>>', members: "  size?: 'sm';", props: '', args: '', call: '', signature: '<T = Promise<number>>' }, /Thing<T> -> Promise: Promise<number> is not/u],
    // The one default that is not a type of the grammar is exact, and belongs to an unconstrained parameter on both sides.
    ['an unknown default against none', { own: '<T = unknown>', members: "  size?: 'sm';", props: '', args: '', call: '', signature: '<T>' }, /differ in their default \(one has none\)/u],
    ['an unknown default against another', { own: '<T = unknown>', members: "  size?: 'sm';", props: '', args: '', call: '', signature: '<T = {}>' }, /differ in their default \(unknown is the default of an unconstrained parameter only, on both sides\)/u],
    ['an unknown default on a constrained parameter', { own: '<T extends Row = unknown>', members: "  size?: 'sm';", signature: '<T extends Row = unknown>' }, /differ in their default \(unknown is the default of an unconstrained parameter only, on both sides\)/u],
    // The modifiers a binder correspondence does not read, on either side, with the parameter unused.
    ['a const parameter of OwnProps', { own: '<const T extends Row = Row>', members: "  size?: 'sm';" }, /the type parameter T of ThingOwnProps is declared const/u],
    ['a const parameter of the signature', { members: "  size?: 'sm';", signature: '<const T extends Row = Row>' }, /the type parameter T of the exported Thing is declared const/u],
    ['an in parameter', { own: '<in T extends Row = Row>', members: "  size?: 'sm';" }, /the type parameter T of ThingOwnProps is declared in/u],
    ['an out parameter of the signature', { members: "  size?: 'sm';", signature: '<out T extends Row = Row>' }, /the type parameter T of the exported Thing is declared out/u],
    // A constraint or a default that names a type parameter is parameter-dependent.
    ['a dependent constraint', { own: '<T extends Row, U extends T[] = T[]>', members: "  size?: 'sm';", props: '<T extends Row = Row, U extends T[] = T[]>', args: '<T, U>', signature: '<T extends Row, U extends T[] = T[]>', call: '<T, U>' }, /the type parameter U of ThingOwnProps has a constraint that names a type parameter/u],
    ['a dependent default', { own: '<T extends Row, U extends Row = T>', members: "  size?: 'sm';", props: '<T extends Row, U extends Row = T>', args: '<T, U>', signature: '<T extends Row, U extends Row = T>', call: '<T, U>' }, /the type parameter U of ThingOwnProps has a default that names a type parameter/u],
    ['a dependent default of the signature', { own: '<T extends Row, U extends Row = Row>', members: "  size?: 'sm';", props: '<T extends Row, U extends Row = Row>', args: '<T, U>', signature: '<T extends Row, U extends Row = T>', call: '<T, U>' }, /the type parameter U of the exported Thing has a default that names a type parameter/u],
  ];
  for (const [rule, options, pattern] of cases) rejects(genericThing(options), pattern, { hostAllowlist: [rowIterable] }, rule);
});

test('a member that mentions a type parameter is the same type only with the signature\'s parameter in its place', () => {
  const redeclared = (member, body) => genericThing({
    members: GENERIC_MEMBERS,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, '${member}'> & { ${body} }`,
  });
  // Each declares the member again in the public type, in a form that is no longer the owned one with the parameter replaced.
  const cases = [
    ['a member replaced by its constraint (an array)', 'items', 'items?: Row[]', /Thing\.items: the exported Thing's props redeclare items as optional Row\[\] \| undefined; ThingOwnProps declares optional T\[\] \| undefined \(a member that mentions a type parameter is compared with each of OwnProps's replaced by the exported component's at the same position\)/u],
    ['a member replaced by its constraint (a plain member)', 'pick', 'pick?: Row', /Thing\.pick: the exported Thing's props redeclare pick as optional Row \| undefined/u],
    ['a member that is another generic of the same argument', 'items', 'items?: readonly T[]', /Thing\.items: the exported Thing's props redeclare items/u],
    ['a member that is another parameter\'s array', 'items', 'items?: SubRow[]', /Thing\.items: the exported Thing's props redeclare items/u],
    ['a lost arm of a union', 'choice', "choice?: Row | 'all'", /Thing\.choice: the exported Thing's props redeclare choice/u],
    ['a swapped arm of a union', 'choice', "choice?: T | 'none'", /Thing\.choice: the exported Thing's props redeclare choice/u],
    ['an added arm of a union', 'choice', "choice?: T | 'all' | 'none'", /Thing\.choice: the exported Thing's props redeclare choice/u],
    ['an occurrence in a union that became its constraint and a second occurrence', 'choice', "choice?: T | Row | 'all'", /Thing\.choice: the exported Thing's props redeclare choice/u],
    ['a callback parameter replaced by the constraint', 'onPick', 'onPick?: (item: Row, index?: number) => void', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    ['a callback parameter that became required', 'onPick', 'onPick?: (item: T, index: number) => void', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    ['a callback with a parameter fewer', 'onPick', 'onPick?: (item: T) => void', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    ['a callback with a rest parameter', 'onPick', 'onPick?: (item: T, ...rest: number[]) => void', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    ['a callback whose return changed', 'onPick', 'onPick?: (item: T, index?: number) => string', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    ['a callback with a this parameter', 'onPick', 'onPick?: (this: Row, item: T, index?: number) => void', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    ['a generic callback', 'onPick', 'onPick?: <U>(item: T, index?: number) => void', /Thing\.onPick: the exported Thing's props redeclare onPick/u],
    // A conditional or an indexed access of the parameter in the public type is not the owned member, whatever it evaluates to for a row.
    ['a public conditional type', 'items', 'items?: T extends Row ? T[] : never', /Thing\.items: the exported Thing's props redeclare items/u],
    ['a public indexed access', 'pick', "pick?: T['id']", /Thing\.pick: the exported Thing's props redeclare pick/u],
    ['a public keyof', 'pick', 'pick?: keyof T', /Thing\.pick: the exported Thing's props redeclare pick/u],
    // The optionality is not a type, and the owned member's own flags are kept.
    ['a member that became required', 'items', 'items: T[]', /Thing\.items: the exported Thing's props redeclare items as required/u],
  ];
  for (const [rule, member, text, pattern] of cases) rejects(redeclared(member, text), pattern, {}, rule);
  // The same text in the public type is accepted: the cases above differ in the occurrence and nothing else.
  assert.deepEqual(extract({ declarations: redeclared('items', 'items?: T[]') }).props, ['items', 'pick', 'choice', 'size']);
  assert.deepEqual(extract({ declarations: redeclared('onPick', 'onPick?: (item: T, index?: number) => void') }).events, ['pick']);
  // The parameters are matched by position, not by name or by constraint: two of the same constraint swap when the signature does.
  const pair = (options) => genericThing({
    own: '<A extends Row = Row, B extends Row = Row>',
    members: '  a?: A;\n  b?: B;\n  both?: [A, B];',
    props: '<A extends Row = Row, B extends Row = Row>',
    args: '<A, B>',
    signature: '<A extends Row = Row, B extends Row = Row>',
    call: '<A, B>',
    ...options,
  });
  assert.deepEqual(extract({ declarations: pair({}) }).props, ['a', 'b', 'both']);
  assert.deepEqual(extract({ declarations: pair({ signature: '<X extends Row = Row, Y extends Row = Row>', call: '<X, Y>' }) }).props, ['a', 'b', 'both'], 'renamed in order');
  rejects(pair({ signature: '<B extends Row = Row, A extends Row = Row>', call: '<A, B>' }), /Thing\.a: the exported Thing's props redeclare a/u, {}, 'the signature lists the parameters in the other order');
  rejects(pair({ body: () => "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<A, B>, 'a' | 'b'> & { a?: B; b?: A }" }), /Thing\.a: the exported Thing's props redeclare a/u, {}, 'two occurrences swapped');
  rejects(pair({ body: () => "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ThingOwnProps<B, A>" }), /Thing\.a: the exported Thing's props redeclare a/u, {}, 'the arguments swapped');
  rejects(pair({ body: () => "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<A, B>, 'both'> & { both?: [B, A] }" }), /Thing\.both: the exported Thing's props redeclare both/u, {}, 'a tuple\'s elements swapped');
  rejects(pair({ body: () => "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<A, B>, 'both'> & { both?: [A] }" }), /Thing\.both: the exported Thing's props redeclare both/u, {}, 'a tuple that lost an element');
});

test('an object literal that mentions a type parameter matches its properties, their flags, and their types', () => {
  const holder = (member) => genericThing({
    members: '  holder?: { readonly row: T; note?: string };',
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, 'holder'> & { ${member} }`,
  });
  assert.deepEqual(extract({ declarations: holder('holder?: { readonly row: T; note?: string }') }).props, ['holder']);
  for (const [rule, member] of [
    ['a property that is not readonly', 'holder?: { row: T; note?: string }'],
    ['a property that became required', 'holder?: { readonly row: T; note: string }'],
    ['a property replaced by the constraint', 'holder?: { readonly row: Row; note?: string }'],
    ['a property fewer', 'holder?: { readonly row: T }'],
    ['a property more', 'holder?: { readonly row: T; note?: string; extra?: number }'],
    ['a property of another name', 'holder?: { readonly item: T; note?: string }'],
  ]) rejects(holder(member), /Thing\.holder: the exported Thing's props redeclare holder/u, {}, rule);
});

test('callbacks, unions and object literals that mention a parameter are matched arm by arm and flag by flag', () => {
  const members = `  onRest?: (item: T, rest: number[]) => void;
  onIndex?: (item: T, index?: number) => void;
  holder?: { row: T; note?: string };
  twins?: { k: T } | { k: T };`;
  const redeclared = (member, text, options = {}) => genericThing({
    members,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, '${member}'> & { ${text} }`,
    ...options,
  });
  const same = {
    onRest: 'onRest?: (item: T, rest: number[]) => void',
    onIndex: 'onIndex?: (item: T, index?: number) => void',
    holder: 'holder?: { row: T; note?: string }',
    twins: 'twins?: { k: T } | { k: T }',
  };
  for (const [member, text] of Object.entries(same)) assert.deepEqual(extract({ declarations: redeclared(member, text) }).props, ['holder', 'twins'], text);
  const cases = [
    // A rest parameter is no array parameter, and an optional one is no required one that admits undefined, whatever the types say.
    ['onRest', 'onRest?: (item: T, ...rest: number[]) => void'],
    ['onIndex', 'onIndex?: (item: T, index: number | undefined) => void'],
    ['holder', 'holder?: { row: T; note: string | undefined }'],
    // An intersection of the two halves of an object literal is another type, with the same properties.
    ['holder', 'holder?: { row: T } & { note?: string }'],
    // Two arms of OwnProps cannot both stand for one arm of the public type.
    ['twins', 'twins?: { k: T } | { k: T; extra: number }'],
  ];
  for (const [member, text] of cases) rejects(redeclared(member, text), new RegExp(`Thing\\.${member}: the exported Thing's props redeclare ${member}`, 'u'), {}, text);
  // A parameter whose constraint is a callback is no callback: a member that has the callback where the public type names the parameter is not it.
  const callable = (text) => genericThing({
    declarations: `${ROW}export type Fn = (x: Row) => void;\n`,
    own: '<A extends Row = Row, F extends Fn = Fn>',
    members: '  fn?: Fn | A;',
    props: '<A extends Row = Row, F extends Fn = Fn>',
    args: '<A, F>',
    signature: '<A extends Row = Row, F extends Fn = Fn>',
    call: '<A, F>',
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<A, F>, 'fn'> & { ${text} }`,
  });
  assert.deepEqual(extract({ declarations: callable('fn?: Fn | A') }).props, ['fn']);
  rejects(callable('fn?: F | A'), /Thing\.fn: the exported Thing's props redeclare fn/u);
});

test('an object literal is matched by the modifiers the checker computes, so a mapped copy cannot change a nested readonly or optional flag', () => {
  // A nested object that OwnProps writes plain, readonly, and with an optional property; the public type writes each again, through the
  // mapped types a source can reach for (the library's, and the two that remove a modifier) and through an interface that is generic.
  const declarations = `${ROW}export type Mutable<R> = { -readonly [K in keyof R]: R[K] };
export type Required2<R> = { [K in keyof R]-?: R[K] };
export interface Cell<V> { value: V }
export interface Box<V> { readonly value: V }
`;
  const members = '  holder?: { value: T };\n  locked?: { readonly value: T };\n  loose?: { value?: T };';
  const redeclared = (member, text) => genericThing({
    declarations,
    members,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, '${member}'> & { ${text} }`,
  });
  // The same modifiers, written another way, are the same object: a mapped copy that changes none, and a generic interface.
  for (const [member, text] of [
    ['holder', 'holder?: { value: T }'],
    ['holder', 'holder?: Mutable<{ value: T }>'],
    ['holder', "holder?: Pick<{ value: T; extra: string }, 'value'>"],
    ['holder', 'holder?: Cell<T>'],
    ['locked', 'locked?: { readonly value: T }'],
    ['locked', 'locked?: Readonly<{ value: T }>'],
    ['locked', "locked?: Pick<{ readonly value: T; extra: string }, 'value'>"],
    ['locked', 'locked?: Box<T>'],
    ['loose', 'loose?: { value?: T }'],
    ['loose', 'loose?: Partial<{ value: T }>'],
  ]) assert.deepEqual(extract({ declarations: redeclared(member, text) }).props, ['holder', 'locked', 'loose'], text);
  // A nested property that gains or loses readonly or its question mark through a mapped type, or whose declaration says so, is another
  // object: TypeScript refuses to assign one to the other, in one direction or the other, whatever the property types say.
  for (const [rule, member, text] of [
    ['readonly added by Readonly', 'holder', 'holder?: Readonly<{ value: T }>'],
    ['readonly added by a generic interface', 'holder', 'holder?: Box<T>'],
    ['readonly removed by a -readonly copy', 'locked', 'locked?: Mutable<{ readonly value: T }>'],
    ['readonly removed by a -readonly copy of the literal', 'locked', "locked?: { -readonly [K in 'value']: T }"],
    ['readonly removed by a generic interface', 'locked', 'locked?: Cell<T>'],
    ['optional added by Partial', 'holder', 'holder?: Partial<{ value: T }>'],
    ['optional removed by a -? copy', 'loose', 'loose?: Required2<{ value?: T }>'],
    ['optional removed by Required', 'loose', 'loose?: Required<{ value?: T }>'],
  ]) rejects(redeclared(member, text), new RegExp(`Thing\\.${member}: the exported Thing's props redeclare ${member}`, 'u'), {}, rule);
});

test('a callback is matched by how it is written: a method is compared bivariantly and a function type contravariantly', () => {
  // OwnProps writes a function property at the top and a method and a function property in nested objects (a method is in the grammar
  // nowhere else); strictFunctionTypes makes the method accept a narrower handler than the property does, so one cannot stand for the
  // other, in either direction, and the rule follows the signature through a mapped copy.
  const declarations = ROW;
  const members = '  walk: (item: T) => void;\n  holder?: { run(item: T): void };\n  field?: { walk: (item: T) => void };';
  const redeclared = (member, text) => genericThing({
    declarations,
    members,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, '${member}'> & { ${text} }`,
  });
  // Each spelling of the same kind is the member: a method for a method, a function type or a call signature for a function property.
  for (const [member, text] of [
    ['walk', 'walk: (item: T) => void'],
    ['walk', 'walk: { (item: T): void }'],
    ['holder', 'holder?: { run(item: T): void }'],
    ['holder', "holder?: Pick<{ run(item: T): void; extra: 1 }, 'run'>"],
    ['field', 'field?: { walk: (item: T) => void }'],
  ]) assert.deepEqual(extract({ declarations: redeclared(member, text) }).props, ['walk', 'holder', 'field'], text);
  for (const [rule, member, text] of [
    ['a function property written as a method', 'walk', 'walk(item: T): void'],
    ['a nested method written as a function property', 'holder', 'holder?: { run: (item: T) => void }'],
    ['a nested function property written as a method', 'field', 'field?: { walk(item: T): void }'],
    // A mapped copy keeps the declaration of the signature it copies: a method is still a method, a function property still one, and the
    // readonly flag of a copy is another matter.
    ['a nested function property behind a Pick', 'holder', "holder?: Pick<{ run: (item: T) => void; extra: 1 }, 'run'>"],
    ['a nested method behind a Readonly copy', 'holder', 'holder?: Readonly<{ run(item: T): void }>'],
  ]) rejects(redeclared(member, text), new RegExp(`Thing\\.${member}: the exported Thing's props redeclare ${member}`, 'u'), {}, rule);
});

test('an accessor is refused by name, whatever its types, because its write type is not shown', () => {
  // `{ value: T }` against a getter of T and a setter of a string is another object (the setter takes strings), and the checker's type of
  // the property is the getter's. The nested matcher serves the plain object literal and interface members the families write, so it
  // refuses an accessor, in an object literal or an interface, instead of comparing what it cannot see.
  const declarations = `${ROW}export interface Accessors<V> { get value(): V; set value(next: string) }
export interface Matching<V> { get value(): V; set value(next: V) }
export interface Getter<V> { get value(): V }
export interface Setter<V> { set value(next: V) }
export interface Plain<V> { value: V }
`;
  const members = '  holder?: { value: T };';
  const redeclared = (text) => genericThing({
    declarations,
    members,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, 'holder'> & { ${text} }`,
  });
  // The same declarations still match, an interface among them.
  for (const text of ['holder?: { value: T }', 'holder?: Plain<T>']) assert.deepEqual(extract({ declarations: redeclared(text) }).props, ['holder'], text);
  const refused = (rule, text) => rejects(redeclared(text), /Thing\.holder: the exported Thing's props redeclare holder[^]*an accessor is outside the grammar/u, {}, rule);
  refused('a setter of another type', 'holder?: Accessors<T>');
  refused('a setter of the same type', 'holder?: Matching<T>');
  refused('a getter alone', 'holder?: Getter<T>');
  refused('a setter alone', 'holder?: Setter<T>');
  refused('a getter and a setter written in an object literal', 'holder?: { get value(): T; set value(next: string) }');
  // OwnProps cannot write one: the grammar has no accessor member, so the other direction is refused before any comparison.
  rejects(genericThing({ members: '  holder?: { get value(): T };' }), /Thing\.holder/u, {}, 'an accessor in OwnProps');
});

test('an explicit undefined on an optional member is another type, as a consumer with exactOptionalPropertyTypes sees it', () => {
  // `value?: T` and `value?: T | undefined` are one type with the option off, and two with it on, where `{ value: undefined }` is
  // accepted by the second only. The extraction reads the declarations as that consumer does, so each is the other's mismatch.
  const members = '  loose?: { value?: T };\n  explicit?: { value?: T | undefined };\n  present?: { value: T | undefined };';
  const redeclared = (member, text) => genericThing({
    members,
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, '${member}'> & { ${text} }`,
  });
  const names = ['loose', 'explicit', 'present'];
  for (const [member, text] of [['loose', 'loose?: { value?: T }'], ['explicit', 'explicit?: { value?: T | undefined }'], ['present', 'present?: { value: T | undefined }']]) {
    assert.deepEqual(extract({ declarations: redeclared(member, text) }).props, names, text);
  }
  for (const [rule, member, text] of [
    ['an explicit undefined added', 'loose', 'loose?: { value?: T | undefined }'],
    ['an explicit undefined removed', 'explicit', 'explicit?: { value?: T }'],
    // With the explicit undefined in both, the two types are one and the question mark is the whole difference.
    ['the question mark removed', 'explicit', 'explicit?: { value: T | undefined }'],
    ['the question mark added', 'present', 'present?: { value?: T | undefined }'],
  ]) rejects(redeclared(member, text), new RegExp(`Thing\\.${member}: the exported Thing's props redeclare ${member}`, 'u'), {}, rule);
  // The same holds for a member at the top of OwnProps, which has no parameter in it.
  const top = (text) => genericThing({
    members: "  size?: 'sm' | 'md';",
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, 'size'> & { ${text} }`,
  });
  assert.deepEqual(extract({ declarations: top("size?: 'sm' | 'md'") }).props, ['size']);
  rejects(top("size?: 'sm' | 'md' | undefined"), /Thing\.size: the exported Thing's props redeclare size/u, {}, 'an explicit undefined on a top-level member');
});

test('a class instance is refused by name, protected members or not, and the interface with the same method is the object', () => {
  // A class may have protected or private members, which no object literal has and which make it nominal: `{ run(item: T): void }`
  // against `declare class Protected<T> { protected run(item: T): void }` is another type. Only plain object literals and interfaces
  // are nested shapes the matcher reads, so a class instance is refused whatever its members, instead of its members being filtered.
  const declarations = `${ROW}export declare class Protected<V> { protected run(item: V): void }
export declare class Private<V> { private run(item: V): void }
export declare class Public<V> { run(item: V): void }
export interface Plain<V> { run(item: V): void }
`;
  const redeclared = (text) => genericThing({
    declarations,
    members: '  plain?: { run(item: T): void };',
    body: () => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Omit<ThingOwnProps<T>, 'plain'> & { ${text} }`,
  });
  for (const text of ['plain?: { run(item: T): void }', 'plain?: Plain<T>']) assert.deepEqual(extract({ declarations: redeclared(text) }).props, ['plain'], text);
  const refused = (rule, text) => rejects(redeclared(text), /Thing\.plain: the exported Thing's props redeclare plain[^]*a class instance is outside the grammar/u, {}, rule);
  refused('a protected method', 'plain?: Protected<T>');
  refused('a private method', 'plain?: Private<T>');
  refused('a class with a public method only', 'plain?: Public<T>');
});

test('what an unconstrained, conditional, mapped, indexed, or callback-local parameter would add is outside the grammar', () => {
  const cases = [
    ['an unconstrained parameter used in a member', { own: '<T = unknown>', props: '<T = unknown>', signature: '<T = unknown>' }, /Thing\.items\[\] -> T: T has no constraint, so it would erase to unknown/u],
    ['a type argument on the parameter', { members: '  bad?: T<string>;' }, /Thing\.bad -> T: T is a type parameter and takes no type arguments/u],
    ['a conditional type over the parameter', { members: "  bad?: T extends string ? 'a' : 'b';" }, /Thing\.bad: a conditional type is not in the grammar/u],
    ['a mapped type over the parameter', { members: '  bad?: { [K in keyof T]: string };' }, /Thing\.bad: a mapped type is not in the grammar/u],
    ['an indexed access of the parameter', { members: "  bad?: T['id'];" }, /Thing\.bad: an indexed access type is not in the grammar/u],
    ['keyof the parameter', { members: '  bad?: keyof T;' }, /Thing\.bad: a type operator other than readonly T\[\] is not in the grammar/u],
    ['a generic callback of the parameter', { members: '  onBad?: <U extends T>(item: U) => void;' }, /Thing\.onBad: a generic function is not in the grammar/u],
    ['the parameter with a type argument', { declarations: `${ROW}export interface Box<V = Row> { value: V }\n`, members: '  bad?: Box<T>;' }, /Thing\.bad -> Box: Box is a Mux UI-owned type; it takes no type arguments/u],
    ['an intersection with the parameter', { members: '  bad?: T & { extra: string };' }, /Thing\.bad: an intersection type is not in the grammar/u],
    ['a parameter that is the host\'s argument, left unconstrained', { own: '<T = unknown>', members: '  bad?: Iterable<T>;', props: '<T = unknown>', signature: '<T = unknown>' }, /Thing\.bad -> Iterable<0> -> T: T has no constraint/u],
    // The constraint of a used parameter is read by the grammar like any type, host applications included.
    ['a constraint outside the grammar', { own: '<T extends Row | Promise<number> = Row>', props: '<T extends Row | Promise<number> = Row>', signature: '<T extends Row | Promise<number> = Row>' }, /Thing<T> -> Promise: Promise<number> is not an application on the host allowlist/u],
  ];
  for (const [rule, options, pattern] of cases) rejects(genericThing(options), pattern, {}, rule);
});

test('the exported callable of another member is checked for its type parameters like the root', () => {
  const declarations = (alsoSignature) => `${genericThing({})}export declare const Thing: ThingComponent & { Root: { ${alsoSignature}(props: ThingProps<T> & React.RefAttributes<HTMLDivElement>): React.ReactElement | null } };\n`
    .replace('export declare const Thing: ThingComponent;\n', '');
  assert.deepEqual(extract({ declarations: declarations('<T extends Row = Row>'), also: [{ member: 'Root' }] }).props, ['items']);
  rejects(declarations('<T extends SubRow = SubRow>'), /Thing<T>: type parameter 1 is T in ThingOwnProps and T in the exported Thing\.Root, and they differ in their constraint/u, { also: [{ member: 'Root' }] });
  rejects(declarations(''), /Thing: ThingOwnProps declares 1 type parameters and the exported Thing\.Root 0/u, { also: [{ member: 'Root' }] });
});

test('the shipped allowlist holds exactly the host types the committed derived APIs reach', () => {
  const reached = new Map();
  for (const file of readdirSync(resolve(packageRoot, 'api'))) {
    for (const name of hostTypes(JSON.parse(readFileSync(resolve(packageRoot, 'api', file), 'utf8')).api)) {
      reached.set(name, [...(reached.get(name) ?? []), file]);
    }
  }
  assert.deepEqual([...reached.keys()].sort(), HOST_ALLOWLIST.map(hostEntryKey).sort());
  // Each entry, and the components that need it.
  assert.deepEqual(reached.get('HTMLButtonElement'), ['button.json', 'icon-button.json', 'menu.json', 'select.json', 'toggle-button.json'], 'the activation event target');
  assert.deepEqual(reached.get('React.ReactNode'), ['activity.json', 'autocomplete.json', 'badge.json', 'banner.json', 'breadcrumbs.json', 'button.json', 'calendar.json', 'checkbox-group.json', 'color-area.json', 'color-field.json', 'color-mode-toggle.json', 'color-slider.json', 'color-swatch-picker.json', 'combo-box.json', 'date-field.json', 'date-picker.json', 'date-range-picker.json', 'dialog.json', 'disclosure.json', 'grid-list.json', 'input-tags.json', 'lightbox.json', 'list-box.json', 'markdown.json', 'menu.json', 'message.json', 'meter.json', 'multi-select.json', 'number-field.json', 'progress-bar.json', 'prompt-composer.json', 'radio-group.json', 'range-calendar.json', 'search-field.json', 'select-native.json', 'select.json', 'sidebar.json', 'slider.json', 'switch.json', 'tab-nav.json', 'table.json', 'tabs.json', 'tag-group.json', 'tag-select.json', 'text-editor.json', 'text-field.json', 'time-field.json', 'toast.json', 'token-field.json', 'tooltip.json', 'tree.json', 'virtualizer.json'], 'caller-supplied content, and the node an Exclude starts from');
  assert.deepEqual(reached.get('React.ReactElement'), ['dialog.json', 'popover.json', 'preview-trigger.json', 'tooltip.json', 'virtualizer.json'], 'the element a trigger prop takes, and the GridList a grid Virtualizer lays out');
  assert.deepEqual(reached.get(hostEntryKey(host('Exclude', host('React.ReactNode'), { kind: 'union', members: [keyword('null'), keyword('undefined'), keyword('boolean')] }))), ['autocomplete.json', 'calendar.json', 'checkbox-group.json', 'color-area.json', 'color-field.json', 'color-slider.json', 'combo-box.json', 'date-field.json', 'date-picker.json', 'date-range-picker.json', 'dialog.json', 'number-field.json', 'radio-group.json', 'range-calendar.json', 'search-field.json', 'select.json', 'slider.json', 'switch.json', 'tag-group.json', 'text-field.json', 'time-field.json', 'toast.json', 'token-field.json', 'tooltip.json'], 'content that renders something');
  assert.deepEqual(reached.get('HTMLAnchorElement'), ['link.json'], 'the activation event target of Link');
  assert.deepEqual(reached.get('NumberFormatOptions'), ['meter.json', 'number-field.json'], 'the formatOptions of Meter and NumberField, written Intl.NumberFormatOptions');
  assert.deepEqual(reached.get('File'), ['drop-zone.json', 'file-trigger.json', 'prompt-composer.json'], 'the files FileTrigger selects, the File a DropZone item reads, and the files a PromptComposer attach picker reports');
  // The input attributes TextField's and SearchField's inputProps take, as FieldInputProps omits them: the element, its attributes, and the Omit of those.
  assert.deepEqual(reached.get('HTMLInputElement'), ['search-field.json', 'sidebar.json', 'text-field.json'], 'the element whose attributes inputProps takes, and whose change Sidebar.Search reports');
  assert.deepEqual(reached.get(hostEntryKey(INPUT_ATTRIBUTES)), ['search-field.json', 'text-field.json'], 'the attributes of the inner input');
  assert.deepEqual(reached.get(hostEntryKey(OMITTED_INPUT_ATTRIBUTES)), ['search-field.json', 'text-field.json'], 'the inner input\'s attributes less the 23 the field owns');
  // Virtualizer's onScroll reads as the function of React's UIEventHandler<HTMLDivElement>: a scroll of the viewport, which is a div.
  assert.deepEqual(reached.get('HTMLDivElement'), ['virtualizer.json'], 'the element a scroll event reports');
  assert.deepEqual(reached.get(hostEntryKey(host('React.UIEvent', host('HTMLDivElement')))), ['virtualizer.json'], 'the scroll event of the Virtualizer viewport');
  // A Table row's values: the cell content by column id, which no other family takes.
  assert.deepEqual(reached.get(hostEntryKey(host('Record', keyword('string'), host('React.ReactNode')))), ['table.json'], 'the cell values of a Table row');
  // TagGroup's selected item ids: a mutable Set, which no other family takes.
  assert.deepEqual(reached.get(hostEntryKey(host('Set', keyword('string')))), ['tag-group.json'], 'the selected ids of a TagGroup');
  // PromptComposer's inputProps: the textarea's attributes, as its props omit the four the composer owns.
  const textareaAttributes = host('React.TextareaHTMLAttributes', host('HTMLTextAreaElement'));
  assert.deepEqual(reached.get('HTMLTextAreaElement'), ['prompt-composer.json'], 'the element whose attributes inputProps takes');
  assert.deepEqual(reached.get(hostEntryKey(textareaAttributes)), ['prompt-composer.json'], 'the attributes of the textarea');
  assert.deepEqual(reached.get(hostEntryKey(OMITTED_TEXTAREA_ATTRIBUTES)), ['prompt-composer.json'], 'the textarea\'s attributes less the four the composer owns');
  // Select's trigger: a button element with the attributes and ref a button takes, each application listed.
  const buttonAttributes = host('React.ButtonHTMLAttributes', host('HTMLButtonElement'));
  const buttonProps = host('React.DetailedHTMLProps', buttonAttributes, host('HTMLButtonElement'));
  assert.deepEqual(reached.get(hostEntryKey(buttonAttributes)), ['select.json'], 'the native attributes of the trigger');
  assert.deepEqual(reached.get(hostEntryKey(buttonProps)), ['select.json'], 'the attributes and ref of the trigger');
  assert.deepEqual(reached.get(hostEntryKey(host('React.ReactElement', buttonProps, { kind: 'literal', value: 'button' }))), ['select.json'], 'the trigger element');
  // DropZone's drop items: a file item reads a File or its text, a text item lists its formats, a directory its entries.
  const dropItems = [
    [host('Promise', host('File')), 'a file item\'s read'],
    [host('Promise', keyword('string')), 'a file or text item\'s text'],
    [host('ReadonlySet', keyword('string')), 'the formats a text item lists'],
    [host('AsyncIterable', { kind: 'reference', name: 'MuxUIDropItem' }), 'a directory item\'s entries'],
  ];
  for (const [entry, reason] of dropItems) assert.deepEqual(reached.get(hostEntryKey(entry)), ['drop-zone.json'], reason);
  // TextEditor's selection request: the signal that cancels an action, and the promise a handler returns.
  assert.deepEqual(reached.get('AbortSignal'), ['text-editor.json'], 'the signal of a selection request');
  assert.deepEqual(reached.get(hostEntryKey(host('Promise', { kind: 'unknown' }))), ['text-editor.json'], 'the result of a selection request handler');
  // Sidebar.Search's onChange reads as the function of the input's change event, and a nav item or button takes an icon component for a class name.
  assert.deepEqual(reached.get(hostEntryKey(host('React.ChangeEvent', host('HTMLInputElement')))), ['sidebar.json'], 'the change event of the Sidebar.Search input');
  assert.deepEqual(reached.get(hostEntryKey(host('React.ComponentType', { kind: 'reference', name: 'SidebarIconProps' }))), ['sidebar.json'], 'the icon of a Sidebar nav item or button');
  // The target of a supplemental part's activation, which SupplementalActivation types as any event target.
  assert.deepEqual(reached.get('EventTarget'), ['alert-dialog.json', 'card.json', 'command-palette.json'], 'the target of an AlertDialog, Card.Button or CommandPalette Trigger or Close activation');
  // The keys and items of MultiSelect and TagSelect: an item's id, the Set a selection is, and the items MultiSelect lists, recorded at the item type's constraint.
  assert.deepEqual(reached.get('React.Key'), ['multi-select.json', 'tag-select.json'], 'the id of an item');
  assert.deepEqual(reached.get(hostEntryKey(host('Set', host('React.Key')))), ['multi-select.json', 'tag-select.json'], 'the selected keys');
  assert.deepEqual(reached.get(hostEntryKey(host('Iterable', { kind: 'reference', name: 'MultiSelectItem' }))), ['multi-select.json'], 'the items of a MultiSelect');
});

const omitInputAttributes = (names, element = 'HTMLInputElement') => `Omit<React.InputHTMLAttributes<${element}>, ${names.map((name) => `'${name}'`).join(' | ')}>`;

test('inputProps admits the exact Omit of the input\'s attributes and nothing near it', () => {
  // The exact Omit extracts, and so does the bare attributes application: it is an entry in its own right, because every argument must be listed.
  const exact = extract({ declarations: ownProps(`  inputProps?: ${omitInputAttributes(OWNED_INPUT_PROPS)};\n  attributes?: React.InputHTMLAttributes<HTMLInputElement>;`) });
  assert.deepEqual(exact.propDetails.inputProps.type, OMITTED_INPUT_ATTRIBUTES);
  assert.deepEqual(exact.propDetails.attributes.type, INPUT_ATTRIBUTES);
  // A narrower omission, one member missing, another order, another element, and other utility types are other types.
  const near = [
    ['a narrower omission', omitInputAttributes(['children']), /Thing\.bad -> Omit: Omit<React\.InputHTMLAttributes<HTMLInputElement>, "children"> is not an application on the host allowlist/u],
    ['one member missing', omitInputAttributes(OWNED_INPUT_PROPS.slice(0, -1)), /Thing\.bad -> Omit: Omit<.*"aria-disabled"> is not an application on the host allowlist/u],
    ['the same members reversed', omitInputAttributes([...OWNED_INPUT_PROPS].reverse()), /Thing\.bad -> Omit: Omit<.*"children"> is not an application on the host allowlist/u],
    ['another element', omitInputAttributes(OWNED_INPUT_PROPS, 'HTMLSelectElement'), /Thing\.bad -> Omit<0> -> React\.InputHTMLAttributes<0> -> HTMLSelectElement: HTMLSelectElement is outside @muxui\/react and not in the host allowlist/u],
    ['the textarea\'s element', omitInputAttributes(OWNED_INPUT_PROPS, 'HTMLTextAreaElement'), /Thing\.bad -> Omit<0> -> React\.InputHTMLAttributes: React\.InputHTMLAttributes<HTMLTextAreaElement> is not an application on the host allowlist/u],
    ['a Pick', 'Pick<React.InputHTMLAttributes<HTMLInputElement>, \'placeholder\'>', /Thing\.bad -> Pick: Pick<React\.InputHTMLAttributes<HTMLInputElement>, "placeholder"> is not an application on the host allowlist/u],
    ['a Partial of the Omit', `Partial<${omitInputAttributes(OWNED_INPUT_PROPS)}>`, /Thing\.bad -> Partial: Partial<Omit<.*>> is not an application on the host allowlist/u],
  ];
  for (const [reason, type, pattern] of near) {
    assert.throws(() => extract({ declarations: ownProps(`  bad?: ${type};`) }), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, pattern, reason);
      return true;
    }, reason);
  }
});

test('a trigger prop admits the exact button element Select takes and nothing near it', () => {
  const buttonElement = "React.ReactElement<React.DetailedHTMLProps<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>, 'button'>";
  const exact = extract({ declarations: ownProps(`  trigger?: ${buttonElement};`) });
  const attributes = host('React.ButtonHTMLAttributes', host('HTMLButtonElement'));
  assert.deepEqual(exact.propDetails.trigger.type, host('React.ReactElement', host('React.DetailedHTMLProps', attributes, host('HTMLButtonElement')), { kind: 'literal', value: 'button' }));
  // The intersection main spelled is outside the grammar, and another tag, element, or wrapper is another type.
  const near = [
    ['the intersection of attributes and ref', "React.ReactElement<React.ButtonHTMLAttributes<HTMLButtonElement> & React.RefAttributes<HTMLButtonElement>, 'button'>", /Thing\.bad -> React\.ReactElement<0>: an intersection type is not in the grammar/u],
    ['no tag', 'React.ReactElement<React.DetailedHTMLProps<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>>', /Thing\.bad -> React\.ReactElement: React\.ReactElement<React\.DetailedHTMLProps<React\.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>> is not an application on the host allowlist/u],
    ['another tag', "React.ReactElement<React.DetailedHTMLProps<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>, 'a'>", /Thing\.bad -> React\.ReactElement: React\.ReactElement<.*"a"> is not an application on the host allowlist/u],
    ['another element', "React.ReactElement<React.DetailedHTMLProps<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLAnchorElement>, 'button'>", /Thing\.bad -> React\.ReactElement<0> -> React\.DetailedHTMLProps: React\.DetailedHTMLProps<React\.ButtonHTMLAttributes<HTMLButtonElement>, HTMLAnchorElement> is not an application on the host allowlist/u],
    ['other attributes', "React.ReactElement<React.DetailedHTMLProps<React.HTMLAttributes<HTMLButtonElement>, HTMLButtonElement>, 'button'>", /Thing\.bad -> React\.ReactElement<0> -> React\.DetailedHTMLProps<0> -> React\.HTMLAttributes: React\.HTMLAttributes<HTMLButtonElement> is not an application on the host allowlist/u],
    ['the attributes alone', 'React.DetailedHTMLProps<React.HTMLAttributes<HTMLButtonElement>, HTMLButtonElement>', /Thing\.bad -> React\.DetailedHTMLProps<0> -> React\.HTMLAttributes: React\.HTMLAttributes<HTMLButtonElement> is not an application on the host allowlist/u],
  ];
  for (const [reason, type, pattern] of near) {
    assert.throws(() => extract({ declarations: ownProps(`  bad?: ${type};`) }), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, pattern, reason);
      return true;
    }, reason);
  }
});

test('inputProps admits the exact Omit of the textarea\'s attributes PromptComposer declares and nothing near it', () => {
  const omitTextarea = (names, element = 'HTMLTextAreaElement') => `Omit<React.TextareaHTMLAttributes<${element}>, ${names.map((name) => `'${name}'`).join(' | ')}>`;
  const exact = extract({ declarations: ownProps(`  inputProps?: ${omitTextarea(OWNED_TEXTAREA_PROPS)};\n  attributes?: React.TextareaHTMLAttributes<HTMLTextAreaElement>;`) });
  assert.deepEqual(exact.propDetails.inputProps.type, OMITTED_TEXTAREA_ATTRIBUTES);
  assert.deepEqual(exact.propDetails.attributes.type, host('React.TextareaHTMLAttributes', host('HTMLTextAreaElement')));
  const near = [
    ['a narrower omission', omitTextarea(['value']), /Thing\.bad -> Omit: Omit<React\.TextareaHTMLAttributes<HTMLTextAreaElement>, "value"> is not an application on the host allowlist/u],
    ['one member missing', omitTextarea(OWNED_TEXTAREA_PROPS.slice(0, -1)), /Thing\.bad -> Omit: Omit<.*"children"> is not an application on the host allowlist/u],
    ['one member more', omitTextarea([...OWNED_TEXTAREA_PROPS, 'rows']), /Thing\.bad -> Omit: Omit<.*"rows"> is not an application on the host allowlist/u],
    ['the same members reversed', omitTextarea([...OWNED_TEXTAREA_PROPS].reverse()), /Thing\.bad -> Omit: Omit<.*"value"> is not an application on the host allowlist/u],
    ['another element', omitTextarea(OWNED_TEXTAREA_PROPS, 'HTMLInputElement'), /Thing\.bad -> Omit<0> -> React\.TextareaHTMLAttributes: React\.TextareaHTMLAttributes<HTMLInputElement> is not an application on the host allowlist/u],
    ['the input\'s omission', omitInputAttributes(OWNED_TEXTAREA_PROPS), /Thing\.bad -> Omit: Omit<React\.InputHTMLAttributes<HTMLInputElement>, "value" \| "defaultValue" \| "children" \| "dangerouslySetInnerHTML"> is not an application on the host allowlist/u],
  ];
  for (const [reason, type, pattern] of near) {
    assert.throws(() => extract({ declarations: ownProps(`  bad?: ${type};`) }), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, pattern, reason);
      return true;
    }, reason);
  }
});

test('the input props the runtime strips are the ones FieldInputProps omits and the allowlist admits', () => {
  // fields.ts strips them from inputProps at run time (less ref, which is not an input attribute), FieldInputProps omits
  // them in its declaration, and the allowlist admits exactly that Omit; the grammar cannot read an Omit's keys,
  // so this ties the three.
  const source = readFileSync(resolve(packageRoot, 'src/fields.ts'), 'utf8');
  const stripped = [...(/const FIELD_INPUT_PROTECTED_PROPS = new Set<string>\(\[([^\]]*)\]\)/u.exec(source)?.[1] ?? '').matchAll(/'([^']+)'/gu)].map(([, name]) => name);
  assert.equal(stripped[0], 'ref');
  assert.deepEqual(stripped.slice(1), OWNED_INPUT_PROPS);
  const entry = HOST_ALLOWLIST.find((candidate) => typeof candidate === 'object' && candidate.name === 'Omit' && hostEntryKey(candidate.typeArguments[0]) === hostEntryKey(INPUT_ATTRIBUTES));
  assert.deepEqual(entry.typeArguments[1].members.map(({ value }) => value), OWNED_INPUT_PROPS);
  for (const slug of ['text-field', 'search-field']) {
    const { api } = JSON.parse(readFileSync(resolve(packageRoot, 'api', `${slug}.json`), 'utf8'));
    assert.deepEqual(api.types.FieldInputProps.type, OMITTED_INPUT_ATTRIBUTES, `${slug} inputProps`);
  }
});

test('defaults come from the executable source: literals and top-level constants the component reads', () => {
  const declarations = ownProps(`  variant?: 'primary' | 'neutral';
  size?: 'sm' | 'md';
  count?: number;
  tags?: readonly string[];
  pending?: boolean;
  onActivate?: () => void;`);
  const source = (variantDefault = "'primary'", before = '') => `import { forwardRef } from 'react';
${before}const DEFAULT_SIZE = 'md' as const;
const THING_DEFAULTS = Object.freeze({ count: -2, tags: Object.freeze(['a', 'b']) });
export const Thing = forwardRef(function Thing({
  variant = ${variantDefault},
  size = DEFAULT_SIZE,
  count = THING_DEFAULTS.count,
  tags = THING_DEFAULTS.tags,
  pending,
  onActivate,
  type = 'button',
  ...props
}: Record<string, unknown>) {
  return [variant, size, count, tags, pending, onActivate, type, props];
});
`;
  const api = extract({ declarations, source: source() });
  // Ordered as the props are declared; no default for pending, which the component does not set; the host type default is ignored.
  assert.deepEqual(api.defaults, { variant: 'primary', size: 'md', count: -2, tags: ['a', 'b'] });
  const cases = [
    // Calls, and names that are not top-level consts of this source, can change at run time.
    ['pickVariant()', '', /Thing\.variant: a default must be a literal or a reference to a static constant/u],
    ['UNDECLARED', '', /Thing\.variant: UNDECLARED is not a top-level const in the component's source/u],
    ['size', '', /Thing\.variant: size is not a top-level const/u],
    ['LET_VARIANT', "let LET_VARIANT = 'primary';\n", /Thing\.variant: LET_VARIANT is not a top-level const/u],
    // An object constant counts only frozen, with frozen nested literals.
    ['DEFAULTS.variant', "const DEFAULTS = { variant: 'primary' };\nDEFAULTS.variant = 'neutral';\n", /Thing\.variant -> DEFAULTS: an object constant a default reads must be Object\.freeze/u],
    ['DEFAULTS.variant', "const DEFAULTS = Object.freeze({ variant: 'primary', tags: ['a'] });\n", /Thing\.variant -> DEFAULTS: an object constant a default reads must be Object\.freeze/u],
    ['DEFAULTS.variant', "const Object = { freeze: <T,>(value: T) => value };\nconst DEFAULTS = Object.freeze({ variant: 'primary' });\n", /Thing\.variant -> DEFAULTS: an object constant a default reads must be Object\.freeze/u],
    ['VARIANTS[0]', "const VARIANTS = Object.freeze(['primary']);\n", /Thing\.variant: a default must be a literal or a reference to a static constant/u],
  ];
  for (const [variantDefault, before, pattern] of cases) rejects(declarations, pattern, { source: source(variantDefault, before) });
  assert.deepEqual(extract({ declarations, source: source('DEFAULTS.nested.variant', "const DEFAULTS = Object.freeze({ nested: Object.freeze({ variant: 'neutral' }) });\n") }).defaults.variant, 'neutral');
  rejects(declarations, /Thing: the source exports no component function/u, { source: 'export const Other = () => null;\n' });
  // A default executed outside the parameter would vanish, so the parameter must destructure every Mux UI-owned prop.
  rejects(declarations, /Thing: the props parameter must be an object pattern/u, {
    source: "const DEFAULTS = Object.freeze({ variant: 'primary' });\nexport function Thing(props: Record<string, unknown>) { const { variant = DEFAULTS.variant } = props; return variant; }\n",
  });
  // A rest-marked first parameter destructures the arguments array: its names are dummy bindings and its defaults are never the props'.
  // The first source defaults variant to primary in the pattern and neutral in the body, which the dummy default used to hide; the second agrees with itself.
  const restSource = (patternDefault, bodyDefault) => `export function Thing(...{ variant = '${patternDefault}', size = 'md', count = -2, tags = ['a', 'b'], pending, onActivate, ...args }: [Record<string, unknown>]) { return [variant, args[0].variant ?? '${bodyDefault}', size, count, tags, pending, onActivate]; }\n`;
  for (const source of [restSource('primary', 'neutral'), restSource('primary', 'primary')]) {
    rejects(declarations, /Thing: the props parameter must not be a rest parameter: a rest pattern destructures the arguments array, so its names and defaults are not the props'/u, { source });
  }
  rejects(declarations, /Thing\.variant: the props parameter must destructure each Mux UI-owned prop/u, {
    source: "export function Thing({ size, count, tags, pending, onActivate, ...props }: Record<string, unknown>) { const variant = props.variant ?? 'primary'; return [size, count, tags, pending, onActivate, variant]; }\n",
  });
  rejects(declarations, /Thing\.onActivate: an on<Event> prop has no default/u, {
    source: "export function Thing({ variant, size, count, tags, pending, onActivate = () => {} }: Record<string, unknown>) { return [variant, size, count, tags, pending, onActivate]; }\n",
  });
});

test('defaults are read only through React\'s forwardRef and memo, from their first argument', () => {
  const declarations = ownProps("  size?: 'sm' | 'md';");
  const imports = "import React, { forwardRef, memo } from 'react';\n";
  // The component renders with size 'sm'; the comparator is memo's second argument and defaults 'md'.
  const actual = "function ActualRoot({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; }\n";
  const comparator = "({ size = 'md' }: Record<string, unknown>) => size === 'md'";
  const read = (exported, before = '', head = imports) => extract({ declarations, source: `${head}${before}export const Thing = ${exported};\n` }).defaults;
  const cases = [
    [`React.memo(ActualRoot, ${comparator})`, actual],
    [`memo(ActualRoot, ${comparator})`, actual],
    // A wrapped wrapper, an arrow, a type argument, and parentheses or `as` around any of them.
    ["memo(forwardRef(function ActualRoot({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; }))", ''],
    ["React.memo<unknown>(({ size = 'sm' }: Record<string, unknown>) => size)", ''],
    ["(memo(ActualRoot) as unknown)", actual],
    // A top-level const bound to a wrapper resolves to that wrapper's function.
    ['memo(Inner, Object.is)', `const Inner = forwardRef(function Inner({ size = 'sm' }: Record<string, unknown>) { return size; });\n`],
  ];
  for (const [exported, before] of cases) assert.deepEqual(read(exported, before), { size: 'sm' }, exported);
  assert.deepEqual(read('React.memo(ActualRoot, Object.is)', actual, "import * as React from 'react';\n"), { size: 'sm' }, 'a namespace import');
  assert.deepEqual(read('keep(ActualRoot)', actual, "import { memo as keep } from 'react';\n"), { size: 'sm' }, 'a renamed import');

  // Any other callee, or a first argument the extraction cannot follow, fails rather than reading another argument.
  const wrap = 'const wrap = (render: unknown, ...rest: unknown[]) => render;\n';
  const rejections = [
    ['wrap(ActualRoot)', wrap + actual, imports, /Thing: wrap is not React's forwardRef or memo/u],
    [`wrap(${comparator})`, wrap, imports, /Thing: wrap is not React's forwardRef or memo/u],
    ["forwardRef(function Thing({ size = 'sm' }: Record<string, unknown>) { return size; })", 'function forwardRef(render: unknown) { return render; }\n', '', /Thing: forwardRef is not React's forwardRef or memo/u],
    ["React.memo(function Thing({ size = 'sm' }: Record<string, unknown>) { return size; })", 'const React = { memo: (render: unknown) => render };\n', '', /Thing: React\.memo is not React's forwardRef or memo/u],
    ['memo(LetRoot, Object.is)', `let LetRoot = function LetRoot({ size = 'sm' }: Record<string, unknown>) { return size; };\n`, imports, /Thing: LetRoot is not a top-level function declaration or const in the component's source/u],
    ['memo(Alias)', `${actual}const Alias = ActualRoot;\n`, imports, /Thing: Alias must be a function, forwardRef, or memo call/u],
    ['memo(UNDECLARED)', '', imports, /Thing: UNDECLARED is not a top-level function declaration or const/u],
    ['memo()', '', imports, /Thing: memo\(\) has no component function/u],
    ['memo(Thing)', '', imports, /Thing: Thing wraps itself/u],
    ['memo(...rest)', 'declare const rest: [() => null];\n', imports, /Thing: the first argument of memo must be/u],
    [`memo(5, ${comparator})`, '', imports, /Thing: the first argument of memo must be/u],
  ];
  for (const [exported, before, head, pattern] of rejections) {
    assert.throws(() => read(exported, before, head), (error) => error instanceof ApiExtractionError && pattern.test(error.message), exported);
  }
});

test('an export that is one name reads defaults from the component that name stands for', () => {
  const declarations = ownProps("  size?: 'sm' | 'md';");
  const imports = "import { forwardRef } from 'react';\n";
  const fn = "function Root({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; }\n";
  const wrapped = `${imports}const Root = forwardRef(function Root({ size = 'sm', ...props }: Record<string, unknown>) { return [size, props]; });\n`;
  const read = (source) => extract({ declarations, source }).defaults;
  // A function declaration or a forwardRef const, exported as itself, typed, or through a cast (the typed-export idiom of a family whose
  // exported type is wider than the function it renders with).
  for (const source of [
    `${fn}export const Thing = Root;\n`,
    `${fn}export const Thing: typeof Root = (Root) as unknown as typeof Root;\n`,
    `${wrapped}export const Thing = Root;\n`,
    `${wrapped}export const Thing: typeof Root = Root as unknown as typeof Root;\n`,
    // A literal displayName assignment is the one write a component is read through.
    `${wrapped}Root.displayName = 'Thing';\nexport const Thing = Root;\n`,
  ]) assert.deepEqual(read(source), { size: 'sm' }, source);
  // The name is read as any named component is: a top-level function or const of this source that is one, and nothing it could be
  // swapped for.
  const rejections = [
    ['Missing', '', /Thing: Missing is not a top-level function declaration or const in the component's source/u],
    ['Root', "let Root = function Root({ size = 'sm' }: Record<string, unknown>) { return size; };\n", /Thing: Root is not a top-level function declaration or const in the component's source/u],
    ['Root', "import { Root } from './other';\n", /Thing: Root is not a top-level function declaration or const in the component's source/u],
    ['Alias', `${fn}const Alias = Root;\n`, /Thing: Alias must be a function, forwardRef, or memo call/u],
    ['Root', "const Root = { size: 'sm' };\n", /Thing: Root must be a function, forwardRef, or memo call/u],
    ['Root', `${wrapped}Root.render = () => null;\n`, /Thing: the source writes to Root, which the component's defaults are read through, beyond a literal displayName assignment/u],
    // What the function does with a prop outside its parameter is refused as for any component.
    ['Root', "function Root({ size = 'sm' }: Record<string, unknown>) { size ??= 'md'; return size; }\n", /Thing\.size: the component assigns to size outside its props parameter/u],
    ['Root', "function Root(props: Record<string, unknown>) { const { size = 'sm' } = props; return size; }\n", /Thing: the props parameter must be an object pattern/u],
  ];
  for (const [exported, before, pattern] of rejections) rejects(declarations, pattern, { source: `${before}export const Thing = ${exported};\n` });
});

test('a default the component executes outside its props parameter fails extraction', () => {
  const declarations = ownProps("  size?: 'sm' | 'md';\n  count?: number;\n  onActivate?: () => void;");
  const source = (body) => `declare function chooseSize(): 'sm' | 'md';
export function Thing({ size, count, onActivate }: { size?: 'sm' | 'md'; count?: number; onActivate?: () => void }) {
  ${body}
  return [size, count];
}
`;
  const cases = [
    ['size ??= chooseSize();', /Thing\.size: the component assigns to size outside its props parameter/u],
    ["size ??= 'md';", /Thing\.size: the component assigns to size/u],
    ["const chosen = size || 'md'; void chosen;", /Thing\.size: size \|\| \.\.\. falls back to a value the component executes/u],
    ["const chosen = (size) ?? 'md'; void chosen;", /Thing\.size: size \?\? \.\.\. falls back/u],
    ["size = 'md';", /Thing\.size: the component assigns to size/u],
    ['count++;', /Thing\.count: the component assigns to count/u],
    ['--count;', /Thing\.count: the component assigns to count/u],
    ['count += 1;', /Thing\.count: the component assigns to count/u],
    ["size &&= 'sm';", /Thing\.size: the component assigns to size/u],
    ["({ size } = { size: 'md' });", /Thing\.size: the component assigns to size/u],
    ['[count = 1] = [];', /Thing\.count: the component assigns to count/u],
    ["const later = () => { size = 'md'; }; later();", /Thing\.size: the component assigns to size/u],
    ["for (size of ['sm' as const]) void size;", /Thing\.size: the component assigns to size/u],
  ];
  for (const [body, pattern] of cases) rejects(declarations, pattern, { source: source(body) });
  // An event may be called optionally or given a fallback, a shadowing local is not the prop, and the prop may be a fallback's right side.
  const allowed = extract({
    declarations,
    source: source("onActivate?.();\n  const handler = onActivate || (() => {}); handler();\n  { let size = 'sm'; size ??= 'md'; void size; }\n  const label = undefined ?? size; void label;"),
  });
  assert.deepEqual(allowed.defaults, {});
});

test('a fallback on a prop with a parameter default passes only where that default keeps it from applying', () => {
  const declarations = ownProps(`  size?: 'sm' | 'md';
  count?: number;
  flag?: boolean;
  note?: string | null;
  items?: readonly string[];
  expanded?: boolean;
  onActivate?: () => void;`);
  const source = (body) => `declare const local: boolean;
declare const hasError: boolean;
declare const host: { 'aria-busy'?: boolean };
export function Thing({ size = 'md', count = 0, flag = false, note = null, items = [], expanded, onActivate }: Record<string, any>) {
  ${body}
  return [size, count, flag, note, items, expanded, onActivate];
}
`;
  const defaults = { size: 'md', count: 0, flag: false, note: null, items: [] };
  // ?? passes over a non-nullish default and || over a truthy one, so an omitted prop keeps its default.
  for (const body of ["size ?? 'sm'", "size || 'sm'", 'items ?? []', 'items || []', 'count ?? 1', 'flag ?? true']) {
    assert.deepEqual(extract({ declarations, source: source(`void (${body});`) }).defaults, defaults, body);
  }
  // The forms the moved families use: the prop on a fallback's right (SelectNative's invalid), a
  // conditional over a false default (Message, DataDiff, Button), and a controlled prop without a
  // default that falls back to local state (Message, Activity, DataDiff).
  for (const body of ['hasError || flag', 'flag ? true : undefined', "flag ? true : host['aria-busy']", 'flag ? true : count > 0', 'expanded == null ? local : expanded']) {
    assert.deepEqual(extract({ declarations, source: source(`void (${body});`) }).defaults, defaults, body);
  }
  // Otherwise the fallback replaces the default the block would state: false || true runs true.
  const cases = [
    ['flag || true', /Thing\.flag: flag \|\| \.\.\. replaces its parameter default false with a value the component executes/u],
    ['flag || hasError', /Thing\.flag: flag \|\| \.\.\. replaces its parameter default false/u],
    ['count || 1', /Thing\.count: count \|\| \.\.\. replaces its parameter default 0/u],
    ["note ?? 'actual'", /Thing\.note: note \?\? \.\.\. replaces its parameter default null/u],
    ["note || 'actual'", /Thing\.note: note \|\| \.\.\. replaces its parameter default null/u],
    ['expanded ?? local', /Thing\.expanded: expanded \?\? \.\.\. falls back to a value the component executes/u],
  ];
  for (const [body, pattern] of cases) rejects(declarations, pattern, { source: source(`void (${body});`) });
  // A defaulted prop is still assigned to only in its parameter.
  rejects(declarations, /Thing\.size: the component assigns to size/u, { source: source("size ||= 'sm';") });
});
