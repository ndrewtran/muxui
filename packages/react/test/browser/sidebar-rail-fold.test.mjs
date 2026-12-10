import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { boxOf, contrastOf, withRail } from './sidebar-fixture.mjs';

// Cross-engine proof for the folding Sidebar rail, in light and dark: Toggle folds and unfolds Root and keeps one
// name, folded NavItem names, marks and contrast, the other parts that fold away, overflow, controlled and
// uncontrolled state, and the Cmd or Ctrl plus B shortcut. sidebar-rail-folded-parts.test.mjs and
// sidebar-rail-drawer-motion.test.mjs hold the rest of the rail.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs). The
// Storybook audit owns axe coverage; here names and contrast are checked directly.

for (const engine of browserEngines()) {
  test(`Sidebar folds to an icon rail in ${engine}`, { timeout: 300_000 }, async () => {
    await withRail(engine, async ({ open, read, settled, focusByKeyboard }) => {
      for (const scheme of ['light', 'dark']) {
        const label = (message) => `${engine} ${scheme}: ${message}`;
        const { tab, context, errors } = await open(`?scheme=${scheme}`);
        try {
          // Toggle folds and unfolds Root and keeps one stable accessible name.
          let state = await read(tab);
          assert.ok(!state.collapsed && state.width > 200, label(`Root starts expanded (${state.width}px)`));
          assert.equal(state.expanded, 'true', label('Toggle reports an expanded sidebar'));
          assert.ok(state.id !== '' && state.controls === state.id, label(`Toggle controls Root (${state.controls} against ${state.id})`));
          assert.equal(await tab.getByRole('button', { name: 'Toggle sidebar' }).count(), 1, label('Toggle is named by "Toggle sidebar"'));
          assert.equal(await tab.getByRole('list', { name: 'Projects' }).count(), 1, label('Section is labelled by its visible text'));
          assert.ok(state.rootOverflow <= 0 && state.pageOverflow <= 0 && state.overflowing.length === 0, label(`no horizontal overflow when expanded (${JSON.stringify(state)})`));
          assert.equal(await tab.evaluate(boxOf, '.muxui-sidebar__nav-mark'), null, label('an expanded sidebar shows no stand-in mark'));
          const labelContrast = await tab.evaluate(contrastOf, { selector: '.muxui-sidebar__section-label' });
          assert.ok(labelContrast >= 4.5, label(`the section label meets text contrast (${labelContrast.toFixed(2)}:1)`));
          // Badge text meets 4.5:1 on every background it sits on: idle, hovered, and the current item, hovered or not.
          const badges = ['a[href="#inbox"] .muxui-sidebar__nav-badge', 'a[href="#overview"] .muxui-sidebar__nav-badge'];
          for (const hovered of [null, 'a[href="#inbox"]', 'a[href="#overview"]']) {
            if (hovered) {
              await tab.locator(hovered).hover();
              await tab.waitForTimeout(300);
            }
            const ratios = await Promise.all(badges.map((selector) => tab.evaluate(contrastOf, { selector })));
            assert.ok(ratios.every((ratio) => ratio >= 4.5), label(`badge text meets text contrast, ${hovered ? `hovering ${hovered}` : 'idle'} (${ratios.map((ratio) => ratio.toFixed(2))})`));
          }
          await tab.mouse.move(0, 0);
          // Idle navigation icons and a group's chevron meet non-text contrast against the sidebar, expanded as well as folded.
          const navMarks = ['a[href="#home"] .muxui-sidebar__nav-icon', 'summary .muxui-sidebar__nav-icon', 'summary .muxui-sidebar__nav-chevron'];
          const navRatios = await Promise.all(navMarks.map((selector) => tab.evaluate(contrastOf, { selector })));
          assert.ok(navRatios.every((ratio) => ratio >= 3), label(`idle navigation icons meet non-text contrast (${navRatios.map((ratio) => ratio.toFixed(2))})`));
          // Search shows a focus ring in both schemes: a 2px shadow that stands out from the sidebar by 3:1.
          await focusByKeyboard(tab, '.muxui-sidebar__search-input');
          const shadow = await tab.evaluate(() => getComputedStyle(document.querySelector('.muxui-sidebar__search-input')).boxShadow);
          const ringColor = shadow.replace(/-?\d+(\.\d+)?px/gu, '').replace('inset', '').trim();
          const ringContrast = await tab.evaluate(contrastOf, { selector: '.muxui-sidebar__search-input', color: ringColor, behind: '.muxui-sidebar__header' });
          assert.ok(/0px 0px 0px 2px/u.test(shadow) && !shadow.includes('inset') && ringContrast >= 3, label(`the focused Search field draws a visible ring (${shadow}, ${ringContrast.toFixed(2)}:1)`));
          await tab.locator('#before').focus();

          await tab.getByRole('button', { name: 'Toggle sidebar' }).click();
          await settled(tab, true, label('Toggle folds Root to the rail'));
          state = await read(tab);
          assert.equal(state.expanded, 'false', label('Toggle reports a folded sidebar'));
          assert.equal(state.toggleName, 'Toggle sidebar', label('the Toggle name does not change when folded'));
          assert.ok(state.rootOverflow <= 0 && state.pageOverflow <= 0 && state.overflowing.length === 0, label(`no horizontal overflow when folded (${JSON.stringify(state)})`));
          const icon = await tab.evaluate(boxOf, 'a[href="#home"] .muxui-sidebar__nav-icon');
          const rootBox = await tab.evaluate(boxOf, 'aside');
          assert.ok(Math.abs(icon.left + icon.width / 2 - (rootBox.left + (state.railWidth - 1) / 2)) <= 1, label(`the icon column is centred in the rail (${icon.left + icon.width / 2} in ${state.railWidth}px)`));
          // Every folded stand-in for a name meets non-text contrast against what is painted behind it: idle, hovered (the current item and Search too), keyboard-focused, and current.
          const railContrasts = (selectors) => Promise.all(selectors.map((selector) => tab.evaluate(contrastOf, { selector })));
          const essentials = ['.muxui-sidebar__search-icon', 'a[href="#home"] .muxui-sidebar__nav-icon', 'a[href="#overview"] .muxui-sidebar__nav-icon', 'a[href="#docs"] .muxui-sidebar__nav-mark', 'summary .muxui-sidebar__nav-icon'];
          const meets = async (state) => assert.ok((await railContrasts(essentials)).every((ratio) => ratio >= 3), label(`${state}: every folded icon and mark meets non-text contrast`));
          await meets('idle');
          for (const item of ['a[href="#home"]', 'a[href="#docs"]', 'a[href="#overview"]', 'summary', '.muxui-sidebar__search-button']) {
            await tab.locator(item).hover();
            await tab.waitForTimeout(300);
            await meets(`hovering ${item}`);
          }
          await tab.mouse.move(0, 0);
          await focusByKeyboard(tab, 'a[href="#home"]');
          await tab.waitForTimeout(300);
          await meets('keyboard focus on a nav item');
          await tab.locator('#before').focus();

          // Folded NavItems keep their names, Section its label, and the other parts fold away.
          assert.equal(await tab.getByRole('link', { name: 'Inbox 3' }).count(), 1, label('a folded NavItem keeps its label and badge in its accessible name'));
          assert.equal(await tab.getByRole('list', { name: 'Projects' }).count(), 1, label('a folded Section keeps its accessible label'));
          // An item without an icon stays visible and named: its first letter stands in for the icon.
          const mark = await tab.evaluate(boxOf, 'a[href="#docs"] .muxui-sidebar__nav-mark');
          assert.ok(mark !== null && Math.abs(mark.width - icon.width) < 0.5 && Math.abs(mark.left - icon.left) < 0.5, label('the icon-less item shows a mark in the icon column'));
          assert.equal(await tab.locator('a[href="#docs"] .muxui-sidebar__nav-mark').textContent(), 'D', label('the mark is the first letter of the label'));
          assert.equal(await tab.getByRole('link', { name: 'Docs', exact: true }).count(), 1, label('the mark is decorative: the item is still named by its label'));
          // The mark reads through elements, and a label with no text gets a dot rather than a blank target.
          assert.equal(await tab.locator('a[href="#wiki"] .muxui-sidebar__nav-mark').textContent(), 'W', label('the mark reads the text inside an element label'));
          assert.equal(await tab.locator('a[href="#raw"] .muxui-sidebar__nav-mark').textContent(), '\u2022', label('a label with no text gets a dot'));
          assert.equal(await tab.getByRole('link', { name: 'Raw', exact: true }).count(), 1, label('the dotted item keeps its name'));
          const hidden = await tab.evaluate(boxOf, 'a[href="#home"] .muxui-sidebar__nav-label');
          assert.ok(hidden.width <= 1 && hidden.height <= 1, label('the NavItem label is visually hidden'));
          assert.ok(await tab.evaluate(boxOf, '.muxui-sidebar__section-label').then((box) => box.width <= 1), label('the Section label is visually hidden'));
          const divider = await tab.evaluate(() => getComputedStyle(document.querySelector('.muxui-sidebar__section'), '::before').borderBlockStartWidth);
          assert.equal(divider, '1px', label('a divider stands in for the Section label'));
          assert.equal(await tab.getByRole('button', { name: 'Account options' }).count(), 0, label('the account options button leaves the tab order and the accessibility tree'));
          assert.equal(await tab.getByRole('button', { name: 'Dismiss' }).count(), 0, label('the FeatureCard is hidden'));
          const avatar = await tab.evaluate(boxOf, '.muxui-sidebar__account-avatar');
          assert.ok(avatar.width > 0 && avatar.left + avatar.width <= rootBox.left + state.railWidth, label('the account avatar stays inside the rail'));
          const tile = await tab.evaluate(boxOf, '.tile');
          assert.ok(tile.left >= rootBox.left && tile.left + tile.width <= rootBox.left + state.railWidth, label('the Header leading element stays inside the rail'));

          await tab.getByRole('button', { name: 'Toggle sidebar' }).click();
          await settled(tab, false, label('Toggle unfolds Root'));
          state = await read(tab);
          assert.equal(state.expanded, 'true', label('Toggle reports an expanded sidebar again'));
          assert.deepEqual(errors, [], label('the page logged no errors'));
        } finally {
          await context.close();
        }
      }

      // Uncontrolled and controlled state report changes; a controlled prop wins.
      {
        const { tab, context } = await open('?folded=1');
        try {
          assert.ok((await read(tab)).collapsed, `${engine}: defaultCollapsed starts folded`);
          await tab.getByRole('button', { name: 'Toggle sidebar' }).click();
          await settled(tab, false, `${engine}: uncontrolled Toggle unfolds`);
          assert.deepEqual(await tab.evaluate(() => window.__changes), [false], `${engine}: onCollapsedChange reports the uncontrolled change`);
        } finally {
          await context.close();
        }
        const controlled = await open('?mode=controlled');
        try {
          await controlled.tab.getByRole('button', { name: 'Toggle sidebar' }).click();
          await settled(controlled.tab, true, `${engine}: a controlled Toggle follows the prop`);
          await controlled.tab.locator('#external').click();
          await settled(controlled.tab, false, `${engine}: a controlled prop change unfolds Root`);
          assert.deepEqual(await controlled.tab.evaluate(() => window.__changes), [true], `${engine}: onCollapsedChange fires for the Toggle but not for the prop change`);
        } finally {
          await controlled.context.close();
        }
        const rejected = await open('?mode=controlled&reject=1');
        try {
          await rejected.tab.getByRole('button', { name: 'Toggle sidebar' }).click();
          await rejected.tab.waitForTimeout(400);
          assert.deepEqual(await rejected.tab.evaluate(() => window.__changes), [true], `${engine}: the request reaches onCollapsedChange`);
          const state = await read(rejected.tab);
          assert.ok(!state.collapsed && state.expanded === 'true', `${engine}: a controlled Root stays expanded until the prop changes`);
        } finally {
          await rejected.context.close();
        }
      }

      // The shortcut folds with the platform chord, is ignored while typing, and is removed with the Provider.
      {
        const { tab, context } = await open();
        try {
          const apple = await tab.evaluate(() => /mac|iphone|ipad|ipod/iu.test(navigator.userAgentData?.platform ?? navigator.platform));
          const [chord, other] = apple ? ['Meta+b', 'Control+b'] : ['Control+b', 'Meta+b'];
          await tab.evaluate(() => { window.__prevented = []; window.addEventListener('keydown', (event) => { if (event.key.toLowerCase() === 'b') window.__prevented.push(event.defaultPrevented); }); });
          await tab.keyboard.press(other);
          await tab.waitForTimeout(150);
          assert.ok(!(await read(tab)).collapsed, `${engine}: ${other} does not fold the sidebar`);
          await tab.keyboard.press(chord);
          await settled(tab, true, `${engine}: ${chord} folds the sidebar`);
          assert.ok(await tab.evaluate(() => window.__prevented.at(-1)), `${engine}: the shortcut prevents the browser default`);
          for (const target of ['#field', '#editor']) {
            await tab.locator(target).focus();
            await tab.keyboard.press(chord);
            await tab.waitForTimeout(150);
            assert.ok((await read(tab)).collapsed, `${engine}: ${chord} in ${target} leaves the sidebar alone`);
            assert.ok(!(await tab.evaluate(() => window.__prevented.at(-1))), `${engine}: ${chord} in ${target} keeps its default`);
          }
          await tab.locator('body').click({ position: { x: 800, y: 600 } });
          await tab.keyboard.press(chord);
          await settled(tab, false, `${engine}: ${chord} unfolds the sidebar`);
          await tab.locator('#unmount').click();
          await tab.evaluate(() => { window.__prevented = []; });
          await tab.keyboard.press(chord);
          assert.deepEqual(await tab.evaluate(() => window.__prevented), [false], `${engine}: the shortcut listener is removed with the Provider`);
        } finally {
          await context.close();
        }
        const plain = await open('?shortcut=none');
        try {
          await plain.tab.keyboard.press((await plain.tab.evaluate(() => /mac/iu.test(navigator.platform))) ? 'Meta+b' : 'Control+b');
          await plain.tab.waitForTimeout(150);
          assert.ok(!(await read(plain.tab)).collapsed, `${engine}: without a shortcut prop the chord does nothing`);
        } finally {
          await plain.context.close();
        }
      }
    });
  });
}
