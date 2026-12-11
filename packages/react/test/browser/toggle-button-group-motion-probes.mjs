import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { ToggleButtonGroupFocusFixture } from '../fixtures/toggle-button-group-focus-fixture.mjs';
import { ToggleButtonGroupMotionFixture } from '../fixtures/toggle-button-group-motion-fixture.mjs';
import { pageShell, withDeadline } from './harness.mjs';

// The pages and readers that the toggle-button-group-motion-*.test.mjs files share. Each test file picks its own engines.

export function documentHtml() {
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    :root { --muxui-semantic-motion-state-duration: 1200ms; --muxui-semantic-motion-state-transition-duration: 1200ms; --muxui-semantic-motion-state-transition-spring-visual-duration: 1200ms; }
    body { margin: 32px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong); font-family: system-ui, sans-serif; }
    main { display: grid; gap: 20px; max-width: 760px; }
    section { display: grid; gap: 8px; justify-items: start; }
    output { font-size: 12px; }
    .fixture-rounded-group { gap: 6px; border: none; overflow: visible; }
    .fixture-rounded-group > .muxui-toggle-button { border: none; border-radius: 12px 4px 12px 4px; }
    .fixture-swatch-group { gap: 8px; border: none; overflow: visible; }
    .fixture-swatch-group > .muxui-toggle-button { border: none; border-radius: 50%; inline-size: 40px; block-size: 40px; padding: 0; }
    .fixture-swatch { display: block; flex: none; inline-size: 16px; block-size: 16px; border-radius: 50%; background: currentColor; }
    .fixture-swatch-group.fixture-square > .muxui-toggle-button { border-radius: 0; }
    .muxui-toggle-button-group.fixture-soft > .muxui-toggle-button { border-radius: var(--fixture-radius, 18px); }
    .fixture-nudge > .muxui-toggle-button[data-muxui-state-selected] { translate: 0 4px; }
  </style>`, body: `<div id="root">${renderToString(React.createElement(ToggleButtonGroupMotionFixture))}</div>`, entry: '/test/fixtures/toggle-button-group-motion-browser-entry.mjs' });
}

export function assertRectsClose(actual, expected, message = 'rectangles should align') {
  assert.ok(actual && expected, message);
  for (const key of ['left', 'top', 'width', 'height']) {
    assert.ok(Math.abs(actual[key] - expected[key]) < 0.75, `${message}: ${key} ${actual[key]} vs ${expected[key]}`);
  }
}

export async function readGroup(page, selector) {
  return page.locator(selector).evaluate((root) => {
    const buttons = [...root.querySelectorAll(':scope > .muxui-toggle-button')];
    const selected = buttons.filter((button) => button.hasAttribute('data-muxui-state-selected')
      || button.getAttribute('aria-checked') === 'true'
      || button.getAttribute('aria-pressed') === 'true');
    const indicator = root.querySelector('.muxui-toggle-button-group__motion-indicator');
    const rect = (node) => {
      const value = node?.getBoundingClientRect();
      return value ? { left: value.left, top: value.top, width: value.width, height: value.height } : null;
    };
    const zIndex = (node) => (node ? Number.parseInt(getComputedStyle(node).zIndex, 10) : Number.NaN);
    return {
      selected: selected.map((button) => button.textContent.trim()),
      selectedRects: selected.map(rect),
      buttons: buttons.map(rect),
      buttonBackgrounds: buttons.map((button) => getComputedStyle(button).backgroundColor),
      indicator: rect(indicator),
      indicatorBackground: indicator ? getComputedStyle(indicator).backgroundColor : null,
      indicatorOpacity: indicator ? getComputedStyle(indicator).opacity : null,
      selectedBackground: selected[0] ? getComputedStyle(selected[0]).backgroundColor : null,
      selectedOpacity: selected[0] ? getComputedStyle(selected[0]).opacity : null,
      zIndex: {
        hover: zIndex(root.querySelector('.muxui-toggle-button-group__hover')),
        button: zIndex(buttons[0]),
        indicator: zIndex(indicator),
        foreground: zIndex(root.querySelector('.muxui-toggle-button-group__motion-foreground')),
      },
      foregroundCount: root.querySelectorAll('.muxui-toggle-button-group__motion-label').length,
      internalCount: root.querySelectorAll('[data-muxui-toggle-motion-internal]').length,
      ready: root.hasAttribute('data-muxui-toggle-motion-ready'),
      reduced: root.hasAttribute('data-muxui-toggle-motion-reduced'),
      trailing: root.hasAttribute('data-muxui-toggle-motion-trailing'),
      motion: root.getAttribute('data-muxui-toggle-motion'),
    };
  });
}

// Serialized into the page by recordFrames, so it must stay self-contained.
export function sampleTravel(selector) {
  const root = document.querySelector(selector);
  const buttons = [...root.querySelectorAll(':scope > .muxui-toggle-button')];
  const selected = buttons.filter((button) => button.hasAttribute('data-muxui-state-selected')
    || button.getAttribute('aria-checked') === 'true'
    || button.getAttribute('aria-pressed') === 'true');
  const indicator = root.querySelector('.muxui-toggle-button-group__motion-indicator');
  const foreground = root.querySelector('.muxui-toggle-button-group__motion-foreground');
  const rect = (node) => {
    const value = node?.getBoundingClientRect();
    return value ? { left: value.left, top: value.top, width: value.width, height: value.height } : null;
  };
  if (!indicator) return null;
  return {
    trailing: root.hasAttribute('data-muxui-toggle-motion-trailing'),
    buttonBackgrounds: buttons.map((button) => getComputedStyle(button).backgroundColor),
    indicator: rect(indicator),
    selectedRects: selected.map(rect),
    indicatorOpacity: getComputedStyle(indicator).opacity,
    foregroundOpacity: getComputedStyle(foreground).opacity,
    foregroundClip: getComputedStyle(foreground).clipPath,
    buttons: buttons.map(rect),
    labels: [...foreground.children].map(rect),
  };
}

export const STATE_DURATIONS = ['--muxui-semantic-motion-state-duration', '--muxui-semantic-motion-state-transition-duration', '--muxui-semantic-motion-state-transition-spring-visual-duration'];

// The page's slow state motion keeps the selection travel observable; hover needs only a short one.
export function setStateDuration(page, duration) {
  return page.evaluate(([properties, value]) => {
    for (const property of properties) {
      if (value) document.documentElement.style.setProperty(property, value);
      else document.documentElement.style.removeProperty(property);
    }
  }, [STATE_DURATIONS, duration]);
}

export async function waitForSelected(page, selector, text) {
  await page.waitForFunction(({ rootSelector, expected }) => {
    const root = document.querySelector(rootSelector);
    return [...(root?.querySelectorAll(':scope > .muxui-toggle-button') ?? [])]
      .some((button) => (button.hasAttribute('data-muxui-state-selected') || button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true')
        && button.textContent.trim() === expected);
  }, { rootSelector: selector, expected: text });
}

export async function waitForAlignment(page, selector) {
  await page.waitForFunction((rootSelector) => {
    const root = document.querySelector(rootSelector);
    const selected = [...(root?.querySelectorAll(':scope > .muxui-toggle-button') ?? [])]
      .find((button) => button.hasAttribute('data-muxui-state-selected') || button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true');
    const indicator = root?.querySelector('.muxui-toggle-button-group__motion-indicator');
    if (!selected || !indicator || getComputedStyle(indicator).opacity === '0') return false;
    const a = selected.getBoundingClientRect();
    const b = indicator.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 0.75 && Math.abs(a.top - b.top) < 0.75
      && Math.abs(a.width - b.width) < 0.75 && Math.abs(a.height - b.height) < 0.75;
  }, selector);
}

export const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];

export function corners(page, selector, index = 0) {
  return page.locator(selector).nth(index).evaluate((node, keys) => keys.map((key) => getComputedStyle(node)[key]), CORNERS);
}

// Reads the fill's colour transitions and the state duration the page resolves, in ms.
export function readFillMotion(page, root) {
  return page.locator(root).evaluate((group) => {
    const indicator = group.querySelector('.muxui-toggle-button-group__motion-indicator');
    const transitions = indicator.getAnimations()
      .filter((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'background-color');
    return {
      background: getComputedStyle(indicator).backgroundColor,
      durations: transitions.map((animation) => animation.effect.getTiming().duration),
      stateDuration: Number.parseFloat(getComputedStyle(group).getPropertyValue('--muxui-semantic-motion-state-transition-duration')),
    };
  });
}

// Records the duration of each background-color transition the fill starts. A listener added before the pointer moves
// sees a transition however late the driver resumes, where reading the running animations could find it already over.
export function recordFillTransitions(page, root) {
  return page.locator(`${root} .muxui-toggle-button-group__motion-indicator`).evaluate((indicator) => {
    indicator.fillTransitions = [];
    indicator.addEventListener('transitionrun', (event) => {
      if (event.target !== indicator || event.propertyName !== 'background-color') return;
      const [transition] = indicator.getAnimations().filter((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'background-color');
      indicator.fillTransitions.push(transition?.effect.getTiming().duration ?? null);
    });
  });
}

// The durations recorded since the last call: once one is (or 120 frames pass), or after two frames when `expectOne` is false.
export function takeFillTransitions(page, root, expectOne = true) {
  return withDeadline(page.locator(`${root} .muxui-toggle-button-group__motion-indicator`).evaluate(async (indicator, wait) => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    for (let count = 0; wait ? indicator.fillTransitions.length === 0 && count < 120 : count < 2; count += 1) await frame();
    return indicator.fillTransitions.splice(0);
  }, expectOne), 10_000, `the fill transitions of ${root}`);
}

export function settleFill(page, root) {
  return withDeadline(page.locator(`${root} .muxui-toggle-button-group__motion-indicator`)
    .evaluate((indicator) => Promise.all(indicator.getAnimations().map((animation) => animation.finished.catch(() => undefined)))), 10_000, `the fill of ${root} finishing`);
}

/**
 * A button's edges, read from a screenshot of its group. Each side is a line of pixels across the middle of that side,
 * from two outside the button's padding box (indexes 0 and 1) to halfway in, so index `2 + n` is `n` pixels in. Each
 * corner holds the pixel two in on its diagonal, where a square ring has its corner, and is outer where it meets the
 * group's clip, its padding box. An outer corner also holds a short band across the clip's arc, from a pixel outside it
 * to a pixel past where the ring would end, so it never reaches a label. A standalone button is its own clip.
 */
export async function ringSamples(page, button) {
  const geometry = await button.evaluate((node) => {
    const group = node.closest('.muxui-toggle-button-group') ?? node;
    const paddingBox = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        left: Math.round(rect.left + Number.parseFloat(style.borderLeftWidth)),
        top: Math.round(rect.top + Number.parseFloat(style.borderTopWidth)),
        right: Math.round(rect.right - Number.parseFloat(style.borderRightWidth)),
        bottom: Math.round(rect.bottom - Number.parseFloat(style.borderBottomWidth)),
      };
    };
    // The clip's arc at each corner: the group's used radii, scaled down as CSS does when they overflow, less its border.
    const style = getComputedStyle(group);
    const [width, height] = [group.offsetWidth, group.offsetHeight];
    const radius = (value) => {
      const [x, y = x] = value.split(' ');
      const length = (part, size) => (part.endsWith('%') ? (Number.parseFloat(part) * size) / 100 : Number.parseFloat(part));
      return [length(x, width), length(y, height)];
    };
    const [topLeft, topRight, bottomRight, bottomLeft] = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((at) => radius(style[`border${at}Radius`]));
    const scale = Math.min(1, width / (topLeft[0] + topRight[0]), width / (bottomLeft[0] + bottomRight[0]), height / (topLeft[1] + bottomLeft[1]), height / (topRight[1] + bottomRight[1]));
    const border = (side) => Number.parseFloat(style[`border${side}Width`]);
    const inner = ([x, y], sideX, sideY) => [Math.max(0, (x * scale) - border(sideX)), Math.max(0, (y * scale) - border(sideY))];
    return {
      box: paddingBox(node),
      clip: paddingBox(group),
      arcs: { topLeft: inner(topLeft, 'Left', 'Top'), topRight: inner(topRight, 'Right', 'Top'), bottomLeft: inner(bottomLeft, 'Left', 'Bottom'), bottomRight: inner(bottomRight, 'Right', 'Bottom') },
    };
  });
  const { box, clip, arcs } = geometry;
  const shot = { x: clip.left - 6, y: clip.top - 6, width: clip.right - clip.left + 12, height: clip.bottom - clip.top + 12 };
  const data = (await page.screenshot({ clip: shot })).toString('base64');
  return page.evaluate(async ({ data, box, clip, arcs, shot }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const at = (x, y) => [...context.getImageData(Math.floor(x) - shot.x, Math.floor(y) - shot.y, 1, 1).data.slice(0, 3)];
    const x = Math.floor((box.left + box.right) / 2);
    const y = Math.floor((box.top + box.bottom) / 2);
    const reach = Math.floor(Math.min(box.right - box.left, box.bottom - box.top) / 2);
    const depths = Array.from({ length: reach + 2 }, (_, index) => index - 2);
    // `stepX` and `stepY` point into the button from the corner pixel at `cornerX`, `cornerY`.
    const corner = (name, cornerX, cornerY, stepX, stepY, clipX, clipY) => {
      const outer = Math.abs(cornerX - clipX) <= 1 && Math.abs(cornerY - clipY) <= 1;
      const [arcX, arcY] = arcs[name];
      // The arc's centre, then points on the 45° line from it toward the corner, from one pixel outside the clip to five in.
      const centreX = clipX + 0.5 + (stepX * (arcX - 0.5));
      const centreY = clipY + 0.5 + (stepY * (arcY - 0.5));
      const inside = (px, py) => px >= box.left && px < box.right && py >= box.top && py < box.bottom;
      const arc = outer && Math.min(arcX, arcY) > 0 ? [-1, 0, 1, 2, 3, 4, 5]
        .map((k) => [centreX - (stepX * Math.max(0, arcX - k) * Math.SQRT1_2), centreY - (stepY * Math.max(0, arcY - k) * Math.SQRT1_2)])
        .filter(([px, py]) => inside(px, py)).map(([px, py]) => at(px, py)) : [];
      return { outer, round: outer && Math.min(arcX, arcY) >= 4, square: at(cornerX + (2 * stepX), cornerY + (2 * stepY)), arc };
    };
    return {
      sides: {
        top: depths.map((d) => at(x, box.top + d)),
        bottom: depths.map((d) => at(x, box.bottom - 1 - d)),
        left: depths.map((d) => at(box.left + d, y)),
        right: depths.map((d) => at(box.right - 1 - d, y)),
      },
      corners: {
        topLeft: corner('topLeft', box.left, box.top, 1, 1, clip.left, clip.top),
        topRight: corner('topRight', box.right - 1, box.top, -1, 1, clip.right - 1, clip.top),
        bottomLeft: corner('bottomLeft', box.left, box.bottom - 1, 1, -1, clip.left, clip.bottom - 1),
        bottomRight: corner('bottomRight', box.right - 1, box.bottom - 1, -1, -1, clip.right - 1, clip.bottom - 1),
      },
    };
  }, { data, box, clip, arcs, shot });
}

/**
 * A CSS colour, such as a token or a system colour, as sRGB bytes with its alpha, resolved inside `scope`: the body,
 * or a locator's element.
 */
export function resolvedColour(page, value, scope = page.locator('body')) {
  return scope.evaluate((element, colour) => {
    const probe = element.appendChild(document.createElement('i'));
    probe.style.color = colour;
    const computed = getComputedStyle(probe).color;
    probe.remove();
    // A canvas turns any computed colour, color-mix() results included, into sRGB bytes.
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.fillStyle = computed;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    return [red, green, blue, alpha / 255];
  }, value);
}

/** `colour`, with its alpha, painted over the pixel `under`. */
export const over = ([red, green, blue, alpha = 1], under) => [red, green, blue].map((channel, index) => Math.round((channel * alpha) + (under[index] * (1 - alpha))));

export const colourDistance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

// A pixel this close to the ring's colour is ring.
export const RING_TOLERANCE = 30;
export const isRing = (ring) => (pixel) => colourDistance(pixel, ring) <= RING_TOLERANCE;
// Focus turned a resting pixel into ring, or mostly ring where an edge is antialiased.
export const turnedRing = (ring) => (pixel, rest) => colourDistance(pixel, rest) > RING_TOLERANCE && colourDistance(pixel, ring) * 2 < colourDistance(rest, ring);

/**
 * Where a focused button's corners differ from the picked ring, against the same button at rest: the ring crosses
 * the band across each outer arc and stays off the square corner there, and fills the square corner against another
 * button. `squareInner` is false where the group's arc is larger than the button, so it also cuts inner corners.
 */
export function cornerGaps(name, focused, rest, ring, { squareInner = true } = {}) {
  return Object.entries(focused.corners).flatMap(([at, corner]) => {
    const resting = rest.corners[at];
    const square = turnedRing(ring)(corner.square, resting.square);
    if (!corner.outer) return square || !squareInner ? [] : [`${name} ${at} corner is not square: ${JSON.stringify([corner.square, resting.square])}`];
    const gaps = [];
    if (!corner.arc.some((pixel, index) => turnedRing(ring)(pixel, resting.arc[index]))) gaps.push(`${name} ${at} arc has no ring: ${JSON.stringify([corner.arc, resting.arc])}`);
    if (corner.round && square) gaps.push(`${name} ${at} corner is square: ${JSON.stringify([corner.square, resting.square])}`);
    return gaps;
  });
}

// The picked ring: 2px wide, starting 2px inside the button's padding box on every side, round at the group's corners
// and square elsewhere.
export function sideGaps(name, focused, ring) {
  return Object.entries(focused.sides)
    .filter(([, pixels]) => pixels.slice(2, 7).map(isRing(ring)).join() !== 'false,false,true,true,false')
    .map(([side, pixels]) => `${name} ${side}: ${JSON.stringify(pixels.slice(0, 8))}`);
}

export function insetRingGaps(name, focused, rest, ring) {
  return [...sideGaps(name, focused, ring), ...cornerGaps(name, focused, rest, ring)];
}

// Where the group's arc runs along a side, the ring follows the arc instead, so a side only has to cross it somewhere.
export function ringPresenceGaps(name, focused, rest, ring) {
  return [...Object.entries(focused.sides)
    .filter(([side, pixels]) => !pixels.slice(2).some((pixel, index) => turnedRing(ring)(pixel, rest.sides[side][index + 2])))
    .map(([side, pixels]) => `${name} ${side}: ${JSON.stringify(pixels)}`), ...cornerGaps(name, focused, rest, ring, { squareInner: false })];
}

/**
 * Where the ring layer misses the focused button, in the page: the layer must show and cover the group's border box,
 * and its edge must sit on the button's padding box set in by the 2px gap, and by the 2px ring too on a side that lies
 * on the group's clip, where the layer draws the ring. All in the page's scaled coordinates.
 */
export function placementGaps(node) {
  const group = node.closest('.muxui-toggle-button-group');
  const layer = group.querySelector(':scope > .muxui-toggle-button-group__focus');
  if (!layer || getComputedStyle(layer).display === 'none') return ['no ring layer shows'];
  const outer = group.getBoundingClientRect();
  const groupStyle = getComputedStyle(group);
  // The group's own width, unscaled: its computed width, which leaves out its border unless it sizes its border box.
  const own = Number.parseFloat(groupStyle.width) + (groupStyle.boxSizing === 'border-box' ? 0
    : ['Left', 'Right'].reduce((sum, side) => sum + Number.parseFloat(groupStyle[`border${side}Width`]) + Number.parseFloat(groupStyle[`padding${side}`]), 0));
  const scale = outer.width / own;
  const rect = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  const border = (from, side) => Number.parseFloat(from[`border${side}Width`]) * scale;
  const padding = { left: rect.left + border(style, 'Left'), top: rect.top + border(style, 'Top'), right: rect.right - border(style, 'Right'), bottom: rect.bottom - border(style, 'Bottom') };
  const clip = { left: outer.left + border(groupStyle, 'Left'), top: outer.top + border(groupStyle, 'Top'), right: outer.right - border(groupStyle, 'Right'), bottom: outer.bottom - border(groupStyle, 'Bottom') };
  const inset = (side) => (Math.abs(padding[side] - clip[side]) < 0.75 ? 4 : 2) * scale;
  const expected = {
    left: padding.left + inset('left'), top: padding.top + inset('top'), right: padding.right - inset('right'), bottom: padding.bottom - inset('bottom'),
  };
  const edge = layer.firstElementChild.getBoundingClientRect();
  const box = layer.getBoundingClientRect();
  return [
    ...['left', 'top', 'right', 'bottom'].filter((side) => Math.abs(edge[side] - expected[side]) > 0.75).map((side) => `edge ${side} ${edge[side]} vs ${expected[side]}`),
    ...['left', 'top', 'right', 'bottom'].filter((side) => Math.abs(box[side] - outer[side]) > 0.75).map((side) => `layer ${side} ${box[side]} vs group ${outer[side]}`),
  ];
}

export function focusDocument() {
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: `<link rel="stylesheet" href="/generated/styles.css"><style>
    body { margin: 0; background: var(--muxui-semantic-surface-canvas); font-family: system-ui, sans-serif; }
    main { display: grid; }
    .scheme { display: flex; flex-wrap: wrap; align-items: start; gap: 16px; padding: 16px; background: var(--muxui-semantic-surface-canvas); }
    #will-change .muxui-toggle-button { will-change: transform; }
    #radius-19 { border-radius: 19px; }
    #fixed-width { width: 400px; }
    #fixed-size { width: 300px; height: 120px; }
  </style>`, body: `<div id="root">${renderToString(React.createElement(ToggleButtonGroupFocusFixture))}</div>`, entry: '/test/fixtures/toggle-button-group-focus-browser-entry.mjs' });
}
