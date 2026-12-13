import assert from 'node:assert/strict';
import test from 'node:test';
import { compileScalePresetTheme, compileThemeStylesheet } from '@muxui/tokens/authoring';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { themeCssBodyOf } from '../src/theme-css-body.mjs';

test('the preset join refuses a preset whose stylesheet has a responsive block it would drop', () => {
  const { document, preset } = compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour' });
  const stylesheet = compileThemeStylesheet(document, { source });
  assert.equal(stylesheet.responsive, '');
  assert.equal(themeCssBodyOf([{ preset, stylesheet }]), stylesheet.body);
  const scaled = compileThemeStylesheet({
    ...document,
    overrides: { ...document.overrides, 'semantic.typography.text-m-line-height': { type: 'dimension', unit: 'px', value: 28 } },
  }, { source });
  assert.notEqual(scaled.responsive, '');
  assert.throws(() => themeCssBodyOf([{ preset, stylesheet: scaled }]), { message: 'MUXUI_REACT_THEME_RESPONSIVE_BLOCK_UNSUPPORTED: standard-harbour' });
});
