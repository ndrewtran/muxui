import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { assertJumped, assertTravelled, travel } from './hover-layer-probes.mjs';
import { assertJumpedTo, assertSlid, currentInView, openHydrated, setStateDuration, slide, withTabNavPage } from './tab-nav-support.mjs';

// TabNav's motion: the indicator, the hover layer, overflow, right to left, changing items and a value that matches no
// item. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const scrollOf = (page, id) => page.evaluate((id) => {
  const viewport = document.querySelector(`#${id} .muxui-tabs__motion-overflow-viewport`);
  return { left: viewport.scrollLeft, top: viewport.scrollTop };
}, id);

/** The indicator of TabNav `id` and the box it should cover: the current label for underline, the current link otherwise. */
const indicatorOn = (page, id, onLabel) => page.evaluate(({ id, onLabel }) => {
  const root = document.getElementById(id);
  const indicator = root.querySelector('.muxui-tabs__motion-underline');
  const link = root.querySelector('[aria-current="page"]');
  const box = (node) => { const rect = node.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width }; };
  return {
    indicator: box(indicator),
    opacity: getComputedStyle(indicator).opacity,
    target: link && box(onLabel ? link.querySelector('.muxui-tabs__tab-label') : link),
    list: box(root.querySelector('.muxui-tabs__list')),
    ready: root.querySelector('.muxui-tabs__motion').hasAttribute('data-muxui-tabs-ready'),
  };
}, { id, onLabel });

for (const engine of browserEngines()) {
  test(`TabNav's indicator, hover layer and overflow move like Tabs' in ${engine}`, { timeout: 120_000 }, () => withTabNavPage(engine, async ({ page, url }) => {
    await openHydrated(page, url);

    // Overflow on mount: the current link, the last of eight, is already in view and the row does not scroll on.
    for (const [id, vertical, names] of [['overflow', false, ['Scroll tabs left', 'Scroll tabs right']], ['overflow-vertical', true, ['Scroll tabs up', 'Scroll tabs down']]]) {
      assert.deepEqual(await page.locator(`#${id} .muxui-tabs__motion-edge`).evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))), names, `${id}: the arrows are named`);
      assert.ok(await currentInView(page, id, vertical), `${id}: the current link is in view on mount`);
      const before = await scrollOf(page, id);
      assert.ok((vertical ? before.top : before.left) > 0, `${id}: the row was scrolled to it`);
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));
      assert.deepEqual(await scrollOf(page, id), before, `${id}: the first reveal was immediate, not animated`);
    }

    // A row that wraps marks the current link's own line, not the list's last one; the static mark sits there too.
    const wrapped = await page.evaluate(() => {
      const root = document.getElementById('wrapped');
      const box = (node) => { const rect = node.getBoundingClientRect(); return { left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width }; };
      const link = root.querySelector('[aria-current="page"]');
      return {
        tops: [...new Set([...root.querySelectorAll('.muxui-tab-nav__link')].map((node) => Math.round(node.getBoundingClientRect().top)))],
        link: box(link), label: box(link.querySelector('.muxui-tabs__tab-label')), list: box(root.querySelector('.muxui-tabs__list')),
        mark: box(root.querySelector('.muxui-tabs__motion-underline')), opacity: getComputedStyle(root.querySelector('.muxui-tabs__motion-underline')).opacity,
      };
    });
    assert.ok(wrapped.tops.length > 1 && Math.round(wrapped.link.top) === Math.min(...wrapped.tops), 'wrapped: the row wraps and the current link is on its first line');
    assert.equal(wrapped.opacity, '1');
    assert.ok(Math.abs(wrapped.mark.top - wrapped.link.bottom) < 1 && wrapped.mark.bottom < wrapped.list.bottom - 8, `wrapped: the mark sits under the current link's line (${wrapped.mark.top} vs ${wrapped.link.bottom})`);
    assert.ok(Math.abs(wrapped.mark.left - wrapped.label.left) < 1 && Math.abs(wrapped.mark.width - wrapped.label.width) < 1, 'wrapped: the mark spans the current label');

    // Hover: one layer follows the pointer between links, under underline and on a rail.
    await setStateDuration(page, '160ms');
    for (const id of ['underline', 'segment']) {
      assertTravelled(await travel({ page, layer: `#${id} .muxui-tabs__hover`, items: `#${id} .muxui-tab-nav__link` }, 0, 1), `${id} hover`);
      await page.mouse.move(0, 0);
    }

    // A new value slides the indicator, in every variant, across a row and down a column.
    await setStateDuration(page, '600ms');
    assertSlid(await slide(page, 'underline', 'closed', 'left', true), 'Closed', 'underline');
    assertSlid(await slide(page, 'segment', 'closed', 'left', false), 'Closed', 'segment');
    assertSlid(await slide(page, 'pill', 'closed', 'left', false), 'Closed', 'pill');
    assertSlid(await slide(page, 'overflow', 'six', 'left', false), 'Six', 'overflow');
    assertSlid(await slide(page, 'underline-vertical', 'closed', 'top', true), 'Closed', 'vertical underline');
    assertSlid(await slide(page, 'segment-vertical', 'closed', 'top', false), 'Closed', 'vertical segment');
    assertSlid(await slide(page, 'pill-vertical', 'closed', 'top', false), 'Closed', 'vertical pill');
    assertSlid(await slide(page, 'overflow-vertical', 'six', 'top', false), 'Six', 'vertical overflow');

    // Hidden for a moment, as while a route loads, the list keeps its last measured mark: a value changed meanwhile
    // slides from there once the list shows again.
    const hidden = await page.evaluate(async () => {
      const root = document.getElementById('underline');
      const wrapper = document.querySelector('[data-wrapper="underline"]');
      const indicator = root.querySelector('.muxui-tabs__motion-underline');
      const host = root.querySelector('.muxui-tabs__motion');
      const at = (node) => node.getBoundingClientRect().left - host.getBoundingClientRect().left;
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const start = at(indicator);
      wrapper.style.display = 'none';
      await frame();
      window.__tabNavSet('underline', 'assigned');
      await frame();
      await frame();
      const readyWhileHidden = host.hasAttribute('data-muxui-tabs-ready');
      wrapper.style.display = '';
      const samples = [];
      const deadline = performance.now() + 4000;
      while (performance.now() < deadline) {
        await frame();
        const end = at(root.querySelector('[aria-current="page"] .muxui-tabs__tab-label'));
        samples.push({ at: at(indicator), end, current: root.querySelector('[aria-current="page"]').textContent });
        if (samples.length > 2 && samples.slice(-2).every((sample) => Math.abs(sample.at - end) < 0.5)) break;
      }
      return { start, samples, readyWhileHidden };
    });
    assert.equal(hidden.readyWhileHidden, true, 'hidden: the motion stays ready with its last mark');
    assertSlid(hidden, 'Assigned to me', 'shown again after a value changed while hidden');

    // A later reveal scrolls the new current link into view, across and down: back across more than two 36px links.
    for (const [id, vertical] of [['overflow', false], ['overflow-vertical', true]]) {
      const before = await scrollOf(page, id);
      await page.evaluate((id) => window.__tabNavSet(id, 'one'), id);
      await page.waitForFunction(({ id, vertical }) => {
        const viewport = document.querySelector(`#${id} .muxui-tabs__motion-overflow-viewport`).getBoundingClientRect();
        const link = document.querySelector(`#${id} [aria-current="page"]`)?.getBoundingClientRect();
        return link && (vertical ? link.top >= viewport.top - 1 && link.bottom <= viewport.bottom + 1 : link.left >= viewport.left - 1 && link.right <= viewport.right + 1);
      }, { id, vertical }, { timeout: 5000 });
      const after = await scrollOf(page, id);
      assert.ok((vertical ? before.top - after.top : before.left - after.left) > 72, `${id}: the row scrolled back to the first link`);
    }

    // Right to left: the underline sits on the list's bottom edge under the current label.
    const rtl = await indicatorOn(page, 'rtl', true);
    assert.ok(Math.abs(rtl.indicator.left - rtl.target.left) < 1 && Math.abs(rtl.indicator.width - rtl.target.width) < 1, 'rtl: the indicator spans the current label');
    assert.ok(Math.abs(rtl.indicator.bottom - rtl.list.bottom) < 1, 'rtl: the indicator sits on the list\'s bottom edge');

    // Changing items: an item added before the current one, then removed, and the indicator follows the current link.
    await setStateDuration(page);
    const pillItems = (prefix) => page.evaluate((withNew) => {
      const routes = [['open', 'Open'], ['assigned', 'Assigned to me'], ['closed', 'Closed']].map(([id, label]) => ({ id, label, href: `/pill/queue/${id}` }));
      window.__tabNavSetItems('pill', withNew ? [{ id: 'new', label: 'A new section', href: '/pill/queue/new' }, ...routes] : routes);
    }, prefix);
    for (const withNew of [true, false]) {
      await pillItems(withNew);
      await page.waitForFunction((count) => document.querySelectorAll('#pill .muxui-tab-nav__link').length === count, withNew ? 4 : 3);
      await page.waitForFunction(() => {
        const indicator = document.querySelector('#pill .muxui-tabs__motion-underline').getBoundingClientRect();
        const link = document.querySelector('#pill [aria-current="page"]').getBoundingClientRect();
        return Math.abs(indicator.left - link.left) < 1 && Math.abs(indicator.width - link.width) < 1;
      });
    }

    // A value that matches no item hides the indicator and keeps the motion ready, so the hover layer still works;
    // when a value matches again, the indicator appears on that link.
    await page.evaluate(() => window.__tabNavSet('segment', 'missing'));
    await page.waitForFunction(() => !document.querySelector('#segment [aria-current]'));
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#segment .muxui-tabs__motion-underline')).opacity === '0');
    assert.equal((await indicatorOn(page, 'segment', false)).ready, true, 'nothing current: the motion stays ready');
    await setStateDuration(page, '160ms');
    assertTravelled(await travel({ page, layer: '#segment .muxui-tabs__hover', items: '#segment .muxui-tab-nav__link' }, 0, 1), 'segment hover with nothing current');
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.__tabNavSet('segment', 'assigned'));
    await page.waitForFunction(() => {
      const indicator = document.querySelector('#segment .muxui-tabs__motion-underline');
      const link = document.querySelector('#segment [aria-current="page"]');
      if (!link || getComputedStyle(indicator).opacity !== '1') return false;
      const [a, b] = [indicator.getBoundingClientRect(), link.getBoundingClientRect()];
      return Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1;
    });

    // Reduced motion: the indicator and the hover layer jump.
    await setStateDuration(page, '600ms');
    await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
    await page.waitForFunction(() => document.querySelector('#underline .muxui-tabs__motion')?.hasAttribute('data-muxui-tabs-reduced') && document.querySelector('#underline .muxui-tabs__hover')?.hasAttribute('data-muxui-hover-reduced'));
    assertJumpedTo(await slide(page, 'underline', 'open', 'left', true), 'Open', 'reduced underline');
    assertJumpedTo(await slide(page, 'segment-vertical', 'open', 'top', false), 'Open', 'reduced vertical segment');
    assertJumped(await travel({ page, layer: '#underline .muxui-tabs__hover', items: '#underline .muxui-tab-nav__link' }, 0, 1), 'reduced underline hover');
    await setStateDuration(page);
  }));
}
