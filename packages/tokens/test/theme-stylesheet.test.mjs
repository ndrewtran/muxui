import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { compileScalePresetTheme, compileThemeStylesheet, generateScaleTheme } from '../src/authoring.mjs';
import { muxCommit, themeStylesheetFile } from '../src/theme-css.mjs';

const { document: harbour } = compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour' });

test('a theme stylesheet scopes four blocks to the document id in the tokens layer', () => {
  const { css, body, tokenIds } = compileThemeStylesheet(harbour, { source });
  const scope = "[data-muxui-theme='standard-harbour']";
  assert.deepEqual([...body.matchAll(/^(\S.*) \{$/gmu)].map(([, selector]) => selector), [
    `${scope}:not([data-muxui-color-scheme='dark']):not([data-muxui-contrast='more'])`,
    `${scope}:not([data-muxui-color-scheme='dark'])[data-muxui-contrast='more']`,
    `${scope}[data-muxui-color-scheme='dark']:not([data-muxui-contrast='more'])`,
    `${scope}[data-muxui-color-scheme='dark'][data-muxui-contrast='more']`,
  ]);
  assert.equal(css, `@layer muxui.tokens, muxui.components, muxui.utilities;\n\n@layer muxui.tokens {\n${body}\n}\n`);
  assert.equal([...body.matchAll(/^  --muxui-/gmu)].length, tokenIds.length * 4);
  // Values are resolved: a plain alias of a ramp step is written as that step's colour.
  assert.match(body, /^  --muxui-semantic-color-neutral-50: #[0-9a-f]{6};$/mu);
});

test('a theme stylesheet takes a root or class scope and refuses any other selector', () => {
  assert.match(compileThemeStylesheet(harbour, { source, scope: ':root' }).body, /^:root:not\(\[data-muxui-color-scheme='dark'\]\)/u);
  assert.match(compileThemeStylesheet(harbour, { source, scope: '.brand' }).body, /^\.brand:not\(/u);
  for (const scope of ['body', "[data-muxui-theme='a'] { color: red }", "[data-muxui-theme=\"a\"]", '']) {
    assert.throws(() => compileThemeStylesheet(harbour, { source, scope }), /MUXUI_THEME_STYLESHEET_SCOPE_INVALID/u);
  }
});

// An invented Scale theme: moss green on a violet-grey neutral, rounder corners, a lighter label weight.
const mossScale = { mode: 'standard', presetId: 'example-moss', namedColor: '#3d7a5c', neutralColor: '#6d6a75', whiteAnchor: false, contrastPivot: 'auto', contrastAlgorithm: 'wcag2-endpoint-v1', curvature: 1 };
const themeDocument = (id, overrides, scale) => ({
  schema: 'muxui-theme-authoring-v1',
  id: `muxui:theme:${id}`,
  source: source.id,
  tokenContractVersion: source.tokenContractVersion,
  modes: structuredClone(source.theme.modeAxes),
  overrides,
  ...(scale ? { scale } : {}),
});
const moss = themeDocument('example-moss', {
  ...generateScaleTheme({ source, ...mossScale }).assignments,
  'semantic.typography.label-weight': { type: 'number', unit: 'unitless', value: 500 },
}, mossScale);
const blocks = (body) => body.split('\n\n');

test('a theme stylesheet declares the radii and weight a document changes, with everything that reads them', () => {
  const { body, tokenIds } = compileThemeStylesheet(moss, { source });
  const { tokenIds: presetIds } = compileThemeStylesheet(harbour, { source });
  const added = tokenIds.filter((id) => !presetIds.includes(id));
  assert.ok(added.includes('reference.dimension.radius-m') && added.includes('semantic.control.radius') && added.includes('semantic.typography.label-weight'));
  assert.deepEqual([...new Set(added.map((id) => source.tokens[id].type))].sort(), ['dimension', 'number']);
  for (const block of blocks(body)) {
    // Curvature 1 doubles the default 0.5: radius-m is 8 x 0.125rem.
    assert.match(block, /^  --muxui-reference-dimension-radius-m: 1rem;$/mu);
    assert.match(block, /^  --muxui-semantic-control-radius: 1rem;$/mu);
    assert.match(block, /^  --muxui-semantic-typography-label-weight: 500;$/mu);
  }
});

test('a document without Scale inputs declares only what it changes and what reads it', () => {
  const ring = themeDocument('example-ring', { 'semantic.focus.neutral-ring': { type: 'color', unit: 'hex', value: '#5b3fa8' } });
  const { body, tokenIds } = compileThemeStylesheet(ring, { source });
  assert.ok(tokenIds.includes('semantic.focus.neutral-ring'));
  assert.ok(!tokenIds.includes('reference.color.brand-60'));
  for (const block of blocks(body)) assert.match(block, /^  --muxui-semantic-focus-neutral-ring: #5b3fa8;$/mu);
});

test('a theme stylesheet refuses a token a density, motion or responsive block changes', () => {
  const padded = themeDocument('example-padded', { 'semantic.control.padding-block': { type: 'dimension', unit: 'px', value: 6 } });
  assert.throws(() => compileThemeStylesheet(padded, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: .*semantic\.control\.padding-block/u);
});

test('a theme stylesheet refuses a document on another token contract version', () => {
  assert.throws(() => compileThemeStylesheet({ ...moss, tokenContractVersion: '7.0.0' }, { source }), /MUXUI_THEME_CONTRACT_INVALID: document declares tokenContractVersion 7\.0\.0/u);
});

const sourceText = readFileSync(new URL('../../../catalog/tokens/default-theme.json', import.meta.url));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
// The header's fields and whether line 2's digest still matches everything after it.
function readHeader(text) {
  const [first, second, ...rest] = text.split('\n');
  const fields = Object.fromEntries([...text.matchAll(/^ \* ([a-z0-9-]+): (.+)$/gmu)].map(([, key, value]) => [key, value]));
  return { from: first.replace('/* @generated-from: ', ''), digest: second.replace(' * @generated-content-sha256: ', ''), intact: second === ` * @generated-content-sha256: sha256:${sha256(rest.join('\n'))}`, ...fields };
}

test('a theme stylesheet file records its document, token source, contract and commit, and shows a hand edit', () => {
  const documentText = `${JSON.stringify(moss, null, 2)}\n`;
  const { text, diagnostics } = themeStylesheetFile(documentText, { commit: '0123456789abcdef0123456789abcdef01234567' });
  const header = readHeader(text);
  assert.equal(header.from, 'muxui:theme:example-moss');
  assert.equal(header.intact, true);
  assert.equal(header['token-contract'], source.tokenContractVersion);
  assert.equal(header['token-source-sha256'], sha256(sourceText));
  assert.equal(header['document-sha256'], sha256(documentText));
  assert.equal(header['muxui-commit'], '0123456789abcdef0123456789abcdef01234567');
  assert.ok(text.endsWith(compileThemeStylesheet(moss, { source }).css));
  assert.deepEqual(diagnostics, compileThemeStylesheet(moss, { source }).diagnostics);
  assert.equal(readHeader(text.replace('label-weight: 500;', 'label-weight: 600;')).intact, false);
  assert.equal(readHeader(text.replace('muxui-commit: 0123', 'muxui-commit: 4567')).intact, false);
});

test('the commit is the checkout HEAD, marked dirty by tracked changes, and unknown outside a checkout', () => {
  assert.match(muxCommit(), /^[0-9a-f]{40}(?:\+dirty)?$/u);
  const outside = mkdtempSync(join(tmpdir(), 'muxui-theme-css-'));
  try {
    assert.equal(muxCommit(outside), 'unknown');
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});
