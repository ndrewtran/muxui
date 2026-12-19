import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import test from 'node:test';
import { TabsMotionFixture } from '../fixtures/tabs-motion-fixture.mjs';
import { LABEL_TABS, TabsUnderlineLabelFixture } from '../fixtures/tabs-underline-label-fixture.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';
import { UNDERLINE_SELECTED, readSelectedLabel, underlineLabelProblems } from './underline-label-probes.mjs';
import { assertEntersInPlace, assertFillClear, assertFollowsDirection, assertHiddenInForcedColors, assertIdle, assertJumped, assertLayerColor, assertParksWithoutFade, assertReentersFromFade, assertSkipsItem, assertTravelled, faded, travel } from './hover-layer-probes.mjs';

function documentHtml() {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(TabsMotionFixture)));
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: '<link rel="stylesheet" href="/generated/styles.css">', bodyAttributes: 'style="margin: 32px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong);"', body, entry: '/test/fixtures/tabs-motion-browser-entry.mjs' });
}

async function readIndicator(page, selector) {
  return page.locator(selector).evaluate((root) => {
    const selected = root.querySelector('[role="tab"][aria-selected="true"]');
    const label = selected?.querySelector('.muxui-tabs__tab-label');
    const indicator = root.querySelector('.muxui-tabs__motion-underline');
    const list = root.querySelector('[role="tablist"]');
    const rect = (node) => {
      const value = node?.getBoundingClientRect();
      return value ? { left: value.left, top: value.top, width: value.width, height: value.height } : null;
    };
    return {
      selectedLabel: selected?.textContent?.trim(),
      label: rect(label),
      trigger: rect(selected),
      list: rect(list),
      indicator: rect(indicator),
      listDirection: list ? getComputedStyle(list).direction : null,
      animations: indicator?.getAnimations().map((animation) => ({
        duration: animation.effect?.getComputedTiming().duration,
        keyframes: animation.effect?.getKeyframes(),
      })) ?? [],
    };
  });
}

test('Tabs Motion tracks label geometry across controlled, RTL, vertical, resize, and reduced state', { timeout: 90_000 }, async () => {
  const { url, close } = await startServer({ entries: ['src/collections.mjs'], pages: { '/tabs-motion.html': documentHtml } });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/tabs-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.muxuiTabsHydrated === 'true');
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, []);
    assert.match(await page.locator('#primary-tabs').getAttribute('class'), /tabs-primary/u);
    assert.equal(await page.locator('.muxui-tabs__panels').count(), 3, 'SSR and hydration retain every tab panel tree');

    const initial = await readIndicator(page, '#primary-tabs');
    assert.equal(initial.selectedLabel, 'A');
    assert.ok(initial.label && initial.indicator);
    assert.ok(Math.abs(initial.indicator.width - initial.label.width) < 1, 'indicator uses label width');
    assert.ok(initial.trigger.width > initial.label.width + 8, 'variable trigger padding is not included in the indicator');
    assert.equal(await page.locator('#primary-tabs [role="tab"][aria-disabled="true"]').count(), 1);

    // One hover layer follows the pointer between enabled tabs, on the same spring as the underline.
    const hover = { page, layer: '#primary-tabs .muxui-tabs__hover', items: '#primary-tabs [role="tab"]' };
    const setStateDuration = (duration) => page.evaluate((value) => {
      for (const property of ['--muxui-semantic-motion-state-duration', '--muxui-semantic-motion-state-transition-duration', '--muxui-semantic-motion-state-transition-spring-visual-duration']) {
        if (value) document.documentElement.style.setProperty(property, value);
        else document.documentElement.style.removeProperty(property);
      }
    }, duration);
    await setStateDuration('160ms');
    assertTravelled(await travel(hover, 0, 1), 'underline hover');
    await assertFillClear(hover, 1, 'hovered underline tab leaves its fill to the hover layer');
    await assertLayerColor(hover, 'var(--muxui-semantic-surface-hover)', 'underline hover layer paints the surface hover colour');
    await assertIdle(hover, 'underline hover');
    await assertHiddenInForcedColors(hover, 'forced colors hide the underline hover layer');
    await assertSkipsItem(hover, 1, 2, 'disabled tab');
    await assertEntersInPlace(hover, 1, 0, 'underline hover entering the group');
    await assertReentersFromFade(hover, 0, 1, 'underline hover re-entering during its fade');
    await page.mouse.move(0, 0);
    await faded(hover);
    await assertFollowsDirection(hover, 0, 'underline hover');
    await assertParksWithoutFade(hover, setStateDuration, 'underline hover');
    await setStateDuration('160ms');
    await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
    await page.waitForFunction(() => document.querySelector('#primary-tabs .muxui-tabs__hover')?.hasAttribute('data-muxui-hover-reduced'));
    assertJumped(await travel(hover, 0, 1), 'reduced underline hover');
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.getElementById('root').removeAttribute('data-muxui-motion'));
    await page.waitForFunction(() => !document.querySelector('#primary-tabs .muxui-tabs__hover')?.hasAttribute('data-muxui-hover-reduced'));
    await setStateDuration();

    await page.evaluate(() => { document.documentElement.style.setProperty('--muxui-semantic-motion-state-duration', '800ms'); document.documentElement.style.setProperty('--muxui-semantic-motion-state-transition-duration', '800ms'); });
    await page.evaluate(() => window.__muxuiTabsSetSelected('long'));
    await page.waitForFunction(() => document.querySelector('#primary-tabs [role="tab"][aria-selected="true"]')?.textContent?.trim() === 'A considerably longer label');
    assert.equal(await page.locator('#tabs-changes').textContent(), '0', 'controlled state changes do not require an animation callback');
    await page.waitForFunction((beforeWidth) => {
      const root = document.querySelector('#primary-tabs');
      const indicator = root?.querySelector('.muxui-tabs__motion-underline');
      const label = root?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      if (!indicator || !label) return false;
      const currentWidth = indicator.getBoundingClientRect().width;
      const targetWidth = label.getBoundingClientRect().width;
      return indicator.getAnimations().length > 0
        || (Math.abs(currentWidth - beforeWidth) > 0.5 && Math.abs(currentWidth - targetWidth) > 0.5);
    }, initial.indicator.width);
    const inFlight = await readIndicator(page, '#primary-tabs');
    assert.equal(inFlight.selectedLabel, 'A considerably longer label', 'ARIA selection updates before the indicator settles');
    assert.ok(inFlight.indicator.width > initial.indicator.width && inFlight.indicator.width < inFlight.label.width, 'label movement is observed in flight');
    await page.waitForFunction(() => {
      const root = document.querySelector('#primary-tabs');
      const indicator = root?.querySelector('.muxui-tabs__motion-underline');
      const label = root?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      return Boolean(indicator && label && Math.abs(indicator.getBoundingClientRect().width - label.getBoundingClientRect().width) < 1);
    });
    const settledLong = await readIndicator(page, '#primary-tabs');
    assert.ok(settledLong.label && settledLong.indicator);
    assert.ok(Math.abs(settledLong.indicator.width - settledLong.label.width) < 1);
    assert.equal(await page.locator('#primary-tabs .muxui-tabs__panel:not([data-muxui-hidden])').textContent(), 'Long panel');

    const verticalBefore = await readIndicator(page, '#vertical-tabs');
    assert.equal(verticalBefore.listDirection, 'rtl');
    assert.ok(verticalBefore.label && verticalBefore.indicator && verticalBefore.list);
    assert.ok(Math.abs(verticalBefore.indicator.height - verticalBefore.label.height) < 1, 'vertical indicator follows label height');
    assert.ok(Math.abs(verticalBefore.indicator.left - verticalBefore.list.left) < 1, 'RTL vertical indicator follows the logical inline-end rail');
    await page.evaluate(() => window.__muxuiTabsSetVerticalSelected('long'));
    await page.waitForFunction(() => document.querySelector('#vertical-tabs [role="tab"][aria-selected="true"]')?.textContent?.trim() === 'A considerably longer label');
    await page.waitForFunction((beforeTop) => {
      const root = document.querySelector('#vertical-tabs');
      const indicator = root?.querySelector('.muxui-tabs__motion-underline');
      const label = root?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      if (!indicator || !label) return false;
      const currentTop = indicator.getBoundingClientRect().top;
      const targetTop = label.getBoundingClientRect().top;
      return indicator.getAnimations().length > 0
        || (Math.abs(currentTop - beforeTop) > 0.5 && Math.abs(currentTop - targetTop) > 0.5);
    }, verticalBefore.indicator.top);
    await page.waitForFunction(() => {
      const root = document.querySelector('#vertical-tabs');
      const indicator = root?.querySelector('.muxui-tabs__motion-underline');
      const label = root?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      return Boolean(indicator && label && Math.abs(indicator.getBoundingClientRect().top - label.getBoundingClientRect().top) < 1);
    });
    const verticalAfter = await readIndicator(page, '#vertical-tabs');
    assert.ok(verticalAfter.indicator && verticalAfter.label && verticalAfter.list);
    assert.ok(Math.abs(verticalAfter.indicator.height - verticalAfter.label.height) < 1);
    assert.ok(Math.abs(verticalAfter.indicator.left - verticalAfter.list.left) < 1);
    assert.equal(await page.locator('#primary-tabs [role="tab"][aria-selected="true"]').textContent(), 'A considerably longer label', 'tab instances remain isolated');

    await page.locator('#primary-tabs [role="tab"][aria-selected="true"]').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#primary-tabs [role="tab"][aria-selected="true"]').textContent(), 'A', 'automatic keyboard activation preserves RAC behavior');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#primary-tabs [role="tab"][aria-selected="true"]').textContent(), 'A considerably longer label');

    const beforeReduced = await readIndicator(page, '#primary-tabs');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--muxui-semantic-motion-state-duration', '1200ms');
      document.documentElement.style.setProperty('--muxui-semantic-motion-state-transition-duration', '1200ms');
      window.__muxuiTabsSetSelected('short');
    });
    await page.waitForFunction((beforeWidth) => {
      const root = document.querySelector('#primary-tabs');
      const indicator = root?.querySelector('.muxui-tabs__motion-underline');
      const label = root?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      if (!indicator || !label) return false;
      const currentWidth = indicator.getBoundingClientRect().width;
      const targetWidth = label.getBoundingClientRect().width;
      return Math.abs(currentWidth - beforeWidth) > 0.5 && Math.abs(currentWidth - targetWidth) > 0.5;
    }, beforeReduced.indicator.width);
    const reducedStarted = Date.now();
    await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
    await page.waitForFunction(() => {
      const tabs = document.querySelector('#primary-tabs');
      const root = tabs?.querySelector('.muxui-tabs__motion');
      const indicator = tabs?.querySelector('.muxui-tabs__motion-underline');
      const label = tabs?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      return root?.hasAttribute('data-muxui-tabs-reduced') && indicator && label
        && Math.abs(indicator.getBoundingClientRect().left - label.getBoundingClientRect().left) < 1
        && Math.abs(indicator.getBoundingClientRect().width - label.getBoundingClientRect().width) < 1;
    }, undefined, { timeout: 1000 });
    assert.ok(Date.now() - reducedStarted < 300, 'explicit reduced mode settles the active indicator immediately');
    const reduced = await readIndicator(page, '#primary-tabs');
    assert.ok(reduced.label && reduced.indicator);
    assert.ok(Math.abs(reduced.indicator.left - reduced.label.left) < 1);
    await page.evaluate(() => {
      document.getElementById('root').removeAttribute('data-muxui-motion');
      document.documentElement.style.setProperty('--muxui-semantic-motion-state-duration', '1200ms');
      document.documentElement.style.setProperty('--muxui-semantic-motion-state-transition-duration', '1200ms');
      window.__muxuiTabsSetSelected('long');
    });
    await page.waitForFunction(() => document.querySelector('#primary-tabs [role="tab"][aria-selected="true"]')?.textContent?.trim() === 'A considerably longer label');
    const systemBefore = await readIndicator(page, '#primary-tabs');
    await page.waitForFunction((beforeWidth) => {
      const root = document.querySelector('#primary-tabs');
      const indicator = root?.querySelector('.muxui-tabs__motion-underline');
      const label = root?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      if (!indicator || !label) return false;
      const currentWidth = indicator.getBoundingClientRect().width;
      const targetWidth = label.getBoundingClientRect().width;
      return Math.abs(currentWidth - beforeWidth) > 0.5 && Math.abs(currentWidth - targetWidth) > 0.5;
    }, systemBefore.indicator.width);
    const systemReducedStarted = Date.now();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => {
      const tabs = document.querySelector('#primary-tabs');
      const root = tabs?.querySelector('.muxui-tabs__motion');
      const indicator = tabs?.querySelector('.muxui-tabs__motion-underline');
      const label = tabs?.querySelector('[role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      return root?.hasAttribute('data-muxui-tabs-reduced') && indicator && label
        && Math.abs(indicator.getBoundingClientRect().left - label.getBoundingClientRect().left) < 1
        && Math.abs(indicator.getBoundingClientRect().width - label.getBoundingClientRect().width) < 1;
    }, undefined, { timeout: 1000 });
    assert.ok(Date.now() - systemReducedStarted < 300, 'system reduced mode settles the active indicator immediately');
    await page.waitForFunction(() => document.querySelector('#primary-tabs .muxui-tabs__hover')?.hasAttribute('data-muxui-hover-reduced'));
    assertJumped(await travel(hover, 0, 1), 'system reduced underline hover');
    // A tab's colour and fill, and the hover layer's fade, change at once too.
    assert.deepEqual(await page.evaluate(() => ['[role="tab"]', '.muxui-tabs__hover'].map((selector) => getComputedStyle(document.querySelector(`#primary-tabs ${selector}`)).transitionDuration.split(', ').every((duration) => duration === '0s'))), [true, true], 'system reduced: no transition on a tab or the hover layer');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !document.querySelector('#primary-tabs .muxui-tabs__hover')?.hasAttribute('data-muxui-hover-reduced'));

    // A controlled value that matches no tab selects none: the indicator hides and the motion stays ready, so the hover
    // layer keeps following the pointer; a matching value brings the indicator back on its tab's label.
    await page.evaluate(() => window.__muxuiTabsSetSelected('missing'));
    await page.waitForFunction(() => !document.querySelector('#primary-tabs [role="tab"][aria-selected="true"]')
      && getComputedStyle(document.querySelector('#primary-tabs .muxui-tabs__motion-underline')).opacity === '0');
    assert.equal(await page.locator('#primary-tabs .muxui-tabs__motion').getAttribute('data-muxui-tabs-ready'), '', 'nothing selected: the motion stays ready');
    assertTravelled(await travel(hover, 0, 1), 'underline hover with nothing selected');
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.__muxuiTabsSetSelected('short'));
    await page.waitForFunction(() => {
      const indicator = document.querySelector('#primary-tabs .muxui-tabs__motion-underline');
      const label = document.querySelector('#primary-tabs [role="tab"][aria-selected="true"] .muxui-tabs__tab-label');
      if (!label || getComputedStyle(indicator).opacity !== '1') return false;
      const [a, b] = [indicator.getBoundingClientRect(), label.getBoundingClientRect()];
      return Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1;
    });

    // A narrow list a page lets wrap: the underline marks the selected tab's own line, the first, not the list's last.
    await page.evaluate(() => {
      const tabs = document.getElementById('primary-tabs');
      tabs.style.inlineSize = '200px';
      tabs.querySelector('.muxui-tabs__list').style.flexWrap = 'wrap';
    });
    await page.waitForFunction(() => {
      const tabs = document.getElementById('primary-tabs');
      const tops = new Set([...tabs.querySelectorAll('[role="tab"]')].map((tab) => Math.round(tab.getBoundingClientRect().top)));
      const selected = tabs.querySelector('[role="tab"][aria-selected="true"]').getBoundingClientRect();
      const mark = tabs.querySelector('.muxui-tabs__motion-underline').getBoundingClientRect();
      const list = tabs.querySelector('[role="tablist"]').getBoundingClientRect();
      return tops.size > 1 && Math.round(selected.top) === Math.min(...tops)
        && Math.abs(mark.top - selected.bottom) < 1 && mark.bottom < list.bottom - 8;
    }, undefined, { timeout: 3000 });
    await page.evaluate(() => {
      const tabs = document.getElementById('primary-tabs');
      tabs.style.removeProperty('inline-size');
      tabs.querySelector('.muxui-tabs__list').style.removeProperty('flex-wrap');
    });

    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--muxui-semantic-motion-state-duration');
      document.documentElement.style.removeProperty('--muxui-semantic-motion-state-transition-duration');
      window.__muxuiTabsUnmount();
    });
    await page.locator('#tabs-unmounted').waitFor({ state: 'attached' });
    assert.equal(await page.locator('.muxui-tabs__motion-underline, .muxui-tabs__hover').count(), 0, 'unmount removes per-instance indicator and hover nodes');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

/** The selected tab's mark: the measured indicator once the motion is ready, else the CSS stand-in; runs in the page. */
function readSelectedMark(selector) {
  const root = document.querySelector(selector);
  const motion = root.querySelector('.muxui-tabs__motion');
  const tab = root.querySelector('[role="tab"][aria-selected="true"]');
  // Where the selected label's text is drawn, which the stand-in's layout must not move.
  const range = document.createRange();
  range.selectNodeContents(tab.querySelector('.muxui-tabs__tab-label'));
  const { left: textLeft, top: textTop } = range.getBoundingClientRect();
  const text = { left: Math.round(textLeft * 10) / 10, top: Math.round(textTop * 10) / 10 };
  const paint = (style, box) => ({ text, box: Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Math.round(value * 10) / 10])), color: style.backgroundColor, radius: style.borderTopLeftRadius });
  // Each place the stand-in can be drawn, and whether it is drawn there.
  const standIns = [tab.querySelector('.muxui-tabs__tab-label'), tab].map((host) => ({ host, style: getComputedStyle(host, '::after') }))
    .filter(({ style }) => style.content !== 'none' && style.content !== 'normal');
  if (motion.hasAttribute('data-muxui-tabs-ready')) {
    const indicator = root.querySelector('.muxui-tabs__motion-underline');
    const { left, top, width, height } = indicator.getBoundingClientRect();
    return { ready: true, standIns: standIns.length, opacity: getComputedStyle(indicator).opacity, ...paint(getComputedStyle(indicator), { left, top, width, height }) };
  }
  if (standIns.length !== 1) return { ready: false, standIns: standIns.length };
  const [{ host, style }] = standIns;
  const base = host.getBoundingClientRect();
  return { ready: false, standIns: 1, opacity: style.opacity, ...paint(style, { left: base.left + parseFloat(style.left), top: base.top + parseFloat(style.top), width: parseFloat(style.width), height: parseFloat(style.height) }) };
}

test('an underline Tabs marks its selected tab in server markup, where the measured indicator then lands', { timeout: 90_000 }, async () => {
  const { url, close } = await startServer({ entries: ['src/collections.mjs'], pages: { '/tabs-motion.html': documentHtml } });
  let browser;
  try {
    browser = await launchBrowser();
    const open = async (hydrate, forcedColors) => {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      await page.emulateMedia({ forcedColors });
      // Without its entry module the page stays the server markup, as a reader meets it before hydration or with scripts off.
      if (!hydrate) await page.route('**/tabs-motion-browser-entry.mjs', (route) => route.abort());
      await page.goto(`${url}/tabs-motion.html`, { waitUntil: 'load' });
      if (hydrate) await page.waitForFunction(() => [...document.querySelectorAll('.muxui-tabs__motion')].every((motion) => motion.hasAttribute('data-muxui-tabs-ready')));
      await awaitFontsAndFrames(page);
      return page;
    };
    for (const forcedColors of ['none', 'active']) {
      const server = await open(false, forcedColors);
      const hydrated = await open(true, forcedColors);
      // Forced colours repaint an author background as Canvas, which would cut the mark out of the rail; it is Highlight instead.
      const highlight = forcedColors === 'active' ? await server.evaluate(() => {
        const probe = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'forced-color-adjust: none; background-color: Highlight' }));
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      }) : undefined;
      // #unequal-tabs selects a plain tab beside a taller one, so its label sits above the row's bottom edge.
      for (const selector of ['#primary-tabs', '#vertical-tabs', '#unequal-tabs']) {
        const label = `${selector} (forced colours ${forcedColors})`;
        const before = await server.evaluate(readSelectedMark, selector);
        const after = await hydrated.evaluate(readSelectedMark, selector);
        assert.equal(before.ready, false, `${label} has no motion before hydration`);
        assert.equal(before.standIns, 1, `${label} draws one selected mark before hydration`);
        assert.equal(after.standIns, 0, `${label} drops the stand-in once the indicator is ready`);
        assert.deepEqual([before.opacity, after.opacity], ['1', '1'], `${label} shows both marks`);
        assert.deepEqual({ box: before.box, color: before.color, radius: before.radius }, { box: after.box, color: after.color, radius: after.radius }, `${label} indicator lands exactly on the server mark`);
        assert.deepEqual(before.text, after.text, `${label} label text stays where it was drawn`);
        if (highlight) assert.equal(after.color, highlight, `${label} draws both marks in Highlight`);
      }
      await Promise.all([server.close(), hydrated.close()]);
    }
  } finally {
    await browser?.close();
    await close();
  }
});

const LABEL_ENTRY = '/test/fixtures/tabs-underline-label-browser-entry.mjs';

function labelHtml(entry) {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(TabsUnderlineLabelFixture)));
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: '<link rel="stylesheet" href="/generated/styles.css">', bodyAttributes: 'style="margin: 32px; background: var(--muxui-semantic-surface-canvas);"', body, entry });
}

test('an underline Tabs draws its selected label and indicator in one colour, before and after hydration, and the filled variants keep theirs', { timeout: 120_000 }, async () => {
  const { url, close } = await startServer({ entries: [LABEL_ENTRY.slice(1)], pages: { '/static.html': () => labelHtml(), '/hydrated.html': () => labelHtml(LABEL_ENTRY) } });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
    const problems = [];
    // The static page is the server markup alone, as a reader meets it before hydration or with scripts off.
    for (const mode of ['static', 'hydrated']) {
      await page.goto(`${url}/${mode}.html`, { waitUntil: 'load' });
      if (mode === 'hydrated') await page.waitForFunction((count) => document.documentElement.dataset.tabsHydrated === 'true' && document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, LABEL_TABS.length);
      await awaitFontsAndFrames(page);
      // React Aria's server markup takes every tab out of the tab order, so keyboard focus reaches a tab only once hydrated.
      const states = mode === 'static' ? ['rest', 'hover', 'pressed'] : ['rest', 'hover', 'pressed', 'focus-visible'];
      problems.push(...await underlineLabelProblems(page, ['#underline', '#underline-vertical'], mode, { states }));
      // Before hydration a filled variant's selected tab paints its own fill and label; after, the moving shape's
      // foreground layer paints the selected label over the tab's own, which stays the default content colour.
      const filledLabel = mode === 'static' ? '--muxui-component-tabs-selected-foreground' : '--muxui-semantic-content-default';
      for (const scheme of ['light', 'dark']) {
        await page.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        const at = `${mode} in the ${scheme} scheme`;
        const disabled = await readSelectedLabel(page, '#underline-disabled');
        if (String(disabled.label) !== String(disabled.named[UNDERLINE_SELECTED]) || disabled.opacity !== '0.45') {
          problems.push(`${at}: the disabled selected label is rgb(${disabled.label}) at opacity ${disabled.opacity}, not ${UNDERLINE_SELECTED} faded once to 0.45`);
        }
        for (const variant of ['pill', 'segment']) {
          const fillName = '--muxui-component-tabs-selected-background';
          const { label, indicator, named } = await readSelectedLabel(page, `#${variant}`, [filledLabel, fillName]);
          if (String(label) !== String(named[filledLabel])) problems.push(`${at}: the ${variant} selected label rgb(${label}) is not ${filledLabel} rgb(${named[filledLabel]})`);
          // Once hydrated the moving shape is the selected fill; before, the tab paints that fill itself and has no shape.
          if (mode === 'hydrated' && String(indicator) !== String(named[fillName])) problems.push(`${at}: the ${variant} shape rgb(${indicator}) is not ${fillName} rgb(${named[fillName]})`);
        }
      }
      await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'light'));
    }
    assert.deepEqual(problems, []);
  } finally {
    await browser?.close();
    await close();
  }
});
