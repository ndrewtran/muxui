import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateSync } from 'node:zlib';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Avatar } from '../../src/supplemental/avatar.ts';
import { AvatarSizes } from '../fixtures/avatar-size-browser-entry.mjs';
import { ImageAvatarConsumerFixture } from '../fixtures/image-avatar-consumer-fixture.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

function contrastRatio(first, second) {
  const parse = (value) => {
    const channels = value.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/u);
    assert.ok(channels, `expected an sRGB computed color, got ${value}`);
    return channels.slice(1, 4).map(Number).map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
  };
  const luminance = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const firstLuminance = luminance(parse(first));
  const secondLuminance = luminance(parse(second));
  return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

// Reads one screenshot pixel; a 1x1 PNG row is a filter byte then RGBA, and
// every PNG filter leaves the first pixel of the first row unchanged.
async function pixelAt(page, x, y) {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const [, red, green, blue] = inflateSync(Buffer.concat(chunks));
  return `rgb(${red}, ${green}, ${blue})`;
}

// Runs in the page: the avatar's translucent disc composited over every background
// from the root down (over white, as the page is drawn), the surface behind it, and
// its initials' colour, all as rgb() strings.
function avatarColors(node) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = (colors) => {
    context.clearRect(0, 0, 1, 1);
    for (const color of ['white', ...colors]) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return `rgb(${red}, ${green}, ${blue})`;
  };
  const ground = [];
  for (let parent = node.parentElement; parent; parent = parent.parentElement) ground.unshift(getComputedStyle(parent).backgroundColor);
  const style = getComputedStyle(node);
  return { disc: paint([...ground, style.backgroundColor]), ground: paint(ground), color: style.color };
}

// Two rgb() strings within two channel steps, the rounding between a canvas and a screenshot.
function near(first, second) {
  const channels = (value) => value.match(/\d+/gu).map(Number);
  const [left, right] = [channels(first), channels(second)];
  return left.every((channel, index) => Math.abs(channel - right[index]) <= 2);
}

// What the avatar paints: each part's computed display, and the colour drawn
// near the left edge (clear of fallback text) compared with the composited disc.
async function avatarPaint(page, selector, imageColor) {
  const avatar = page.locator(selector).first();
  const state = await avatar.evaluate((node) => {
    const display = (name) => getComputedStyle(node.querySelector(`.muxui-avatar__${name}`)).display;
    const box = node.getBoundingClientRect();
    return {
      image: display('image'),
      fallback: display('fallback'),
      x: Math.round(box.left + Math.max(3, box.width * 0.12)),
      y: Math.round(box.top + box.height / 2),
    };
  });
  const { disc } = await avatar.evaluate(avatarColors);
  const pixel = await pixelAt(page, state.x, state.y);
  const drawn = pixel === imageColor ? 'image' : near(pixel, disc) ? 'surface' : pixel;
  return { image: state.image, fallback: state.fallback, drawn };
}

const teal = 'rgb(0, 128, 128)';
const black = 'rgb(0, 0, 0)';
const square = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="teal"/></svg>';

async function loadRecoverHydrate(engine) {
  // /slow-* responses wait here until released, so loading states are observable.
  const heldSources = [];
  const releaseSlowSources = () => heldSources.splice(0).forEach((release) => release());
  // A linked stylesheet lets the no-JavaScript pass paint with Mux styles.
  // The page paints the canvas surface, which the avatar's translucent disc tints.
  const html = pageShell({ head: '<link rel="stylesheet" href="/packages/react/generated/styles.css">', bodyAttributes: 'style="background:var(--muxui-semantic-surface-canvas)"', body: `<div id="root">${renderToString(React.createElement(ImageAvatarConsumerFixture))}</div>`, entry: '/packages/react/test/fixtures/image-avatar-browser-entry.mjs' });
  const { url, close } = await startServer({
    root: 'repository',
    entries: ['packages/react/test/fixtures/image-avatar-browser-entry.mjs'],
    pages: { '/image-avatar.html': html },
    middleware(request, response, next) {
      if (request.url?.startsWith('/slow-')) {
        heldSources.push(() => {
          response.setHeader('content-type', 'image/svg+xml');
          response.end(square);
        });
        return undefined;
      }
      if (!request.url?.startsWith('/missing-')) return next();
      response.statusCode = 404;
      response.end();
      return undefined;
    },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (message.text().includes('Failed to load resource: the server responded with a status of 404')) return;
      errors.push(message.text());
    });
    // Held /slow-* images keep the page from reaching load or network idle.
    await page.goto(`${url}/image-avatar.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.imageAvatarReady === 'true');

    // Loading: the stacked image is unpainted, so the fallback shows; the root carries the alt name.
    const slowAvatar = page.locator('#slow-avatar');
    assert.equal(await slowAvatar.getAttribute('data-muxui-image-state'), 'loading');
    assert.deepEqual(await avatarPaint(page, '#slow-avatar', teal), { image: 'block', fallback: 'grid', drawn: 'surface' });
    assert.equal(await slowAvatar.getAttribute('role'), 'img');
    assert.equal(await slowAvatar.getAttribute('aria-label'), 'Sam avatar');

    // A square source in a 320x180 box keeps the declared box before and after load.
    const fitImage = page.locator('#fit-image');
    const fitBox = () => fitImage.evaluate((node) => {
      const { width, height } = node.getBoundingClientRect();
      return { width, height, objectFit: getComputedStyle(node).objectFit, natural: node.naturalWidth };
    });
    assert.deepEqual(await fitBox(), { width: 320, height: 180, objectFit: 'cover', natural: 0 });
    releaseSlowSources();
    await page.waitForFunction(() => document.querySelector('#fit-image')?.naturalWidth === 200);
    assert.deepEqual(await fitBox(), { width: 320, height: 180, objectFit: 'cover', natural: 200 });

    // A consumer class can still set aspect-ratio over the declared ratio.
    await page.addStyleTag({ content: '.consumer-square { aspect-ratio: 1 / 1; }' });
    assert.deepEqual(await page.locator('#class-ratio-image').evaluate((node) => {
      const { width, height } = node.getBoundingClientRect();
      return { width, height };
    }), { width: 320, height: 320 });

    await page.waitForFunction(() => document.querySelector('#slow-avatar')?.getAttribute('data-muxui-image-state') === 'loaded');
    assert.deepEqual(await avatarPaint(page, '#slow-avatar', teal), { image: 'block', fallback: 'none', drawn: 'image' });
    assert.equal(await slowAvatar.getAttribute('role'), null);
    assert.equal(await slowAvatar.locator('img').getAttribute('aria-hidden'), null);

    // A source change after load returns to the fallback until the new source loads.
    await page.evaluate(() => window.__muxuiSlowAvatarSwitch('/slow-avatar-next.svg'));
    await page.waitForFunction(() => document.querySelector('#slow-avatar')?.getAttribute('data-muxui-image-state') === 'loading');
    assert.deepEqual(await avatarPaint(page, '#slow-avatar', teal), { image: 'block', fallback: 'grid', drawn: 'surface' });
    assert.equal(await slowAvatar.getAttribute('aria-label'), 'Sam avatar');
    releaseSlowSources();
    await page.waitForFunction(() => document.querySelector('#slow-avatar')?.getAttribute('data-muxui-image-state') === 'loaded');
    assert.deepEqual(await avatarPaint(page, '#slow-avatar', teal), { image: 'block', fallback: 'none', drawn: 'image' });

    const image = page.locator('#image-case .muxui-image').first();
    const avatar = page.locator('#avatar-case .muxui-avatar').first();
    await page.waitForFunction(() => document.querySelector('#image-case .muxui-image')?.hasAttribute('data-muxui-fallback'));
    await page.waitForFunction(() => document.querySelector('#avatar-case .muxui-avatar')?.getAttribute('data-muxui-image-state') === 'error');
    assert.equal(await image.getAttribute('alt'), 'Workspace logo');
    assert.equal(await image.getAttribute('data-muxui-fallback'), '');
    assert.equal(await image.getAttribute('src'), 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="8" height="8"%3E%3Crect width="8" height="8" fill="black"/%3E%3C/svg%3E');
    assert.equal(await page.locator('#image-errors').textContent(), '0');
    assert.equal(await page.locator('#image-loads').textContent(), '1');
    assert.equal(await avatar.getAttribute('data-muxui-image-state'), 'error');
    assert.equal(await avatar.locator('.muxui-avatar__image').getAttribute('hidden'), '');
    assert.equal(await avatar.locator('.muxui-avatar__fallback').getAttribute('hidden'), null);
    // Failed: only the fallback is drawn.
    assert.deepEqual(await avatarPaint(page, '#avatar-case .muxui-avatar', teal), { image: 'none', fallback: 'grid', drawn: 'surface' });
    assert.equal(await avatar.getAttribute('role'), 'img');
    assert.equal(await avatar.getAttribute('aria-label'), 'Alex avatar');
    assert.equal(await page.locator('#avatar-errors').textContent(), '0');
    // The theme switches on the scheme attribute, not the media query.
    const schemeColors = {};
    for (const colorScheme of ['light', 'dark']) {
      await page.evaluate((scheme) => { document.documentElement.dataset.muxuiColorScheme = scheme; }, colorScheme);
      const colors = await page.locator('#avatar-case .muxui-avatar').first().evaluate(avatarColors);
      schemeColors[colorScheme] = colors;
      assert.notEqual(colors.disc, colors.ground, `${colorScheme} avatar disc should show against the page`);
      assert.ok(
        contrastRatio(colors.disc, colors.color) >= 4.5,
        `${colorScheme} avatar fallback foreground/disc must meet 4.5:1 contrast (${colors.color} on ${colors.disc})`,
      );
    }
    assert.notEqual(schemeColors.dark.disc, schemeColors.light.disc, 'the dark pass paints the dark disc');
    await page.evaluate(() => { delete document.documentElement.dataset.muxuiColorScheme; });
    const cachedImage = page.locator('#cached-image');
    await page.waitForFunction(() => document.querySelector('#cached-avatar')?.getAttribute('data-muxui-image-state') === 'loaded');
    assert.equal(await cachedImage.getAttribute('alt'), 'Cached workspace logo');
    assert.equal(await cachedImage.evaluate((node) => node.complete && node.naturalWidth > 0), true);
    assert.equal(await page.locator('#cached-avatar').getAttribute('data-muxui-image-state'), 'loaded');
    // Loaded: the image is drawn and the hidden fallback is not painted over it.
    assert.deepEqual(await avatarPaint(page, '#cached-avatar', black), { image: 'block', fallback: 'none', drawn: 'image' });
    // The image's stacking stays inside the avatar: a later positioned layer with no z-index covers the loaded picture.
    await page.waitForFunction(() => document.querySelector('#covered-avatar')?.getAttribute('data-muxui-image-state') === 'loaded');
    const covered = await page.locator('#covered-avatar').evaluate((node) => {
      const box = node.getBoundingClientRect();
      return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
    });
    assert.equal(await pixelAt(page, covered.x, covered.y), 'rgb(255, 255, 255)', 'the covering layer paints over the avatar image');

    await page.evaluate(() => window.__muxuiImageAvatarSwitch());
    await page.waitForFunction(() => document.querySelector('#image-case .muxui-image')?.getAttribute('data-muxui-fallback') === null);
    await page.waitForFunction(() => document.querySelector('#avatar-case .muxui-avatar')?.getAttribute('data-muxui-image-state') === 'loaded');
    assert.equal(await avatar.getAttribute('role'), null);
    assert.equal(await avatar.getAttribute('aria-label'), null);
    assert.equal((await avatarPaint(page, '#avatar-case .muxui-avatar', 'rgb(255, 255, 255)')).drawn, 'image');
    await page.waitForFunction(() => document.querySelector('#image-loads')?.textContent === '2');
    await page.waitForFunction(() => document.querySelector('#avatar-loads')?.textContent === '1');
    assert.equal(await page.locator('#image-errors').textContent(), '0');
    assert.equal(await page.locator('#avatar-errors').textContent(), '0');

    assert.deepEqual(errors, [], errors.join('\n'));

    // Without JavaScript, server markup still paints a cached image over its fallback.
    const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 900, height: 900 } });
    const staticPage = await noScript.newPage();
    await staticPage.goto(`${url}/image-avatar.html`, { waitUntil: 'domcontentloaded' });
    // Firefox runs no page.waitForFunction predicate with JavaScript off, so Node polls the image through the locator.
    const staticImage = staticPage.locator('#cached-avatar img');
    for (const start = Date.now(); !(await staticImage.evaluate((node) => node.complete)); await delay(50)) {
      assert.ok(Date.now() - start < 10_000, 'the cached avatar image completes without JavaScript');
    }
    assert.equal(await staticPage.locator('#cached-avatar').getAttribute('data-muxui-image-state'), 'loading');
    assert.deepEqual(await avatarPaint(staticPage, '#cached-avatar', black), { image: 'block', fallback: 'grid', drawn: 'image' });
    await noScript.close();
  } finally {
    releaseSlowSources();
    await browser?.close();
    await close();
  }
}

for (const engine of browserEngines()) {
  // WebKit's first screenshot of this page waits for its web fonts and times out, on macOS and Linux alike.
  const skip = engine === 'webkit' && 'WebKit\'s first screenshot here times out waiting for fonts';
  test(`Image and Avatar load, recover, preserve native callbacks, and hydrate in light/dark themes in ${engine}`, { timeout: 90_000, skip }, () => loadRecoverHydrate(engine));
}

// Server markup only. The 1.5 line height stands in for a host's taller
// inherited line, which a 20px avatar must still fit and centre.
const small = { inlineSize: 20, blockSize: 20 };
const fallbackSizes = [['small-a', 'A', small], ['small-ab', 'AB', small], ['md-a', 'A', {}]];
const fallbackPage = pageShell({
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  body: renderToString(React.createElement('div', { style: { display: 'flex', gap: 8 } },
    ...fallbackSizes.map(([id, text, size]) => React.createElement(Avatar.Root, { key: id, id, style: { ...size, lineHeight: 1.5 } }, React.createElement(Avatar.Fallback, null, text))))),
});

for (const engine of browserEngines()) {
  test(`Avatar fallback fills the avatar and centres its text below the sm size in ${engine}`, { timeout: 60_000 }, async () => {
    const server = await startServer({ entries: [], pages: { '/avatar-fallback.html': fallbackPage } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage();
      await page.goto(`${server.url}/avatar-fallback.html`, { waitUntil: 'load' });
      await page.locator('#md-a').waitFor();
      await awaitFontsAndFrames(page);
      const gaps = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => {
        const avatar = document.getElementById(id);
        const fallback = avatar.querySelector('.muxui-avatar__fallback');
        const range = document.createRange();
        range.selectNodeContents(fallback);
        const [a, f, t] = [avatar.getBoundingClientRect(), fallback.getBoundingClientRect(), range.getBoundingClientRect()];
        return [id, { lineHeight: getComputedStyle(fallback).lineHeight, box: [f.width - a.width, f.height - a.height], top: t.top - a.top, bottom: a.bottom - t.bottom, left: t.left - a.left, right: a.right - t.right }];
      })), fallbackSizes.map(([id]) => id));
      for (const [id, gap] of Object.entries(gaps)) {
        assert.ok(Number.parseFloat(gap.lineHeight) > 19, `${id} should inherit the taller line`);
        assert.deepEqual(gap.box, [0, 0], `${id} fallback should match the avatar box`);
      }
      // Engines place a text range a little off its line's centre, so compare the
      // small avatar's vertical offset with md's rather than with zero.
      const offset = (gap) => gap.top - gap.bottom;
      assert.ok(Math.abs(offset(gaps['small-a']) - offset(gaps['md-a'])) < 0.5, JSON.stringify(gaps));
      assert.ok(Math.abs(gaps['small-ab'].left - gaps['small-ab'].right) < 0.5, JSON.stringify(gaps['small-ab']));
      assert.ok(gaps['small-ab'].left > 0, 'two letters stay inside a 20px avatar');
    } finally {
      try {
        await browser?.close();
      } finally {
        await server.close();
      }
    }
  });
}

// The page's own media query sets --profile-avatar, as an app's stylesheet would.
const sizesPage = pageShell({
  head: '<link rel="stylesheet" href="/generated/styles.css"><style>:root { --profile-avatar: 6rem } @media (max-width: 30rem) { :root { --profile-avatar: 3.5rem } }</style>',
  body: `<div id="root">${renderToString(React.createElement(AvatarSizes))}</div>`,
  entry: '/test/fixtures/avatar-size-browser-entry.mjs',
});

// Runs in the page: each avatar's box and type, how far its initials sit from the centre, and how far they reach in the disc.
function readAvatarSizes() {
  const near = (value) => Math.round(value * 100) / 100;
  return Object.fromEntries([...document.querySelectorAll('[id^="initials-"], [id^="nested-"]')].map((avatar) => {
    const fallback = avatar.querySelector('.muxui-avatar__fallback');
    const style = getComputedStyle(fallback);
    const range = document.createRange();
    range.selectNodeContents(fallback);
    const [box, text] = [avatar.getBoundingClientRect(), range.getBoundingClientRect()];
    const image = document.getElementById(avatar.id.replace('initials', 'image'))?.querySelector('img');
    const [frame, picture] = [image?.parentElement.getBoundingClientRect(), image?.getBoundingClientRect()];
    return [avatar.id.replace('initials-', ''), {
      drawn: [box.width, box.height, near(Number.parseFloat(style.fontSize)), near(Number.parseFloat(style.lineHeight))],
      off: [text.left + text.width / 2 - box.left - box.width / 2, text.top + text.height / 2 - box.top - box.height / 2],
      text: [near(text.width), near(text.height)],
      // Room between the padding box and the text.
      room: near(box.width - 2 * Number.parseFloat(style.paddingInlineStart) - text.width),
      // From the disc's centre to the corner of the letters, about 0.73em tall: under 1, the round edge clips none of them.
      reach: near(Math.hypot(text.width, Number.parseFloat(style.fontSize) * 0.73) / box.width),
      weight: style.fontWeight,
      image: image && [picture.left - frame.left, picture.top - frame.top, picture.width, picture.height, getComputedStyle(image).objectFit],
    }];
  }));
}

for (const engine of browserEngines()) {
  test(`Avatar takes any size, scales its initials in lg's proportions, and keeps its server-rendered size in ${engine}`, { timeout: 60_000 }, async (t) => {
    const server = await startServer({ entries: ['test/fixtures/avatar-size-browser-entry.mjs'], pages: { '/avatar-sizes.html': sizesPage } });
    let browser;
    try {
      browser = await launchBrowser(engine);
      for (const [width, clamped, varied] of [[1280, 96, 96], [390, 78, 56]]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await page.goto(`${server.url}/avatar-sizes.html`, { waitUntil: 'load' });
        await page.locator('#initials-var').waitFor();
        await awaitFontsAndFrames(page);
        const served = await page.evaluate(readAvatarSizes);
        const scaled = (size) => [size, size, Math.round(size * 35) / 100, size / 2];
        assert.deepEqual(Object.fromEntries(Object.entries(served).map(([name, { drawn }]) => [name, drawn])), {
          sm: [32, 32, 14, 20], md: [36, 36, 14, 20], lg: [40, 40, 14, 20],
          24: scaled(24), 40: scaled(40), 56: scaled(56), 96: scaled(96), rem: scaled(96), clamp: scaled(clamped), var: scaled(varied), unset: [36, 36, 14, 20],
          'nested-md': [36, 36, 14, 20], 'nested-24': scaled(24),
        }, `${width}px`);
        const { off: lgOff, ...lg } = served.lg;
        const { off: customOff, ...custom } = served[40];
        assert.deepEqual(custom, lg, 'a 40px avatar measures as lg');
        assert.ok(lgOff.every((value, axis) => Math.abs(value - customOff[axis]) < 0.05), `a 40px avatar places its initials as lg: ${lgOff} ${customOff}`);
        for (const name of ['24', '56', '96']) {
          const { drawn: [box], off, reach, image, text, room } = served[name];
          const label = `${name}px at ${width}px: ${JSON.stringify(served[name])}`;
          t.diagnostic(`${label}`);
          assert.ok(Math.abs(off[0]) < 0.5 && Math.abs(off[1]) <= 1, `the initials are centred, ${label}`);
          assert.ok(text[0] <= box && reach < 1, `the disc clips none of the initials, ${label}`);
          if (name !== '24') assert.ok(room >= 0, `the initials fit inside the padding, ${label}`);
          assert.deepEqual(image, [0, 0, box, box, 'cover'], `the image fills the avatar, ${label}`);
        }
        assert.deepEqual(served.unset.image, [0, 0, 36, 36, 'cover'], `a large image stays inside an avatar whose size names an unset property at ${width}px`);
        await page.evaluate(() => window.__muxuiHydrateAvatars());
        await awaitFontsAndFrames(page);
        assert.deepEqual(await page.evaluate(readAvatarSizes), served, `hydration leaves every size alone at ${width}px`);
        assert.deepEqual(errors, []);
        // The app's media query moves a hydrated avatar with no script of Avatar's own.
        for (const [viewport, size] of [[480, 56], [481, 96]]) {
          await page.setViewportSize({ width: viewport, height: 800 });
          assert.deepEqual((await page.evaluate(readAvatarSizes)).var.drawn, scaled(size), `${viewport}px`);
        }
        await page.close();
      }
    } finally {
      try {
        await browser?.close();
      } finally {
        await server.close();
      }
    }
  });
}
