import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import source from '../../../catalog/tokens/default-theme.json' with { type: 'json' };

const styles = await readFile(resolve(import.meta.dirname, '../generated/styles.css'), 'utf8');

// The category marks are public semantic tokens so a product can draw a category dot outside TagGroup, and TagGroup's dots read
// them, so a theme that changes a category changes both.
test('every TagGroup colour has a public category token, and its dot reads that token and nothing else', () => {
  const ids = Object.keys(source.tokens);
  const categories = ids.filter((id) => id.startsWith('semantic.category.')).map((id) => id.slice('semantic.category.'.length));
  const dots = ids.filter((id) => /^component\.taggroup\.[a-z]+-dot$/u.test(id)).map((id) => id.slice('component.taggroup.'.length, -'-dot'.length));
  assert.deepEqual([...categories].sort(), [...dots].sort());
  assert.equal(categories.length, 22);
  for (const color of categories) {
    const dot = source.tokens[`component.taggroup.${color}-dot`];
    assert.equal(dot.alias, `semantic.category.${color}`, color);
    assert.equal(dot.modes, undefined, `${color}: the dark value lives on the category token`);
    assert.equal(source.tokens[`semantic.category.${color}`].type, 'color');
    assert.match(styles, new RegExp(`--muxui-semantic-category-${color}:`, 'u'), `${color} is emitted as a custom property`);
  }
});

// A preset declares resolved values, and a custom property that reads another resolves where it is declared, so every preset
// block rebinds every dot to its category, or overriding a category on a preset nested in another scope would leave TagGroup's
// dot behind (the TagGroup browser test proves it at two depths). Brand and neutral are the categories a preset recolours.
test('every preset block keeps every dot aliased to its category', async () => {
  const colors = Object.keys(source.tokens).filter((id) => id.startsWith('semantic.category.')).map((id) => id.slice('semantic.category.'.length));
  for (const file of ['themes.css', 'themes-apca.css']) {
    const css = await readFile(resolve(import.meta.dirname, `../generated/${file}`), 'utf8');
    const blocks = [...css.matchAll(/\[data-muxui-theme='[^']+'\][^{]*\{([^}]*)\}/gu)].map((match) => match[1]);
    assert.ok(blocks.length > 0, file);
    for (const block of blocks) {
      for (const color of colors) {
        assert.match(block, new RegExp(`--muxui-component-taggroup-${color}-dot: var\\(--muxui-semantic-category-${color}\\);`, 'u'), `${file} ${color}`);
      }
      for (const color of ['brand', 'neutral']) {
        assert.match(block, new RegExp(`--muxui-semantic-category-${color}: `, 'u'), `${file} ${color}: the block declares the category it recolours`);
      }
    }
  }
});
