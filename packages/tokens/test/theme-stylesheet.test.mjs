import assert from 'node:assert/strict';
import test from 'node:test';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { compileScalePresetTheme, compileThemeStylesheet } from '../src/authoring.mjs';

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
