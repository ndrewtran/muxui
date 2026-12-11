import assert from 'node:assert/strict';
import test from 'node:test';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { awaitFontsAndFrames, launchBrowser, startServer } from './harness.mjs';
import { disclosurePanel, readDisclosureLayout, readMetrics, serverOptions, toastSelector, waitForDisclosureClosed, waitForDisclosureIntermediate, waitForDisclosureOpen, waitForEntry, waitForSettledVisual } from './interaction-motion-probes.mjs';

// A Toast's origin reduction and a Disclosure's late growth settle without flashes, and a Disclosure's soft reveal
// keeps its initial paint, focus, resizing and reduced semantics.

test('Toast origin reduction and late disclosure growth settle without flashes', { timeout: 120_000 }, async () => {
  const { url, close } = await startServer(serverOptions);
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(8000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.text().includes('Failed to load resource')) errors.push(message.text());
    });

    await page.goto(`${url}/interaction-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.muxuiInteractionMotionHydrated === 'true');
    await page.waitForFunction(() => typeof window.__interactionToastAdd === 'function');
    await awaitFontsAndFrames(page);
    await page.evaluate(() => {
      const root = document.documentElement;
      root.style.setProperty('--muxui-semantic-motion-content-resize-duration', '900ms');
      root.style.setProperty('--muxui-semantic-motion-reveal-duration', '900ms');
      root.style.setProperty('--muxui-semantic-motion-reveal-transition-duration', '900ms');
      root.style.setProperty('--muxui-semantic-motion-exit-duration', '900ms');
      root.style.setProperty('--muxui-semantic-motion-dismiss-transition-duration', '900ms');
      root.style.setProperty('--muxui-semantic-motion-interaction-duration', '900ms');
      root.style.setProperty('--muxui-semantic-motion-interaction-transition-duration', '900ms');
      document.getElementById('root').setAttribute('data-muxui-motion', 'reduced');
      window.__interactionToastAdd('toast-mount-reduced', 5000);
    });

    const mountToastSelector = toastSelector('toast-mount-reduced');
    const mountToast = page.locator(mountToastSelector);
    await mountToast.waitFor();
    await page.waitForFunction((selector) => {
      const node = document.querySelector(selector);
      if (!node) return false;
      const style = getComputedStyle(node);
      return node.hasAttribute('data-muxui-motion-reduced')
        && Number(style.opacity) >= 0.999
        && /^(?:none|0px(?: 0px)?)$/u.test(style.translate)
        && /^(?:none|matrix\(1, 0, 0, 1, 0, 0\))$/u.test(style.transform);
    }, mountToastSelector, { timeout: 1000 });
    const mountCloseStarted = Date.now();
    await page.evaluate(() => window.__interactionToastRemove('toast-mount-reduced'));
    await mountToast.waitFor({ state: 'detached', timeout: 1000 });
    assert.ok(Date.now() - mountCloseStarted < 500, 'reduced Toast mounted under #root closes immediately');
    await page.waitForFunction(() => window.__interactionToastDismisses?.['toast-mount-reduced'] === 1, undefined, { timeout: 1000 });
    // A second dismissal would arrive later; give it time before asserting there is none.
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.__interactionToastDismisses?.['toast-mount-reduced'] ?? 0), 1, 'reduced Toast mount dismisses once');
    await page.evaluate(() => document.getElementById('root').removeAttribute('data-muxui-motion'));

    await page.evaluate(() => window.__interactionToastAdd('toast-runtime-reduced', 5000));
    const runtimeToastSelector = toastSelector('toast-runtime-reduced');
    const runtimeToast = page.locator(runtimeToastSelector);
    await runtimeToast.waitFor();
    await waitForEntry(page, runtimeToastSelector);
    await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
    await page.waitForFunction((selector) => {
      const node = document.querySelector(selector);
      if (!node) return false;
      const style = getComputedStyle(node);
      return node.hasAttribute('data-muxui-motion-reduced')
        && Number(style.opacity) >= 0.999
        && /^(?:none|0px(?: 0px)?)$/u.test(style.translate)
        && /^(?:none|matrix\(1, 0, 0, 1, 0, 0\))$/u.test(style.transform);
    }, runtimeToastSelector, { timeout: 1000 });
    const runtimeCloseStarted = Date.now();
    await page.evaluate(() => window.__interactionToastRemove('toast-runtime-reduced'));
    await runtimeToast.waitFor({ state: 'detached', timeout: 1000 });
    assert.ok(Date.now() - runtimeCloseStarted < 500, 'runtime reduced Toast closes immediately');
    await page.waitForFunction(() => window.__interactionToastDismisses?.['toast-runtime-reduced'] === 1, undefined, { timeout: 1000 });
    // A second dismissal would arrive later; give it time before asserting there is none.
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.__interactionToastDismisses?.['toast-runtime-reduced'] ?? 0), 1, 'runtime reduced Toast dismisses once');
    await page.evaluate(() => document.getElementById('root').removeAttribute('data-muxui-motion'));

    const primaryTrigger = page.locator('[data-motion-id="primary-disclosure"] .muxui-disclosure__trigger');
    const primaryPanel = disclosurePanel('primary-disclosure');
    await primaryTrigger.click();
    await page.waitForFunction(() => document.querySelector('[data-motion-id="primary-disclosure"] .muxui-disclosure__trigger')?.getAttribute('aria-expanded') === 'true');
    await waitForDisclosureIntermediate(page, primaryPanel);
    // Grow in the same frame that records the late in-flight height.
    const growthRecording = await recordFrames(page, (selector, state) => {
      if (state.grown) return null;
      const node = document.querySelector(selector);
      const full = node?.firstElementChild?.scrollHeight ?? 0;
      const height = node?.getBoundingClientRect().height ?? 0;
      if (!(Boolean(node?.style.height) && full > 0 && height > full * 0.85 && height < full - 0.5)) return null;
      state.grown = true;
      window.__interactionGrowDisclosure();
      return { height, full };
    }, primaryPanel);
    await growthRecording.waitFor(({ state }) => state.grown, { timeout: 1500 });
    const [beforeGrowth] = await growthRecording.stop();
    assert.ok(beforeGrowth.height > 0 && beforeGrowth.height < beforeGrowth.full, 'late growth starts during the open spring');
    await page.waitForFunction((selector) => document.querySelector(selector)?.textContent.includes('Late content arrives') === true, primaryPanel, { timeout: 1000 });
    const growthSamples = await page.evaluate((selector) => new Promise((resolve) => {
      const node = document.querySelector(selector);
      const samples = [];
      const started = performance.now();
      const sample = () => {
        samples.push(node?.getBoundingClientRect().height ?? 0);
        if (performance.now() - started < 350) requestAnimationFrame(sample);
        else resolve(samples);
      };
      requestAnimationFrame(sample);
    }), primaryPanel);
    assert.ok(growthSamples.length > 2 && Math.min(...growthSamples) > 0.5, `late disclosure growth never flashes to zero: ${JSON.stringify(growthSamples)}`);
    await waitForDisclosureOpen(page, primaryPanel);
    const grown = await readMetrics(page, primaryPanel);
    const grownNaturalHeight = await page.locator(primaryPanel).evaluate((node) => node.firstElementChild.scrollHeight);
    assert.ok(grown.height >= grownNaturalHeight - 1, 'late disclosure growth settles at natural height');
    assert.equal(grown.styleHeight, '', 'late disclosure growth releases inline height');
    assert.equal(grown.styleOverflow, '', 'late disclosure growth releases clipping');
    assert.equal(grown.ariaHidden, null, 'grown disclosure remains visible to accessibility APIs');
    assert.equal(grown.inert, false, 'grown disclosure remains interactive');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

test('Disclosure soft reveal preserves initial paint, focus, resizing and reduced semantics', { timeout: 120_000 }, async () => {
  const { url, close } = await startServer(serverOptions);
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 960, height: 900 } });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${url}/interaction-motion.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.__interactionSetDisclosure === 'function');
    await awaitFontsAndFrames(page);

    const controlledPanel = disclosurePanel('controlled-disclosure');
    const controlledTrigger = page.locator('[data-motion-id="controlled-disclosure"] .muxui-disclosure__trigger');
    const contentSelector = `${controlledPanel} > .muxui-disclosure__motion-content`;
    const initial = await readMetrics(page, contentSelector);
    assert.equal(initial.opacity, 1, 'initial expanded content is fully readable after hydration');
    assert.equal(initial.transform, 'none', 'initial expanded content has no entrance transform');
    assert.equal((await readMetrics(page, controlledPanel)).styleHeight, '', 'initial expanded height stays intrinsic');

    await page.locator('#disclosure-content-action').focus();
    await page.evaluate(() => window.__interactionSetDisclosure(false));
    await waitForDisclosureIntermediate(page, controlledPanel);
    assert.equal(await controlledTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await controlledTrigger.evaluate((node) => node === document.activeElement), true, 'controlled collapse returns focus before content is hidden');
    const closing = await readMetrics(page, controlledPanel);
    assert.equal(closing.inert, true, 'collapsing content immediately leaves keyboard navigation');
    assert.equal(closing.ariaHidden, 'true', 'collapsing content immediately leaves the accessibility tree');
    const standaloneGeometry = await page.locator(controlledPanel).evaluate((node) => ({
      panel: node.getBoundingClientRect().height,
      host: node.parentElement.getBoundingClientRect().height,
    }));
    assert.ok(Math.abs(standaloneGeometry.host - standaloneGeometry.panel) < 1, `standalone gap collapses inside the measured panel: ${JSON.stringify(standaloneGeometry)}`);
    await waitForDisclosureClosed(page, controlledPanel);

    await controlledTrigger.press('Enter');
    await page.waitForFunction((selector) => {
      const content = document.querySelector(selector);
      const style = getComputedStyle(content);
      return Number(style.opacity) > 0.82 && Number(style.opacity) < 1 && style.transform !== 'none';
    }, contentSelector);
    await waitForDisclosureOpen(page, controlledPanel);
    await waitForSettledVisual(page, contentSelector);
    // A leftover inline transform would give the open content a stacking context.
    await page.waitForFunction((selector) => {
      const { style } = document.querySelector(selector);
      return style.opacity === '' && style.transform === '';
    }, contentSelector, { timeout: 5000 });
    assert.deepEqual(await page.locator(contentSelector).evaluate((node) => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve([node.style.opacity, node.style.transform])));
    })), ['', ''], 'settled content keeps no inline opacity or transform');
    await controlledTrigger.press('Space');
    await waitForDisclosureClosed(page, controlledPanel);

    const primaryPanel = disclosurePanel('primary-disclosure');
    await page.locator('[data-motion-id="primary-disclosure"] .muxui-disclosure__trigger').click();
    await waitForDisclosureOpen(page, primaryPanel);
    const beforeResize = (await readMetrics(page, primaryPanel)).height;
    await page.evaluate(() => window.__interactionGrowDisclosure());
    await waitForDisclosureIntermediate(page, primaryPanel);
    assert.ok((await readMetrics(page, primaryPanel)).height >= beforeResize - 1, 'settled content growth starts from its previous natural height');
    await waitForDisclosureOpen(page, primaryPanel);
    assert.ok((await readMetrics(page, primaryPanel)).height > beforeResize);
    await page.setViewportSize({ width: 390, height: 900 });
    const afterWidthChange = await readDisclosureLayout(page, primaryPanel, { stableFrames: 2 });
    assert.equal(afterWidthChange.styleOverflow, '', 'narrow content is unclipped after resizing');
    assert.equal(afterWidthChange.styleHeight, '', 'resized open content releases its animated height');
    assert.ok(afterWidthChange.panelHeight > beforeResize, 'copy reflows at narrow widths');

    await page.evaluate(() => {
      document.documentElement.dataset.muxuiColorScheme = 'dark';
      window.__interactionSetMultiple(true);
    });
    const first = page.locator('[data-motion-id="group-first"] .muxui-disclosure__trigger');
    const second = page.locator('[data-motion-id="group-second"] .muxui-disclosure__trigger');
    await first.click();
    await second.click();
    assert.equal(await first.getAttribute('aria-expanded'), 'true');
    assert.equal(await second.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.getByRole('button', { name: 'Disabled disclosure', exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Disabled grouped disclosure', exact: true }).isDisabled(), true);

    const firstPanel = disclosurePanel('group-first');
    const firstContent = `${firstPanel} > .muxui-disclosure__panel`;
    await page.addStyleTag({ content: '[data-motion-id="group-first"] .muxui-disclosure__panel { padding: 14px; }' });
    const allSidePadding = await readDisclosureLayout(page, firstPanel, { stableFrames: 2 });
    assert.equal(allSidePadding.hostPaddingTop, 0, 'the RAC region host owns no top padding');
    assert.equal(allSidePadding.hostPaddingBottom, 0, 'the RAC region host owns no bottom padding');
    assert.equal(allSidePadding.contentPaddingTop, 14, 'all-side user padding stays on measured content');
    assert.equal(allSidePadding.contentPaddingBottom, 14, 'all-side user padding stays on measured content');
    assert.ok(Math.abs(allSidePadding.panelHeight - allSidePadding.contentHeight) < 1, 'expanded panel height includes content padding');

    const asymmetricPadding = await readDisclosureLayout(page, firstPanel, {
      padding: '9px 14px 23px',
      stableFrames: 2,
    });
    assert.equal(asymmetricPadding.contentPaddingTop, 9, 'asymmetric top padding is retained');
    assert.equal(asymmetricPadding.contentPaddingBottom, 23, 'asymmetric bottom padding is retained');
    assert.ok(Math.abs(asymmetricPadding.panelHeight - asymmetricPadding.contentHeight) < 1, 'open retarget settles at the padded content height');

    await first.click();
    await waitForDisclosureIntermediate(page, firstPanel);
    const closingLayout = await readDisclosureLayout(page, firstPanel);
    assert.ok(Math.abs(closingLayout.hostHeight - closingLayout.panelHeight) < 1, 'group spacing collapses with the panel instead of snapping away at the end');
    await waitForDisclosureClosed(page, firstPanel);
    const closedLayout = await readDisclosureLayout(page, firstPanel);
    assert.ok(closedLayout.hostHeight <= 0.5, `closed group host has no residual padding: ${JSON.stringify(closedLayout)}`);
    assert.equal(closedLayout.hostPaddingTop, 0, 'closed group host has no top padding');
    assert.equal(closedLayout.hostPaddingBottom, 0, 'closed group host has no bottom padding');

    await page.locator(firstContent).evaluate((node) => { node.style.padding = '0.5em 1em 1.25em'; });
    await first.click();
    await waitForDisclosureIntermediate(page, firstPanel);
    const openingBeforePaddingChange = await readDisclosureLayout(page, firstPanel);
    assert.ok(openingBeforePaddingChange.panelHeight > 0.5, 'relative padding opening starts above zero');
    const relativePadding = await readDisclosureLayout(page, firstPanel, {
      padding: '0.75em 1em 1.5em',
      stableFrames: 2,
    });
    assert.ok(relativePadding.minimumSampledPanelHeight > 0.5, 'opening padding retarget never collapses to zero');
    assert.ok(relativePadding.minimumSampledPanelHeight >= openingBeforePaddingChange.panelHeight - 2, 'opening padding retarget preserves its current height');
    assert.ok(relativePadding.contentPaddingBottom > relativePadding.contentPaddingTop, 'font-relative padding keeps its unequal block sizes');

    await first.click();
    await waitForDisclosureIntermediate(page, firstPanel);
    await page.evaluate(() => document.getElementById('root').setAttribute('data-muxui-motion', 'reduced'));
    await waitForDisclosureClosed(page, firstPanel);
    await first.click();
    await waitForDisclosureOpen(page, firstPanel);
    const reducedContent = await readMetrics(page, `${firstPanel} > .muxui-disclosure__motion-content`);
    assert.equal(reducedContent.opacity, 1);
    assert.equal(reducedContent.transform, 'none');
    assert.equal(await first.locator('.muxui-disclosure__trigger-icon').evaluate((node) => node.style.transform), 'rotate(180deg)', 'reduced chevron immediately matches expansion');

    await page.evaluate(() => document.getElementById('root').removeAttribute('data-muxui-motion'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await first.click();
    await waitForDisclosureClosed(page, firstPanel);
    assert.equal((await readMetrics(page, `${firstPanel} > .muxui-disclosure__motion-content`)).opacity, 0);
    await first.click();
    await waitForDisclosureOpen(page, firstPanel);
    assert.equal((await readMetrics(page, `${firstPanel} > .muxui-disclosure__motion-content`)).transform, 'none');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await close();
  }
});
