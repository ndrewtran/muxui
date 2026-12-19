import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines } from './harness.mjs';
import { composite, contrast, focusRingColors, focusedRing, openHydrated, parseColor, withTabNavPage } from './tab-nav-support.mjs';
import { underlineLabelProblems } from './underline-label-probes.mjs';

/** Hovers each rail's current link in light and dark, and reads the fill and text it paints: its own fill before hydration, its wash over the moving shape after. */
async function hoveredCurrentFills(page) {
  const fills = {};
  for (const scheme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
    for (const id of ['segment', 'pill', 'overflow']) {
      const link = page.locator(`#${id} .muxui-tab-nav__link[aria-current="page"]`);
      await link.hover();
      await page.waitForFunction((selector) => document.querySelector(selector).matches(':hover'), `#${id} .muxui-tab-nav__link[aria-current="page"]`);
      fills[`${scheme} ${id}`] = await link.evaluate((node) => {
        const ready = node.closest('.muxui-tabs__motion').hasAttribute('data-muxui-tabs-ready');
        const style = getComputedStyle(node);
        const shape = node.closest('.muxui-tabs__motion').querySelector('.muxui-tabs__motion-underline');
        return { ready, transition: style.transitionDuration, background: style.backgroundColor, color: style.color, shape: ready ? getComputedStyle(shape).backgroundColor : null };
      });
    }
    await page.mouse.move(0, 0);
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'light'));
  return fills;
}

// TabNav's markup, first paint, focus and routing; its motion is in tab-nav-motion.test.mjs.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

/** Tabs from the top of the page through five stops (underline's three links, then segment's first two), reading each ring. */
async function ringsAlongTabOrder(page, engine) {
  // WebKit reaches links with Alt+Tab.
  const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
  const colors = await focusRingColors(page);
  await page.evaluate(() => document.activeElement?.blur());
  const rings = [];
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press(tab);
    rings.push(await focusedRing(page));
  }
  return { colors, rings };
}

/**
 * The ring each stop must draw, Tabs' ring for its state and variant: the current link an accent outline outside its
 * box, another underline link the scheme's double ring, another rail link an accent outline inside its box.
 */
function assertRings({ colors: { ring, outer }, rings }, message) {
  assert.deepEqual(rings.map(({ name }) => name), ['underline Open', 'underline Assigned to me', 'underline Closed', 'segment Open', 'segment Assigned to me'], `${message}: Tab moves link to link`);
  for (const index of [0, 3]) assert.equal(rings[index].outline, `solid 2px ${ring} 2px`, `${message}: ${rings[index].name} draws the selected ring`);
  for (const index of [1, 2]) {
    assert.equal(rings[index].outline, null, `${message}: ${rings[index].name} draws no outline`);
    assert.ok(rings[index].shadow.endsWith(`${outer} 0px 0px 0px 4px`), `${message}: ${rings[index].name} draws the scheme's double ring (${rings[index].shadow})`);
  }
  assert.equal(rings[4].outline, `solid 2px ${ring} -2px`, `${message}: ${rings[4].name} draws the rail's ring`);
}

for (const engine of browserEngines()) {
  test(`TabNav is a nav of links with Tabs' first paint, focus rings and routing in ${engine}`, { timeout: 120_000 }, () => withTabNavPage(engine, async ({ page, url }) => {
    // Static first paint: server markup with no script draws the current link as the selected tab.
    await page.goto(`${url}/static.html`, { waitUntil: 'load' });
    await awaitFontsAndFrames(page);
    const still = await page.evaluate(() => {
      const paint = (id) => [...document.querySelectorAll(`#${id} .muxui-tab-nav__link`)].map((link) => {
        const label = getComputedStyle(link.querySelector('.muxui-tabs__tab-label'), '::after');
        const own = getComputedStyle(link, '::after');
        return { current: link.getAttribute('aria-current') === 'page', background: getComputedStyle(link).backgroundColor, labelMark: label.content !== 'none' ? label.backgroundColor : null, ownMark: own.content !== 'none' ? own.backgroundColor : null };
      });
      return { ready: document.querySelectorAll('[data-muxui-tabs-ready]').length, segment: paint('segment'), pill: paint('pill'), overflow: paint('overflow'), underline: paint('underline'), vertical: paint('underline-vertical') };
    });
    assert.equal(still.ready, 0, 'no motion runs without the script');
    for (const variant of ['segment', 'pill', 'overflow']) {
      const fills = still[variant].map(({ current, background }) => [current, background !== 'rgba(0, 0, 0, 0)']);
      assert.deepEqual(fills.filter(([current, filled]) => current !== filled), [], `${variant}: only the current link has the selected fill`);
      assert.equal(fills.filter(([current]) => current).length, 1, `${variant}: one link is current`);
    }
    assert.ok(still.underline[0].labelMark && still.underline[0].labelMark !== 'rgba(0, 0, 0, 0)', 'underline: the current label carries the mark');
    assert.equal(still.underline[1].labelMark, null, 'underline: another label carries none');
    assert.ok(still.vertical[0].ownMark && still.vertical[0].ownMark !== 'rgba(0, 0, 0, 0)', 'vertical underline: the current link carries the mark on its end edge');
    // Without scripts, keyboard focus on the current link draws the same ring as once hydrated.
    const staticRings = await ringsAlongTabOrder(page, engine);
    assertRings(staticRings, 'static');
    // Hovered without scripts, the current rail link keeps a selected fill: the one its hover wash makes over the shape once hydrated.
    // Read under reduced motion, so each fill is read settled rather than mid-transition.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const staticFills = await hoveredCurrentFills(page);
    // The current underline link's label and indicator are the underline selected colour at rest, hovered, pressed and
    // keyboard-focused, as a Tabs tab's are. Read after the rings, whose Tab order starts from the top of the page.
    const tabKey = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
    const labelProblems = await underlineLabelProblems(page, ['#underline', '#underline-vertical'], 'static', { tabKey });

    await openHydrated(page, url);
    // Reduced motion: a link's colour and fill, and the hover layer's fade, change at once.
    assert.deepEqual(await page.evaluate(() => ['.muxui-tab-nav__link', '.muxui-tabs__hover'].map((selector) => getComputedStyle(document.querySelector(`#segment ${selector}`)).transitionDuration.split(', ').every((duration) => duration === '0s'))), [true, true], 'reduced motion: no transition on a link or the hover layer');
    const hydratedFills = await hoveredCurrentFills(page);
    for (const [key, hydrated] of Object.entries(hydratedFills)) {
      const still = staticFills[key];
      assert.equal(still.ready, false, `${key}: read before hydration`);
      const expected = composite(parseColor(hydrated.background), parseColor(hydrated.shape));
      const actual = parseColor(still.background);
      assert.ok(actual[3] === 1 && expected.every((channel, index) => Math.abs(channel - actual[index]) <= 1.5), `${key}: the static hovered fill ${still.background} is the hydrated one (${expected.map(Math.round)})`);
      assert.ok(contrast(parseColor(still.color), actual) >= 4.5, `${key}: the static hovered text keeps 4.5:1`);
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.ok(await page.evaluate(() => getComputedStyle(document.querySelector('#segment .muxui-tab-nav__link')).transitionDuration.split(', ').some((duration) => duration !== '0s')), 'with motion, a link transitions');
    await page.evaluate(() => { window.__kept = true; });

    // Semantics: a named landmark of links, each href through MuxProvider's useHref, one current, no tab roles.
    const nav = page.getByRole('navigation', { name: 'underline sections' });
    assert.equal(await nav.count(), 1);
    assert.deepEqual(await nav.getByRole('link').evaluateAll((links) => links.map((link) => [link.getAttribute('href'), link.getAttribute('aria-current')])), [['/app/underline/queue/open', 'page'], ['/app/underline/queue/assigned', null], ['/app/underline/queue/closed', null]]);
    assert.equal(await page.locator('[role="tab"], [role="tablist"], [role="tabpanel"]').count(), 0);

    // Tab moves link to link, each with its ring, the same rings as the static page; an arrow key moves nothing.
    const hydratedRings = await ringsAlongTabOrder(page, engine);
    assertRings(hydratedRings, 'hydrated');
    // The same outlines; a static segment link also carries the selected fill's elevation, which the moving shape draws once hydrated.
    const outlines = ({ rings }) => rings.map(({ name, outline }) => [name, outline]);
    assert.deepEqual(outlines(hydratedRings), outlines(staticRings), 'the static and hydrated rings are the same');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Assigned to me', 'arrow keys do not rove');
    labelProblems.push(...await underlineLabelProblems(page, ['#underline', '#underline-vertical'], 'hydrated', { tabKey }));
    assert.deepEqual(labelProblems, []);

    // Navigation: with MuxProvider's navigate, a click goes through the router with the item's own href, and the page stays.
    await page.locator('#underline .muxui-tab-nav__link').nth(2).click();
    await page.waitForFunction(() => document.querySelector('#underline [aria-current="page"]')?.textContent === 'Closed');
    assert.deepEqual(await page.evaluate(() => [window.__tabNavNavigations, location.pathname, window.__kept]), [['/underline/queue/closed'], '/tab-nav.html', true]);
    // Without a provider, a link is an ordinary link.
    await page.locator('#plain .muxui-tab-nav__link').nth(1).click();
    await page.waitForFunction(() => location.hash === '#plain-assigned');
    assert.deepEqual(await page.evaluate(() => window.__tabNavNavigations), ['/underline/queue/closed']);

    // Forced colours, where Chromium can emulate them: the current link stands apart, by its fill on a rail and by the
    // indicator under its label in underline, as a Tabs tab does.
    if (engine === 'chromium') {
      await page.emulateMedia({ forcedColors: 'active' });
      // The indicator may still be sliding to Closed after the click above, so this waits for it to settle.
      await page.waitForFunction(() => {
        const indicator = document.querySelector('#underline .muxui-tabs__motion-underline');
        const label = document.querySelector('#underline [aria-current="page"] .muxui-tabs__tab-label').getBoundingClientRect();
        const mark = indicator.getBoundingClientRect();
        return getComputedStyle(indicator).opacity === '1' && Math.abs(mark.left - label.left) < 1 && Math.abs(mark.width - label.width) < 1 && mark.height > 0;
      }, null, { timeout: 5000 });
      const forced = { segment: await page.evaluate(() => [...document.querySelectorAll('#segment .muxui-tab-nav__link')].map((link) => [link.getAttribute('aria-current') === 'page', getComputedStyle(link).backgroundColor])) };
      const current = forced.segment.find(([isCurrent]) => isCurrent)[1];
      assert.ok(forced.segment.filter(([isCurrent]) => !isCurrent).every(([, background]) => background !== current), 'segment: the current link\'s forced-colours fill differs from the others\'');
      await page.emulateMedia({ forcedColors: 'none' });
    }
  }));
}
