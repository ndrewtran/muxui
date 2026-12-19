import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { TabNavFixture, TAB_NAV_COUNT } from '../fixtures/tab-nav-fixture.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// The TabNav page and the readers that tab-nav.test.mjs and tab-nav-motion.test.mjs share. One server-rendered page is
// served twice: /static.html without its script, for the first paint, and /tab-nav.html hydrated.

const ENTRY = '/test/fixtures/tab-nav-browser-entry.mjs';
const STATE_DURATIONS = ['--muxui-semantic-motion-state-duration', '--muxui-semantic-motion-state-transition-duration', '--muxui-semantic-motion-state-transition-spring-visual-duration'];

function documentHtml(entry) {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(TabNavFixture)));
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: '<link rel="stylesheet" href="/generated/styles.css"><style>.tab-nav-wrapped .muxui-tabs__list { flex-wrap: wrap; }</style>', bodyAttributes: 'style="margin: 32px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong);"', body, entry });
}

/** Starts the server and the browser, runs `body` with a fresh page and the page errors, and closes both. */
export async function withTabNavPage(engine, body) {
  const { url, close } = await startServer({
    entries: [ENTRY.slice(1)],
    pages: { '/static.html': () => documentHtml(), '/tab-nav.html': () => documentHtml(ENTRY) },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await body({ page, url, errors });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await close();
  }
}

/** Opens the hydrated page and waits until every TabNav's motion is ready. */
export async function openHydrated(page, url) {
  await page.goto(`${url}/tab-nav.html`, { waitUntil: 'load' });
  await page.waitForFunction((count) => document.documentElement.dataset.tabNavHydrated === 'true' && document.querySelectorAll('.muxui-tabs__motion[data-muxui-tabs-ready]').length === count, TAB_NAV_COUNT);
  await awaitFontsAndFrames(page);
}

export const setStateDuration = (page, duration) => page.evaluate(({ properties, value }) => {
  for (const property of properties) {
    if (value) document.documentElement.style.setProperty(property, value);
    else document.documentElement.style.removeProperty(property);
  }
}, { properties: STATE_DURATIONS, value: duration });

/**
 * The colours the focus rings resolve to on this page, as computed style reports a colour: the accent ring an outline
 * draws, and the outer colour of the scheme's double box-shadow ring.
 */
export const focusRingColors = (page) => page.evaluate(() => {
  const resolve = (value) => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = value;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  };
  return { ring: resolve('var(--muxui-semantic-focus-ring)'), outer: resolve('var(--muxui-focus-ring-outer)') };
});

/** The focused element's ring: its outline when it draws one, and its box-shadow. */
export const focusedRing = (page) => page.evaluate(() => {
  const style = getComputedStyle(document.activeElement);
  return {
    name: `${document.activeElement.closest('nav')?.id} ${document.activeElement.textContent}`,
    outline: style.outlineStyle === 'none' ? null : `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} ${style.outlineOffset}`,
    shadow: style.boxShadow,
  };
});

/**
 * Moves TabNav `id` to `value` and samples its indicator every frame until it rests on the new current link: on the
 * label for underline, on the link for the filled variants, along `axis` (left across a row, top down a column).
 * Positions are relative to the motion root, so an overflow row that scrolls at the same time moves both together.
 */
export function slide(page, id, value, axis, onLabel) {
  return page.evaluate(async ({ id, value, axis, onLabel }) => {
    const root = document.getElementById(id);
    const indicator = root.querySelector('.muxui-tabs__motion-underline');
    const host = root.querySelector('.muxui-tabs__motion-overflow-content') ?? root.querySelector('.muxui-tabs__motion');
    const at = (node) => node.getBoundingClientRect()[axis] - host.getBoundingClientRect()[axis];
    const start = at(indicator);
    window.__tabNavSet(id, value);
    const samples = [];
    const deadline = performance.now() + 4000;
    while (performance.now() < deadline) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const link = root.querySelector('[aria-current="page"]');
      const end = at(onLabel ? link.querySelector('.muxui-tabs__tab-label') : link);
      samples.push({ at: at(indicator), end, current: link.textContent });
      if (samples.length > 2 && samples.slice(-2).every((sample) => Math.abs(sample.at - end) < 0.5)) break;
    }
    return { start, samples };
  }, { id, value, axis, onLabel });
}

export function assertSlid({ start, samples }, current, message) {
  const last = samples.at(-1);
  assert.equal(last.current, current, `${message}: the new link is current`);
  assert.ok(Math.abs(last.at - last.end) < 0.5, `${message}: the indicator rests on the new link (${last.at} vs ${last.end})`);
  const [low, high] = [Math.min(start, last.end), Math.max(start, last.end)];
  assert.ok(high - low > 8, `${message}: the links are apart`);
  assert.ok(samples.some(({ at }) => at > low + 1 && at < high - 1), `${message}: the indicator passes between the links`);
}

export function assertJumpedTo({ start, samples }, current, message) {
  const last = samples.at(-1);
  assert.equal(last.current, current, `${message}: the new link is current`);
  const [low, high] = [Math.min(start, last.end), Math.max(start, last.end)];
  assert.deepEqual(samples.filter(({ at }) => at > low + 0.5 && at < high - 0.5), [], `${message}: no frame between the links`);
}

/** Whether the current link of TabNav `id` lies inside its overflow viewport along its axis. */
export const currentInView = (page, id, vertical = false) => page.evaluate(({ id, vertical }) => {
  const viewport = document.querySelector(`#${id} .muxui-tabs__motion-overflow-viewport`).getBoundingClientRect();
  const link = document.querySelector(`#${id} [aria-current="page"]`).getBoundingClientRect();
  return vertical
    ? link.top >= viewport.top - 1 && link.bottom <= viewport.bottom + 1
    : link.left >= viewport.left - 1 && link.right <= viewport.right + 1;
}, { id, vertical });

/** A computed colour as [r, g, b, a] on 0–255 channels: rgb(), rgba() or color(srgb …), the forms engines report. */
export function parseColor(text) {
  const srgb = text.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/u);
  if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
  const rgb = text.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/u);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  throw new Error(`unparsed colour ${text}`);
}

/** `top` painted over the opaque `bottom`. */
export const composite = (top, bottom) => [0, 1, 2].map((index) => top[index] * top[3] + bottom[index] * (1 - top[3])).concat(1);

/** The WCAG contrast ratio of two opaque colours. */
export function contrast(first, second) {
  const luminance = ([r, g, b]) => [r, g, b]
    .map((channel) => channel / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}
