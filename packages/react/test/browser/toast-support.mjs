import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// The Toast browser tests' shared page: a ToastProvider whose manager is window.toast (maxVisible from ?max=, 10 by
// default) and a declarative Toast its owner can mount, plus readers for what a toast draws and its ring's animations.
// Importing it registers the file's server and browsers, closed after its tests.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Toast, ToastProvider, useToast } from '/src/overlays.ts';
const h = React.createElement;
function Manager() {
  const toast = useToast();
  const [declarative, setDeclarative] = React.useState(false);
  React.useEffect(() => { window.toast = toast; window.setDeclarative = setDeclarative; }, [toast]);
  // A declarative Toast its owner unmounts: it leaves at once, without an exit.
  return declarative ? h(Toast, { message: 'Declarative', duration: 600_000 }) : null;
}
// Records the delay of each long timeout React Aria's toast timer starts: it starts one with the time left on every resume.
window.timerDelays = [];
const setTimeoutBefore = window.setTimeout;
window.setTimeout = function setTimeout(callback, delay, ...rest) {
  if (delay > 100_000) window.timerDelays.push(delay);
  return setTimeoutBefore.call(this, callback, delay, ...rest);
};
// Records each toast's hold when it first reached the page, and its ring's colour whenever the entry alone holds it.
window.firstSeen = {};
window.entryRings = {};
new MutationObserver(() => {
  for (const node of document.querySelectorAll('.muxui-toast')) {
    const message = node.querySelector('.muxui-toast__message')?.textContent;
    const arc = node.querySelector('.muxui-toast__time-arc');
    if (!message || !arc) continue;
    const hold = { paused: node.hasAttribute('data-muxui-toast-paused'), byUser: node.hasAttribute('data-muxui-toast-paused-by-user'), exiting: node.hasAttribute('data-muxui-toast-exiting') };
    if (!(message in window.firstSeen)) window.firstSeen[message] = hold;
    if (hold.paused && !hold.byUser) (window.entryRings[message] ??= []).push({ ...hold, colour: getComputedStyle(arc).borderTopColor });
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true });
createRoot(document.getElementById('root')).render(h(ToastProvider, { placement: 'top-start', maxVisible: Number(new URLSearchParams(location.search).get('max') ?? 10) }, h(Manager)));
document.documentElement.dataset.ready = 'true';
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin:0;min-height:100vh;background:var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div><button id="outside" type="button" style="position:fixed;inset-block-end:8px;inset-inline-end:8px">Outside</button><span id="probe"></span>',
  entry: '/toast-status-entry.mjs',
});

export const variants = {
  neutral: { title: undefined, message: 'Link copied', accent: '--muxui-semantic-content-secondary', tint: '--muxui-semantic-surface-subtle', edge: '--muxui-component-banner-neutral-edge' },
  success: { title: 'Changes saved', message: 'Your draft is up to date.', accent: '--muxui-component-taggroup-success-foreground', tint: '--muxui-component-taggroup-success-tint-weak', edge: '--muxui-component-banner-success-edge' },
  warning: { title: 'Storage almost full', message: 'You have used 90% of your space.', accent: '--muxui-component-taggroup-warning-foreground', tint: '--muxui-component-taggroup-warning-tint-weak', edge: '--muxui-component-banner-warning-edge' },
  danger: { title: "Couldn't send message", message: 'Check your connection and try again.', accent: '--muxui-component-taggroup-error-foreground', tint: '--muxui-component-taggroup-error-tint-weak', edge: '--muxui-component-banner-danger-edge' },
};

/** A computed colour as channels: rgb(), rgba(), or color(srgb ...). */
export function parseColor(value) {
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/u.exec(value);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  const srgb = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+))?\s*\)/u.exec(value);
  if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
  throw new Error(`unread colour: ${value}`);
}

export const sameColor = (actual, expected, label) => {
  const [a, b] = [parseColor(actual), parseColor(expected)];
  assert.ok(['r', 'g', 'b'].every((channel) => Math.abs(a[channel] - b[channel]) <= 1) && Math.abs(a.a - b.a) <= 0.01, `${label}: ${actual}, expected ${expected}`);
};

/** In the page: what a custom property or system colour computes to as a colour, through the probe. */
export function resolveColor(value) {
  const probe = document.getElementById('probe');
  probe.style.color = value.startsWith('--') ? `var(${value})` : value;
  return getComputedStyle(probe).color;
}

/** In the page: the toast showing `message`, and what it draws. */
export function readToast(message) {
  const toast = [...document.querySelectorAll('.muxui-toast')].find((node) => node.querySelector('.muxui-toast__message').textContent === message);
  const style = getComputedStyle(toast);
  const title = toast.querySelector('.muxui-toast__title:not(.muxui-toast__title-fallback)');
  const first = title ?? toast.querySelector('.muxui-toast__message');
  const firstBox = first.getBoundingClientRect();
  const glyph = toast.querySelector('.muxui-toast__icon-glyph').getBoundingClientRect();
  const arc = toast.querySelector('.muxui-toast__time-arc');
  const arcStyle = arc && getComputedStyle(arc);
  const dismiss = toast.querySelector('.muxui-toast__dismiss');
  return {
    fill: style.backgroundColor,
    tint: style.backgroundImage,
    borders: [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor],
    borderWidths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
    title: title && getComputedStyle(title).color,
    message: getComputedStyle(toast.querySelector('.muxui-toast__message')).color,
    icon: getComputedStyle(toast.querySelector('.muxui-toast__icon')).color,
    glyph: { width: glyph.width, height: glyph.height, centre: glyph.top + glyph.height / 2 },
    firstLineCentre: firstBox.top + Number.parseFloat(getComputedStyle(first).lineHeight) / 2,
    ring: arcStyle && { top: arcStyle.borderTopColor, right: arcStyle.borderRightColor, bottom: arcStyle.borderBottomColor, left: arcStyle.borderLeftColor, track: getComputedStyle(toast.querySelector('.muxui-toast__time-track')).borderTopColor },
    dismissRadius: getComputedStyle(dismiss).borderTopLeftRadius,
    dismissCentre: dismiss.getBoundingClientRect().top + dismiss.offsetHeight / 2,
    dismissOutline: `${getComputedStyle(dismiss).outlineStyle} ${getComputedStyle(dismiss).outlineWidth}`,
    hasTitle: Boolean(title),
    dismissSize: [dismiss.offsetWidth, dismiss.offsetHeight],
    paused: toast.hasAttribute('data-muxui-toast-paused'),
    byUser: toast.hasAttribute('data-muxui-toast-paused-by-user'),
  };
}

/**
 * In the page: each ring arc's animation (end half first) for the toast showing `message`, once a pending pause or play
 * has taken effect (a pending pause still advances for a frame).
 */
export async function ringAnimations(message) {
  const toast = [...document.querySelectorAll('.muxui-toast')].find((node) => node.querySelector('.muxui-toast__message').textContent === message);
  const arcs = [...toast.querySelectorAll('.muxui-toast__time-arc')];
  await Promise.all(arcs.map((arc) => arc.getAnimations()[0].ready));
  return arcs.map((arc) => {
    const [animation] = arc.getAnimations();
    const style = getComputedStyle(arc);
    return { playState: animation.playState, currentTime: Number(animation.currentTime), duration: style.animationDuration, delay: style.animationDelay, timing: style.animationTimingFunction };
  });
}

/** In the page: holds the ring of `message` at `time` ms into its duration and returns each arc's rotation in degrees. */
export function holdRing({ message, time }) {
  const toast = [...document.querySelectorAll('.muxui-toast')].find((node) => node.querySelector('.muxui-toast__message').textContent === message);
  return [...toast.querySelectorAll('.muxui-toast__time-arc')].map((arc) => {
    const [animation] = arc.getAnimations();
    animation.pause();
    animation.currentTime = time;
    const [a, b] = new DOMMatrixReadOnly(getComputedStyle(arc).transform).toFloat64Array();
    return Math.round(((Math.atan2(b, a) * 180) / Math.PI + 360) % 360);
  });
}

// One server, and one browser per engine, for each test file that imports this module; each test opens its own page.
let server;
const browsers = new Map();
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], pages: { '/toast.html': page }, modules: { '/toast-status-entry.mjs': entry } });
});
after(async () => {
  await Promise.all([...browsers.values()].map(async (browser) => (await browser).close()));
  await server?.close();
});

export async function withPage(engine, run, { media, max = 10 } = {}) {
  if (!browsers.has(engine)) browsers.set(engine, launchBrowser(engine));
  const tab = await (await browsers.get(engine)).newPage({ viewport: { width: 640, height: 720 } });
  try {
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    if (media) await tab.emulateMedia(media);
    await tab.goto(`${server.url}/toast.html?max=${max}`, { waitUntil: 'load' });
    await tab.waitForFunction(() => document.documentElement.dataset.ready === 'true' && window.toast);
    await awaitFontsAndFrames(tab);
    await tab.mouse.move(630, 360);
    await run(tab);
    assert.deepEqual(errors, []);
  } finally {
    await tab.close();
  }
}

/** Adds one toast per variant, each with `duration`, and waits until every one has entered. */
export async function addVariants(tab, duration) {
  await tab.evaluate(({ variants, duration }) => {
    for (const [variant, { title, message }] of Object.entries(variants).reverse()) window.toast.add(message, { variant, title, duration });
  }, { variants, duration });
  await tab.waitForFunction((count) => document.querySelectorAll('.muxui-toast:not([data-muxui-toast-paused])').length === count, Object.keys(variants).length);
}

/**
 * Registers the seeded order run for `max` visible toasts in `engine`: adds, removals, overflow and exits, after each of
 * which survivors keep their relative order and elements, and the list stays newest first. A file calls it at module scope.
 */
export function orderRunTest(engine, max) {
  test(`with maxVisible ${max}, toasts keep their order through adds, removals, overflow and exits, and no survivor is moved, in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      const report = await tab.evaluate(async (max) => {
        // A seeded sequence, so a failure replays.
        let seed = 20261222 + max;
        const random = () => {
          seed = (seed + 0x6d2b79f5) | 0;
          let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
        const order = () => [...document.querySelectorAll('.muxui-toast')].map((node) => node.querySelector('.muxui-toast__message').textContent);
        const keys = new Map();
        let count = 0;
        const problems = [];
        const moved = new Set();
        new MutationObserver((records) => {
          for (const record of records) for (const node of record.removedNodes) {
            if (node.nodeType === 1 && (node.matches('.muxui-toast') || node.querySelector?.('.muxui-toast'))) moved.add(node);
          }
        }).observe(document.body, { childList: true, subtree: true });
        // Two cases found by review: two adds and both removals in one tick, and closing the only shown toast while an
        // older one waits; then a random run.
        const steps = [];
        // The overflow case: remove the oldest of two, add three and remove one of them in one tick, which used to put the
        // leaving toast below its older neighbour.
        if (max === 3) steps.push(['add'], ['add'], ['frame'], ['overflow'], ['wait'], ['add'], ['add'], ['add'], ['frame'], ['burst'], ['wait'], ['add'], ['frame'], ['add'], ['frame'], ['removeNewestTwo'], ['wait']);
        if (max === 1) steps.push(['add'], ['add'], ['frame'], ['removeShown']);
        for (let index = 0; index < 80; index += 1) {
          const roll = random();
          steps.push(roll < 0.4 ? ['add'] : roll < 0.7 ? ['removeAny'] : roll < 0.85 ? ['frame'] : ['wait']);
        }
        for (const [step] of steps) {
          const before = order();
          const shown = () => [...keys].filter(([message]) => [...document.querySelectorAll('.muxui-toast:not([data-muxui-toast-exiting])')].some((node) => node.querySelector('.muxui-toast__message').textContent === message));
          if (step === 'add') { count += 1; keys.set(`t${count}`, window.toast.add(`t${count}`, { duration: 0 })); }
          if (step === 'burst') {
            const added = [1, 2].map(() => { count += 1; const key = window.toast.add(`t${count}`, { duration: 0 }); keys.set(`t${count}`, key); return key; });
            added.forEach((key) => window.toast.remove(key));
          }
          if (step === 'overflow') {
            const [oldest] = [...keys][0];
            window.toast.remove(keys.get(oldest));
            keys.delete(oldest);
            for (let index = 0; index < 3; index += 1) { count += 1; keys.set(`t${count}`, window.toast.add(`t${count}`, { duration: 0 })); }
            const third = `t${count - 2}`;
            window.toast.remove(keys.get(third));
            keys.delete(third);
          }
          if (step === 'removeNewestTwo') for (const [message, key] of [...keys].slice(-2)) { window.toast.remove(key); keys.delete(message); }
          if (step === 'removeShown') { const [message, key] = shown()[0] ?? []; if (key) { window.toast.remove(key); keys.delete(message); } }
          if (step === 'removeAny') {
            const candidates = [...keys];
            const pick = candidates[Math.floor(random() * candidates.length)];
            if (pick) { window.toast.remove(pick[1]); keys.delete(pick[0]); }
          }
          if (step === 'wait') await new Promise((resolve) => setTimeout(resolve, 250));
          await frame();
          await frame();
          const after = order();
          const common = after.filter((message) => before.includes(message));
          const expected = before.filter((message) => common.includes(message));
          if (common.join() !== expected.join()) problems.push(`${step}: ${before.join(' ')} became ${after.join(' ')}`);
          for (const node of moved) if (node.isConnected) problems.push(`${step}: a toast element was moved, ${after.join(' ')}`);
          moved.clear();
          // Newest first, shown and leaving alike.
          const numbers = after.map((message) => Number(message.slice(1)));
          if (numbers.some((number, index) => index > 0 && number > numbers[index - 1])) problems.push(`${step}: not newest first, ${after.join(' ')}`);
        }
        return { problems, steps: steps.length, added: count };
      }, max);
      assert.ok(report.added >= 10, `the run adds toasts (${report.added})`);
      assert.deepEqual(report.problems, []);
    }, { max });
  });
}
