// The API extraction (Decision 0031), one group of its tests: callable compounds and their parts, derived API documents, and Button.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { DERIVED_API_COMPONENTS, deriveApis, extractionComponent, syncDerivedApis, withDerivedApi } from '../api-extraction/derived-apis.mjs';
import { ApiExtractionError } from '../api-extraction/extract.mjs';
import { packageRoot, header, ownProps, extract, event, writeForms, accepted, compoundDeclarations } from './support/api-extraction-fixtures.mjs';

// A callable compound: the export is its own root (Thing.Root is Thing), and its other parts are statics
// assigned to the returned const in the wrapper, as ListBox, GridList, and Select attach theirs.
const callableDeclarations = `${header}export interface ThingOwnProps {
  size?: 'sm' | 'md';
  onCommit?: (value: string) => void;
}
export interface ThingItemOwnProps {
  value: string;
  tone?: 'quiet' | 'loud';
  onPick?: (value: string) => void;
}
export interface ThingGroupOwnProps { heading?: React.ReactNode; }
export interface ThingBadgeOwnProps { count?: number; }
export interface ThingTagOwnProps { label?: string; }
export interface ThingHeaderOwnProps {}
export interface ThingProps extends ThingOwnProps, Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> {}
export interface ThingItemProps extends ThingItemOwnProps, React.HTMLAttributes<HTMLDivElement> {}
export interface ThingGroupProps extends ThingGroupOwnProps, React.HTMLAttributes<HTMLElement> {}
export interface ThingBadgeProps extends ThingBadgeOwnProps, React.HTMLAttributes<HTMLElement> {}
export interface ThingTagProps extends ThingTagOwnProps, React.HTMLAttributes<HTMLElement> {}
export interface ThingHeaderProps extends ThingHeaderOwnProps, React.HTMLAttributes<HTMLElement> {}
export declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>> & {
  Root: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>>;
  Item: React.ForwardRefExoticComponent<ThingItemProps & React.RefAttributes<HTMLDivElement>>;
  Group: React.ForwardRefExoticComponent<ThingGroupProps & React.RefAttributes<HTMLElement>>;
  Badge: React.ForwardRefExoticComponent<ThingBadgeProps & React.RefAttributes<HTMLElement>>;
  Tag: React.ForwardRefExoticComponent<ThingTagProps & React.RefAttributes<HTMLElement>>;
  Header: React.ForwardRefExoticComponent<ThingHeaderProps & React.RefAttributes<HTMLElement>>;
};
`;
const callableRender = "function ThingRoot({ size = 'md', onCommit, ...props }: Record<string, unknown>) { return [size, onCommit, props]; }";
const callableItem = "function ThingItem({ value, tone = 'quiet', onPick, ...props }: Record<string, unknown>) { return [value, tone, onPick, props]; }";
/** A callable compound's source; `statics` are the statements after the displayName, `before` and `after` sit around the export. */
const callableSource = ({ before = '', inside = '', statics, after = '' } = {}) => `import { forwardRef, memo } from 'react';
declare const replacement: unknown;
${before}export const Thing = /*#__PURE__*/ (() => {
  const Thing = forwardRef(${callableRender});
  ${inside}
  Thing.displayName = 'Thing';
  ${statics ?? `Thing.Root = Thing;
  Thing.Item = forwardRef(${callableItem});
  Thing.Group = Group;`}
  return Thing;
})();
${after}`;
const callableBefore = `function ThingBadge({ count = 1, ...props }: Record<string, unknown>) { return [count, props]; }
const ThingTag = forwardRef(function ThingTag({ label = 'Tag', ...props }: Record<string, unknown>) { return [label, props]; });
`;
const groupConst = "const Group = forwardRef(function ThingGroup({ heading, ...props }: Record<string, unknown>) { return [heading, props]; });\n";

test('a callable compound is its own root, and the parts assigned in its wrapper each derive a partApis entry', () => {
  const all = `Thing.Root = Thing;
  Thing.Item = forwardRef(${callableItem});
  Thing.Group = Group;
  Thing.Badge = ThingBadge;
  Thing.Tag = ThingTag;`;
  const read = (statics, options = {}) => extract({
    declarations: callableDeclarations,
    source: callableSource({ before: `${callableBefore}`, inside: groupConst.trim(), statics }),
    ...options,
  });
  const api = read(all, { parts: { item: 'Item', group: 'Group', badge: 'Badge', tag: 'Tag' } });
  // The root is the callable itself: ThingOwnProps and its defaults, with the parts beside it.
  assert.deepEqual([api.props, api.events, api.defaults], [['size'], ['commit'], { size: 'md' }]);
  assert.deepEqual(Object.keys(api.partApis), ['item', 'group', 'badge', 'tag']);
  assert.deepEqual(api.partApis.item.member, 'Item');
  // A part is read like the root, from <Name><Member>OwnProps and its own function: an inline forwardRef,
  // a wrapper const, a top-level function declaration, and a top-level const each supply their defaults.
  const { item, group, badge, tag } = api.partApis;
  assert.deepEqual([item.props, item.events, item.defaults], [['value', 'tone'], ['pick'], { tone: 'quiet' }]);
  assert.deepEqual([item.propDetails.value.required, item.propDetails.tone.enum, Object.keys(item)], [true, ['quiet', 'loud'], ['member', 'props', 'events', 'defaults', 'propDetails', 'eventDetails', 'types']]);
  assert.deepEqual([group.member, group.props, group.defaults, group.propDetails.heading.type], ['Group', ['heading'], {}, { kind: 'host', name: 'React.ReactNode' }]);
  assert.deepEqual([badge.member, badge.defaults, tag.member, tag.defaults], ['Badge', { count: 1 }, 'Tag', { label: 'Tag' }]);
  // Without the source, as when the packed declarations are read, a part is its typed block alone.
  const typed = read(all, { parts: { item: 'Item' }, source: undefined });
  assert.deepEqual(Object.keys(typed.partApis.item), ['member', 'props', 'events', 'propDetails', 'eventDetails', 'types']);
  assert.equal(Object.hasOwn(typed, 'defaults'), false);
  // Without parts, the root's block is all there is.
  assert.equal(Object.hasOwn(read(all), 'partApis'), false);

  // Root = <the callable> is how ListBox, GridList, and Select name their root, and omitting Root does too.
  assert.deepEqual(read('Thing.Item = forwardRef(' + callableItem + ');', { parts: { item: 'Item' } }).defaults, { size: 'md' });
  // Any other Root is a different component than the export, and the root must then be named.
  const otherRoot = (value) => `Thing.Root = ${value};\n  Thing.Item = forwardRef(${callableItem});`;
  for (const value of ['Group', `forwardRef(${callableRender.replace("'md'", "'sm'")})`, 'ThingBadge']) {
    assert.throws(() => read(otherRoot(value), { parts: { item: 'Item' } }), (error) => error instanceof ApiExtractionError
      && /Thing: Thing\.Root is not Thing itself; name the root part \('Root'\) in the derived component list/u.test(error.message), value);
  }
  // Naming the part makes that component the root, as Menu's Root is not its callable.
  const rooted = read(otherRoot(`forwardRef(${callableRender.replace("'md'", "'sm'")})`), { part: 'Root', parts: { item: 'Item' } });
  assert.deepEqual(rooted.defaults, { size: 'sm' });
  assert.deepEqual(Object.keys(rooted.partApis), ['item']);
});

test('a callable compound\'s part is checked like the root: its props, its defaults, and its mapping', () => {
  const statics = `Thing.Root = Thing;
  Thing.Item = forwardRef(${callableItem});
  Thing.Group = Group;`;
  const source = callableSource({ inside: groupConst.trim(), statics });
  const reads = (parts, options = {}) => () => extract({ declarations: callableDeclarations, source, parts, ...options });
  const fails = (read, pattern, label) => assert.throws(read, (error) => error instanceof ApiExtractionError && pattern.test(error.message), label);
  const cases = [
    ['a member the export lacks', reads({ item: 'Itm' }), /Thing\.Itm: the declarations do not declare ThingItmOwnProps/u],
    ['a member the declarations have and the wrapper does not assign', reads({ badge: 'Badge' }), /Thing\.Badge: the exported Thing has no Badge part assigned in its wrapper/u],
    ['a part without Mux UI-owned props', reads({ header: 'Header' }, { source: source.replace('Thing.Group = Group;', 'Thing.Header = forwardRef(function ThingHeader(props: Record<string, unknown>) { return props; });') }),
      /Thing\.Header: ThingHeaderOwnProps declares no Mux UI-owned prop; a part without Mux UI-owned props has no partApis entry/u],
    ['two anatomy parts for one member', reads({ item: 'Item', entry: 'Item' }), /Thing\.Item: item and entry both map to Item; a member has one anatomy part/u],
    ['the root part as a part', reads({ root: 'Root' }, { part: 'Root' }), /Thing\.Root: root maps to Root, which is the root part/u],
    ['an anatomy part that is not kebab-case', reads({ Item: 'Item' }), /Thing\.Item: parts maps an anatomy part, such as item, to an export member, such as Item; not Item to Item/u],
    ['a member that is not PascalCase', reads({ item: 'item' }), /Thing\.item: parts maps an anatomy part/u],
    ['a part prop its function does not destructure', reads({ item: 'Item' }, { source: source.replace('{ value, tone', '{ tone') }), /Thing\.Item\.value: the props parameter must destructure each Mux UI-owned prop/u],
    ['a part default the function executes', reads({ item: 'Item' }, { source: source.replace("tone = 'quiet'", 'tone').replace('[value, tone, onPick, props]', "[value, tone ?? 'quiet', onPick, props]") }),
      /Thing\.Item\.tone: tone \?\? \.\.\. falls back to a value the component executes; declare the default in the props parameter/u],
  ];
  for (const [label, read, pattern] of cases) fails(read, pattern, label);
  // The part\'s public props must carry its OwnProps unchanged, as the root\'s must.
  const redeclared = callableDeclarations.replace("export interface ThingItemProps extends ThingItemOwnProps, React.HTMLAttributes<HTMLDivElement> {}", "export interface ThingItemProps extends React.HTMLAttributes<HTMLDivElement> { value?: string; tone?: 'quiet' | 'loud'; onPick?: (value: string) => void }");
  fails(() => extract({ declarations: redeclared, source, parts: { item: 'Item' } }), /Thing\.Item\.value: the exported Thing\.Item's props redeclare value as optional string | undefined; ThingItemOwnProps declares required string/u, 'a redeclared part prop');
  // A part\'s type name resolves within its own block: two parts may share a type, and the blocks each define it.
  const shared = extract({
    declarations: `${callableDeclarations.replace('heading?: React.ReactNode;', 'heading?: ThingTone;').replace('tone?: \'quiet\' | \'loud\';', 'tone?: ThingTone;')}export type ThingTone = 'quiet' | 'loud';\n`,
    source,
    parts: { item: 'Item', group: 'Group' },
  });
  assert.deepEqual(shared.partApis.item.types, shared.partApis.group.types);
  assert.deepEqual(Object.keys(shared.partApis.item.types), ['ThingTone']);
  assert.deepEqual(shared.types, {});
});

test('a callable compound may name a part its own props must also carry, and a misnamed or short callable fails', () => {
  // Menu\'s callable is its List, while its root is Menu.Root, a different component.
  const declarations = `${header}export interface ThingOwnProps { open?: boolean; }
export interface ThingListOwnProps { items?: string[]; disabled?: boolean; }
export interface ThingRootProps extends ThingOwnProps, React.HTMLAttributes<HTMLDivElement> {}
export interface ThingListProps extends ThingListOwnProps, React.HTMLAttributes<HTMLDivElement> {}
export declare const Thing: React.ForwardRefExoticComponent<ThingListProps & React.RefAttributes<HTMLDivElement>> & {
  Root: React.ForwardRefExoticComponent<ThingRootProps>;
  List: React.ForwardRefExoticComponent<ThingListProps & React.RefAttributes<HTMLDivElement>>;
};
`;
  const source = `import { forwardRef } from 'react';
export const Thing = (() => {
  const ThingRoot = forwardRef(function ThingRoot({ open = false }: Record<string, unknown>) { return open; });
  const Thing = forwardRef(function ThingList({ items, disabled = false }: Record<string, unknown>) { return [items, disabled]; });
  Thing.Root = ThingRoot;
  Thing.List = Thing;
  return Thing;
})();
`;
  const options = { part: 'Root', parts: { list: 'List' }, declarations, source };
  const api = extract({ ...options, callable: 'list' });
  assert.deepEqual([api.props, api.defaults, api.partApis.list.props, api.partApis.list.defaults], [['open'], { open: false }, ['items', 'disabled'], { disabled: false }]);
  assert.deepEqual(Object.keys(extract(options)), Object.keys(api), 'the check adds no data');
  const fails = (overrides, pattern, label) => assert.throws(() => extract({ ...options, callable: 'list', ...overrides }), (error) => error instanceof ApiExtractionError && pattern.test(error.message), label);
  fails({ callable: 'popup' }, /Thing: callable names popup, which is not one of the parts/u, 'an unknown part');
  fails({ declarations: declarations.replace('React.ForwardRefExoticComponent<ThingListProps & React.RefAttributes<HTMLDivElement>> & {', 'React.ForwardRefExoticComponent<React.HTMLAttributes<HTMLDivElement> & React.RefAttributes<HTMLDivElement>> & {') },
    /Thing \(callable\)\.items: the exported Thing \(callable\)'s props do not include items/u, 'a callable without the part\'s props');
  fails({ declarations: declarations.replace('export declare const Thing: React.ForwardRefExoticComponent<ThingListProps', 'export declare const Thing: React.ForwardRefExoticComponent<ThingListProps').replace('React.ForwardRefExoticComponent<ThingListProps & React.RefAttributes<HTMLDivElement>> & {', 'React.ForwardRefExoticComponent<Omit<ThingListProps, \'disabled\'> & { disabled: boolean } & React.RefAttributes<HTMLDivElement>> & {') },
    /Thing \(callable\)\.disabled: the exported Thing \(callable\)'s props redeclare disabled as required boolean; ThingListOwnProps declares optional boolean/u, 'a callable that changes a prop');
});

// Select's root is its callable, and Select.Root is another member of the export that takes the same props: its `label`
// is any node, so that `children` can name the field, while the callable's label is a node that renders something.
const alsoName = "{ label: Exclude<React.ReactNode, null | undefined | boolean>; 'aria-label'?: never } | { label?: never; 'aria-label': string }";
const alsoChildrenArm = "{ children: React.ReactNode; label?: React.ReactNode; 'aria-label'?: string }";
const alsoDeclarations = (rootProps = `Omit<ThingOwnProps, 'label'> & (${alsoName} | ${alsoChildrenArm})`) => `${header}export type ThingOwnProps = {
  label?: Exclude<React.ReactNode, null | undefined | boolean>;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
};
export type ThingProps = Omit<ThingOwnProps, 'label'> & (${alsoName});
export type ThingRootProps = ${rootProps};
export declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>> & {
  Root: React.ForwardRefExoticComponent<ThingRootProps & React.RefAttributes<HTMLDivElement>>;
};
`;

test('also checks the root\'s props against another member of the export, and only widen lets a prop differ there', () => {
  const widen = [{ member: 'Root', widen: ['label'] }];
  const fails = (declarations, pattern, label, options = { also: widen }) => assert.throws(() => extract({ declarations, ...options }),
    (error) => error instanceof ApiExtractionError && pattern.test(error.message), label);
  // Select.Root takes the same members; `label` is a supertype there. The check adds no data to the block.
  const api = extract({ declarations: alsoDeclarations(), also: widen });
  assert.deepEqual(api, extract({ declarations: alsoDeclarations() }), 'the check adds no data');
  assert.deepEqual(api.props, ['label', 'size', 'children']);
  // Without widen, the Root's wider label is a redeclaration, so widen is what admits it.
  fails(alsoDeclarations(), /Thing\.label: the exported Thing\.Root's props redeclare label as optional .*; ThingOwnProps declares optional /u, 'label is not listed to widen', { also: [{ member: 'Root' }] });
  // A Root that differs in any other way is deliberately incompatible and fails directly.
  fails(alsoDeclarations(`Omit<ThingOwnProps, 'label' | 'size'> & (${alsoName} | ${alsoChildrenArm})`), /Thing\.size: the exported Thing\.Root's props do not include size/u, 'a Root without a member');
  fails(alsoDeclarations(`Omit<ThingOwnProps, 'label' | 'size'> & { size?: 'sm' } & (${alsoName} | ${alsoChildrenArm})`), /Thing\.size: the exported Thing\.Root's props redeclare size as optional "sm" \| undefined; ThingOwnProps declares optional "md" \| "sm" \| undefined/u, 'a Root that redeclares a member');
  fails(alsoDeclarations(`Omit<ThingOwnProps, 'label' | 'size'> & { size: 'sm' | 'md' } & (${alsoName} | ${alsoChildrenArm})`), /Thing\.size: the exported Thing\.Root's props redeclare size as required /u, 'a Root that makes a member required');
  // The widened member keeps its presence and optionality.
  fails(alsoDeclarations(`Omit<ThingOwnProps, 'label'> & { label: React.ReactNode; children?: React.ReactNode }`), /Thing\.label: the exported Thing\.Root's props change the optionality of label as required /u, 'a Root whose label is required');
  fails(alsoDeclarations(`Omit<ThingOwnProps, 'label'> & (${alsoName} | { children: React.ReactNode; 'aria-label'?: string })`), /Thing\.label: the exported Thing\.Root's props do not include label/u, 'a Root arm without label');
  // Widening is checked on the arms: the children arm cannot narrow label, though the union of the arms still takes everything.
  const narrowed = alsoDeclarations(`Omit<ThingOwnProps, 'label'> & (${alsoName} | { children: React.ReactNode; label?: string; 'aria-label'?: string })`);
  fails(narrowed, /Thing\.label: no arm of the exported Thing\.Root's props takes label as ThingOwnProps declares it, optional .*; label may widen there, never narrow/u, 'a children arm that narrows label');
  fails(alsoDeclarations(`Omit<ThingOwnProps, 'label'> & (${alsoName} | { children: React.ReactNode; label?: React.ReactElement; 'aria-label'?: string })`), /no arm of the exported Thing\.Root's props takes label/u, 'a children arm whose label is another type');
  // widen is a stated difference, not a switch: it must name a declared prop, and a prop that does not differ must not be listed.
  fails(alsoDeclarations(), /Thing\.Root: widen names nope, which ThingOwnProps does not declare/u, 'a widen that names no prop', { also: [{ member: 'Root', widen: ['nope'] }] });
  fails(alsoDeclarations(), /Thing\.size: size is listed to widen on Thing\.Root, whose props declare it as optional .*, the type ThingOwnProps declares; remove it from widen/u, 'a widen that is not needed', { also: [{ member: 'Root', widen: ['label', 'size'] }] });
  fails(alsoDeclarations('ThingProps'), /Thing\.label: no arm of the exported Thing\.Root's props takes label as ThingOwnProps declares it, optional .*\(if Thing\.Root declares it as ThingOwnProps does, remove it from widen\)/u, 'a Root that does not widen');
  // The mapping is checked as well: a member the export lacks, the root part itself, a repeat, and a name that is not a member.
  fails(alsoDeclarations(), /Thing\.Rot: the exported Thing has no Rot part/u, 'a missing member', { also: [{ member: 'Rot' }] });
  fails(alsoDeclarations(), /Thing\.Root: Root is named twice in also/u, 'a member named twice', { also: [{ member: 'Root' }, { member: 'Root' }] });
  fails(alsoDeclarations(), /Thing\.Root: Root is the root part, whose props are read in also/u, 'the root part', { also: [{ member: 'Root' }], part: 'Root' });
  fails(alsoDeclarations(), /Thing: also names an export member, such as Root; not root/u, 'a name that is not a member', { also: [{ member: 'root' }] });
  fails(alsoDeclarations(), /Thing\.Root: widen lists each prop once, by name/u, 'a widen listing a prop twice', { also: [{ member: 'Root', widen: ['label', 'label'] }] });
  // A defaults read still reads the root's source alone.
  const source = "import { forwardRef } from 'react';\nexport const Thing = forwardRef(function Thing({ label, size = 'md', children }: Record<string, unknown>) { return [label, size, children]; });\n";
  assert.deepEqual(extract({ declarations: alsoDeclarations(), source, also: widen }).defaults, { size: 'md' });
});

test('also reaches the extraction through deriveApis, and the packed declarations through the same mapping', async () => {
  mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
  const root = mkdtempSync(join(packageRoot, 'build', 'derived-also-'));
  try {
    const declarationRoot = join(root, 'ts');
    const repositoryRoot = join(root, 'repository');
    mkdirSync(declarationRoot);
    mkdirSync(join(repositoryRoot, 'packages/react/src'), { recursive: true });
    writeFileSync(join(repositoryRoot, 'packages/react/src/thing.ts'), "import { forwardRef } from 'react';\nexport const Thing = forwardRef(function Thing({ label, size = 'md', children }: Record<string, unknown>) { return [label, size, children]; });\n");
    const derive = (rootProps, widen = ['label']) => {
      writeFileSync(join(declarationRoot, 'thing.d.ts'), alsoDeclarations(rootProps));
      return deriveApis({ packageRoot: join(root, 'package'), repositoryRoot, declarationRoot, components: [{ slug: 'thing', name: 'Thing', source: 'packages/react/src/thing.ts', also: [{ member: 'Root', widen }] }] });
    };
    assert.deepEqual((await derive()).get('thing').api.defaults, { size: 'md' });
    // An incompatible Select.Root fails the derivation: `also` is not silently dropped on the way to the extractor.
    await assert.rejects(derive(`Omit<ThingOwnProps, 'label' | 'size'> & (${alsoName} | ${alsoChildrenArm})`), /Thing\.size: the exported Thing\.Root's props do not include size/u);
    await assert.rejects(derive(undefined, []), /Thing\.label: the exported Thing\.Root's props redeclare label/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  // Every field an entry sets reaches the extractor, whichever caller maps it (the committed outputs and the packed declarations).
  const entry = { slug: 'thing', name: 'Thing', part: 'Root', callable: 'list', also: [{ member: 'Root', widen: ['label'] }], parts: { item: 'Item' }, source: 'packages/react/src/thing.ts' };
  assert.deepEqual(extractionComponent(entry, { declarations: 'd.ts' }), { name: 'Thing', part: 'Root', callable: 'list', also: entry.also, parts: entry.parts, declarations: 'd.ts' });
  assert.deepEqual(DERIVED_API_COMPONENTS.map(({ slug, name, source: _source, ...rest }) => Object.keys(rest).filter((key) => !['part', 'callable', 'also', 'parts'].includes(key))), DERIVED_API_COMPONENTS.map(() => []), 'an entry sets no field the extractor is not given');
});

test('a part assigned in a wrapper is assigned once, to the returned const, as a component', () => {
  const read = (statics, options = {}) => extract({
    declarations: callableDeclarations,
    source: callableSource({ before: options.before ?? '', inside: options.inside ?? '', statics, after: options.after ?? '' }),
    parts: { item: 'Item' },
  });
  const item = `Thing.Item = forwardRef(${callableItem});`;
  assert.deepEqual(read(item).partApis.item.defaults, { tone: 'quiet' });
  const cases = [
    ['a part assigned twice', `${item}\n  ${item}`, {}, /Thing: the wrapper assigns Thing\.Item twice; /u],
    ['a part on a const that is not returned', `${item}\n  other.Item = forwardRef(${callableItem});`, { inside: 'const other = forwardRef(function Other() { return null; });' }, /Thing: the wrapper assigns other\.Item, but parts attach only to the returned const Thing; /u],
    ['a computed part', `${item}\n  Thing['Group'] = forwardRef(${callableItem});`, {}, /Thing: the wrapper runs a statement that is not a displayName or part assignment to one of its consts; /u],
    ['an Object.assign of parts', `${item}\n  Object.assign(Thing, { Group: forwardRef(${callableItem}) });`, {}, /Thing: the wrapper runs a statement that is not a displayName or part assignment to one of its consts; /u],
    ['a part named in lower case', `${item}\n  Thing.render = forwardRef(${callableItem});`, {}, /Thing: the wrapper assigns Thing\.render, which is neither displayName nor a part named in PascalCase; /u],
    ['a part that is an arrow', 'Thing.Item = () => null;', {}, /Thing: the wrapper assigns Thing\.Item something other than a forwardRef or memo call, one of its consts, or a top-level function or const; /u],
    ['a part that is a literal', 'Thing.Item = 5;', {}, /Thing: the wrapper assigns Thing\.Item something other than a forwardRef or memo call, one of its consts, or a top-level function or const; /u],
    ['a part that is a conditional', 'Thing.Item = replacement ? Thing : Thing;', {}, /Thing: the wrapper assigns Thing\.Item something other than a forwardRef or memo call, one of its consts, or a top-level function or const; /u],
    ['a part that is a call to something else', 'Thing.Item = register();', { before: 'declare function register(): never;\n' }, /Thing\.Item: register is not React's forwardRef or memo; a component's defaults/u],
    ['a part named by a name that is not a component', 'Thing.Item = Count;', { before: 'const Count = 5;\n' }, /Thing\.Item: Count must be a function, forwardRef, or memo call/u],
    ['a part named by a name that is not top-level', 'Thing.Item = Missing;', {}, /Thing\.Item: Missing is not a top-level function declaration or const in the component's source/u],
    ['a part that wraps itself', 'Thing.Item = Loop;', { before: 'const Loop = memo(Loop);\n' }, /Thing\.Item: Loop wraps itself/u],
  ];
  for (const [label, statics, options, pattern] of cases) {
    const text = callableSource({ before: options.before ?? '', inside: options.inside ?? '', statics });
    assert.throws(() => extract({ declarations: callableDeclarations, source: text, parts: { item: 'Item' } }), (error) => error instanceof ApiExtractionError && pattern.test(error.message), label);
  }
  // A part written to later is not the part the extraction read.
  assert.throws(() => read(item, { after: 'Thing.Item = replacement as typeof Thing.Item;\n' }), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u);
  assert.throws(() => read(item, { after: 'Object.assign(Thing, { Item: replacement });\n' }), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u);
  assert.throws(() => read(`${item}`, { inside: '', after: "Object.defineProperty(Thing, 'Item', { value: replacement });\n" }), /Thing: the source writes to Thing beyond/u);
});

test('a part cannot be replaced through an alias of the component', () => {
  const declarations = callableDeclarations;
  const item = `Thing.Root = Thing;\n  Thing.Item = forwardRef(${callableItem});`;
  const read = (after, before = '') => extract({ declarations, source: callableSource({ before, statics: item, after }), parts: { item: 'Item' } });
  const aliased = (name) => ({
    ...writeForms(name, 'Item'),
    'an Object.assign': `Object.assign(${name}, { Item: replacement });`,
    'an Object.defineProperty': `Object.defineProperty(${name}, 'Item', { value: replacement });`,
    'a delete': `delete (${name} as { Item?: unknown }).Item;`,
    'a displayName': `${name}.displayName = label;`,
  });
  const through = /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u;
  // An alias is a variable that takes the component\'s value, however it is introduced and however many times it is passed on.
  const aliases = {
    'a const alias': 'const alias = Thing;\n',
    'a const alias through an assertion': 'const alias = Thing as unknown as { Item: unknown };\n',
    'a const alias through a satisfies': 'const alias = (Thing satisfies unknown) as { Item: unknown };\n',
    'a let alias assigned later': 'let alias: unknown;\nalias = Thing;\n',
    'a chain of aliases': 'const first = Thing;\nconst second = first;\nconst alias = second;\n',
  };
  const cases = Object.entries(aliases).flatMap(([setup, declaration]) => Object.entries(aliased('alias')).map(([label, statement]) => [
    `${setup}: ${label}`, () => read(`${declaration}${statement}\n`, 'declare const label: string;\n'), through,
  ]));
  assert.deepEqual(accepted(cases), []);
  // An alias is refused even when it only reads: no scan follows where a component goes once it is a value. A variable that is not the component writes nothing.
  assert.throws(() => read("const alias = Thing;\nvoid alias.Item;\n"), /Thing: the source uses Thing as a value, which could hand an alias of the component to code that replaces a part; /u);
  assert.deepEqual(read("let other: unknown;\nother = replacement;\nObject.assign({}, { a: 1 });\n").partApis.item.defaults, { tone: 'quiet' });
  // The same holds for a component read without a wrapper, and for a compound.
  const plain = (statement) => `import { forwardRef } from 'react';\ndeclare const replacement: unknown;\nexport const Thing = forwardRef(${callableRender});\nconst alias = Thing;\n${statement}\n`;
  assert.throws(() => extract({ declarations: ownProps("  size?: 'sm' | 'md';"), source: plain('alias.render = replacement;') }), /Thing: the source writes to Thing, which the component's defaults are read through/u);
  const compound = (statement) => `import { forwardRef } from 'react';\ndeclare const replacement: unknown;\nconst ThingRoot = forwardRef(${callableRender});\nexport const Thing = Object.freeze({ Root: ThingRoot });\nconst alias = Thing;\n${statement}\n`;
  assert.throws(() => extract({ declarations: compoundDeclarations, part: 'Root', source: compound('Object.assign(alias, { Root: replacement });') }), /Thing\.Root: the source writes to the compound Thing after declaring it/u);
  assert.throws(() => extract({ declarations: compoundDeclarations, part: 'Root', source: compound('(alias as { Root: unknown }).Root = replacement;') }), /Thing\.Root: the source writes to the compound Thing after declaring it/u);
});

// Following every way a value moves is a losing game, so the extractor admits the component and its parts as a value
// only where they are rendered: as a JSX tag or the first argument of React's createElement. Everything else fails, whether
// or not it is a write, because it could hand the part to code that replaces what it renders (`value.render = ...`).
test('the component and its parts are values only where they are rendered', () => {
  const item = `Thing.Root = Thing;\n  Thing.Item = forwardRef(${callableItem});`;
  const prelude = [
    "import * as React from 'react';",
    "import { createElement } from 'react';",
    'declare function use(...values: unknown[]): void;',
    'declare function identity<T>(value: T): T;',
    'function rewrite(value: unknown) { (value as { render: unknown }).render = replacement; }',
    '',
  ].join('\n');
  const read = (after, { statics = item, before = prelude, inside = '', sourceName } = {}) => extract({
    declarations: callableDeclarations,
    source: callableSource({ before, inside, statics, after }),
    sourceName,
    parts: { item: 'Item' },
  });
  const value = /Thing: the source uses (?:Thing|other) as a value, which could hand an alias of the component to code that replaces a part; /u;
  const list = `${item}\n  Thing.List = Thing;`;
  // A part passed anywhere but into a render: a call's argument, a closure, an assertion, an optional chain, a generic, an
  // indirect call, a spread, a literal, a template, a comma. Each of these publishes a default the part no longer renders.
  const passed = [
    ['an argument', 'rewrite(Thing.Item);'],
    ['an argument of a closure', 'const run = () => rewrite(Thing.Item);\nrun();'],
    ['a closure that returns it', 'const get = () => Thing.Item;\nrewrite(get());'],
    ['an assertion', 'rewrite(Thing.Item as unknown);'],
    ['a satisfies', 'rewrite(Thing.Item satisfies unknown);'],
    ['a non-null assertion', 'rewrite(Thing.Item!);'],
    ['an angle-bracket assertion', 'rewrite(<unknown>Thing.Item);'],
    ['parentheses', 'rewrite((Thing.Item));'],
    ['an optional chain', 'rewrite(Thing?.Item);'],
    ['an optional chain through an assertion', 'rewrite((Thing as { Item: unknown })?.Item);'],
    ['a generic call', 'rewrite(identity(Thing.Item));'],
    ['an explicit type argument', 'identity<unknown>(Thing.Item);'],
    ['a call method', 'rewrite.call(null, Thing.Item);'],
    ['an apply', 'rewrite.apply(null, [Thing.Item]);'],
    ['a Reflect.apply', 'Reflect.apply(rewrite, null, [Thing.Item]);'],
    ['a spread', 'rewrite(...[Thing.Item]);'],
    ['an array literal', 'rewrite([Thing.Item]);'],
    ['an object literal', 'rewrite({ item: Thing.Item });'],
    ['a template literal', 'rewrite(`${Thing.Item}`);'],
    ['a comma expression', 'rewrite((0, Thing.Item));'],
    ['a variable', 'const held = Thing.Item;\nrewrite(held);'],
    ['a destructured part', 'const { Item: held } = Thing;\nrewrite(held);'],
    ['an element access', "rewrite(Thing['Item']);"],
    ['a second argument of createElement', "createElement('div', null, Thing.Item);"],
    ['a prop of createElement', "createElement('div', { as: Thing.Item });"],
    ['the component as a createElement child', "createElement('div', null, Thing);"],
    ['the component as an argument', 'rewrite(Thing);'],
    ['the component returned from a function', 'const get = () => Thing;\nrewrite(get());'],
  ];
  assert.deepEqual(accepted(passed.map(([label, after]) => [label, () => read(`${after}\n`), value])), []);
  // The same holds when the component is its own List (Thing.List = Thing, Menu's callable shape): the alias is the component.
  const aliased = [
    ['the alias passed on', 'rewrite(Thing.List);'],
    ['the alias held', 'const held = Thing.List;\nrewrite(held);'],
    ['a part through the alias passed on', 'rewrite(Thing.List.Item);'],
    ['a part through the alias and an assertion', 'rewrite((Thing.List as { Item: unknown }).Item);'],
    ['the alias destructured', 'const { Item: held } = Thing.List;\nrewrite(held);'],
    ['the alias in an object', 'rewrite({ list: Thing.List });'],
    ['the alias as a createElement child', "createElement('div', null, Thing.List);"],
  ];
  assert.deepEqual(accepted(aliased.map(([label, after]) => [label, () => read(`${after}\n`, { statics: list }), value])), []);
  // A write through the alias is a write to the component, and Object.assign through it names its target.
  for (const write of ['Thing.List.Item = replacement;', 'Object.assign(Thing.List, { Item: replacement });', "Reflect.set(Thing.List, 'Item', replacement);"]) {
    assert.throws(() => read(`${write}\n`, { statics: list }), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u, write);
  }
  // A non-returned wrapper const is a component too, and so is a part that names it.
  const sibling = { inside: 'const other = forwardRef(function Other() { return null; });', statics: `${item}\n  Thing.Section = other;` };
  assert.throws(() => read('rewrite(Thing.Section);\n', sibling), value, 'a part that names the sibling const');
  const holder = (body) => ({ ...sibling, inside: `${sibling.inside}\n  const holder = forwardRef(function Holder() { ${body} return null; });`, statics: `${sibling.statics}\n  Thing.Holder = holder;` });
  assert.throws(() => read('', holder('rewrite(other);')), value, 'a sibling const as an argument');
  assert.throws(() => read('', holder('const held = other; rewrite(held);')), value, 'a sibling const held in a variable');
  assert.deepEqual(read('', holder('createElement(other, {});')).partApis.item.defaults, { tone: 'quiet' }, 'a sibling const rendered');
  // A shadowing createElement is not React's, and neither is one imported from another module.
  const shadow = ["import * as React from 'react';", 'declare function use(...values: unknown[]): void;', 'function createElement(type: unknown) { use(type); }', ''].join('\n');
  assert.throws(() => read('createElement(Thing.Item);\n', { before: shadow }), value, 'a local createElement');
  const foreign = ["import { createElement } from './elsewhere.js';", 'declare function use(...values: unknown[]): void;', ''].join('\n');
  assert.throws(() => read('createElement(Thing.Item);\n', { before: foreign }), value, 'a createElement from another module');
  assert.throws(() => read('React.createElement(Thing.Item);\n', { before: ["import * as React from './elsewhere.js';", ''].join('\n') }), value, 'a React from another module');
  // What the rule admits: the component and its parts rendered through React's createElement, however it is imported, with
  // parentheses and an assertion around the first argument; a type query and an export; and the wrapper's own assignments.
  const rendered = [
    ['a named createElement', "createElement(Thing.Item, {});"],
    ['the namespace import', "React.createElement(Thing.Item, null);"],
    ['the component itself', "createElement(Thing, {});"],
    ['the alias', "createElement(Thing.List, {});"],
    ['a part through the alias', "createElement(Thing.List.Item, {});"],
    ['parentheses', "createElement((Thing.Item), {});"],
    ['an assertion', "createElement(Thing.Item as never, {});"],
    ['a type query', 'export type ThingItem = typeof Thing.Item;\nexport type ThingSelf = typeof Thing;\nexport type ThingList = typeof Thing.List;'],
    ['an export of the binding', 'export { Thing as OtherThing };'],
  ];
  for (const [label, after] of rendered) assert.deepEqual(read(`${after}\n`, { statics: list }).partApis.item.defaults, { tone: 'quiet' }, label);
  const renamed = ["import { createElement as h } from 'react';", "import React from 'react';", ''].join('\n');
  assert.deepEqual(read('h(Thing.Item, {});\nReact.createElement(Thing.Item, {});\n', { before: renamed }).partApis.item.defaults, { tone: 'quiet' }, 'a renamed createElement and the default import');
  // A sibling renders another sibling, as Menu's list, item and header do (createElement between wrapper consts).
  const menu = {
    before: prelude,
    inside: [
      'const Header = forwardRef(function Header() { return null; });',
      'const Row = forwardRef(function Row() { return createElement(Header, {}, createElement(Thing, {}), React.createElement(Other, {})); });',
      'const Other = forwardRef(function Other() { return createElement(Row, {}); });',
    ].join('\n  '),
    statics: `${item}\n  Thing.Header = Header;\n  Thing.Row = Row;`,
  };
  assert.deepEqual(read('', menu).partApis.item.defaults, { tone: 'quiet' }, 'siblings render one another');
  assert.throws(() => read('', { ...menu, inside: `${menu.inside}\n  const Leak = forwardRef(function Leak() { rewrite(Other); return null; });` }), /Thing: the source uses Other as a value/u, 'a sibling passed to a function');
  // JSX is the other render sink: a tag is admitted, an attribute value is not.
  const jsx = (after) => read(after, { sourceName: 'thing.tsx', statics: list });
  assert.deepEqual(jsx('export const view = <Thing.Item value="a" />;\nexport const nested = <div><Thing.List><Thing.List.Item value="b" /></Thing.List></div>;\n').partApis.item.defaults, { tone: 'quiet' }, 'JSX tags');
  assert.throws(() => jsx('export const view = <div as={Thing.Item} />;\n'), value, 'a JSX attribute');
  assert.throws(() => jsx('export const view = <div>{Thing.Item}</div>;\n'), value, 'a JSX child');
  // A frozen compound is held to the same rule.
  const compound = (statement) => `import { forwardRef, createElement } from 'react';\ndeclare function use(...values: unknown[]): void;\ndeclare const replacement: unknown;\nconst ThingRoot = forwardRef(${callableRender});\nexport const Thing = Object.freeze({ Root: ThingRoot });\n${statement}\n`;
  const frozen = /Thing\.Root: the source uses the compound Thing as a value, which could hand an alias of it to code that replaces a part/u;
  for (const statement of ['const alias = Thing;\nvoid alias;', 'const { Root: alias } = Thing;\nvoid alias;', 'use(Thing.Root);', 'use(Thing);', 'createElement("div", null, Thing);']) {
    assert.throws(() => extract({ declarations: compoundDeclarations, part: 'Root', source: compound(statement) }), frozen, statement);
  }
  for (const statement of ['export type ThingRootType = typeof Thing.Root;', 'createElement(Thing.Root, {});']) {
    assert.equal(extract({ declarations: compoundDeclarations, part: 'Root', source: compound(statement) }).defaults.size, 'md', statement);
  }
});

// Select finds the label a child names it by with `child.type === Select.Label`. A strict comparison yields a boolean and hands the
// part to nothing, so it is a value the rule admits; a loose one can coerce its operand, and every other place a part goes stays refused.
test('a part is also a value as an operand of === or !==, and no other use is admitted with it', () => {
  const item = `Thing.Root = Thing;\n  Thing.Item = forwardRef(${callableItem});`;
  const list = `${item}\n  Thing.List = Thing;`;
  const prelude = [
    "import * as React from 'react';",
    'declare const type: unknown;',
    'declare function use(...values: unknown[]): void;',
    'function rewrite(value: unknown) { (value as { render: unknown }).render = replacement; }',
    '',
  ].join('\n');
  const read = (after, { statics = list } = {}) => extract({ declarations: callableDeclarations, source: callableSource({ before: prelude, statics, after }), parts: { item: 'Item' } });
  const value = /Thing: the source uses Thing as a value, which could hand an alias of the component to code that replaces a part; /u;
  const compared = [
    ['a part against ===', 'export const isItem = type === Thing.Item;'],
    ['a part against !==', 'export const notItem = type !== Thing.Item;'],
    ['a part on the left', 'export const leftItem = Thing.Item === type;'],
    ['a part through parentheses and an assertion', 'export const wrapped = ((Thing.Item as unknown)) === type;'],
    ['the component itself', 'export const isThing = type === Thing;'],
    ['a part of the alias', 'export const isListItem = type === Thing.List.Item;'],
    ['the alias', 'export const isList = type === Thing.List;'],
    ['two parts', 'export const same = Thing.Item === Thing.List;'],
    ['a comparison that selects between literals', "export const which = type === Thing.Item ? 'item' : 'other';"],
    ['a comparison passed on', 'use(type === Thing.Item);'],
    ['a comparison in a function outside the wrapper', 'export function matches(child: { type: unknown }): boolean { return child.type === Thing.Item || child.type === Thing.List; }'],
    ['a recursive search, as Select\'s', 'export function find(children: unknown[]): boolean { return children.some((child) => React.isValidElement(child) && (child.type === Thing.Item ? true : find([]))); }'],
  ];
  for (const [label, after] of compared) assert.deepEqual(read(`${after}\n`).partApis.item.defaults, { tone: 'quiet' }, label);
  // Everything else still fails: the part handed to a call, kept, or returned by an expression that is not a strict comparison.
  const refused = [
    ['the part passed to a function', 'rewrite(Thing.Item);'],
    ['the alias passed to a function', 'rewrite(Thing.List);'],
    ['the component passed to a function', 'rewrite(Thing);'],
    ['a loose ==', 'export const loose = type == Thing.Item;'],
    ['a loose !=', 'export const looseNot = type != Thing.Item;'],
    ['the part after a strict comparison in a conditional', 'rewrite(type === Thing.Item ? Thing.Item : null);'],
    ['the part beside a comparison in an array', 'rewrite([type === Thing.Item, Thing.Item]);'],
    ['the part returned by ||', 'rewrite(type || Thing.Item);'],
    ['the part returned by &&', 'rewrite(type && Thing.Item);'],
    ['the part returned by ??', 'rewrite(type ?? Thing.Item);'],
    ['the part returned by a comparison that continues with ||', 'rewrite(type === Thing.Item || Thing.Item);'],
    ['the part concatenated', "use(Thing.Item + '');"],
    ['the part as a switch case', 'switch (type) { case Thing.Item: use(1); }'],
    ['the part as a comparison with instanceof', 'use(type instanceof (Thing.Item as never));'],
    ['the part of a relational comparison', 'use(type < (Thing.Item as never));'],
    ['the part held after a comparison', 'const held = Thing.Item;\nuse(type === held);'],
  ];
  assert.deepEqual(accepted(refused.map(([label, after]) => [label, () => read(`${after}\n`), value])), []);
  // A write is still a write: comparing a part does not make assigning one harmless.
  assert.throws(() => read('use(type === Thing.Item);\nThing.Item = replacement as never;\n'), /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u);
  // A frozen compound is held to the same rule.
  const compound = (statement) => `import { forwardRef } from 'react';\ndeclare const type: unknown;\ndeclare function use(...values: unknown[]): void;\nconst ThingRoot = forwardRef(${callableRender});\nexport const Thing = Object.freeze({ Root: ThingRoot });\n${statement}\n`;
  const frozen = /Thing\.Root: the source uses the compound Thing as a value, which could hand an alias of it to code that replaces a part/u;
  for (const statement of ['export const isRoot = type === Thing.Root;', 'export const notThing = type !== Thing;']) {
    assert.equal(extract({ declarations: compoundDeclarations, part: 'Root', source: compound(statement) }).defaults.size, 'md', statement);
  }
  for (const statement of ['export const loose = type == Thing.Root;', 'use(Thing.Root);', 'use(type || Thing.Root);']) {
    assert.throws(() => extract({ declarations: compoundDeclarations, part: 'Root', source: compound(statement) }), frozen, statement);
  }
});

// A module that imports itself holds its own component under a second name, so a write through that name cannot be seen.
test('a source that imports or requires itself fails extraction', () => {
  const read = (after, { before = '', sourceName } = {}) => extract({
    declarations: callableDeclarations,
    source: callableSource({ before, statics: `Thing.Root = Thing;\n  Thing.Item = forwardRef(${callableItem});`, after }),
    sourceName,
    parts: { item: 'Item' },
  });
  const replace = "forwardRef(function Replacement({ tone = 'loud' }: Record<string, unknown>) { return tone; })";
  const itself = (specifier) => new RegExp(`Thing: the source imports itself \\(${specifier.replaceAll('.', '\\.')}\\), which gives its own component a second name this scan does not follow`, 'u');
  // The repro: re-export under another name, import that name from the module, and replace the part.
  assert.throws(() => read(`export { Thing as Alias };\nimport { Alias } from './thing.js';\nAlias.Item = ${replace};\n`), itself('./thing.js'));
  assert.throws(() => read(`export { Thing as default };\nimport Alias from './thing.js';\nAlias.Item = ${replace};\n`), itself('./thing.js'));
  // Every spelling of the module's own path: with or without an extension, by its built names, and round about.
  for (const specifier of ['./thing', './thing.js', './thing.ts', './thing.mjs', './thing.d.ts', './sub/../thing.js']) {
    assert.throws(() => read(`import { Thing as Alias } from '${specifier}';\nvoid Alias;\n`), itself(specifier), specifier);
  }
  const forms = [
    ['a re-export', "export { Thing as Alias } from './thing.js';"],
    ['a star re-export', "export * from './thing.js';"],
    ['a type-only import', "import type { Thing as Alias } from './thing.js';"],
    ['a side-effect import', "import './thing.js';"],
    ['an import-equals', "import Alias = require('./thing.js');"],
    ['a dynamic import', "const loaded = await import('./thing.js');\nvoid loaded;"],
    ['a dynamic import in a function', "export async function load() { return import('./thing.js'); }"],
    ['a template dynamic import', 'const loaded = await import(`./thing.js`);\nvoid loaded;'],
    ['a require', "declare function require(name: string): { Thing: typeof Thing };\nconst loaded = require('./thing.js');\nvoid loaded;"],
  ];
  for (const [label, statement] of forms) assert.throws(() => read(`${statement}\n`), itself('./thing.js'), label);
  // A module named by an expression could be the source itself, so it fails too.
  assert.throws(() => read("const name = './thing' + '.js';\nconst loaded = await import(name);\nvoid loaded;\n"), /Thing: the source imports or requires a module by an expression, which may name the source itself; name it by a literal specifier/u, 'a computed dynamic import');
  assert.throws(() => read("declare function require(name: string): unknown;\nconst name = './thing.js';\nvoid require(name);\n"), /imports or requires a module by an expression/u, 'a computed require');
  // The source's own index module is also its directory.
  assert.throws(() => read("import { Thing as Alias } from '.';\nvoid Alias;\n", { sourceName: 'index.ts' }), /Thing: the source imports itself \(\.\)/u, 'a directory import of index');
  assert.throws(() => read("import { Thing as Alias } from './index.js';\nvoid Alias;\n", { sourceName: 'index.ts' }), itself('./index.js'), 'index by name');
  // Other modules, other directories, packages, and a sibling whose name merely starts with the source's are other modules.
  const others = "import { forwardRef as again } from 'react';\nimport { motion } from './thing-motion.js';\nimport { helper } from './helper.js';\nimport { far } from '../thing.js';\nimport { deep } from './thing/deep.js';\nimport type { Element } from 'react';\nvoid [again, motion, helper, far, deep];\nconst later = import('./other.js');\nvoid later;\n";
  assert.deepEqual(read(others).partApis.item.defaults, { tone: 'quiet' });
  assert.deepEqual(read("import { Thing as Alias } from '.';\nvoid Alias;\n").partApis.item.defaults, { tone: 'quiet' }, 'a directory import is not a thing.ts self import');
});

test('Object and Reflect members that write properties are only called directly, by name', () => {
  const item = `Thing.Root = Thing;\n  Thing.Item = forwardRef(${callableItem});`;
  const read = (after) => extract({ declarations: callableDeclarations, source: callableSource({ statics: item, after }), parts: { item: 'Item' } });
  const direct = /Thing: the source writes to Thing beyond the wrapper's displayName and part assignments; /u;
  const hidden = /Thing: the source reaches (?<spelling>[^ ]+) other than by calling Object or Reflect directly by name, as Object\.assign\(target, \.\.\.\); /u;
  // A direct call names its target, so the write scan sees it.
  for (const call of [
    "Object.assign(Thing, { Item: replacement });",
    "Object.defineProperty(Thing, 'Item', { value: replacement });",
    "Object.defineProperties(Thing, { Item: { value: replacement } });",
    "Object.setPrototypeOf(Thing, null);",
    "Reflect.set(Thing, 'Item', replacement);",
    "Reflect.defineProperty(Thing, 'Item', { value: replacement });",
    "Reflect.deleteProperty(Thing, 'Item');",
    "Reflect.setPrototypeOf(Thing, null);",
    "Reflect.set(Thing.Root, 'Item', replacement);",
  ]) assert.throws(() => read(`${call}\n`), direct, call);
  // A shadowing local named Object or Reflect is still read as the global: the call is a write whatever it is bound to.
  for (const call of [
    'const Object = { assign: (target: unknown) => target };\nObject.assign(Thing, { Item: replacement });',
    'const Reflect = { set: (target: unknown) => target };\nReflect.set(Thing, "Item", replacement);',
  ]) assert.throws(() => read(`${call}\n`), direct, call);
  // A mutator reached any other way hides its target, so it is refused wherever it is used and whatever it writes to.
  const spelled = [
    ['const assign = Object.assign;\nassign(Thing, { Item: replacement });', 'Object.assign'],
    ["const define = Object.defineProperty;\ndefine(Thing, 'Item', { value: replacement });", 'Object.defineProperty'],
    ['const define = Object.defineProperties;\ndefine(Thing, { Item: { value: replacement } });', 'Object.defineProperties'],
    ['const set = Object.setPrototypeOf;\nset(Thing, null);', 'Object.setPrototypeOf'],
    ["const set = Reflect.set;\nset(Thing, 'Item', replacement);", 'Reflect.set'],
    ["const define = Reflect.defineProperty;\ndefine(Thing, 'Item', { value: replacement });", 'Reflect.defineProperty'],
    ["Object['assign'](Thing, { Item: replacement });", 'Object[…]'],
    ["Object[`assign`](Thing, { Item: replacement });", 'Object[…]'],
    ["const key = 'assign';\nObject[key](Thing, { Item: replacement });", 'Object[…]'],
    ["Reflect['set'](Thing, 'Item', replacement);", 'Reflect[…]'],
    ['const { assign } = Object;\nassign(Thing, { Item: replacement });', 'Object'],
    ['const { set } = Reflect;\nset(Thing, "Item", replacement);', 'Reflect'],
    ['const O = Object;\nO.assign(Thing, { Item: replacement });', 'Object'],
    ['const R = Reflect;\nR.set(Thing, "Item", replacement);', 'Reflect'],
    ['use(Object);', 'Object'],
    ['globalThis.Object.assign(Thing, { Item: replacement });', 'globalThis.Object'],
    ['const { assign } = globalThis.Object;\nassign(Thing, { Item: replacement });', 'globalThis.Object'],
    ["globalThis['Object'].assign(Thing, { Item: replacement });", 'globalThis[…]'],
    ["const g = globalThis;\ng.Object.assign(Thing, { Item: replacement });", 'globalThis'],
    ['[Object.assign][0](Thing, { Item: replacement });', 'Object.assign'],
    ['Object.assign.call(null, Thing, { Item: replacement });', 'Object.assign'],
    ['const target = { assign: Object.assign };\ntarget.assign(Thing, { Item: replacement });', 'Object.assign'],
    // The Object constructor reached without naming it: the constructor of any plain object.
    ['({}).constructor.assign(Thing, { Item: replacement });', '….constructor.assign'],
    ["const plain = {};\nplain.constructor.defineProperty(Thing, 'Item', { value: replacement });", 'plain.constructor.defineProperty'],
    ["({})['constructor'].assign(Thing, { Item: replacement });", '…[…].assign'],
    ["({})['constructor']['assign'](Thing, { Item: replacement });", '…[…][…]'],
  ];
  for (const [statement, spelling] of spelled) {
    assert.throws(() => read(`declare function use(...values: unknown[]): void;\n${statement}\n`), (error) => error instanceof ApiExtractionError && hidden.exec(error.message)?.groups.spelling === spelling, statement);
  }
  // The component handed to a method of its own is a value like any other.
  assert.throws(() => read('Thing.assign(Thing, { Item: replacement });\n'), /Thing: the source uses Thing as a value/u, 'the component as a receiver');
  // The name alone is not the Object method: the source's own classes, maps and objects keep their assign, set and defineProperty.
  const own = [
    'class Selection { assign() {} defineProperty() {} setPrototypeOf() {} defineProperties() {} }\nnew Selection().assign();\nnew Selection().defineProperty();\nnew Selection().setPrototypeOf();\nnew Selection().defineProperties();',
    'const foo = { defineProperty: (_name: string) => 1, assign: (_value: object) => 2 };\nfoo.defineProperty("x");\nfoo.assign({});',
    'const map = new Map<string, number>();\nmap.set("a", 1);\nconst params = new URLSearchParams();\nparams.set("a", "b");\nvoid map.get("a");',
    'class Box { constructor(public value: number) {} assign(other: Box) { this.value = other.value; } }\nconst box = new Box(1);\nbox.assign(new Box(2));\nvoid box.constructor;',
  ];
  for (const statement of own) assert.deepEqual(read(`${statement}\n`).partApis.item.defaults, { tone: 'quiet' }, statement);
  // What reads and writes something else is untouched: other Object and Reflect members, and a mutator called on another target.
  const harmless = "const copy = Object.assign({}, { a: 1 });\nObject.defineProperty(copy, 'b', { value: 1 });\nvoid Object.keys(copy);\nvoid Reflect.get(copy, 'a');\nvoid Reflect.has(copy, 'a');\nconst freeze = Object.freeze;\nvoid freeze(copy);\n";
  assert.deepEqual(read(harmless).partApis.item.defaults, { tone: 'quiet' });
});

test('a part read through a top-level const or function is checked for writes like any component', () => {
  const read = (after, inside = '') => extract({
    declarations: callableDeclarations,
    source: callableSource({ before: callableBefore, inside, statics: 'Thing.Root = Thing;\n  Thing.Badge = ThingBadge;\n  Thing.Tag = ThingTag;', after }),
    parts: { badge: 'Badge', tag: 'Tag' },
  });
  assert.deepEqual(read('').partApis.tag.defaults, { label: 'Tag' });
  const through = (name) => new RegExp(`Thing: the source writes to ${name}, which the component's defaults are read through, beyond a literal displayName assignment; `, 'u');
  assert.deepEqual(read("ThingTag.displayName = 'Tag';\n").partApis.tag.defaults, { label: 'Tag' }, 'a literal displayName write stays allowed');
  assert.throws(() => read('(ThingTag as { render?: unknown }).render = replacement;\n'), through('ThingTag'));
  assert.throws(() => read('const alias = ThingTag;\n(alias as { render?: unknown }).render = replacement;\n'), through('ThingTag'));
  assert.throws(() => read('Object.assign(ThingTag, { render: replacement });\n'), through('ThingTag'));
});

test('derived API documents are validated, written, checked, pruned, and merged into their records', async () => {
  mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
  const root = mkdtempSync(join(packageRoot, 'build', 'derived-apis-'));
  try {
    const declarationRoot = join(root, 'ts');
    const repositoryRoot = join(root, 'repository');
    const fixturePackage = join(root, 'package');
    mkdirSync(declarationRoot);
    mkdirSync(join(repositoryRoot, 'packages/react/src'), { recursive: true });
    writeFileSync(join(declarationRoot, 'thing.d.ts'), ownProps(`  variant?: 'primary' | 'neutral';
  onActivate?: (event: ThingEvent) => void;`, event));
    writeFileSync(join(repositoryRoot, 'packages/react/src/thing.ts'), "export function Thing({ variant = 'primary', onActivate }: { variant?: string; onActivate?: () => void }) { return [variant, onActivate]; }\n");
    const components = [{ slug: 'thing', name: 'Thing', source: 'packages/react/src/thing.ts' }];
    const documents = await deriveApis({ packageRoot: fixturePackage, repositoryRoot, declarationRoot, components });
    const document = documents.get('thing');
    assert.deepEqual({ ...document, api: undefined }, {
      schema: 'muxui-derived-api-v1',
      generatedFrom: 'packages/react/src/thing.ts',
      component: 'muxui:component:thing',
      binding: 'web.react',
      export: 'Thing',
      api: undefined,
    });
    assert.deepEqual(document.api.defaults, { variant: 'primary' });
    assert.deepEqual(Object.keys(document.api.types), ['ThingEvent', 'ThingPointer']);

    const check = () => syncDerivedApis({ packageRoot: fixturePackage, documents, checking: true });
    await assert.rejects(check(), /MUXUI_REACT_GENERATED_DRIFT: api\/thing\.json$/u);
    await syncDerivedApis({ packageRoot: fixturePackage, documents, checking: false });
    await check();
    // --list-outputs runs no tsc and reads the committed documents back.
    assert.deepEqual(await deriveApis({ packageRoot: fixturePackage, repositoryRoot, components }), documents);
    writeFileSync(join(fixturePackage, 'api/stale.json'), '{}\n');
    await assert.rejects(check(), /api\/stale\.json is not a derived API output/u);
    await syncDerivedApis({ packageRoot: fixturePackage, documents, checking: false });
    assert.deepEqual(readdirSync(join(fixturePackage, 'api')), ['thing.json']);

    const thing = { id: 'muxui:component:thing', anatomy: ['root', 'label'], bindings: { 'web.react': { strategy: 'direct' } } };
    assert.deepEqual(withDerivedApi(thing, documents).bindings['web.react'].api, { ...document.api, parts: ['root', 'label'] });
    const other = { id: 'muxui:component:other', anatomy: ['root'], bindings: {} };
    assert.equal(withDerivedApi(other, documents), other);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('derived part APIs are validated across blocks: one type name has one definition, and the document merges under the anatomy', async () => {
  mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
  const root = mkdtempSync(join(packageRoot, 'build', 'derived-parts-'));
  try {
    const declarationRoot = join(root, 'ts');
    const repositoryRoot = join(root, 'repository');
    mkdirSync(declarationRoot);
    mkdirSync(join(repositoryRoot, 'packages/react/src'), { recursive: true });
    const declarations = (partTone) => `${header}${partTone}
export type ThingTone = 'quiet' | 'loud';
export interface ThingOwnProps { tone?: ThingTone; }
export interface ThingItemOwnProps { tone?: PartTone; }
export interface ThingProps extends ThingOwnProps, React.HTMLAttributes<HTMLDivElement> {}
export interface ThingItemProps extends ThingItemOwnProps, React.HTMLAttributes<HTMLDivElement> {}
export declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLDivElement>> & {
  Item: React.ForwardRefExoticComponent<ThingItemProps & React.RefAttributes<HTMLDivElement>>;
};
`;
    // An imported type named ThingTone is a second Mux UI-owned type of that name, in the part's block only.
    writeFileSync(join(declarationRoot, 'other.d.ts'), "export type ThingTone = 'a' | 'b';\n");
    const components = [{ slug: 'thing', name: 'Thing', source: 'packages/react/src/thing.ts', parts: { item: 'Item' } }];
    const derive = (partTone, itemDefault) => {
      writeFileSync(join(repositoryRoot, 'packages/react/src/thing.ts'), `import { forwardRef } from 'react';
export const Thing = (() => {
  const Thing = forwardRef(function Thing({ tone = 'quiet' }: Record<string, unknown>) { return tone; });
  Thing.Item = forwardRef(function ThingItem({ tone = '${itemDefault}' }: Record<string, unknown>) { return tone; });
  return Thing;
})();
`);
      writeFileSync(join(declarationRoot, 'thing.d.ts'), declarations(partTone));
      return deriveApis({ packageRoot: join(root, 'package'), repositoryRoot, declarationRoot, components });
    };
    // The same type under another name is no conflict; the same name with two definitions is one.
    const same = (await derive('type PartTone = ThingTone;', 'loud')).get('thing');
    assert.deepEqual(Object.keys(same.api.partApis.item.types), ['PartTone', 'ThingTone']);
    assert.deepEqual(same.api.partApis.item.types.ThingTone, same.api.types.ThingTone);
    await assert.rejects(derive("import type { ThingTone as PartTone } from './other.js';", 'a'), /api\/partApis\/item\/types\/ThingTone is defined differently from \$\/api\/types\/ThingTone/u);

    // The merged record carries the part APIs under its own anatomy parts, and nowhere else.
    const thing = { id: 'muxui:component:thing', anatomy: ['root', 'item'], bindings: { 'web.react': { strategy: 'direct' } } };
    assert.deepEqual(withDerivedApi(thing, new Map([['thing', same]])).bindings['web.react'].api.partApis, same.api.partApis);
    assert.throws(() => withDerivedApi({ ...thing, anatomy: ['root'] }, new Map([['thing', same]])), /partApis\/item is not a part of the component anatomy/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Button derives exactly ButtonOwnProps; the native attributes ButtonProps passes through stay out', () => {
  const { api } = JSON.parse(readFileSync(resolve(packageRoot, 'api/button.json'), 'utf8'));
  assert.deepEqual(api.props, ['disabled', 'pending', 'showTextWhileLoading', 'variant', 'size', 'icon', 'trailingIcon', 'iconOnly']);
  assert.deepEqual(api.events, ['activate']);
  // Item 8: disabled and pending have no Mux UI default, and the host type default is ignored.
  assert.deepEqual(api.defaults, { showTextWhileLoading: false, variant: 'primary', size: 'md' });
  const declarations = readFileSync(resolve(packageRoot, 'generated/button.d.ts'), 'utf8');
  // ButtonProps leaves iconOnly to Button's own type, which adds it with the icon and label it requires.
  assert.match(declarations, /export interface ButtonProps extends Omit<ButtonOwnProps, 'iconOnly'>, Omit<ButtonHTMLAttributes<HTMLButtonElement>/u);
  for (const passthrough of ['children', 'className', 'style']) {
    assert.match(declarations, new RegExp(`\\n\\s+${passthrough}\\?:`, 'u'), `ButtonProps declares ${passthrough}`);
    assert.equal(api.props.includes(passthrough), false, `${passthrough} is not a derived prop`);
  }
});
