// The API extraction (Decision 0031), one group of its tests: host overlaps: a member the host attributes and the owned props both declare.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { DERIVED_API_COMPONENTS, extractionComponent } from '../api-extraction/derived-apis.mjs';
import { ApiExtractionError, HOST_OVERLAPS, assertHostOverlaps, extractApis } from '../api-extraction/extract.mjs';
import { packageRoot, header, extract, rejects, host, keyword, handlerFunction, CHANGE_ALLOWLIST, changeEvent, ROW, genericThing } from './support/api-extraction-fixtures.mjs';

// A part whose public props extend the host attributes can inherit a member it also owns: Sidebar.Search's onChange is the div's change
// handler and the input's. HOST_OVERLAPS names such a member, exactly, and the extraction proves the public type is that intersection.
const overlapDeclarations = ({ publicType = 'React.HTMLAttributes<HTMLDivElement> & ThingOwnProps', own = 'onChange?: React.ChangeEventHandler<HTMLInputElement>;', extra = '', exported = 'ThingProps & React.RefAttributes<HTMLDivElement>' } = {}) => `${header}${extra}
export interface ThingOwnProps { ${own} }
export type ThingProps = ${publicType};
export declare const Thing: React.ForwardRefExoticComponent<${exported}>;
`;
// Mapped types keep the declarations of the members they copy and rewrite their types: one broadens the handler (it takes a number too),
// the other narrows it (it needs another property). Neither is the host's member intersected with the owned one.
const BROADEN = "type Broaden<T> = { [K in keyof T]: K extends 'onChange' ? T[K] | number : T[K] };\n";
const NARROW = "type Narrow<T> = { [K in keyof T]: K extends 'onChange' ? T[K] & { extra: string } : T[K] };\n";
const OVERLAP = Object.freeze({ member: 'Thing.onChange', host: 'DOMAttributes', element: 'HTMLDivElement', type: handlerFunction('event', changeEvent) });

test('a member that is the host\'s intersected with the owned one is read only as its exact host overlap entry says', () => {
  const read = (options = {}, hostOverlaps = [OVERLAP], hostAllowlist = CHANGE_ALLOWLIST) => extract({ declarations: overlapDeclarations(options), hostOverlaps, hostAllowlist });
  // Without an entry the public type is a redeclaration of the owned member, as always.
  rejects(overlapDeclarations(), /Thing\.onChange: the exported Thing's props redeclare onChange as optional .*ChangeEventHandler<HTMLDivElement, Element> & .*ChangeEventHandler<HTMLInputElement, Element>/u, { hostAllowlist: CHANGE_ALLOWLIST });
  const api = read();
  assert.deepEqual(api.events, ['change']);
  assert.deepEqual(api.eventDetails.change, { prop: 'onChange', type: handlerFunction('event', changeEvent), required: false });
  // The entry names one member of one family, so another member, another family and another host interface are redeclarations.
  const refuse = (options, hostOverlaps, pattern = /Thing\.\w+: the exported Thing's props redeclare/u, hostAllowlist = CHANGE_ALLOWLIST) => assert.throws(() => read(options, hostOverlaps, hostAllowlist), (error) => {
    assert.ok(error instanceof ApiExtractionError, error.stack);
    assert.match(error.message, pattern);
    return true;
  });
  refuse({}, [{ ...OVERLAP, member: 'Thing.onInput' }]);
  refuse({}, [{ ...OVERLAP, member: 'Other.onChange' }]);
  refuse({}, [{ ...OVERLAP, member: 'Thing.Part.onChange' }]);
  refuse({}, [{ ...OVERLAP, host: 'HTMLAttributes' }]);
  // Another member with a host overlap of its own is not covered by this entry.
  refuse({ own: 'onChange?: React.ChangeEventHandler<HTMLInputElement>;\n  onInput?: React.InputEventHandler<HTMLInputElement>;' }, [OVERLAP], /Thing\.onInput: the exported Thing's props redeclare/u, [...CHANGE_ALLOWLIST, host('React.InputEvent', host('HTMLInputElement'))]);
  // The owned member is the one the entry pins: another handler, element or signature is a different overlap that needs its own review.
  refuse({ own: 'onChange?: React.ChangeEventHandler<HTMLTextAreaElement>;' }, [OVERLAP], undefined, ['HTMLTextAreaElement', host('React.ChangeEvent', host('HTMLTextAreaElement'))]);
  refuse({ own: 'onChange?: (event: React.ChangeEvent<HTMLInputElement>, value: string) => void;' }, [OVERLAP]);
  refuse({ own: 'onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;' }, [{ ...OVERLAP, type: handlerFunction('event', host('React.ChangeEvent', host('HTMLTextAreaElement'))) }]);
  // The public type is the intersection of the host's and the owned member and nothing else: not a union, and not a third declaration.
  refuse({ publicType: '(React.HTMLAttributes<HTMLDivElement> & ThingOwnProps) | (ThingOwnProps & { other: true })' }, [OVERLAP]);
  refuse({ publicType: 'React.HTMLAttributes<HTMLDivElement> & ThingOwnProps & { onChange?: React.ChangeEventHandler<HTMLInputElement> }' }, [OVERLAP]);
  refuse({ publicType: 'React.HTMLAttributes<HTMLDivElement> & ThingOwnProps & { onChange?: () => void }' }, [OVERLAP]);
  refuse({ publicType: 'React.HTMLAttributes<HTMLDivElement> & React.InputHTMLAttributes<HTMLInputElement> & ThingOwnProps' }, [OVERLAP]);
  // The owned member has to be the public one's other half, and the intersection keeps its optionality.
  refuse({ publicType: 'React.HTMLAttributes<HTMLDivElement> & { other?: true }' }, [OVERLAP]);
  refuse({ publicType: 'React.HTMLAttributes<HTMLDivElement> & React.InputHTMLAttributes<HTMLInputElement>' }, [OVERLAP]);
  refuse({ publicType: 'Required<React.HTMLAttributes<HTMLDivElement>> & ThingOwnProps' }, [OVERLAP], /Thing\.onChange: the exported Thing's props redeclare onChange as required/u);
  // The public type is a plain intersection of the two. A mapped type keeps the declarations of both and may rewrite the member's type,
  // wherever it sits: around the intersection, around the host's attributes (Omit is one), or around the owned type.
  for (const [wrapper, extra] of [['Broaden', BROADEN], ['Narrow', NARROW]]) {
    refuse({ extra, exported: `${wrapper}<ThingProps & React.RefAttributes<HTMLDivElement>>` }, [OVERLAP]);
    refuse({ extra, publicType: `${wrapper}<React.HTMLAttributes<HTMLDivElement> & ThingOwnProps>` }, [OVERLAP]);
    refuse({ extra, publicType: `${wrapper}<React.HTMLAttributes<HTMLDivElement>> & ThingOwnProps` }, [OVERLAP]);
    refuse({ extra, publicType: `React.HTMLAttributes<HTMLDivElement> & ${wrapper}<ThingOwnProps>` }, [OVERLAP]);
  }
  // A local interface keeps the declaration of what it extends, whether that is a mapped copy of the host's attributes or the attributes themselves.
  refuse({ extra: `${BROADEN}export interface Wrapped extends Broaden<React.DOMAttributes<HTMLDivElement>> {}\n`, publicType: 'Wrapped & ThingOwnProps' }, [OVERLAP]);
  refuse({ extra: `${NARROW}export interface Wrapped extends Narrow<React.DOMAttributes<HTMLDivElement>> {}\n`, publicType: 'Wrapped & ThingOwnProps' }, [OVERLAP]);
  refuse({ extra: 'export interface Attributes<T> extends React.DOMAttributes<T> {}\n', publicType: 'Attributes<HTMLDivElement> & ThingOwnProps' }, [OVERLAP]);
  // A declaration outside React is a second declaration of React's member, which the entry does not allow.
  refuse({ extra: "declare module 'react' { interface DOMAttributes<T> { onChange?: React.FormEventHandler<T> | undefined } }\n" }, [OVERLAP]);
  // The host's attributes may be the default library's Omit of an interface React declares, when the Omit keeps the member and with it the host's own type
  // for it (MultiSelect omits the div's children and keeps its onReset). An Omit that drops the member leaves the owned type alone, which needs no entry.
  assert.deepEqual(read({ publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ThingOwnProps" }).events, ['change']);
  assert.deepEqual(read({ publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'color'> & ThingOwnProps" }).events, ['change']);
  assert.deepEqual(read({ publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> & ThingOwnProps" }, []).events, ['change'], 'an Omit of the member itself');
  // Any other wrapper of them is another type: a mapped type of another name around the Omit or inside it, an Omit of an Omit, a Pick (which is no
  // Omit), an Omit of a local interface or alias that shares the name, and an Omit over another element.
  for (const wrapper of ['Broaden', 'Narrow']) {
    const extra = wrapper === 'Broaden' ? BROADEN : NARROW;
    refuse({ extra, publicType: `${wrapper}<Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>> & ThingOwnProps` }, [OVERLAP]);
    refuse({ extra, publicType: `Omit<${wrapper}<React.HTMLAttributes<HTMLDivElement>>, 'children'> & ThingOwnProps` }, [OVERLAP]);
    refuse({ extra, publicType: `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ${wrapper}<ThingOwnProps>` }, [OVERLAP]);
  }
  refuse({ publicType: "Omit<Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>, 'color'> & ThingOwnProps" }, [OVERLAP]);
  refuse({ publicType: "Pick<React.HTMLAttributes<HTMLDivElement>, 'children' | 'onChange'> & ThingOwnProps" }, [OVERLAP]);
  refuse({ publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & Pick<ThingOwnProps, 'onChange'>" }, [OVERLAP]);
  refuse({ extra: `${BROADEN}type Omit<T, K extends keyof any> = Broaden<T>;\n`, publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ThingOwnProps" }, [OVERLAP]);
  refuse({ extra: 'type Omit<T, K extends keyof any> = Pick<T, Exclude<keyof T, K>>;\n', publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ThingOwnProps" }, [OVERLAP]);
  refuse({ extra: 'export interface LocalAttributes extends React.HTMLAttributes<HTMLDivElement> {}\n', publicType: "Omit<LocalAttributes, 'children'> & ThingOwnProps" }, [OVERLAP]);
  refuse({ publicType: "Omit<React.HTMLAttributes<HTMLTextAreaElement>, 'children'> & ThingOwnProps" }, [OVERLAP]);
  refuse({ publicType: "Omit<React.HTMLAttributes<HTMLElement>, 'children'> & ThingOwnProps" }, [OVERLAP]);
  // The Omit has to be the host's whole attributes: the one that drops the member and a second carrier that declares it leaves two hosts.
  refuse({ publicType: "Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & React.InputHTMLAttributes<HTMLInputElement> & ThingOwnProps" }, [OVERLAP]);
  refuse({ publicType: "React.HTMLAttributes<HTMLDivElement> & Omit<ThingOwnProps, 'other'>" }, [OVERLAP]);
  // The host's attributes are instantiated with the entry's element, read from the resolved type: the same props over another element
  // give an identical API record and another public type, so a textarea's or a button's attributes, any other element's, and a local
  // interface that only shares the name are refused, and so is an entry that names another element than the props use.
  for (const element of ['HTMLTextAreaElement', 'HTMLButtonElement', 'HTMLElement']) refuse({ publicType: `React.HTMLAttributes<${element}> & ThingOwnProps` }, [OVERLAP]);
  refuse({ extra: 'export interface HTMLDivElement extends HTMLElement {}\n' }, [OVERLAP]);
  refuse({}, [{ ...OVERLAP, element: 'HTMLTextAreaElement' }]);
  assert.deepEqual(read({ publicType: 'React.HTMLAttributes<HTMLTextAreaElement> & ThingOwnProps' }, [{ ...OVERLAP, element: 'HTMLTextAreaElement' }]).events, ['change'], 'the element is the entry\'s, not a fixed one');
  // An augmentation of the host interface is refused by design, though this one adds an unrelated member: the extraction runs on this
  // repository's own sources, so that is a loud, named failure, and accepting it would take a proof that the overlapping member is untouched.
  refuse({ extra: "declare module 'react' { interface HTMLAttributes<T> { extra?: string } }\n" }, [OVERLAP], /Thing\.onChange: the exported Thing's props redeclare onChange as optional/u);
  // A host member declared outside React is no React member.
  refuse({ publicType: 'LocalHost & ThingOwnProps', extra: 'export interface DOMAttributes { onChange?: React.ChangeEventHandler<HTMLDivElement>; }\nexport type LocalHost = DOMAttributes;\n' }, [OVERLAP]);
  // Only the family's own props are read against the entry: another member of the export that carries the same overlap is not covered by it.
  const alsoDeclarations = `${overlapDeclarations()}export declare const Wrapper: { Root: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>> };\n`
    .replace('export declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>>;', 'export declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>> & { Root: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>> };');
  assert.deepEqual(extract({ declarations: alsoDeclarations, hostOverlaps: [OVERLAP], hostAllowlist: CHANGE_ALLOWLIST }).events, ['change']);
  rejects(alsoDeclarations, /Thing\.onChange: the exported Thing\.Root's props redeclare onChange/u, { hostOverlaps: [OVERLAP], hostAllowlist: CHANGE_ALLOWLIST, also: [{ member: 'Root' }] });
  // The entry is checked on its own: exactly member, host, element, type, and a member once.
  for (const entry of [
    { member: 'Thing.onChange', host: 'DOMAttributes' },
    { member: 'Thing.onChange', host: 'DOMAttributes', type: OVERLAP.type },
    { ...OVERLAP, element: 'htmlDivElement' },
    { ...OVERLAP, element: undefined },
    { ...OVERLAP, extra: true },
    { ...OVERLAP, member: 'onChange' },
    { ...OVERLAP, member: 'thing.onChange' },
    { ...OVERLAP, host: 'dom' },
    { ...OVERLAP, type: keyword('string') },
  ]) assert.throws(() => assertHostOverlaps([entry]), /host overlaps/u, JSON.stringify(entry));
  assert.throws(() => assertHostOverlaps([OVERLAP, OVERLAP]), /names a member twice/u);
  assert.equal(assertHostOverlaps(HOST_OVERLAPS).size, HOST_OVERLAPS.length);
});

// OwnProps is a type alias of an object literal or an interface; the instantiation is read the same way for both.
for (const form of ['type', 'interface']) test(`a host overlap is read through an OwnProps that is generic only by the instantiation with the exported signature's own parameters: ${form}`, () => {
  const members = '  onChange?: React.ChangeEventHandler<HTMLInputElement>;\n  items?: T[];';
  const thing = (body, extra = '') => genericThing({ declarations: `${ROW}${extra}`, members, body, form });
  const withHost = (wrapped) => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ${wrapped}`;
  const read = (declarations, hostOverlaps = [OVERLAP]) => extract({ declarations, hostOverlaps, hostAllowlist: CHANGE_ALLOWLIST });
  assert.deepEqual(read(thing(() => withHost('ThingOwnProps<T>'))).events, ['change']);
  assert.deepEqual(read(thing(() => `React.HTMLAttributes<HTMLDivElement> & ThingOwnProps<T>`)).events, ['change']);
  const refused = /Thing\.\w+: the exported Thing's props redeclare/u;
  // Without the entry it is the redeclaration it always was.
  assert.throws(() => read(thing(() => withHost('ThingOwnProps<T>')), []), refused);
  // The owned carrier is OwnProps instantiated with the exported signature's own parameters, in order: a mapped copy, a concrete instantiation and
  // a copy that is no instantiation at all are not it.
  for (const [rule, body, extra] of [
    ['a mapped copy of the instantiation', (a) => withHost(`Broaden<ThingOwnProps${a}>`), BROADEN],
    ['a narrowing mapped copy', (a) => withHost(`Narrow<ThingOwnProps${a}>`), NARROW],
    ['an instantiation with the constraint', () => withHost('ThingOwnProps<Row>')],
    ['an instantiation with another row', () => withHost('ThingOwnProps<SubRow>')],
    ['an Omit of the instantiation', (a) => withHost(`Omit<ThingOwnProps${a}, 'items'>`)],
    // A declaration of the same shape and the same parameters is not the family's OwnProps.
    ['a look-alike declaration with the signature\'s parameters', () => withHost('Twin<T>'), form === 'interface'
      ? `export interface Twin<T extends Row = Row> {\n${members}\n}\n`
      : `export type Twin<T extends Row = Row> = {\n${members}\n};\n`],
    // A local alias of the mapped copy that takes the signature's parameters in order carries those arguments, and is no instantiation of OwnProps.
    ['an alias of a mapped copy, taking the parameters', () => withHost('Copy<T>'), "type Copy<T extends Row = Row> = { [K in keyof ThingOwnProps<T>]: K extends 'onChange' ? ThingOwnProps<T>[K] | number : ThingOwnProps<T>[K] };\n"],
  ]) assert.throws(() => read(thing(body, extra)), refused, rule);
  // Two parameters: the arguments must be the signature's in its order.
  const pair = (args) => genericThing({
    form,
    own: '<A extends Row = Row, B extends Row = Row>',
    members: '  onChange?: React.ChangeEventHandler<HTMLInputElement>;\n  a?: A;\n  b?: B;',
    props: '<A extends Row = Row, B extends Row = Row>',
    args,
    signature: '<A extends Row = Row, B extends Row = Row>',
    call: '<A, B>',
    body: (a) => withHost(`ThingOwnProps${a}`),
  });
  assert.deepEqual(read(pair('<A, B>')).events, ['change']);
  assert.throws(() => read(pair('<B, A>')), /Thing\.onChange: the exported Thing's props redeclare onChange/u, 'the arguments in the other order');
});

test('Sidebar.Search\'s onChange is read through the one shipped host overlap, and the real family cannot be read without it', () => {
  const entry = DERIVED_API_COMPONENTS.find(({ slug }) => slug === 'sidebar');
  const declarationRoot = resolve(packageRoot, 'generated');
  const read = (hostOverlaps) => extractApis({
    declarationRoot,
    hostOverlaps,
    components: [extractionComponent(entry, { declarations: resolve(declarationRoot, 'sidebar.d.ts'), source: resolve(packageRoot, '../..', entry.source) })],
  }).get('Sidebar');
  assert.deepEqual(HOST_OVERLAPS.map(({ member }) => member), ['Sidebar.Search.onChange', 'MultiSelect.onReset']);
  assert.deepEqual(read(HOST_OVERLAPS).partApis.search.events, ['change']);
  assert.throws(() => read([]), /Sidebar\.Search\.onChange: the exported Sidebar\.Search's props redeclare onChange as optional/u);
});

test('the real Sidebar.Search is not read through its host overlap once its onChange type is rewritten or its element changes', () => {
  const entry = DERIVED_API_COMPONENTS.find(({ slug }) => slug === 'sidebar');
  const search = 'Search: ForwardRefExoticComponent<SidebarSearchProps & RefAttributes<HTMLDivElement>>;';
  const alias = 'type SidebarSearchProps = PartProps<HTMLDivElement> & SidebarSearchOwnProps;';
  const emitted = readFileSync(resolve(packageRoot, 'generated', 'sidebar.d.ts'), 'utf8');
  assert.ok(emitted.includes(search) && emitted.includes(alias), 'the emitted Search declarations are the ones the controls rewrite');
  // The emitted declarations beside a copy of sidebar.d.ts with each [from, to] edit applied, and the mapped types it may use declared after it.
  const read = (...edits) => {
    mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
    const base = mkdtempSync(join(packageRoot, 'build', 'api-extraction-sidebar-'));
    try {
      cpSync(resolve(packageRoot, 'generated'), base, { recursive: true, filter: (path) => !path.endsWith('.js') });
      const rewritten = edits.reduce((text, [from, to]) => text.replace(from, to), emitted);
      writeFileSync(join(base, 'sidebar.d.ts'), `${rewritten}\n${BROADEN}${NARROW}`);
      return extractApis({
        declarationRoot: base,
        components: [extractionComponent(entry, { declarations: join(base, 'sidebar.d.ts'), source: resolve(packageRoot, '../..', entry.source) })],
      }).get('Sidebar');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };
  const refused = /Sidebar\.Search\.onChange: the exported Sidebar\.Search's props redeclare onChange as optional/u;
  assert.deepEqual(read().partApis.search.events, ['change'], 'the unrewritten copy reads as the real family does');
  for (const wrapper of ['Broaden', 'Narrow']) {
    assert.throws(() => read([search, `Search: ForwardRefExoticComponent<${wrapper}<SidebarSearchProps & RefAttributes<HTMLDivElement>>>;`]), refused, wrapper);
  }
  // Over another element the record is identical and the type is not: a div event no longer fits the handler.
  for (const element of ['HTMLTextAreaElement', 'HTMLInputElement']) {
    assert.throws(() => read([alias, alias.replace('HTMLDivElement', element)]), refused, element);
  }
});

test('MultiSelect.onReset is read through its host overlap, and the real family cannot be read without it', () => {
  const entry = DERIVED_API_COMPONENTS.find(({ slug }) => slug === 'multi-select');
  const declarationRoot = resolve(packageRoot, 'generated');
  const read = (hostOverlaps) => extractApis({
    declarationRoot,
    hostOverlaps,
    components: [extractionComponent(entry, { declarations: resolve(declarationRoot, 'multi-select.d.ts'), source: resolve(packageRoot, '../..', entry.source) })],
  }).get('MultiSelect');
  const api = read(HOST_OVERLAPS);
  assert.ok(api.props.includes('showFooter'), 'the whole root is read, not only the member the entry covers');
  assert.deepEqual(api.events, ['selectionChange', 'reset', 'selectAll']);
  assert.deepEqual(api.eventDetails.reset, { prop: 'onReset', type: { kind: 'function', parameters: [], returns: keyword('void') }, required: false, description: 'Called after Reset clears the selection.' });
  // The Sidebar entry covers another family and member, so MultiSelect alone cannot be read without its own.
  const sidebarOnly = HOST_OVERLAPS.filter(({ member }) => member === 'Sidebar.Search.onChange');
  assert.throws(() => read(sidebarOnly), /MultiSelect\.onReset: the exported MultiSelect's props redeclare onReset as optional/u);
  assert.throws(() => read([]), /MultiSelect\.onReset: the exported MultiSelect's props redeclare onReset as optional/u);
  // The same entry under another family's name, another member, another host interface or another element covers nothing here.
  const entryOf = HOST_OVERLAPS.find(({ member }) => member === 'MultiSelect.onReset');
  for (const changed of [{ member: 'TagSelect.onReset' }, { member: 'MultiSelect.onSelectAll' }, { host: 'HTMLAttributes' }, { element: 'HTMLElement' }, { type: { kind: 'function', parameters: [], returns: keyword('string') } }]) {
    assert.throws(() => read([{ ...entryOf, ...changed }]), /MultiSelect\.onReset: the exported MultiSelect's props redeclare onReset as optional/u, JSON.stringify(changed));
  }
});

test('the real MultiSelect is not read through its host overlap once its public onReset is wrapped, rewritten, or over another element', () => {
  const entry = DERIVED_API_COMPONENTS.find(({ slug }) => slug === 'multi-select');
  const emitted = readFileSync(resolve(packageRoot, 'generated', 'multi-select.d.ts'), 'utf8');
  const props = "export type MultiSelectProps<T extends MultiSelectItem = MultiSelectItem> = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & MultiSelectOwnProps<T> & {";
  assert.ok(emitted.includes(props), 'the emitted public props are the ones the controls rewrite');
  const read = (...edits) => {
    mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
    const base = mkdtempSync(join(packageRoot, 'build', 'api-extraction-multi-select-'));
    try {
      cpSync(resolve(packageRoot, 'generated'), base, { recursive: true, filter: (path) => !path.endsWith('.js') });
      const rewritten = edits.reduce((text, [from, to]) => text.replace(from, to), emitted);
      writeFileSync(join(base, 'multi-select.d.ts'), `${rewritten}\n${BROADEN.replace("'onChange'", "'onReset'")}${NARROW.replace("'onChange'", "'onReset'")}`);
      return extractApis({
        declarationRoot: base,
        components: [extractionComponent(entry, { declarations: join(base, 'multi-select.d.ts'), source: resolve(packageRoot, '../..', entry.source) })],
      }).get('MultiSelect');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };
  const refused = /MultiSelect\.onReset: the exported MultiSelect's props redeclare onReset as optional/u;
  assert.deepEqual(read().events, ['selectionChange', 'reset', 'selectAll'], 'the unrewritten copy reads as the real family does');
  const host = "Omit<HTMLAttributes<HTMLDivElement>, 'children'>";
  for (const wrapper of ['Broaden', 'Narrow']) {
    assert.throws(() => read([`& MultiSelectOwnProps<T> & {`, `& ${wrapper}<MultiSelectOwnProps<T>> & {`]), refused, `${wrapper} around the owned type`);
    assert.throws(() => read([host, `${wrapper}<${host}>`]), refused, `${wrapper} around the host's attributes`);
    assert.throws(() => read([host, `Omit<${wrapper}<HTMLAttributes<HTMLDivElement>>, 'children'>`]), refused, `${wrapper} inside the Omit`);
    assert.throws(() => read(['MultiSelectRootProps<T extends MultiSelectItem = MultiSelectItem> = MultiSelectProps<T>;', `MultiSelectRootProps<T extends MultiSelectItem = MultiSelectItem> = ${wrapper}<MultiSelectProps<T>>;`]), refused, `${wrapper} around the whole props`);
  }
  // Over another element the record is identical and the type is not.
  for (const element of ['HTMLTextAreaElement', 'HTMLInputElement', 'HTMLElement']) {
    assert.throws(() => read([host, `Omit<HTMLAttributes<${element}>, 'children'>`]), refused, element);
  }
  // A Pick keeps onReset and loses nothing else the control owns, and is no Omit.
  assert.throws(() => read([host, "Pick<HTMLAttributes<HTMLDivElement>, 'onReset' | 'className'>"]), refused, 'a Pick');
});
