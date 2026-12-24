// The committed declaration reference, packages/react/reference/ (Decision 0031 typed rendering).
//
// It is a projection of the declarations the package ships, so these tests hold five promises:
//   1. It is fresh: it is exactly what the shipped declarations read to, and a change to a declaration of any kind
//      changes it and fails the drift check.
//   2. It is complete: every export-map entry is listed, every public export has exactly one owner and is in it.
//   3. It stays out of the package, and out of the README, whose rows list props only.
//   4. It agrees with the catalog's web.react API wherever both speak, and every difference is explained.
//   5. The compiler agrees with what it says: alternatives, optionality, `never` against not declared, literal
//      values, refs, native envelopes and generic arity.
//   Promise 5 is in declaration-reference-typescript7.test.mjs.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { typescript7Host } from '../reference-reader/host-typescript7.mjs';
import { INVENTORY_SCHEMA, REFERENCE_SCHEMA, UNTYPED_ENTRIES } from '../reference-reader/model.mjs';
import { referenceOutputs, syncFiles } from '../reference-reader/sync.mjs';
import { DERIVED_API_COMPONENTS } from '../api-extraction/derived-apis.mjs';
import { runChild } from './support/child-process.mjs';
import { currentSurface } from './support/current-surface.mjs';
import { realInputs } from './support/reference-inputs.mjs';
import { crossCheckDerived, loadReference, referenceDirectory, repositoryRoot } from './support/reference-catalog.mjs';

const packageRoot = resolve(import.meta.dirname, '..');
const { declarations, manifest, families } = realInputs();
const { inventory, files } = loadReference();
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const clone = (map) => new Map([...map].map(([name, file]) => [name, structuredClone(file)]));

const committed = () => new Map(readdirSync(referenceDirectory).sort().map((name) => [name, readFileSync(join(referenceDirectory, name), 'utf8')]));
const read = (changed = declarations, host = typescript7Host) => referenceOutputs({ outputs: new Map(Object.entries(changed)), manifest, families, host });

// ---- 1. fresh -------------------------------------------------------------------------------------

test('the committed reference is what the shipped declarations read to', () => {
  const expected = committed();
  for (const host of [typescript7Host]) {
    const fresh = read(declarations, host);
    assert.deepEqual([...fresh.keys()].sort(), [...expected.keys()].sort(), `${host.name}: the output set`);
    for (const [name, text] of fresh) assert.equal(text, expected.get(name), `${host.name}: ${name}`);
  }
});

const replaced = (file, from, to) => (all) => {
  assert.ok(all[file].includes(from), `${file} no longer contains the text this change edits: ${from}`);
  return { ...all, [file]: all[file].replace(from, to) };
};

// One change of each kind to a shipped declaration. Each must change the model, in the owner's file, and fail the check.
const CHANGES = [
  ['a member becomes required', replaced('button.d.ts', 'variant?: ButtonVariant;', 'variant: ButtonVariant;'), 'button.json'],
  ['a literal value is removed', replaced('button.d.ts', " | 'inverse'", ''), 'button.json'],
  ['a member type changes', replaced('virtualizer.d.ts', 'height?: number;', 'height?: string;'), 'virtualizer.json'],
  ['a ref type changes', replaced('virtualizer.d.ts', '(VirtualizerStackProps & RefAttributes<HTMLDivElement>)', '(VirtualizerStackProps & RefAttributes<HTMLElement>)'), 'virtualizer.json'],
  ['a ref that cannot be passed becomes one that must not be omitted', replaced('virtualizer.d.ts', '    ref?: never;', '    ref: never;'), 'virtualizer.json'],
  ['a comment changes', replaced('resizable.d.ts', 'How many percent an arrow key moves a handle.', 'How many percent an arrow key moves a panel.'), 'resizable.json'],
  ['an alternative is removed', (all) => ({ ...all, 'code-block.d.ts': all['code-block.d.ts'].replace(/ \| \{\n {4}mode: 'diff';[^}]*\}/u, '') }), 'code-block.json'],
];

for (const [kind, change, owner] of CHANGES) {
  test(`freshness: ${kind}, and the model and the drift check both see it`, async () => {
    const mutated = change(declarations);
    assert.notDeepEqual(mutated, declarations, 'the change edits a declaration');
    const expected = read(mutated);
    const before = committed();
    const changed = [...expected.keys()].filter((name) => expected.get(name) !== before.get(name));
    assert.ok(changed.includes(owner), `${owner} changes; changed: ${changed.join(', ')}`);
    await assert.rejects(syncFiles({ directory: referenceDirectory, expected, checking: true }), /^Error: MUXUI_REACT_GENERATED_DRIFT: reference\/[\w-]+\.json$/u);
  });
}

for (const [kind, code, change] of [
  ['an export no owner claims', 'OWNERSHIP', (all) => ({ ...all, 'index.d.ts': `${all['index.d.ts']}export declare const Unowned: number;\n` })],
  ['a declaration that does not compile', 'DIAGNOSTICS', (all) => ({ ...all, 'index.d.ts': `${all['index.d.ts']}export declare const Broken: Missing;\n` })],
]) {
  test(`freshness: ${kind} stops generation by name instead of producing a model`, () => {
    assert.throws(() => read(change(declarations)), new RegExp(`MUXUI_REACT_REFERENCE_${code}`, 'u'));
  });
}

test('the drift check names an edited, a missing and an unexpected file, and the write pass repairs all three', async () => {
  const expected = committed();
  const directory = mkdtempSync(join(tmpdir(), 'muxui-reference-drift-'));
  try {
    cpSync(referenceDirectory, directory, { recursive: true });
    await syncFiles({ directory, expected, checking: true });
    writeFileSync(join(directory, 'button.json'), `${expected.get('button.json')} `);
    await assert.rejects(syncFiles({ directory, expected, checking: true }), /MUXUI_REACT_GENERATED_DRIFT: reference\/button\.json$/u);
    unlinkSync(join(directory, 'button.json'));
    await assert.rejects(syncFiles({ directory, expected, checking: true }), /MUXUI_REACT_GENERATED_DRIFT: reference\/button\.json$/u);
    writeFileSync(join(directory, 'button.json'), expected.get('button.json'));
    writeFileSync(join(directory, 'stale.json'), '{}\n');
    await assert.rejects(syncFiles({ directory, expected, checking: true }), /MUXUI_REACT_GENERATED_DRIFT: reference\/stale\.json is not a declaration reference output$/u);
    writeFileSync(join(directory, 'inventory.json'), '{}\n');
    await syncFiles({ directory, expected, checking: false });
    await syncFiles({ directory, expected, checking: true });
    assert.deepEqual(readdirSync(directory).sort(), [...expected.keys()].sort());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

// ---- 2. complete ----------------------------------------------------------------------------------

test('the inventory lists every export-map entry in order, and classifies each untyped one with its reason', () => {
  assert.equal(inventory.schema, INVENTORY_SCHEMA);
  assert.deepEqual(inventory.entries.map(({ key }) => key), Object.keys(manifest.exports));
  const untyped = inventory.entries.filter(({ untyped: flag }) => flag);
  assert.deepEqual(Object.fromEntries(untyped.map(({ key, reason }) => [key, reason])), UNTYPED_ENTRIES);
  for (const entry of inventory.entries) {
    assert.equal(entry.untyped === true, typeof manifest.exports[entry.key].types !== 'string', `${entry.key} is untyped exactly when the manifest names no declarations`);
  }
});

test('the inventory holds the same exports as the compiler reads from the shipped declarations, by name and kind, on every typed entry', () => {
  const surface = currentSurface();
  const typed = inventory.entries.filter(({ untyped }) => !untyped);
  assert.deepEqual(typed.map(({ key }) => key), Object.keys(surface), 'the typed entries');
  for (const entry of typed) {
    const types = new Set(entry.exports.filter(({ kind }) => kind.includes('type')).map(({ name }) => name));
    const values = new Set(entry.exports.filter(({ kind }) => kind.includes('value')).map(({ name }) => name));
    assert.deepEqual([...types].sort(), surface[entry.key].types, `${entry.key} types`);
    assert.deepEqual([...values].sort(), surface[entry.key].values, `${entry.key} values`);
  }
});

test('every public export has one owner whose file holds it, and every file says whose it is and where it was generated from', () => {
  for (const [name, file] of files) {
    assert.equal(file.schema, REFERENCE_SCHEMA, name);
    assert.equal(`${file.owner}.json`, name, name);
    assert.equal(inventory.owners[file.owner], name, `${name} is listed in the inventory`);
    for (const [module, source] of Object.entries(file.sources)) {
      assert.ok(statSync(join(repositoryRoot, source)).isFile(), `${name}: ${module} was generated from ${source}, which exists`);
    }
  }
  assert.deepEqual(Object.values(inventory.owners).sort(), [...files.keys()].sort(), 'no owner file is unlisted');
  let held = 0;
  for (const entry of inventory.entries.filter(({ untyped }) => !untyped)) {
    for (const item of entry.exports) {
      const file = files.get(`${item.owner}.json`);
      assert.ok(file, `${entry.key} ${item.name}: owner ${item.owner} has a file`);
      if (item.kind.includes('value')) {
        const matches = file.exports.filter(({ name, entry: key }) => name === item.name && key === entry.key);
        assert.equal(matches.length, 1, `${entry.key} ${item.name} is a value held once by ${item.owner}`);
      }
      if (item.kind.includes('type')) {
        const matches = file.types.filter((type) => type.public?.some(({ entry: key, name }) => key === entry.key && name === item.name));
        assert.equal(matches.length, 1, `${entry.key} ${item.name} is a type held once by ${item.owner}`);
      }
      held += 1;
    }
  }
  assert.ok(held > 0);
  // Nothing is held that the inventory does not list.
  for (const file of files.values()) {
    for (const item of file.exports) {
      assert.ok(inventory.entries.find(({ key }) => key === item.entry)?.exports.some(({ name, owner }) => name === item.name && owner === file.owner), `${file.owner} holds ${item.entry} ${item.name}, which the inventory does not give it`);
    }
  }
});

test('each family file holds its own family and the shared files hold what no family owns', () => {
  const slugs = new Set(families.map(({ slug }) => slug));
  const extra = [...files.keys()].map((name) => name.replace(/\.json$/u, '')).filter((owner) => !slugs.has(owner));
  assert.deepEqual(extra.sort(), ['package-level', 'shared']);
  for (const family of families) {
    const file = files.get(`${family.slug}.json`);
    assert.ok(file?.exports.some(({ name }) => name === family.exportName), `${family.slug} holds ${family.exportName}`);
  }
});

// The probes compile a file's types as one namespace, and a page lists them by name, so two types of one name in a
// file would be one name for two declarations. The check turns one into a named failure instead of a compiler's
// "Duplicate identifier".
const duplicateNames = (map) => [...map].flatMap(([fileName, file]) => {
  const ids = new Map();
  for (const type of file.types ?? []) ids.set(type.name, [...(ids.get(type.name) ?? []), type.id]);
  return [...ids].filter(([, same]) => same.length > 1).map(([name, same]) => `${fileName}: ${name} is ${same.join(' and ')}`);
});

test('an owner file holds each type name once', () => {
  assert.deepEqual(duplicateNames(files), []);
  const mutated = clone(files);
  const file = mutated.get('button.json');
  file.types.push({ ...file.types[0], id: `elsewhere#${file.types[0].name}` });
  assert.deepEqual(duplicateNames(mutated), [`button.json: ${file.types[0].name} is ${file.types[0].id} and elsewhere#${file.types[0].name}`]);
});

// ---- 3. outside the package and the README --------------------------------------------------------

test('reference/ is not in the package: not in files, not behind an export, and not in what npm would pack', () => {
  assert.ok(!manifest.files.some((entry) => /^\.?\/?reference/u.test(entry)), 'files');
  assert.ok(!JSON.stringify(manifest.exports).includes('reference'), 'exports');
  const packed = runChild('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: packageRoot, encoding: 'utf8' });
  assert.equal(packed.status, 0, packed.stderr);
  const paths = JSON.parse(packed.stdout)[0].files.map(({ path }) => path);
  assert.ok(paths.length > 100 && paths.includes('package.json'), 'the pack lists the package');
  assert.deepEqual(paths.filter((path) => path.startsWith('reference')), []);
  assert.deepEqual(paths.filter((path) => !/^(?:generated|assets|licenses)\/|^(?:README\.md|LICENSE|NOTICE|package\.json)$/u.test(path)), [], 'only the files the manifest lists');
});

test('the README rows list props only: names, never types, alternatives, refs or native envelopes', () => {
  const readme = readFileSync(join(packageRoot, 'README.md'), 'utf8');
  const rows = readme.split('\n').filter((line) => /^\| [A-Z]\w* \| experimental \| /u.test(line));
  assert.equal(rows.length, readdirSync(join(repositoryRoot, 'catalog/components')).length, 'one row per catalog component');
  const name = '[A-Za-z][\\w-]*';
  const list = `${name}(?:, ${name})*`;
  const cell = new RegExp(`^(?:${list}|none)(?:; ${name}: ${list})*$`, 'u');
  for (const row of rows) {
    const columns = row.split(/(?<!\\)\|/u).slice(1, -1).map((text) => text.trim());
    assert.equal(columns.length, 5, row);
    assert.match(columns[4], cell, `${columns[0]}'s props cell`);
  }
});

// ---- 4. the catalog -------------------------------------------------------------------------------

const labelOnly = ['autocomplete', 'calendar', 'checkbox-group', 'color-area', 'color-field', 'color-slider', 'combo-box', 'date-field', 'date-picker', 'date-range-picker', 'number-field', 'radio-group', 'range-calendar', 'search-field', 'select', 'slider', 'switch', 'tag-group', 'text-field', 'time-field', 'token-field'];

// Every difference between the catalog's derived web.react API and the declarations that remains after the
// comparison, by class. Each class is verified where the difference is found (reference-catalog.mjs), so a
// difference that stops being true, or a new one, fails here.
const EXPLAINED_DIFFERENCES = [
  // The arm of a props type re-declares the member without its comment (Omit drops it), so the comment the
  // catalog carries is the one on the same-named member of the family's OwnProps type, which the model keeps.
  ...[...labelOnly.map((slug) => `${slug}.label`), 'resizable.sizes', 'resizable.defaultSizes', 'dialog.title', 'code-block.mode', 'code-block.source', 'code-block.before', 'code-block.after', 'virtualizer.layout', 'virtualizer.children', 'banner.placement', 'banner.actions', 'select.description', 'text.variant', 'text.size', 'color-mode-toggle.appearance', 'color-mode-toggle.persist', 'color-mode-picker.persist', 'menu.list.selectedIds', 'menu.trigger.icon', 'menu.trigger.iconOnly', 'menu.trigger.trailingIcon', 'button.iconOnly']
    .map((key) => `own-props-comment ${key}`),
  // Select's arms re-declare errorMessage with a comment of their own, so the declaration and the catalog say different things.
  'arm-comment select.errorMessage',
  // The unpersisted arm re-declares mode as required without its comment, beside the persisted arm's picked one.
  'arm-comment color-mode-toggle.mode',
  'arm-comment color-mode-picker.mode',
  // A type parameter is recorded at its constraint (D3): the catalog writes Text's `as` as TextElement, MultiSelect's items as Iterable<MultiSelectItem>, TagSelect's as TagSelectItem[] and RadioGroup's value as string, and the declaration through the parameter T.
  'binder-constraint multi-select.items',
  'binder-constraint radio-group.change',
  'binder-constraint radio-group.defaultValue',
  'binder-constraint radio-group.value',
  'binder-constraint tag-select.getItemLabel',
  'binder-constraint tag-select.items',
  'binder-constraint text.as',
  // Each placement's arm declares one member of the union the catalog records: a page Banner's actions are a list, an inline one's any nodes.
  'arm-union banner.actions',
  // Each arm declares one member of the union the catalog records: persist is true where the mode is saved, false where the page keeps it.
  'arm-union color-mode-toggle.persist',
  'arm-union color-mode-picker.persist',
  // The unpersisted arm requires onModeChange, which the persisted arm leaves optional.
  'arm-required color-mode-toggle.modeChange',
  'arm-required color-mode-picker.modeChange',
  // A checkable Menu.List requires onSelectionChange, and a plain action list forbids it.
  'arm-required menu.list.selectionChange',
  // The catalog spells the lib type without its namespace; the model names it as the declaration does.
  'lib-namespace meter.formatOptions',
  'lib-namespace number-field.formatOptions',
  // The catalog expands React's UIEventHandler<E> and ChangeEventHandler<E> aliases; the declaration names them (equal, per the probes).
  'event-alias sidebar.search.change',
  'event-alias virtualizer.scroll',
  // The catalog flattens the members an interface inherits; the model lists the interface's bases and its own members.
  'flattened-bases table.MuxUITableColumn',
  'flattened-bases table.MuxUITableRow',
  'flattened-bases tree.MuxUITreeItem',
  'flattened-bases tag-group.TagGroupItem',
  'flattened-bases combo-box.MuxUIOptionItem',
  'flattened-bases list-box.MuxUIOptionItem',
  'flattened-bases menu.MuxUIMenuItem',
  'flattened-bases select.MuxUIOptionItem',
  'flattened-bases tabs.MuxUITabItem',
  // Layout only: one line against several, a trailing member separator, and the name of an index signature's key.
  'type-layout data-diff.DataDiffRow',
  'type-layout data-diff.DataDiffValues',
  'type-layout form.MuxUIValidationErrors',
  'type-layout resizable.ResizableSizes',
  'type-layout sidebar.SidebarNavEntry',
  'type-layout text-editor.TextEditorMark',
  'type-layout text-editor.TextEditorSelectionRequest',
].sort();

test('the declarations and the catalog agree on every prop, event and named type of every derived family, bar the explained differences', () => {
  const result = crossCheckDerived({ files });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.differences, EXPLAINED_DIFFERENCES);
  assert.equal(result.counts.families, DERIVED_API_COMPONENTS.length, 'every derived family is compared');
});

const partOf = (map, file, exportName, member = null) => map.get(file).exports.find(({ name }) => name === exportName).parts.find((part) => (part.member ?? null) === member);

// Each change makes the model disagree with the catalog in one way, and the check must say so.
const CATALOG_CONTROLS = [
  ['a required prop becomes optional', (map) => { partOf(map, 'disclosure.json', 'Disclosure').members.find(({ name }) => name === 'title').optional = true; }, /disclosure\.title: catalog required true, declared false/u],
  ['a prop type changes', (map) => { partOf(map, 'resizable.json', 'Resizable').members.find(({ name }) => name === 'keyboardStep').type = 'string'; }, /resizable\.keyboardStep: catalog type number, declared string/u],
  ['a part goes missing', (map) => { const entry = map.get('menu.json').exports.find(({ name }) => name === 'Menu'); entry.parts = entry.parts.filter(({ member }) => member !== 'Item'); }, /menu\.item: the model has no part Menu\.Item/u],
];

for (const [change, mutate, expected] of CATALOG_CONTROLS) {
  test(`the catalog check can fail: ${change}`, () => {
    const mutated = clone(files);
    mutate(mutated);
    // A change is caught as a problem, or as a difference the pinned list does not hold.
    const { problems, differences } = crossCheckDerived({ files: mutated });
    const raised = [...problems, ...differences.filter((difference) => !EXPLAINED_DIFFERENCES.includes(difference))];
    assert.ok(raised.some((entry) => expected.test(entry)), `${expected}\n${raised.join('\n')}`);
  });
}
