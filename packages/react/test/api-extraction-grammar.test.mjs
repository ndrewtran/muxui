// The API extraction (Decision 0031), one group of its tests: the closed grammar, the host allowlist, and React's event handler aliases.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiExtractionError } from '../api-extraction/extract.mjs';
import { header, ownProps, extract, rejects, event, host, keyword, handlerFunction, CHANGE_ALLOWLIST, changeEvent } from './support/api-extraction-fixtures.mjs';

test('the grammar reads literals, unions in source order, arrays, callbacks, objects, and named types', () => {
  const api = extract({
    declarations: ownProps(`  /** The visual recipe. */
  variant?: 'primary' | 'neutral';
  size?: 'md' | 'sm' | 'lg';
  label: string;
  count?: number;
  level?: 1 | -2;
  flag?: boolean;
  tags?: readonly string[];
  ids?: number[];
  note?: string | null;
  meta?: { readonly id: string; hint?: string };
  onActivate?: (event: ThingEvent) => void;
  onValueChange?: (value: string, previous?: string) => void;`, event),
  });
  assert.deepEqual(api, {
    props: ['variant', 'size', 'label', 'count', 'level', 'flag', 'tags', 'ids', 'note', 'meta'],
    events: ['activate', 'valueChange'],
    propDetails: {
      variant: {
        type: { kind: 'union', members: [{ kind: 'literal', value: 'primary' }, { kind: 'literal', value: 'neutral' }] },
        required: false,
        enum: ['primary', 'neutral'],
        description: 'The visual recipe.',
      },
      // Source order, not the checker's type-id order.
      size: {
        type: { kind: 'union', members: [{ kind: 'literal', value: 'md' }, { kind: 'literal', value: 'sm' }, { kind: 'literal', value: 'lg' }] },
        required: false,
        enum: ['md', 'sm', 'lg'],
      },
      label: { type: { kind: 'string' }, required: true },
      count: { type: { kind: 'number' }, required: false },
      level: { type: { kind: 'union', members: [{ kind: 'literal', value: 1 }, { kind: 'literal', value: -2 }] }, required: false, enum: [1, -2] },
      flag: { type: { kind: 'boolean' }, required: false },
      tags: { type: { kind: 'array', element: { kind: 'string' }, readonly: true }, required: false },
      ids: { type: { kind: 'array', element: { kind: 'number' }, readonly: false }, required: false },
      note: { type: { kind: 'union', members: [{ kind: 'string' }, { kind: 'null' }] }, required: false },
      meta: {
        type: {
          kind: 'object',
          members: [
            { name: 'id', type: { kind: 'string' }, required: true, readonly: true },
            { name: 'hint', type: { kind: 'string' }, required: false, readonly: false },
          ],
        },
        required: false,
      },
    },
    eventDetails: {
      activate: {
        prop: 'onActivate',
        type: { kind: 'function', parameters: [{ name: 'event', type: { kind: 'reference', name: 'ThingEvent' }, required: true }], returns: { kind: 'void' } },
        required: false,
      },
      valueChange: {
        prop: 'onValueChange',
        type: {
          kind: 'function',
          parameters: [{ name: 'value', type: { kind: 'string' }, required: true }, { name: 'previous', type: { kind: 'string' }, required: false }],
          returns: { kind: 'void' },
        },
        required: false,
      },
    },
    types: {
      ThingEvent: {
        type: {
          kind: 'object',
          members: [
            { name: 'type', type: { kind: 'literal', value: 'activate' }, required: true, readonly: true },
            { name: 'pointer', type: { kind: 'reference', name: 'ThingPointer' }, required: true, readonly: true },
            { name: 'target', type: { kind: 'host', name: 'HTMLButtonElement' }, required: true, readonly: true },
          ],
        },
        description: 'What an activation reports.',
      },
      ThingPointer: {
        type: { kind: 'union', members: [{ kind: 'literal', value: 'mouse' }, { kind: 'literal', value: 'pen' }, { kind: 'undefined' }] },
      },
    },
  });
  // Only ThingOwnProps is read: the host passthrough in ThingProps (children and the HTML attributes) is not.
  assert.equal(api.props.includes('children') || api.props.includes('onClick'), false);
});

test('a named type is recorded by its full definition, so a change inside it changes the block', () => {
  const before = extract({ declarations: ownProps('  onActivate?: (event: ThingEvent) => void;', event) });
  const after = extract({ declarations: ownProps('  onActivate?: (event: ThingEvent) => void;', event.replace("'mouse' | 'pen'", "'mouse' | 'touch'")) });
  assert.deepEqual(after.eventDetails, before.eventDetails, 'the prop still names the same type');
  assert.notDeepEqual(after.types, before.types);
  assert.deepEqual(after.types.ThingPointer.type.members.map(({ value }) => value), ['mouse', 'touch', undefined]);
});

test('every construct outside the grammar fails with the component, prop, and reference chain', () => {
  const cases = [
    ['  bad?: any;', '', /Thing\.bad: any is not in the grammar/u],
    ['  bad?: unknown;', '', /Thing\.bad: unknown is not in the grammar/u],
    // An application of a host generic is read only when it is an exact allowlist entry.
    ['  bad?: Array<string>;', '', /Thing\.bad -> Array: Array<string> is not an application on the host allowlist/u],
    ['  onBad?: <T>(value: T) => void;', '', /Thing\.onBad: a generic function is not in the grammar/u],
    ['  bad?: Box;', 'export type Box<T = string> = { value: T };\n', /Thing\.bad -> Box: Box is generic/u],
    ["  bad?: string extends number ? 'a' : 'b';", '', /Thing\.bad: a conditional type is not in the grammar/u],
    ["  bad?: { [K in 'a' | 'b']: string };", '', /Thing\.bad: a mapped type is not in the grammar/u],
    ["  bad?: ThingEvent['type'];", event, /Thing\.bad: an indexed access type is not in the grammar/u],
    ['  bad?: `size-${boolean}`;', '', /Thing\.bad: a template literal type with a boolean placeholder is not in the grammar/u],
    ['  bad?: typeof value;', 'export declare const value: string;\n', /Thing\.bad: a typeof type is not in the grammar/u],
    ['  bad?: Mode;', 'export declare enum Mode { A = 0, B = 1 }\n', /Thing\.bad -> Mode: Mode is an enum/u],
    ['  bad?: { id: string } & { name: string };', '', /Thing\.bad: an intersection type is not in the grammar/u],
    ['  bad?: readonly [string, number];', '', /Thing\.bad: a type operator other than readonly T\[\] is not in the grammar/u],
    ['  bad?: { read?(): string };', '', /Thing\.bad\.read: an optional method is not in the grammar/u],
    ['  bad?: keyof ThingEvent;', event, /Thing\.bad: a type operator other than readonly T\[\] is not in the grammar/u],
    ['  bad?: React.CSSProperties;', '', /Thing\.bad -> React\.CSSProperties: React\.CSSProperties is outside @muxui\/react and not in the host allowlist/u],
    // A dependency reached through a Mux UI-owned type is rejected too, naming the whole chain.
    ['  onActivate?: (event: Wrapped) => void;', 'export interface Wrapped { readonly style: React.CSSProperties; }\n',
      /Thing\.onActivate\(event\) -> Wrapped\.style -> React\.CSSProperties: React\.CSSProperties is outside @muxui\/react/u],
    ['  onActivate?: string;', '', /Thing\.onActivate: an on<Event> prop must be a function type/u],
    ['  onBad?: (this: HTMLButtonElement, value: string) => void;', '', /Thing\.onBad\(this\): a this parameter is not in the grammar/u],
  ];
  for (const [members, extra, pattern] of cases) rejects(ownProps(members, extra), pattern);
  // A second, merged declaration would add members the first one does not show.
  rejects(`${ownProps('  size?: string;')}export interface ThingOwnProps { bad?: any; }\n`, /Thing: ThingOwnProps has 2 declarations; declaration merging is not in the grammar/u);
  rejects(`${header}export interface OtherOwnProps { size?: string; }\n`, /Thing: the declarations do not declare ThingOwnProps/u);
  rejects(ownProps('  size?: string;').replace('export interface ThingOwnProps {', 'export interface Base { id?: string; }\nexport interface ThingOwnProps extends Base {'),
    /Thing: ThingOwnProps extends another type/u);
});

test('the exported component\'s props type must carry each ThingOwnProps member unchanged', () => {
  const members = "  variant?: 'primary' | 'neutral';\n  size?: 'sm' | 'md';";
  const publicType = (redeclared) => ownProps(members).replace('  children?: React.ReactNode;\n', `  children?: React.ReactNode;\n${redeclared}\n`);
  // A redeclaration written the same way is the same type.
  assert.deepEqual(extract({ declarations: publicType("  variant?: 'primary' | 'neutral';") }).props, ['variant', 'size']);
  rejects(publicType("  variant: 'primary' | 'neutral';"),
    /Thing\.variant: the exported Thing's props redeclare variant as required "neutral" \| "primary"; ThingOwnProps declares optional "neutral" \| "primary" \| undefined/u);
  rejects(publicType("  variant?: 'primary';"), /Thing\.variant: the exported Thing's props redeclare variant as optional "primary" \| undefined/u);
  rejects(ownProps(members).replace('extends ThingOwnProps,', "extends Omit<ThingOwnProps, 'size'>,"), /Thing\.size: the exported Thing's props do not include size/u);
  rejects(ownProps(members).replace(/export declare const Thing[^\n]*\n/u, ''), /Thing: the declarations export no Thing/u);
});

test('an arm that declares an optional member undefined leaves it out, as never does, and only there may the props take undefined', () => {
  const declarations = (arms, member = "form?: 'narrow' | 'square';") => `${header}
export interface ThingOwnProps {
  ${member}
}
export interface ThingProps extends Omit<ThingOwnProps, 'form'>, Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  children?: React.ReactNode;
}
export declare const Thing: React.ForwardRefExoticComponent<ThingProps & (${arms}) & React.RefAttributes<HTMLButtonElement>>;
`;
  for (const leftOut of ['never', 'undefined']) {
    const { props, propDetails } = extract({ declarations: declarations(`{ form?: ${leftOut} } | { form: 'narrow' | 'square'; title: string }`) });
    assert.deepEqual(props, ['form']);
    assert.equal(propDetails.form.required, false);
  }
  // An arm that takes undefined beside the owned values, or narrows them, redeclares the member.
  rejects(declarations("{ form?: undefined } | { form: 'narrow' | 'square' | undefined; title: string }"), /Thing\.form: the exported Thing's props redeclare form/u);
  rejects(declarations("{ form?: undefined } | { form: 'narrow'; title: string }"), /Thing\.form: the exported Thing's props redeclare form/u);
  rejects(declarations("{ form?: undefined } | { form?: 'narrow' | 'square'; title: string }"), /Thing\.form: the exported Thing's props redeclare form/u);
  // A required owned member has no arm that leaves it out.
  rejects(declarations("{ form?: undefined } | { form: 'narrow' | 'square'; title: string }", "form: 'narrow' | 'square';"), /Thing\.form: the exported Thing's props redeclare form/u);
});

test('two distinct Mux UI-owned types may not share a name, even while one is being read', () => {
  // The outer Node is still pending when its member reaches the other module's Node.
  const declarations = ownProps('  tree?: Node;', "import type { Node as OtherNode } from './other.js';\nexport interface Node { next?: OtherNode; self?: Node; }\n");
  const other = "import type * as React from 'react';\nexport interface Node { readonly style: React.CSSProperties; }\n";
  assert.throws(() => extract({ declarations, files: { 'other.d.ts': other } }), /Thing\.tree -> Node\.next -> OtherNode: two Mux UI-owned types are named Node/u);
});

test('the host allowlist is exact: a namespace or wildcard entry is too broad, and one entry admits one type', () => {
  for (const entry of ['React', 'React.*', 'HTML*', '*', 'react.ReactNode']) {
    rejects(ownProps('  label?: React.ReactNode;'), /host allowlist: .* is too broad/u, { hostAllowlist: [entry] });
  }
  const label = extract({ declarations: ownProps('  label?: React.ReactNode;'), hostAllowlist: ['React.ReactNode'] });
  assert.deepEqual(label.propDetails.label.type, { kind: 'host', name: 'React.ReactNode' });
  rejects(ownProps('  label?: React.ReactNode;\n  element?: React.ReactElement;'), /Thing\.element -> React\.ReactElement: .*not in the host allowlist/u, { hostAllowlist: ['React.ReactNode'] });
  // An allowlisted host type with type arguments is a different type: only an exact application is admitted.
  rejects(ownProps('  anchor?: React.RefObject<HTMLElement>;'), /Thing\.anchor -> React\.RefObject: React\.RefObject<HTMLElement> is not an application on the host allowlist/u, { hostAllowlist: ['React.RefObject', 'HTMLElement'] });
});

test('a DOM or Intl type is admitted by its exact allowlist entry alone', () => {
  // Link's activation target and Meter's format options, the entries tranche 3 adds.
  const allowlist = ['HTMLAnchorElement', 'NumberFormatOptions'];
  const anchorEvent = event.replace('HTMLButtonElement', 'HTMLAnchorElement');
  const api = extract({
    declarations: ownProps('  formatOptions?: Intl.NumberFormatOptions;\n  onActivate?: (event: ThingEvent) => void;', anchorEvent),
    hostAllowlist: allowlist,
  });
  assert.deepEqual(api.propDetails.formatOptions.type, { kind: 'host', name: 'NumberFormatOptions' });
  assert.deepEqual(api.types.ThingEvent.type.members.find(({ name }) => name === 'target').type, { kind: 'host', name: 'HTMLAnchorElement' });
  // One entry admits one type: a sibling DOM element, a sibling Intl option bag, and a generic reference stay out.
  rejects(ownProps('  anchor?: HTMLElement;'), /Thing\.anchor -> HTMLElement: HTMLElement is outside @muxui\/react and not in the host allowlist/u, { hostAllowlist: allowlist });
  rejects(ownProps('  dates?: Intl.DateTimeFormatOptions;'), /Thing\.dates -> Intl\.DateTimeFormatOptions: DateTimeFormatOptions is outside @muxui\/react and not in the host allowlist/u, { hostAllowlist: allowlist });
  rejects(ownProps('  onActivate?: (event: ThingEvent) => void;', event), /Thing\.onActivate\(event\) -> ThingEvent\.target -> HTMLButtonElement: HTMLButtonElement is outside @muxui\/react and not in the host allowlist/u, { hostAllowlist: allowlist });
});

// The applications of host generics the overlays use (Decision 0031 E2), written as they serialize.
const E2_ALLOWLIST = Object.freeze([
  'React.ReactNode',
  'React.ReactElement',
  'File',
  host('Exclude', host('React.ReactNode'), { kind: 'union', members: [keyword('null'), keyword('undefined'), keyword('boolean')] }),
  host('Promise', host('File')),
  host('Promise', keyword('string')),
  host('ReadonlySet', keyword('string')),
  host('AsyncIterable', { kind: 'reference', name: 'MuxUIDropItem' }),
]);

const dropItem = `export interface MuxUIDropItem {
  readonly kind: 'directory';
  readonly getFile?: () => Promise<File>;
  readonly getEntries?: () => AsyncIterable<MuxUIDropItem>;
}
export interface MuxUIFileDropItem { readonly kind: 'file'; }
`;

test('an exact host application is serialized with its arguments, and a Mux UI-owned argument is recorded', () => {
  const api = extract({
    declarations: ownProps(`  title?: Exclude<React.ReactNode, null | undefined | boolean>;
  trigger?: React.ReactElement;
  files?: File[];
  text?: Promise<string>;
  types?: ReadonlySet<string>;
  items?: AsyncIterable<MuxUIDropItem>;`, dropItem),
    hostAllowlist: E2_ALLOWLIST,
  });
  const types = Object.fromEntries(Object.entries(api.propDetails).map(([prop, { type }]) => [prop, type]));
  assert.deepEqual(types, {
    title: host('Exclude', host('React.ReactNode'), { kind: 'union', members: [keyword('null'), keyword('undefined'), keyword('boolean')] }),
    trigger: host('React.ReactElement'),
    files: { kind: 'array', element: host('File'), readonly: false },
    text: host('Promise', keyword('string')),
    types: host('ReadonlySet', keyword('string')),
    items: host('AsyncIterable', { kind: 'reference', name: 'MuxUIDropItem' }),
  });
  // The Mux UI-owned argument's definition enters types, and its own host applications are read the same way.
  assert.deepEqual(Object.keys(api.types), ['MuxUIDropItem']);
  const members = Object.fromEntries(api.types.MuxUIDropItem.type.members.map(({ name, type }) => [name, type]));
  assert.deepEqual(members.getFile, { kind: 'function', parameters: [], returns: host('Promise', host('File')) });
  assert.deepEqual(members.getEntries, { kind: 'function', parameters: [], returns: host('AsyncIterable', { kind: 'reference', name: 'MuxUIDropItem' }) });
});

test('an allowlist entry is a bare name or an exact application, and nothing broader', () => {
  const entries = [
    // A namespace or a wildcard, as a name or as the head of an application.
    [{ kind: 'host', name: 'React', typeArguments: [keyword('string')] }, /too broad/u],
    [{ kind: 'host', name: 'Prom*se', typeArguments: [keyword('string')] }, /too broad/u],
    [{ kind: 'host', name: 'promise', typeArguments: [keyword('string')] }, /too broad/u],
    // No arguments is the bare name, which is written as a string.
    [{ kind: 'host', name: 'Promise', typeArguments: [] }, /has no type arguments; write the bare name as a string/u],
    [{ kind: 'host', name: 'Promise', typeArguments: keyword('string') }, /has no type arguments/u],
    [{ kind: 'host', name: 'Promise' }, /is not written as exactly kind, name, typeArguments/u],
    [{ kind: 'host', name: 'Promise', typeArguments: [keyword('string')], extra: true }, /is not written as exactly kind, name, typeArguments/u],
    // Arguments are serialized types of the closed few, each with no key beyond its form.
    [{ kind: 'host', name: 'Promise', typeArguments: ['string'] }, /has a type argument that is not a serialized type/u],
    [{ kind: 'host', name: 'Promise', typeArguments: [{ kind: 'array', element: keyword('string'), readonly: false }] }, /has a "array" type argument/u],
    [{ kind: 'host', name: 'Promise', typeArguments: [{ kind: 'string', extra: 1 }] }, /holds a string type that is not written as exactly kind/u],
    [{ kind: 'host', name: 'Promise', typeArguments: [{ kind: 'reference', name: 'muxui*' }] }, /does not name one Mux UI-owned type/u],
    [{ kind: 'host', name: 'Promise', typeArguments: [{ kind: 'host', name: 'File*' }] }, /too broad/u],
    [{ kind: 'host', name: 'Promise', typeArguments: [{ kind: 'union', members: [keyword('string')] }] }, /a union with fewer than two members/u],
    [{ kind: 'union', members: [keyword('string'), keyword('number')] }, /is not a name or an exact application of a host type/u],
    [null, /is not a name or an exact application of a host type/u],
  ];
  for (const [entry, pattern] of entries) rejects(ownProps('  label?: string;'), pattern, { hostAllowlist: [entry] });
  // A valid application does not widen the bare name: Promise<string> admits no plain Promise.
  rejects(ownProps('  pending?: Promise;'), /Thing\.pending -> Promise: Promise is outside @muxui\/react and not in the host allowlist/u, { hostAllowlist: [host('Promise', keyword('string'))] });
});

test('only an application equal to an allowlist entry, arguments in order, is admitted', () => {
  const cases = [
    // An argument, or the application, that is not on the list.
    ['  bad?: Promise<number>;', '', /Thing\.bad -> Promise: Promise<number> is not an application on the host allowlist/u],
    ['  bad?: Record<string, string>;', '', /Thing\.bad -> Record: Record<string, string> is not an application on the host allowlist/u],
    ['  bad?: Omit<MuxUIFileDropItem, \'kind\'>;', dropItem, /Thing\.bad -> Omit: Omit<MuxUIFileDropItem, "kind"> is not an application on the host allowlist/u],
    ['  bad?: Promise<Promise<File>>;', '', /Thing\.bad -> Promise: Promise<Promise<File>> is not an application on the host allowlist/u],
    ['  bad?: Promise<Date>;', '', /Thing\.bad -> Promise<0> -> Date: Date is outside @muxui\/react and not in the host allowlist/u],
    // Wrong arity.
    ['  bad?: Promise<File, string>;', '', /Thing\.bad -> Promise: Promise<File, string> is not an application on the host allowlist/u],
    // A narrower excluded set, and the same members reordered, are other types.
    ['  bad?: Exclude<React.ReactNode, null>;', '', /Thing\.bad -> Exclude: Exclude<React\.ReactNode, null> is not an application on the host allowlist/u],
    ['  bad?: Exclude<React.ReactNode, boolean | null | undefined>;', '', /Thing\.bad -> Exclude: Exclude<React\.ReactNode, boolean \| null \| undefined> is not an application/u],
    ['  bad?: Exclude<React.ReactNode, null | undefined | boolean | string>;', '', /Thing\.bad -> Exclude: .* is not an application on the host allowlist/u],
    // A plain-only entry takes no arguments.
    ['  bad?: React.ReactElement<{ a: string }>;', '', /Thing\.bad -> React\.ReactElement: React\.ReactElement<object> is not an application on the host allowlist/u],
    ['  bad?: File<string>;', '', /Thing\.bad -> File: File<string> is not an application on the host allowlist/u],
    // A Mux UI-owned argument that is not the pinned one.
    ['  bad?: AsyncIterable<MuxUIFileDropItem>;', dropItem, /Thing\.bad -> AsyncIterable: AsyncIterable<MuxUIFileDropItem> is not an application on the host allowlist/u],
    // The grammar still decides every argument.
    ['  bad?: Promise<string extends number ? File : File>;', '', /Thing\.bad -> Promise<0>: a conditional type is not in the grammar/u],
    ['  bad?: Promise<any>;', '', /Thing\.bad -> Promise<0>: any is not in the grammar/u],
    // A ref is not catalog data.
    ['  bad?: React.RefObject<Element | null>;', '', /Thing\.bad -> React\.RefObject<0> -> Element: Element is outside @muxui\/react and not in the host allowlist/u],
    ['  bad?: React.Ref<HTMLButtonElement>;', '', /Thing\.bad -> React\.Ref<0> -> HTMLButtonElement: HTMLButtonElement is outside/u],
  ];
  for (const [members, extra, pattern] of cases) rejects(ownProps(members, extra), pattern, { hostAllowlist: E2_ALLOWLIST });
  // Each entry on its own admits exactly its application: removing it rejects the same source.
  const source = ownProps('  text?: Promise<string>;');
  assert.deepEqual(extract({ declarations: source, hostAllowlist: [host('Promise', keyword('string'))] }).propDetails.text.type, host('Promise', keyword('string')));
  rejects(source, /Thing\.text -> Promise: Promise<string> is not an application/u, { hostAllowlist: [host('Promise', host('File')), 'File'] });
});

test('the shipped allowlist admits a mutable Set<string> and no other Set', () => {
  const shipped = extract({ declarations: ownProps('  selected?: Set<string>;\n  onSelectionChange?: (keys: Set<string>) => void;\n  fixed?: ReadonlySet<string>;') });
  assert.deepEqual(shipped.propDetails.selected.type, host('Set', keyword('string')));
  assert.deepEqual(shipped.eventDetails.selectionChange.type.parameters, [{ name: 'keys', type: host('Set', keyword('string')), required: true }]);
  // ReadonlySet<string> is its own entry, so a mutable Set is not read as one, and neither admits the other.
  assert.deepEqual(shipped.propDetails.fixed.type, host('ReadonlySet', keyword('string')));
  const setOnly = [host('Set', keyword('string'))];
  rejects(ownProps('  bad?: ReadonlySet<string>;'), /Thing\.bad -> ReadonlySet: ReadonlySet<string> is not an application on the host allowlist/u, { hostAllowlist: setOnly });
  rejects(ownProps('  bad?: Set<string>;'), /Thing\.bad -> Set: Set<string> is not an application on the host allowlist/u, { hostAllowlist: [host('ReadonlySet', keyword('string'))] });
  const cases = [
    ['  bad?: Set<number>;', /Thing\.bad -> Set: Set<number> is not an application on the host allowlist/u],
    ['  bad?: Set<string | number>;', /Thing\.bad -> Set: Set<string \| number> is not an application on the host allowlist/u],
    ["  bad?: Set<'a' | 'b'>;", /Thing\.bad -> Set: Set<"a" \| "b"> is not an application on the host allowlist/u],
    ['  bad?: Set<Set<string>>;', /Thing\.bad -> Set: Set<Set<string>> is not an application on the host allowlist/u],
    ['  bad?: Set;', /Thing\.bad -> Set: Set is outside @muxui\/react and not in the host allowlist/u],
    ['  bad?: Map<string, string>;', /Thing\.bad -> Map: Map<string, string> is not an application on the host allowlist/u],
    ['  bad?: WeakSet<object>;', /Thing\.bad -> WeakSet<0>: object is not in the grammar/u],
    ['  bad?: Iterable<string>;', /Thing\.bad -> Iterable: Iterable<string> is not an application on the host allowlist/u],
    ['  bad?: Readonly<Set<string>>;', /Thing\.bad -> Readonly: Readonly<Set<string>> is not an application on the host allowlist/u],
  ];
  // The shipped allowlist and the single entry refuse each of them alike.
  for (const [members, pattern] of cases) {
    rejects(ownProps(members), pattern);
    rejects(ownProps(members), pattern, { hostAllowlist: setOnly });
  }
  // A Mux UI-owned type named Set is never the host Set.
  rejects(ownProps('  bad?: Set<string>;', 'export interface Set<T> { readonly values: T[] }\n'), /Thing\.bad -> Set: Set is a Mux UI-owned type; it takes no type arguments/u);
});

test('the shipped allowlist admits Record<string, React.ReactNode> and no other Record', () => {
  const values = host('Record', keyword('string'), host('React.ReactNode'));
  const shipped = extract({ declarations: ownProps('  values?: Record<string, React.ReactNode>;') });
  assert.deepEqual(shipped.propDetails.values.type, values);
  // As the member of an item, the way a Table row holds its values.
  const row = extract({ declarations: ownProps('  row?: ThingRow;', 'export interface ThingRow { id?: string; values?: Record<string, React.ReactNode> }\n') });
  assert.deepEqual(row.types.ThingRow.type.members.at(-1).type, values);
  // An index signature of the same shape is another type: a sole signature reads as a record of its own, and its keyof is wider.
  assert.deepEqual(extract({ declarations: ownProps('  values?: { [columnId: string]: React.ReactNode };') }).propDetails.values.type, { kind: 'record', value: host('React.ReactNode'), readonly: false });
  const recordOnly = [host('Record', keyword('string'), host('React.ReactNode')), 'React.ReactNode'];
  const cases = [
    ['  bad?: Record<number, React.ReactNode>;', /Thing\.bad -> Record: Record<number, React\.ReactNode> is not an application on the host allowlist/u],
    ['  bad?: Record<string, string>;', /Thing\.bad -> Record: Record<string, string> is not an application on the host allowlist/u],
    ['  bad?: Record<string, React.ReactNode | undefined>;', /Thing\.bad -> Record: Record<string, React\.ReactNode \| undefined> is not an application on the host allowlist/u],
    ['  bad?: Record<string, React.ReactElement>;', /Thing\.bad -> Record<1> -> React\.ReactElement: React\.ReactElement is outside @muxui\/react and not in the host allowlist|Thing\.bad -> Record: Record<string, React\.ReactElement> is not an application on the host allowlist/u],
    ["  bad?: Record<'a' | 'b', React.ReactNode>;", /Thing\.bad -> Record: Record<"a" \| "b", React\.ReactNode> is not an application on the host allowlist/u],
    ['  bad?: Record;', /Thing\.bad -> Record: Record is outside @muxui\/react and not in the host allowlist/u],
    ['  bad?: Readonly<Record<string, React.ReactNode>>;', /Thing\.bad -> Readonly: Readonly<Record<string, React\.ReactNode>> is not an application on the host allowlist/u],
    ['  bad?: Partial<Record<string, React.ReactNode>>;', /Thing\.bad -> Partial: Partial<Record<string, React\.ReactNode>> is not an application on the host allowlist/u],
    ['  bad?: Record<string, React.ReactNode>[];', null],
  ];
  for (const [members, pattern] of cases) {
    if (pattern === null) continue;
    rejects(ownProps(members), pattern);
    rejects(ownProps(members), pattern, { hostAllowlist: recordOnly });
  }
  // An array of the admitted application is the application inside an array, which the grammar reads.
  assert.deepEqual(extract({ declarations: ownProps('  bad?: Record<string, React.ReactNode>[];') }).propDetails.bad.type, { kind: 'array', element: values, readonly: false });
  // A Mux UI-owned type named Record is never the host Record.
  rejects(ownProps('  bad?: Record<string, React.ReactNode>;', 'export interface Record<K, V> { readonly key: K; readonly value: V }\n'), /Thing\.bad -> Record: Record is a Mux UI-owned type; it takes no type arguments/u);
  // The same name used bare is that Mux UI-owned type, not the host one.
  assert.deepEqual(extract({ declarations: ownProps('  bad?: Record;', 'export interface Record { readonly id: string }\n') }).propDetails.bad.type, { kind: 'reference', name: 'Record' });
});

test('a Mux UI-owned type that shadows a host name or an argument is never the host type', () => {
  // A local Promise is Mux UI-owned, so it takes no type arguments, whatever it is named.
  rejects(ownProps('  bad?: Promise<File>;', 'export interface Promise<T> { readonly value: T }\n'),
    /Thing\.bad -> Promise: Promise is a Mux UI-owned type; it takes no type arguments/u, { hostAllowlist: E2_ALLOWLIST });
  // A local File inside the real Promise serializes as a Mux UI-owned reference, not the host File.
  rejects(ownProps('  bad?: Promise<File>;', 'export interface File { readonly name: string }\n'),
    /Thing\.bad -> Promise: Promise<File> is not an application on the host allowlist/u, { hostAllowlist: E2_ALLOWLIST });
  // The same name is still a plain reference to the Mux UI-owned type.
  const local = extract({ declarations: ownProps('  chosen?: File;', 'export interface File { readonly name: string }\n'), hostAllowlist: E2_ALLOWLIST });
  assert.deepEqual(local.propDetails.chosen.type, { kind: 'reference', name: 'File' });
});

test('a host type merged with a package declaration is no host type: declare global and module augmentation fail', () => {
  const global = "declare global { interface File { readonly extra: string } }\nexport {};\n";
  const bare = ownProps('  chosen?: File;', global);
  const applied = ownProps('  pending?: Promise<File>;', global);
  const merged = /also has a declaration in @muxui\/react \(a global augmentation or merged declaration\)/u;
  rejects(bare, new RegExp(`Thing\\.chosen -> File: File ${merged.source}`, 'u'), { hostAllowlist: E2_ALLOWLIST });
  rejects(applied, new RegExp(`Thing\\.pending -> Promise<0> -> File: File ${merged.source}`, 'u'), { hostAllowlist: E2_ALLOWLIST });
  // Augmenting the react module merges into @types/react's ReactElement the same way.
  rejects(ownProps('  trigger?: React.ReactElement;', "declare module 'react' { interface ReactElement { readonly extra: string } }\n"),
    new RegExp(`Thing\\.trigger -> React\\.ReactElement: ReactElement ${merged.source}`, 'u'), { hostAllowlist: E2_ALLOWLIST });
  // Without the augmentation the same sources extract.
  assert.deepEqual(extract({ declarations: ownProps('  chosen?: File;'), hostAllowlist: E2_ALLOWLIST }).propDetails.chosen.type, host('File'));
});

// React's bivariant event handler aliases (Decision 0031, tranche 8c): a member typed React.UIEventHandler<HTMLDivElement> keeps the
// alias in the public type, so a handler declared with a narrower event stays assignable, and the catalog reads it as the function it
// stands for. The reader takes the alias from its declarations in @types/react, never from its name.
const SCROLL_ALLOWLIST = Object.freeze(['HTMLDivElement', host('React.UIEvent', host('HTMLDivElement'))]);
const scrollEvent = host('React.UIEvent', host('HTMLDivElement'));

test('a React event handler alias reads as the function it stands for, named by its declarations and not by its name', () => {
  const alias = extract({ declarations: ownProps('  /** Called on scroll. */\n  onScroll?: React.UIEventHandler<HTMLDivElement>;'), hostAllowlist: SCROLL_ALLOWLIST });
  assert.deepEqual(alias.events, ['scroll']);
  assert.deepEqual(alias.eventDetails.scroll, { prop: 'onScroll', type: handlerFunction('event', scrollEvent), required: false, description: 'Called on scroll.' });
  // The catalog text is the one the restated function extracts to.
  const restated = extract({ declarations: ownProps('  /** Called on scroll. */\n  onScroll?: (event: React.UIEvent<HTMLDivElement>) => void;'), hostAllowlist: SCROLL_ALLOWLIST });
  assert.deepEqual(alias, restated);
  // Imported by name, or under another local name: the symbol is React's alias either way.
  for (const [imports, written] of [
    ["import type { UIEventHandler } from 'react';", 'UIEventHandler<HTMLDivElement>'],
    ["import type { UIEventHandler as ScrollHandler } from 'react';", 'ScrollHandler<HTMLDivElement>'],
  ]) {
    assert.deepEqual(extract({ declarations: ownProps(`  onScroll?: ${written};`, imports), hostAllowlist: SCROLL_ALLOWLIST }).eventDetails.scroll.type, handlerFunction('event', scrollEvent), written);
  }
  // Any React alias of that shape reads the same way: its event type and its element come from its own declaration.
  const form = extract({ declarations: ownProps('  onSend?: React.FormEventHandler<HTMLFormElement>;\n  onMove?: React.ReactEventHandler<HTMLFormElement>;'), hostAllowlist: ['HTMLFormElement', host('React.FormEvent', host('HTMLFormElement')), host('React.SyntheticEvent', host('HTMLFormElement'))] });
  assert.deepEqual(form.eventDetails.send.type, handlerFunction('event', host('React.FormEvent', host('HTMLFormElement'))));
  assert.deepEqual(form.eventDetails.move.type, handlerFunction('event', host('React.SyntheticEvent', host('HTMLFormElement'))));
  // The event is an exact host application on the allowlist, like any other: one the list lacks is refused.
  rejects(ownProps('  onScroll?: React.UIEventHandler<HTMLDivElement>;'), /Thing\.onScroll -> React\.UIEventHandler\(event\): React\.UIEvent<HTMLDivElement> is not an application on the host allowlist/u, { hostAllowlist: ['HTMLDivElement'] });
  rejects(ownProps('  onScroll?: React.UIEventHandler<HTMLButtonElement>;'), /Thing\.onScroll -> React\.UIEventHandler\(event\)<0> -> HTMLButtonElement: HTMLButtonElement is outside @muxui\/react and not in the host allowlist/u, { hostAllowlist: SCROLL_ALLOWLIST });
});

test('only React\'s own handler aliases are read: a local alias, a bare EventHandler, a merged event type, and another alias shape are not', () => {
  const read = (members, extra, pattern, hostAllowlist = SCROLL_ALLOWLIST) => rejects(ownProps(members, extra), pattern, { hostAllowlist });
  // A local alias named like React's, restating it or copying its whole declaration, is a Mux UI-owned type, which takes no type arguments.
  read('  onScroll?: UIEventHandler<HTMLDivElement>;', 'export type UIEventHandler<T> = (event: React.UIEvent<T>) => void;\n',
    /Thing\.onScroll -> UIEventHandler: UIEventHandler is a Mux UI-owned type; it takes no type arguments/u);
  read('  onScroll?: UIEventHandler<HTMLDivElement>;', `export type EventHandler<E extends React.SyntheticEvent<any>> = { bivarianceHack(event: E): void }["bivarianceHack"];
export type UIEventHandler<T = Element> = EventHandler<React.UIEvent<T>>;
`, /Thing\.onScroll -> UIEventHandler: UIEventHandler is a Mux UI-owned type; it takes no type arguments/u);
  // The bare EventHandler<E> is no alias of an event type but a host generic, which only its own exact entry admits, as the host type it is and never as a function.
  read('  scroller?: React.EventHandler<React.UIEvent<HTMLDivElement>>;', '', /Thing\.scroller -> React\.EventHandler: React\.EventHandler<React\.UIEvent<HTMLDivElement>> is not an application on the host allowlist/u);
  assert.deepEqual(extract({ declarations: ownProps('  scroller?: React.EventHandler<React.UIEvent<HTMLDivElement>>;'), hostAllowlist: [...SCROLL_ALLOWLIST, host('React.EventHandler', scrollEvent)] }).propDetails.scroller.type, host('React.EventHandler', scrollEvent));
  read('  onScroll?: React.EventHandler<React.UIEvent<HTMLDivElement>>;', '', /Thing\.onScroll: an on<Event> prop must be a function type/u, [...SCROLL_ALLOWLIST, host('React.EventHandler', scrollEvent)]);
  // A handler alias with a second, defaulted type parameter is read when its event is on the allowlist, and refused like any other when it is not.
  read('  onChange?: React.ChangeEventHandler<HTMLDivElement>;', '', /Thing\.onChange -> React\.ChangeEventHandler\(event\): React\.ChangeEvent<HTMLDivElement> is not an application on the host allowlist/u);
  // A package declaration that merges into React's event type makes it no React type alone, so the alias over it is not read.
  read('  onScroll?: React.UIEventHandler<HTMLDivElement>;', "declare module 'react' { interface UIEvent<T> { merged: T } }\n", /Thing\.onScroll -> React\.UIEventHandler: React\.UIEventHandler<HTMLDivElement> is not an application on the host allowlist/u);
});

// A stand-in @types/react beside the declarations, so the shape the reader requires can be varied one rule at a time: a type
// declared in a node_modules/@types/react directory is React's to the extractor, and nothing in it is named by the reader.
const FAITHFUL_HANDLER = 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event: E): void }["bivarianceHack"];';
const standInReact = ({
  handler = FAITHFUL_HANDLER,
  alias = 'export type UIEventHandler<T = Element> = EventHandler<UIEvent<T>>;',
  // The handler alias is declared in React's types, but the event type or the EventHandler it builds on is declared elsewhere.
  elsewhere = [],
} = {}) => ({
  'node_modules/@types/react/package.json': JSON.stringify({ name: '@types/react', version: '0.0.0', types: 'index.d.ts' }),
  'node_modules/@types/react/index.d.ts': `${elsewhere.includes('handler') ? "import type { EventHandler } from 'elsewhere';" : handler}
export interface SyntheticEvent<T = Element, E = Event> { readonly currentTarget: EventTarget & T; readonly nativeEvent: E }
${elsewhere.includes('event') ? "import type { UIEvent } from 'elsewhere';" : 'export interface UIEvent<T = Element, E = Event> extends SyntheticEvent<T, E> { readonly detail: number }'}
${alias}
`,
  ...(elsewhere.length === 0 ? {} : {
    'node_modules/elsewhere/package.json': JSON.stringify({ name: 'elsewhere', version: '0.0.0', types: 'index.d.ts' }),
    'node_modules/elsewhere/index.d.ts': `import type { SyntheticEvent } from '@types/react';\n${FAITHFUL_HANDLER}\nexport interface UIEvent<T = Element, E = Event> extends SyntheticEvent<T, E> { readonly detail: number }\n`,
  }),
});
const standInThing = "import type { UIEventHandler } from 'react';\nexport interface ThingOwnProps { onScroll?: UIEventHandler<HTMLDivElement>; }\nexport interface ThingProps extends ThingOwnProps {}\nexport declare const Thing: (props: ThingProps) => null;\n";

test('a handler alias is read by the shape of its declarations in @types/react: one bivariance hack method over the alias\'s own type parameter', () => {
  const read = (variant) => extract({ declarations: standInThing, outside: standInReact(variant), hostAllowlist: SCROLL_ALLOWLIST });
  // The faithful shape reads, and the parameter takes the name its method declares.
  assert.deepEqual(read().eventDetails.scroll.type, handlerFunction('event', scrollEvent));
  assert.deepEqual(read({ handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(evt: E): void }["bivarianceHack"];' }).eventDetails.scroll.type, handlerFunction('evt', scrollEvent));
  // Each rule of the shape, broken alone, leaves the alias an unlisted host application.
  const refused = /Thing\.onScroll -> UIEventHandler: React\.UIEventHandler<HTMLDivElement> is not an application on the host allowlist/u;
  for (const [rule, variant] of [
    ['a strict function type is no bivariance hack', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = (event: E) => void;' }],
    ['the hack method takes one parameter', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event: E, other: string): void }["bivarianceHack"];' }],
    ['the hack method returns void', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event: E): string }["bivarianceHack"];' }],
    ['the object type has the one method', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event: E): void; other(): void }["bivarianceHack"];' }],
    ['the method takes the alias\'s type parameter', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event: SyntheticEvent): void }["bivarianceHack"];' }],
    ['the index names the method', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event: E): void }["other"];' }],
    ['the method is a method, not a function-typed property', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack: (event: E) => void }["bivarianceHack"];' }],
    // Each of these reads as a required positional event callback if the shape is only checked loosely, and is not one.
    ['the method is not optional, which would allow undefined on a required prop', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack?(event: E): void }["bivarianceHack"];' }],
    ['the one parameter is not a this parameter, which takes no positional argument', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(this: E): void }["bivarianceHack"];' }],
    ['the one parameter is not optional', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(event?: E): void }["bivarianceHack"];' }],
    ['the one parameter is not a rest parameter', { handler: 'export type EventHandler<E extends SyntheticEvent<any>> = { bivarianceHack(...event: E): void }["bivarianceHack"];' }],
    ['the handler alias passes its own type parameter', { alias: 'export type UIEventHandler<T = Element> = EventHandler<UIEvent<Element>>;' }],
    ['the handler alias takes one type parameter', { alias: 'export type UIEventHandler<T = Element, U = Element> = EventHandler<UIEvent<T>>;' }],
    ['the event type takes the alias\'s type parameter alone', { alias: 'export type UIEventHandler<T = Element> = EventHandler<UIEvent<T, Event>>;' }],
    ['the handler alias applies the handler to one event type', { alias: 'export type UIEventHandler<T = Element> = EventHandler<UIEvent<T>, T>;' }],
    ['the handler alias is a reference, not a function', { alias: 'export type UIEventHandler<T = Element> = (event: UIEvent<T>) => void;' }],
    ['the EventHandler it builds on is declared in React\'s types', { elsewhere: ['handler'] }],
    ['the event type it names is declared in React\'s types', { elsewhere: ['event'] }],
  ]) {
    assert.throws(() => read(variant), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, refused, rule);
      return true;
    }, rule);
  }
});

test('a React event handler alias is the whole type of a member and names its element', () => {
  const read = (members, pattern) => rejects(ownProps(members), pattern, { hostAllowlist: SCROLL_ALLOWLIST });
  const refused = /one of React's event handler aliases, which is in the grammar only as the whole type of a member/u;
  // Inside a union, an array, a parameter, parentheses, or a record, it is not read.
  read('  onScroll?: React.UIEventHandler<HTMLDivElement> | null;', refused);
  read('  onScroll?: React.UIEventHandler<HTMLDivElement> | undefined;', refused);
  read('  onScroll?: (React.UIEventHandler<HTMLDivElement>);', refused);
  read('  onScroll?: React.UIEventHandler<HTMLDivElement>[];', refused);
  read('  onScroll?: (handler: React.UIEventHandler<HTMLDivElement>) => void;', refused);
  read('  scrollers?: { readonly [key: string]: React.UIEventHandler<HTMLDivElement> };', refused);
  // Without a type argument it names no element, and its default is Element, which no entry admits.
  read('  onScroll?: React.UIEventHandler;', /one of React's event handler aliases and needs one type argument naming the element/u);
  // A member that is not an on<Event> prop may be one, and is a function; an on<Event> prop may not be a union of one.
  assert.deepEqual(extract({ declarations: ownProps('  scroller?: React.UIEventHandler<HTMLDivElement>;'), hostAllowlist: SCROLL_ALLOWLIST }).propDetails.scroller.type, handlerFunction('event', scrollEvent));
});

// React's ChangeEventHandler takes the element and the event's target, and the use names the element alone, so the serialized event leaves
// the target to the event's own default. A stand-in React varies the declarations one rule at a time, as for the one-parameter aliases above.
const FAITHFUL_CHANGE_ALIAS = 'export type ChangeEventHandler<C = Element, T = Element> = EventHandler<ChangeEvent<C, T>>;';
const FAITHFUL_CHANGE_EVENT = 'export interface ChangeEvent<C = Element, T = Element> extends SyntheticEvent<C> { target: EventTarget & T }';
const standInChange = ({ alias = FAITHFUL_CHANGE_ALIAS, event = FAITHFUL_CHANGE_EVENT, extra = '' } = {}) => ({
  'node_modules/@types/react/package.json': JSON.stringify({ name: '@types/react', version: '0.0.0', types: 'index.d.ts' }),
  'node_modules/@types/react/index.d.ts': `${FAITHFUL_HANDLER}
export interface SyntheticEvent<T = Element, E = Event> { readonly currentTarget: EventTarget & T; readonly nativeEvent: E }
${event}
${alias}
${extra}
`,
});
const standInChangeThing = (written = 'ChangeEventHandler<HTMLInputElement>') => `import type { ChangeEventHandler } from 'react';\nexport interface ThingOwnProps { onChange?: ${written}; }\nexport interface ThingProps extends ThingOwnProps {}\nexport declare const Thing: (props: ThingProps) => null;\n`;

test('a handler alias with defaulted parameters after its element is read, and only while the defaults it omits are the event\'s', () => {
  // The real alias, ChangeEventHandler<CurrentTarget = Element, Target = Element>, reads as the function of its event with the element alone.
  const real = extract({ declarations: ownProps('  /** Called on change. */\n  onChange?: React.ChangeEventHandler<HTMLInputElement>;'), hostAllowlist: CHANGE_ALLOWLIST });
  assert.deepEqual(real.events, ['change']);
  assert.deepEqual(real.eventDetails.change, { prop: 'onChange', type: handlerFunction('event', changeEvent), required: false, description: 'Called on change.' });
  assert.deepEqual(real, extract({ declarations: ownProps('  /** Called on change. */\n  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;'), hostAllowlist: CHANGE_ALLOWLIST }));
  // The use names the element alone, and the event must be on the allowlist like any other application.
  rejects(ownProps('  onChange?: React.ChangeEventHandler<HTMLInputElement>;'), /Thing\.onChange -> React\.ChangeEventHandler\(event\): React\.ChangeEvent<HTMLInputElement> is not an application on the host allowlist/u, { hostAllowlist: ['HTMLInputElement'] });
  rejects(ownProps('  onChange?: React.ChangeEventHandler<HTMLInputElement, HTMLInputElement>;'), /needs one type argument naming the element/u, { hostAllowlist: CHANGE_ALLOWLIST });
  rejects(ownProps('  onChange?: React.ChangeEventHandler;'), /needs one type argument naming the element/u, { hostAllowlist: CHANGE_ALLOWLIST });
  rejects(ownProps('  onChange?: React.ChangeEventHandler<HTMLInputElement> | undefined;'), /only as the whole type of a member/u, { hostAllowlist: CHANGE_ALLOWLIST });
  const read = (variant, written) => extract({ declarations: standInChangeThing(written), outside: standInChange(variant), hostAllowlist: CHANGE_ALLOWLIST });
  // The stand-in of the faithful shape reads the same way.
  assert.deepEqual(read().eventDetails.change.type, handlerFunction('event', changeEvent));
  // Each rule, broken alone, leaves the alias an unlisted host application.
  const refused = /Thing\.onChange -> ChangeEventHandler: React\.ChangeEventHandler<HTMLInputElement> is not an application on the host allowlist/u;
  for (const [rule, variant] of [
    // The omitted target would be another type than the event's own, and the catalog would state the wrong event.
    ['a default that is another library type', { alias: 'export type ChangeEventHandler<C = Element, T = Node> = EventHandler<ChangeEvent<C, T>>;' }],
    ['a default that is a keyword', { alias: 'export type ChangeEventHandler<C = Element, T = string> = EventHandler<ChangeEvent<C, T>>;' }],
    ['a default that depends on the element', { alias: 'export type ChangeEventHandler<C = Element, T = C> = EventHandler<ChangeEvent<C, T>>;' }],
    ['a default the event does not have', { event: 'export interface ChangeEvent<C = Element, T = Node> extends SyntheticEvent<C> { target: EventTarget & T }' }],
    ['a default on the alias only', { event: 'export interface ChangeEvent<C = Element, T> extends SyntheticEvent<C> { target: EventTarget & T }' }],
    ['a parameter after the element with no default', { alias: 'export type ChangeEventHandler<C = Element, T> = EventHandler<ChangeEvent<C, T>>;' }],
    ['the parameters swapped in the event', { alias: 'export type ChangeEventHandler<C = Element, T = Element> = EventHandler<ChangeEvent<T, C>>;' }],
    ['a parameter the event is not given', { alias: 'export type ChangeEventHandler<C = Element, T = Element> = EventHandler<ChangeEvent<C>>;' }],
    ['a parameter the event is given twice', { alias: 'export type ChangeEventHandler<C = Element, T = Element> = EventHandler<ChangeEvent<C, T, T>>;' }],
    ['a default that applies a generic to other arguments', { alias: 'export type ChangeEventHandler<C = Element, T = Array<string>> = EventHandler<ChangeEvent<C, T>>;', event: 'export interface ChangeEvent<C = Element, T = Array<number>> extends SyntheticEvent<C> { target: EventTarget }' }],
    ['an event declared twice', { extra: 'export interface ChangeEvent<C = Element, T = Element> { merged: true }' }],
    ['an alias that takes no type parameters', { alias: 'export type ChangeEventHandler = EventHandler<ChangeEvent<Element>>;' }],
    ['an event with one parameter', { event: 'export interface ChangeEvent<C = Element> extends SyntheticEvent<C> { target: EventTarget }' }],
    // The default has to be the library's, not a type of the same name declared beside the handler.
    ['a default declared in React\'s own module', { extra: 'interface Element { local: true }', alias: 'export type ChangeEventHandler<C = Element, T = Element> = EventHandler<ChangeEvent<C, T>>;', event: 'interface Element { local: true }\nexport interface ChangeEvent<C = Element, T = Element> extends SyntheticEvent<C> { target: EventTarget & T }' }],
  ]) {
    assert.throws(() => read(variant), (error) => {
      assert.ok(error instanceof ApiExtractionError, error.stack);
      assert.match(error.message, refused, rule);
      return true;
    }, rule);
  }
});
