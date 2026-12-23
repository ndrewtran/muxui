import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateFamily } from '@muxui/schema';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { compileScalePresetTheme, compileThemeAuthoringDocument, compileThemeStylesheet, generateScaleTheme, serializeThemeAuthoringDocument } from '../src/authoring.mjs';
import { cssValue } from '../src/core.mjs';
import { muxCommit, themeStylesheetFile } from '../src/theme-css.mjs';

const { document: harbour } = compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour' });

test('a theme stylesheet scopes four blocks to the document id in the tokens layer, the dark ones in a dark scope', () => {
  const { css, body, tokenIds } = compileThemeStylesheet(harbour, { source });
  const scope = "[data-muxui-theme='standard-harbour']";
  // A scope without a scheme of its own follows the scheme around it: the dark blocks match it inside a dark scope.
  assert.deepEqual([...body.matchAll(/^( *)(\S.*) \{$/gmu)].map(([, indent, selector]) => `${indent}${selector}`), [
    `${scope}:where(:not([data-muxui-color-scheme='dark'])):not([data-muxui-contrast='more'])`,
    `${scope}:where(:not([data-muxui-color-scheme='dark']))[data-muxui-contrast='more']`,
    "@scope ([data-muxui-color-scheme='dark']) to ([data-muxui-color-scheme])",
    `  ${scope}:where(:scope, :not([data-muxui-color-scheme])):not([data-muxui-contrast='more'])`,
    `  ${scope}:where(:scope, :not([data-muxui-color-scheme]))[data-muxui-contrast='more']`,
  ]);
  assert.equal(css, `@layer muxui.tokens, muxui.components, muxui.utilities;\n\n@layer muxui.tokens {\n${body}\n}\n`);
  assert.equal([...body.matchAll(/^ +--muxui-/gmu)].length, tokenIds.length * 4);
  // Values are resolved: a plain alias of a ramp step is written as that step's colour.
  assert.match(body, /^  --muxui-semantic-color-neutral-50: #[0-9a-f]{6};$/mu);
});

test('a theme stylesheet takes a root or class scope and refuses any other selector', () => {
  assert.match(compileThemeStylesheet(harbour, { source, scope: ':root' }).body, /^:root:where\(:not\(\[data-muxui-color-scheme='dark'\]\)\)/u);
  assert.match(compileThemeStylesheet(harbour, { source, scope: '.brand' }).body, /^\.brand:where\(/u);
  for (const scope of ['body', "[data-muxui-theme='a'] { color: red }", "[data-muxui-theme=\"a\"]", '']) {
    assert.throws(() => compileThemeStylesheet(harbour, { source, scope }), /MUXUI_THEME_STYLESHEET_SCOPE_INVALID/u);
  }
});

test('every preset, under both contrast methods, declares one set of colour and effect tokens', () => {
  const presets = [['standard', source.theme.scale.standardPresets], ['monochrome', source.theme.scale.monochromePresets]].flatMap(([collection, list]) => list.map(({ id }) => [collection, id]));
  const sets = new Set(presets.flatMap(([collection, presetId]) => ['wcag2-endpoint-v1', 'apca-endpoint-v1'].map((contrastAlgorithm) => {
    const { document } = compileScalePresetTheme({ source, collection, presetId, contrastAlgorithm });
    return compileThemeStylesheet(document, { source }).tokenIds.join(',');
  })));
  assert.equal(sets.size, 1);
  // A radius or weight here would mean a preset's flattened values differ from the base theme beyond its palette.
  assert.ok([...sets][0].split(',').every((id) => ['color', 'effect'].includes(source.tokens[id].type)));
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
  'semantic.typography.strong-font-weight': { type: 'number', unit: 'unitless', value: 500 },
}, mossScale);
const blocks = (body) => body.split('\n\n');

test('a theme stylesheet declares the radii and weight a document changes, with everything that reads them', () => {
  const { body, tokenIds } = compileThemeStylesheet(moss, { source });
  const { tokenIds: presetIds } = compileThemeStylesheet(harbour, { source });
  const added = tokenIds.filter((id) => !presetIds.includes(id));
  assert.ok(added.includes('reference.dimension.radius-m') && added.includes('semantic.control.radius') && added.includes('semantic.typography.strong-font-weight'));
  assert.deepEqual([...new Set(added.map((id) => source.tokens[id].type))].sort(), ['dimension', 'number']);
  for (const block of blocks(body)) {
    // Curvature 1 doubles the default 0.5: radius-m is 8 x 0.125rem.
    assert.match(block, /^ +--muxui-reference-dimension-radius-m: 1rem;$/mu);
    assert.match(block, /^ +--muxui-semantic-control-radius: 1rem;$/mu);
    assert.match(block, /^ +--muxui-semantic-typography-strong-font-weight: 500;$/mu);
  }
});

test("a striped Banner's neutral and brand colours follow a compiled theme's palette, the same in light and dark", () => {
  const { body } = compileThemeStylesheet(moss, { source });
  for (const tone of ['neutral', 'brand']) {
    for (const [role, step] of [['deep', 90], ['deepest', 100], ['foreground', 20], ['icon', 30]]) {
      const { value } = moss.overrides[`reference.color.${tone}-${step}`];
      assert.notEqual(value, source.tokens[`reference.color.${tone}-${step}`].value, 'the theme has a palette of its own');
      for (const block of blocks(body)) assert.match(block, new RegExp(`^ +--muxui-component-banner-striped-${tone}-${role}: ${value};$`, 'mu'));
    }
  }
});

test("a striped brand Banner follows a document that recolours only the semantic brand ramp, per scheme", () => {
  // The ramp inverts in dark, so each scheme's document writes the same four shades at that scheme's steps.
  const shades = { deep: '#7a1f52', deepest: '#5a143b', foreground: '#f3c1dc', icon: '#e795c0' };
  for (const [scheme, steps] of [['light', { deep: 90, deepest: 100, foreground: 20, icon: 30 }], ['dark', { deep: 10, deepest: 5, foreground: 80, icon: 70 }]]) {
    const document = themeDocument('example-plum', Object.fromEntries(Object.entries(steps).map(([role, step]) => [`semantic.color.color-${step}`, { type: 'color', unit: 'hex', value: shades[role] }])));
    document.modes.colorScheme = [scheme];
    const { tokens } = compileThemeAuthoringDocument(document, { source, modes: { colorScheme: scheme } });
    for (const [role, value] of Object.entries(shades)) assert.equal(tokens[`component.banner.striped-brand-${role}`].value, value, `${scheme} ${role}`);
  }
});

test('a document without Scale inputs declares only what it changes and what reads it', () => {
  const ring = themeDocument('example-ring', { 'semantic.focus.neutral-ring': { type: 'color', unit: 'hex', value: '#5b3fa8' } });
  const { body, tokenIds } = compileThemeStylesheet(ring, { source });
  assert.ok(tokenIds.includes('semantic.focus.neutral-ring'));
  assert.ok(!tokenIds.includes('reference.color.brand-60'));
  for (const block of blocks(body)) assert.match(block, /^ +--muxui-semantic-focus-neutral-ring: #5b3fa8;$/mu);
});

test('a theme stylesheet refuses a token a density, motion or responsive block changes', () => {
  const padded = themeDocument('example-padded', { 'semantic.control.padding-block': { type: 'dimension', unit: 'px', value: 6 } });
  assert.throws(() => compileThemeStylesheet(padded, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: .*semantic\.control\.padding-block/u);
  // Set to its comfortable default, the override still holds compact density at that value, so it is refused too.
  const comfortable = themeDocument('example-comfortable', { 'semantic.control.padding-inline': { type: 'dimension', unit: 'px', value: 16, relative: { value: 1, unit: 'rem' } } });
  assert.throws(() => compileThemeStylesheet(comfortable, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.control\.padding-inline in responsive$/u);
});

const px = (value) => ({ type: 'dimension', unit: 'px', value });
// The responsive block's rule and declarations, or null where the stylesheet has none.
const responsiveBlock = (css, scope = "[data-muxui-theme='example-type']") => {
  const at = css.indexOf(`@scope (${scope}) {\n  :where(:scope)${scope}:is([data-muxui-responsive], [data-muxui-responsive] *), [data-muxui-responsive] {\n`);
  return at === -1 ? null : css.slice(at);
};

test('a theme line height or font size in px is fixed in rem in the four blocks and scales like the default under responsive sizes', () => {
  const type = themeDocument('example-type', {
    'semantic.typography.text-m-line-height': px(28),
    'semantic.typography.heading-l-line-height': px(44),
    'semantic.typography.text-m-font-size': px(18),
  });
  const { css, body, responsive, tokenIds } = compileThemeStylesheet(type, { source });
  assert.deepEqual(tokenIds, ['semantic.typography.heading-l-line-height', 'semantic.typography.text-m-font-size', 'semantic.typography.text-m-line-height']);
  // In rem, as the default's static values are, so the fixed and responsive values agree at any root font size.
  for (const block of blocks(body)) {
    assert.match(block, /^ +--muxui-semantic-typography-text-m-line-height: 1\.75rem;$/mu);
    assert.match(block, /^ +--muxui-semantic-typography-heading-l-line-height: 2\.75rem;$/mu);
    assert.match(block, /^ +--muxui-semantic-typography-text-m-font-size: 1\.125rem;$/mu);
  }
  // A line height keeps its ratio to the text step its default follows, on the default's 4 px rounding; the font size
  // takes text-m's clamp scaled by 18 / 16. The block comes last in the layer, after the four.
  assert.equal(responsive, [
    "@scope ([data-muxui-theme='example-type']) {",
    "  :where(:scope)[data-muxui-theme='example-type']:is([data-muxui-responsive], [data-muxui-responsive] *), [data-muxui-responsive] {",
    '    --muxui-semantic-typography-heading-l-line-height: round(nearest, calc(var(--muxui-reference-dimension-text-4xl) * 44 / 32), 0.25rem);',
    '    --muxui-semantic-typography-text-m-font-size: clamp(0.984375rem, calc(0.2025vw + 0.921094rem), 1.125rem);',
    '    --muxui-semantic-typography-text-m-line-height: round(nearest, calc(var(--muxui-reference-dimension-text-m) * 28 / 16), 0.25rem);',
    '  }',
    '}',
  ].join('\n'));
  assert.equal(css, `@layer muxui.tokens, muxui.components, muxui.utilities;\n\n@layer muxui.tokens {\n${body}\n\n${responsive}\n}\n`);
  assert.ok(responsiveBlock(compileThemeStylesheet(type, { source, scope: '.brand.wide' }).css, '.brand.wide'));
  // theme:css writes the whole sheet, the responsive block included.
  assert.ok(themeStylesheetFile(`${JSON.stringify(type, null, 2)}\n`, { commit: 'unknown' }).text.endsWith(css));
  // The preview scales the same lengths the same way.
  const preview = compileThemeAuthoringDocument(type, { source, responsive: true }).tokens;
  assert.equal(cssValue(preview['semantic.typography.text-m-line-height']), 'round(nearest, calc(var(--muxui-reference-dimension-text-m) * 28 / 16), 0.25rem)');
});

test('a stylesheet without a scaled length has no responsive block, and repeating the default value changes nothing', () => {
  for (const document of [moss, harbour]) {
    const { css, body, responsive } = compileThemeStylesheet(document, { source });
    assert.equal(responsive, '');
    assert.equal(css, `@layer muxui.tokens, muxui.components, muxui.utilities;\n\n@layer muxui.tokens {\n${body}\n}\n`);
  }
  // Mux's own heading-l line, in px or rem, is the default's value in every combination.
  const empty = compileThemeStylesheet(themeDocument('example-type', {}), { source });
  for (const value of [px(40), { ...px(40), relative: { value: 2.5, unit: 'rem' } }]) {
    sameSheet(compileThemeStylesheet(themeDocument('example-type', { 'semantic.typography.heading-l-line-height': value }), { source }), empty);
  }
});

test("a theme's typography lengths that do not scale are written in rem too, in the four blocks and the preview", () => {
  const ids = ['text-s-line-height', 'text-xs-line-height', 'small-size', 'body-line-height'].map((name) => `semantic.typography.${name}`);
  const small = themeDocument('example-type', {
    [ids[0]]: px(18),
    [ids[1]]: px(20),
    [ids[2]]: px(12),
    // A length the theme gives in rem keeps it.
    [ids[3]]: { ...px(28), relative: { value: 1.8, unit: 'rem' } },
  });
  const expected = ['1.125rem', '1.25rem', '0.75rem', '1.8rem'];
  const { body, responsive } = compileThemeStylesheet(small, { source });
  assert.equal(responsive, '');
  for (const block of blocks(body)) {
    assert.deepEqual(ids.map((id) => block.match(new RegExp(`^ +--muxui-${id.replaceAll('.', '-')}: (.+);$`, 'mu'))?.[1]), expected);
  }
  for (const responsiveSizes of [false, true]) {
    const { tokens } = compileThemeAuthoringDocument(small, { source, responsive: responsiveSizes });
    assert.deepEqual(ids.map((id) => cssValue(tokens[id])), expected, `preview, responsive ${responsiveSizes}`);
  }
  // The document itself keeps the px its author wrote.
  assert.deepEqual(JSON.parse(serializeThemeAuthoringDocument(small, { source })).overrides[ids[0]], px(18));
  // Mux's own Text/S line and Text/XS size, given in px, are its rem values: the preview shows them in rem, and the
  // stylesheet, having nothing to change, is the empty document's.
  const own = themeDocument('example-type', { 'semantic.typography.text-s-line-height': px(20), 'semantic.typography.text-xs-font-size': px(12) });
  const { tokens } = compileThemeAuthoringDocument(own, { source });
  assert.deepEqual([cssValue(tokens['semantic.typography.text-s-line-height']), cssValue(tokens['semantic.typography.text-xs-font-size'])], ['1.25rem', '0.75rem']);
  sameSheet(compileThemeStylesheet(own, { source }), compileThemeStylesheet(themeDocument('example-type', {}), { source }));
});

test('a native compile keeps the px a theme writes for its typography lengths', () => {
  const id = 'semantic.typography.text-s-line-height';
  const document = themeDocument('example-type', { [id]: px(18), 'semantic.typography.text-m-line-height': px(28) });
  for (const target of ['native.ios', 'native.android']) {
    for (const rootFontSizePx of [undefined, 20]) {
      const { tokens, diagnostics } = compileThemeAuthoringDocument(document, { source, target, rootFontSizePx });
      assert.equal(tokens[id]?.value, 18, `${target} at ${rootFontSizePx}`);
      assert.equal(tokens[id].relative, undefined);
      assert.equal(diagnostics.some((entry) => entry.id === id), false);
    }
  }
});

test('the responsive block carries a declared token that reads a scaled length, resolved', () => {
  // No source token reads a typography line height today, so a variant gives mono-m one that reads text-m's.
  const reading = structuredClone(source);
  Object.assign(reading.tokens['semantic.typography.mono-m-line-height'], { alias: 'semantic.typography.text-m-line-height', equivalence: 'semantic-equivalence' });
  validateFamily('token-source', reading);
  const type = { ...themeDocument('example-type', { 'semantic.typography.text-m-line-height': px(28) }), source: reading.id };
  const { body, responsive, tokenIds } = compileThemeStylesheet(type, { source: reading });
  assert.deepEqual(tokenIds, ['semantic.typography.mono-m-line-height', 'semantic.typography.text-m-line-height']);
  for (const block of blocks(body)) assert.match(block, /^ +--muxui-semantic-typography-mono-m-line-height: 1\.75rem;$/mu);
  assert.match(responsive, /^ {4}--muxui-semantic-typography-mono-m-line-height: round\(nearest, calc\(var\(--muxui-reference-dimension-text-m\) \* 28 \/ 16\), 0\.25rem\);$/mu);
});

test('a typography length the responsive block cannot carry is still refused', () => {
  // A recipe of the document's own is not the default's, so the fixed blocks would freeze it.
  const own = themeDocument('example-type', { 'semantic.typography.text-m-line-height': { ...px(28), fluid: { token: 'reference.dimension.text-m', round: 0.5, lengthUnit: 'rem' } } });
  assert.throws(() => compileThemeStylesheet(own, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.typography\.text-m-line-height in responsive$/u);
  // One responsive block serves every combination, so a scaled value that another combination's default recipe changes
  // (here a source where more contrast takes Text/L) is refused there.
  const larger = structuredClone(source);
  larger.tokens['semantic.typography.text-m-font-size'].modes = { 'contrast.more': { alias: 'reference.dimension.text-l' } };
  validateFamily('token-source', larger);
  const sized = { ...themeDocument('example-type', { 'semantic.typography.text-m-font-size': px(18) }), source: larger.id };
  assert.throws(() => compileThemeStylesheet(sized, { source: larger }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.typography\.text-m-font-size in contrast\.more, responsive$/u);
  // A typography token a density block declares is not scaled: one responsive block cannot follow density too.
  const dense = structuredClone(source);
  dense.tokens['semantic.typography.text-m-line-height'].modes = { 'density.compact': { alias: 'reference.dimension.line-height-s' } };
  validateFamily('token-source', dense);
  const tight = { ...themeDocument('example-type', { 'semantic.typography.text-m-line-height': px(28) }), source: dense.id };
  assert.throws(() => compileThemeStylesheet(tight, { source: dense }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.typography\.text-m-line-height in /u);
  // Not scaled, it is still written in rem, as every theme typography length is.
  assert.equal(cssValue(compileThemeAuthoringDocument(tight, { source: dense, responsive: true }).tokens['semantic.typography.text-m-line-height']), '1.75rem');
  // A responsive spacing token beside a scaled line height is refused as before.
  const spaced = themeDocument('example-type', { 'semantic.typography.text-m-line-height': px(28), 'semantic.control.padding-block': px(6) });
  assert.throws(() => compileThemeStylesheet(spaced, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.control\.padding-block in responsive$/u);
});

// #579: the stylesheet decides what it declares and what a mode block hides from the document compiled in every
// combination of modes, responsive or not.
const sameSheet = (left, right) => { assert.deepEqual(left.tokenIds, right.tokenIds); assert.equal(left.css, right.css); };

test("a document may repeat a mode-dependent token's own recipe, which leaves the stylesheet unchanged", () => {
  // Scale saves the modal transition's canonical recipe: its duration still follows reduced motion in every mode.
  const modal = 'semantic.motion.modal-transition';
  const repeat = (value) => ({ ...harbour, overrides: { ...harbour.overrides, [modal]: { type: 'transition', unit: 'structured', value } } });
  const recipe = source.tokens[modal].value;
  sameSheet(compileThemeStylesheet(repeat(structuredClone(recipe)), { source }), compileThemeStylesheet(harbour, { source }));
  // Another bounce changes the transition in every mode, which the reduced motion block would hide.
  const bounced = repeat({ ...recipe, spring: { ...recipe.spring, bounce: 0.2 } });
  assert.throws(() => compileThemeStylesheet(bounced, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.motion\.modal-transition/u);
  // A bounce too small to move the rounded spring curve still changes the bounce the transition declares.
  const nudged = repeat({ ...recipe, spring: { ...recipe.spring, bounce: 0.00001 } });
  assert.throws(() => compileThemeStylesheet(nudged, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.motion\.modal-transition/u);
});

test("a document may repeat a fluid recipe where the CSS is equal everywhere, and a changed fluid recipe is refused", () => {
  const gap = 'semantic.layout.content-gap';
  const { type, unit, value, fluid } = source.tokens[source.tokens[gap].alias];
  const repeated = themeDocument('example-gap', { [gap]: { type, unit, value, fluid } });
  sameSheet(compileThemeStylesheet(repeated, { source }), compileThemeStylesheet(themeDocument('example-gap', {}), { source }));
  const wider = themeDocument('example-gap', { [gap]: { type, unit, value, fluid: { ...fluid, max: fluid.max * 2 } } });
  assert.throws(() => compileThemeStylesheet(wider, { source }), /MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic\.layout\.content-gap/u);
});

test('a change only one combination of modes shows is declared, or refused where the stylesheet cannot carry it', () => {
  // A light branch equal to the base hides the reduced branch in light, so only dark reduced motion reads 0ms.
  const feedback = 'semantic.motion.feedback-duration';
  const darkFeedback = structuredClone(source);
  darkFeedback.tokens[feedback].modes['colorScheme.light'] = { alias: darkFeedback.tokens[feedback].alias };
  validateFamily('token-source', darkFeedback);
  const steady = themeDocument('example-steady', { [feedback]: { type: 'duration', unit: 'ms', value: 120 } });
  const { tokenIds, body } = compileThemeStylesheet(steady, { source: darkFeedback });
  assert.deepEqual(tokenIds, [feedback]);
  for (const block of blocks(body)) assert.match(block, /^ +--muxui-semantic-motion-feedback-duration: 120ms;$/mu);
  // The same for exit-duration: only dark reduced motion reads 0ms, and the transitions that read it change there too.
  const duration = 'semantic.motion.exit-duration';
  const darkMotion = structuredClone(source);
  darkMotion.tokens[duration].modes['colorScheme.light'] = { alias: darkMotion.tokens[duration].alias };
  validateFamily('token-source', darkMotion);
  const timed = themeDocument('example-timed', { [duration]: { type: 'duration', unit: 'ms', value: 120 } });
  assert.throws(() => compileThemeStylesheet(timed, { source: darkMotion }), { message: 'MUXUI_THEME_STYLESHEET_TOKEN_UNSUPPORTED: semantic.motion.dismiss-transition,semantic.motion.modal-dismiss-transition' });
});

test('a refusal for a token that reads what the document changed names the changed token too', () => {
  // muted reads the focus ring only in reduced motion, and the document changes only the ring.
  const readsRing = structuredClone(source);
  readsRing.tokens['semantic.surface.muted'].modes = { 'motion.reduced': { alias: 'semantic.focus.neutral-ring' } };
  validateFamily('token-source', readsRing);
  const ring = themeDocument('example-ring', { 'semantic.focus.neutral-ring': { type: 'color', unit: 'hex', value: '#6222aa' } });
  assert.throws(() => compileThemeStylesheet(ring, { source: readsRing }), { message: 'MUXUI_THEME_STYLESHEET_MODE_HIDDEN: semantic.surface.muted (reads semantic.focus.neutral-ring) in motion.reduced' });
});

test('a valid focus colour edit compiles where a token reads the changed one only in a combination that does not change it', () => {
  const inner = 'semantic.focus.inner';
  const ring = 'semantic.focus.neutral-ring';
  const halo = 'semantic.focus.neutral-halo';
  const glow = 'semantic.focus.neutral-glow';
  const focus = structuredClone(source);
  // The halo follows the glow only in light; reduced motion uses a white ring; the inner outline follows the ring except
  // in dark reduced motion, where it follows the dark halo, which is white and never reads the glow.
  focus.tokens[halo].modes = { 'colorScheme.dark': { value: '#ffffff' } };
  focus.tokens[ring].modes = { 'motion.reduced': { value: '#ffffff' } };
  focus.tokens[inner].alias = halo;
  focus.tokens[inner].modes = { 'colorScheme.light': { alias: ring }, 'motion.full': { alias: ring } };
  validateFamily('token-source', focus);
  const document = themeDocument('example-focus', { [glow]: { type: 'color', unit: 'hex', value: '#6222aa' } });
  const { tokenIds, body } = compileThemeStylesheet(document, { source: focus });
  assert.ok(tokenIds.includes(glow) && !tokenIds.includes(inner), tokenIds.join(','));
  for (const block of blocks(body)) assert.match(block, /--muxui-semantic-focus-neutral-glow: #6222aa;/u);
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
  assert.equal(readHeader(text.replace('strong-font-weight: 500;', 'strong-font-weight: 600;')).intact, false);
  assert.equal(readHeader(text.replace('muxui-commit: 0123', 'muxui-commit: 4567')).intact, false);
});

test('the commit is the checkout HEAD, with or without the dirty mark, and unknown outside a checkout', () => {
  assert.match(muxCommit(), /^[0-9a-f]{40}(?:\+dirty)?$/u);
  const outside = mkdtempSync(join(tmpdir(), 'muxui-theme-css-'));
  try {
    assert.equal(muxCommit(outside), 'unknown');
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

const command = fileURLToPath(new URL('../src/theme-css.mjs', import.meta.url));
// The command as pnpm runs it: in the package directory, with INIT_CWD where it was invoked. The timeout is there so a
// hung run fails this test by name instead of holding the whole run.
const run = (args, cwd) => spawnSync(process.execPath, [command, ...args], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, INIT_CWD: cwd }, encoding: 'utf8', timeout: 30_000 });

test('theme:css writes the file from paths relative to where it was run, and refuses another contract', () => {
  const directory = mkdtempSync(join(tmpdir(), 'muxui-theme-css-'));
  try {
    writeFileSync(join(directory, 'moss.json'), JSON.stringify(moss));
    const written = run(['moss.json', '--out', 'moss.css'], directory);
    assert.equal(written.status, 0, written.stderr);
    const text = readFileSync(join(directory, 'moss.css'), 'utf8');
    assert.equal(readHeader(text).intact, true);
    assert.equal(readHeader(text)['document-sha256'], sha256(readFileSync(join(directory, 'moss.json'))));
    assert.equal(run(['moss.json'], directory).stdout, text);
    writeFileSync(join(directory, 'old.json'), JSON.stringify({ ...moss, tokenContractVersion: '7.0.0' }));
    const refused = run(['old.json', '--out', 'old.css'], directory);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /MUXUI_THEME_CONTRACT_INVALID/u);
    assert.equal(existsSync(join(directory, 'old.css')), false);
    assert.equal(run([], directory).status, 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
