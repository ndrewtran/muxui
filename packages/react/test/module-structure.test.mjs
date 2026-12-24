import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { parseAst } from 'vite';
import * as collectionsBarrel from '../src/collections.mjs';
import { readRuntimeSources, runtimeSourceFor } from '../src/runtime-sources.mjs';
import * as supplementalBarrel from '../src/supplemental/index.ts';
import { readSupplementalMapping } from '../src/supplemental-mapping.mjs';

// The split supplemental and collections families: each lives in a module of its own, shares state through one declaration,
// and imports shared helpers only, so a family never splits a context or pulls in another family.

const repositoryRoot = resolve(import.meta.dirname, '../../..');
const sourceRoot = resolve(import.meta.dirname, '../src');
const supplementalRoot = resolve(sourceRoot, 'supplemental');

// One source file in either language, so a list outlives the move of a module between languages.
async function oneSourceFile(directory, name) {
  const found = (await readdir(directory)).filter((file) => file === `${name}.mjs` || file === `${name}.ts`);
  assert.equal(found.length, 1, `${name} is one source file, found ${found.join(', ') || 'none'}`);
  return found[0];
}

// The modules that declare each name a declaration pattern matches. The patterns below match a declaration in JavaScript or in
// TypeScript with a type annotation or type arguments.
function declarations(modules, declaration) {
  const declaredIn = new Map();
  for (const [module, text] of modules) {
    for (const [, name] of text.matchAll(declaration)) declaredIn.set(name, [...(declaredIn.get(name) ?? []), module]);
  }
  return declaredIn;
}

// Supplemental families.

// The 18 families the barrel re-exported when it was split, and the modules they share.
const supplementalFamilies = [
  'alert-dialog', 'button-group', 'card', 'checkbox-field', 'color-mode-toggle', 'command-palette', 'header-nav', 'input', 'input-tags',
  'multi-select', 'payment-input', 'progress-circle', 'radio-field', 'sidebar', 'switch-field', 'tag-select', 'text', 'text-area',
];
const supplementalHelpers = ['part-utils', 'field-utils', 'field-root', 'modal-parts', 'item-renderer', 'navigation-drawer', 'custom-color'];
const readSupplementalModule = async (name) => {
  const file = await oneSourceFile(supplementalRoot, name);
  return { file, text: await readFile(resolve(supplementalRoot, file), 'utf8'), lang: file.endsWith('.ts') ? 'ts' : 'js' };
};

const sources = await readRuntimeSources(repositoryRoot);

// The barrel is metadata: the list of family names and no family, because the generated root index exports each family from its own
// TypeScript module.
test('the barrel exports supplementalFamilies alone, frozen, and every mapped family is a module of its own', () => {
  assert.deepEqual(Object.keys(supplementalBarrel), ['supplementalFamilies']);
  assert.ok(Object.isFrozen(supplementalBarrel.supplementalFamilies));
  for (const { slug, runtimeSource } of readSupplementalMapping(repositoryRoot)) {
    assert.ok(runtimeSource.endsWith('.ts'), `${slug} is declared in ${runtimeSource}`);
    assert.ok(!runtimeSource.endsWith('/supplemental/index.ts'), `${slug} is declared outside the barrel`);
  }
});

const stateDeclaration = (name) => new RegExp(`^(?:export\\s+)?(?:const|let)\\s+${name}\\b`, 'gmu');

test('each context and the Sidebar shortcut state is declared in exactly one supplemental module', async () => {
  const modules = await Promise.all([...supplementalHelpers, ...supplementalFamilies].map(async (name) => [name, (await readSupplementalModule(name)).text]));
  const declaredIn = declarations(modules, /^(?:export\s+)?const\s+(\w+)(?::[^=\n]+)?\s*=\s*React\.createContext\b/gmu);
  // Two are read by several families and live in a helper: ModalMotionContext (modal-parts) and InputAssociationContext (field-root).
  assert.deepEqual([...declaredIn.keys()].sort(), [
    'CheckboxFieldIndicatorContext', 'CommandPaletteContentContext', 'CommandPaletteContext', 'InputAssociationContext', 'ModalMotionContext', 'MultiSelectContext',
    'PaymentInputContext', 'ProgressCircleContext', 'RadioFieldContext', 'SidebarAccountContext', 'SidebarContext', 'SwitchFieldThumbContext', 'TagSelectContext',
  ]);
  for (const [name, owners] of declaredIn) assert.equal(owners.length, 1, `${name} is declared in ${owners.join(', ')}`);
  // The Set of shortcut owners and the mount counter are one shared state, so a second copy would split it.
  for (const name of ['sidebarShortcuts', 'sidebarMounts']) {
    const owners = modules.filter(([, text]) => stateDeclaration(name).test(text)).map(([module]) => module);
    assert.deepEqual(owners, ['sidebar'], name);
  }
});

// The supplemental sibling modules a source imports, re-exports or loads with import(), by name. The whole tree is walked, so a
// multiline import and an import() nested in a function count, and each relative specifier is resolved against the supplemental
// directory, where every checked module lives, so `../supplemental/card.mjs` is the card module like `./card.mjs`.
function supplementalSiblings(text, lang) {
  const siblings = [];
  (function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    const specifier = node.source?.value;
    if (typeof specifier === 'string' && specifier.startsWith('.')) {
      const target = resolve(supplementalRoot, specifier);
      if (dirname(target) === supplementalRoot) siblings.push(basename(target).replace(/\.\w+$/u, ''));
    }
    Object.values(node).forEach(visit);
  })(parseAst(text, { lang }));
  return siblings;
}

// The siblings a family or a helper may not load: another split family and the barrel.
const forbiddenSiblings = (text, lang) => supplementalSiblings(text, lang).filter((sibling) => supplementalFamilies.includes(sibling) || sibling === 'index');

test('a split family module imports helpers and existing components, never another split family or the barrel', async () => {
  for (const name of supplementalFamilies) {
    const { file, text, lang } = await readSupplementalModule(name);
    assert.deepEqual(forbiddenSiblings(text, lang), [], `${file} loads a split family or the barrel`);
  }
});

test('a helper imports no split family and not the barrel', async () => {
  for (const name of supplementalHelpers) {
    const { file, text, lang } = await readSupplementalModule(name);
    assert.deepEqual(forbiddenSiblings(text, lang), [], `${file} loads a split family or the barrel`);
  }
});

// Collections families.

const collectionFamilies = [
  'Calendar', 'ColorArea', 'ColorField', 'ColorPicker', 'ColorSlider', 'ColorSwatch', 'ColorSwatchPicker', 'ColorWheel',
  'ComboBox', 'GridList', 'ListBox', 'Menu', 'RadioGroup', 'RangeCalendar', 'Select', 'Slider', 'Table', 'Tabs', 'TagGroup',
  'ToggleButtonGroup', 'TokenField', 'Toolbar', 'Tree', 'Virtualizer',
];
// Modules several families share. Each one declares no family, so the registry does not list them.
const collectionHelpers = ['control-utils', 'collection-items', 'read-only-guard', 'color-context', 'collection-trigger', 'grid-virtualizer-context'];
const collectionModules = [...new Set(collectionFamilies.map((name) => runtimeSourceFor(sources, name)))];
const moduleName = (path) => path.replace(/^.*\/|\.\w+$/gu, '');

test('collections.mjs exports exactly the 24 families, each the binding its owning module declares', async () => {
  assert.deepEqual(Object.keys(collectionsBarrel).sort(), [...collectionFamilies].sort());
  assert.equal(collectionModules.length, 23);
  for (const name of collectionFamilies) {
    const owner = runtimeSourceFor(sources, name);
    assert.ok(owner, `${name} has an owning registry module`);
    assert.ok(!owner.endsWith('/collections.mjs'), `${name} is declared outside the barrel`);
    const module = await import(pathToFileURL(resolve(repositoryRoot, owner)).href);
    assert.equal(collectionsBarrel[name], module[name], `${name} is the binding ${owner} declares`);
  }
});

test('each context and WeakMap is declared in exactly one collections module', async () => {
  const modules = [
    ...collectionModules.map((path) => [moduleName(path), sources[path]]),
    ...await Promise.all(collectionHelpers.map(async (name) => [name, await readFile(resolve(sourceRoot, await oneSourceFile(sourceRoot, name)), 'utf8')])),
  ];
  const declaredIn = declarations(modules, /^(?:export\s+)?const\s+(\w+)(?::[^=\n]+)?\s*=\s*(?:React\.createContext|new WeakMap)\b/gmu);
  // The shared and family-level contexts and the one read-only WeakMap; Menu's two sit at module scope, as a wrapper holds only components.
  assert.deepEqual([...declaredIn.keys()].sort(), ['ColorPickerContext', 'GridListContext', 'GridVirtualizerContext', 'ListBoxContext', 'MenuContext', 'MenuPopupContext', 'SelectContext', 'readOnlyTargetGuards']);
  for (const [name, owners] of declaredIn) assert.equal(owners.length, 1, `${name} is declared in ${owners.join(', ')}`);
});

// The collections sibling modules a source imports or re-exports, by name. Parsed, so a multiline import counts.
function collectionSiblings(text, lang) {
  return parseAst(text, { lang }).body.flatMap((node) => {
    const name = /^\.\/([\w-]+)\.\w+$/u.exec(node.source?.value ?? '')?.[1];
    return name ? [name] : [];
  });
}

test('a family module imports shared helpers only, never another family or the barrel', () => {
  const names = collectionModules.map(moduleName);
  for (const path of collectionModules) {
    for (const name of collectionSiblings(sources[path], path.endsWith('.ts') ? 'ts' : 'js')) {
      assert.ok(!names.includes(name) && name !== 'collections', `${path} imports ${name}`);
    }
  }
});
