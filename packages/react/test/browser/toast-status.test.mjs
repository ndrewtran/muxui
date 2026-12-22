import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { contrastRatio, over } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// Toast's status styles and its time-left ring, in every engine MUXUI_BROWSER_ENGINES names: each variant's tint, border,
// icon and ring colours in light and dark and their contrast; the ring holding exactly while the toast's timer is paused,
// and going on from the time left; reduced motion stepping it; the round dismiss button; and forced colours. A running ring
// is read by holding its animations at a set time, never by waiting for the clock.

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

const variants = {
  neutral: { title: undefined, message: 'Link copied', accent: '--muxui-semantic-content-secondary', tint: '--muxui-semantic-surface-subtle', edge: '--muxui-component-banner-neutral-edge' },
  success: { title: 'Changes saved', message: 'Your draft is up to date.', accent: '--muxui-component-taggroup-success-foreground', tint: '--muxui-component-taggroup-success-tint-weak', edge: '--muxui-component-banner-success-edge' },
  warning: { title: 'Storage almost full', message: 'You have used 90% of your space.', accent: '--muxui-component-taggroup-warning-foreground', tint: '--muxui-component-taggroup-warning-tint-weak', edge: '--muxui-component-banner-warning-edge' },
  danger: { title: "Couldn't send message", message: 'Check your connection and try again.', accent: '--muxui-component-taggroup-error-foreground', tint: '--muxui-component-taggroup-error-tint-weak', edge: '--muxui-component-banner-danger-edge' },
};

/** A computed colour as channels: rgb(), rgba(), or color(srgb ...). */
function parseColor(value) {
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/u.exec(value);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  const srgb = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+))?\s*\)/u.exec(value);
  if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
  throw new Error(`unread colour: ${value}`);
}

const sameColor = (actual, expected, label) => {
  const [a, b] = [parseColor(actual), parseColor(expected)];
  assert.ok(['r', 'g', 'b'].every((channel) => Math.abs(a[channel] - b[channel]) <= 1) && Math.abs(a.a - b.a) <= 0.01, `${label}: ${actual}, expected ${expected}`);
};

/** In the page: what a custom property or system colour computes to as a colour, through the probe. */
function resolveColor(value) {
  const probe = document.getElementById('probe');
  probe.style.color = value.startsWith('--') ? `var(${value})` : value;
  return getComputedStyle(probe).color;
}

/** In the page: the toast showing `message`, and what it draws. */
function readToast(message) {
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
async function ringAnimations(message) {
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
function holdRing({ message, time }) {
  const toast = [...document.querySelectorAll('.muxui-toast')].find((node) => node.querySelector('.muxui-toast__message').textContent === message);
  return [...toast.querySelectorAll('.muxui-toast__time-arc')].map((arc) => {
    const [animation] = arc.getAnimations();
    animation.pause();
    animation.currentTime = time;
    const [a, b] = new DOMMatrixReadOnly(getComputedStyle(arc).transform).toFloat64Array();
    return Math.round(((Math.atan2(b, a) * 180) / Math.PI + 360) % 360);
  });
}

// One server, and one browser per engine, for the whole file; each test opens its own page.
let server;
const browsers = new Map();
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], pages: { '/toast.html': page }, modules: { '/toast-status-entry.mjs': entry } });
});
after(async () => {
  await Promise.all([...browsers.values()].map(async (browser) => (await browser).close()));
  await server?.close();
});

async function withPage(engine, run, { media, max = 10 } = {}) {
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
async function addVariants(tab, duration) {
  await tab.evaluate(({ variants, duration }) => {
    for (const [variant, { title, message }] of Object.entries(variants).reverse()) window.toast.add(message, { variant, title, duration });
  }, { variants, duration });
  await tab.waitForFunction((count) => document.querySelectorAll('.muxui-toast:not([data-muxui-toast-paused])').length === count, Object.keys(variants).length);
}

for (const engine of browserEngines()) {
  test(`each Toast variant draws its tint, border, icon and ring in the status colours, at contrast, in light and dark in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await addVariants(tab, 600_000);
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const [variant, expected] of Object.entries(variants)) {
          const at = `${scheme} ${variant}`;
          const running = await tab.evaluate(readToast, expected.message);
          const tokens = {};
          for (const name of ['accent', 'tint', 'edge']) tokens[name] = await tab.evaluate(resolveColor, expected[name]);
          tokens.muted = await tab.evaluate(resolveColor, '--muxui-semantic-content-muted');

          // B, tinted: the status tint over the opaque fill, a 1px border at 20% of the status colour all round, and no start edge.
          const fill = parseColor(running.fill);
          assert.equal(fill.a, 1, `${at}: the fill is opaque`);
          const tint = running.tint.match(/rgba?\([^)]*\)|color\([^)]*\)/gu);
          assert.ok(tint?.length === 2, `${at}: a one-colour tint, ${running.tint}`);
          sameColor(tint[0], tokens.tint, `${at} tint`);
          assert.deepEqual(running.borderWidths, ['1px', '1px', '1px', '1px'], `${at}: a 1px border all round`);
          for (const side of running.borders) sameColor(side, tokens.edge, `${at} border`);
          sameColor(running.icon, tokens.accent, `${at} icon`);
          sameColor(running.ring.top, tokens.accent, `${at} running ring`);
          sameColor(running.ring.left, 'rgba(0, 0, 0, 0)', `${at} the arc's open side`);

          // The 20px icon sits centred on the first line of the title, or of the message when there is no title.
          assert.deepEqual([running.glyph.width, running.glyph.height], [20, 20], `${at}: a 20px icon`);
          assert.ok(Math.abs(running.glyph.centre - running.firstLineCentre) <= 0.5, `${at}: the icon centres on the first line (${running.glyph.centre} against ${running.firstLineCentre})`);
          // Without a title, the icon, the message's first line and the dismiss button share one centre line; with one,
          // the icon keeps to the title's line, above the button's centre.
          const offset = running.dismissCentre - running.firstLineCentre;
          if (running.hasTitle) assert.ok(offset > 4, `${at}: the title's line sits above the dismiss button's centre (${offset})`);
          else assert.ok(Math.abs(offset) <= 0.5, `${at}: the message's first line centres on the dismiss button (${offset})`);

          const ground = over(parseColor(tint[0]), fill);
          const ratios = {
            message: contrastRatio(parseColor(running.message), ground),
            icon: contrastRatio(parseColor(running.icon), ground),
            ring: contrastRatio(parseColor(running.ring.top), ground),
            paused: contrastRatio(parseColor(tokens.muted), ground),
          };
          if (running.title) ratios.title = contrastRatio(parseColor(running.title), ground);
          for (const [part, ratio] of Object.entries(ratios)) {
            const need = part === 'title' || part === 'message' ? 4.5 : 3;
            assert.ok(ratio >= need, `${at} ${part}: ${ratio.toFixed(2)}:1, needs ${need}:1`);
          }
        }
        // Held by the pointer, every ring turns to the muted text colour.
        await tab.locator('.muxui-toast').first().hover();
        await tab.waitForFunction(() => [...document.querySelectorAll('.muxui-toast')].every((node) => node.hasAttribute('data-muxui-toast-paused-by-user')));
        const muted = await tab.evaluate(resolveColor, '--muxui-semantic-content-muted');
        for (const { message } of Object.values(variants)) sameColor((await tab.evaluate(readToast, message)).ring.top, muted, `${scheme} paused ring`);
        await tab.mouse.move(630, 360);
        await tab.waitForFunction(() => document.querySelectorAll('.muxui-toast[data-muxui-toast-paused]').length === 0);
      }
    });
  });

  test(`a Toast's ring holds exactly while its timer is paused, by hover, focus or its entry, and goes on from the time left in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await tab.evaluate(() => window.toast.add('Timed', { duration: 600_000 }));
      // The entry holds the timer, and the toast reaches the page already paused.
      await tab.waitForFunction(() => document.querySelector('.muxui-toast') && !document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused'));
      assert.deepEqual(await tab.evaluate(() => window.firstSeen.Timed), { paused: true, byUser: false, exiting: false }, 'the first commit carries the entry hold, which is not the user\'s');
      // Through the entry the ring stays in its status colour: grey is only for a hold by hover or focus.
      const accent = await tab.evaluate(resolveColor, '--muxui-semantic-content-secondary');
      const entry = await tab.evaluate(() => window.entryRings.Timed ?? []);
      assert.ok(entry.length > 0, 'the entry hold was seen');
      for (const { colour } of entry) sameColor(colour, accent, 'the ring during the entry');
      const muted = await tab.evaluate(resolveColor, '--muxui-semantic-content-muted');
      const advanced = async (from) => tab.waitForFunction(({ from }) => {
        const arc = document.querySelector('.muxui-toast__time-half--end > .muxui-toast__time-arc');
        return Number(arc.getAnimations()[0].currentTime) > from;
      }, { from });
      await advanced(0);
      assert.deepEqual((await tab.evaluate(ringAnimations, 'Timed')).map(({ playState }) => playState), ['running', 'running']);

      const holds = async (cause, pause, resume) => {
        const timeouts = await tab.evaluate(() => window.timerDelays.length);
        await pause();
        await tab.waitForFunction(() => document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused-by-user'));
        const held = await tab.evaluate(ringAnimations, 'Timed');
        const holding = await tab.evaluate(readToast, 'Timed');
        assert.equal(holding.paused, true, `${cause} pauses the timer`);
        sameColor(holding.ring.top, muted, `${cause}: the held ring is grey`);
        assert.deepEqual(held.map(({ playState }) => playState), ['paused', 'paused'], `${cause} pauses both halves`);
        // Several frames later the paused ring has not moved.
        await tab.evaluate(() => new Promise((resolve) => { let frames = 6; const tick = () => (--frames ? requestAnimationFrame(tick) : resolve()); requestAnimationFrame(tick); }));
        assert.deepEqual((await tab.evaluate(ringAnimations, 'Timed')).map(({ currentTime }) => currentTime), held.map(({ currentTime }) => currentTime), `${cause}: the ring holds`);
        await resume();
        await tab.waitForFunction(() => !document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused'));
        sameColor((await tab.evaluate(readToast, 'Timed')).ring.top, accent, `${cause} ends and the ring takes its colour back`);
        await advanced(held[0].currentTime);
        const resumed = await tab.evaluate(ringAnimations, 'Timed');
        assert.deepEqual(resumed.map(({ playState }) => playState), ['running', 'running'], `${cause} ends and the ring runs`);
        assert.ok(resumed[0].currentTime > held[0].currentTime && resumed[0].currentTime < held[0].currentTime + 5_000, `${cause}: the ring goes on from where it held, ${held[0].currentTime} then ${resumed[0].currentTime}`);
        // The timer resumed with the time left the held ring showed: its new timeout is the duration less the ring's time.
        await tab.waitForFunction((count) => window.timerDelays.length > count, timeouts);
        const timeLeft = await tab.evaluate(() => window.timerDelays.at(-1));
        assert.ok(Math.abs(timeLeft - (600_000 - held[0].currentTime)) < 1_000, `${cause}: the timer resumes with ${timeLeft} ms left, the ring with ${600_000 - held[0].currentTime}`);
      };
      await holds('hover', () => tab.locator('.muxui-toast').hover(), () => tab.mouse.move(630, 360));
      await holds('focus', () => tab.locator('.muxui-toast').focus(), () => tab.locator('#outside').focus());
    });
  });

  test(`under reduced motion a Toast's ring drops once a second and keeps its duration in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await tab.evaluate(() => window.toast.add('Reduced', { duration: 5_000 }));
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-motion-reduced]:not([data-muxui-toast-paused])'));
      // Hold the timer, so the 5 s toast stays while its steps are read.
      await tab.locator('.muxui-toast').hover();
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-paused-by-user]'));
      // Exempt from the 1ms settle: each half keeps its own duration and steps.
      const [end, start] = await tab.evaluate(ringAnimations, 'Reduced');
      assert.deepEqual([end.duration, end.delay, start.duration, start.delay], ['3s', '0s', '2s', '3s']);
      assert.match(end.timing, /^steps\(3(, end| ,jump-end|, jump-end)?\)$/u);
      assert.match(start.timing, /^steps\(2(, end|, jump-end)?\)$/u);
      // Held at each second: the gap grows clockwise from 12 o'clock, 60° a second in the end half, then 90° in the start half.
      const angles = [];
      for (const time of [0, 999, 1000, 2500, 3000, 3999, 4000, 4999, 5000]) angles.push([time, await tab.evaluate(holdRing, { message: 'Reduced', time })]);
      assert.deepEqual(angles, [
        [0, [45, 225]], [999, [45, 225]], [1000, [105, 225]], [2500, [165, 225]], [3000, [225, 225]],
        [3999, [225, 225]], [4000, [225, 315]], [4999, [225, 315]], [5000, [225, 45]],
      ]);
    }, { media: { reducedMotion: 'reduce' } });
  });

  test(`the dismiss button is round while its ring shows, and keeps its shape without one in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      await tab.evaluate(() => {
        window.toast.add('Stays', { variant: 'danger' });
        window.toast.add('Zero', { duration: 0 });
        window.toast.add('Ringed', { duration: 600_000 });
      });
      await tab.waitForFunction(() => document.querySelectorAll('.muxui-toast:not([data-muxui-toast-paused])').length === 3);
      const ringed = await tab.evaluate(readToast, 'Ringed');
      const optionRadius = await tab.evaluate(() => {
        const probe = document.getElementById('probe');
        probe.style.borderRadius = 'var(--muxui-semantic-shape-option-radius)';
        return getComputedStyle(probe).borderTopLeftRadius;
      });
      assert.equal(ringed.dismissRadius, '50%');
      assert.equal(ringed.dismissSize[0], ringed.dismissSize[1], 'the dismiss button is square, so 50% is a circle');
      for (const message of ['Stays', 'Zero']) {
        const plain = await tab.evaluate(readToast, message);
        assert.equal(plain.ring, null, `${message}: no ring`);
        assert.equal(plain.dismissRadius, optionRadius, `${message}: the dismiss button keeps its option radius`);
      }
      // The hover fill and the focus ring are drawn on the round box.
      const dismiss = tab.locator('.muxui-toast', { hasText: 'Ringed' }).locator('.muxui-toast__dismiss');
      await dismiss.hover();
      await tab.waitForFunction(() => getComputedStyle([...document.querySelectorAll('.muxui-toast__dismiss')].find((node) => node.querySelector('.muxui-toast__time'))).backgroundColor !== 'rgba(0, 0, 0, 0)');
      await tab.mouse.move(630, 360);
      // Keyboard focus moves from the toast to its dismiss button.
      await tab.locator('.muxui-toast', { hasText: 'Ringed' }).focus();
      await tab.keyboard.press('Tab');
      const focused = await tab.evaluate(() => {
        const node = document.activeElement;
        return { ringed: Boolean(node?.matches('.muxui-toast__dismiss') && node.querySelector('.muxui-toast__time')), shadow: getComputedStyle(node).boxShadow, radius: getComputedStyle(node).borderTopLeftRadius };
      });
      assert.equal(focused.ringed, true, 'the ringed dismiss button has focus');
      assert.notEqual(focused.shadow, 'none', 'the focus ring shows');
      assert.equal(focused.radius, '50%');

      // Dismissed while paused, the ring stays grey through the exit, though the region's hover ends under it.
      await tab.evaluate(() => {
        window.exitPaused = [];
        new MutationObserver(() => {
          const node = document.querySelector('.muxui-toast[data-muxui-toast-exiting]');
          if (node) window.exitPaused.push(node.hasAttribute('data-muxui-toast-paused-by-user'));
        }).observe(document.body, { subtree: true, attributes: true, childList: true });
      });
      await dismiss.click();
      await tab.waitForFunction(() => window.exitPaused.length > 0 && !document.querySelector('.muxui-toast[data-muxui-toast-exiting]'));
      assert.deepEqual([...new Set(await tab.evaluate(() => window.exitPaused))], [true], 'the exiting toast stays held, and grey');

      // Removed during its entry, a toast leaves with its ring held in its status colour, never grey.
      await tab.mouse.move(630, 360);
      await tab.evaluate(() => {
        const key = window.toast.add('Gone', { duration: 600_000 });
        requestAnimationFrame(() => window.toast.remove(key));
      });
      await tab.waitForFunction(() => window.entryRings.Gone?.some(({ exiting }) => exiting) && ![...document.querySelectorAll('.muxui-toast')].some((node) => node.textContent.includes('Gone')));
      const accent = await tab.evaluate(resolveColor, '--muxui-semantic-content-secondary');
      const gone = await tab.evaluate(() => window.entryRings.Gone);
      assert.equal(await tab.evaluate(() => window.firstSeen.Gone.byUser), false);
      for (const { colour } of gone) sameColor(colour, accent, 'a toast leaving during its entry');
    });
  });

  test(`under forced colours a Toast drops its tint and draws its ring in system colours in ${engine}`, { timeout: 120_000, skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    await withPage(engine, async (tab) => {
      await addVariants(tab, 600_000);
      const system = {};
      for (const name of ['CanvasText', 'GrayText']) system[name] = await tab.evaluate(resolveColor, name);
      for (const { message } of Object.values(variants)) {
        const toast = await tab.evaluate(readToast, message);
        assert.equal(toast.tint, 'none', `${message}: no tint`);
        for (const side of toast.borders) sameColor(side, system.CanvasText, `${message} border`);
        sameColor(toast.icon, system.CanvasText, `${message} icon`);
        sameColor(toast.ring.top, system.CanvasText, `${message} ring`);
        sameColor(toast.ring.right, system.CanvasText, `${message} ring`);
        for (const side of [toast.ring.bottom, toast.ring.left, toast.ring.track]) sameColor(side, 'rgba(0, 0, 0, 0)', `${message}: the open sides and the track stay transparent`);
      }
      await tab.locator('.muxui-toast').first().hover();
      await tab.waitForFunction(() => [...document.querySelectorAll('.muxui-toast')].every((node) => node.hasAttribute('data-muxui-toast-paused-by-user')));
      for (const { message } of Object.values(variants)) sameColor((await tab.evaluate(readToast, message)).ring.top, system.GrayText, `${message} paused ring`);
      // No outline draws a full circle under the ring, and keyboard focus still draws its outline.
      for (const { message } of Object.values(variants)) assert.match((await tab.evaluate(readToast, message)).dismissOutline, /^none /u, `${message}: no outline under the ring`);
      const first = tab.locator('.muxui-toast').first();
      await first.focus();
      await tab.keyboard.press('Tab');
      assert.equal(await tab.evaluate(() => document.activeElement.matches('.muxui-toast__dismiss')), true);
      assert.equal(await tab.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid', 'the focus outline shows');
    }, { media: { forcedColors: 'active' } });
  });

  test(`a toast leaving while another arrives keeps a surviving toast in place, and its ring running, in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      // Newest first: Third, Second, First. Third and First leave together while Fourth arrives; Second survives.
      await tab.evaluate(() => {
        window.keys = Object.fromEntries(['First', 'Second', 'Third'].map((message) => [message, window.toast.add(message, { duration: 600_000 })]));
      });
      await tab.waitForFunction(() => document.querySelectorAll('.muxui-toast:not([data-muxui-toast-paused])').length === 3);
      const survivor = () => [...document.querySelectorAll('.muxui-toast')].find((node) => node.textContent.includes('Second'));
      await tab.waitForFunction((find) => Number(new Function(`return (${find})`)()().querySelector('.muxui-toast__time-arc').getAnimations()[0].currentTime) > 300, survivor.toString());
      const result = await tab.evaluate(async (find) => {
        const node = new Function(`return (${find})`)()();
        const [animation] = node.querySelector('.muxui-toast__time-arc').getAnimations();
        let moved = false;
        new MutationObserver((records) => {
          if (records.some((record) => [...record.removedNodes].some((removed) => removed === node || removed.contains(node)))) moved = true;
        }).observe(document.body, { childList: true, subtree: true });
        const before = Number(animation.currentTime);
        window.toast.remove(window.keys.Third);
        window.toast.remove(window.keys.First);
        window.toast.add('Fourth', { duration: 600_000 });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const [now] = node.querySelector('.muxui-toast__time-arc').getAnimations();
        return {
          before,
          after: Number(now.currentTime),
          same: now === animation,
          moved,
          order: [...document.querySelectorAll('.muxui-toast')].map((each) => `${each.querySelector('.muxui-toast__message').textContent}${each.hasAttribute('data-muxui-toast-exiting') ? ' leaving' : ''}`),
        };
      }, survivor.toString());
      assert.equal(result.moved, false, 'the surviving toast is not moved');
      assert.equal(result.same, true, 'its ring keeps the same animation');
      assert.ok(result.after >= result.before, `its ring goes on: ${result.before} then ${result.after}`);
      assert.deepEqual(result.order, ['Fourth', 'Third leaving', 'Second', 'First leaving']);
    });
  });

  test(`F6 moves focus to the toast region whenever a toast shows, also after the list empties and fills again in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      for (const round of ['first', 'second']) {
        await tab.locator('#outside').focus();
        const key = await tab.evaluate((message) => window.toast.add(message, { duration: 0 }), round);
        await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'));
        assert.equal(await tab.evaluate(() => document.querySelector('.muxui-toast__region').getAttribute('aria-label')), 'Notifications', `${round}: the region is named while it shows a toast`);
        await tab.keyboard.press('F6');
        await tab.waitForFunction(() => document.activeElement?.closest('.muxui-toast__region'));
        // Empty the list: the region and its landmark go with the last toast, and while it leaves it keeps its name.
        await tab.locator('#outside').focus();
        await tab.evaluate((key) => window.toast.remove(key), key);
        const leaving = await tab.evaluate(() => document.querySelector('.muxui-toast__region')?.getAttribute('aria-label') ?? null);
        assert.ok(leaving === null || leaving === 'Notifications', `${round}: a region with a node keeps its name (${leaving})`);
        await tab.waitForFunction(() => !document.querySelector('.muxui-toast') && !document.querySelector('.muxui-toast__region'));
      }
    });
  });

  test(`F6 still reaches the region after the last toast leaves while the region has focus, or while it exits, in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      const reachByF6 = async (label) => {
        await tab.locator('#outside').focus();
        const key = await tab.evaluate((message) => window.toast.add(message, { duration: 0 }), label);
        await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'));
        await tab.keyboard.press('F6');
        await tab.waitForFunction(() => document.activeElement?.closest('.muxui-toast__region'), undefined, { timeout: 5_000 });
        return key;
      };
      // A: focus is in the region when the app removes the last toast.
      const first = await reachByF6('A');
      await tab.evaluate((key) => window.toast.remove(key), first);
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      // B: F6 lands while the last toast is leaving.
      await tab.locator('#outside').focus();
      const second = await tab.evaluate(() => window.toast.add('B', { duration: 0 }));
      await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'));
      await tab.evaluate((key) => window.toast.remove(key), second);
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-exiting]'));
      await tab.keyboard.press('F6');
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      // After both, a new toast is reached by F6 again.
      await reachByF6('After');
    });
  });

  test(`a toast that leaves at once while the pointer holds the region leaves no pause behind: the next toast times out in ${engine}`, { timeout: 120_000 }, async () => {
    await withPage(engine, async (tab) => {
      // remove() while hovered: the toast exits, and the next one times out.
      const key = await tab.evaluate(() => window.toast.add('Held', { duration: 600_000 }));
      await tab.locator('.muxui-toast').hover();
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-paused-by-user]'));
      await tab.evaluate((key) => window.toast.remove(key), key);
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      await tab.mouse.move(630, 360);
      await tab.evaluate(() => window.toast.add('Between', { duration: 1_000 }));
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast'), undefined, { timeout: 15_000 });
      // Unmounting a declarative Toast removes it without an exit, so the region goes while the pointer is still on it.
      await tab.evaluate(() => window.setDeclarative(true));
      await tab.locator('.muxui-toast').hover();
      await tab.waitForFunction(() => document.querySelector('.muxui-toast[data-muxui-toast-paused-by-user]'));
      await tab.evaluate(() => window.setDeclarative(false));
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast__region'));
      await tab.mouse.move(630, 360);
      await tab.evaluate(() => window.toast.add('Next', { duration: 1_000 }));
      await tab.waitForFunction(() => document.querySelector('.muxui-toast:not([data-muxui-toast-paused])'), undefined, { timeout: 5_000 });
      assert.equal(await tab.evaluate(() => document.querySelector('.muxui-toast').hasAttribute('data-muxui-toast-paused-by-user')), false, 'the next ring is not grey');
      await tab.waitForFunction(() => !document.querySelector('.muxui-toast'), undefined, { timeout: 15_000 });
    });
  });

  for (const max of [1, 3]) {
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
}
