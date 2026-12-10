import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { parseAst } from 'vite';
import { JSDOM } from 'jsdom';
import { resolve } from 'node:path';
import { createDom, installDom } from './support/dom.mjs';
import { exactLockedProblems, readLockfile } from './support/locked-dependencies.mjs';
import {
  AlertDialog,
  Calendar,
  Checkbox,
  CheckboxField,
  ComboBox,
  CommandPalette,
  DatePicker,
  DateRangePicker,
  Disclosure,
  DisclosureGroup,
  HeaderNav,
  Lightbox,
  LightboxBackdrop,
  LightboxClose,
  LightboxContent,
  LightboxNext,
  LightboxPopup,
  LightboxPrevious,
  LightboxTrigger,
  MultiSelect,
  NumberField,
  PaymentInput,
  RangeCalendar,
  SearchField,
  Select,
  Sidebar,
  Tabs,
  TagGroup,
  TagSelect,
  Tree,
} from '../generated/index.mjs';
import { TextEditor } from '../generated/text-editor.js';

const packageRoot = resolve(import.meta.dirname, '..');

// Every module specifier a source imports or re-exports, parsed rather than matched,
// so formatting (such as a newline after `from`) cannot hide an import.
function moduleSpecifiers(source, lang = 'js') {
  const specifiers = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node === null || typeof node !== 'object') return undefined;
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(node.type) && typeof node.source?.value === 'string') specifiers.push(node.source.value);
    return Object.values(node).forEach(visit);
  };
  visit(parseAst(source, { lang }));
  return specifiers;
}

// Lucide draws an X at 2 of its 24 viewBox units, so the line follows the icon's size. base.css draws the shapes of a list of part
// classes at 1.5px. `xIconUses` reads a source: how many times it references the imported X icon, and the `muxui-` classes in the
// arguments of the calls that render it, so the list can be held to the icons the sources render.
const xIconModule = 'lucide-react/dist/esm/icons/x.mjs';
function xIconUses(source, lang) {
  const ast = parseAst(source, { lang });
  const binding = ast.body.find((node) => node.type === 'ImportDeclaration' && node.source.value === xIconModule)?.specifiers[0].local.name;
  let references = 0;
  const classes = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node === null || typeof node !== 'object') return undefined;
    if (node.type === 'Identifier' && node.name === binding) references += 1;
    if (node.type === 'CallExpression' && node.arguments.some((argument) => argument.type === 'Identifier' && argument.name === binding)) {
      classes.push(...source.slice(node.start, node.end).match(/muxui-[a-z0-9_-]+/gu) ?? []);
    }
    return Object.values(node).forEach(visit);
  };
  if (binding !== undefined) visit(ast.body.filter((node) => node.type !== 'ImportDeclaration'));
  return { references, classes };
}
/** The classes whose shapes base.css draws at 1.5px, sorted. */
function xIconStrokeList(css) {
  const rule = css.match(/:where\(([^)]*)\) > \* \{\s*stroke-width: 1\.5;\s*vector-effect: non-scaling-stroke;\s*\}/u);
  assert.ok(rule, 'base.css has the X stroke rule');
  return rule[1].split(',').map((name) => name.trim().replace(/^\./u, '')).sort();
}
const lucideSpecifiers = (source, lang) => moduleSpecifiers(source, lang).filter((specifier) => specifier.startsWith('lucide-react'));
// Deep default imports keep unbundled Node consumers off the full icon barrel.
const nonDeepLucideImports = (source, lang) => lucideSpecifiers(source, lang).filter((specifier) => !/^lucide-react\/dist\/esm\/icons\/[a-z0-9-]+\.mjs$/u.test(specifier));

test('the Lucide import scan reads syntax, not source formatting', () => {
  assert.deepEqual(nonDeepLucideImports("import Check from 'lucide-react/dist/esm/icons/check.mjs';"), []);
  assert.deepEqual(nonDeepLucideImports("import { Bell } from\n  'lucide-react';"), ['lucide-react']);
  assert.deepEqual(nonDeepLucideImports("export { Bell } from\n'lucide-react';\nexport * from 'lucide-react/dist/esm/lucide-react.mjs';"), ['lucide-react', 'lucide-react/dist/esm/lucide-react.mjs']);
  assert.deepEqual(nonDeepLucideImports("const icons = await import(\n'lucide-react');"), ['lucide-react']);
  assert.deepEqual(nonDeepLucideImports("import type { LucideProps } from 'lucide-react';\nconst size: number = 1;", 'ts'), ['lucide-react']);
});

test('the X icon scan reads the class of each use, and the stroke rule is read as a list', () => {
  const source = `import XIcon from '${xIconModule}';\nh(XIcon, { className: 'muxui-a__x-icon', size: 12 }); bar(XIcon, 'muxui-b__x-icon');`;
  assert.deepEqual(xIconUses(source), { references: 2, classes: ['muxui-a__x-icon', 'muxui-b__x-icon'] });
  assert.deepEqual(xIconUses("import Check from 'lucide-react/dist/esm/icons/check.mjs';\nh(Check, { className: 'muxui-c__icon' });"), { references: 0, classes: [] });
  assert.deepEqual(xIconStrokeList(':where(\n  .muxui-b__x-icon,\n  .muxui-a__x-icon\n) > * {\n  stroke-width: 1.5;\n  vector-effect: non-scaling-stroke;\n}'), ['muxui-a__x-icon', 'muxui-b__x-icon']);
});

test('Lucide stays an exact internal, tree-shakeable dependency with no public leakage', async () => {
  const manifest = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
  const version = manifest.dependencies['lucide-react'];
  // Exact specifier, locked to that version, with a retained npm integrity.
  assert.deepEqual(exactLockedProblems(await readLockfile(), 'packages/react', { dependencies: { 'lucide-react': version } }), []);

  // Deep default imports keep unbundled Node consumers off the full icon barrel.
  // Which icons a file uses is not inventoried: Lucide is the default icon source.
  const sourceRoot = resolve(packageRoot, 'src');
  const sourceFiles = (await readdir(sourceRoot, { recursive: true }))
    .filter((file) => /\.(?:mjs|ts)$/u.test(file) && !file.endsWith('.d.ts') && file !== 'generate.mjs');
  let lucideImports = 0;
  const xIconClasses = [];
  for (const file of sourceFiles.sort()) {
    const source = await readFile(resolve(sourceRoot, file), 'utf8');
    const lang = file.endsWith('.ts') ? 'ts' : 'js';
    lucideImports += lucideSpecifiers(source, lang).length;
    assert.deepEqual(nonDeepLucideImports(source, lang), [], `${file} imports Lucide only through per-icon modules`);
    const xIcons = xIconUses(source, lang);
    assert.equal(xIcons.classes.length, xIcons.references, `${file} gives each of its ${xIcons.references} X icons one part class`);
    xIconClasses.push(...xIcons.classes);
  }
  assert.ok(lucideImports > 0, 'renderer sources import Lucide icons');
  // base.css draws the shapes of exactly the X icons the sources render at 1.5px, so a new X icon joins its list.
  assert.ok(xIconClasses.length >= 13, 'the sources render X icons');
  assert.deepEqual(xIconStrokeList(await readFile(resolve(sourceRoot, 'styles/base.css'), 'utf8')), [...new Set(xIconClasses)].sort());

  const generatedRoot = resolve(packageRoot, 'generated');
  const generatedFiles = await readdir(generatedRoot);
  const publicEntry = await readFile(resolve(generatedRoot, 'index.mjs'), 'utf8');
  for (const file of generatedFiles.filter((name) => name.endsWith('.d.ts'))) {
    assert.doesNotMatch(await readFile(resolve(generatedRoot, file), 'utf8'), /lucide|\bIconProps\b|LucideProps|LucideIcon/u, file);
  }
  assert.doesNotMatch(publicEntry, /lucide-react|lucide-[a-z-]+|IconProps/u);

  const lucideManifest = JSON.parse(await readFile(resolve(packageRoot, 'node_modules/lucide-react/package.json'), 'utf8'));
  assert.equal(lucideManifest.version, version);
  assert.equal(lucideManifest.sideEffects, false);
  const checkModule = await import('lucide-react/dist/esm/icons/check.mjs');
  assert.equal(typeof checkModule.default, 'object');
});

test('MuxUI affordances render the Lucide glyph mapping as decorative SVGs', () => {
  const markup = renderToString(React.createElement('div', null,
    React.createElement(Checkbox, { defaultChecked: true }, 'Complete'),
    React.createElement(Checkbox, { indeterminate: true }, 'Mixed'),
    React.createElement(SearchField, { label: 'Search', defaultValue: 'MuxUI' }),
    React.createElement(NumberField, { label: 'Quantity', defaultValue: 2 }),
    React.createElement(DatePicker, { label: 'Due date', defaultValue: '2026-08-26' }),
    React.createElement(DateRangePicker, { label: 'Trip', defaultValue: { start: '2026-08-26', end: '2026-09-01' } }),
    React.createElement(Calendar, { label: 'Calendar', value: '2026-08-26' }),
    React.createElement(RangeCalendar, { label: 'Range calendar', value: { start: '2026-08-26', end: '2026-09-01' } }),
    React.createElement(ComboBox, { label: 'City', items: ['Melbourne'] }),
    React.createElement(Select, { label: 'Country', items: ['Australia'] }),
    React.createElement(TagGroup, { label: 'Tags', items: ['MuxUI'], onRemove: () => {} }),
    React.createElement(Tree, { 'aria-label': 'Navigation', items: [{ id: 'root', label: 'Root', children: [{ id: 'child', label: 'Child' }] }] }),
    React.createElement(DisclosureGroup, null, React.createElement(Disclosure, { id: 'details', title: 'Details' }, 'More')),
    React.createElement(CheckboxField.Root, { defaultChecked: true }, React.createElement(CheckboxField.Button, null, React.createElement(CheckboxField.Indicator), 'Accept')),
    React.createElement(CheckboxField.Root, { indeterminate: true }, React.createElement(CheckboxField.Button, null, React.createElement(CheckboxField.Indicator), 'Mixed')),
  ));
  const dom = new JSDOM(`<!doctype html>${markup}`);
  const iconCases = [
    ['.muxui-checkbox__indicator[data-muxui-state-selected] svg', 'lucide-check', null],
    ['.muxui-checkbox__indicator[data-muxui-state-indeterminate] svg', 'lucide-minus', null],
    ['.muxui-search-field__clear svg', 'lucide-x', 'Clear search'],
    ['.muxui-number-field__decrement svg', 'lucide-minus', 'Decrease'],
    ['.muxui-number-field__increment svg', 'lucide-plus', 'Increase'],
    ['.muxui-date-trigger svg', 'muxui-icon--sm', 'Open calendar'],
    ['.muxui-calendar__previous svg', 'lucide-chevron-left', 'Previous month'],
    ['.muxui-calendar__next svg', 'lucide-chevron-right', 'Next month'],
    ['.muxui-combo-box__arrow', 'lucide-chevron-down', 'Show options'],
    ['.muxui-select__arrow', 'lucide-chevron-down', null],
    ['.muxui-tag-group__remove svg', 'lucide-x', 'Remove'],
    ['.muxui-tree__toggle svg', 'lucide-chevron-right', 'Toggle'],
  ];
  for (const [selector, className, label] of iconCases) {
    const icon = dom.window.document.querySelector(selector);
    assert.ok(icon, `missing icon ${className}`);
    assert.equal(icon.classList.contains(className), true);
    assert.equal(icon.getAttribute('aria-hidden'), 'true');
    assert.equal(icon.getAttribute('focusable'), 'false');
    if (label !== null) assert.equal(icon.closest('button')?.getAttribute('aria-label'), label);
  }
  for (const selector of ['.muxui-calendar__previous svg', '.muxui-calendar__next svg']) {
    const icon = dom.window.document.querySelector(selector);
    assert.equal(icon?.classList.contains('muxui-icon'), true);
    assert.equal(icon?.classList.contains('muxui-icon--sm'), true);
  }
  // Disclosure's trigger is named by its visible title, not an aria-label.
  const disclosureIcon = dom.window.document.querySelector('.muxui-disclosure__trigger svg');
  assert.ok(disclosureIcon, 'missing icon lucide-chevron-down');
  assert.equal(disclosureIcon.classList.contains('lucide-chevron-down'), true);
  assert.equal(disclosureIcon.getAttribute('aria-hidden'), 'true');
  assert.equal(disclosureIcon.getAttribute('focusable'), 'false');
  const disclosureTrigger = disclosureIcon.closest('button');
  assert.equal(disclosureTrigger?.getAttribute('aria-label'), null);
  assert.equal(disclosureTrigger?.textContent, 'Details');
  // CheckboxField's input is named by its wrapping label text, not an aria-label.
  for (const [state, className, label] of [['selected', 'lucide-check', 'Accept'], ['indeterminate', 'lucide-minus', 'Mixed']]) {
    const icon = dom.window.document.querySelector(`.muxui-checkbox-field[data-muxui-state-${state}] .muxui-checkbox-field__indicator svg`);
    assert.ok(icon, `missing icon ${className}`);
    assert.equal(icon.classList.contains(className), true);
    assert.equal(icon.getAttribute('aria-hidden'), 'true');
    assert.equal(icon.getAttribute('focusable'), 'false');
    const fieldLabel = icon.closest('label');
    assert.equal(fieldLabel?.textContent, label);
    const input = fieldLabel?.querySelector('input[type="checkbox"]');
    assert.ok(input);
    assert.equal(input.getAttribute('aria-label'), null);
  }
  const treeIcon = dom.window.document.querySelector('.muxui-tree__toggle svg');
  // A stroked chevron, as Select and ComboBox draw theirs, not a filled wedge.
  assert.equal(treeIcon?.getAttribute('fill'), 'none');
  assert.equal(treeIcon?.getAttribute('stroke'), 'currentColor');
  const calendarIcons = dom.window.document.querySelectorAll('.muxui-date-trigger svg');
  assert.equal(calendarIcons.length, 2);
  for (const icon of calendarIcons) {
    assert.equal(icon.classList.contains('lucide-calendar'), false);
    assert.deepEqual([...icon.children].map((child) => [
      child.tagName.toLowerCase(),
      child.getAttribute('d'),
      child.getAttribute('width'),
      child.getAttribute('height'),
      child.getAttribute('x'),
      child.getAttribute('y'),
      child.getAttribute('rx'),
    ]), [
      ['path', 'M8 2v4', null, null, null, null, null],
      ['path', 'M16 2v4', null, null, null, null, null],
      ['rect', null, '18', '18', '3', '4', '2'],
      ['path', 'M3 10h18', null, null, null, null, null],
    ]);
  }
  dom.window.close();
});

const r16Items = [{ id: 'react', label: 'React' }, { id: 'css', label: 'CSS' }];
const h = React.createElement;
// Each R1.6 Lucide root renders every affordance; `open` names triggers to click
// first. Expected labels come from the owning control; null marks an icon with
// no interactive ancestor, which must stay decorative beside its text.
const r16IconCases = [
  ['AlertDialog', () => h(AlertDialog.Root, { defaultOpen: true }, h(AlertDialog.Trigger, null, 'Delete'), h(AlertDialog.Backdrop, null, h(AlertDialog.Popup, null, h(AlertDialog.Content, null, h(AlertDialog.Title, null, 'Delete?'), h(AlertDialog.Close), h(AlertDialog.Actions, null, h(AlertDialog.Close, null, 'Cancel')))))), [], [
    ['lucide-x', 'Close'],
  ]],
  ['CommandPalette', () => h(CommandPalette.Root, { defaultOpen: true }, h(CommandPalette.Trigger, null, 'Commands'), h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { 'aria-label': 'Commands' }, h(CommandPalette.Close), h(CommandPalette.Content, null, h(CommandPalette.Chips, null, h(CommandPalette.Chip, null, 'Docs', h(CommandPalette.ChipRemove))), h(CommandPalette.Input, { 'aria-label': 'Search commands' }), h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'docs', title: 'Open docs', textValue: 'Open docs' })))))), [], [
    ['lucide-x', 'Close'],
    ['lucide-x', 'Remove chip'],
  ]],
  ['HeaderNav', () => h(HeaderNav.Root, null, h(HeaderNav.Logo, { href: '/' }, 'Mux'), h(HeaderNav.MobileTrigger, null, h(HeaderNav.NavButton, { href: '/docs' }, 'Docs'))), ['.muxui-header-nav__mobile-trigger'], [
    ['lucide-menu', 'Open navigation'],
    ['lucide-x', 'Close navigation'],
  ]],
  ['Sidebar', () => h(Sidebar.Root, null, h(Sidebar.Search), h(Sidebar.NavList, null, h(Sidebar.NavItem, { href: '/docs', items: [{ href: '/docs/a', label: 'A' }] }, 'Docs'), h(Sidebar.NavItem, { href: 'https://example.com', external: true }, 'External')), h(Sidebar.AccountCard, { name: 'Ada', email: 'ada@example.com' }, h(Sidebar.AccountMenu, { items: ['Profile'] })), h(Sidebar.MobileTrigger, null, 'Menu')), ['.muxui-sidebar__mobile-trigger'], [
    ['lucide-search', null],
    ['lucide-chevron-down', 'Docs'],
    ['lucide-external-link', 'External'],
    ['lucide-chevrons-up-down', 'Account options'],
    ['lucide-menu', 'Open navigation'],
    ['lucide-x', 'Close navigation'],
  ]],
  ['MultiSelect', () => h(MultiSelect.Root, { label: 'Technologies', items: r16Items, showSearch: true, defaultSelectedKeys: new Set(['react']) }, (item) => h(MultiSelect.Item, { id: item.id, textValue: item.label }, item.label)), ['.muxui-multi-select__trigger'], [
    ['lucide-chevron-down', 'Technologies'],
    ['lucide-search', null],
  ]],
  ['PaymentInput', () => h(PaymentInput.Root, null, h(PaymentInput.Label, null, 'Card number'), h(PaymentInput.Group, null, h(PaymentInput.Input, { inputMode: 'numeric' }), h(PaymentInput.CardIcon))), [], [
    ['lucide-credit-card', null],
  ]],
  ['TagSelect', () => h(TagSelect.Root, { label: 'Tags', items: r16Items, defaultSelectedKeys: new Set(['react', 'css']) }, (item) => item.label), [], [
    ['lucide-x', 'Remove React'],
    ['lucide-x', 'Remove CSS'],
  ]],
  ['Lightbox', () => h(Lightbox, { items: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], defaultOpen: true }, h(LightboxTrigger, { itemKey: 'a' }, 'Open'), h(LightboxBackdrop, null, h(LightboxPopup, null, h(LightboxContent, { renderContent: () => 'Slide' }), h(LightboxPrevious), h(LightboxNext), h(LightboxClose)))), [], [
    ['lucide-chevron-left', 'Previous'],
    ['lucide-chevron-right', 'Next'],
    ['lucide-x', 'Close'],
  ]],
  ['TextEditor', () => h(TextEditor, { label: 'Note', toolbar: 'advanced', floating: true }), [], [
    ['lucide-letter-b', 'Bold'],
    ['lucide-italic', 'Italic'],
    ['lucide-underline', 'Underline'],
    ['lucide-type', 'Text color'],
    ['lucide-link', 'Insert link'],
    ['lucide-image', 'Insert image'],
    ['lucide-text-align-start', 'Align left'],
    ['lucide-text-align-center', 'Align center'],
    ['lucide-text-align-end', 'Align right'],
    ['lucide-list', 'Bullet list'],
    ['lucide-sparkles', 'Generate with AI'],
  ]],
];

function controlName(control) {
  const label = control.getAttribute('aria-label');
  if (label !== null) return label.trim();
  const labelledBy = control.getAttribute('aria-labelledby');
  if (labelledBy) return labelledBy.split(/\s+/u).map((id) => control.ownerDocument.getElementById(id)?.textContent ?? '').join(' ').trim();
  const clone = control.cloneNode(true);
  for (const svg of clone.querySelectorAll('svg')) svg.remove();
  return clone.textContent.trim();
}

test('R1.6 Lucide roots keep icons decorative and take accessible names from the owning control', async () => {
  const { restore } = createDom('<div id="root"></div>', { layoutStubs: true });
  try {
    for (const [name, fixture, openSelectors, expected] of r16IconCases) {
      const container = document.createElement('div');
      document.body.append(container);
      const root = createRoot(container);
      try {
        await act(async () => root.render(h(fixture)));
        for (const selector of openSelectors) {
          const trigger = document.querySelector(selector);
          assert.ok(trigger, `${name} trigger ${selector}`);
          await act(async () => trigger.click());
        }
        const icons = [...document.querySelectorAll('svg.lucide')].map((svg) => {
          const control = svg.closest('button, summary, a[href], [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"]');
          assert.equal(svg.getAttribute('aria-hidden'), 'true', `${name} ${svg.getAttribute('class')} is hidden from assistive technology`);
          assert.equal(svg.hasAttribute('tabindex'), false, `${name} ${svg.getAttribute('class')} is not focusable`);
          assert.equal(svg.getAttribute('focusable'), 'false', `${name} ${svg.getAttribute('class')} opts out of legacy SVG focus`);
          return [[...svg.classList].find((className) => className.startsWith('lucide-')), control ? controlName(control) : null];
        });
        assert.deepEqual(icons, expected, `${name} icon labels`);
      } finally {
        await act(async () => root.unmount());
        // Tiptap destroys its view on a timer after unmount; let it run while the DOM exists.
        await new Promise((done) => setTimeout(done, 10));
        document.body.replaceChildren();
      }
    }
  } finally {
    restore();
  }
});

// Tabs renders its overflow scroll buttons only after measuring overflow, so
// the viewport reports a scrollable extent that jsdom cannot lay out itself.
test('Tabs overflow scroll buttons render the Lucide chevrons as decorative SVGs', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom, { layoutStubs: true });
  const viewportClass = 'muxui-tabs__motion-overflow-viewport';
  for (const [property, value] of [['scrollWidth', 400], ['clientWidth', 100], ['scrollHeight', 400], ['clientHeight', 100]]) {
    Object.defineProperty(dom.window.HTMLElement.prototype, property, {
      configurable: true,
      get() { return this.classList.contains(viewportClass) ? value : 0; },
    });
  }
  const items = ['One', 'Two', 'Three'].map((label) => ({ id: label.toLowerCase(), label, panel: label }));
  const root = createRoot(document.querySelector('#root'));
  try {
    await act(async () => root.render(React.createElement('div', null,
      React.createElement(Tabs, { 'aria-label': 'Horizontal', variant: 'overflow', items }),
      React.createElement(Tabs, { 'aria-label': 'Vertical', variant: 'overflow', orientation: 'vertical', items }))));
    const iconCases = [
      ['.muxui-tabs__motion-edge--left svg', 'lucide-chevron-left', 'Scroll tabs left'],
      ['.muxui-tabs__motion-edge--right svg', 'lucide-chevron-right', 'Scroll tabs right'],
      ['.muxui-tabs__motion-edge--before svg', 'lucide-chevron-up', 'Scroll tabs up'],
      ['.muxui-tabs__motion-edge--after svg', 'lucide-chevron-down', 'Scroll tabs down'],
    ];
    for (const [selector, className, label] of iconCases) {
      const icon = document.querySelector(selector);
      assert.ok(icon, `missing icon ${className}`);
      assert.equal(icon.classList.contains(className), true);
      assert.equal(icon.getAttribute('aria-hidden'), 'true');
      assert.equal(icon.getAttribute('focusable'), 'false');
      assert.equal(icon.closest('button')?.getAttribute('aria-label'), label);
    }
  } finally {
    await act(async () => root.unmount());
    for (const property of ['scrollWidth', 'clientWidth', 'scrollHeight', 'clientHeight']) {
      delete dom.window.HTMLElement.prototype[property];
    }
    restore();
  }
});
