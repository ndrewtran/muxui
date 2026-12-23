import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Button } from '../../src/button.ts';
import { Link } from '../../src/components.ts';
import { Banner } from '../../src/supplemental/banner.ts';
import { contrastRatio, over } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

// Custom colours across the range: violet and sky blue, a light yellow, the grey where white and black text meet, and the extremes.
const customColors = ['#6d28d9', '#0ea5e9', '#fde047', '#767676', '#000000', '#ffffff'];

// The page's tree, rendered on the server here and hydrated in the page from the same function's source. Every page Banner carries
// every control, and its dismissal is controlled and never taken, so pressing does not remove it. Each tone also has an inline Banner
// with a Link in its message and a neutral Button in its actions.
function tree(h, { Banner, Button, Link }, customColors) {
  const icon = h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }, h('circle', { cx: 12, cy: 12, r: 10 }));
  const banner = (id, props) => h(Banner, {
    id, title: 'Maintenance', icon, dismissible: true, dismissed: false, onDismiss: () => {},
    actions: [{ id: 'first', label: 'Schedule', onAction: () => {} }, { id: 'second', label: 'Later', onAction: () => {} }],
    link: { label: 'Status', href: '#status' },
    ...props,
  }, 'The site is read-only on Saturday.');
  const cases = [];
  for (const emphasis of ['subtle', 'solid', 'striped']) {
    for (const tone of ['neutral', 'brand', 'success', 'warning', 'danger']) cases.push(banner(`${emphasis}-${tone}`, { tone, emphasis }));
    customColors.forEach((customColor, index) => cases.push(banner(`${emphasis}-custom-${index}`, { customColor, emphasis })));
  }
  for (const tone of ['neutral', 'brand', 'success', 'warning', 'danger']) {
    cases.push(h(Banner, { id: `inline-${tone}`, placement: 'inline', role: 'status', tone, title: 'Saved', icon, actions: h(Button, { size: 'sm', variant: 'neutral' }, 'Undo') },
      h('p', null, 'Your changes are saved. ', h(Link, { href: '#profile' }, 'Open your profile'))));
  }
  // A stop before the first Banner, so Shift+Tab from its first control stays in the page.
  return h('main', null, h('button', { id: 'start', type: 'button' }, 'Start'), ...cases, h(Banner, { id: 'alert', alert: true }, 'Now'), h('span', { id: 'system', style: { color: 'CanvasText', borderColor: 'ButtonText' } }));
}

const entry = `
import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Banner } from '/src/supplemental/banner.ts';
import { Button } from '/src/button.ts';
import { Link } from '/src/components.ts';
const tree = ${tree.toString()};
flushSync(() => { hydrateRoot(document.querySelector('#root'), tree(React.createElement, { Banner, Button, Link }, ${JSON.stringify(customColors)}), { onRecoverableError: (error) => console.error(String(error)) }); });
document.documentElement.dataset.ready = 'true';
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin:0;padding:24px;background:var(--muxui-semantic-surface-canvas)"',
  body: `<div id="root">${renderToString(tree(React.createElement, { Banner, Button, Link }, customColors))}</div>`,
  entry: '/banner-entry.mjs',
});

// The outlined Dismiss, for each colour: the one Banner draws alone and after one or two actions, and the application's own, a Button
// between a Link styled as an action and a Banner link, and a Link styled as a Button alone, in a group inside the message.
const dismissKinds = ['alone', 'one', 'two', 'app', 'app-alone'];
function dismissTree(h, { Banner, Button, Link }, customColors) {
  const action = (label) => ({ id: label, label, onAction: () => {} });
  const link = { label: 'Status', href: '#status' };
  const banner = (id, props, ...children) => h(Banner, { key: id, id, icon: h('svg'), ...props }, 'Sign-up is open.', ...children);
  const drawn = (id, props) => banner(id, { dismissible: true, dismissed: false, dismissControl: 'button', dismissLabel: 'Dismiss', ...props });
  const group = (...controls) => h('div', { className: 'muxui-banner__actions' }, ...controls);
  const linkButton = (label, className) => h(Link, { href: '#app', className: `muxui-button muxui-banner__action ${className}`, 'data-muxui-variant': 'neutral', 'data-muxui-size': 'sm' }, h('span', { className: 'muxui-button__label' }, label));
  // The variant is left at Button's default, which the class overrides.
  const dismiss = h(Button, { size: 'sm', className: 'muxui-banner__action muxui-banner__dismiss-action' }, 'Dismiss');
  const cases = [];
  for (const emphasis of ['subtle', 'solid', 'striped']) {
    const looks = [...['neutral', 'brand', 'success', 'warning', 'danger'].map((tone) => [tone, { tone }]), ...customColors.map((customColor, index) => [`custom-${index}`, { customColor }])];
    for (const [name, color] of looks) {
      const at = `${emphasis}-${name}`;
      const props = { emphasis, ...color };
      cases.push(
        drawn(`${at}-alone`, props),
        drawn(`${at}-one`, { ...props, actions: [action('Schedule')], link }),
        drawn(`${at}-two`, { ...props, actions: [action('Schedule'), action('Later')], link }),
        banner(`${at}-app`, props, group(linkButton('Schedule', ''), dismiss, h(Link, { href: link.href, className: 'muxui-banner__link' }, link.label))),
        banner(`${at}-app-alone`, props, group(linkButton('Dismiss', 'muxui-banner__dismiss-action'))));
    }
  }
  // A stop before the first Banner, as in the tree above.
  return h('main', null, h('button', { type: 'button' }, 'Start'), ...cases, banner('dismiss-first', { tone: 'brand', emphasis: 'solid' }, group(dismiss, linkButton('Schedule', ''), linkButton('Later', ''))),
    ...['start', 'center'].flatMap((align) => [drawn(`hidden-${align}`, { align }), banner(`bare-${align}`, { align })]));
}

const dismissEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Banner } from '/src/supplemental/banner.ts';
import { Button } from '/src/button.ts';
import { Link } from '/src/components.ts';
const tree = ${dismissTree.toString()};
// The press lets go away from the control: on a link, WebKit turns that into a native drag, which swallows the release.
document.addEventListener('dragstart', (event) => event.preventDefault());
flushSync(() => { createRoot(document.querySelector('#root')).render(tree(React.createElement, { Banner, Button, Link }, ${JSON.stringify(customColors)})); });
document.documentElement.dataset.ready = 'true';
`;

const dismissPage = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin:0;padding:24px;background:var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/dismiss-entry.mjs',
});

/** Runs in the page: everything that makes a control look as it does, its box included. */
function readLook({ id, selector }) {
  const node = document.querySelector(`#${id} ${selector}`);
  const style = getComputedStyle(node);
  const { width, height } = node.getBoundingClientRect();
  const names = ['display', 'padding-left', 'padding-right', 'border-top-left-radius', 'background-color', 'color', 'font-family', 'font-size', 'font-weight', 'line-height',
    'text-decoration-line', 'text-underline-offset', 'box-shadow', 'outline-style', 'outline-width', 'outline-color', 'outline-offset', 'cursor'];
  return { ...Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)])), width: Math.round(width * 100) / 100, height: Math.round(height * 100) / 100 };
}

/**
 * Runs in the page: the colours a Banner and one of its controls show, as computed strings. A striped Banner's mixes and relative
 * colours compute to oklab() and oklch(), which the page's own canvas turns into the sRGB pixels the engine paints.
 */
function readColors({ id, control }) {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const painted = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
  };
  const srgb = (value) => value.replace(/okl(?:ab|ch)\([^)]*\)/gu, painted);
  const root = document.getElementById(id);
  const style = getComputedStyle(root);
  const out = { background: style.backgroundColor, tint: style.backgroundImage, text: style.color, icon: getComputedStyle(root.querySelector('.muxui-banner__icon')).color };
  if (control) {
    const node = root.querySelector(control);
    const own = getComputedStyle(node);
    Object.assign(out, { fill: own.backgroundColor, label: own.color, shadow: own.boxShadow, line: `${own.textDecorationLine} ${own.textDecorationThickness}`, outline: `${own.outlineWidth} ${own.outlineColor}` });
  }
  return Object.fromEntries(Object.entries(out).map(([name, value]) => [name, srgb(value)]));
}

// The condition of the stylesheet's fallback for an engine without relative colours, and one that every engine takes as missing.
const fallbackCondition = '@supports not (color: oklch(from red 0.38 min(c, 0.13) h))';
const forcedFallback = '@supports not (color: missing(red))';

/** A computed colour as channels: rgb(), rgba(), or color(srgb ...). */
function parseColor(value) {
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/u.exec(value);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  const srgb = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+))?\s*\)/u.exec(value);
  if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
  throw new Error(`unread colour: ${value}`);
}

/** Every colour in a computed value, in order: the colour stops of a gradient, the layers of a box shadow. */
const colorsIn = (value) => (value.match(/rgba?\([^)]*\)|color\([^)]*\)/gu) ?? []).map(parseColor);

/** What the Banner shows: its tint laid over its opaque ground. */
const groundOf = ({ background, tint }) => {
  const [layer] = colorsIn(tint);
  const base = parseColor(background);
  assert.equal(base.a, 1, 'the ground is opaque');
  return layer ? over(layer, base) : base;
};

/** Every colour behind a Banner's text: a striped Banner's ground and its stripe, or any other's one ground. */
const groundsOf = (read, striped) => {
  if (!striped) return [groundOf(read)];
  const ground = parseColor(read.background);
  const stripe = colorsIn(read.tint)[0];
  assert.deepEqual([ground.a, stripe.a], [1, 1], 'the ground and the stripe are opaque');
  return [ground, stripe];
};

const round = (value) => Math.round(value * 100) / 100;

// Each control, what it draws on, and the contrast it needs: the label of a Button or a Link 4.5:1, the dismiss icon 3:1.
const controls = [
  { name: 'first action', selector: '.muxui-banner__action:nth-child(1)', need: 4.5 },
  { name: 'second action', selector: '.muxui-banner__action:nth-child(2)', need: 4.5 },
  { name: 'link', selector: '.muxui-banner__link', need: 4.5 },
  { name: 'dismiss icon', selector: '.muxui-banner__dismiss', need: 3 },
];

for (const engine of browserEngines()) {
  test(`Banner text, controls and focus rings keep their contrast in every tone, emphasis, state and scheme in ${engine}`, { timeout: 300_000 }, async (t) => {
    const server = await startServer({ entries: ['src/supplemental/banner.ts'], pages: { '/banner.html': page }, modules: { '/banner-entry.mjs': entry } });
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 900, height: 900 } });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      // Button and Link transition their colours; reduced motion makes each state's colours final at once.
      await tab.emulateMedia({ reducedMotion: 'reduce' });
      await tab.goto(`${server.url}/banner.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => document.documentElement.dataset.ready === 'true');
      await awaitFontsAndFrames(tab);

      // A named region, its name the title; an alert when asked.
      assert.match(await tab.locator('#subtle-brand').ariaSnapshot(), /^- region "Maintenance":/u);
      assert.match(await tab.locator('#alert').ariaSnapshot(), /^- alert "Notice": Now/u);
      // Inline is no region: a status with no name.
      assert.match(await tab.locator('#inline-success').ariaSnapshot(), /^- status:/u);

      const ids = await tab.evaluate(() => [...document.querySelectorAll('.muxui-banner:not(#alert, [data-muxui-placement="inline"])')].map((node) => node.id));
      const failures = [];
      // The lowest contrast of each part, for the emphases that lay one colour behind it and for striped, with where it is.
      const lowest = { plain: {}, striped: {} };
      const keep = (id, part, ratio, where) => {
        const parts = lowest[id.startsWith('striped-') ? 'striped' : 'plain'];
        if (!(ratio >= parts[part]?.ratio)) parts[part] = { ratio, where };
      };
      const check = (label, ratio, need) => {
        if (ratio < need) failures.push(`${label}: ${round(ratio)}:1, needs ${need}:1`);
      };
      const lightStriped = {};
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const id of ids) {
          const at = `${scheme} ${id}`;
          const base = await tab.evaluate(readColors, { id });
          const striped = id.startsWith('striped-');
          const grounds = groundsOf(base, striped);
          // The least contrast over every colour behind it; `colorOn` gives the colour itself, or what it shows over that ground.
          const least = (color, colorOn = (ground) => ground) => Math.min(...grounds.map((ground) => contrastRatio(color, colorOn(ground))));
          if (striped) {
            assert.match(base.tint, /^linear-gradient\(135deg, /u, `${at}: it has stripes and no tint layer`);
            assert.equal(base.tint.match(/gradient/gu).length, 1, `${at}: the stripes are the only layer`);
            assert.notDeepEqual(grounds[1], grounds[0], `${at}: the stripe shows on the ground`);
            // The ground, the stripe, the text and the icon.
            if (scheme === 'light') lightStriped[id] = base;
            else assert.deepEqual(base, lightStriped[id], `${id}: the same in light and dark`);
          }
          const text = least(parseColor(base.text));
          const icon = least(parseColor(base.icon));
          check(`${at} message`, text, 4.5);
          check(`${at} icon`, icon, 3);
          keep(id, 'message', text, at);
          keep(id, 'icon', icon, at);
          for (const { name, selector, need } of controls) {
            const locator = tab.locator(`#${id} ${selector}`);
            await locator.scrollIntoViewIfNeeded();
            const box = await locator.boundingBox();
            const states = {};
            await tab.mouse.move(0, 0);
            states.rest = await tab.evaluate(readColors, { id, control: selector });
            await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            states.hover = await tab.evaluate(readColors, { id, control: selector });
            await tab.mouse.down();
            states.pressed = await tab.evaluate(readColors, { id, control: selector });
            // Leaving before the release cancels the press, so nothing follows the link.
            await tab.mouse.move(0, 0);
            await tab.mouse.up();
            assert.notDeepEqual(states.hover, states.rest, `${at} ${name}: hover shows`);
            assert.notDeepEqual(states.pressed, states.hover, `${at} ${name}: press shows`);
            for (const [state, colors] of Object.entries(states)) {
              const ratio = least(parseColor(colors.label), (ground) => over(parseColor(colors.fill), ground));
              check(`${at} ${name} ${state}`, ratio, need);
              keep(id, name, ratio, `${at} ${state}`);
            }
            // The keyboard ring: a gap of the ground, then the foreground ring, which must stand apart from the Banner.
            // Focus from the keyboard: back one stop and forward again. WebKit's Tab skips buttons and links, and a key press there
            // makes the next focus a keyboard focus, so it focuses the control directly.
            if (engine === 'webkit') {
              await tab.keyboard.press('Escape');
              await locator.focus();
            } else {
              await locator.focus();
              await tab.keyboard.press('Shift+Tab');
              await tab.keyboard.press('Tab');
            }
            assert.ok(await locator.evaluate((node) => node === document.activeElement), `${at} ${name}: it takes focus`);
            const focused = await tab.evaluate(readColors, { id, control: selector });
            const ring = colorsIn(focused.shadow).at(-1);
            assert.ok(ring, `${at} ${name}: a focus ring shows (${focused.shadow})`);
            const ringRatio = least(ring);
            check(`${at} ${name} focus ring`, ringRatio, 3);
            keep(id, 'ring', ringRatio, `${at} ${name}`);
            await tab.evaluate(() => document.activeElement.blur());
          }
        }
      }
      // Inline: the message, the Link in it and the Button's label on its fill at rest, hover and press keep 4.5:1 on every tone's
      // tint, the icon 3:1, and the Button is raised by a shadow. Hover keeps the fill and lifts the shadow; the fill at rest, hover
      // and press stands at least 1.05:1 from every tone's ground, so the Button never melts into it, and press stands 1.05:1 from rest.
      const lowestInline = { text: Infinity, link: Infinity, button: Infinity, icon: Infinity };
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const tone of ['neutral', 'brand', 'success', 'warning', 'danger']) {
          const at = `${scheme} inline-${tone}`;
          const read = await tab.evaluate((id) => {
            const root = document.getElementById(id);
            const style = getComputedStyle(root);
            const link = getComputedStyle(root.querySelector('.muxui-banner__message .muxui-link'));
            const button = getComputedStyle(root.querySelector('.muxui-banner__actions .muxui-button'));
            return {
              background: style.backgroundColor, tint: style.backgroundImage, text: style.color, border: [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
              icon: getComputedStyle(root.querySelector('.muxui-banner__icon')).color, link: link.color,
              fill: button.backgroundColor, label: button.color, shadow: button.boxShadow,
            };
          }, `inline-${tone}`);
          // The Button's fill and label when hovered and pressed.
          const button = tab.locator(`#inline-${tone} .muxui-banner__actions .muxui-button`);
          await button.scrollIntoViewIfNeeded();
          const box = await button.boundingBox();
          const paint = () => button.evaluate((node) => ({ fill: getComputedStyle(node).backgroundColor, label: getComputedStyle(node).color, shadow: getComputedStyle(node).boxShadow }));
          await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          const hover = await paint();
          await tab.mouse.down();
          const pressed = await paint();
          await tab.mouse.move(0, 0);
          await tab.mouse.up();
          assert.equal(hover.fill, read.fill, `${at}: the Button keeps its fill on hover`);
          assert.notEqual(hover.shadow, read.shadow, `${at}: the Button lifts on hover`);
          const ground = groundOf(read);
          const fills = Object.fromEntries(Object.entries({ rest: read, hover, pressed }).map(([state, { fill }]) => [state, contrastRatio(parseColor(fill), ground)]));
          for (const [state, ratio] of Object.entries(fills)) check(`${at} button fill ${state} on the ground`, ratio, 1.05);
          const pressFromRest = contrastRatio(parseColor(pressed.fill), parseColor(read.fill));
          check(`${at} button press against rest`, pressFromRest, 1.05);
          const shadowOn = (value) => contrastRatio(colorsIn(value).findLast(({ a }) => a > 0), ground).toFixed(3);
          t.diagnostic(`${at}: Button fill on the ground rest ${fills.rest.toFixed(3)}, hover ${fills.hover.toFixed(3)}, press ${fills.pressed.toFixed(3)}, press against rest ${pressFromRest.toFixed(3)}; shadow colour rest ${shadowOn(read.shadow)}, hover ${shadowOn(hover.shadow)}`);
          const ratios = {
            text: contrastRatio(parseColor(read.text), ground),
            link: contrastRatio(parseColor(read.link), ground),
            button: Math.min(...[read, hover, pressed].map(({ label, fill }) => contrastRatio(parseColor(label), over(parseColor(fill), ground)))),
            icon: contrastRatio(parseColor(read.icon), ground),
          };
          check(`${at} message`, ratios.text, 4.5);
          check(`${at} link`, ratios.link, 4.5);
          check(`${at} button label`, ratios.button, 4.5);
          check(`${at} icon`, ratios.icon, 3);
          for (const [name, ratio] of Object.entries(ratios)) lowestInline[name] = Math.min(lowestInline[name], ratio);
          assert.deepEqual(read.border.slice(0, 2), ['1px', 'solid'], `${at}: the edge`);
          assert.ok(parseColor(read.border[2]).a > 0, `${at}: the edge shows`);
          assert.ok(colorsIn(read.shadow).some(({ a }) => a > 0), `${at}: the Button is raised (${read.shadow})`);
        }
      }
      // The engine draws a striped custom colour from the colour itself, not as the solid fill it falls back to.
      assert.ok(await tab.evaluate(() => CSS.supports('color', 'oklch(from red 0.38 min(c, 0.13) h)')), 'the engine has relative colours');
      const [stripedCustom, solidCustom] = await Promise.all(['striped-custom-0', 'solid-custom-0'].map((id) => tab.evaluate(readColors, { id })));
      assert.notEqual(stripedCustom.background, solidCustom.background, 'a striped custom colour is not its solid fill');
      assert.notEqual(stripedCustom.text, solidCustom.text, 'its text is a tint of the colour, not white or black');
      // Without relative colours it is the solid fill with its white or black text and icon, and no stripes: the stylesheet again,
      // with its fallback's condition made true.
      const styles = await readFile(resolve(packageRoot, 'generated/styles.css'), 'utf8');
      assert.equal(styles.split(fallbackCondition).length, 2, 'the stylesheet has the fallback');
      const plain = await browser.newPage();
      await plain.route('**/generated/styles.css', (route) => route.fulfill({ contentType: 'text/css', body: styles.replace(fallbackCondition, forcedFallback) }));
      await plain.goto(`${server.url}/banner.html`, { waitUntil: 'load' });
      await plain.waitForFunction(() => document.documentElement.dataset.ready === 'true');
      for (const index of customColors.keys()) {
        const { tint, ...drawn } = await plain.evaluate(readColors, { id: `striped-custom-${index}` });
        const { tint: _tint, ...solid } = await plain.evaluate(readColors, { id: `solid-custom-${index}` });
        assert.deepEqual(drawn, solid, `${customColors[index]}: it draws as solid`);
        assert.ok(colorsIn(tint).every(({ a }) => a === 0), `${customColors[index]}: it has no stripes (${tint})`);
      }
      await plain.close();
      // A subtle neutral Banner, page and inline, is the subtle surface itself in both schemes: the translucent surface over the
      // opaque page colour, with no other tint.
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        const neutral = await tab.evaluate(() => {
          const probe = document.body.appendChild(document.createElement('div'));
          probe.style.backgroundColor = 'var(--muxui-semantic-surface-subtle)';
          const subtle = getComputedStyle(probe).backgroundColor;
          probe.style.backgroundColor = 'var(--muxui-semantic-surface-background)';
          const background = getComputedStyle(probe).backgroundColor;
          probe.remove();
          const read = (id) => ({ background: getComputedStyle(document.getElementById(id)).backgroundColor, tint: getComputedStyle(document.getElementById(id)).backgroundImage });
          const button = getComputedStyle(document.querySelector('#inline-neutral .muxui-banner__actions .muxui-button'));
          const edge = getComputedStyle(document.getElementById('inline-neutral')).borderTopColor;
          return { subtle, background, page: read('subtle-neutral'), inline: read('inline-neutral'), fill: button.backgroundColor, edge };
        });
        for (const placement of ['page', 'inline']) {
          assert.deepEqual(groundOf(neutral[placement]), over(parseColor(neutral.subtle), parseColor(neutral.background)), `${scheme} ${placement} neutral: the subtle surface`);
        }
        const ground = groundOf(neutral.inline);
        t.diagnostic(`${scheme} inline neutral: Button fill ${round(contrastRatio(parseColor(neutral.fill), ground))}:1, edge ${round(contrastRatio(parseColor(neutral.edge), ground))}:1 on the ground`);
      }
      t.diagnostic(`lowest inline:${Object.entries(lowestInline).map(([name, ratio]) => `${name} ${round(ratio)}`).join(', ')}`);
      for (const [group, parts] of Object.entries(lowest)) t.diagnostic(`lowest ${group}: ${Object.entries(parts).map(([part, { ratio, where }]) => `${part} ${round(ratio)} (${where})`).join(', ')}`);
      assert.deepEqual(failures, [], failures.join('\n'));

      // Forced colours, still under reduced motion so no colour is caught mid-transition: a CanvasText boundary on Canvas, no tint, and
      // system colours on the controls.
      if (engine === 'chromium') {
        await tab.emulateMedia({ forcedColors: 'active' });
        const forced = await tab.evaluate(() => {
          const system = getComputedStyle(document.getElementById('system'));
          const read = (id) => {
            const root = getComputedStyle(document.getElementById(id));
            const action = getComputedStyle(document.querySelector(`#${id} .muxui-banner__action`));
            return { id, border: [root.borderTopStyle, root.borderTopWidth, root.borderTopColor], image: root.backgroundImage, text: root.color, action: action.color };
          };
          return { canvasText: system.color, buttonText: system.borderTopColor, banners: ['solid-danger', 'striped-danger', 'striped-custom-0'].map(read) };
        });
        for (const { id, border, image, text, action } of forced.banners) {
          assert.deepEqual(border, ['solid', '1px', forced.canvasText], id);
          assert.equal(image, 'none', `${id}: no tint and no stripes`);
          assert.equal(text, forced.canvasText, id);
          assert.equal(action, forced.buttonText, id);
        }
        // Inline: a CanvasText edge all the way round.
        const edges = await tab.evaluate(() => {
          const style = getComputedStyle(document.getElementById('inline-danger'));
          return ['Top', 'Right', 'Bottom', 'Left'].map((side) => [style[`border${side}Style`], style[`border${side}Width`], style[`border${side}Color`]]);
        });
        for (const edge of edges) assert.deepEqual(edge, ['solid', '1px', forced.canvasText]);
        await tab.emulateMedia({ forcedColors: 'none' });
      } else {
        t.diagnostic(`skipped in ${engine}: forced colours are emulated in Chromium only`);
      }
      // Nothing on a Banner animates continuously, even without reduced motion: its controls only transition between states.
      await tab.emulateMedia({ reducedMotion: 'no-preference' });
      assert.equal(await tab.evaluate(() => document.querySelector('main').getAnimations({ subtree: true }).filter((animation) => !(animation instanceof CSSTransition)).length), 0);

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser.close();
      await server.close();
    }
  });

  test(`the outlined Dismiss looks the same alone, after actions and drawn by the application, and keeps its contrast, in ${engine}`, { timeout: 300_000 }, async (t) => {
    const server = await startServer({ entries: ['src/supplemental/banner.ts'], pages: { '/dismiss.html': dismissPage }, modules: { '/dismiss-entry.mjs': dismissEntry } });
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 900, height: 900 } });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await tab.emulateMedia({ reducedMotion: 'reduce' });
      await tab.goto(`${server.url}/dismiss.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => document.documentElement.dataset.ready === 'true');
      await awaitFontsAndFrames(tab);

      const dismissAction = '.muxui-banner__dismiss-action';
      const look = (id, selector) => tab.evaluate(readLook, { id, selector });
      /** What `read` gives for a control at rest, hovered, pressed and focused from the keyboard. */
      const inEachState = async (id, selector, read) => {
        const locator = tab.locator(`#${id} ${selector}`);
        const [x, y] = await locator.evaluate((node) => {
          node.scrollIntoView({ block: 'center' });
          const box = node.getBoundingClientRect();
          return [box.x + box.width / 2, box.y + box.height / 2];
        });
        const states = { rest: await read() };
        await tab.mouse.move(x, y);
        states.hover = await read();
        await tab.mouse.down();
        states.pressed = await read();
        // Leaving before the release cancels the press.
        await tab.mouse.move(0, 0);
        await tab.mouse.up();
        // From the keyboard, as in the test above: WebKit's Tab skips buttons and links.
        if (engine === 'webkit') await tab.keyboard.press('Escape');
        await locator.evaluate((node) => { node.blur(); node.focus(); });
        if (engine !== 'webkit') {
          await tab.keyboard.press('Shift+Tab');
          await tab.keyboard.press('Tab');
        }
        assert.ok(await locator.evaluate((node) => node.matches(':focus-visible')), `${id}: it takes a keyboard focus`);
        states.focus = await read();
        await locator.evaluate((node) => node.blur());
        return states;
      };

      const ats = await tab.evaluate(() => [...document.querySelectorAll('.muxui-banner[id$="-one"]')].map(({ id }) => id.slice(0, -'-one'.length)));
      assert.equal(ats.length, 3 * (5 + customColors.length));
      const failures = [];
      const lowest = {};
      const check = (where, part, ratio, need) => {
        if (ratio < need) failures.push(`${where} ${part}: ${round(ratio)}:1, needs ${need}:1`);
        const key = `${/^\S+ striped/u.test(where) ? 'striped' : 'plain'} ${part}`;
        if (!(ratio >= lowest[key]?.ratio)) lowest[key] = { ratio, where };
      };
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const at of ats) {
          const where = `${scheme} ${at}`;
          const alone = `${at}-alone`;
          const grounds = groundsOf(await tab.evaluate(readColors, { id: alone }), at.startsWith('striped-'));
          const least = (color, colorOn = (ground) => ground) => Math.min(...grounds.map((ground) => contrastRatio(color, colorOn(ground))));
          const reference = await inEachState(alone, dismissAction, async () => ({ look: await look(alone, dismissAction), colors: await tab.evaluate(readColors, { id: alone, control: dismissAction }) }));
          for (const [state, { colors }] of Object.entries(reference)) {
            const fill = parseColor(colors.fill);
            check(`${where} ${state}`, 'label', least(parseColor(colors.label), (ground) => over(fill, ground)), 4.5);
            // Pressed, the fill is the shape; in every other state it is the outline, with nothing filled.
            assert.equal(fill.a, state === 'pressed' ? 1 : 0, `${where} ${state}: ${colors.fill}`);
            check(`${where} ${state}`, 'outline', least(state === 'pressed' ? fill : colorsIn(colors.outline)[0]), 3);
          }
          check(where, 'focus ring', least(colorsIn(reference.focus.colors.shadow).at(-1)), 3);
          const looks = Object.fromEntries(Object.entries(reference).map(([state, read]) => [state, read.look]));
          for (const state of ['hover', 'pressed', 'focus']) assert.notDeepEqual(looks[state], looks.rest, `${where}: ${state} shows`);
          // Every other Dismiss is that one, whoever draws it and wherever it stands.
          for (const kind of dismissKinds.slice(1)) {
            const id = `${at}-${kind}`;
            assert.deepEqual(await inEachState(id, dismissAction, () => look(id, dismissAction)), looks, `${where} ${kind}`);
          }
          // It is the second action's look, but for the width of the label, and the first action stays filled, the application's Link too.
          const { width: _dismissWidth, ...outlined } = looks.rest;
          const { width: _laterWidth, ...second } = await look(`${at}-two`, '.muxui-banner__action:nth-child(2)');
          assert.deepEqual(second, outlined, `${where}: the second action`);
          const first = await look(`${at}-one`, '.muxui-banner__action');
          assert.equal(first['background-color'], reference.rest.look.color, `${where}: the first action is filled`);
          assert.deepEqual(await look(`${at}-app`, '.muxui-banner__action'), first, `${where}: the application's first action`);
        }
      }
      t.diagnostic(`lowest: ${Object.entries(lowest).map(([part, { ratio, where }]) => `${part} ${round(ratio)} (${where})`).join(', ')}`);
      assert.deepEqual(failures, [], failures.join('\n'));

      // A Dismiss before the actions is outlined too, and does not take the first one's fill.
      const [dismissFirst, thenFirst, thenSecond] = await Promise.all([1, 2, 3].map((place) => look('dismiss-first', `.muxui-banner__action:nth-child(${place})`)));
      assert.deepEqual(dismissFirst, await look('solid-brand-alone', dismissAction));
      assert.deepEqual(thenFirst, await look('solid-brand-one', '.muxui-banner__action'));
      assert.equal(thenSecond['background-color'], dismissFirst['background-color']);
      // One row, in order: the actions, the Dismiss, the link.
      for (const id of ['solid-brand-one', 'solid-brand-two', 'solid-brand-app']) {
        const row = await tab.evaluate((name) => [...document.querySelectorAll(`#${name} .muxui-banner__actions > *`)].map((node) => ({ text: node.textContent, left: node.getBoundingClientRect().left })), id);
        assert.deepEqual(row.map(({ text }) => text), ['Schedule', ...(id.endsWith('two') ? ['Later'] : []), 'Dismiss', 'Status'], id);
        assert.deepEqual(row.map(({ left }) => left), row.map(({ left }) => left).toSorted((a, b) => a - b), id);
      }

      // Forced colours: the same visible boundary and label as the other actions.
      if (engine === 'chromium') {
        await tab.emulateMedia({ forcedColors: 'active' });
        for (const at of ['subtle-neutral', 'solid-danger', 'striped-danger', 'solid-custom-0']) {
          const action = await look(`${at}-one`, '.muxui-banner__action');
          assert.deepEqual([action['outline-style'], action['outline-width'], parseColor(action['outline-color']).a], ['solid', '1px', 1], `${at}: the actions have a boundary`);
          for (const kind of ['alone', 'one', 'two', 'app']) {
            const forced = await look(`${at}-${kind}`, dismissAction);
            for (const name of ['background-color', 'color', 'outline-style', 'outline-width', 'outline-color']) assert.equal(forced[name], action[name], `${at} ${kind}: ${name}`);
          }
          // A Link keeps the system's link colour.
          const linked = await look(`${at}-app-alone`, dismissAction);
          assert.deepEqual([linked['outline-style'], linked['outline-width'], parseColor(linked['outline-color']).a], ['solid', '1px', 1], `${at}: a Link has a boundary`);
        }
        await tab.emulateMedia({ forcedColors: 'none' });
      }

      // An application's one rule on the class hides it, and with nothing else in the group the Banner is as it is without one.
      await tab.addStyleTag({ content: '.muxui-banner__dismiss-action { display: none; }' });
      for (const align of ['start', 'center']) {
        const [hidden, bare] = await tab.evaluate((names) => names.map((name) => {
          const banner = document.getElementById(name);
          const { left, width } = banner.querySelector('.muxui-banner__text').getBoundingClientRect();
          return { left, width, height: banner.getBoundingClientRect().height };
        }), [`hidden-${align}`, `bare-${align}`]);
        assert.deepEqual(hidden, bare, `${align}: hidden, it leaves no gap`);
      }

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser.close();
      await server.close();
    }
  });
}
