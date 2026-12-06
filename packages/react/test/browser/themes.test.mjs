import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { compileScalePresetTheme, compileThemeStylesheet } from '@muxui/tokens/authoring';
import { cssName, cssValue } from '@muxui/tokens/core';
import source from '../../../../catalog/tokens/default-theme.json' with { type: 'json' };
import { Button, Meter, TextField } from '../../generated/index.mjs';
import { MUXUI_THEME_PRESETS, MUXUI_THEME_PRESETS_BY_ID } from '../../generated/themes.mjs';
// Every theme's solid surface colours from before surfaces were composed.
import surfaceSolids from '../../../../tests/fixtures/g1.0/surface-solids.json' with { type: 'json' };
import { awaitFontsAndFrames, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

const themeModes = [
  ['light', 'standard'],
  ['light', 'more'],
  ['dark', 'standard'],
  ['dark', 'more'],
];
const colorRoles = [
  'component.button.background',
  'component.button.foreground',
  'semantic.color.color-60',
  'semantic.color.color-60-fg',
  'semantic.content.default',
  'semantic.surface.canvas',
  'semantic.border.default',
  'semantic.field.background',
  'semantic.field.content',
  'semantic.selection.track',
];

function expectedThemeCases() {
  assert.equal(MUXUI_THEME_PRESETS.length, 15, 'browser proof uses all exported Mux theme presets');
  assert.equal(Object.keys(MUXUI_THEME_PRESETS_BY_ID).length, 15, 'browser proof uses the exported lookup table');
  return MUXUI_THEME_PRESETS.flatMap((preset) => themeModes.map(([colorScheme, contrast]) => {
    const compiled = compileScalePresetTheme({
      source,
      collection: preset.collection,
      presetId: preset.presetId,
      modes: { colorScheme, contrast },
    });
    const values = Object.fromEntries(colorRoles.map((role) => {
      const token = compiled.compiled.tokens[role];
      assert.ok(token, `${preset.id}/${colorScheme}/${contrast}: compiler exposes ${role}`);
      return [cssName(role), cssValue(token)];
    }));
    return {
      id: preset.id,
      colorScheme,
      contrast,
      values,
      probeId: `probe-${preset.id}-${colorScheme}-${contrast}`,
    };
  }));
}

function normalizeColor(value) {
  return value.replaceAll(/\s+/gu, '').toLowerCase();
}

function caseFor(cases, id, colorScheme, contrast) {
  const match = cases.find((item) => item.id === id && item.colorScheme === colorScheme && item.contrast === contrast);
  assert.ok(match, `compiler case exists for ${id}/${colorScheme}/${contrast}`);
  return match;
}

function valueFor(themeCase, role) {
  const value = themeCase.values[cssName(role)];
  assert.ok(value, `${themeCase.id}/${themeCase.colorScheme}/${themeCase.contrast} has ${role}`);
  return value;
}

function probeMarkup(cases) {
  return cases.map(({ probeId, id, colorScheme, contrast }) => (
    `<div id="${probeId}" data-muxui-theme="${id}" data-muxui-color-scheme="${colorScheme}" data-muxui-contrast="${contrast}"></div>`
  )).join('');
}

function renderThemeFixture() {
  const h = React.createElement;
  return renderToString(h('main', { id: 'theme-fixture' },
    h('section', {
      id: 'root-scope',
      'data-muxui-theme': 'standard-harbour',
      'data-muxui-color-scheme': 'light',
      'data-muxui-contrast': 'standard',
      'data-muxui-density': 'comfortable',
    },
    h(Button, { id: 'harbour-button' }, 'Save'),
    h(TextField, { id: 'harbour-field', label: 'Name', defaultValue: 'Ada' }),
    h('section', {
      id: 'nested-scope',
      'data-muxui-theme': 'standard-lagoon',
      'data-muxui-color-scheme': 'dark',
      'data-muxui-contrast': 'more',
      'data-muxui-density': 'compact',
      style: {
        '--muxui-semantic-layout-control-gap': '31px',
        '--muxui-semantic-typography-body-size': '19px',
        '--muxui-semantic-typography-label-m-font-size': '19px',
        '--muxui-field-font-size': '19px',
        '--muxui-semantic-motion-interaction-transition-duration': '123ms',
      },
    },
    h(Button, { id: 'nested-button' }, 'Save'),
    h(TextField, { id: 'nested-field', label: 'Name', defaultValue: 'Ada' }),
    ),
    h('section', { id: 'unknown-scope', 'data-muxui-theme': 'unknown-preset' },
      h(Button, { id: 'unknown-button' }, 'Save'),
      h(TextField, { id: 'unknown-field', label: 'Name', defaultValue: 'Ada' }),
    ),
    h('section', {
      id: 'mode-outer-dark',
      'data-muxui-theme': 'standard-harbour',
      'data-muxui-color-scheme': 'dark',
      'data-muxui-contrast': 'standard',
    },
    h(Meter, { id: 'outer-dark-meter', label: 'Outer', value: 50 }),
    h('section', {
      id: 'mode-inner-light',
      'data-muxui-theme': 'standard-lagoon',
      'data-muxui-color-scheme': 'light',
      'data-muxui-contrast': 'standard',
    },
    h(Meter, { id: 'inner-light-meter', label: 'Inner', value: 50 }),
    h('section', {
      id: 'mode-deep-dark',
      'data-muxui-theme': 'standard-violet-dusk',
      'data-muxui-color-scheme': 'dark',
      'data-muxui-contrast': 'more',
    },
    h(Meter, { id: 'deep-dark-meter', label: 'Deep', value: 50 }),
    ),
    ),
    ),
    ),
  ));
}

const browserEntry = `
import { MUXUI_THEME_PRESETS, MUXUI_THEME_PRESETS_BY_ID } from '/packages/react/generated/themes.mjs';
import '/packages/react/generated/styles.css';
import '/packages/react/generated/themes.css';

document.documentElement.dataset.exportedPresetCount = String(MUXUI_THEME_PRESETS.length);
document.documentElement.dataset.exportedPresetLookupCount = String(Object.keys(MUXUI_THEME_PRESETS_BY_ID).length);
requestAnimationFrame(() => { document.documentElement.dataset.themeReady = 'true'; });
`;

test('Mux preset themes resolve compiler colors and live React scopes in Chrome', { timeout: 120_000 }, async () => {
  const cases = expectedThemeCases();
  const html = pageShell({ body: `
    ${renderThemeFixture()}
    <section id="compiler-probes">${probeMarkup(cases)}</section>
  `, entry: '/muxui-themes-browser-entry.mjs' });
  const { url, close } = await startServer({ root: 'repository', pages: { '/themes-browser.html': html }, modules: { '/muxui-themes-browser-entry.mjs': browserEntry } });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/themes-browser.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.themeReady === 'true').catch(async (error) => {
      const debug = await page.evaluate(() => ({
        url: location.href,
        root: document.getElementById('root')?.innerHTML,
        ready: document.documentElement.dataset.themeReady,
      }));
      throw new Error(`${error.message}\ntheme fixture did not become ready: ${JSON.stringify({ errors, debug })}`);
    });
    if (await page.locator('#harbour-button').count() === 0) {
      assert.fail(`theme fixture did not render: ${JSON.stringify({ errors })}`);
    }
    await page.locator('#harbour-button').waitFor({ timeout: 10_000 });
    await awaitFontsAndFrames(page);
    // The first colours are read at once, so let the transitions that hydration starts finish.
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
    assert.deepEqual(errors, [], errors.join('\n'));
    assert.equal(await page.locator('#harbour-button').getAttribute('data-muxui-variant'), 'primary');
    assert.equal(await page.locator('#harbour-field').getAttribute('aria-labelledby') !== null, true);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.exportedPresetCount), '15');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.exportedPresetLookupCount), '15');

    const compilerFailures = await page.evaluate((expectedCases) => expectedCases.flatMap((themeCase) => {
      const probe = document.getElementById(themeCase.probeId);
      if (!probe) return [`${themeCase.probeId}: probe missing`];
      const style = getComputedStyle(probe);
      const resolvedExpected = probe.cloneNode(false);
      resolvedExpected.removeAttribute('id');
      for (const [name, expected] of Object.entries(themeCase.values)) resolvedExpected.style.setProperty(name, expected);
      probe.append(resolvedExpected);
      const expectedStyle = getComputedStyle(resolvedExpected);
      const failures = Object.entries(themeCase.values).flatMap(([name, expected]) => {
        const actual = style.getPropertyValue(name).trim();
        const resolved = expectedStyle.getPropertyValue(name).trim();
        return actual.replace(/\s+/gu, '').toLowerCase() === resolved.replace(/\s+/gu, '').toLowerCase()
          ? []
          : [`${themeCase.id}/${themeCase.colorScheme}/${themeCase.contrast} ${name}: expected ${expected} (resolved ${resolved}), got ${actual}`];
      });
      resolvedExpected.remove();
      return failures;
    }), cases);
    assert.deepEqual(compilerFailures, [], compilerFailures.join('\n'));

    const resolvedRoleColor = (themeCase, role) => page.evaluate(({ probeId, name }) => {
      const probe = document.getElementById(probeId);
      if (!probe) throw new Error(`${probeId}: probe missing while resolving ${name}`);
      const sample = document.createElement('span');
      sample.style.backgroundColor = `var(${name})`;
      probe.append(sample);
      const color = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return color;
    }, { probeId: themeCase.probeId, name: cssName(role) });

    const readScope = (scope) => page.evaluate((name) => {
      const button = document.getElementById(`${name}-button`);
      const field = document.getElementById(`${name}-field`);
      const fieldRoot = field?.closest('.muxui-text-field');
      if (!button || !field || !fieldRoot) throw new Error(`${name}: rendered Button/TextField fixture is incomplete`);
      const buttonStyle = getComputedStyle(button);
      const fieldStyle = getComputedStyle(field);
      return {
        button: {
          background: buttonStyle.backgroundColor,
          color: buttonStyle.color,
          selectionToken: buttonStyle.getPropertyValue('--muxui-semantic-selection-track').trim(),
          buttonBackgroundToken: buttonStyle.getPropertyValue('--muxui-button-background').trim(),
          paddingInline: buttonStyle.paddingInline,
          fontSize: buttonStyle.fontSize,
          transitionDuration: buttonStyle.transitionDuration,
        },
        field: {
          background: fieldStyle.backgroundColor,
          color: fieldStyle.color,
          fontSize: fieldStyle.fontSize,
          gap: getComputedStyle(fieldRoot).gap,
        },
        scope: {
          theme: document.getElementById(`${name === 'nested' ? 'nested' : 'root'}-scope`)?.getAttribute('data-muxui-theme'),
          scheme: document.getElementById(`${name === 'nested' ? 'nested' : 'root'}-scope`)?.getAttribute('data-muxui-color-scheme'),
        },
      };
      }, scope);

    const settleThemeTransitions = async (scopeId = 'nested-scope') => {
      await page.evaluate(async (id) => {
        const scope = document.getElementById(id);
        if (!scope) return;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await Promise.all(scope.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
      }, scopeId);
    };

    const readMeterNesting = () => page.evaluate(() => Object.fromEntries(
      [['outer', 'outer-dark'], ['inner', 'inner-light'], ['deep', 'deep-dark']].map(([name, id]) => {
        const fill = document.querySelector(`#${id}-meter .muxui-meter__fill`);
        if (!fill) throw new Error(`${name} meter fill is missing`);
        return [name, getComputedStyle(fill).backgroundColor];
      }),
    ));

    const expectedHarbourLight = caseFor(cases, 'standard-harbour', 'light', 'standard');
    const expectedHarbourDark = caseFor(cases, 'standard-harbour', 'dark', 'standard');
    const expectedLagoonDark = caseFor(cases, 'standard-lagoon', 'dark', 'more');
    const expectedLagoonLight = caseFor(cases, 'standard-lagoon', 'light', 'standard');
    const expectedLagoonDarkStandard = caseFor(cases, 'standard-lagoon', 'dark', 'standard');
    const expectedVioletDarkMore = caseFor(cases, 'standard-violet-dusk', 'dark', 'more');
    const initial = {
      harbour: await readScope('harbour'),
      nested: await readScope('nested'),
      unknown: await readScope('unknown'),
    };
    assert.equal(normalizeColor(initial.harbour.button.background), normalizeColor(await resolvedRoleColor(expectedHarbourLight, 'component.button.background')));
    assert.equal(normalizeColor(initial.harbour.button.color), normalizeColor(await resolvedRoleColor(expectedHarbourLight, 'component.button.foreground')));
    assert.equal(normalizeColor(initial.harbour.field.background), normalizeColor(await resolvedRoleColor(expectedHarbourLight, 'semantic.field.background')));
    assert.equal(normalizeColor(initial.harbour.field.color), normalizeColor(await resolvedRoleColor(expectedHarbourLight, 'semantic.field.content')));
    assert.equal(normalizeColor(initial.nested.button.background), normalizeColor(await resolvedRoleColor(expectedLagoonDark, 'component.button.background')));
    assert.equal(normalizeColor(initial.nested.button.color), normalizeColor(await resolvedRoleColor(expectedLagoonDark, 'component.button.foreground')));
    assert.notEqual(normalizeColor(initial.nested.button.background), normalizeColor(initial.harbour.button.background), 'nested explicit theme changes the action background');
    assert.deepEqual(
      {
        buttonBackground: initial.unknown.button.background,
        buttonColor: initial.unknown.button.color,
        fieldBackground: initial.unknown.field.background,
        fieldColor: initial.unknown.field.color,
      },
      {
        buttonBackground: initial.harbour.button.background,
        buttonColor: initial.harbour.button.color,
        fieldBackground: initial.harbour.field.background,
        fieldColor: initial.harbour.field.color,
      },
      'unknown theme IDs inherit the nearest known scope normally',
    );

    const nestedMeters = await readMeterNesting();
    assert.equal(normalizeColor(nestedMeters.outer), normalizeColor(await resolvedRoleColor(expectedHarbourDark, 'semantic.surface.contrast')));
    assert.equal(normalizeColor(nestedMeters.inner), normalizeColor(await resolvedRoleColor(expectedLagoonLight, 'semantic.surface.contrast')));
    assert.equal(normalizeColor(nestedMeters.deep), normalizeColor(await resolvedRoleColor(expectedVioletDarkMore, 'semantic.surface.contrast')));

    await page.evaluate(() => document.getElementById('mode-inner-light')?.setAttribute('data-muxui-color-scheme', 'dark'));
    await settleThemeTransitions('mode-inner-light');
    const inverseMeters = await readMeterNesting();
    assert.equal(normalizeColor(inverseMeters.outer), normalizeColor(nestedMeters.outer), 'outer dark scope remains authoritative');
    assert.equal(normalizeColor(inverseMeters.inner), normalizeColor(await resolvedRoleColor(expectedLagoonDarkStandard, 'semantic.surface.contrast')), 'inner dark scope overrides outer dark by proximity');
    assert.equal(normalizeColor(inverseMeters.deep), normalizeColor(nestedMeters.deep), 'deep dark scope remains authoritative');

    await page.evaluate(() => document.getElementById('mode-inner-light')?.setAttribute('data-muxui-color-scheme', 'light'));
    await settleThemeTransitions('mode-inner-light');
    const restoredMeters = await readMeterNesting();
    assert.deepEqual(restoredMeters, nestedMeters, 'restoring the inverse mode returns every nested meter to its nearest scope');

    const retainedBeforeSwitch = {
      buttonPadding: initial.nested.button.paddingInline,
      buttonFontSize: initial.nested.button.fontSize,
      buttonTransition: initial.nested.button.transitionDuration,
      fieldFontSize: initial.nested.field.fontSize,
      fieldGap: initial.nested.field.gap,
    };
    assert.equal(retainedBeforeSwitch.buttonFontSize, '19px', JSON.stringify(initial.nested));
    assert.match(retainedBeforeSwitch.buttonTransition, /^0\.123s(?:,\s*0\.123s){3}$/u, JSON.stringify(initial.nested));
    assert.equal(retainedBeforeSwitch.fieldFontSize, '19px', JSON.stringify(initial.nested));
    assert.equal(retainedBeforeSwitch.fieldGap, '31px', JSON.stringify(initial.nested));
    assert.notEqual(retainedBeforeSwitch.buttonPadding, initial.harbour.button.paddingInline, 'compact density remains independent of the theme palette');

    await page.evaluate(() => {
      const nested = document.getElementById('nested-scope');
      nested.setAttribute('data-muxui-theme', 'standard-harbour');
      nested.setAttribute('data-muxui-color-scheme', 'light');
      nested.setAttribute('data-muxui-contrast', 'standard');
    });
    await settleThemeTransitions();
    const switched = await readScope('nested');
    assert.equal(normalizeColor(switched.button.background), normalizeColor(initial.harbour.button.background), JSON.stringify({ initial: initial.harbour, switched }));
    assert.equal(normalizeColor(switched.button.color), normalizeColor(initial.harbour.button.color), JSON.stringify({ initial: initial.harbour, switched }));
    assert.equal(normalizeColor(switched.field.background), normalizeColor(initial.harbour.field.background), JSON.stringify({ initial: initial.harbour, switched }));
    assert.equal(normalizeColor(switched.field.color), normalizeColor(initial.harbour.field.color), JSON.stringify({ initial: initial.harbour, switched }));
    assert.deepEqual(
      {
        buttonPadding: switched.button.paddingInline,
        buttonFontSize: switched.button.fontSize,
        buttonTransition: switched.button.transitionDuration,
        fieldFontSize: switched.field.fontSize,
        fieldGap: switched.field.gap,
      },
      retainedBeforeSwitch,
      'spacing, density, typography, and motion overrides survive a nested theme switch',
    );

    await page.evaluate(() => {
      const nested = document.getElementById('nested-scope');
      nested.removeAttribute('data-muxui-theme');
      nested.removeAttribute('data-muxui-color-scheme');
      nested.removeAttribute('data-muxui-contrast');
    });
    await settleThemeTransitions();
    const reset = await readScope('nested');
    assert.equal(normalizeColor(reset.button.background), normalizeColor(initial.harbour.button.background));
    assert.equal(normalizeColor(reset.button.color), normalizeColor(initial.harbour.button.color));
    assert.equal(normalizeColor(reset.field.background), normalizeColor(initial.harbour.field.background));
    assert.equal(normalizeColor(reset.field.color), normalizeColor(initial.harbour.field.color));

    await page.evaluate(() => {
      const nested = document.getElementById('nested-scope');
      nested.setAttribute('data-muxui-theme', 'standard-lagoon');
      nested.setAttribute('data-muxui-color-scheme', 'dark');
      nested.setAttribute('data-muxui-contrast', 'more');
    });
    await page.emulateMedia({ forcedColors: 'active' });
    await settleThemeTransitions();
    const forcedBefore = await page.evaluate(() => {
      const button = document.getElementById('nested-button');
      const style = getComputedStyle(button);
      return {
        mediaActive: matchMedia('(forced-colors: active)').matches,
        background: style.backgroundColor,
        color: style.color,
        border: style.borderTopColor,
        buttonBackgroundToken: style.getPropertyValue('--muxui-button-background').trim(),
        buttonForegroundToken: style.getPropertyValue('--muxui-button-foreground').trim(),
      };
    });
    assert.equal(forcedBefore.mediaActive, true);
    assert.equal(forcedBefore.buttonBackgroundToken, 'ButtonFace');
    assert.equal(forcedBefore.buttonForegroundToken, 'ButtonText');
    await page.evaluate(() => {
      const nested = document.getElementById('nested-scope');
      nested.setAttribute('data-muxui-theme', 'standard-harbour');
      nested.setAttribute('data-muxui-color-scheme', 'light');
      nested.setAttribute('data-muxui-contrast', 'standard');
    });
    await settleThemeTransitions();
    const forcedAfter = await page.evaluate(() => {
      const button = document.getElementById('nested-button');
      const style = getComputedStyle(button);
      return {
        mediaActive: matchMedia('(forced-colors: active)').matches,
        background: style.backgroundColor,
        color: style.color,
        border: style.borderTopColor,
        buttonBackgroundToken: style.getPropertyValue('--muxui-button-background').trim(),
        buttonForegroundToken: style.getPropertyValue('--muxui-button-foreground').trim(),
      };
    });
    assert.deepEqual(forcedAfter, forcedBefore, 'forced-colors system treatment remains independent of preset theme switching');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

// Each listed surface as painted under its probe: its colour filled over a transparent pixel, so alpha shows too, or with
// `onPage` over the probe's page colour, as the surface shows on the page.
function paintSurfaces(page, namesByProbe, { onPage = false } = {}) {
  return page.evaluate(({ names, onPage }) => {
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    return Object.fromEntries([...document.querySelectorAll('[data-probe]')].map((probe) => [probe.dataset.probe, Object.fromEntries(names[probe.dataset.probe].map((name) => {
      const colorOf = (surface) => {
        const sample = document.createElement('span');
        sample.style.backgroundColor = `var(--muxui-semantic-surface-${surface})`;
        probe.append(sample);
        const color = getComputedStyle(sample).backgroundColor;
        sample.remove();
        return color;
      };
      context.clearRect(0, 0, 1, 1);
      for (const surface of onPage ? ['background', name] : [name]) {
        context.fillStyle = colorOf(surface);
        context.fillRect(0, 0, 1, 1);
      }
      return [name, [...context.getImageData(0, 0, 1, 1).data]];
    }))]));
  }, { names: namesByProbe, onPage });
}
const hexChannels = (hex) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
// A computed colour, color(srgb ...) or rgb()/rgba(), as 0..255 channels and alpha, or null for any other form.
const srgbChannels = (value) => {
  const srgb = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/u.exec(value);
  if (srgb) return [...srgb.slice(1, 4).map((channel) => Number(channel) * 255), srgb[4] === undefined ? 1 : Number(srgb[4])];
  const rgb = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/u.exec(value);
  return rgb ? [...rgb.slice(1, 4).map(Number), rgb[4] === undefined ? 1 : Number(rgb[4])] : null;
};
// Raised and faint as Chrome computes them under each probe.
function computeRaisedAndFaint(page) {
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-probe]')].map((probe) => [probe.dataset.probe, ['raised', 'faint'].map((name) => {
    const sample = document.createElement('span');
    sample.style.backgroundColor = `var(--muxui-semantic-surface-${name})`;
    probe.append(sample);
    const value = getComputedStyle(sample).backgroundColor;
    sample.remove();
    return value;
  })])));
}
// Faint is raised at half strength: raised's colour at half raised's alpha.
const faintFailures = (probe, raised, faint) => {
  const [layer, half] = [srgbChannels(raised), srgbChannels(faint)];
  const exact = layer && half && half.slice(0, 3).every((channel, index) => Math.abs(channel - layer[index]) <= 0.01) && Math.abs(half[3] - layer[3] / 2) <= 1e-6;
  return exact ? [] : [`${probe} faint: computed ${faint} against raised ${raised} at half alpha`];
};

// Raised, subtle and track are translucent layers that land as near their former colours on the page as a tint at up to
// 90% reaches: within 2 of 255, but a few steps for dark subtle and tracks, and 10.7 for Monochrome Mauve's dark track. A
// track no tint matches at its former contrast stays solid, exactly its former colour, as most monochrome dark tracks do.
// packages/tokens/test/surface-ground.test.mjs bounds the unrounded fits; painted, 8-bit alpha can add a step.
const layerSurfaces = ['raised', 'subtle', 'track'];
const layerDrift = (id, colorScheme, name) => (id === 'monochrome-mauve' && colorScheme === 'dark' && name === 'track' ? 12
  : { 'light track': 3, 'dark subtle': 4, 'dark track': 5 }[`${colorScheme} ${name}`] ?? 2);

test('every shipped theme paints its surfaces on the page near its former solid colours in Chrome', { timeout: 120_000 }, async (t) => {
  assert.deepEqual(Object.keys(surfaceSolids).sort(), ['default', ...MUXUI_THEME_PRESETS.map(({ id }) => id)].sort());
  const css = (await Promise.all(['generated/styles.css', 'generated/themes.css'].map((path) => readFile(resolve(packageRoot, path), 'utf8')))).join('\n');
  const probes = Object.keys(surfaceSolids).flatMap((id) => ['light', 'dark'].map((colorScheme) => (
    `<div data-probe="${id}/${colorScheme}"${id === 'default' ? '' : ` data-muxui-theme="${id}"`} data-muxui-color-scheme="${colorScheme}"></div>`
  ))).join('');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${probes}</body></html>`);
    // Hover and pressed are not fitted: every theme keeps the source's own recipe for them.
    const names = Object.fromEntries(Object.entries(surfaceSolids).flatMap(([id, schemes]) => (
      Object.entries(schemes).map(([colorScheme, solids]) => [`${id}/${colorScheme}`, Object.keys(solids).filter((name) => !['hover', 'pressed'].includes(name))])
    )));
    const [alone, painted] = await Promise.all([paintSurfaces(page, names), paintSurfaces(page, names, { onPage: true })]);
    const failures = [];
    for (const [probe, surfaces] of Object.entries(painted)) {
      const [id, colorScheme] = probe.split('/');
      let largest = 0;
      for (const [name, [red, green, blue]] of Object.entries(surfaces)) {
        const solid = surfaceSolids[id][colorScheme][name];
        const drift = Math.max(...[red, green, blue].map((value, index) => Math.abs(value - hexChannels(solid)[index])));
        const alpha = alone[probe][name][3];
        const layer = layerSurfaces.includes(name) && !(name === 'track' && alpha === 255);
        const bound = layer ? layerDrift(id, colorScheme, name) : name === 'track' ? 0 : 2;
        largest = Math.max(largest, drift);
        if ((layer ? alpha === 255 || alpha === 0 : alpha !== 255) || drift > bound) {
          failures.push(`${probe} ${name}: alpha ${alpha}, painted on the page rgb(${red}, ${green}, ${blue}) against ${solid}`);
        }
      }
      t.diagnostic(`${probe}: largest painted drift ${largest}`);
    }
    // Faint is raised at half strength in every theme: raised's colour at half raised's alpha, as Chrome computes them.
    for (const [probe, [raised, faint]] of Object.entries(await computeRaisedAndFaint(page))) {
      failures.push(...faintFailures(probe, raised, faint));
    }
    assert.deepEqual(failures, [], failures.join('\n'));
  } finally {
    await browser.close();
  }
});

test('a raw CSS rule that swaps only the neutral reference colours paints the default surfaces exactly at the swapped steps in Chrome', { timeout: 60_000 }, async () => {
  // An invented cool ramp: each default neutral step's average lightness, shifted towards blue.
  const ramp = Object.fromEntries(Object.entries(source.tokens).filter(([id]) => /^reference\.color\.neutral-\d+$/u.test(id)).map(([id, { value }]) => {
    const average = hexChannels(value).reduce((sum, channel) => sum + channel, 0) / 3;
    return [id, `#${[-6, -2, 3].map((shift) => Math.min(255, Math.max(0, Math.round(average + shift))).toString(16).padStart(2, '0')).join('')}`];
  }));
  const branchOf = (id, colorScheme) => ({ ...source.tokens[id], ...source.tokens[id].modes?.[`colorScheme.${colorScheme}`] });
  // The reference step a surface aliases in a scheme, or null where the chain meets a mix.
  const referenceStep = (id, colorScheme) => {
    const branch = branchOf(id, colorScheme);
    if (branch.mix) return null;
    return branch.alias ? referenceStep(branch.alias, colorScheme) : id;
  };
  // A translucent layer, a surface mixed with transparency (hover and pressed over neutral-50): the step it follows and its weight.
  const layerOf = (id, colorScheme) => {
    const { mix } = branchOf(id, colorScheme);
    const step = mix?.color === '#00000000' ? referenceStep(mix.token, colorScheme) : null;
    return step ? { step, weight: mix.weight } : null;
  };
  const surfaceIds = Object.keys(source.tokens).filter((id) => id.startsWith('semantic.surface.'));
  const surfaceName = (id) => id.slice('semantic.surface.'.length);
  const expected = Object.fromEntries(['light', 'dark'].map((colorScheme) => [colorScheme, Object.fromEntries(surfaceIds
    .flatMap((id) => { const step = referenceStep(id, colorScheme); return step ? [[surfaceName(id), step]] : []; }))]));
  const layers = Object.fromEntries(['light', 'dark'].map((colorScheme) => [colorScheme, Object.fromEntries(surfaceIds
    .flatMap((id) => { const layer = layerOf(id, colorScheme); return layer ? [[surfaceName(id), layer]] : []; }))]));
  for (const colorScheme of ['light', 'dark']) {
    assert.deepEqual(Object.keys(layers[colorScheme]).sort(), ['hover', 'pressed', 'raised', 'subtle', 'track'], `${colorScheme}: the translucent layers`);
    // Raised-opaque is raised over the page colour and faint is raised at 50%, so both are checked against raised.
    const unchecked = surfaceIds.map(surfaceName).filter((name) => !['raised-opaque', 'faint'].includes(name) && !Object.hasOwn(expected[colorScheme], name) && !Object.hasOwn(layers[colorScheme], name));
    assert.deepEqual(unchecked, colorScheme === 'dark' ? ['background'] : [], `${colorScheme}: every surface but the dark page colour is checked`);
  }
  const swap = `:root {\n${Object.entries(ramp).map(([id, value]) => `  ${cssName(id)}: ${value};`).join('\n')}\n}`;
  const css = await readFile(resolve(packageRoot, 'generated/styles.css'), 'utf8');
  const probes = ['light', 'dark'].map((colorScheme) => `<div data-probe="${colorScheme}" data-muxui-color-scheme="${colorScheme}"></div>`).join('');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}</style><style>${swap}</style></head><body>${probes}</body></html>`);
    const painted = await paintSurfaces(page, Object.fromEntries(Object.entries(expected).map(([colorScheme, steps]) => [colorScheme, Object.keys(steps)])));
    // A translucent colour loses precision on a canvas, so the layers are read as Chrome computes them: srgb channels and alpha.
    const computed = await page.evaluate((names) => Object.fromEntries(Object.entries(names).map(([colorScheme, list]) => [colorScheme, Object.fromEntries(list.map((name) => {
      const sample = document.createElement('span');
      sample.style.backgroundColor = `var(--muxui-semantic-surface-${name})`;
      document.querySelector(`[data-probe="${colorScheme}"]`).append(sample);
      const value = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return [name, value];
    }))])), Object.fromEntries(Object.entries(layers).map(([colorScheme, list]) => [colorScheme, Object.keys(list)])));
    const failures = [];
    for (const [colorScheme, steps] of Object.entries(expected)) {
      for (const [name, step] of Object.entries(steps)) {
        assert.notEqual(ramp[step], source.tokens[step].value, `${step} is swapped`);
        const actual = painted[colorScheme][name];
        if (actual.join() !== [...hexChannels(ramp[step]), 255].join()) failures.push(`${colorScheme} ${name}: painted rgba(${actual.join(', ')}) against ${step} ${ramp[step]}`);
      }
    }
    for (const [colorScheme, list] of Object.entries(layers)) {
      for (const [name, { step, weight }] of Object.entries(list)) {
        assert.notEqual(ramp[step], source.tokens[step].value, `${step} is swapped`);
        const value = computed[colorScheme][name];
        const match = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+) \/ ([\d.e-]+)\)$/u.exec(value);
        const channels = match?.slice(1, 4).map((channel) => Number(channel) * 255);
        const alpha = Number(match?.[4]);
        const exact = channels?.every((channel, index) => Math.abs(channel - hexChannels(ramp[step])[index]) < 0.01) && Math.abs(alpha - weight) < 1e-6;
        if (!exact) failures.push(`${colorScheme} ${name}: computed ${value} against ${step} ${ramp[step]} at ${weight}`);
      }
    }
    // Raised-opaque follows the swapped neutrals and page colour: it paints what raised paints on the page, within rounding.
    const both = { light: ['raised-opaque'], dark: ['raised-opaque'] };
    const opaque = await paintSurfaces(page, both);
    const onPage = await paintSurfaces(page, { light: ['raised'], dark: ['raised'] }, { onPage: true });
    for (const colorScheme of ['light', 'dark']) {
      const [actual, raised] = [opaque[colorScheme]['raised-opaque'], onPage[colorScheme].raised];
      if (actual[3] !== 255 || actual.some((channel, index) => Math.abs(channel - raised[index]) > 1)) failures.push(`${colorScheme} raised-opaque: painted rgba(${actual.join(', ')}) against raised on the page rgba(${raised.join(', ')})`);
    }
    // Faint follows the swapped neutrals through raised: raised's colour at half raised's alpha.
    for (const [probe, [raised, faint]] of Object.entries(await computeRaisedAndFaint(page))) {
      failures.push(...faintFailures(probe, raised, faint));
    }
    assert.deepEqual(failures, [], failures.join('\n'));
  } finally {
    await browser.close();
  }
});

test('faint resolves against the raised of its own scope in Chrome: nested schemes, presets, a consumer theme and a preview', { timeout: 60_000 }, async () => {
  const css = (await Promise.all(['generated/styles.css', 'generated/themes.css'].map((path) => readFile(resolve(packageRoot, path), 'utf8')))).join('\n');
  // A consumer theme with its own opaque raised, compiled as a theme stylesheet, and a Scale-style preview compiled per scheme.
  const consumer = compileThemeStylesheet({
    schema: 'muxui-theme-authoring-v1', id: 'muxui:theme:own-raised', source: source.id, tokenContractVersion: source.tokenContractVersion,
    modes: structuredClone(source.theme.modeAxes), overrides: { 'semantic.surface.raised': { type: 'color', unit: 'hex', value: '#123456' } },
  }, { source }).css;
  const previews = ['light', 'dark'].map((colorScheme) => compileScalePresetTheme({ source, collection: 'standard', presetId: 'harbour', selector: `.preview-${colorScheme}`, modes: { colorScheme } }).compiled.css);
  const probes = [
    '<div data-probe="page" data-muxui-color-scheme="light"><div data-probe="nested dark" data-muxui-color-scheme="dark"><div data-probe="nested light in dark" data-muxui-color-scheme="light"></div></div></div>',
    // A theme's blocks match the element that names the theme, so a nested scheme names it too.
    '<div data-probe="harbour light" data-muxui-theme="standard-harbour" data-muxui-color-scheme="light"><div data-probe="harbour nested dark" data-muxui-theme="standard-harbour" data-muxui-color-scheme="dark"></div></div>',
    '<div data-probe="consumer light" data-muxui-theme="own-raised" data-muxui-color-scheme="light"><div data-probe="consumer nested dark" data-muxui-theme="own-raised" data-muxui-color-scheme="dark"><div data-probe="inside consumer dark"></div></div></div>',
    '<div data-probe="preview light" class="preview-light"></div><div data-probe="preview dark" class="preview-dark"></div>',
  ].join('');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}</style><style>${consumer}</style><style>${previews.join('\n')}</style></head><body>${probes}</body></html>`);
    const computed = await computeRaisedAndFaint(page);
    const failures = Object.entries(computed).flatMap(([probe, [raised, faint]]) => faintFailures(probe, raised, faint));
    assert.deepEqual(failures, [], failures.join('\n'));
    // Each scope has a raised of its own, so the checks above are against different colours.
    const raisedOf = (probe) => computed[probe][0];
    assert.notEqual(raisedOf('nested dark'), raisedOf('page'));
    assert.equal(raisedOf('nested light in dark'), raisedOf('page'));
    assert.notEqual(raisedOf('harbour nested dark'), raisedOf('harbour light'));
    assert.notEqual(raisedOf('harbour light'), raisedOf('page'));
    assert.notEqual(raisedOf('preview dark'), raisedOf('preview light'));
    assert.equal(raisedOf('consumer light'), 'rgb(18, 52, 86)');
    assert.equal(raisedOf('consumer nested dark'), 'rgb(18, 52, 86)');
    assert.equal(raisedOf('inside consumer dark'), 'rgb(18, 52, 86)');
    assert.deepEqual(srgbChannels(computed['consumer nested dark'][1]).map((channel) => Math.round(channel * 1000) / 1000), [18, 52, 86, 0.5]);
  } finally {
    await browser.close();
  }
});
