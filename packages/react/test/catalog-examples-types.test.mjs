import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { patternVariantExamples } from '../../../tooling/audits/repository-policy/src/pattern-variants.mjs';
import { DERIVED_API_COMPONENTS, extractionComponent } from '../api-extraction/derived-apis.mjs';
import { extractApis } from '../api-extraction/extract.mjs';
import { flatModuleName } from '../src/flat-modules.mjs';
import { runChild } from './support/child-process.mjs';
import { augmentationReach, indexSignatureCompatible, lostAugmentationReach, runTsc, tscDiagnostics, typeScript7Tsc } from './support/declaration-surface.mjs';
import { guardedPrefixes } from './support/styling-inventory.mjs';

const packageRoot = resolve(import.meta.dirname, '..');
const repositoryRoot = resolve(packageRoot, '../..');

async function currentReactExamples() {
  const descriptor = JSON.parse(await readFile(resolve(packageRoot, 'generated/descriptor.json'), 'utf8'));
  const seen = new Set();
  const examples = [];
  for (const binding of descriptor.bindings) {
    const componentId = binding.binding.split('#', 1)[0];
    const slug = componentId.slice('muxui:component:'.length);
    const artifactPath = `catalog/components/${slug}/artifact.json`;
    const artifact = JSON.parse(await readFile(resolve(repositoryRoot, artifactPath), 'utf8'));
    assert.equal(artifact.id, componentId, `${slug} artifact identity`);
    assert.ok(artifact.bindings?.['web.react'], `${slug} has a React artifact binding`);
    const examplesRoot = resolve(repositoryRoot, `catalog/components/${slug}/examples/react`);
    const files = (await readdir(examplesRoot, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith('.tsx'))
      .map((entry) => entry.name)
      .sort();
    assert.ok(files.length > 0, `${slug} has no canonical React example`);
    for (const file of files) {
      const example = `catalog/components/${slug}/examples/react/${file}`;
      assert.equal(seen.has(example), false, `duplicate canonical example ${example}`);
      seen.add(example);
      const sourcePath = resolve(repositoryRoot, example);
      assert.equal((await readFile(sourcePath, 'utf8')).length > 0, true, `${slug} example is empty`);
      examples.push({ component: { slug, family: artifact.name }, example, sourcePath });
    }
  }
  assert.equal(new Set(descriptor.bindings.map(({ binding }) => binding)).size, descriptor.bindings.length);
  assert.equal(new Set(examples.map(({ component }) => component.slug)).size, descriptor.bindings.length);
  // Pattern variants are acceptance fixtures for admitted components in composition (E-BL1-03).
  const variants = await patternVariantExamples(repositoryRoot);
  assert.ok(variants.length > 0, 'the catalog declares no pattern variant example');
  for (const variant of variants) {
    assert.equal(seen.has(variant.source), false, `duplicate canonical example ${variant.source}`);
    seen.add(variant.source);
    assert.equal(variant.text.length > 0, true, `${variant.variantId} example is empty`);
    examples.push({
      component: { slug: `pattern-${variant.patternSlug}`, family: variant.patternName },
      example: variant.source,
      sourcePath: resolve(repositoryRoot, variant.source),
    });
  }
  return examples;
}

async function linkPackageDependencies(nodeModules) {
  const source = join(packageRoot, 'node_modules');
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name === '.bin') continue;
    const destination = join(nodeModules, entry.name);
    if (entry.name.startsWith('@')) {
      await mkdir(destination, { recursive: true });
      for (const scopedEntry of await readdir(join(source, entry.name), { withFileTypes: true })) {
        await symlink(join(source, entry.name, scopedEntry.name), join(destination, scopedEntry.name), 'junction').catch(() => {});
      }
      continue;
    }
    await symlink(join(source, entry.name), destination, 'junction').catch(() => {});
  }
}

test('packed @muxui/react declarations typecheck every current catalog example', async () => {
  const exampleFiles = await currentReactExamples();

  const workspace = await mkdtemp(join(tmpdir(), 'muxui-react-packed-types-'));
  try {
    // Packing skips lifecycle scripts (pnpm rejects `--ignore-scripts` on `pack`): prepack would regenerate generated/ in place, which
    // `generate --check` in the package check has already proved current, and release preparation still packs with the scripts.
    const packResult = runChild('pnpm', ['pack', '--pack-destination', workspace, '--json', '--config.ignore-scripts=true'], {
      cwd: packageRoot,
      env: process.env,
      encoding: 'utf8',
    });
    assert.equal(packResult.status, 0, `${packResult.stdout}\n${packResult.stderr}`);
    const packRecord = JSON.parse(packResult.stdout);
    const archive = packRecord.filename;
    const extract = runChild('tar', ['-xzf', archive, '-C', workspace], { encoding: 'utf8' });
    assert.equal(extract.status, 0, `${extract.stdout}\n${extract.stderr}`);

    const consumer = join(workspace, 'consumer');
    const nodeModules = join(consumer, 'node_modules');
    const packageScope = join(nodeModules, '@muxui');
    mkdirSync(packageScope, { recursive: true });
    await cp(join(workspace, 'package'), join(packageScope, 'react'), { recursive: true });
    await linkPackageDependencies(nodeModules);

    for (const [index, { component, example, sourcePath }] of exampleFiles.entries()) {
      const destination = join(consumer, 'examples', component.slug, `${String(index).padStart(3, '0')}-${example.split('/').at(-1)}`);
      await mkdirSync(dirname(destination), { recursive: true });
      await cp(sourcePath, destination);
    }
    const themeTypeExample = join(consumer, 'examples', 'themes', 'preset.tsx');
    await mkdir(dirname(themeTypeExample), { recursive: true });
    await writeFile(themeTypeExample, `import { MUXUI_THEME_PRESETS } from '@muxui/react/themes';
import type { MuxUIThemeId } from '@muxui/react/themes';

export const selectedTheme: MuxUIThemeId = MUXUI_THEME_PRESETS[0].id;
export const selectedSwatch: string = MUXUI_THEME_PRESETS[0].swatch.primary;
`);
    const tsconfig = join(consumer, 'tsconfig.json');
    await writeFile(tsconfig, `${JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        jsx: 'react-jsx',
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: ['react', 'react-dom'],
      },
      include: ['examples/**/*.tsx'],
    }, null, 2)}\n`);
    const tsc = typeScript7Tsc();
    const typecheck = runChild(process.execPath, [tsc, '--noEmit', '-p', tsconfig], {
      cwd: consumer,
      env: process.env,
      encoding: 'utf8',
    });
    assert.equal(typecheck.status, 0, `${typecheck.stdout}\n${typecheck.stderr}`);

    // A consumer that forwards `className?: string | undefined`, or sets className or style to undefined, on a
    // Lightbox trigger compiles under exactOptionalPropertyTypes, as it did before LightboxTriggerProps followed
    // ButtonProps. ButtonProps declares those two exactly (`?: string`), where React declares them `| undefined`.
    // A handler on Record<string, unknown> assigns to onActivate too. ButtonProps's event is an interface, which
    // has no implicit index signature, where the trigger's event was an object literal type.
    const exactDirectory = join(consumer, 'exact-optional');
    await mkdir(exactDirectory, { recursive: true });
    await writeFile(join(exactDirectory, 'lightbox-trigger.tsx'), `import { LightboxTrigger } from '@muxui/react';
import type { LightboxTriggerProps } from '@muxui/react';

export const props: LightboxTriggerProps = { itemKey: 'one', className: undefined, style: undefined };
export const element = <LightboxTrigger itemKey="one" className={undefined} style={undefined}>Open</LightboxTrigger>;
export const forwarded = (className?: string) => <LightboxTrigger itemKey="one" className={className}>Open</LightboxTrigger>;

const onRecord: (event: Record<string, unknown>) => void = () => {};
export const typedHandler: LightboxTriggerProps['onActivate'] = onRecord;
export const handled = <LightboxTrigger itemKey="one" onActivate={onRecord}>Open</LightboxTrigger>;
`);
    const exactTsconfig = join(consumer, 'tsconfig.exact-optional.json');
    await writeFile(exactTsconfig, `${JSON.stringify({ extends: './tsconfig.json', compilerOptions: { exactOptionalPropertyTypes: true }, include: ['exact-optional/*.tsx'] }, null, 2)}\n`);
    assert.deepEqual(tscDiagnostics({ tsc, config: exactTsconfig, directory: consumer }), [], 'a Lightbox trigger rejects an undefined className or style, or an onActivate handler on Record<string, unknown>, under exactOptionalPropertyTypes');

    // An app switches Button and Menu.Trigger between the text form and an icon-only one from its own breakpoint, with one
    // element: `iconOnly={compact ? 'square' : undefined}`. The text form takes an explicit undefined, so the toggle compiles
    // with and without exactOptionalPropertyTypes, and each icon-only form keeps its requirements. (A `true` toggle does not
    // compile in either setting: TypeScript matches `true` against both of the IconButton trigger's name arms, and the props
    // cannot satisfy both.)
    const toggleDirectory = join(consumer, 'icon-only-toggle');
    await mkdir(toggleDirectory, { recursive: true });
    await writeFile(join(toggleDirectory, 'toggle.tsx'), `import { Button, Menu } from '@muxui/react';

declare const compact: boolean;
declare const form: 'narrow' | 'square' | undefined;
const icon = <svg aria-hidden="true" />;

export const squareButton = <Button iconOnly={compact ? 'square' : undefined} icon={icon} trailingIcon={icon}>Sort</Button>;
export const narrowButton = <Button iconOnly={compact ? 'narrow' : undefined} icon={icon}>Share</Button>;
export const formButton = <Button iconOnly={form} icon={icon}>Share</Button>;
export const textButton = <Button iconOnly={undefined}>Share</Button>;
export const squareTrigger = <Menu.Trigger iconOnly={compact ? 'square' : undefined} icon={icon} trailingIcon={icon}>Sort</Menu.Trigger>;
export const narrowTrigger = <Menu.Trigger iconOnly={compact ? 'narrow' : undefined} icon={icon}>Share</Menu.Trigger>;
export const formTrigger = <Menu.Trigger iconOnly={form} icon={icon}>Share</Menu.Trigger>;
export const textTrigger = <Menu.Trigger iconOnly={undefined}>Share</Menu.Trigger>;
export const iconTrigger = <Menu.Trigger iconOnly aria-label="Sort">{icon}</Menu.Trigger>;

// @ts-expect-error A square Button requires its icon.
export const squareButtonWithoutIcon = <Button iconOnly={compact ? 'square' : undefined}>Sort</Button>;
// @ts-expect-error A narrow Button requires the label that names it.
export const narrowButtonWithoutLabel = <Button iconOnly={compact ? 'narrow' : undefined} icon={icon} aria-label="Share" />;
// @ts-expect-error Button's icon-only forms are narrow and square.
export const alwaysButton = <Button iconOnly={compact ? true : undefined} icon={icon}>Share</Button>;
// @ts-expect-error A square Menu.Trigger requires its icon.
export const squareTriggerWithoutIcon = <Menu.Trigger iconOnly={compact ? 'square' : undefined}>Sort</Menu.Trigger>;
// @ts-expect-error An IconButton trigger requires its name.
export const iconTriggerWithoutName = <Menu.Trigger iconOnly>{icon}</Menu.Trigger>;
// @ts-expect-error An IconButton trigger's children are its icon; it takes no icon prop.
export const iconTriggerIcon = <Menu.Trigger iconOnly aria-label="Sort" icon={icon}>{icon}</Menu.Trigger>;
// @ts-expect-error An IconButton trigger takes no trailingIcon.
export const iconTriggerTrailing = <Menu.Trigger iconOnly aria-label="Sort" trailingIcon={icon}>{icon}</Menu.Trigger>;
`);
    for (const exactOptionalPropertyTypes of [false, true]) {
      const toggleTsconfig = join(consumer, `tsconfig.icon-only-toggle-${exactOptionalPropertyTypes}.json`);
      await writeFile(toggleTsconfig, `${JSON.stringify({ extends: './tsconfig.json', compilerOptions: { exactOptionalPropertyTypes }, include: ['icon-only-toggle/*.tsx'] }, null, 2)}\n`);
      assert.deepEqual(tscDiagnostics({ tsc, config: toggleTsconfig, directory: consumer }), [], `Button and Menu.Trigger toggle iconOnly with undefined and keep each form's requirements (exactOptionalPropertyTypes ${exactOptionalPropertyTypes})`);
    }

    // A consumer's `declare module 'react' { interface FormHTMLAttributes<T> { pending?: true } }` still constrains
    // PromptComposer's props where the composer owns the same name, as it did before the move: only the names the
    // composer replaces (children, dangerouslySetInnerHTML, and defaultValue, whose type it narrows) leave the form's
    // attributes, so every other owned name keeps its intersection with the form's member and takes the consumer's type.
    const hostDirectory = join(consumer, 'host-augmentation');
    await mkdir(hostDirectory, { recursive: true });
    await writeFile(join(hostDirectory, 'prompt-composer.tsx'), `import { PromptComposer } from '@muxui/react';
import type { PromptComposerProps } from '@muxui/react';

declare module 'react' {
  interface FormHTMLAttributes<T> {
    pending?: true;
  }
}

declare const props: PromptComposerProps;
export const pending: true | undefined = props.pending;
export const accepted = <PromptComposer pending />;
// @ts-expect-error The augmentation takes pending as true only, so false is outside the composer's props.
export const rejected = <PromptComposer pending={false} />;
`);
    for (const exactOptionalPropertyTypes of [false, true]) {
      const hostTsconfig = join(consumer, `tsconfig.host-augmentation-${exactOptionalPropertyTypes}.json`);
      await writeFile(hostTsconfig, `${JSON.stringify({ extends: './tsconfig.json', compilerOptions: { exactOptionalPropertyTypes }, include: ['host-augmentation/*.tsx'] }, null, 2)}\n`);
      assert.deepEqual(tscDiagnostics({ tsc, config: hostTsconfig, directory: consumer }), [], `a consumer's augmentation of React's FormHTMLAttributes still constrains PromptComposer's pending (exactOptionalPropertyTypes ${exactOptionalPropertyTypes})`);
    }

    // A library that re-exports a component writes its type into its own declarations, so every type the component's
    // props name must be one the package exports.
    const reExportDirectory = join(consumer, 're-export');
    await mkdir(reExportDirectory, { recursive: true });
    // As an ES module, where TypeScript reports a type it cannot name through the package's exports.
    await writeFile(join(reExportDirectory, 'package.json'), '{ "type": "module" }\n');
    await writeFile(join(reExportDirectory, 'library.tsx'), `import { Button, IconButton, Menu } from '@muxui/react';

export const LibraryButton = Button;
export const LibraryIconButton = IconButton;
export const LibraryMenu = Menu;
export const LibraryMenuTrigger = Menu.Trigger;
`);
    const reExportTsconfig = join(consumer, 'tsconfig.re-export.json');
    await writeFile(reExportTsconfig, `${JSON.stringify({ extends: './tsconfig.json', compilerOptions: { noEmit: false, declaration: true, emitDeclarationOnly: true, rootDir: 're-export', outDir: 're-export-out' }, include: ['re-export/*.tsx'] }, null, 2)}\n`);
    // Declaration errors are reported only when declarations are emitted, so this compile overrides runTsc's --noEmit.
    const reExport = runTsc({ tsc, config: reExportTsconfig, directory: consumer, args: ['--noEmit', 'false'] });
    assert.equal(reExport.stdout.trim(), '', 'a library with declarations on can re-export Button, IconButton and Menu');
    assert.equal(reExport.status, 0);

    // TextEditor's selection and request callbacks declare their members as methods, which compare their parameters
    // bivariantly where a function property does not (strictFunctionTypes). A consumer's narrower function is assigned
    // to each: `replace` of a string, the inline `insertImage` of one literal URL, and the inline `setColor` of one
    // literal colour. Declaring any of the three as a property fails all of these, in every configuration. A document
    // holds at least one block, so an empty one is an error, whichever way it is spelled.
    const editorDirectory = join(consumer, 'text-editor-methods');
    await mkdir(editorDirectory, { recursive: true });
    await writeFile(join(editorDirectory, 'methods.tsx'), `import type { TextEditorActionCallbacks, TextEditorDocument, TextEditorProps, TextEditorSelectionActions } from '@muxui/react/text-editor';

type ImageActions = Parameters<NonNullable<TextEditorProps['onImageRequest']>>[0];
type ColorActions = Parameters<NonNullable<TextEditorProps['onColorRequest']>>[0];

export const replace: Pick<TextEditorSelectionActions, 'replace' | 'insertAfter'> = { replace: (content: string) => true, insertAfter: (content: string) => true };
export const insertImage: ImageActions = { insertImage: (src: 'https://example.com/a.png') => true };
export const setColor: ColorActions = { setColor: (value: '#000000') => true };
export const link: TextEditorActionCallbacks = { setLink: (href: 'https://example.com') => true, unsetLink: () => true };

// @ts-expect-error A document holds at least one block.
export const empty: TextEditorDocument = { type: 'doc', content: [] };
// @ts-expect-error A list item holds a paragraph before any other block.
export const item: TextEditorDocument = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [] }] }] };
export const paragraph: TextEditorDocument = { type: 'doc', content: [{ type: 'paragraph' }] };
`);
    for (const exactOptionalPropertyTypes of [false, true]) {
      const editorTsconfig = join(consumer, `tsconfig.text-editor-methods-${exactOptionalPropertyTypes}.json`);
      await writeFile(editorTsconfig, `${JSON.stringify({ extends: './tsconfig.json', compilerOptions: { exactOptionalPropertyTypes }, include: ['text-editor-methods/*.tsx'] }, null, 2)}\n`);
      assert.deepEqual(tscDiagnostics({ tsc, config: editorTsconfig, directory: consumer }), [], `TextEditor's callback members keep method syntax and its documents their non-empty tuples (exactOptionalPropertyTypes ${exactOptionalPropertyTypes})`);
    }

    // A props type a consumer could pass where `T extends Record<string, unknown>` is required before
    // the moves still can, with and without exactOptionalPropertyTypes. An interface fails there, and
    // so does an intersection with one.
    const { indexSignatureCompatible: recordedCompatible } = JSON.parse(await readFile(resolve(packageRoot, 'test/fixtures/public-declaration-kinds.json'), 'utf8'));
    for (const exactOptionalPropertyTypes of [false, true]) {
      const compatible = indexSignatureCompatible({ directory: consumer, specifier: '@muxui/react', names: recordedCompatible, exactOptionalPropertyTypes, tsc });
      assert.deepEqual(
        recordedCompatible.filter((name) => !compatible.includes(name)),
        [],
        `types no longer assignable to Record<string, unknown> (exactOptionalPropertyTypes ${exactOptionalPropertyTypes})`,
      );
    }

    // A consumer's `declare module '@muxui/react' { interface FieldValidationProps { ... } }` still reaches
    // each type it reached before the moves: a props type that flattens an interface's members instead
    // of intersecting or extending it drops the consumer's key, as does a flattened arm of a union.
    const { reach: recordedReach } = JSON.parse(await readFile(resolve(packageRoot, 'test/fixtures/public-augmentation-reach.json'), 'utf8'));
    const reachedTypes = [...new Set(Object.values(recordedReach).flat().map((entry) => entry.split('/')[0]))];
    const reach = augmentationReach({ directory: consumer, specifier: '@muxui/react', interfaces: Object.keys(recordedReach), types: reachedTypes, tsc });
    assert.deepEqual(lostAugmentationReach(recordedReach, reach), [], 'types no longer reached by a module augmentation of their interface');
    // The Lightbox types that follow Button's: c8434f62 had them as flat copies, so the record holds no pair for them.
    assert.deepEqual(
      augmentationReach({ directory: consumer, specifier: '@muxui/react', interfaces: ['ButtonProps', 'ButtonActivationEvent'], types: ['LightboxTriggerProps', 'LightboxControlActivation'], tsc }),
      { ButtonProps: ['LightboxTriggerProps'], ButtonActivationEvent: ['LightboxControlActivation'] },
      "Lightbox types no longer reached by a module augmentation of Button's interfaces",
    );

    // Decision 0031: the packed declarations carry each derived API. The same reader runs over
    // them; names, types, enum members, and required flags match the committed derived file.
    // Defaults live in executable source, which the declarations do not carry.
    const packedGenerated = join(packageScope, 'react', 'generated');
    const packedApis = extractApis({
      declarationRoot: packedGenerated,
      components: DERIVED_API_COMPONENTS.map((component) => extractionComponent(component, {
        // generated/ is flat: a subpath module's index.ts ships under its directory's name.
        declarations: join(packedGenerated, flatModuleName(component.source).replace(/\.js$/u, '.d.ts')),
      })),
    });
    // The typed fields of the root and, recursively, of each part (with the member that renders it).
    const typed = ({ props, events, propDetails, eventDetails, types, partApis }) => JSON.parse(JSON.stringify(
      {
        props,
        events,
        propDetails,
        eventDetails,
        types,
        ...(partApis === undefined ? {} : { partApis: Object.fromEntries(Object.entries(partApis).map(([part, api]) => [part, { member: api.member, ...typed(api) }])) }),
      },
      (key, value) => (key === 'description' ? undefined : value),
    ));
    for (const { slug, name } of DERIVED_API_COMPONENTS) {
      const derived = JSON.parse(await readFile(resolve(packageRoot, 'api', `${slug}.json`), 'utf8'));
      assert.deepEqual(typed(packedApis.get(name)), typed(derived.api), `packed ${name} declarations match api/${slug}.json`);
    }

    // Server-render the supplemental families' catalog examples from the packed package.
    const renderedSlugs = ['text', 'image', 'avatar', 'select-native'];
    const renderDist = join(consumer, 'render-dist');
    const renderConfig = join(consumer, 'tsconfig.render.json');
    await writeFile(renderConfig, `${JSON.stringify({
      extends: './tsconfig.json',
      // ES module output so Node runs the emitted examples directly.
      compilerOptions: { noEmit: false, outDir: 'render-dist', rootDir: 'examples', module: 'ES2022', moduleResolution: 'Bundler' },
      include: renderedSlugs.map((slug) => `examples/${slug}/*.tsx`),
    }, null, 2)}\n`);
    const emit = runChild(process.execPath, [tsc, '-p', renderConfig], { cwd: consumer, env: process.env, encoding: 'utf8' });
    assert.equal(emit.status, 0, `${emit.stdout}\n${emit.stderr}`);
    await writeFile(join(renderDist, 'package.json'), '{ "type": "module" }\n');
    const renderProbe = join(renderDist, 'render.mjs');
    await writeFile(renderProbe, `import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const markup = {};
for (const slug of ${JSON.stringify(renderedSlugs)}) {
  for (const file of await readdir(new URL(\`./\${slug}/\`, import.meta.url))) {
    const module = await import(\`./\${slug}/\${file}\`);
    const examples = Object.values(module).filter((value) => typeof value === 'function');
    assert.ok(examples.length > 0, \`\${slug}/\${file} exports an example component\`);
    // A family can have several examples, so keep the markup of all of them.
    markup[slug] = (markup[slug] ?? '') + examples.map((Example) => renderToStaticMarkup(React.createElement(Example))).join('');
  }
}
assert.match(markup.text, /<h2 class="muxui-text muxui-text--heading-md">Account<\\/h2>/);
assert.match(markup.text, /class="muxui-text muxui-text--mono-sm"/);
assert.match(markup.image, /<img[^>]*class="muxui-image muxui-image--radius-md muxui-image--fit-cover"/);
assert.match(markup.image, /style="--muxui-image-ratio:320 \\/ 180"/);
assert.match(markup.avatar, /<span[^>]*class="muxui-avatar__fallback"[^>]*>AB<\\/span>/);
assert.match(markup.avatar, /<span role="img" aria-label="Andrew"[^>]*data-muxui-image-state="loading">/);
assert.doesNotMatch(markup.avatar, /<span[^>]*hidden=""[^>]*>AB</);
assert.match(markup['select-native'], /<label[^>]*for="([^"]+)"[^>]*>Saved panel<\\/label><select[^>]*id="\\1"/);
`);
    const rendered = runChild(process.execPath, [renderProbe], { cwd: consumer, env: process.env, encoding: 'utf8' });
    assert.equal(rendered.status, 0, `${rendered.stdout}\n${rendered.stderr}`);

    const loader = join(consumer, 'trace-loader.mjs');
    await writeFile(loader, `export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'marked' || specifier.startsWith('@tiptap/') || specifier === 'shiki' || specifier.startsWith('shiki/') || specifier.startsWith('@shikijs/')) process.stderr.write(\`FORBIDDEN_EDGE:\${specifier}\\n\`);
  return nextResolve(specifier, context);
}\n`);
    const runImportProbe = async (name, source, env = process.env) => {
      const probe = join(consumer, `${name}.mjs`);
      await writeFile(probe, `${source}\n`);
      return runChild(process.execPath, ['--loader', loader, probe], {
        cwd: consumer,
        env,
        encoding: 'utf8',
      });
    };
    const rootProbe = await runImportProbe('root-runtime', `import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as MuxUI from '@muxui/react';
import * as themes from '@muxui/react/themes';
assert.ok(MuxUI.Button, 'root runtime loads Button');
assert.equal(themes.MUXUI_THEME_PRESETS.length, 15, 'packed theme metadata loads');
const packageEntry = await import.meta.resolve('@muxui/react');
if (!import.meta.resolve('@muxui/react/themes.css').endsWith('/generated/themes.css')) throw new Error('themes stylesheet resolution');
if (!import.meta.resolve('@muxui/react/themes-apca.css').endsWith('/generated/themes-apca.css')) throw new Error('APCA themes stylesheet resolution');
await access(fileURLToPath(new URL('../generated/themes.css', packageEntry)));
await access(fileURLToPath(new URL('../generated/themes-apca.css', packageEntry)));
await access(fileURLToPath(new URL('../generated/themes.mjs', packageEntry)));
function PackedCommands() {
  const palette = MuxUI.useCommandPalette({ commands: [{ id: 'cafe', title: 'Café' }], defaultQuery: 'cafe' });
  assert.equal(palette.filteredCommands[0]?.id, 'cafe');
  assert.equal(palette.getItemProps(palette.filteredCommands[0]).closeOnSelect, false);
  return React.createElement(MuxUI.ColorSwatch, { color: '#ff0000', secondaryColor: '#0000ff', shape: 'circle' });
}
const markup = renderToStaticMarkup(React.createElement(PackedCommands));
assert.match(markup, /data-muxui-shape="circle"/);
assert.match(markup, /data-muxui-two-tone/);
assert.match(markup, /--muxui-color-swatch-secondary/);
// CodeBlock renders plain on the server: no Shiki module, engine or grammar loads (the loader reports any).
const code = renderToStaticMarkup(React.createElement(MuxUI.CodeBlock, { source: 'const x = 1;', language: 'typescript' }));
assert.ok(code.includes('const x = 1;'));
assert.ok(!code.includes(${JSON.stringify(guardedPrefixes.codeBlockToken)}));
`);
    assert.equal(rootProbe.status, 0, `${rootProbe.stdout}\n${rootProbe.stderr}`);
    assert.doesNotMatch(rootProbe.stderr, /FORBIDDEN_EDGE:/u, 'root import and CodeBlock SSR must not evaluate editor, Markdown or Shiki dependencies');

    const markdownProbe = await runImportProbe('markdown-runtime', "import * as Markdown from '@muxui/react/markdown'; if (!Markdown.Markdown) throw new Error('Markdown subpath did not load');");
    assert.equal(markdownProbe.status, 0, `${markdownProbe.stdout}\n${markdownProbe.stderr}`);
    assert.match(markdownProbe.stderr, /FORBIDDEN_EDGE:marked/u, 'Markdown subpath must evaluate its parser dependency');
    assert.doesNotMatch(markdownProbe.stderr, /FORBIDDEN_EDGE:@tiptap\//u, 'Markdown subpath must not evaluate the editor dependency');

    const editorProbe = await runImportProbe('editor-runtime', "import * as TextEditor from '@muxui/react/text-editor'; if (!TextEditor.TextEditor) throw new Error('TextEditor subpath did not load');");
    assert.equal(editorProbe.status, 0, `${editorProbe.stdout}\n${editorProbe.stderr}`);
    assert.match(editorProbe.stderr, /FORBIDDEN_EDGE:@tiptap\//u, 'TextEditor subpath must evaluate its editor dependency');

    // CodeBlock hydrates and then highlights on the client, with exact copy text, and the package ships Shiki's licence
    // files. React's act needs its development build.
    const codeBlockProbe = await runImportProbe('code-block-client', `import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import React, { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { CodeBlock } from '@muxui/react';
const entry = import.meta.resolve('@muxui/react');
const manifest = JSON.parse(await readFile(new URL('../package.json', entry), 'utf8'));
assert.equal(manifest.dependencies.shiki, ${JSON.stringify(JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8')).dependencies.shiki)});
for (const file of ['shiki.MIT.txt', 'shiki-vscode-textmate.MIT.txt', 'shiki-oniguruma.NOTICES.txt']) await access(new URL('../licenses/' + file, entry));
const source = '\\tconst value = "<script>&";\\r\\n  // retained  \\n';
const element = React.createElement(CodeBlock, { source, language: 'typescript' });
const html = renderToString(element);
assert.ok(!html.includes(${JSON.stringify(guardedPrefixes.codeBlockToken)}));
const dom = new JSDOM('<!doctype html><div id="root">' + html + '</div>', { pretendToBeVisual: true });
for (const name of [...Object.getOwnPropertyNames(dom.window).filter((name) => /^(HTML|SVG)\\w*Element$/.test(name)), 'window', 'document', 'Document', 'DocumentFragment', 'Node', 'NodeFilter', 'Element', 'Event', 'MutationObserver', 'CSS', 'getComputedStyle']) {
  if (dom.window[name] !== undefined) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: name === 'window' ? dom.window : dom.window[name] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
dom.window.Element.prototype.scrollTo = () => {};
const writes = [];
Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async (value) => writes.push(value) } });
const errors = [];
let root;
await act(async () => { root = hydrateRoot(document.querySelector('#root'), element, { onRecoverableError: (error) => errors.push(error.message) }); });
for (let count = 0; count < 200 && !document.querySelector('.muxui-code-block__token-link'); count++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
assert.deepEqual(errors, []);
assert.ok(document.querySelector('.muxui-code-block__token-link'));
assert.equal(document.querySelector('code').textContent, source);
assert.equal(document.querySelector('script'), null);
await act(async () => document.querySelector('button').click());
assert.deepEqual(writes, [source]);
await act(async () => root.unmount());
dom.window.close();`, { ...process.env, NODE_ENV: 'development' });
    assert.equal(codeBlockProbe.status, 0, `${codeBlockProbe.stdout}\n${codeBlockProbe.stderr}`);
    assert.match(codeBlockProbe.stderr, /FORBIDDEN_EDGE:shiki/u, 'client highlighting must evaluate Shiki');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
