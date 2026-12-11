// ci-needs: docs-dist
// Browser proof that a theme applied in the docs' embedded Scale editor reaches the whole site. Run after `pnpm --filter @muxui/docs build`,
// or with MUXUI_DOCS_DIST set to a build.
//
// Most waits here have Playwright's own timeouts but page.evaluate has none, so each test has a deadline, and its timeout closes the site
// (openSite's `signal`) so that a page that stops answering ends the file.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { createScaleDocument, DEFAULT_SETTINGS } from '../../src/theme-contract.mjs';
import { deadline, stepWithin } from './deadlines.mjs';
import { openSite } from './docs-site.mjs';

async function waitForScale(page) {
  await page.locator('#theme-playground-title').waitFor();
  await deadline('loading the fonts', page.evaluate(() => document.fonts.ready), stepWithin);
}

// Docs examples hydrate lazily inside Suspense after their Astro island loads,
// so a visible trigger can still be inert server markup. Wait until React has
// hydrated the node: that is the signal. The idle callback after it is best
// effort, since a page under load can stop sending them: it falls back to a 1s
// timeout (as Starlight does), so the page may still be busy. The whole wait has
// a deadline, so a stalled page fails here by name.
async function waitForHydrated(locator) {
  await locator.waitFor();
  await deadline(`hydrating ${locator}`, locator.evaluate((node) => new Promise((resolveReady) => {
    const check = () => {
      if (Object.keys(node).some((key) => key.startsWith('__reactProps$'))) requestIdleCallback(() => resolveReady(), { timeout: 1000 });
      else requestAnimationFrame(check);
    };
    check();
  })), stepWithin);
  return locator;
}

async function screenshot(page, name) {
  const directory = process.env.MUXUI_DOCS_SCREENSHOT_DIR;
  if (!directory) return;
  await page.addStyleTag({ content: '*, *::before, *::after { animation-duration: 0s !important; animation-iteration-count: 1 !important; transition-duration: 0s !important; }' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(180);
  await page.screenshot({ path: join(directory, `${name}.png`) });
	await page.screenshot({ path: join(directory, `${name}-full.png`), fullPage: true });
}

async function resolveToken(page, property, token) {
	return page.evaluate(({ property: cssProperty, token: tokenName }) => {
		const probe = document.createElement('span');
		probe.style.setProperty(cssProperty, `var(${tokenName})`);
		document.body.append(probe);
		const value = getComputedStyle(probe).getPropertyValue(cssProperty);
		probe.remove();
		return value;
	}, { property, token });
}

async function inspectSearch(page, screenshotName) {
	await page.locator('button[data-open-modal]').first().click();
	const dialog = page.locator('site-search dialog[open]');
	await dialog.waitFor();
	const input = page.locator('#starlight__search .pagefind-ui__search-input');
	await input.waitFor();
	await input.fill('button');
	// Results render as loading placeholders until their fragments arrive.
	await page.waitForFunction(() => document.querySelector('#starlight__search .pagefind-ui__result-title:not(.pagefind-ui__loading)'));
	const values = await page.evaluate(() => {
		const root = document.documentElement;
		const resolve = (property, token) => {
			const probe = document.createElement('span');
			probe.style.setProperty(property, `var(${token})`);
			document.body.append(probe);
			const value = getComputedStyle(probe).getPropertyValue(property);
			probe.remove();
			return value;
		};
		const resultTitle = document.querySelector('#starlight__search .pagefind-ui__result-title');
		const resultExcerpt = document.querySelector('#starlight__search .pagefind-ui__result-excerpt');
		if (!resultTitle || !resultExcerpt) throw new Error('Missing Pagefind result content');
		const inputStyles = getComputedStyle(document.querySelector('#starlight__search .pagefind-ui__search-input'));
		const dialogStyles = getComputedStyle(document.querySelector('site-search dialog[open]'));
		const titleStyles = getComputedStyle(resultTitle);
		const excerptStyles = getComputedStyle(resultExcerpt);
		return {
			dialogBackground: dialogStyles.backgroundColor,
			dialogBorder: dialogStyles.borderTopColor,
			dialogRadius: dialogStyles.borderTopLeftRadius,
			dialogShadow: dialogStyles.boxShadow,
			backdropFilter: getComputedStyle(document.querySelector('site-search dialog[open]'), '::backdrop').backdropFilter,
			backdropBackground: getComputedStyle(document.querySelector('site-search dialog[open]'), '::backdrop').backgroundColor,
			inputBackground: inputStyles.backgroundColor,
			inputBorder: inputStyles.borderTopColor,
			inputColor: inputStyles.color,
			inputRadius: inputStyles.borderTopLeftRadius,
			inputFont: inputStyles.fontFamily,
			inputPlaceholder: getComputedStyle(document.querySelector('#starlight__search .pagefind-ui__search-input'), '::placeholder').color,
			resultTitleFont: titleStyles.fontFamily,
			resultTitleSize: titleStyles.fontSize,
			resultTitleRadius: titleStyles.borderTopLeftRadius,
			resultExcerptColor: excerptStyles.color,
			resultExcerptFont: excerptStyles.fontFamily,
			resultCount: document.querySelectorAll('#starlight__search .pagefind-ui__result').length,
			mux: {
				canvas: resolve('background-color', '--muxui-semantic-surface-canvas'),
				raised: resolve('background-color', '--muxui-semantic-surface-raised'),
				raisedOpaque: resolve('background-color', '--muxui-semantic-surface-raised-opaque'),
				background: resolve('background-color', '--muxui-semantic-surface-background'),
				border: resolve('border-color', '--muxui-semantic-border-default'),
				focusBorder: resolve('border-color', '--muxui-semantic-content-link'),
				controlRadius: resolve('border-radius', '--muxui-semantic-control-radius'),
				overlayRadius: resolve('border-radius', '--muxui-semantic-shape-overlay-radius'),
				titleSize: resolve('font-size', '--muxui-semantic-typography-title-s-font-size'),
				textColor: resolve('color', '--muxui-semantic-content-default'),
				strongColor: resolve('color', '--muxui-semantic-content-strong'),
				mutedColor: resolve('color', '--muxui-semantic-content-muted'),
				placeholderColor: resolve('color', '--muxui-semantic-content-default'),
				scrim: resolve('background-color', '--muxui-semantic-effect-scrim'),
			},
		};
	});
	if (screenshotName) await screenshot(page, screenshotName);
	await page.keyboard.press('Escape');
	await dialog.waitFor({ state: 'hidden' });
	return values;
}

test('docs Scale respects manual reduced motion when the draft cannot preview that mode', { timeout: 120_000 }, async (t) => {
  const { origin: url, browser, close } = await openSite('scale/index.html', t.signal);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'no-preference' });
  try {
    await context.addInitScript(() => localStorage.setItem('muxui-scale:mode-preferences:v1', JSON.stringify({ motion: 'reduced' })));
    const page = await context.newPage();
    await page.goto(`${url}/scale/`);
    await waitForScale(page);
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false);
    assert.equal(await page.locator('html').getAttribute('data-muxui-motion'), 'reduced');
    const restricted = createScaleDocument({ ...DEFAULT_SETTINGS, themeModes: { ...DEFAULT_SETTINGS.themeModes, motion: ['full'] } }, { slug: 'manual-reduced-motion' });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles({ name: 'manual-reduced-motion.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(restricted)) });
    await page.getByRole('status').filter({ hasText: 'preview unavailable' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Export theme', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.scale-app').getAttribute('data-muxui-motion'), null);
    assert.equal(await page.locator('[data-muxui-scale-theme], .preview-canvas').count(), 0);
    assert.deepEqual(await page.evaluate(() => JSON.parse(decodeURIComponent(location.hash.slice(1))).themeModes.motion), ['full']);
    for (const editor of ['Typography', 'Radius']) {
      await page.getByRole('button', { name: `${editor} editor`, exact: true }).click();
      assert.deepEqual(await page.evaluate(() => {
        const panel = document.querySelector('.inspector-panel:not([hidden])');
        const rail = document.querySelector('.scale-rail');
        return {
          inspectorAnimation: getComputedStyle(panel).animationName,
          inspectorAnimations: panel.getAnimations().length,
          markerTransition: getComputedStyle(rail, '::after').transitionDuration,
        };
      }), { inspectorAnimation: 'none', inspectorAnimations: 0, markerTransition: '0s' }, `${editor} respects the host's motion preference`);
    }
    assert.deepEqual(await page.locator('.scale-chrome').evaluateAll((nodes) => [...new Set(nodes.map((node) => node.dataset.muxuiMotion))]), ['reduced']);
    assert.equal(await page.locator('.scale-header').evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-semantic-motion-state-transition-duration').trim()), '0ms');
    assert.equal(await page.locator('.scale-header').evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-semantic-motion-modal-transition-duration').trim()), '0ms');
    await page.getByRole('button', { name: 'Apply to site', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Theme was not applied: Theme does not support requested modes: motion.' }).waitFor();
    assert.equal(await page.locator('#muxui-applied-theme').count(), 0);
    assert.deepEqual(await page.evaluate(() => JSON.parse(decodeURIComponent(location.hash.slice(1))).themeModes.motion), ['full']);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('combobox', { name: 'Motion preference', exact: true }).selectOption('full');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Export theme', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.scale-app').getAttribute('data-muxui-motion'), 'full');
    assert.equal(await page.locator('.scale-header').getAttribute('data-muxui-motion'), 'full');
    assert.notEqual(await page.locator('.scale-header').evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-semantic-motion-state-transition-duration').trim()), '0ms');
    const preview = page.getByRole('radio', { name: 'Preview', exact: true });
    if (await preview.isVisible()) await preview.click();
    assert.equal(await page.locator('.preview-canvas').getByRole('button', { name: 'Primary', exact: true }).isVisible(), true);
  } finally {
    await context.close();
    await close();
  }
});

test('docs Scale applies one validated theme across shell, islands and portals', { timeout: 300_000 }, async (t) => {
  const { origin: url, browser, close } = await openSite('scale/index.html', t.signal);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  // Starlight mounts Pagefind UI from a requestIdleCallback that Chromium may never run on a slow runner, so the search input never appears.
  // Use the setTimeout fallback Starlight takes when the API is missing.
  await page.addInitScript(() => { window.requestIdleCallback = (callback) => setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 0 }), 1); });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${url}/components/button/`);
    await page.locator('.mux-page-title h1').waitFor();
    assert.equal(await page.locator('.scale-app').count(), 0, 'ordinary docs pages do not mount the editor');
    assert.equal((await page.locator('script[src="/_muxui/theme-prepaint.js"]').count()), 1);
    const defaultHeading = await page.locator('.mux-page-title h1').evaluate((node) => {
      const styles = getComputedStyle(node);
      return { fontSize: styles.fontSize, fontWeight: styles.fontWeight, lineHeight: styles.lineHeight, fontFamily: styles.fontFamily };
    });

    await page.goto(`${url}/scale/`);
    await waitForScale(page);
    assert.equal(await page.locator('h1').count(), 1, 'embedded editor does not add a second page h1');
    assert.equal(await page.locator('main').count(), 1, 'embedded editor retains the docs main landmark');
    assert.equal(await page.locator('main main').count(), 0);
    // The Scale page moves its native table of contents into the right sidebar after the playground hydrates.
    assert.notEqual(await page.locator('.right-sidebar-container').evaluate((node) => getComputedStyle(node).display), 'none');
    assert.equal(await page.locator('[data-scale-toc-template]').count(), 0);
    const tocTargets = await page.locator('.right-sidebar-container starlight-toc a[href^="#"]:not([href="#_top"])').evaluateAll((links) => links.map((link) => link.getAttribute('href').slice(1)));
    assert.deepEqual(tocTargets, ['theme-playground-title']);
    for (const id of tocTargets) assert.equal(await page.locator(`[id="${id}"]`).count(), 1, `Scale TOC target #${id} resolves once`);
    assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Load', exact: true }).count(), 0);
    const defaultBrand = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim());
    const defaultShellBackground = await page.evaluate(() => getComputedStyle(document.querySelector('.header')).backgroundColor);
    assert.notEqual(defaultShellBackground, 'rgba(0, 0, 0, 0)');

    await page.getByRole('button', { name: 'Monochrome themes', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Forest', exact: true }).click();
    const mobilePreview = page.getByRole('radio', { name: 'Preview', exact: true });
    if (await mobilePreview.isVisible()) await mobilePreview.click();
    await page.locator('.preview-canvas .muxui-select__trigger').click();
    await page.locator('.muxui-select__popup').waitFor();
    assert.equal(await page.locator('.muxui-select__popup').evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-reference-color-brand-60').trim()), await page.locator('.scale-app').evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-reference-color-brand-60').trim()), 'draft preview portals follow the editor before Apply');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), defaultBrand, 'draft popup does not apply the theme to docs');
    await page.keyboard.press('Escape');
    await page.locator('.muxui-select__popup').waitFor({ state: 'hidden' });
    const mobileEditor = page.getByRole('radio', { name: 'Editor', exact: true });
    if (await mobileEditor.isVisible()) await mobileEditor.click();
    await page.getByRole('button', { name: 'Apply to site', exact: true }).click();
    await page.getByText('Applied', { exact: true }).waitFor();
    assert.equal(await page.locator('#muxui-applied-theme').count(), 1);
    assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('muxui-applied-theme')), true);
    const appliedBrand = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim());
    const appliedShellBackground = await page.evaluate(() => getComputedStyle(document.querySelector('.header')).backgroundColor);
    assert.notEqual(appliedBrand, defaultBrand);
    assert.notEqual(appliedShellBackground, defaultShellBackground);
    assert.equal(await page.locator('.scale-app').getAttribute('data-muxui-color-scheme'), 'light');

    const themeSelect = page.locator('starlight-theme-select select').first();
    await themeSelect.selectOption('dark');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.waitForFunction(() => document.querySelector('.scale-app')?.dataset.muxuiColorScheme === 'dark');
    const darkReadability = await page.evaluate(() => {
      const checkbox = document.querySelector('.preview-canvas .muxui-checkbox');
      const field = document.querySelector('.preview-canvas .muxui-field-input');
      if (!checkbox || !field) throw new Error('Missing embedded checkbox or field preview');
      return { checkbox: getComputedStyle(checkbox).color, field: getComputedStyle(field).color, root: getComputedStyle(document.documentElement).getPropertyValue('--muxui-semantic-color-neutral-default-20').trim() };
    });
    const darkShellBackground = await page.evaluate(() => getComputedStyle(document.querySelector('.header')).backgroundColor);
    assert.notEqual(darkReadability.checkbox, 'rgba(0, 0, 0, 0)');
    assert.notEqual(darkReadability.field, 'rgba(0, 0, 0, 0)');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), appliedBrand);
    await screenshot(page, 'scale-dark');

    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('combobox', { name: 'Motion preference', exact: true }).selectOption('reduced');
    await page.waitForFunction(() => document.documentElement.dataset.muxuiMotion === 'reduced');
    await page.getByRole('combobox', { name: 'Density preference', exact: true }).selectOption('compact');
    await page.waitForFunction(() => document.documentElement.dataset.muxuiDensity === 'compact');
    await page.waitForFunction(() => document.querySelector('.scale-app')?.dataset.muxuiMotion === 'reduced' && document.querySelector('.scale-app')?.dataset.muxuiDensity === 'compact');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Export theme', exact: true }).waitFor({ state: 'hidden' });
    const portalPage = await context.newPage();
    await portalPage.goto(`${url}/components/select/`);
    await (await waitForHydrated(portalPage.locator('.muxui-select__trigger').first())).click();
    await portalPage.locator('.muxui-select__popup').waitFor();
    const portal = portalPage.locator('.muxui-select__popup');
    assert.notEqual(await portal.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await portal.evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-reference-color-brand-60').trim()), appliedBrand);
    // The popup sizes by its border box, so its border counts toward the width that matches its trigger.
    assert.equal(await portal.evaluate((node) => getComputedStyle(node).boxSizing), 'border-box');

    await portalPage.goto(`${url}/components/number-field/`);
    const numberStepper = portalPage.locator('.muxui-number-field__stepper').first();
    await numberStepper.waitFor();
    const numberStepperGeometry = await numberStepper.evaluate((node) => {
      const styles = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return { boxSizing: styles.boxSizing, width: rect.width, height: rect.height };
    });
    assert.equal(numberStepperGeometry.boxSizing, 'border-box');
    assert.ok(Math.abs(numberStepperGeometry.width - 36) < 0.5, `number stepper width drifted: ${JSON.stringify(numberStepperGeometry)}`);
    assert.ok(Math.abs(numberStepperGeometry.height - 36) < 0.5, `number stepper height drifted: ${JSON.stringify(numberStepperGeometry)}`);

    await portalPage.goto(`${url}/components/date-picker/`);
    const dateTrigger = portalPage.locator('.muxui-date-trigger').first();
    await dateTrigger.waitFor();
    const dateTriggerGeometry = await dateTrigger.evaluate((node) => {
      const styles = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return { boxSizing: styles.boxSizing, width: rect.width, height: rect.height };
    });
    assert.equal(dateTriggerGeometry.boxSizing, 'border-box');
    assert.ok(Math.abs(dateTriggerGeometry.width - 36) < 0.5, `date trigger width drifted: ${JSON.stringify(dateTriggerGeometry)}`);
    assert.ok(Math.abs(dateTriggerGeometry.height - 36) < 0.5, `date trigger height drifted: ${JSON.stringify(dateTriggerGeometry)}`);

    await portalPage.setViewportSize({ width: 1280, height: 900 });
    await portalPage.goto(`${url}/components/dialog/`);
    const dialogTrigger = portalPage.locator('.muxui-dialog__trigger').first();
    await (await waitForHydrated(dialogTrigger)).click();
    const dialog = portalPage.locator('.muxui-dialog');
    await dialog.waitFor();
    const desktopDialog = await dialog.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width };
    });
    assert.ok(Math.abs(desktopDialog.width - 521.6) < 1, `desktop dialog geometry drifted: ${JSON.stringify(desktopDialog)}`);

    await portalPage.setViewportSize({ width: 390, height: 844 });
    const mobileDialog = await dialog.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, viewport: innerWidth };
    });
    assert.ok(mobileDialog.left >= 0 && mobileDialog.right <= mobileDialog.viewport, `mobile dialog overflows viewport: ${JSON.stringify(mobileDialog)}`);
    await portalPage.close();
    const calendarGeometry = await page.locator('.preview-canvas .muxui-calendar').evaluate((calendar) => {
      const grid = calendar.querySelector('.muxui-calendar__grid');
      if (!grid) throw new Error('Missing calendar grid');
      const calendarRect = calendar.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      return { calendarRight: calendarRect.right, gridRight: gridRect.right, calendarWidth: calendarRect.width, gridWidth: gridRect.width };
    });
    assert.ok(calendarGeometry.gridRight <= calendarGeometry.calendarRight + 1, `calendar grid overflows root: ${JSON.stringify(calendarGeometry)}`);
    assert.ok(calendarGeometry.gridWidth <= calendarGeometry.calendarWidth + 1, `calendar grid is wider than root: ${JSON.stringify(calendarGeometry)}`);
    await page.goto(`${url}/themes/`);
    await page.goto(`${url}/components/button/`);
    await page.locator('.muxui-button').first().waitFor();
    assert.notEqual(await page.locator('.muxui-button').first().evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), appliedBrand);
    await page.goBack();
    await page.goBack();
    await waitForScale(page);
    assert.equal(await page.locator('html').getAttribute('data-muxui-density'), 'compact');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), appliedBrand);
    await page.reload();
    await waitForScale(page);
    assert.equal(await page.locator('html').getAttribute('data-muxui-motion'), 'reduced');
    assert.equal(await page.locator('html').getAttribute('data-muxui-density'), 'compact');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.header')).backgroundColor), darkShellBackground);
    await themeSelect.selectOption('light');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.waitForFunction(() => document.querySelector('.scale-app')?.dataset.muxuiColorScheme === 'light');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), appliedBrand);
    await screenshot(page, 'scale-light');

    await themeSelect.selectOption('dark');
    await page.waitForFunction(() => document.querySelector('.scale-app')?.dataset.muxuiColorScheme === 'dark');
    const imported = createScaleDocument({
      ...DEFAULT_SETTINGS,
      namedColor: '#663399',
      curvature: 0,
      additionalOverrides: {
        'semantic.typography.display-line-height': { type: 'number', unit: 'unitless', value: 1.25 },
        'semantic.typography.display-font-weight': { type: 'number', unit: 'unitless', value: 700 },
      },
    }, { slug: 'embedded-import' });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles({ name: 'embedded-import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) });
    await page.getByRole('status').filter({ hasText: 'Apply to site when ready' }).waitFor();
    assert.equal(await page.locator('.scale-app').getAttribute('data-muxui-color-scheme'), 'dark');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Export theme', exact: true }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Apply to site', exact: true }).click();
    await page.getByText('Applied', { exact: true }).waitFor();
    const importedBrand = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim());
    assert.notEqual(importedBrand, appliedBrand);

    await page.goto(`${url}/installation/`);
    await page.locator('.mux-page-title h1').waitFor();
    const importedHeading = await page.locator('.mux-page-title h1').evaluate((node) => {
      const styles = getComputedStyle(node);
      return { fontSize: styles.fontSize, fontWeight: styles.fontWeight, lineHeight: styles.lineHeight, fontFamily: styles.fontFamily };
    });
    assert.notEqual(importedHeading.lineHeight, defaultHeading.lineHeight);
    assert.equal(importedHeading.fontWeight, '700');
    assert.match(importedHeading.fontFamily, /Inter/u);
    const headingLineHeight = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const heading = getComputedStyle(document.querySelector('.mux-page-title h1'));
      const expected = Number(root.getPropertyValue('--muxui-semantic-typography-display-line-height').trim());
      return Number.parseFloat(heading.lineHeight) / Number.parseFloat(heading.fontSize) - expected;
    });
    assert.ok(Math.abs(headingLineHeight) < 0.01, `heading line-height does not use display role: ${headingLineHeight}`);
    const pagination = page.locator('.pagination-links a').first();
    await pagination.waitFor();
    const paginationStyles = await pagination.evaluate((node) => {
      const styles = getComputedStyle(node);
      return { background: styles.backgroundColor, border: styles.borderTopColor, radius: styles.borderTopLeftRadius, shadow: styles.boxShadow };
    });
    assert.equal(paginationStyles.background, await resolveToken(page, 'background-color', '--muxui-semantic-surface-raised'));
    assert.equal(paginationStyles.border, await resolveToken(page, 'border-color', '--muxui-semantic-border-default'));
    assert.equal(paginationStyles.radius, await resolveToken(page, 'border-radius', '--muxui-semantic-shape-container-radius'));
    assert.equal(paginationStyles.shadow, await resolveToken(page, 'box-shadow', '--muxui-semantic-elevation-floating'));
    const darkSearch = await inspectSearch(page, 'theme-b-search-dark');
    assert.ok(darkSearch.resultCount > 0, 'Pagefind returned no real search results');
    assert.equal(darkSearch.dialogBackground, darkSearch.mux.raisedOpaque);
    assert.equal(darkSearch.dialogBorder, darkSearch.mux.border);
    assert.equal(darkSearch.dialogRadius, darkSearch.mux.overlayRadius);
    assert.equal(darkSearch.dialogShadow, await resolveToken(page, 'box-shadow', '--muxui-semantic-elevation-modal'));
    assert.equal(darkSearch.backdropFilter, 'none');
    assert.equal(darkSearch.backdropBackground, darkSearch.mux.scrim);
    assert.equal(darkSearch.inputBackground, darkSearch.mux.background);
    assert.equal(darkSearch.inputBorder, darkSearch.mux.focusBorder);
    assert.equal(darkSearch.inputRadius, darkSearch.mux.controlRadius);
    assert.match(darkSearch.inputFont, /Inter/u);
    assert.equal(darkSearch.inputPlaceholder, darkSearch.mux.placeholderColor);
    assert.equal(darkSearch.resultTitleSize, darkSearch.mux.titleSize);
    assert.equal(darkSearch.resultTitleRadius, darkSearch.mux.controlRadius);
    assert.match(darkSearch.resultTitleFont, /Inter/u);
    assert.match(darkSearch.resultExcerptFont, /Inter/u);
    assert.equal(darkSearch.resultExcerptColor, darkSearch.mux.textColor);
    await screenshot(page, 'theme-b-dark');

    await page.goto(`${url}/components/button/`);
    await page.locator('.muxui-button[data-muxui-variant="primary"]').first().waitFor();
    const inlineButton = page.locator('.muxui-button[data-muxui-variant="primary"]').first();
    const inlineButtonStyles = await inlineButton.evaluate((node) => {
      const styles = getComputedStyle(node);
      return { background: styles.backgroundColor, radius: styles.borderTopLeftRadius, font: styles.fontFamily };
    });
    assert.equal(inlineButtonStyles.background, await resolveToken(page, 'background-color', '--muxui-semantic-selection-track'));
    assert.equal(inlineButtonStyles.radius, await resolveToken(page, 'border-radius', '--muxui-semantic-control-radius'));
    assert.match(inlineButtonStyles.font, /Inter/u);
    const importedButtonBrand = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim());
    assert.equal(importedButtonBrand, importedBrand);

    const importedPortalPage = await context.newPage();
    await importedPortalPage.goto(`${url}/components/select/`);
    await (await waitForHydrated(importedPortalPage.locator('.muxui-select__trigger').first())).click();
    await importedPortalPage.locator('.muxui-select__popup').waitFor();
    const importedPortal = importedPortalPage.locator('.muxui-select__popup');
    assert.equal(await importedPortal.evaluate((node) => getComputedStyle(node).borderTopLeftRadius), await resolveToken(importedPortalPage, 'border-radius', '--muxui-semantic-control-radius'));
    assert.equal(await importedPortal.evaluate((node) => getComputedStyle(node).getPropertyValue('--muxui-reference-color-brand-60').trim()), importedBrand);
    await importedPortalPage.close();

    await page.goto(`${url}/scale/`);
    await waitForScale(page);
    const importedThemeSelect = page.locator('starlight-theme-select select').first();
    await importedThemeSelect.selectOption('light');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.waitForFunction(() => document.querySelector('.scale-app')?.dataset.muxuiColorScheme === 'light');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), importedBrand);
    await screenshot(page, 'theme-b-light');
    await page.goto(`${url}/installation/`);
    const lightSearch = await inspectSearch(page, 'theme-b-search-light');
    assert.ok(lightSearch.resultCount > 0, 'Pagefind light search returned no real results');
    assert.equal(lightSearch.inputBackground, lightSearch.mux.background);
    assert.equal(lightSearch.inputBorder, lightSearch.mux.focusBorder);
		assert.equal(lightSearch.inputRadius, lightSearch.mux.controlRadius);
    assert.equal(lightSearch.inputPlaceholder, lightSearch.mux.placeholderColor);
    assert.equal(lightSearch.backdropFilter, 'none');
    assert.equal(lightSearch.backdropBackground, lightSearch.mux.scrim);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(`${url}/components/button/`);
    await page.locator('.muxui-button[data-muxui-variant="primary"]').first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const mobileMenu = page.locator('.sl-menu-button');
    const mobileTocSummary = page.locator('#starlight__on-this-page--mobile');
    await mobileMenu.waitFor();
    await mobileTocSummary.waitFor();
    const mobileClosedStyles = await page.evaluate(() => {
      const menu = document.querySelector('.sl-menu-button');
      const summary = document.querySelector('#starlight__on-this-page--mobile');
      const toggle = summary?.querySelector('.toggle');
      if (!menu || !summary || !toggle) throw new Error('Missing mobile shell controls');
      const menuStyles = getComputedStyle(menu);
      const toggleStyles = getComputedStyle(toggle);
      return {
        menuRadius: menuStyles.borderTopLeftRadius,
        menuBackground: menuStyles.backgroundColor,
        menuColor: menuStyles.color,
        toggleRadius: toggleStyles.borderTopLeftRadius,
        toggleBackground: toggleStyles.backgroundColor,
        toggleColor: toggleStyles.color,
        toggleFont: toggleStyles.fontFamily,
      };
    });
    assert.equal(mobileClosedStyles.menuRadius, await resolveToken(page, 'border-radius', '--muxui-semantic-control-radius'));
    assert.equal(mobileClosedStyles.menuBackground, await resolveToken(page, 'background-color', '--muxui-semantic-surface-background'));
    assert.equal(mobileClosedStyles.toggleRadius, await resolveToken(page, 'border-radius', '--muxui-semantic-control-radius'));
    assert.equal(mobileClosedStyles.toggleBackground, await resolveToken(page, 'background-color', '--muxui-semantic-surface-background'));
    assert.match(mobileClosedStyles.toggleFont, /Inter/u);
    await mobileTocSummary.click();
    const mobileOpenStyles = await page.locator('#starlight__mobile-toc .dropdown').evaluate((node) => {
      const styles = getComputedStyle(node);
      return { background: styles.backgroundColor, radius: styles.borderTopLeftRadius, bottomRadius: styles.borderBottomLeftRadius, shadow: styles.boxShadow };
    });
    assert.equal(mobileOpenStyles.background, await resolveToken(page, 'background-color', '--muxui-semantic-surface-canvas'));
    assert.equal(mobileOpenStyles.bottomRadius, await resolveToken(page, 'border-radius', '--muxui-semantic-shape-container-radius'));
    assert.equal(mobileOpenStyles.shadow, await resolveToken(page, 'box-shadow', '--muxui-semantic-elevation-floating'));
    await screenshot(page, 'theme-b-mobile');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${url}/scale/`);
    await waitForScale(page);
    await page.locator('starlight-theme-select select').first().selectOption('dark');
    await page.waitForFunction(() => document.querySelector('.scale-app')?.dataset.muxuiColorScheme === 'dark');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'Reset draft', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Export theme', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.scale-app').getAttribute('data-muxui-color-scheme'), 'dark');
    await page.getByRole('button', { name: 'Reset applied', exact: true }).click();
    await page.getByText('Site theme reset to defaults. Draft remains available.', { exact: true }).waitFor();
    assert.equal(await page.locator('#muxui-applied-theme').count(), 0);
    assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('muxui-applied-theme')), false);
    const resetBrand = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim());
    const resetShellBackground = await page.evaluate(() => getComputedStyle(document.querySelector('.header')).backgroundColor);
    assert.notEqual(resetBrand, appliedBrand);
    assert.notEqual(resetShellBackground, appliedShellBackground);
    await themeSelect.selectOption('dark');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('muxui-applied-theme')), false);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muxui-reference-color-brand-60').trim()), resetBrand);
    await page.evaluate(() => localStorage.setItem('muxui-scale:applied:v1', '{malformed'));
    await page.reload();
    await waitForScale(page);
    await page.getByRole('alert').filter({ hasText: 'Saved site theme rejected' }).waitFor();
    await page.evaluate(() => {
      const oldValue = localStorage.getItem('muxui-scale:applied:v1');
      localStorage.removeItem('muxui-scale:applied:v1');
      window.dispatchEvent(new StorageEvent('storage', { key: 'muxui-scale:applied:v1', oldValue, newValue: null, storageArea: localStorage }));
    });
    await page.waitForFunction(() => !document.querySelector('[role="alert"]'));
    await page.waitForFunction(() => !document.querySelector('[role="status"]')?.textContent?.includes('Saved site theme rejected'));
    assert.equal(await page.locator('#muxui-applied-theme').count(), 0);
    assert.equal(await page.locator('html').evaluate((node) => node.classList.contains('muxui-applied-theme')), false);

    // A site theme stored for the previous contract is reported with both versions and the guide, and stays in storage.
    const previousContract = JSON.stringify({ ...createScaleDocument({ ...DEFAULT_SETTINGS }, { slug: 'previous-contract' }), tokenContractVersion: '8.0.0' });
    await page.evaluate((value) => localStorage.setItem('muxui-scale:applied:v1', value), previousContract);
    await page.reload();
    await waitForScale(page);
    await page.getByRole('alert').filter({ hasText: 'Saved site theme rejected: MUXUI_THEME_CONTRACT_INVALID: document declares tokenContractVersion 8.0.0, required 9.0.0. See the token contract migration guide.' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('muxui-scale:applied:v1')), previousContract);
    await page.evaluate(() => localStorage.removeItem('muxui-scale:applied:v1'));
    await page.reload();
    await waitForScale(page);

    const restricted = createScaleDocument({ ...DEFAULT_SETTINGS }, { slug: 'restricted-motion' });
    restricted.modes = { colorScheme: ['light', 'dark'], contrast: ['standard', 'more'], motion: ['full'], density: ['comfortable', 'compact'], direction: ['ltr', 'rtl'] };
    const restrictedContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
    const restrictedPage = await restrictedContext.newPage();
    await restrictedPage.goto(`${url}/scale/`);
    await restrictedPage.evaluate((value) => localStorage.setItem('muxui-scale:applied:v1', JSON.stringify(value)), restricted);
    await restrictedPage.reload();
    await waitForScale(restrictedPage);
    await restrictedPage.getByRole('alert').filter({ hasText: 'motion' }).waitFor();
    await restrictedPage.getByRole('button', { name: 'Export', exact: true }).click();
    await restrictedPage.locator('input[type=file]').setInputFiles({ name: 'restricted-motion.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(restricted)) });
    await restrictedPage.getByRole('status').filter({ hasText: 'preview unavailable' }).waitFor();
    await restrictedPage.keyboard.press('Escape');
    await restrictedPage.getByRole('dialog', { name: 'Export theme', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(await restrictedPage.locator('[data-muxui-scale-theme]').count(), 0);
    assert.equal(await restrictedPage.locator('.scale-app').getAttribute('data-muxui-motion'), null);
    assert.equal(await restrictedPage.locator('.preview-canvas').count(), 0);
    const restrictedPreview = restrictedPage.getByRole('radio', { name: 'Preview', exact: true });
    if (await restrictedPreview.isVisible()) await restrictedPreview.click();
    assert.equal(await restrictedPage.getByRole('heading', { name: 'Component Preview unavailable', exact: true }).count(), 1);
    assert.equal(await restrictedPage.locator('.typography-specimen').count(), 0);
    await restrictedPage.setViewportSize({ width: 390, height: 844 });
    await restrictedPage.getByRole('tab', { name: 'Typography', exact: true }).click();
    await restrictedPage.getByRole('heading', { name: 'Live specimens unavailable', exact: true }).waitFor();
    assert.equal(await restrictedPage.getByText("The draft preview does not support the site's requested modes.", { exact: true }).isVisible(), true);
    await restrictedContext.close();

    const unavailableContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await unavailableContext.addInitScript(() => {
      Storage.prototype.setItem = () => { throw new Error('storage blocked'); };
    });
    const unavailablePage = await unavailableContext.newPage();
    await unavailablePage.goto(`${url}/scale/`);
    await waitForScale(unavailablePage);
    await unavailablePage.getByRole('button', { name: 'Apply to site', exact: true }).click();
    await unavailablePage.getByRole('status').filter({ hasText: 'page only' }).waitFor();
    await unavailableContext.close();

    await page.setViewportSize({ width: 360, height: 780 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot(page, 'scale-mobile');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    await close();
  }
});
