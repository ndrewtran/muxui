import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { importantCategory, importantDeclarations, importantIdentity } from './support/important-declarations.mjs';
import { guardedPrefixes } from './support/styling-inventory.mjs';

// Every authored stylesheet, so a new one is checked without being listed.
const sourceRoot = new URL('../src/', import.meta.url);
const sourceFiles = (await readdir(sourceRoot, { recursive: true }))
  .filter((path) => path.endsWith('.css'))
  .sort()
  .map((path) => new URL(path, sourceRoot));

test('authored stylesheets are all found', () => {
  const names = sourceFiles.map((url) => url.pathname.slice(sourceRoot.pathname.length));
  for (const name of ['styles/base.css', 'supplemental/styles.css', 'text-editor/text-editor.css']) {
    assert.ok(names.includes(name), name);
  }
});

// The reduced-motion scope is data-muxui-motion="reduced"; the older data-reduced-motion attribute is gone
// from every authored stylesheet and script, so no rule or observer can still honor it.
const authoredFiles = (await readdir(new URL('../src/', import.meta.url), { recursive: true }))
  .filter((path) => /\.(?:css|mjs|ts|tsx)$/u.test(path))
  .sort();
const namesRemovedMotionAttribute = (text) => /data-reduced-motion/u.test(text);

test('no authored stylesheet or script names the removed data-reduced-motion attribute', async () => {
  const offenders = [];
  for (const path of authoredFiles) {
    if (namesRemovedMotionAttribute(await readFile(new URL(`../src/${path}`, import.meta.url), 'utf8'))) offenders.push(path);
  }
  assert.ok(authoredFiles.length > 100 && authoredFiles.includes('motion.mjs'), 'the scan reaches the sources');
  assert.deepEqual(offenders, []);
  assert.equal(namesRemovedMotionAttribute(":where([data-reduced-motion], [data-muxui-motion='reduced']) .a { transition-duration: 0s; }"), true);
  assert.equal(namesRemovedMotionAttribute("current.hasAttribute('data-reduced-motion')"), true);
  assert.equal(namesRemovedMotionAttribute(":where([data-muxui-motion='reduced']) .a { transition-duration: 0s; }"), false);
});

/** Every @scope whose prelude names the colour-scheme attribute, as `root to limit`, with `(none)` for a missing limit. */
function colorSchemeScopes(css) {
  return [...css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/@scope\s*([^{]*)\{/gu)]
    .map(([, prelude]) => prelude.replace(/\s+/gu, ' ').trim())
    .filter((prelude) => prelude.includes('data-muxui-color-scheme'))
    .map((prelude) => {
      const parts = /^\(([^()]*)\)(?: to \(([^()]*)\))?$/u.exec(prelude);
      return parts ? `${parts[1]} to ${parts[2] ?? '(none)'}` : prelude;
    });
}

test('authored color-mode descendants use nearest explicit @scope boundaries', async () => {
  const sources = await Promise.all(sourceFiles.map((url) => readFile(url, 'utf8')));
  const combined = sources.join('\n');
  const scopes = colorSchemeScopes(combined);
  assert.ok(scopes.length > 200, 'authored styles contain scoped color-mode rules');
  // A theme preset without a scheme of its own follows the scheme around it, so every colour-scheme rule reaches it and stops
  // only at the next nested scheme.
  assert.deepEqual(
    new Set(scopes),
    new Set([
      "[data-muxui-color-scheme='light'] to [data-muxui-color-scheme]",
      "[data-muxui-color-scheme='dark'] to [data-muxui-color-scheme]",
      '[data-muxui-color-scheme] to [data-muxui-color-scheme]',
    ]),
  );
  assert.doesNotMatch(
    combined,
    /^\s*\[data-muxui-color-scheme(?:\s*=\s*['"](?:light|dark)['"])?\]\s+(?!\{)/mu,
    'mode descendants are not globally scoped',
  );
  assert.match(combined, /:scope\s+:where\(\.muxui-meter__fill, \.muxui-progress-bar__fill\)/u);
});

test('the colour-scheme scope reader reports a missing or widened limit', () => {
  assert.deepEqual(colorSchemeScopes("@scope ([data-muxui-color-scheme='dark']) { .a { color: red; } }"), ["[data-muxui-color-scheme='dark'] to (none)"]);
  assert.deepEqual(colorSchemeScopes("@scope ([data-muxui-color-scheme='dark']) to ([data-muxui-color-scheme], [data-muxui-theme]) { .a { color: red; } }"), ["[data-muxui-color-scheme='dark'] to [data-muxui-color-scheme], [data-muxui-theme]"]);
  assert.deepEqual(colorSchemeScopes('@scope (.x) to (.y) { .a { color: red; } }'), []);
});

// Returns every rule selector inside light or dark colour-scheme @scope blocks,
// including rules nested in at-rules or CSS nesting within those blocks.
function schemeScopedSelectors(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//gu, '');
  const selectors = [];
  const walk = (scheme, index) => {
    let prelude = '';
    while (index < source.length) {
      const char = source[index++];
      if (char === '{') {
        const selector = prelude.replace(/\s+/gu, ' ').trim();
        if (!selector.startsWith('@')) selectors.push({ scheme, selector });
        index = walk(scheme, index);
        prelude = '';
      } else if (char === '}') {
        return index;
      } else if (char === ';') {
        prelude = '';
      } else {
        prelude += char;
      }
    }
    return index;
  };
  for (const match of source.matchAll(/@scope\s*\(\s*\[data-muxui-color-scheme\s*=\s*(['"])(light|dark)\1\s*\]\s*\)\s*to\s*\([^)]*\)\s*\{/gu)) {
    walk(match[2], match.index + match[0].length);
  }
  return selectors;
}

// Figma variables hold one value per mode, so these families must not switch tokens by selector. The pattern matches the root and
// every part class of the listed families (`.muxui-tabs`, `.muxui-tabs__tab`), and Button outside the Toolbar.
const migrated = new RegExp(`\\.muxui-(?:${guardedPrefixes.modeAwareFamilies.join('|')})(?:__[a-z0-9-]+)?(?![\\w-])|(?<!\\.muxui-toolbar > |:not\\()\\.muxui-button(?![\\w-])`, 'u');
const modeOffenders = (css) => schemeScopedSelectors(css)
  .map(({ scheme, selector }) => `${scheme} ${selector}`)
  .filter((rule) => migrated.test(rule));

test('migrated families paint mode-aware tokens instead of colour-scheme overrides', async () => {
  const combined = (await Promise.all(sourceFiles.map((url) => readFile(url, 'utf8')))).join('\n');
  const selectors = schemeScopedSelectors(combined);
  for (const scheme of ['light', 'dark']) {
    assert.ok(selectors.some((rule) => rule.scheme === scheme), `other families still author ${scheme}-scheme rules`);
  }
  assert.deepEqual(modeOffenders(combined), []);
});

test('the mode-aware guard reads the renamed part classes of the migrated families', () => {
  const scoped = (scheme, selector) => `@scope ([data-muxui-color-scheme='${scheme}']) to (.muxui-nested) { ${selector} { color: red; } }`;
  assert.deepEqual(modeOffenders(scoped('dark', '.muxui-checkbox__indicator')), ['dark .muxui-checkbox__indicator']);
  assert.deepEqual(modeOffenders(scoped('light', '.muxui-tabs__tab')), ['light .muxui-tabs__tab']);
  assert.deepEqual(modeOffenders(scoped('dark', '.muxui-tag-group .muxui-tag-group__tag')), ['dark .muxui-tag-group .muxui-tag-group__tag']);
  assert.deepEqual(modeOffenders(scoped('dark', '.muxui-calendar__cell')), []);
});

// Every `!important` declaration Mux UI authors is a forced-colors or reduced-motion adaptation, or sits on an internal part, and
// generation carries each one into muxui.components unchanged.
const authoredCss = Object.fromEntries(await Promise.all(sourceFiles.map(async (url) => [url.pathname.slice(sourceRoot.pathname.length), await readFile(url, 'utf8')])));
const generatedCss = Object.fromEntries(await Promise.all(['styles.css', 'themes.css', 'themes-apca.css'].map(async (name) => [name, await readFile(new URL(`../generated/${name}`, import.meta.url), 'utf8')])));

/** The declarations of a generated stylesheet with their layer, without the file they came from. */
const generatedIdentities = (css) => importantDeclarations(css).map(importantIdentity).sort();
const authoredIdentities = (files) => Object.entries(files).flatMap(([file, css]) => importantDeclarations(css).map((declaration) => [file, importantIdentity(declaration)]));
/** What a generated stylesheet must hold: the authored declarations, all in muxui.components. */
const inComponentsLayer = (rows) => rows.map(([, identity]) => `@layer muxui.components { ${identity}`).sort();

test('every authored !important is read, and one that is not a forced-colors or reduced-motion adaptation is on an internal part', () => {
  for (const [file, css] of Object.entries(authoredCss)) {
    // The reader must see every declaration, not only the ones it can place.
    const raw = css.replace(/\/\*[\s\S]*?\*\//gu, '').match(/!\s*important/giu)?.length ?? 0;
    assert.equal(importantDeclarations(css).length, raw, `${file}: every !important is read`);
  }
  const structural = Object.values(authoredCss).flatMap((css) => importantDeclarations(css).filter((declaration) => importantCategory(declaration) === 'structural').map(importantIdentity));
  assert.ok(structural.every((identity) => /\.muxui-toggle-button-group__motion-label \{|\.muxui-progress-bar\[data-muxui-state-indeterminate\]/u.test(identity)), structural.join('\n'));
});

test('the generated stylesheets keep every !important declaration in muxui.components', () => {
  // styles.css carries every authored one once, the shared supplemental stylesheet's among them; the theme sheets carry none.
  assert.deepEqual(generatedIdentities(generatedCss['styles.css']), inComponentsLayer(authoredIdentities(authoredCss)));
  assert.deepEqual(importantDeclarations(generatedCss['themes.css']), []);
  assert.deepEqual(importantDeclarations(generatedCss['themes-apca.css']), []);
});

// The generated stylesheet is read apart from the authored one, so the parity check must fail on a change to the generated side.
test('the layer parity check fails when a chunk moves to a later layer or a value is split by a comment', () => {
  const expected = inComponentsLayer(authoredIdentities(authoredCss));
  const styles = generatedCss['styles.css'];
  // The chunk moved to a later layer keeps every declaration but changes its layer.
  const chunk = authoredCss['supplemental/select-native.css'].trim();
  assert.ok(styles.includes(chunk), 'the generated stylesheet carries the chunk verbatim');
  const relayered = styles.replace(chunk, `}\n\n@layer muxui.utilities {\n${chunk}\n}\n\n@layer muxui.components {`);
  assert.equal(importantDeclarations(relayered).length, importantDeclarations(styles).length);
  assert.notDeepEqual(generatedIdentities(relayered), expected);
  // A comment between tokens splits them: `4/**/0%` is not `40%` (Chromium rejects it), so the value must change.
  const split = styles.replace('width: 40% !important', 'width: 4/**/0% !important');
  assert.notEqual(split, styles, 'the mutation applies');
  assert.notDeepEqual(generatedIdentities(split), expected);
});
