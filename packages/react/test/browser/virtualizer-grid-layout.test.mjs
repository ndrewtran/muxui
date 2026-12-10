import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { pollUntil } from './grid-list-probes.mjs';
import { analyze, COUNT, withGrid } from './virtualizer-grid-fixture.mjs';

// Cross-engine proof for <Virtualizer layout="grid"> layout: only the visible rows plus overscan mount, maxColumns
// and minItemWidth set the column count, item spacing matches the GridList gap, rows share a height, maxItemWidth
// centres the grid, estimatedItemHeight sizes unmeasured rows, and server HTML hydrates into the visible window.
// The fixture, its `config` and the two page variants are in virtualizer-grid-fixture.mjs.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Virtualizer layout="grid" in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withGrid(engine, t, async ({ driver, ltr }) => {
      for (const mode of ['bounded', 'page']) {
        for (const overscan of [0, 1, 2]) {
          await t.test(`mounts only the visible rows plus ${overscan} overscan rows at the top, middle, and end (${mode})`, async () => {
            await ltr.open({ mode, options: { overscan, minItemWidth: 160 } });
            for (const [position, target] of [['top', 0], ['middle', 0.5], ['end', 'end']]) {
              await ltr.scrollTo(target);
              const { columns, mounted, visibleItems, visibleRows } = await ltr.analysis(overscan);
              const label = `${position}: ${mounted} mounted, ${visibleItems} visible in ${visibleRows} rows of ${columns}`;
              assert.ok(columns > 1, `${label}: several columns`);
              assert.ok(mounted >= visibleItems, `${label}: every visible item is mounted`);
              assert.ok(mounted <= (visibleRows + 2 * overscan + 1) * columns + 1, `${label}: no more than the visible rows, ${overscan} overscan rows on each side, and the focused item`);
              if (position === 'middle') assert.ok(mounted >= (visibleRows + 2 * overscan - 1) * columns, `${label}: overscan rows are mounted on both sides`);
              await ltr.expectNoBlank(label);
              await ltr.expectNoBlank(label, { hit: true });
            }
          });
        }
      }

      for (const [width, maxColumns] of [[360, 2], [768, 4], [1280, 6]]) {
        await t.test(`maxColumns ${maxColumns} gives exactly ${maxColumns} columns at ${width}px`, async () => {
          const narrow = await driver('en-US', 'ltr', { width, height: 800 });
          await narrow.open({ options: { minItemWidth: 100, maxColumns } });
          assert.equal((await narrow.analysis()).columns, maxColumns);
          assert.deepEqual(await narrow.tab.evaluate(() => window.__clipping()), []);
          await narrow.tab.context().close();
        });
      }

      await t.test('maxColumns only caps the count, so a narrow width shows fewer columns', async () => {
        const narrow = await driver('en-US', 'ltr', { width: 360, height: 800 });
        await narrow.open({ options: { minItemWidth: 140, maxColumns: 6 } });
        const { root } = await narrow.snapshot();
        const { columns } = await narrow.analysis();
        assert.equal(columns, Math.floor(root.clientWidth / (140 + root.columnGap)), 'floor(width / (minItemWidth + gap))');
        assert.ok(columns > 0 && columns < 6, `${columns} columns under a cap of 6`);
        await narrow.tab.context().close();
      });

      await t.test('a container narrower than minItemWidth still fits one column', async () => {
        const phone = await driver('en-US', 'ltr', { width: 320, height: 700 });
        await phone.open({ options: { minItemWidth: 400 } });
        assert.equal((await phone.analysis()).columns, 1);
        await phone.expectTidy('minItemWidth 400 in 320px');
        await phone.tab.context().close();
      });

      for (const [name, config, columnGap, rowGap] of [
        ['the default token', {}, null, null],
        ['a custom CSS gap from className', { className: 'wide-gap' }, 40, 12],
      ]) {
        await t.test(`item spacing matches the GridList CSS gap: ${name}`, async () => {
          await ltr.open(config, { responsive: columnGap === null });
          const check = async (label) => {
            const snapshot = await ltr.snapshot();
            const { columns, gridRow } = analyze(snapshot);
            const { root, rows } = snapshot;
            if (columnGap !== null) assert.deepEqual([root.columnGap, root.rowGap], [columnGap, rowGap], 'the GridList resolves the custom gap');
            assert.equal(root.padding.replace(/0px/gu, '').trim(), '', 'a virtualized GridList takes no padding');
            const ordered = rows.toSorted((left, right) => left.index - right.index);
            const first = ordered.filter((row) => gridRow(row) === gridRow(ordered[0]));
            for (let column = 1; column < columns; column++) {
              assert.ok(Math.abs(first[column].left - first[column - 1].right - root.columnGap) <= 1, `${label}: column ${column} sits ${first[column].left - first[column - 1].right}px from the last, not ${root.columnGap}px`);
            }
            const second = ordered.find((row) => gridRow(row) === gridRow(ordered[0]) + 1);
            assert.ok(Math.abs(second.top - first[0].bottom - root.rowGap) <= 1, `${label}: rows sit ${second.top - first[0].bottom}px apart, not ${root.rowGap}px`);
            assert.ok(Math.abs(first[0].left - root.left - root.columnGap) <= 1.5, `${label}: the start edge is ${first[0].left - root.left}px, not ${root.columnGap}px`);
            assert.ok(Math.abs(root.right - first[columns - 1].right - root.columnGap) <= 1.5, `${label}: the end edge is ${root.right - first[columns - 1].right}px, not ${root.columnGap}px`);
            assert.ok(Math.abs(first[0].top - snapshot.view.top - root.rowGap) <= 1, `${label}: the top edge is ${first[0].top - snapshot.view.top}px, not ${root.rowGap}px`);
          };
          await check('initial');
          if (columnGap === null) {
            // The token is fluid in the viewport width, so resizing the window must re-read it.
            const initial = (await ltr.snapshot()).root.columnGap;
            await ltr.tab.setViewportSize({ width: 560, height: 700 });
            await pollUntil(ltr.tab, (previous) => window.__snapshot().root.columnGap !== previous, initial, {
              message: 'the fluid gap follows the viewport width',
              report: () => window.__snapshot().root,
            });
            await ltr.settle();
            assert.notEqual((await ltr.snapshot()).root.columnGap, initial);
            await check('after resize');
          }
        });
      }

      await t.test('items in a row share its height, show variable titles whole, and keep a 2:3 poster', async () => {
        await ltr.open({ options: { minItemWidth: 200 } });
        const snapshot = await ltr.snapshot();
        const { columns, gridRow } = analyze(snapshot);
        const byRow = Map.groupBy(snapshot.rows, gridRow);
        for (const [row, items] of byRow) {
          assert.ok(items.every((item) => Math.abs(item.top - items[0].top) <= 1 && Math.abs(item.bottom - items[0].bottom) <= 1), `row ${row} items share top and height`);
        }
        const heights = [...byRow.values()].map((items) => Math.round(items[0].bottom - items[0].top));
        assert.ok(new Set(heights).size > 1, `rows measure their own content (heights ${heights.join(', ')})`);
        const titles = await ltr.tab.locator('[data-card]').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))));
        assert.ok(Math.max(...titles) >= 3, `a title wraps to ${Math.max(...titles)} lines`);
        assert.ok(columns >= 3);
        await ltr.expectTidy('variable titles');
        const poster = await ltr.tab.locator('[data-poster]').first().boundingBox();
        assert.ok(Math.abs(poster.height / poster.width - 1.5) < 0.02, `the poster keeps 2:3 (${poster.width} x ${poster.height})`);
      });

      await t.test('maxItemWidth caps the item width and centers the grid with the gap unchanged', async () => {
        await ltr.open({ options: { minItemWidth: 120, maxItemWidth: 200, maxColumns: 3 } });
        const snapshot = await ltr.snapshot();
        const { columns } = analyze(snapshot);
        const first = snapshot.rows.filter((row) => row.top === snapshot.rows[0].top).toSorted((left, right) => left.left - right.left);
        assert.equal(columns, 3);
        assert.ok(first.every((row) => Math.abs(row.right - row.left - 200) <= 1), `items stop at 200px (${first.map((row) => Math.round(row.right - row.left))})`);
        assert.ok(Math.abs(first[1].left - first[0].right - snapshot.root.columnGap) <= 1, 'the gap between items is unchanged');
        const [start, end] = [first[0].left - snapshot.root.left, snapshot.root.right - first[2].right];
        assert.ok(start > snapshot.root.columnGap && Math.abs(start - end) <= 2, `the spare width becomes equal margins (${start}px and ${end}px)`);
      });

      await t.test('estimatedItemHeight sizes rows before they are measured', async () => {
        const extent = async (estimatedItemHeight) => {
          await ltr.open({ options: { minItemWidth: 180, maxColumns: 4, estimatedItemHeight } });
          return (await ltr.snapshot()).root.scrollHeight;
        };
        const [short, tall] = [await extent(100), await extent(400)];
        assert.ok(tall > short * 1.5, `scroll extent ${short}px at 100 and ${tall}px at 400`);
      });

      await t.test('estimatedItemHeight estimates rows added later as exactly that height, whatever the item width', async () => {
        // The first layout runs before the width is known, so only rows added afterwards would scale.
        const wide = await driver('en-US', 'ltr', { width: 1000, height: 800 });
        await wide.open({ initial: 40, options: { minItemWidth: 100, maxColumns: 2, estimatedItemHeight: 1000 } });
        await wide.tab.evaluate((count) => window.__show(count), COUNT);
        await wide.settle();
        const { root } = await wide.snapshot();
        // All but the few mounted rows are unmeasured, so each adds the estimate and a gap.
        const expected = Math.ceil(COUNT / 2) * (1000 + root.rowGap);
        assert.ok(Math.abs(root.scrollHeight - expected) / expected < 0.05, `extent ${root.scrollHeight}px, expected near ${expected}px`);
      });

      await t.test('hydrates server HTML and then mounts the visible window', async () => {
        await ltr.open({ hydrate: true, options: { minItemWidth: 180, maxColumns: 4 } });
        assert.equal(await ltr.tab.evaluate(() => window.__serverRows), 0, 'the server renders the GridList without rows');
        const { mounted, columns } = await ltr.analysis();
        assert.ok(mounted > 0 && columns === 4, `${mounted} cards in ${columns} columns after hydration`);
        await ltr.expectNoBlank('after hydration', { hit: true });
      });
    });
  });
}
