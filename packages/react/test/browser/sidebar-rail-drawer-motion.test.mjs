import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, startServer, withDeadline } from './harness.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';
import { entry, page, sampleWidths, withRail } from './sidebar-fixture.mjs';

// Cross-engine proof for the Sidebar rail's responsive drawer, where consumer CSS swaps the column and the drawer
// by width and focus follows whichever stays rendered, for the drawer's focus trap after the rail was folded, and for
// Root's width transition under full and reduced motion.
// The fold's text and rows on one clock follow, below.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`Sidebar folds to an icon rail: the responsive drawer and the width transition in ${engine}`, { timeout: 120_000 }, async () => {
    await withRail(engine, async ({ open, read, hasFocus }) => {
      // Consumer CSS swaps the column and the drawer by width. An open drawer must not outlive its trigger, and focus
      // must follow whichever one stays rendered.
      {
        const narrow = { width: 500, height: 700 };
        const wide = { width: 900, height: 700 };
        const { tab, context } = await open('?layout=rwd', { viewport: narrow });
        try {
          const focusIs = (selector, message) => pollUntil(tab, (selector) => document.activeElement === document.querySelector(selector), selector, { message, report: () => document.activeElement?.outerHTML.slice(0, 120) });
          const drawer = tab.getByRole('dialog', { name: 'Navigation' });
          const openDrawer = async () => {
            await tab.getByRole('button', { name: 'Open navigation' }).click();
            await drawer.waitFor({ timeout: 5000 });
          };
          await openDrawer();
          await tab.locator('.muxui-sidebar__mobile-dialog a[href="#home"]').focus();
          await tab.setViewportSize(wide);
          await focusIs('aside a[href="#home"]', `${engine}: widening closes the drawer and focus lands on the matching column link`);
          assert.equal(await drawer.count(), 0, `${engine}: the drawer is closed once its trigger is gone`);

          await tab.setViewportSize(narrow);
          await openDrawer();
          await tab.locator('.muxui-sidebar__mobile-close-btn').focus();
          await tab.setViewportSize(wide);
          await focusIs('aside a[aria-current="page"]', `${engine}: with no matching link, focus lands on the current column link`);
          assert.equal(await drawer.count(), 0, `${engine}: the drawer closes again`);

          await tab.locator('aside a[href="#home"]').focus();
          await tab.setViewportSize(narrow);
          await focusIs('.muxui-sidebar__mobile-trigger', `${engine}: narrowing moves focus from the hidden column to the menu button`);
        } finally {
          await context.close();
        }

        // A Menu open inside the drawer is a second overlay; focus still reaches the column once both are gone.
        const menu = await open('?layout=rwd', { viewport: narrow });
        try {
          await menu.tab.getByRole('button', { name: 'Open navigation' }).click();
          await menu.tab.getByRole('button', { name: 'Workspaces' }).click();
          await menu.tab.getByRole('menuitem').first().focus();
          await menu.tab.setViewportSize(wide);
          await pollUntil(menu.tab, () => document.activeElement === document.querySelector('aside a[aria-current="page"]'), undefined, { message: `${engine}: with a Menu open in the drawer, focus still reaches the column`, timeout: 4000, report: () => document.activeElement?.outerHTML.slice(0, 120) });
          assert.equal(await menu.tab.getByRole('menu').count() + await menu.tab.getByRole('dialog').count(), 0, `${engine}: the Menu and the drawer are both closed`);
        } finally {
          await menu.context.close();
        }

        // Handoffs never overwrite a newer, deliberate focus.
        const deliberate = await open('?layout=rwd', { viewport: wide });
        try {
          await deliberate.tab.locator('aside a[href="#home"]').focus();
          await deliberate.tab.evaluate(() => {
            document.querySelector('.rwd-frame').style.width = '500px';
            document.querySelector('#outside').focus();
          });
          await deliberate.tab.waitForTimeout(500);
          assert.ok(await hasFocus(deliberate.tab, '#outside'), `${engine}: focus a user sends elsewhere as the column hides is not pulled to the menu button`);
        } finally {
          await deliberate.context.close();
        }
        const slow = await open('?layout=rwd&slowexit=1', { viewport: narrow });
        try {
          await slow.tab.getByRole('button', { name: 'Open navigation' }).click();
          await slow.tab.locator('.muxui-sidebar__mobile-dialog a[href="#home"]').focus();
          // Only once the drawer is really exiting can the user focus elsewhere. The page moves focus as the exit starts,
          // so it lands inside the 600 ms exit however slow the machine is.
          await slow.tab.evaluate(() => {
            window.__exiting = new Promise((resolve) => {
              const observer = new MutationObserver(() => {
                if (!document.querySelector('.muxui-sidebar__mobile-overlay[data-muxui-state-exiting]')) return;
                observer.disconnect();
                document.querySelector('#outside').focus();
                resolve();
              });
              observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-muxui-state-exiting'] });
            });
          });
          await slow.tab.setViewportSize(wide);
          await withDeadline(slow.tab.evaluate(() => window.__exiting), 5000, 'the drawer starting its exit');
          await slow.tab.locator('.muxui-sidebar__mobile-overlay').waitFor({ state: 'detached', timeout: 5000 });
          await slow.tab.waitForTimeout(1000);
          assert.ok(await hasFocus(slow.tab, '#outside'), `${engine}: focus moved during the drawer's exit animation is not pulled back to the column`);
        } finally {
          await slow.context.close();
        }

        // Focus that arrived before the tracker subscribed still counts as inside the column.
        const early = await open('?layout=rwd&autofocus=1', { viewport: wide });
        try {
          assert.ok(await hasFocus(early.tab, '#root-input'), `${engine}: the column's autofocus input holds focus`);
          await early.tab.setViewportSize(narrow);
          await pollUntil(early.tab, () => document.activeElement === document.querySelector('.muxui-sidebar__mobile-trigger'), undefined, { message: `${engine}: focus that arrived by autofocus still moves to the menu button`, report: () => document.activeElement?.outerHTML.slice(0, 120) });
        } finally {
          await early.context.close();
        }

        // A rail folded at desktop width opens an unfolded drawer: the drawer clears the fold for what it holds.
        const folded = await open('?layout=rwd&fold=1', { viewport: wide });
        try {
          await folded.tab.getByRole('button', { name: 'Toggle sidebar' }).click();
          await pollUntil(folded.tab, () => document.querySelector('aside').hasAttribute('data-muxui-collapsed'), undefined, { message: `${engine}: the Toggle folds the column at desktop width` });
          await folded.tab.setViewportSize(narrow);
          await folded.tab.getByRole('button', { name: 'Open navigation' }).click();
          const drawer = folded.tab.getByRole('dialog', { name: 'Navigation' });
          await drawer.waitFor({ timeout: 5000 });
          assert.ok(await folded.tab.locator('aside').evaluate((node) => node.hasAttribute('data-muxui-collapsed')), `${engine}: the hidden column stays folded`);
          assert.ok(await drawer.getByRole('textbox', { name: 'Search' }).isVisible(), `${engine}: the drawer shows the unfolded Search field`);
          assert.equal(await drawer.locator('[data-muxui-collapsed]').count(), 0, `${engine}: the drawer is not folded`);

          // The drawer traps focus: Tab wraps from its last control to its first, Shift+Tab the other way, and every
          // step stays inside it. Escape then returns focus to the menu button.
          await pollUntil(folded.tab, () => document.querySelector('[role="dialog"]')?.contains(document.activeElement), undefined, { message: `${engine}: the drawer takes focus`, report: () => document.activeElement?.outerHTML.slice(0, 120) });
          const order = ['Close navigation', 'Workspaces', 'Search', 'Home', 'Overview'];
          const walk = async (key, count) => {
            const seen = [];
            for (let step = 0; step < count; step += 1) {
              await folded.tab.keyboard.press(key);
              const stop = await folded.tab.evaluate(() => {
                const active = document.activeElement;
                return active.closest('[role="dialog"]') ? active.getAttribute('aria-label') ?? active.textContent.trim() : `outside: ${active.outerHTML.slice(0, 80)}`;
              });
              seen.push(stop);
            }
            return seen;
          };
          await folded.tab.locator('.muxui-sidebar__mobile-close-btn').focus();
          assert.deepEqual(await walk('Tab', order.length), [...order.slice(1), order[0]], `${engine}: Tab walks the drawer and wraps to its first control`);
          assert.deepEqual(await walk('Shift+Tab', order.length), [...order].reverse(), `${engine}: Shift+Tab wraps to the last control and walks back`);
          await folded.tab.keyboard.press('Escape');
          await drawer.waitFor({ state: 'detached', timeout: 5000 });
          await pollUntil(folded.tab, () => document.activeElement === document.querySelector('.muxui-sidebar__mobile-trigger'), undefined, { message: `${engine}: Escape returns focus to the menu button`, report: () => document.activeElement?.outerHTML.slice(0, 120) });
        } finally {
          await folded.context.close();
        }
      }

      // The width transition runs under full motion and is removed under reduced motion.
      for (const [name, query, options] of [
        ['full motion', '', { reducedMotion: 'no-preference' }],
        ['reduced motion (system)', '', { reducedMotion: 'reduce' }],
        ['reduced motion (scope)', '?motion=reduced', { reducedMotion: 'no-preference' }],
      ]) {
        const { tab, context } = await open(query, options);
        try {
          const widths = await withDeadline(tab.evaluate(sampleWidths, '.muxui-sidebar__toggle'), 10_000, 'the sidebar fold widths');
          const [expanded, rail] = [Math.max(...widths), Math.min(...widths)];
          const between = widths.filter((width) => width > rail + 2 && width < expanded - 2);
          const duration = (await read(tab)).transition;
          if (name === 'full motion') {
            assert.ok(between.length >= 2, `${engine} ${name}: Root animates between the widths (${between.length} intermediate frames)`);
            assert.notEqual(duration, '0s', `${engine} ${name}: Root declares a transition`);
          } else {
            assert.equal(between.length, 0, `${engine} ${name}: Root jumps without intermediate widths (${between})`);
            assert.equal(duration, '0s', `${engine} ${name}: the transition duration is removed`);
          }
        } finally {
          await context.close();
        }
      }
    });
  });
}

/**
 * Folds or unfolds Root with its Toggle, then holds every transition at `at` of the fold clock (Root's own width
 * transition) and reads the text and the row below the section heading; with `finish`, ends them instead. Runs in the page.
 */
async function holdFold({ fold, at, finish = false }) {
  const root = document.querySelector('aside');
  if (root.hasAttribute('data-muxui-collapsed') !== fold) {
    document.querySelector('.muxui-sidebar__toggle').click();
    await new Promise((resolve) => { const check = () => (root.hasAttribute('data-muxui-collapsed') === fold ? resolve() : requestAnimationFrame(check)); check(); });
  }
  const clock = parseFloat(getComputedStyle(root).transitionDuration) * 1000;
  const running = document.getAnimations().filter((animation) => root.contains(animation.effect?.target ?? null));
  for (const animation of running) {
    if (finish) animation.finish();
    else { animation.pause(); animation.currentTime = at * clock; }
  }
  const text = (selector) => {
    const node = document.querySelector(selector);
    const range = document.createRange();
    range.selectNodeContents(node);
    const { width, height } = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      width,
      height,
      textWidth: range.getBoundingClientRect().width,
      lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
      truncated: node.scrollWidth > node.clientWidth + 0.5,
      opacity: Number(style.opacity),
      clip: style.clipPath,
    };
  };
  return {
    running: running.length,
    nav: text('a[href="#overview"] .muxui-sidebar__nav-label'),
    section: text('.muxui-sidebar__section-label'),
    row: document.querySelector('a[href="#overview"]').getBoundingClientRect().top,
  };
}

// Folding and unfolding run on one clock: text keeps its single-line width and fades while the edge crops it, the
// section heading collapses with the rows below gliding, and a sidebar that loads folded or under reduced motion
// shows no motion.
for (const engine of browserEngines()) {
  test(`Sidebar text fades and holds its layout while Root folds and unfolds in ${engine}`, { timeout: 120_000 }, async (t) => {
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/collections.mjs'],
      pages: { '/sidebar.html': page },
      modules: { '/sidebar-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/sidebar.html`, 'aside');
      const open = async (query = '', options = {}) => {
        const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'no-preference', ...options });
        const tab = await context.newPage();
        await tab.goto(`${url}/sidebar.html${query}`, { waitUntil: 'load' });
        await tab.locator('aside').waitFor({ timeout: 15_000 });
        await awaitFontsAndFrames(tab);
        // Two words, so a heading laid out in a narrow box would wrap.
        await tab.evaluate(() => { document.querySelector('.muxui-sidebar__section-label').textContent = 'Shared projects'; });
        return { tab, context };
      };
      const discrete = await (async () => {
        const { tab, context } = await open();
        try { return await tab.evaluate(() => CSS.supports('transition-behavior', 'allow-discrete')); } finally { await context.close(); }
      })();
      if (!discrete) {
        t.diagnostic(`skipped in ${engine}: no discrete transitions, so the fold stays instant`);
        return;
      }

      {
        const { tab, context } = await open();
        try {
          const rest = await tab.evaluate(holdFold, { fold: false, at: 0 });
          const folded = await tab.evaluate(holdFold, { fold: true, at: 0, finish: true });
          assert.ok(folded.nav.width <= 1 && folded.nav.clip !== 'none' && folded.section.width <= 1 && folded.section.clip !== 'none', `${engine}: folded, the labels are clipped (${JSON.stringify(folded)})`);

          // Early in unfolding the row is narrow: the text keeps one line at its open size, uncut, and is fading in.
          const unfolding = await tab.evaluate(holdFold, { fold: false, at: 0.05 });
          for (const part of ['nav', 'section']) {
            const now = unfolding[part];
            assert.ok(now.lines === 1 && !now.truncated && Math.abs(now.height - rest[part].height) < 0.5 && now.width >= now.textWidth - 0.5, `${engine}: unfolding, the ${part} label keeps one uncut line (${JSON.stringify({ now, rest: rest[part] })})`);
            assert.ok(now.opacity < 1, `${engine}: unfolding, the ${part} label is fading in (${now.opacity})`);
          }
          assert.ok(unfolding.row > folded.row + 0.5 && unfolding.row < rest.row - 0.5, `${engine}: unfolding, the row below the heading glides between its places (${folded.row} < ${unfolding.row} < ${rest.row})`);
          const open_ = await tab.evaluate(holdFold, { fold: false, at: 0, finish: true });
          assert.ok(open_.nav.opacity === 1 && open_.section.opacity === 1 && Math.abs(open_.row - rest.row) < 0.5, `${engine}: unfolded, the text and rows are back (${JSON.stringify(open_)})`);

          // Partway through folding, the label is still laid out and fading; the row has not jumped to its folded place.
          const folding = await tab.evaluate(holdFold, { fold: true, at: 0.25 });
          for (const part of ['nav', 'section']) {
            const now = folding[part];
            assert.ok(now.opacity > 0 && now.opacity < 1 && now.clip === 'none' && now.lines === 1 && !now.truncated && now.width > 1, `${engine}: folding, the ${part} label fades in place before it is clipped (${JSON.stringify(now)})`);
          }
          assert.ok(folding.row > folded.row + 0.5 && folding.row < rest.row - 0.5, `${engine}: folding, the row below the heading glides between its places (${folded.row} < ${folding.row} < ${rest.row})`);
          const done = await tab.evaluate(holdFold, { fold: true, at: 0, finish: true });
          assert.ok(done.nav.width <= 1 && done.nav.clip !== 'none' && done.section.clip !== 'none' && Math.abs(done.row - folded.row) < 0.5, `${engine}: once folded, the labels are clipped again (${JSON.stringify(done)})`);
        } finally {
          await context.close();
        }
      }

      // Under reduced motion, and for a sidebar that loads folded, nothing runs: the labels are clipped at once.
      for (const [name, query, options] of [
        ['reduced motion (system)', '', { reducedMotion: 'reduce' }],
        ['reduced motion (scope)', '?motion=reduced', {}],
      ]) {
        const { tab, context } = await open(query, options);
        try {
          const folded = await tab.evaluate(holdFold, { fold: true, at: 0 });
          assert.ok(folded.running === 0 && folded.nav.width <= 1 && folded.nav.clip !== 'none' && folded.nav.opacity === 0, `${engine} ${name}: folding is instant (${JSON.stringify(folded)})`);
          const unfolded = await tab.evaluate(holdFold, { fold: false, at: 0 });
          assert.ok(unfolded.running === 0 && unfolded.nav.opacity === 1 && unfolded.section.opacity === 1, `${engine} ${name}: unfolding is instant (${JSON.stringify(unfolded)})`);
        } finally {
          await context.close();
        }
      }
      {
        const { tab, context } = await open('?folded=1');
        try {
          const loaded = await tab.evaluate(holdFold, { fold: true, at: 0 });
          assert.ok(loaded.running === 0 && loaded.nav.opacity === 0 && loaded.nav.clip !== 'none' && loaded.section.clip !== 'none', `${engine}: a sidebar that loads folded shows no labels and runs no motion (${JSON.stringify(loaded)})`);
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
}
