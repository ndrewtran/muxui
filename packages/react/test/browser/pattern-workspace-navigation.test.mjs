import assert from 'node:assert/strict';
import test from 'node:test';
import { launchBrowser } from './harness.mjs';
import { focusedStop, measureBox, measurePageFit, openBlock, pageWidths, patternVariant, ringWalk, startVariantServer } from './pattern-probes.mjs';
import { waitOutDialogRefocus } from './dialog-refocus.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';

// What the workspace navigation block adds to Sidebar, loaded from its canonical catalog source through the public
// `@muxui/react` entry, in Chromium: its landmarks and fragment links, the column from 40rem and the drawer header
// below it, the workspace menu (the checked workspace, the button named after it, focus back on the button), the
// menu as the topmost layer beside a folded rail and above the drawer, a forced-colors outline on the restyled
// workspace button, one keyboard order with a visible focus ring in light and dark, and no horizontal page scroll.
// Sidebar's own fold, chord, tooltips and handoffs are in the sidebar-*.test.mjs files, and the drawer's focus trap
// (Tab and Shift+Tab wrap inside it, Escape returns focus after a fold) in sidebar-rail-drawer-motion.test.mjs.

const variant = await patternVariant('workspace-navigation', 'foldable');

const keyboardOrder = [
  'button Sample workspace',
  'textbox Search',
  'link Inbox 3',
  'link Updates',
  'link Saved',
  'link Overview',
  'group Roadmap',
  'link Reviews 12',
  'link Files',
  'group Reports',
  'link Settings',
  'button Account options',
  'button Toggle sidebar',
  'link Projects',
];

/** The name of the focused stop: a group's summary by its label, anything else as the accessibility tree names it. */
async function stopOf(tab) {
  const group = await tab.evaluate(() => (document.activeElement.tagName === 'SUMMARY' ? document.activeElement.textContent.trim() : null));
  return group === null ? focusedStop(tab) : `group ${group}`;
}

/** Whether `selector` has a layout box; runs in the page. */
const hasBox = (selector) => document.querySelector(selector)?.getClientRects().length > 0;

const toggleButton = (tab) => tab.getByRole('button', { name: 'Toggle sidebar' });
const expectFolded = (tab, message) => pollUntil(tab, () => {
  const root = document.querySelector('aside');
  // Settled once the fold clock has run out too.
  return root.hasAttribute('data-muxui-collapsed') && !root.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running');
}, undefined, { message, report: () => document.querySelector('aside').getBoundingClientRect().width });
const expectFocusIn = (tab, selector, message) => pollUntil(tab, (selector) => document.querySelector(selector)?.contains(document.activeElement) === true, selector, { message, report: () => document.activeElement?.outerHTML.slice(0, 160) });
// React Aria clips a popover's entry until it has placed the popover, so a hit test at the item waits that out.
const expectMenuOnTop = (tab, name, message) => pollUntil(tab, (name) => {
  const item = [...document.querySelectorAll('[role="menu"] [role="menuitemradio"]')].find((node) => node.textContent === name);
  const box = item?.getBoundingClientRect();
  return box != null && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[role="menu"]') != null;
}, name, { message, report: (name) => {
  const item = [...document.querySelectorAll('[role="menu"] [role="menuitemradio"]')].find((node) => node.textContent === name);
  const box = item?.getBoundingClientRect();
  return box ? document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.outerHTML.slice(0, 160) : 'no item';
} });

test('workspace navigation keeps its landmarks, workspace menu, menu layering, forced-colors outline, keyboard order and fit', { timeout: 120_000 }, async (t) => {
  const { url, close } = await startVariantServer(variant);
  let browser;
  try {
    browser = await launchBrowser();
    await warmUpServer(browser, `${url}/block.html`, '#root > *');

    await t.test('shows the column beside the page from 40rem and a drawer header below it, with every href a fragment and a static current link', async () => {
      const { context, tab, errors } = await openBlock(browser, url);
      try {
        assert.ok(await tab.getByRole('complementary', { name: 'Workspace' }).isVisible(), 'the column is a complementary landmark named Workspace');
        assert.ok(await tab.getByRole('region', { name: 'Overview' }).isVisible(), 'the page is a region named by its heading');
        assert.equal(await tab.getByRole('heading', { level: 1, name: 'Overview' }).count(), 1);
        // The links sit in their own named navigation landmark, beside the breadcrumb trail.
        assert.deepEqual(await tab.getByRole('navigation').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))), ['Workspace links', 'Breadcrumb']);
        const links = tab.getByRole('navigation', { name: 'Workspace links' });
        assert.equal(await tab.locator('aside nav').count(), 1, 'the landmark sits in the column');
        assert.equal(await links.getByRole('link').count(), 7, 'the landmark holds the column links');
        assert.ok(await links.getByRole('listitem').count() > 0, 'the landmark keeps list semantics');
        assert.equal(await tab.getByRole('link', { name: 'Inbox 3' }).count(), 1, 'a badge joins the link name');
        // The links are placeholders: every href is a fragment, and the current link is fixed in the source.
        assert.ok(await tab.evaluate(() => [...document.querySelectorAll('a[href]')].every((link) => link.getAttribute('href').startsWith('#'))), 'every href is a #fragment');
        assert.deepEqual(await tab.locator('aside [aria-current]').evaluateAll((nodes) => nodes.map((node) => `${node.getAttribute('aria-current')} ${node.textContent}`)), ['page Overview']);
        await tab.getByRole('link', { name: 'Reviews 12' }).click();
        assert.equal(await tab.evaluate(() => location.hash), '#reviews', 'a link only moves the fragment');
        assert.deepEqual(await tab.locator('aside [aria-current]').evaluateAll((nodes) => nodes.map((node) => node.textContent)), ['Overview'], 'the current link stays fixed');

        // The column shows at 640px of container width and the drawer header below it.
        for (const [width, desktop] of [[640, true], [639, false]]) {
          await tab.setViewportSize({ width, height: 900 });
          await pollUntil(tab, (expected) => (document.querySelector('aside').getClientRects().length > 0) === expected, desktop, { message: `${width}px shows the ${desktop ? 'column' : 'drawer header'}`, report: () => document.documentElement.clientWidth });
          assert.equal(await tab.getByRole('button', { name: 'Open navigation' }).count(), desktop ? 0 : 1, `${width}px: the drawer trigger`);
          assert.equal(await toggleButton(tab).count(), desktop ? 1 : 0, `${width}px: the fold button`);
        }
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    await t.test('checks the chosen workspace and names its button after it, and opens the menu whole beside a folded rail', async () => {
      const { context, tab, errors } = await openBlock(browser, url);
      try {
        const trigger = tab.locator('aside .workspace-switcher');
        const menu = tab.getByRole('menu');
        const checks = () => menu.getByRole('menuitemradio').evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute('aria-checked')]));
        await trigger.click();
        await menu.waitFor();
        assert.deepEqual(await checks(), [['Sample workspace', 'true'], ['Example team', 'false']], 'the current workspace is the checked radio item');
        await menu.getByRole('menuitemradio', { name: 'Example team' }).click();
        await menu.waitFor({ state: 'detached' });
        assert.equal(await tab.getByRole('button', { name: 'Example team' }).count(), 1, 'the workspace button takes the chosen name');
        await expectFocusIn(tab, '.workspace-switcher', 'focus returns to the workspace button');
        await tab.keyboard.press('Enter');
        await menu.waitFor();
        assert.deepEqual(await checks(), [['Sample workspace', 'false'], ['Example team', 'true']], 'the check moved to the chosen workspace');
        await tab.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached' });
        await expectFocusIn(tab, '.workspace-switcher', 'Escape returns focus to the workspace button');

        // The folded rail clips its header, not the menu: the popup opens whole beside the rail.
        await toggleButton(tab).click();
        await expectFolded(tab, 'the column folds');
        await trigger.click();
        await menu.waitFor();
        const item = await menu.getByRole('menuitemradio', { name: 'Example team' }).boundingBox();
        assert.ok(item.width > 80 && item.x >= 0, 'the folded menu shows whole items');
        await expectMenuOnTop(tab, 'Example team', 'the menu is the topmost layer beside the folded rail');
        await tab.keyboard.press('Escape');
        await menu.waitFor({ state: 'detached' });
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    await t.test('opens the workspace menu above the drawer, and choosing a workspace leaves the drawer open', async () => {
      const { context, tab, errors } = await openBlock(browser, url, { width: 360, height: 800 });
      try {
        await tab.getByRole('button', { name: 'Open navigation' }).click();
        const dialog = tab.getByRole('dialog', { name: 'Navigation' });
        await dialog.waitFor();
        await waitOutDialogRefocus(tab);
        await dialog.getByRole('button', { name: 'Sample workspace' }).click();
        const menu = tab.getByRole('menu');
        await menu.waitFor();
        await expectMenuOnTop(tab, 'Example team', 'the menu opens above the drawer');
        await tab.keyboard.press('ArrowDown');
        await tab.keyboard.press('Enter');
        await menu.waitFor({ state: 'detached' });
        assert.ok(await dialog.isVisible(), 'choosing a workspace leaves the drawer open');
        assert.equal(await dialog.getByRole('button', { name: 'Example team' }).count(), 1, 'the drawer\'s workspace button takes the chosen name');
        await expectFocusIn(tab, '[role="dialog"] .workspace-switcher', 'focus returns to the workspace button in the drawer');
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    await t.test('keeps a visible outline on the workspace menu button in forced colors', async () => {
      const { context, tab, errors } = await openBlock(browser, url);
      try {
        await tab.emulateMedia({ forcedColors: 'active' });
        assert.ok(await tab.evaluate(() => matchMedia('(forced-colors: active)').matches), 'the page is in forced colors');
        await tab.locator('#before').focus();
        await tab.keyboard.press('Tab');
        await expectFocusIn(tab, '.workspace-switcher', 'Tab reaches the workspace button');
        // Button eases its outline colour in, so the outline is read once its transitions have finished.
        const read = (selector) => tab.evaluate(async (css) => {
          const node = document.querySelector(css);
          await Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
          const style = getComputedStyle(node);
          return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor, shadow: style.boxShadow };
        }, selector);
        const focused = await read('.workspace-switcher:focus');
        // The box-shadow ring is the paint forced colors drops, so the focus indicator has to be an outline.
        assert.notEqual(focused.style, 'none', 'the focused button keeps an outline');
        assert.ok(focused.width >= 2, `the outline is at least 2px wide (${focused.width}px)`);
        assert.equal(focused.shadow, 'none', 'forced colors drops the box-shadow ring');
        assert.ok(!/^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\)$/u.test(focused.color), `the outline is not transparent (${focused.color})`);
        await tab.locator('#after').focus();
        // At rest the workspace button keeps only Button's 1px border, which forced colors paint.
        assert.equal((await read('.workspace-switcher:not(:focus)')).width, 1, 'a button at rest has no focus outline');
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    await t.test('keeps one keyboard order through the column and the page, with a visible focus ring in light and dark', async () => {
      for (const scheme of ['light', 'dark']) {
        const { context, tab, errors } = await openBlock(browser, url, { scheme });
        try {
          await tab.locator('#before').focus();
          const walk = ringWalk(tab);
          const seen = [];
          for (let step = 0; step < keyboardOrder.length; step += 1) {
            await tab.evaluate(() => { window.__previousFocus = document.activeElement; });
            await tab.keyboard.press('Tab');
            await pollUntil(tab, () => document.activeElement !== window.__previousFocus, undefined, { message: `${scheme}: Tab moves focus on step ${step + 1}`, report: () => document.activeElement?.outerHTML.slice(0, 160) });
            const stop = await stopOf(tab);
            seen.push(stop);
            await walk.land(stop);
          }
          assert.deepEqual(seen, keyboardOrder, `${scheme}: Tab order`);
          await tab.keyboard.press('Tab');
          await pollUntil(tab, () => document.activeElement?.id === 'after', undefined, { message: `${scheme}: Tab leaves the block for the next control`, report: () => document.activeElement?.outerHTML.slice(0, 120) });
          await walk.finish();
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      }
    });

    await t.test('never scrolls the page horizontally at 360, 768, and 1280 in light and dark, folded, unfolded, and in the drawer', async () => {
      for (const scheme of ['light', 'dark']) {
        for (const width of pageWidths) {
          const { context, tab, errors } = await openBlock(browser, url, { width, scheme });
          const label = (message) => `${scheme} ${width}px: ${message}`;
          try {
            const fits = async (message) => {
              const { scrollWidth, innerWidth } = await tab.evaluate(measurePageFit);
              assert.ok(scrollWidth <= innerWidth, label(`${message}: the page scrolls horizontally (${scrollWidth} > ${innerWidth})`));
              const block = await tab.evaluate(measureBox, '.workspace');
              assert.ok(block.left >= 0 && block.right <= innerWidth, label(`${message}: the block stays inside the viewport`));
              const main = await tab.evaluate(measureBox, '.workspace-main');
              assert.ok(main.left >= block.left && main.right <= block.right + 0.5, label(`${message}: the page stays inside the block`));
            };
            await fits('unfolded');
            if (width >= 640) {
              assert.ok(await tab.evaluate(hasBox, 'aside'), label('the column shows'));
              await toggleButton(tab).click();
              await expectFolded(tab, label('the column folds'));
              await fits('folded');
            } else {
              assert.ok(!(await tab.evaluate(hasBox, 'aside')), label('the column gives way to the drawer'));
              await tab.getByRole('button', { name: 'Open navigation' }).click();
              const dialog = tab.getByRole('dialog', { name: 'Navigation' });
              await dialog.waitFor();
              // The drawer fits the viewport and scrolls its own content, never sideways. It slides in from its edge, so
              // it is measured at rest, once its script has removed the place it writes while moving.
              await pollUntil(tab, () => !document.querySelector('.muxui-sidebar__mobile-overlay').style.getPropertyValue('--muxui-navigation-drawer-shown'), undefined, { message: label('the drawer opens and comes to rest'), report: () => document.querySelector('[role="dialog"]').getBoundingClientRect().x });
              const box = await dialog.boundingBox();
              assert.ok(box.x >= 0 && box.x + box.width <= width, label('the drawer stays inside the viewport'));
              assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth), label('the drawer does not scroll sideways'));
              await fits('open drawer');
            }
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        }
      }
    });
  } finally {
    await browser?.close();
    await close();
  }
});
