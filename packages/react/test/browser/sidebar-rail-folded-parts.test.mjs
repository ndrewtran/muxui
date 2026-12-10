import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { pollUntil } from './grid-list-probes.mjs';
import { boxOf, withRail } from './sidebar-fixture.mjs';

// Cross-engine proof for the folded Sidebar rail's parts: tooltips on keyboard focus only while folded, groups and
// Search that unfold it, focus leaving content that folding hides, a late or lapsed Search request, and which
// handler owns the fold chord: a NavItem, a control outside Sidebar, or one of several Providers.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Sidebar folds to an icon rail: folded parts, focus handoffs and the shortcut's owner in ${engine}`, { timeout: 300_000 }, async () => {
    await withRail(engine, async ({ open, read, settled, focusByKeyboard, chordOf, hasFocus }) => {
      // Folded parts: tooltips on keyboard focus only while folded, groups, and Search.
      {
        const { tab, context, errors } = await open('?folded=1');
        try {
          await focusByKeyboard(tab, 'a[href="#inbox"]');
          await tab.getByRole('tooltip').waitFor({ timeout: 5000 });
          assert.equal((await tab.getByRole('tooltip').textContent()).trim(), 'Inbox', `${engine}: the folded tooltip shows the label alone`);
          await tab.keyboard.press('Escape');
          await tab.getByRole('tooltip').waitFor({ state: 'detached', timeout: 5000 });
          await focusByKeyboard(tab, 'a[href="#docs"]');
          await tab.getByRole('tooltip').waitFor({ timeout: 5000 });
          assert.equal((await tab.getByRole('tooltip').textContent()).trim(), 'Docs', `${engine}: an icon-less folded item shows its tooltip on keyboard focus`);
          await tab.keyboard.press('Escape');
          await tab.getByRole('tooltip').waitFor({ state: 'detached', timeout: 5000 });

          await tab.locator('#before').focus();
          await tab.locator('.muxui-sidebar__toggle').focus();
          await tab.keyboard.press('Enter');
          await settled(tab, false, `${engine}: Enter on Toggle unfolds the sidebar`);
          await focusByKeyboard(tab, 'a[href="#inbox"]');
          await tab.waitForTimeout(700);
          assert.equal(await tab.getByRole('tooltip').count(), 0, `${engine}: an expanded sidebar shows no tooltip`);

          // Activating a folded group unfolds the sidebar and opens it.
          await tab.locator('.muxui-sidebar__toggle').click();
          await settled(tab, true, `${engine}: the sidebar folds again`);
          assert.equal(await tab.evaluate(boxOf, '.muxui-sidebar__nav-children'), null, `${engine}: a folded group hides its children`);
          assert.equal(await tab.evaluate(boxOf, '.muxui-sidebar__nav-chevron'), null, `${engine}: a folded group hides its chevron`);
          await tab.locator('summary').click();
          await settled(tab, false, `${engine}: activating a folded group unfolds the sidebar`);
          assert.ok(await tab.evaluate(() => document.querySelector('details').open), `${engine}: and opens that group`);
          assert.ok((await tab.evaluate(boxOf, 'a[href="#now"]')).width > 0, `${engine}: the group's links are visible`);
          await tab.locator('.muxui-sidebar__toggle').click();
          await settled(tab, true, `${engine}: the sidebar folds with the group open`);
          assert.equal(await tab.evaluate(boxOf, 'a[href="#now"]'), null, `${engine}: an open group stays hidden while folded`);
          await focusByKeyboard(tab, 'summary');
          await tab.keyboard.press('Enter');
          await settled(tab, false, `${engine}: Enter on a folded group unfolds the sidebar`);
          assert.ok(await tab.evaluate(() => document.querySelector('details').open), `${engine}: and keeps the group open`);

          // Folded Search is an icon button that unfolds and focuses the input.
          await tab.locator('.muxui-sidebar__toggle').click();
          await settled(tab, true, `${engine}: the sidebar folds again for Search`);
          assert.equal(await tab.evaluate(() => getComputedStyle(document.querySelector('.muxui-sidebar__search-input')).visibility), 'hidden', `${engine}: the folded search input is hidden`);
          await tab.getByRole('button', { name: 'Search' }).click();
          await settled(tab, false, `${engine}: folded Search unfolds the sidebar`);
          assert.ok(await tab.evaluate(() => document.activeElement === document.querySelector('.muxui-sidebar__search-input')), `${engine}: and focuses the input`);
          assert.equal(await tab.getByRole('button', { name: 'Search' }).count(), 0, `${engine}: the search button leaves the accessibility tree when expanded`);
          assert.deepEqual(errors, [], `${engine}: the page logged no errors`);
        } finally {
          await context.close();
        }
      }

      // Folding moves focus out of content it hides: to the group of a hidden child, the folded Search button for the Search input, else to Toggle, else to Root.
      {
        const { tab, context } = await open();
        try {
          const chord = await chordOf(tab);
          await tab.locator('summary').click();
          await focusByKeyboard(tab, 'a[href="#now"]');
          await tab.keyboard.press(chord);
          await settled(tab, true, `${engine}: the shortcut folds with focus on a group child`);
          assert.ok(await hasFocus(tab, 'summary'), `${engine}: focus moves from a hidden group child to its group`);
          await tab.keyboard.press(chord);
          await settled(tab, false, `${engine}: the shortcut unfolds from the group`);
          await focusByKeyboard(tab, '.muxui-sidebar__feature-card-dismiss');
          await tab.keyboard.press(chord);
          await settled(tab, true, `${engine}: the shortcut folds with focus on the FeatureCard`);
          assert.ok(await hasFocus(tab, '.muxui-sidebar__toggle'), `${engine}: focus moves from hidden FeatureCard controls to Toggle`);
          await tab.keyboard.press(chord);
          await settled(tab, false, `${engine}: the shortcut unfolds again`);
          await focusByKeyboard(tab, '.muxui-sidebar__account-trigger');
          await tab.locator('.muxui-sidebar__toggle').evaluate((toggle) => toggle.click());
          await settled(tab, true, `${engine}: Toggle folds with focus on the account button`);
          assert.ok(await hasFocus(tab, '.muxui-sidebar__toggle'), `${engine}: focus moves from the hidden account button to Toggle`);
          await tab.locator('.muxui-sidebar__toggle').evaluate((toggle) => toggle.click());
          await settled(tab, false, `${engine}: Toggle unfolds before the Search case`);
          await focusByKeyboard(tab, '.muxui-sidebar__search-input');
          await tab.locator('.muxui-sidebar__toggle').evaluate((toggle) => toggle.click());
          await settled(tab, true, `${engine}: Toggle folds with focus in the Search input`);
          assert.ok(await hasFocus(tab, '.muxui-sidebar__search-button'), `${engine}: focus moves from the hidden Search input to the folded Search button`);
        } finally {
          await context.close();
        }
        const controlled = await open('?mode=controlled');
        try {
          await controlled.tab.locator('summary').click();
          await focusByKeyboard(controlled.tab, 'a[href="#now"]');
          await controlled.tab.evaluate(() => window.__fold(true));
          await settled(controlled.tab, true, `${engine}: a controlled prop folds the sidebar`);
          assert.ok(await hasFocus(controlled.tab, 'summary'), `${engine}: a controlled fold also moves focus to the group`);
        } finally {
          await controlled.context.close();
        }
        const stuck = await open('?toggle=disabled');
        try {
          await focusByKeyboard(stuck.tab, '.muxui-sidebar__feature-card-dismiss');
          await stuck.tab.keyboard.press(await chordOf(stuck.tab));
          await settled(stuck.tab, true, `${engine}: the shortcut folds a sidebar whose Toggle is disabled`);
          assert.ok(await hasFocus(stuck.tab, 'aside') && (await stuck.tab.locator('aside').getAttribute('tabindex')) === '-1', `${engine}: a disabled Toggle cannot take focus, so focus falls through to Root`);
        } finally {
          await stuck.context.close();
        }
        const bare = await open('?toggle=none');
        try {
          await focusByKeyboard(bare.tab, '.muxui-sidebar__feature-card-dismiss');
          await bare.tab.keyboard.press(await chordOf(bare.tab));
          await settled(bare.tab, true, `${engine}: the shortcut folds a sidebar with no Toggle`);
          assert.ok(await hasFocus(bare.tab, 'aside') && (await bare.tab.locator('aside').getAttribute('tabindex')) === '-1', `${engine}: without a Toggle, focus falls back to Root, which becomes programmatically focusable`);
        } finally {
          await bare.context.close();
        }
      }

      // Folded Search focuses its input once Root is really expanded, even when a controlling parent answers late.
      {
        const delayed = await open('?mode=controlled&delay=100&folded=1');
        try {
          await delayed.tab.getByRole('button', { name: 'Search' }).click();
          await settled(delayed.tab, false, `${engine}: a late controlled parent unfolds the sidebar`);
          assert.ok(await hasFocus(delayed.tab, '.muxui-sidebar__search-input'), `${engine}: the search input is focused once the late unfold lands`);
        } finally {
          await delayed.context.close();
        }
        const interrupted = await open('?mode=controlled&delay=300&folded=1');
        try {
          await interrupted.tab.getByRole('button', { name: 'Search' }).click();
          await interrupted.tab.locator('.muxui-sidebar__toggle').click();
          await settled(interrupted.tab, false, `${engine}: both requests unfold the sidebar`);
          assert.ok(!(await hasFocus(interrupted.tab, '.muxui-sidebar__search-input')), `${engine}: another fold request cancels the pending Search focus`);
        } finally {
          await interrupted.context.close();
        }
        const rejected = await open('?mode=controlled&reject=1&folded=1');
        try {
          await rejected.tab.getByRole('button', { name: 'Search' }).click();
          await rejected.tab.waitForTimeout(1200);
          await rejected.tab.locator('#external').click();
          await settled(rejected.tab, false, `${engine}: the parent unfolds later by itself`);
          assert.ok(!(await hasFocus(rejected.tab, '.muxui-sidebar__search-input')), `${engine}: a lapsed Search request does not steal focus`);
        } finally {
          await rejected.context.close();
        }
      }

      // The chord folds from a NavItem, whose Tooltip trigger stops keydown, but yields to a control outside Sidebar that handles it.
      {
        const { tab, context } = await open();
        try {
          const chord = await chordOf(tab);
          await focusByKeyboard(tab, 'a[href="#home"]');
          await tab.keyboard.press(chord);
          await settled(tab, true, `${engine}: the shortcut folds with focus on a NavItem`);
          await tab.keyboard.press(chord);
          await settled(tab, false, `${engine}: and unfolds again`);
          for (const id of ['#veto', '#veto-soft']) {
            await focusByKeyboard(tab, id);
            await tab.keyboard.press(chord);
            await tab.waitForTimeout(200);
            assert.ok(!(await read(tab)).collapsed, `${engine}: ${id} keeps the chord it handled`);
          }
          assert.deepEqual(await tab.evaluate(() => window.__vetoed), [false, false], `${engine}: the outside handlers saw an uncancelled chord`);
        } finally {
          await context.close();
        }
      }

      // Several Providers share one shortcut: the one holding focus handles the chord, else the latest; and the check
      // sees through shadow roots and ignores IME composition.
      {
        const { tab, context } = await open('?providers=2');
        try {
          const chord = await chordOf(tab);
          const folds = () => tab.evaluate(() => [...document.querySelectorAll('aside')].map((aside) => aside.hasAttribute('data-muxui-collapsed')));
          await tab.evaluate(() => { window.__prevented = []; window.addEventListener('keydown', (event) => { if (event.key.toLowerCase() === 'b') window.__prevented.push(event.defaultPrevented); }); });
          // Changing the first Provider's shortcut away and back must not move it ahead of the later one.
          for (const key of ['c', 'b']) {
            await tab.evaluate((key) => window.__setShortcut(key), key);
            await tab.waitForTimeout(100);
          }
          await tab.keyboard.press(chord);
          await pollUntil(tab, () => document.querySelectorAll('aside')[1].hasAttribute('data-muxui-collapsed'), undefined, { message: `${engine}: the latest Provider handles a chord from outside both`, report: () => [...document.querySelectorAll('aside')].map((aside) => aside.hasAttribute('data-muxui-collapsed')) });
          assert.deepEqual(await folds(), [false, true], `${engine}: only the latest Provider folded`);
          assert.deepEqual(await tab.evaluate(() => window.__prevented), [true], `${engine}: one handler prevented the default`);
          await focusByKeyboard(tab, 'a[href="#home"]');
          await tab.keyboard.press(chord);
          await pollUntil(tab, () => document.querySelectorAll('aside')[0].hasAttribute('data-muxui-collapsed'), undefined, { message: `${engine}: the Provider holding focus handles the chord` });
          assert.deepEqual(await folds(), [true, true], `${engine}: the first Provider folded and the second kept its state`);

          await tab.locator('#shadow-host input').focus();
          await tab.keyboard.press(chord);
          await tab.waitForTimeout(150);
          assert.deepEqual(await folds(), [true, true], `${engine}: typing in a shadow-root input leaves both sidebars alone`);
          assert.equal((await tab.evaluate(() => window.__prevented)).at(-1), false, `${engine}: and keeps the chord's default`);
          const apple = chord.startsWith('Meta');
          const composing = await tab.evaluate((apple) => [{ isComposing: true }, { keyCode: 229 }].map((init) => {
            const event = new KeyboardEvent('keydown', { key: 'b', metaKey: apple, ctrlKey: !apple, bubbles: true, cancelable: true, ...init });
            document.body.dispatchEvent(event);
            return event.defaultPrevented;
          }), apple);
          assert.deepEqual(composing, [false, false], `${engine}: IME composition keeps the chord`);
          assert.deepEqual(await folds(), [true, true], `${engine}: IME composition does not toggle`);
        } finally {
          await context.close();
        }
      }
    });
  });
}
