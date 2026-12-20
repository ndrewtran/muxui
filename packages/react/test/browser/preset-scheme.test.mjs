import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { MUXUI_THEME_ACTION_BACKGROUNDS } from '../../generated/themes.mjs';
import { contrastRatio } from '../support/contrast.mjs';
import { awaitFontsAndFrames, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

// A theme preset without a scheme of its own follows the scheme around it (catalog/guides/themes.md), so everything inside it
// agrees with that scheme: the preset's palette, the colour-scheme rules of every component, and a Tooltip's inverted content.
// An unknown preset ID, or a known one without themes.css, matches no preset declarations and inherits the page. Each case
// sits on <body> under a light and a dark <html>, with the canvas painted on the preset (body) and with the preset
// transparent over the page's canvas (html). Overlays portal into <body>, so they are inside the preset.
const cases = [
  { name: 'standard-lagoon', theme: 'standard-lagoon', themes: true },
  { name: 'unknown preset', theme: 'no-such-preset', themes: true },
  { name: 'standard-lagoon without themes.css', theme: 'standard-lagoon', themes: false },
];
const parts = { dialog: '.muxui-dialog__title', tooltip: '.muxui-tooltip', calendar: '.muxui-calendar__cell[data-muxui-state-unavailable]' };

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Dialog, Tooltip } from '/src/overlays.ts';
import { Calendar, RangeCalendar } from '/src/calendar.ts';

const h = React.createElement;
const unavailable = (date) => date === '2026-08-20';
const parts = {
  dialog: () => h(Dialog, { title: 'Settings', description: 'Choose how the workspace looks.', defaultOpen: true }, h('p', null, 'Changes apply at once.')),
  // The content's own text and a span that reads the content role inside the Tooltip's content scope.
  tooltip: () => h(Tooltip, { trigger: h('button', null, 'Help'), defaultOpen: true, content: h('span', null, 'Saved drafts ', h('span', { style: { color: 'var(--muxui-semantic-content-default)' } }, 'stay here')) }),
  calendar: () => h(React.Fragment, null,
    h(Calendar, { 'aria-label': 'Due date', defaultValue: '2026-08-12', minValue: '2026-08-05', unavailableDateMatcher: unavailable }),
    h(RangeCalendar, { 'aria-label': 'Stay', defaultValue: { start: '2026-08-10', end: '2026-08-12' }, minValue: '2026-08-05', unavailableDateMatcher: unavailable })),
};
createRoot(document.getElementById('root')).render(parts[new URLSearchParams(location.search).get('part')]());
`;
const canvas = 'var(--muxui-semantic-surface-canvas)';
const page = (url) => {
  const { theme, themes } = cases[Number(url.searchParams.get('case'))];
  const painted = url.searchParams.get('paint') === 'preset';
  return pageShell({
    attributes: `lang="en" data-muxui-color-scheme="${url.searchParams.get('scheme')}" style="background:${painted ? 'none' : canvas}"`,
    head: `<link rel="stylesheet" href="/generated/styles.css">${themes ? '<link rel="stylesheet" href="/generated/themes.css">' : ''}`,
    bodyAttributes: `data-muxui-theme="${theme}" style="margin:24px;min-height:100vh;${painted ? `background:${canvas}` : ''}"`,
    body: '<div id="root"></div>',
    entry: '/preset-scheme-entry.mjs',
  });
};

/** Runs in the page: each text-bearing element under `root` with its colour over the backgrounds from <html> down, over white. */
function texts(root) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (colors) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1, 1);
    for (const color of colors) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b };
  };
  return [...document.querySelectorAll(`${root}, ${root} *`)]
    .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== ''))
    .map((element) => {
      const ground = [];
      for (let node = element; node; node = node.parentElement) ground.unshift(getComputedStyle(node).backgroundColor);
      return { text: element.textContent.trim().slice(0, 24), color: paint([...ground, getComputedStyle(element).color]), ground: paint(ground) };
    });
}

/** Runs in the page: the action background role on <body> and on <html>, and `expected`, each as the colour it paints. */
function palettes(expected) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(',');
  };
  const role = (element) => getComputedStyle(element).getPropertyValue('--muxui-semantic-action-background');
  return { actual: paint(role(document.body)), page: paint(role(document.documentElement)), preset: expected && paint(expected) };
}

const [stylesheet, themes] = await Promise.all(['styles', 'themes'].map((name) => readFile(resolve(packageRoot, `generated/${name}.css`), 'utf8')));

test('a preset without a scheme of its own follows the scheme around it in overlays and calendars, in Chromium', { timeout: 300_000 }, async () => {
  const { url, close } = await startServer({ entries: ['src/overlays.ts', 'src/calendar.ts'], pages: { '/preset-scheme.html': page }, modules: { '/preset-scheme-entry.mjs': entry } });
  const browser = await launchBrowser();
  try {
    const tab = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const failures = [];
    for (const scheme of ['dark', 'light']) {
      for (const [index, { name, theme, themes }] of cases.entries()) {
        for (const paint of ['preset', 'page']) {
          for (const [part, ready] of Object.entries(parts)) {
            const label = `${name} on a ${scheme} page, canvas painted on the ${paint}, ${part}`;
            await tab.goto(`${url}/preset-scheme.html?case=${index}&scheme=${scheme}&paint=${paint}&part=${part}`, { waitUntil: 'load' });
            await tab.locator(ready).first().waitFor();
            await awaitFontsAndFrames(tab);
            // The preset's palette is the one in force: the compiled action background of the preset in the page's scheme, or
            // the page's own where no preset declarations match.
            const known = themes && Object.hasOwn(MUXUI_THEME_ACTION_BACKGROUNDS, theme);
            const { actual, page, preset } = await tab.evaluate(palettes, known ? MUXUI_THEME_ACTION_BACKGROUNDS[theme][scheme] : null);
            if (known) assert.notEqual(preset, page, `${label}: the preset's palette differs from the page's`);
            if (actual !== (known ? preset : page)) failures.push(`${label}: the palette in force is ${actual}, not ${known ? preset : page}`);
            if (part === 'calendar') {
              // Disabled, unavailable and outside-month days keep their muted treatment, so they stay apart from enabled days.
              const cells = await tab.evaluate(() => [...document.querySelectorAll('.muxui-calendar__cell, .muxui-range-calendar__cell')]
                .filter((cell) => cell.matches('[data-muxui-state-disabled], [data-muxui-state-unavailable], [data-muxui-state-outside-month]'))
                .map((cell) => ({ opacity: getComputedStyle(cell).opacity, background: getComputedStyle(cell).backgroundColor })));
              assert.ok(cells.length > 3, `${label}: muted days are shown`);
              for (const cell of cells) if (cell.opacity !== '0.35' || cell.background !== 'rgba(0, 0, 0, 0)') failures.push(`${label}: a muted day is ${JSON.stringify(cell)}`);
              continue;
            }
            const rows = await tab.evaluate(texts, part === 'dialog' ? '.muxui-dialog__modal' : '.muxui-tooltip');
            assert.ok(rows.length >= 2, `${label}: text is shown`);
            for (const { text, color, ground } of rows) {
              const ratio = contrastRatio(color, ground);
              if (ratio < 4.5) failures.push(`${label} "${text}": ${ratio.toFixed(2)}`);
            }
          }
        }
      }
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
    await close();
  }
});

const presetIds = Object.keys(MUXUI_THEME_ACTION_BACKGROUNDS);
const themeProperties = [...new Set([...themes.matchAll(/^ +(--muxui-[^:]+):/gmu)].map(([, property]) => property))];
const staticPage = (body, extra = '') => `<!doctype html><html data-muxui-color-scheme="dark"><head><meta charset="utf-8"><style>${stylesheet}</style><style>${themes}</style>${extra}</head><body>${body}</body></html>`;

// Each arrangement wraps a preset scope (`%`) and names the scheme it resolves in. A scope with a scheme of its own is the
// reference for that scheme; every other arrangement must resolve every preset property to the reference's value.
const arrangements = [
  { name: 'unschemed under a dark page', scheme: 'dark', wrap: (scope) => scope },
  { name: 'unschemed under dark in light', scheme: 'dark', wrap: (scope) => `<div data-muxui-color-scheme="light"><div data-muxui-color-scheme="dark">${scope}</div></div>` },
  { name: 'unschemed in another unschemed preset', scheme: 'dark', wrap: (scope) => `<div data-muxui-theme="standard-lagoon">${scope}</div>` },
  { name: 'dark in light', scheme: 'dark', own: true, wrap: (scope) => `<div data-muxui-color-scheme="light">${scope}</div>` },
  { name: 'unschemed under light', scheme: 'light', wrap: (scope) => `<div data-muxui-color-scheme="light">${scope}</div>` },
  { name: 'unschemed under light in dark', scheme: 'light', wrap: (scope) => `<div data-muxui-color-scheme="light"><div data-muxui-color-scheme="dark"><div data-muxui-color-scheme="light">${scope}</div></div></div>` },
];

test('a preset resolves the same palette wherever its scheme comes from, in Chromium', { timeout: 120_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const tab = await browser.newPage();
    const scope = (preset, contrast, scheme, id) => `<div id="${id}" data-muxui-theme="${preset}"${scheme ? ` data-muxui-color-scheme="${scheme}"` : ''}${contrast === 'more' ? ' data-muxui-contrast="more"' : ''}></div>`;
    const cases = presetIds.flatMap((preset) => ['standard', 'more'].flatMap((contrast) => [
      ...['light', 'dark'].map((scheme) => ({ id: `${preset}-${contrast}-${scheme}-reference`, preset, contrast, scheme, markup: scope(preset, contrast, scheme, `${preset}-${contrast}-${scheme}-reference`) })),
      ...arrangements.map(({ name, scheme, own, wrap }, index) => {
        const id = `${preset}-${contrast}-${index}`;
        return { id, preset, contrast, scheme, name, markup: wrap(scope(preset, contrast, own ? scheme : null, id)) };
      }),
    ]));
    await tab.setContent(staticPage(cases.map(({ markup }) => markup).join('')));
    assert.ok(themeProperties.length > 200, 'the preset properties are read from themes.css');
    const mismatches = await tab.evaluate(({ cases, properties }) => cases.filter(({ name }) => name).flatMap(({ id, preset, contrast, scheme, name }) => {
      const actual = getComputedStyle(document.getElementById(id));
      const reference = getComputedStyle(document.getElementById(`${preset}-${contrast}-${scheme}-reference`));
      const differing = properties.filter((property) => actual.getPropertyValue(property) !== reference.getPropertyValue(property));
      return differing.length === 0 ? [] : [`${preset} ${contrast} ${name}: ${differing.length} properties differ from ${scheme}, first ${differing[0]}`];
    }), { cases, properties: themeProperties });
    assert.deepEqual(mismatches, []);
  } finally {
    await browser.close();
  }
});

// The preset's scheme conditions add no specificity, so a consumer's later rule that names the preset with one more condition
// wins over the preset's own blocks, whichever scheme the preset follows.
test('a consumer rule for an unschemed preset overrides its palette in either scheme, in Chromium', { timeout: 60_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const tab = await browser.newPage();
    const override = "<style>@layer muxui.tokens { [data-muxui-theme='standard-harbour']:not([data-muxui-color-scheme]):not([data-muxui-contrast='more']) { --muxui-semantic-content-default: #123456; } }</style>";
    await tab.setContent(staticPage('<div id="dark" data-muxui-theme="standard-harbour"></div><div data-muxui-color-scheme="light"><div id="light" data-muxui-theme="standard-harbour"></div></div>', override));
    const values = await tab.evaluate(() => ['dark', 'light'].map((id) => getComputedStyle(document.getElementById(id)).getPropertyValue('--muxui-semantic-content-default')));
    assert.deepEqual(values, ['#123456', '#123456']);
  } finally {
    await browser.close();
  }
});
