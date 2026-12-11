import assert from 'node:assert/strict';
import test from 'node:test';
import manifest from '../.storybook/generated/manifest.mjs';
import { resolveStorybookPageSelection, validateRuntimeStoryPages } from './storybook-page-selection.mjs';

function env(proof, families, storyIds) {
  return {
    ...(proof ? { MUXUI_STORYBOOK_AUDIT_PROOF: proof } : {}),
    ...(families ? { MUXUI_STORYBOOK_FAMILIES: families } : {}),
    ...(storyIds !== undefined ? { MUXUI_STORYBOOK_STORY_IDS: storyIds } : {}),
  };
}

test('storybook page selection resolves one exact authored page and its family', () => {
  const selection = resolveStorybookPageSelection(env(
    'story',
    'NumberField',
    'muxui-react-r1-2-number-field--sizing',
  ));
  assert.equal(selection.pages.length, 1);
  assert.equal(selection.pages[0].name, 'Sizing');
  assert.equal(selection.pages[0].source, 'catalog/components/number-field/examples/react/sizing.tsx');
  assert.deepEqual(selection.families, ['NumberField']);
});

test('storybook page selection covers every page in one component family and all pages for theme proof', () => {
  const component = resolveStorybookPageSelection(env('component', 'Button'));
  assert.deepEqual(component.pages, manifest.pageIndex
    .find(({ family }) => family === 'Button').stories.map((story) => ({
      ...story,
      family: 'Button',
      storyFile: manifest.pageIndex.find(({ family }) => family === 'Button').storyFile,
    })));
  assert.ok(component.pages.every(({ family }) => family === 'Button'));

  const theme = resolveStorybookPageSelection(env('theme'));
  assert.equal(theme.pages.length, manifest.pageIndex.flatMap(({ stories }) => stories)
    .filter(({ exportName }) => exportName !== 'BrowserProof').length);
  assert.ok(theme.pages.some(({ family }) => family === 'Button'));
  assert.ok(theme.pages.some(({ family }) => family === 'NumberField'));
  assert.ok(theme.pages.every(({ exportName }) => exportName !== 'BrowserProof'));

  const familyTheme = resolveStorybookPageSelection(env('theme', 'Button'));
  assert.ok(familyTheme.pages.every(({ family, exportName }) => family === 'Button' && exportName !== 'BrowserProof'));
  const pageTheme = resolveStorybookPageSelection(env('theme', 'NumberField', 'muxui-react-r1-2-number-field--sizing'));
  assert.deepEqual(pageTheme.pages.map(({ id }) => id), ['muxui-react-r1-2-number-field--sizing']);
});

test('storybook page selection treats a Block page group like a family and lists Block pages in the full audit', () => {
  const [block] = manifest.patterns;
  assert.ok(block, 'the generated manifest lists at least one Block');
  const group = manifest.pageIndex.find(({ family }) => family === block.family);
  assert.ok(!manifest.families.some(({ family }) => family === block.family), 'a Block is not a component family');
  for (const key of [block.family, block.slug]) {
    const component = resolveStorybookPageSelection(env('component', key));
    assert.deepEqual(component.families, [block.family]);
    assert.deepEqual(component.pages.map(({ id }) => id), group.stories.map(({ id }) => id));
  }
  const [first] = group.stories;
  assert.deepEqual(resolveStorybookPageSelection(env('story', block.family, first.id)).pages.map(({ id }) => id), [first.id]);
  assert.deepEqual(resolveStorybookPageSelection(env('theme', block.family)).pages.map(({ id }) => id), group.stories.map(({ id }) => id));
  assert.throws(() => resolveStorybookPageSelection(env('story', 'Button', first.id)), /FAMILY_MISMATCH/u);

  // The full audit walks every component family itself and lists only the Block pages for the page-level audits.
  const full = resolveStorybookPageSelection({});
  assert.equal(full.proof, 'full');
  assert.deepEqual(
    full.pages.map(({ id }) => id),
    manifest.patterns.flatMap(({ family }) => manifest.pageIndex.find((page) => page.family === family).stories.map(({ id }) => id)),
  );
  assert.throws(() => resolveStorybookPageSelection(env('full', block.family)), /FULL_FILTER_UNEXPECTED/u);

  // The served index titles a Block page Blocks/<Category>/<Pattern>, whose last segment is the group key.
  const selection = resolveStorybookPageSelection(env('story', block.family, first.id));
  const runtimeEntry = { id: first.id, type: 'story', title: `Blocks/Category/${block.family}`, name: first.name };
  assert.deepEqual(validateRuntimeStoryPages(selection, { entries: { [first.id]: runtimeEntry } }), [runtimeEntry]);
});
