import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CommandPalette } from '@muxui/react';
import { ComponentDocs } from '../.storybook/component-docs-page.mjs';
import manifest from '../.storybook/generated/manifest.mjs';
import { currentSurface } from '../../../packages/react/test/support/current-surface.mjs';
import { STORY_API_PARTS, argTypesForBinding, storyApi, storyApiBlocks } from '../src/storybook-factory.mjs';

// The typed reference on every family Docs page (Decision 0031). What the page should show is read here straight from
// the committed declaration reference, the catalog and the package manifest, never from the projection under test, and
// computed with this file's own grouping, so a page that drops, adds or alters a row fails.
const h = React.createElement;
const repositoryRoot = resolve(import.meta.dirname, '../../..');
const { JSDOM } = createRequire(resolve(repositoryRoot, 'packages/react/package.json'))('jsdom');
const catalog = createRequire(import.meta.url)('@muxui/catalog');
const readJson = (path) => JSON.parse(readFileSync(resolve(repositoryRoot, path), 'utf8'));
const packageName = readJson('packages/react/package.json').name;
const inventory = readJson('packages/react/reference/inventory.json');
const ownerFile = (owner) => readJson(`packages/react/reference/${inventory.owners[owner]}`);

const blocks = {
  Title: () => h('h1', null, 'Title'),
  Primary: () => h('div', { 'data-block': 'primary' }),
  Controls: () => h('div', { 'data-block': 'controls' }),
  Source: ({ code }) => h('pre', null, code),
  Markdown: ({ children }) => h('div', { 'data-block': 'markdown' }, children),
  Anchor: 'a',
};

const slugOf = (family) => family.replace(/([a-z])([A-Z])/gu, '$1-$2').toLowerCase();
const specifier = (key) => key === '.' ? packageName : `${packageName}${key.slice(1)}`;
const importOf = (name, kind, key) => `import ${kind === 'type' ? 'type ' : ''}{ ${name} } from '${specifier(key)}';`;
/** A finite value as the page writes it: a string in single quotes, anything else as JSON. */
const literal = (value) => typeof value === 'string' ? `'${value}'` : JSON.stringify(value);
const texts = (nodes) => [...nodes].map((node) => node.textContent);

/** The Docs entry of a family: the one its generated story module embeds. */
async function entryOf({ family, tranche }) {
  const { default: meta } = await import(`../.storybook/generated/${tranche.replaceAll('.', '-').toLowerCase()}-${slugOf(family)}.stories.mjs`);
  return meta.parameters.muxuiReference;
}

const pageOf = (entry) => new JSDOM(renderToStaticMarkup(h(ComponentDocs, { entry, blocks }))).window.document;

/** The family's artifact and the binding the catalog gives its React API. */
function catalogOf(family) {
  const { artifact } = catalog.getArtifact({ id: `muxui:component:${slugOf(family)}`, platform: 'web.react', detail: 'full' }).data;
  return { artifact, api: artifact.bindings['web.react'].api };
}

/** Whether a family's catalog still lists its API by hand: a derived (executed) family carries `propDetails`, an authored one does not. */
const isAuthored = (api) => api.propDetails === undefined;

/** The owner of a family's own export: the file the inventory keeps its declarations in. */
function ownerOf(family) {
  return inventory.entries.flatMap((entry) => entry.exports ?? []).find(({ name }) => name === family).owner;
}

/** Every export the inventory gives `owner`, with the record the owner's file holds for it. */
function ownedExports(owner) {
  const file = ownerFile(owner);
  return {
    file,
    exports: inventory.entries.flatMap((entry) => (entry.exports ?? []).map((item) => ({ ...item, entry: entry.key })))
      .filter((item) => item.owner === owner)
      .map((item) => ({
        ...item,
        record: item.kind === 'type' ? null : file.exports.find(({ name, entry }) => name === item.name && entry === item.entry),
      })),
  };
}

/**
 * How an alternative is named in the "Applies when" column, from its members alone: the member the alternatives tell apart
 * by disjoint finite values, else the members only this one requires, else `otherwise`. Written here, not read from the page.
 */
function alternativeName(alternatives, index) {
  const own = alternatives[index];
  const byName = alternatives.map(({ members }) => new Map(members.map((member) => [member.name, member])));
  for (const member of own.members) {
    if (member.never === true || member.values === undefined) continue;
    const siblings = byName.map((map) => map.get(member.name));
    if (siblings.some((sibling) => sibling === undefined || sibling.never === true || sibling.values === undefined || sibling.values.length === 0)) continue;
    const every = siblings.flatMap((sibling) => sibling.values);
    if (new Set(every).size === every.length) return `${member.name} = ${member.values.map(literal).join(' | ')}`;
  }
  const only = own.members.filter((member) => member.optional !== true && member.never !== true && byName.some((map, other) => {
    const sibling = map.get(member.name);
    return other !== index && (sibling === undefined || sibling.optional === true || sibling.never === true);
  }));
  return only.length > 0 ? `requires ${only.map(({ name }) => name).join(', ')}` : 'otherwise';
}

/** The names of all the alternatives of a part; two that read alike are numbered. */
function alternativeNames(alternatives) {
  const names = alternatives.map((_, index) => alternativeName(alternatives, index));
  return names.map((name, index) => names.indexOf(name) === names.lastIndexOf(name) ? name : `${name} (${index + 1})`);
}

/**
 * What a part's table must show: its columns, and per group its label, rows (with the "Applies when" cell), closing rows and
 * the order they come in, from the part's members and alternatives alone. A member declared `never` is no row, and a group
 * ends with its closing rows: what it declares `never` ("not allowed"), then what only its siblings declare ("not declared").
 */
function expectedTable(part) {
  const alternatives = part.alternatives ?? [];
  const row = (member, applies) => ({
    name: member.name,
    applies,
    state: member.optional === true ? 'optional' : 'required',
    type: member.type,
    values: member.values !== undefined && member.values.map(literal).join(' | ') !== member.type ? member.values.map(literal).join(' | ') : null,
    doc: member.doc ?? '',
  });
  const refText = (ref) => ref === undefined ? null : ref === null ? 'none declared' : ref.never === true ? `not allowed, ${ref.required === true ? 'ref: never' : 'ref?: never'}` : ref.type;
  const nativeText = (natives) => natives === undefined ? null : natives.map(({ type, omit }) => `${type}${omit?.length > 0 ? ` except ${omit.join('')}` : ''}`).join('');
  const group = (label, members, applies, notDeclared, ref, native) => {
    const rows = members.filter(({ never }) => never !== true).map((member) => row(member, applies));
    const notAllowed = members.filter(({ never }) => never === true).map(({ name }) => name);
    const closing = [
      ...(notAllowed.length > 0 ? [{ state: 'not allowed', names: notAllowed }] : []),
      ...(notDeclared.length > 0 ? [{ state: 'not declared', names: notDeclared }] : []),
    ];
    return { label, rows, closing, order: [...(label === null ? [] : ['group']), ...rows.map(() => 'row'), ...closing.map(() => 'closing')], ref, native };
  };
  if (alternatives.length === 0) return { columns: 5, groups: [group(null, part.members ?? [], null, [], null, null)] };
  const declared = [...new Set(alternatives.flatMap(({ members }) => members.map(({ name }) => name)))];
  const names = alternativeNames(alternatives);
  return {
    columns: 6,
    groups: [
      ...((part.members ?? []).length > 0 ? [group('Common', part.members, 'always', [], null, null)] : []),
      ...alternatives.map(({ members, ref, natives }, index) => group(
        names[index], members, names[index], declared.filter((name) => !members.some((member) => member.name === name)), refText(ref), nativeText(natives),
      )),
    ],
  };
}

const cellsOf = (row) => [...row.children].filter((cell) => cell.localName === 'th' || cell.localName === 'td');
const columnSpan = (cell) => Number(cell.getAttribute('colspan') ?? 1);
/** How many columns a table row spans: its cells, each counted by its colspan. */
const spanOf = (row) => cellsOf(row).reduce((total, cell) => total + columnSpan(cell), 0);
/** The column a cell starts in, counting the colspans before it. */
const startOf = (row, cell) => cellsOf(row).slice(0, cellsOf(row).indexOf(cell)).reduce((total, other) => total + columnSpan(other), 0);

/** The key a body cell carries for the header word it answers to; the first column (Prop) holds the name in a row header. */
const cellKeys = { 'Applies when': 'applies', Type: 'type', Required: 'required', Default: 'default', Description: 'description' };

/**
 * The table a part shows, read the way a reader sees it: the words of its header, the label of each group, the words in each
 * cell, the order of the rows, and how many columns every row spans. Every cell is read from under the header it sits in
 * (colspans counted), and must carry the key of that header, so a cell moved to another column is a difference. A cell that
 * is missing reads as null, so the page's difference is reported and nothing here throws.
 */
function renderedTable(partNode) {
  const table = partNode.querySelector('table.muxui-docs-table');
  const headRow = table?.querySelector('thead tr');
  const head = headRow === null || headRow === undefined ? null : { words: cellsOf(headRow).map((cell) => cell.textContent), span: spanOf(headRow) };
  const requiredAt = head === null ? -1 : head.words.indexOf('Required');
  const starts = headRow === null || headRow === undefined ? [] : cellsOf(headRow).map((cell) => startOf(headRow, cell));
  /** The cell of a row that starts in the column the header `word` names: what a reader finds under that header. */
  const under = (tr, word) => {
    const column = head === null ? -1 : head.words.indexOf(word);
    return column < 0 ? undefined : cellsOf(tr).find((cell) => startOf(tr, cell) === starts[column]);
  };
  const keyOf = (cell) => cell === undefined ? 'nothing' : cell.getAttribute('data-cell') ?? (cell.localName === 'th' ? 'the name' : 'an unnamed cell');
  const layout = [];
  const groups = [...(table?.querySelectorAll('tbody') ?? [])].map((body) => {
    const trs = [...body.children].filter((child) => child.localName === 'tr');
    const kind = (tr) => tr.classList.contains('muxui-docs-group') ? 'group' : tr.classList.contains('muxui-docs-closing') ? 'closing' : tr.hasAttribute('data-prop') ? 'row' : 'other';
    const header = trs.find((tr) => kind(tr) === 'group');
    const refs = [...(header?.querySelectorAll('.muxui-docs-group-ref') ?? [])].map((node) => node.textContent);
    for (const tr of trs) {
      const at = `${partNode.getAttribute('data-part')} ${kind(tr) === 'group' ? `group ${header?.querySelector('th')?.firstChild?.textContent}` : kind(tr) === 'closing' ? 'closing row' : `row ${tr.getAttribute('data-prop')}`}`;
      if (head !== null && spanOf(tr) !== head.span) layout.push(`${at} spans ${spanOf(tr)} columns, the table has ${head.span}`);
      if (head === null) continue;
      if (kind(tr) === 'row') {
        // A row answers to every header: the name under Prop, then each cell under the word it carries the key of.
        for (const word of head.words) {
          const expectedKey = word === 'Prop' ? 'the name' : cellKeys[word];
          if (keyOf(under(tr, word)) !== expectedKey) layout.push(`${at} has ${keyOf(under(tr, word))} under ${word}, expected ${expectedKey}`);
        }
      }
      if (kind(tr) === 'group' && (cellsOf(tr).length !== 1 || cellsOf(tr)[0].localName !== 'th' || startOf(tr, cellsOf(tr)[0]) !== 0)) layout.push(`${at} is not one heading cell from the first column`);
      if (kind(tr) === 'closing') {
        // The names fill the columns before Required, the state sits under Required, and Default and Description stay empty.
        const state = tr.querySelector('td[data-cell="required"]');
        if (state === null || startOf(tr, state) !== requiredAt) layout.push(`${at} puts its state in column ${state === null ? 'none' : startOf(tr, state)}, under ${requiredAt}`);
        if (cellsOf(tr)[0] === undefined || startOf(tr, cellsOf(tr)[0]) !== 0 || keyOf(under(tr, 'Prop')) !== 'an unnamed cell') layout.push(`${at} does not start its names in the first column`);
        for (const word of ['Default', 'Description']) {
          const cell = under(tr, word);
          if (keyOf(cell) !== 'an unnamed cell' || cell.textContent !== '') layout.push(`${at} has ${keyOf(cell)}${cell === undefined ? '' : ` "${cell.textContent}"`} under ${word}, expected an empty cell`);
        }
      }
    }
    return {
      label: header === undefined ? null : header.querySelector('th')?.firstChild?.textContent ?? null,
      rows: trs.filter((tr) => kind(tr) === 'row').map((row) => ({
        name: under(row, 'Prop')?.querySelector('.muxui-docs-name')?.textContent ?? null,
        applies: under(row, 'Applies when')?.textContent ?? null,
        state: under(row, 'Required')?.firstChild?.textContent ?? null,
        type: [...(under(row, 'Type')?.children ?? [])].find((child) => child.localName === 'code')?.textContent ?? null,
        values: under(row, 'Type')?.querySelector('.muxui-docs-values')?.textContent ?? null,
        doc: under(row, 'Description')?.textContent ?? null,
      })),
      closing: trs.filter((tr) => kind(tr) === 'closing').map((tr) => ({
        // The word a reader sees in the Required column, and the names in the first cell; the marker must say the same.
        state: under(tr, 'Required')?.textContent ?? null,
        names: texts(under(tr, 'Prop')?.querySelectorAll('code') ?? []),
        marker: tr.hasAttribute('data-not-allowed') ? 'not allowed' : tr.hasAttribute('data-not-declared') ? 'not declared' : null,
      })),
      order: trs.map(kind),
      // An alternative's own ref and native envelope sit in its group's heading.
      ref: refs.find((value) => value.startsWith('Ref '))?.slice(4) ?? null,
      native: refs.find((value) => value.startsWith('Native '))?.slice(7) ?? null,
    };
  });
  return { head, groups, layout };
}

const partNodes = (page) => [...page.querySelectorAll('.muxui-docs-reference [data-part]')].filter((node) => node.localName !== 'tr');
const labelOf = (exported, part) => part.member === null ? exported.name : `${exported.name}.${part.member}`;

/** Every problem the page has against the declaration reference: an export, import, part, meta line or row that differs. */
function pageProblems(page, owner) {
  const problems = [];
  const { file, exports } = ownedExports(owner);

  // The index of parts and related exports: every export the inventory gives the owner, with its kind and exact import.
  const expectedIndex = exports.flatMap(({ name, kind, entry, record, reason }) => [
    [name, record?.kind ?? 'type', importOf(name, kind, entry), reason ?? ''],
    ...(record?.kind === 'component' ? record.parts.filter(({ member }) => member !== null).map(({ member }) => [`${name}.${member}`, 'part', importOf(name, kind, entry), '']) : []),
  ].map((cells) => cells.join(' | ')));
  const renderedIndex = [...page.querySelectorAll('table.muxui-docs-exports tbody tr')].map((row) => [
    row.querySelector('th').textContent, row.querySelectorAll('td')[0].textContent, row.querySelector('td code').textContent,
    row.querySelector('.muxui-docs-reason')?.textContent ?? '',
  ].join(' | '));
  if (JSON.stringify([...renderedIndex].sort()) !== JSON.stringify([...expectedIndex].sort())) {
    problems.push(`the parts and related exports are ${JSON.stringify(renderedIndex.sort())}, expected ${JSON.stringify(expectedIndex.sort())}`);
  }

  const nodes = new Map(partNodes(page).map((node) => [node.getAttribute('data-part'), node]));
  const expectedParts = exports.flatMap(({ record }) => record?.kind === 'component' ? record.parts.map((part) => [labelOf(record, part), part, record]) : []);
  if (JSON.stringify([...nodes.keys()].sort()) !== JSON.stringify(expectedParts.map(([label]) => label).sort())) {
    problems.push(`the parts are ${JSON.stringify([...nodes.keys()].sort())}, expected ${JSON.stringify(expectedParts.map(([label]) => label).sort())}`);
  }
  for (const [label, part, record] of expectedParts) {
    const node = nodes.get(label);
    if (node === undefined) continue;
    const meta = (name) => node.querySelector(`[data-meta="${name}"]`);
    if (meta('import')?.textContent !== importOf(record.name, 'value', record.entry)) problems.push(`${label} import is ${meta('import')?.textContent}`);
    // An alias is the same component as the part it names (the export itself, or a sibling member), so it shows that part's surface.
    const canonical = part.sameAs === undefined ? part : record.parts.find(({ member }) => member === (part.sameAs === record.name ? null : part.sameAs));
    if (canonical === undefined || canonical.sameAs !== undefined) {
      problems.push(`${label} is the same as ${part.sameAs}, which the reference does not hold as a part of its own`);
      continue;
    }
    const alternativeRefs = (canonical.alternatives ?? []).some((alternative) => alternative.ref !== undefined);
    if (canonical.ref !== undefined && canonical.ref !== null && canonical.ref.never !== true && meta('ref')?.textContent !== canonical.ref.type) problems.push(`${label} ref is ${meta('ref')?.textContent}, expected ${canonical.ref.type}`);
    if (canonical.ref?.never === true && !meta('ref')?.textContent.includes(canonical.ref.required === true ? 'ref: never' : 'ref?: never')) problems.push(`${label} ref should be never`);
    if ((canonical.ref === undefined || canonical.ref === null) && !alternativeRefs && meta('ref')?.textContent !== 'none declared') problems.push(`${label} should say it declares no ref, not ${meta('ref')?.textContent}`);
    const natives = (canonical.natives ?? []).map(({ type, omit }) => `${type}${omit?.length > 0 ? ` except ${omit.join('')}` : ''}`).join('');
    if (canonical.natives !== undefined && meta('native')?.textContent !== natives) problems.push(`${label} native is ${meta('native')?.textContent}, expected ${natives}`);
    if (canonical.natives === undefined && !(canonical.alternatives ?? []).some((alternative) => alternative.natives !== undefined) && meta('native')?.textContent !== 'none declared') problems.push(`${label} should say it declares no native surface, not ${meta('native')?.textContent}`);
    const generics = (canonical.typeParameters ?? []).map(({ name, constraint, default: fallback }) => `${name}${constraint ? ` extends ${constraint}` : ''}${fallback ? ` = ${fallback}` : ''}`).join(', ');
    if (meta('generics')?.textContent !== (canonical.typeParameters === undefined ? undefined : generics)) problems.push(`${label} generics are ${meta('generics')?.textContent}`);
    if (part.sameAs !== undefined) {
      const target = page.getElementById(meta('same-as')?.querySelector('a[href^="#"]')?.getAttribute('href').slice(1) ?? '');
      if (meta('same-as')?.textContent !== labelOf(record, canonical) || target?.getAttribute('data-part') !== labelOf(record, canonical) || node.querySelector('table') !== null) problems.push(`${label} should be the same as ${labelOf(record, canonical)}, linked to it, and list no table; it says ${meta('same-as')?.textContent}`);
      continue;
    }
    const expected = expectedTable(part);
    const rendered = renderedTable(node);
    const words = ['Prop', ...(expected.columns === 6 ? ['Applies when'] : []), 'Type', 'Required', 'Default', 'Description'];
    if (JSON.stringify(rendered.head) !== JSON.stringify({ words, span: expected.columns })) problems.push(`${label} header is ${JSON.stringify(rendered.head)}, expected ${JSON.stringify({ words, span: expected.columns })}`);
    problems.push(...rendered.layout);
    for (const [index, group] of expected.groups.entries()) {
      // The marker on a closing row is only a hook; the visible word is what a reader sees, and the two must agree.
      const shown = rendered.groups[index] === undefined ? undefined : { ...rendered.groups[index], closing: rendered.groups[index].closing.map(({ state, names, marker }) => ({ state, names, ...(marker !== state && { marker }) })) };
      if (JSON.stringify(shown) !== JSON.stringify({ ...group, order: group.order })) problems.push(`${label} group ${group.label ?? 'props'} differs: rendered ${JSON.stringify(shown)}, expected ${JSON.stringify(group)}`);
    }
    if (rendered.groups.length !== expected.groups.length) problems.push(`${label} has ${rendered.groups.length} groups, expected ${expected.groups.length}`);
  }

  // The functions and values, with their exact signatures or types.
  for (const { name, entry, record } of exports) {
    if (record?.kind !== 'function' && record?.kind !== 'value') continue;
    const node = page.querySelector(`.muxui-docs-reference [data-export="${name}"]:not(tr)`);
    const shown = node?.querySelector(`[data-meta="${record.kind === 'function' ? 'signature' : 'type'}"]`)?.textContent;
    if (shown !== (record.kind === 'function' ? record.signature : record.type)) problems.push(`${name} shows ${shown}`);
    if (node?.querySelector('[data-meta="import"]')?.textContent !== importOf(name, 'value', entry)) problems.push(`${name} import differs`);
    if ((node?.querySelector('[data-fact="typed.doc"]')?.textContent ?? undefined) !== record.doc) problems.push(`${name} comment differs`);
  }

  // Every type the page prints is a declaration of the owner's file, printed as written; a link leads to a printed type.
  const printed = new Map(file.types.map((type) => [type.name, type.text]));
  for (const node of page.querySelectorAll('[data-type]')) {
    if (printed.get(node.getAttribute('data-type')) !== node.querySelector('pre').textContent) problems.push(`type ${node.getAttribute('data-type')} is not printed as declared`);
  }
  for (const link of page.querySelectorAll('.muxui-docs-reference a[href^="#"]')) {
    if (page.getElementById(link.getAttribute('href').slice(1)) === null) problems.push(`${link.textContent} links to ${link.getAttribute('href')}, which the page does not hold`);
  }
  for (const { name, kind, entry } of exports.filter(({ kind: item }) => item === 'type')) {
    const printedHere = [...page.querySelectorAll('[data-type]')].find((node) => node.getAttribute('data-type') === name);
    if (printedHere === undefined || !texts(printedHere.querySelectorAll('.muxui-docs-import code')).includes(importOf(name, kind, entry))) problems.push(`type ${name} does not print its import`);
  }
  return problems;
}

test('every family Docs page lists its parts and related exports and shows each part as the declarations wrote it', async () => {
  for (const record of manifest.families) {
    const page = pageOf(await entryOf(record));
    assert.deepEqual(pageProblems(page, ownerOf(record.family)), [], `${record.family} typed reference`);
  }
});

test('every rendered default is the catalog\'s, every executed catalog default is shown, and an authored one says so', async () => {
  let executed = 0;
  let authored = 0;
  // The defaults the authored families should show, counted from the catalog and the model alone: a row of a part that
  // declares its prop optional, where the catalog lists a default and the prop's finite values (if any) hold it.
  let expectedAuthored = 0;
  for (const record of manifest.families) {
    const page = pageOf(await entryOf(record));
    const { api } = catalogOf(record.family);
    const provenance = isAuthored(api) ? 'authored' : 'executed';
    // The catalog block that owns a part of the family's own export: its partApis entry, or the root's for the export and its Root.
    const blockOf = (member) => Object.values(api.partApis ?? {}).find((block) => block.member === member) ?? (member === null || member === 'Root' ? api : undefined);
    if (provenance === 'authored') {
      for (const part of ownerFile(ownerOf(record.family)).exports.find(({ name }) => name === record.family).parts.filter(({ sameAs }) => sameAs === undefined)) {
        const defaults = blockOf(part.member)?.defaults ?? {};
        for (const member of [...(part.members ?? []), ...(part.alternatives ?? []).flatMap((alternative) => alternative.members)]) {
          if (member.never !== true && member.optional === true && Object.hasOwn(defaults, member.name) && (member.values === undefined || member.values.includes(defaults[member.name]))) expectedAuthored += 1;
        }
      }
    }
    const shown = new Map();
    for (const node of partNodes(page)) {
      const [exportName, member = null] = node.getAttribute('data-part').split('.');
      for (const row of node.querySelectorAll('tr[data-prop]')) {
        const cell = row.querySelector('[data-cell="default"]');
        const code = cell.querySelector('code');
        const mark = cell.querySelector('.muxui-docs-authored');
        if (code === null) {
          assert.equal(mark, null, `${record.family} ${node.getAttribute('data-part')} ${row.getAttribute('data-prop')} no default, no mark`);
          continue;
        }
        assert.equal(exportName, record.family, `${record.family} shows a default only on its own export`);
        const block = blockOf(member);
        const name = row.getAttribute('data-prop');
        assert.ok(block !== undefined && Object.hasOwn(block.defaults ?? {}, name), `${record.family} ${node.getAttribute('data-part')} ${name} default is not the catalog's`);
        assert.equal(code.textContent, literal(block.defaults[name]), `${record.family} ${name} default`);
        assert.equal(mark?.textContent ?? null, provenance === 'authored' ? 'authored' : null, `${record.family} ${name} provenance`);
        shown.set(`${block === api ? 'root' : block.member}.${name}`, true);
        if (provenance === 'authored') authored += 1; else executed += 1;
      }
    }
    if (provenance === 'executed') {
      for (const [key, block] of [['root', api], ...Object.values(api.partApis ?? {}).map((part) => [part.member, part])]) {
        for (const name of Object.keys(block.defaults ?? {})) assert.ok(shown.has(`${key}.${name}`), `${record.family} shows the catalog default of ${key}.${name}`);
      }
    }
    const caption = page.querySelector('[data-fact="typed.provenance"]').textContent;
    assert.match(caption, provenance === 'authored' ? /authored by hand, so each is marked authored/u : /each is the default its source executes/u, `${record.family} says where its defaults come from`);
  }
  assert.ok(executed > 100, `${executed} executed defaults are shown`);
  // Every default an authored family can show is shown, and marked; as families are derived they leave this count.
  assert.equal(authored, expectedAuthored, 'the authored defaults shown are those the catalog and the model give the authored families');
});

test('a callback row names the event channel the catalog reports through it', async () => {
  let channels = 0;
  for (const record of manifest.families) {
    const page = pageOf(await entryOf(record));
    const { api } = catalogOf(record.family);
    for (const node of partNodes(page)) {
      const [exportName, member = null] = node.getAttribute('data-part').split('.');
      if (exportName !== record.family) {
        assert.equal(node.querySelector('[data-event]'), null, `${node.getAttribute('data-part')} is not the family's own export`);
        continue;
      }
      const block = Object.values(api.partApis ?? {}).find((part) => part.member === member) ?? (member === null || member === 'Root' ? api : undefined);
      const names = new Set([...node.querySelectorAll('tr[data-prop]')].map((row) => row.getAttribute('data-prop')));
      const expected = Object.fromEntries((block?.events ?? [])
        .map((channel) => [block.eventDetails?.[channel]?.prop ?? `on${channel[0].toUpperCase()}${channel.slice(1)}`, channel])
        .filter(([prop]) => names.has(prop)));
      const shown = Object.fromEntries([...node.querySelectorAll('tr[data-prop] [data-event]')].map((badge) => [badge.closest('tr').getAttribute('data-prop'), badge.getAttribute('data-event')]));
      assert.deepEqual(shown, expected, `${node.getAttribute('data-part')} events`);
      channels += Object.keys(shown).length;
    }
  }
  assert.ok(channels > 100, `${channels} callback rows name their channel`);
});

test('the hard cases show their alternatives, refs, generics and flat exports as the declarations wrote them', async () => {
  const page = async (family) => pageOf(await entryOf(manifest.families.find((record) => record.family === family)));
  const part = (document, label) => partNodes(document).find((node) => node.getAttribute('data-part') === label);
  const groupLabels = (node) => [...node.querySelectorAll('table.muxui-docs-table tbody')].map((body) => body.getAttribute('data-group'));
  const closing = (node, state) => [...node.querySelectorAll(`tr[data-${state}]`)].map((row) => row.getAttribute(`data-${state}`));

  // Dialog: a title permits both aria names; without one the two names exclude each other. Three alternatives, each closing with what it forbids.
  const dialog = part(await page('Dialog'), 'Dialog');
  assert.deepEqual(groupLabels(dialog), ['Common', 'requires title', 'requires aria-label', 'requires aria-labelledby']);
  assert.deepEqual(closing(dialog, 'not-allowed'), ['title,aria-labelledby', 'title,aria-label']);
  assert.deepEqual(closing(dialog, 'not-declared'), []);

  // IconButton: both aria names together are valid, so each alternative requires one and leaves the other optional.
  const iconButton = part(await page('IconButton'), 'IconButton');
  assert.deepEqual(groupLabels(iconButton), ['Common', 'requires aria-label', 'requires aria-labelledby']);
  assert.equal(iconButton.querySelector('[data-meta="ref"]').textContent, 'HTMLButtonElement');
  assert.ok(iconButton.querySelector('[data-meta="native"]').textContent.startsWith('React.ButtonHTMLAttributes<HTMLButtonElement> except children'));

  // Resizable: neither, either or the default sizes, never both; the flat parts are exports of their own.
  const resizableDocument = await page('Resizable');
  const resizable = part(resizableDocument, 'Resizable');
  assert.deepEqual(groupLabels(resizable), ['Common', 'requires sizes', 'otherwise']);
  assert.deepEqual(closing(resizable, 'not-allowed'), ['defaultSizes', 'sizes']);
  assert.deepEqual([...resizableDocument.querySelectorAll('div.muxui-docs-export')].map((node) => node.getAttribute('data-export')), ['Resizable', 'ResizableHandle', 'ResizablePanel']);
  assert.match(resizableDocument.querySelector('div[data-export="ResizablePanel"] h3').textContent, /related export/u);
  assert.equal(part(resizableDocument, 'ResizablePanel').querySelector('[data-meta="ref"]').textContent, 'none declared');

  // Text: a generic whose ref depends on `as`, three visual alternatives named by their finite `variant`.
  const text = part(await page('Text'), 'Text');
  assert.equal(text.querySelector('[data-meta="generics"]').textContent, "T extends TextElement = 'span'");
  assert.equal(text.querySelector('[data-meta="ref"]').textContent, 'HTMLElementTagNameMap[T]');
  assert.ok(text.querySelector('[data-meta="native"]').textContent.startsWith('React.ComponentPropsWithoutRef<T> except as'));
  assert.deepEqual(groupLabels(text), ['Common', "variant = 'body'", "variant = 'display' | 'heading' | 'title'", "variant = 'label' | 'expressive' | 'mono'"]);
  const sizeOf = (index) => text.querySelectorAll('table tbody')[index].querySelector('tr[data-prop="size"] [data-cell="type"]').textContent;
  assert.equal(sizeOf(2), "Exclude<TextSize, 'xs'>'sm' | 'md' | 'lg'", 'the display, heading and title sizes leave xs out');

  // Virtualizer: each layout is its own group with its own ref; "not declared" stays apart from "not allowed".
  const virtualizer = part(await page('Virtualizer'), 'Virtualizer');
  assert.deepEqual(groupLabels(virtualizer), ['Common', "layout = 'stack'", "layout = 'grid'"]);
  const [, stack, grid] = [...virtualizer.querySelectorAll('table tbody')];
  assert.equal(stack.querySelector('.muxui-docs-group-ref').textContent, 'Ref HTMLDivElement');
  assert.equal(grid.querySelector('.muxui-docs-group-ref').textContent, 'Ref not allowed, ref?: never');
  assert.equal(stack.querySelector('tr[data-not-allowed]').getAttribute('data-not-allowed'), 'children,minItemWidth,maxItemWidth,estimatedItemHeight,maxColumns');
  assert.equal(stack.querySelector('tr[data-not-declared]').getAttribute('data-not-declared'), 'aria-labelledby');
  assert.equal(grid.querySelector('tr[data-not-declared]'), null);
  assert.ok(grid.querySelector('tr[data-not-allowed]').getAttribute('data-not-allowed').split(',').includes('aria-labelledby'));
  // The default stack does not appear on the grid, which does not admit it.
  assert.equal(grid.querySelector('tr[data-prop="layout"] [data-cell="default"]').textContent, 'none listed');
  assert.equal(stack.querySelector('tr[data-prop="layout"] [data-cell="default"]').textContent, "'stack'");

  // DataDiff: no alternatives, and two members declared `never`. They are no rows; one closing row names them and ends the table.
  const dataDiff = part(await page('DataDiff'), 'DataDiff');
  assert.deepEqual(groupLabels(dataDiff), ['props']);
  const dataDiffRows = [...dataDiff.querySelectorAll('tbody tr')];
  assert.ok(!dataDiffRows.some((row) => ['children', 'dangerouslySetInnerHTML'].includes(row.getAttribute('data-prop'))), 'a never member is not an optional row');
  assert.deepEqual(closing(dataDiff, 'not-allowed'), ['children,dangerouslySetInnerHTML']);
  assert.equal(dataDiffRows.at(-1).getAttribute('data-not-allowed'), 'children,dangerouslySetInnerHTML', 'the closing row ends the table');
  assert.equal(dataDiffRows.at(-1).querySelector('[data-cell="required"]').textContent, 'not allowed');

  // The optional `never` explanation appears on a page that has one, and only there.
  assert.ok((await page('Virtualizer')).querySelector('[data-fact="typed.never"]'));
  assert.equal((await page('Badge')).querySelector('[data-fact="typed.never"]'), null);
});

test('an aliased part shows the generics, ref and native surface of the part it is the same as, in every family', async () => {
  let aliases = 0;
  for (const record of manifest.families) {
    const page = pageOf(await entryOf(record));
    const { exports } = ownedExports(ownerOf(record.family));
    for (const { record: exported } of exports) {
      for (const part of exported?.kind === 'component' ? exported.parts.filter(({ sameAs }) => sameAs !== undefined) : []) {
        const node = partNodes(page).find((candidate) => candidate.getAttribute('data-part') === labelOf(exported, part));
        const canonical = partNodes(page).find((candidate) => candidate.getAttribute('data-part') === (part.sameAs === exported.name ? exported.name : `${exported.name}.${part.sameAs}`));
        assert.ok(canonical !== undefined, `${labelOf(exported, part)} names a part the page has`);
        for (const meta of ['ref', 'native', 'generics']) {
          assert.equal(node.querySelector(`[data-meta="${meta}"]`)?.textContent, canonical.querySelector(`[data-meta="${meta}"]`)?.textContent, `${labelOf(exported, part)} ${meta} is its canonical part's`);
        }
        assert.ok(!/none declared/u.test(node.querySelector('[data-meta="ref"]').textContent) || /none declared/u.test(canonical.querySelector('[data-meta="ref"]').textContent));
        assert.equal(node.querySelector('[data-meta="same-as"]').textContent, canonical.getAttribute('data-part'));
        aliases += 1;
      }
    }
  }
  assert.equal(aliases, 1, 'TextEditor.Root is the one alias in the reference');
  // TextEditor.Root is the component itself, so it has the component's ref and attribute surface.
  const page = pageOf(await entryOf(manifest.families.find(({ family }) => family === 'TextEditor')));
  const root = partNodes(page).find((node) => node.getAttribute('data-part') === 'TextEditor.Root');
  assert.equal(root.querySelector('[data-meta="same-as"]').textContent, 'TextEditor');
  assert.equal(root.querySelector('[data-meta="ref"]').textContent, 'TextEditorHandle');
  assert.equal(root.querySelector('[data-meta="native"]').textContent, 'React.HTMLAttributes<HTMLDivElement> except valuedefaultValueonChangeautoFocus');
  assert.deepEqual(texts(root.querySelectorAll('[data-meta="native"] code')), ['React.HTMLAttributes<HTMLDivElement>', 'value', 'defaultValue', 'onChange', 'autoFocus']);
});

/** The exports and public types the reference files for the package-level and shared owners hold, which no family page lists. */
function unownedSubjects() {
  const subjects = [];
  for (const owner of ['package-level', 'shared']) {
    const file = ownerFile(owner);
    for (const { name, entry, kind } of file.exports) subjects.push(`${entry}:${kind === 'type' ? 'type' : 'value'}:${name}`);
    // The file also prints the types its exports reach, which another owner exports; only its own are held here.
    for (const { public: where, owner: typeOwner } of file.types) for (const { entry, name } of typeOwner === owner ? where ?? [] : []) subjects.push(`${entry}:type:${name}`);
  }
  return subjects;
}

/**
 * Every difference between the exports and parts the Docs pages list and the public surface the compiler reads from the
 * shipped declarations, which the reference's own inventory is held against, not read from it. Each export or part is on
 * exactly one page, or is one of those the package-level and shared reference files hold, which every page points to.
 */
function coverageProblems(documents) {
  const expected = [];
  for (const [key, { types, values, parts }] of Object.entries(currentSurface())) {
    for (const name of types) expected.push(`${key}:type:${name}`);
    for (const name of values) expected.push(`${key}:value:${name}`);
    for (const name of parts) expected.push(`${key}:part:${name}`);
  }
  const keyOf = (importText) => {
    const [, , , from] = /^import (type )?\{ (\w+) \} from '([^']+)';$/u.exec(importText) ?? [];
    return from === packageName ? '.' : `.${from?.slice(packageName.length)}`;
  };
  const shown = documents.flatMap((page) => [...page.querySelectorAll('table.muxui-docs-exports tbody tr')].map((row) => {
    const kind = row.querySelectorAll('td')[0].textContent;
    return `${keyOf(row.querySelector('td code').textContent)}:${kind === 'type' ? 'type' : kind === 'part' ? 'part' : 'value'}:${row.querySelector('th').textContent}`;
  }));
  const held = unownedSubjects();
  const problems = [];
  const seen = new Set();
  for (const item of shown) { if (seen.has(item)) problems.push(`${item} is listed twice`); seen.add(item); }
  for (const item of expected) if (!seen.has(item) && !held.includes(item)) problems.push(`${item} is on no page`);
  for (const item of seen) if (!expected.includes(item)) problems.push(`${item} is not in the public surface`);
  for (const item of held) if (seen.has(item)) problems.push(`${item} is on a page and in a package reference file`);
  for (const item of held) if (!expected.includes(item)) problems.push(`${item} is in a package reference file and not in the public surface`);
  return problems;
}

const allPages = async () => Promise.all(manifest.families.map(async (record) => pageOf(await entryOf(record))));

test('every export and part of the package is on exactly one Docs page or in the reference files the pages point to, against the public surface inventory', async () => {
  assert.deepEqual(coverageProblems(await allPages()), []);
});

test('each Docs page points to the two reference files that hold the package-level exports and the shared types', async () => {
  const urls = ['package-level', 'shared'].map((owner) => `https://github.com/ndrewtran/muxui/blob/main/packages/react/reference/${inventory.owners[owner]}`);
  for (const record of manifest.families) {
    const links = [...pageOf(await entryOf(record)).querySelectorAll('[data-fact="typed.package"] a')];
    assert.deepEqual(links.map((link) => link.getAttribute('href')), urls, `${record.family} destination links`);
    assert.deepEqual(links.map((link) => link.textContent), ['package-level.json', 'shared.json']);
  }
  // The files hold exactly the exports the inventory gives those two owners.
  const owned = inventory.entries.flatMap((entry) => (entry.exports ?? []).filter(({ owner }) => ['package-level', 'shared'].includes(owner))
    .map(({ name, kind }) => `${entry.key}:${kind === 'type' ? 'type' : 'value'}:${name}`));
  assert.deepEqual([...unownedSubjects()].sort(), owned.sort());
});

/** The generated story module of a family. */
const moduleOf = ({ family, tranche }) => import(`../.storybook/generated/${tranche.replaceAll('.', '-').toLowerCase()}-${slugOf(family)}.stories.mjs`);

/** Compare a rendered Controls options row with its actual declaring part, including
 * all alternatives. Nonfinite props need no options list; the selectors
 * over a generic constraint, a native number or a length have explicit declaration-backed treatment.
 */
function assertControlOptions(control, declarations, { family, name, component, file }) {
  const label = `${family}.${name} finite options`;
  if (family === 'SelectNative' && name === 'size') {
    assert.equal(declarations[0].type, 'SelectNativeVisualSize | number');
    const visual = file.types.find(({ name }) => name === 'SelectNativeVisualSize').values;
    assert.deepEqual(control.options.filter((value) => typeof value !== 'number').sort(), [...visual].sort(), label);
    const native = control.options.filter((value) => typeof value === 'number');
    assert.ok(native.length > 0 && native.every((value) => Number.isInteger(value) && value > 0), `${label}: positive native row counts`);
    return;
  }
  // Avatar's size is a named size or any length: the declared names, and numbers of pixels.
  if (family === 'Avatar' && name === 'size') {
    const named = /^type AvatarSize = ('.*?') \| number\b/u.exec(file.types.find(({ name }) => name === declarations[0].type).text)[1].split(' | ').map((value) => value.slice(1, -1));
    assert.deepEqual(control.options.filter((value) => typeof value !== 'number').sort(), named.sort(), label);
    const pixels = control.options.filter((value) => typeof value === 'number');
    assert.ok(pixels.length > 0 && pixels.every((value) => value > 0), `${label}: positive numbers of pixels`);
    return;
  }
  let values;
  if (declarations.length > 0 && declarations.every(({ values }) => values !== undefined)) {
    values = [...new Set(declarations.flatMap(({ values }) => values))];
  } else if (family === 'Text' && name === 'as') {
    const parameter = component.parts.find(({ member }) => member === null).typeParameters.find(({ name }) => name === 'T');
    assert.equal(declarations[0].type, parameter.name);
    values = file.types.find(({ name }) => name === parameter.constraint).values;
  } else {
    // Native envelopes, React nodes, callbacks, hook options and other nonfinite types
    // are not finite option authorities and must not silently acquire a select list.
    assert.equal(control.options, undefined, `${label}: nonfinite declaration has no enumerated options`);
    return;
  }
  // A boolean split into a true arm and a false arm (ColorModePicker's persist) is the whole boolean, so it keeps the
  // boolean control a prop declared boolean has, which offers exactly those two values, and no select list.
  if (values.length === 2 && values.includes(true) && values.includes(false)) {
    assert.equal(control.control, 'boolean', `${label}: true and false together are a boolean control`);
    assert.equal(control.options, undefined, `${label}: a boolean control lists no options`);
    return;
  }
  assert.ok(Array.isArray(control.options), `${label}: the finite control retains its options`);
  assert.deepEqual([...control.options].sort(), [...values].sort(), label);
}

test('the Controls describe each prop with its member comment and its declared type, and name a merged part as the owner', async () => {
  let described = 0;
  let typed = 0;
  let undeclared = 0;
  let differing = 0;
  let total = 0;
  const merged = new Map();
  const derivedButUndeclared = [];
  for (const record of manifest.families) {
    const module = await moduleOf(record);
    const { api } = catalogOf(record.family);
    const file = ownerFile(ownerOf(record.family));
    const component = file.exports.find(({ name }) => name === record.family);
    // The blocks the adapter reads, root first, as STORY_API_PARTS and STORY_API_HOOKS name them for the family.
    const blocksOfFamily = storyApiBlocks({ export: record.family, api }).map((block) => ({
      member: block.member ?? null, root: block.part === 'root', hook: block.hook, block: block.api,
    }));
    // Every declaration of `name` in the owner's parts that does not leave it out (`?: never` or `?: undefined`), and how a Control types it: the one declaration, or where
    // alternatives declare it differently the union of what they accept, written here from the declarations alone. A hook is no part of the component, so it declares nothing here.
    const declarations = (owner, name) => (owner.hook !== undefined ? [] : component.parts
      .filter(({ member }) => owner.root ? member === null || member === 'Root' : member === owner.member)
      .flatMap((part) => [...(part.members ?? []), ...(part.alternatives ?? []).flatMap((alternative) => alternative.members)]))
      .filter((member) => member.name === name && member.never !== true && !(member.optional === true && member.type === 'undefined'));
    const declaration = (owner, name) => declarations(owner, name)[0];
    const controlType = (owner, name) => {
      const all = declarations(owner, name);
      const types = [...new Set(all.map(({ type }) => type))];
      if (types.length === 1) return types[0];
      if (all.every(({ values }) => values !== undefined)) return [...new Set(all.flatMap(({ values }) => values))].map(literal).join(' | ');
      return types.map((type) => type.includes('=>') ? `(${type})` : type).join(' | ');
    };
    // The options of a hook the adapter calls: the catalog derives nothing for a hook, and the typed reference does not hold the members of its options type.
    const hookRows = new Set(blocksOfFamily.filter(({ hook }) => hook !== undefined).flatMap(({ block }) => block.props));
    total += module.default.parameters.muxuiApi.props.length;
    for (const name of module.default.parameters.muxuiApi.props) {
      const owner = blocksOfFamily.find((candidate) => candidate.block.props.includes(name) && declaration(candidate, name) !== undefined);
      // The Docs page's Controls come from the primary story, whose own argTypes take precedence over the meta's.
      for (const argTypes of [module.default.argTypes, module.Default?.argTypes].filter(Boolean)) {
        const control = argTypes[name];
        if (owner === undefined) {
          assert.equal(control.description, undefined, `${record.family}.${name} has no declaration, so no description`);
          assert.ok(['MuxUI callback', 'React element', 'function', undefined].includes(control.table.type?.summary), `${record.family}.${name} keeps no invented type`);
          assert.equal(control.table.category, undefined);
          assert.equal(control.options, undefined, `${record.family}.${name} has no finite declaration options`);
          continue;
        }
        const member = declaration(owner, name);
        assertControlOptions(control, declarations(owner, name), { family: record.family, name, component, file });
        assert.equal(control.description, member.doc, `${record.family}.${name} description`);
        assert.equal(control.table.type.summary, controlType(owner, name), `${record.family}.${name} type`);
        if (new Set(declarations(owner, name).map(({ type }) => type)).size > 1) differing += 1;
        assert.equal(control.table.category, owner.root ? undefined : `${record.family}.${owner.member}`, `${record.family}.${name} owner`);
      }
      if (owner === undefined) {
        undeclared += 1;
        if (!isAuthored(api) && !hookRows.has(name)) derivedButUndeclared.push(`${record.family}.${name}`);
        continue;
      }
      const member = declaration(owner, name);
      typed += 1;
      if (member.doc !== undefined) described += 1;
      if (!owner.root) merged.set(record.family, (merged.get(record.family) ?? 0) + 1);
    }
  }
  assert.ok(typed > total / 2 && described > typed / 2, `${typed} of ${total} Controls rows are typed, ${described} described`);
  // Every Controls row is typed by the model or left alone (checked row by row above). Once a family's API is derived, every one
  // of its Controls is typed by a part, bar the options of a hook the adapter calls, so a name the adapter keeps after its part drops it fails here.
  assert.deepEqual(derivedButUndeclared, [], 'no derived family has a Controls row that no part declares');
  assert.equal(typed + undeclared, total, 'every Controls row is typed or left alone');
  assert.ok(differing > 0, 'some props are declared differently by different alternatives, as Text\'s variant and size are');
  // Menu's popup (six props), list (items, selectionMode and selectedIds) and submenu (delay), which the adapter folds into the root's Controls.
  assert.equal(merged.get('Menu'), 10, 'merged-part rows name their owner');
  assert.ok([...merged.keys()].every((family) => family in STORY_API_PARTS), 'only a family the adapter folds parts into has merged-part rows');
  // CommandPalette's trigger (1), backdrop (1) and item (5) props, which the adapter folds into the root's Controls.
  assert.equal(merged.get('CommandPalette'), 7, 'merged-part rows name their owner');
});

test('a Control of a prop that alternatives declare differently offers the union, as Text\'s variant does', async () => {
  const { default: meta } = await moduleOf(manifest.families.find(({ family }) => family === 'Text'));
  // Each alternative declares a part of the variants, so a Control that typed the first one alone would say 'body'.
  assert.equal(meta.argTypes.variant.table.type.summary, "'body' | 'display' | 'heading' | 'title' | 'label' | 'expressive' | 'mono'");
  assert.deepEqual([...meta.argTypes.variant.options].sort(), ['body', 'display', 'expressive', 'heading', 'label', 'mono', 'title'], 'the Control offers every variant the summary names');
  assert.equal(meta.argTypes.size.table.type.summary, "'xs' | 'sm' | 'md' | 'lg'");
  assert.equal(meta.argTypes.variant.table.defaultValue.summary, 'body', 'the catalog still supplies the executed default');
  // A type declared the same everywhere stays as written.
  assert.equal(meta.argTypes.color.table.type.summary, 'TextColor');
});

test('finite Controls reject illegal values and missing legal alternatives using their declaration owner', async () => {
  for (const [family, name, change] of [
    ['Button', 'variant', (options) => [...options, 'invented']],
    ['Text', 'variant', (options) => options.filter((value) => value !== 'display')],
    ['Menu', 'placement', (options) => [...options, 'invented']],
    ['SelectNative', 'size', (options) => options.map((value) => typeof value === 'number' ? 0 : value)],
    ['SelectNative', 'size', (options) => options.filter((value) => value !== 'lg')],
    ['Avatar', 'size', (options) => options.filter((value) => value !== 'lg')],
  ]) {
    const { default: meta } = await moduleOf(manifest.families.find((record) => record.family === family));
    const file = ownerFile(ownerOf(family));
    const component = file.exports.find((item) => item.name === family);
    const control = meta.argTypes[name];
    // Read the part the adapter assigns the row to, then its actual declarations.
    const owner = control.table.category?.slice(family.length + 1);
    const declarations = component.parts.filter(({ member }) => owner ? member === owner : member === null || member === 'Root')
      .flatMap((part) => [...(part.members ?? []), ...(part.alternatives ?? []).flatMap((alternative) => alternative.members)])
      .filter((member) => member.name === name && member.never !== true);
    const context = { family, name, component, file };
    assertControlOptions(control, declarations, context);
    const options = change(control.options);
    assert.notDeepEqual(options, control.options, `${family}.${name} mutation changes the list`);
    assert.throws(() => assertControlOptions({ ...control, options }, declarations, context), /finite options/u);
  }
});

test('a Controls row without a model has no description, and one with a model but no comment has none either', async () => {
  const { default: meta } = await moduleOf(manifest.families.find(({ family }) => family === 'IconButton'));
  const binding = { export: 'IconButton', api: catalogOf('IconButton').api };
  const without = argTypesForBinding(binding);
  assert.deepEqual(Object.keys(without), storyApi(binding).props);
  for (const control of Object.values(without)) assert.equal(control.description, undefined);
  // IconButton's own `children` has no comment in its declarations, and Controls does not list it.
  assert.equal(meta.argTypes.disabled.description, 'Applies the native disabled attribute: the IconButton is neither focusable nor activatable.');
  assert.equal(meta.argTypes.variant.table.type.summary, 'ButtonVariant');
  assert.equal(meta.argTypes.size.table.defaultValue.summary, 'md', 'the catalog still supplies the executed default');
});

test('the CommandPalette page states which parts need a Root ancestor, and the implementation agrees', async () => {
  const fact = 'Trigger, Backdrop, Popup, Close, Input, ListBox, and Item throw outside Root, because they read its context; Root renders without any of them.';
  const named = ['Trigger', 'Backdrop', 'Popup', 'Close', 'Input', 'ListBox', 'Item'];
  // The canonical record says it, so both references do.
  assert.ok(catalogOf('CommandPalette').artifact.bindings['web.react'].behavior.includes(fact));
  const page = pageOf(await entryOf(manifest.families.find(({ family }) => family === 'CommandPalette')));
  assert.ok(texts(page.querySelectorAll('#behavior [data-fact="binding.behavior"] li')).includes(fact));
  // Every part rendered outside a Root: exactly the named ones throw for the missing Root.
  const props = { ListBox: { 'aria-label': 'Results' }, Collection: { items: [], children: () => null }, Item: { id: 'a', title: 'A' } };
  const needsRoot = Object.keys(CommandPalette).filter((part) => {
    try {
      renderToStaticMarkup(h(CommandPalette[part], props[part] ?? {}));
      return false;
    } catch (error) {
      assert.match(error.message, /must be used inside CommandPalette\.Root/u, `${part} fails only for the missing Root`);
      return true;
    }
  });
  assert.deepEqual(needsRoot.sort(), [...named].sort());
  assert.doesNotThrow(() => renderToStaticMarkup(h(CommandPalette.Root, null)), 'Root renders with none of its parts');
});
