import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Activity, Disclosure, DisclosureGroup } from '../../generated/index.mjs';
import { launchBrowser } from './harness.mjs';

// DisclosureGroup and Activity share one spring: component.disclosuregroup.transition, whose visual duration is
// component.disclosuregroup.motion-duration. No rule reads either token under its own name. Rules read the parts the
// structured token compiles to (`-transition-spring-visual-duration`, `-duration`, `-easing`), and the motion runtime
// reads the roles those parts feed. So the parts and the motion duration are the assignment levers, and the
// `--muxui-component-disclosuregroup-transition` shorthand is not one: assigning it changes nothing anywhere.
//
// Where an assignment reaches (measured). The leaf parts the rules read, `-transition-duration`, `-transition-easing` and
// `-transition-spring-visual-duration`, work on any element: `:root`, a motion scope, a plain wrapper or the component
// itself. Their inputs, `motion-duration`, `-transition-spring-duration` and `-transition-spring-easing`, are aliased
// where the token layer declares them (`:root` and each `data-muxui-motion` scope), so they work on `:root` or a motion
// scope, which is what this test assigns, and do nothing on a plain wrapper or the component.
//
// A motion scope that assigns the inputs must move the panel roles of both families and the CSS transition of a group
// item, a plain scope must keep the default spring, and a stylesheet that drops the reads, flattens the default easing or
// changes the default durations must fail those checks. Chromium only, one launch, no server: static markup under the
// published stylesheet.
const styles = await readFile(resolve(import.meta.dirname, '../../generated/styles.css'), 'utf8');
const h = React.createElement;
const assigned = {
  '--muxui-component-disclosuregroup-motion-duration': '123ms',
  '--muxui-component-disclosuregroup-transition-spring-duration': '77ms',
  '--muxui-component-disclosuregroup-transition-spring-easing': 'linear',
};
const content = () => [
  h(DisclosureGroup, { key: 'group', defaultExpandedIds: ['a'] }, h(Disclosure, { id: 'a', title: 'One' }, 'Body'), h(Disclosure, { id: 'b', title: 'Two' }, 'Body')),
  h(Activity, { key: 'activity', label: 'Activity', status: 'running', items: [{ id: '1', label: 'One', status: 'completed', details: 'More' }] }),
];
const markup = renderToString(h('div', null,
  h('div', { id: 'assigned', 'data-muxui-motion': 'full', style: assigned }, ...content()),
  h('div', { id: 'plain', 'data-muxui-motion': 'full' }, ...content())));

// Runs in the page: the motion roles each panel hands the runtime, and the CSS transition of the first group item.
function observe() {
  const read = (scope) => {
    const root = document.getElementById(scope);
    const panel = (selector) => {
      const style = getComputedStyle(root.querySelector(selector));
      const role = (part) => style.getPropertyValue(`--muxui-semantic-motion-content-resize-transition-${part}`).trim();
      return { visual: role('spring-visual-duration'), duration: role('duration'), easing: role('easing') };
    };
    const item = getComputedStyle(root.querySelector('.muxui-disclosure-group > .muxui-disclosure'));
    return {
      group: panel('.muxui-disclosure__motion-panel'),
      activity: panel('.muxui-activity__motion-panel'),
      item: { duration: item.transitionDuration, easing: item.transitionTimingFunction },
    };
  };
  return { assigned: read('assigned'), plain: read('plain') };
}

// The default spring: 268ms visual, 600ms, and the generated curve for bounce 0.38 (it overshoots to 1.08 and settles on 1).
// A computed `linear()` may spell each stop with a position (`0.1454 5.26316%`), so easings compare by their values.
const springStops = [0, 0.1454, 0.4333, 0.7134, 0.9176, 1.0339, 1.0792, 1.0799, 1.0596, 1.0348, 1.0143, 1.0011, 0.9946, 0.993, 0.9941, 0.9961, 0.998, 0.9994, 1.0002, 1];
const easingStops = (easing) => [...easing.matchAll(/linear\(([^)]*)\)/gu)].map(([, stops]) => stops.split(',').map((stop) => Number.parseFloat(stop)));
const isSpring = (easing, count) => { const curves = easingStops(easing); return curves.length === count && curves.every((stops) => stops.join() === springStops.join()); };

// The names of the checks that fail.
function failures({ assigned: set, plain }) {
  const moved = (roles) => roles.visual === '123ms' && roles.duration === '77ms' && roles.easing === 'linear';
  const spring = (roles) => roles.visual === '268ms' && roles.duration === '600ms' && isSpring(roles.easing, 1);
  return [
    ['assigned DisclosureGroup roles', moved(set.group)],
    ['assigned Activity roles', moved(set.activity)],
    ['assigned item transition', set.item.duration === '0.077s, 0.077s' && set.item.easing === 'linear, linear'],
    ['default DisclosureGroup roles', spring(plain.group)],
    ['default Activity roles', spring(plain.activity)],
    // The item transitions two properties, so its timing function is listed twice.
    ['default item transition', plain.item.duration === '0.6s, 0.6s' && isSpring(plain.item.easing, 2)],
  ].filter(([, ok]) => !ok).map(([name]) => name);
}

test('DisclosureGroup and Activity follow the motion duration and transition parts of their motion scope', { timeout: 60_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const run = async (css) => {
      await page.setContent(`<!doctype html><html data-muxui-color-scheme="light"><head><style>${css}</style></head><body>${markup}</body></html>`);
      return page.evaluate(observe);
    };
    const seen = await run(styles);
    assert.deepEqual(failures(seen), [], JSON.stringify(seen));
    // Each part's read replaced by `initial`: the roles and the item transition lose the assigned values.
    const withoutReads = styles.replaceAll(/var\(--muxui-component-disclosuregroup-transition-(?:spring-visual-duration|duration|easing)\)/gu, 'initial');
    assert.notEqual(withoutReads, styles, 'the stylesheet has part reads to drop');
    const dropped = failures(await run(withoutReads));
    for (const name of ['assigned DisclosureGroup roles', 'assigned Activity roles', 'assigned item transition']) assert.ok(dropped.includes(name), `dropping the reads must fail "${name}"`);
    // Wrong default durations: the generated motion duration and spring duration changed.
    const wrongDefault = styles.replaceAll('--muxui-component-disclosuregroup-motion-duration: 268ms', '--muxui-component-disclosuregroup-motion-duration: 999ms')
      .replaceAll('--muxui-component-disclosuregroup-transition-spring-duration: 600ms', '--muxui-component-disclosuregroup-transition-spring-duration: 987ms');
    assert.notEqual(wrongDefault, styles, 'the stylesheet has default durations to change');
    const wrong = failures(await run(wrongDefault));
    for (const name of ['default DisclosureGroup roles', 'default Activity roles', 'default item transition']) assert.ok(wrong.includes(name), `a wrong default must fail "${name}"`);
    // A flattened default easing: the spring easing declarations replaced by a curve with no overshoot.
    const flat = styles.replaceAll(/(--muxui-component-disclosuregroup-transition-spring-easing:)[^;]+;/gu, '$1 linear(0, 1);');
    assert.notEqual(flat, styles, 'the stylesheet has default easings to flatten');
    const flattened = failures(await run(flat));
    for (const name of ['default DisclosureGroup roles', 'default Activity roles', 'default item transition']) assert.ok(flattened.includes(name), `a flattened easing must fail "${name}"`);
  } finally {
    await browser.close();
  }
});

// The label gap. One rule gives the caller's own title node `gap: var(--muxui-component-disclosuregroup-label-gap)`, so a flex or grid title
// that sets no gap of its own separates its icon and label by the token (8px). A plain-text title has no element for the rule to match, so the
// trigger keeps its own action gap and layout, and the token moves nothing there. The rule is in the components layer, so unlayered caller CSS
// wins on whatever it sets, and the token still supplies the axis it leaves alone. Chromium only, static markup under the published stylesheet.
const flexTitle = (className) => h('span', { className, style: { display: 'flex', alignItems: 'center' } }, h('span', { className: 'mark' }, 'M'), 'Label');
const labelGapScope = (id, style, className) => h('div', { id, style }, h(DisclosureGroup, null,
  h(Disclosure, { id: 'a', title: flexTitle(className) }, 'Body'),
  h(Disclosure, { id: 'b', title: 'Plain' }, 'Body')));
const labelGapMarkup = renderToString(h('div', null,
  labelGapScope('default'),
  labelGapScope('moved', { '--muxui-component-disclosuregroup-label-gap': '20px' }),
  labelGapScope('caller', undefined, 'caller-title')));
// Unlayered, after the published stylesheet: sets one axis only.
const callerStyles = '.caller-title { column-gap: 3px; }';

// Runs in the page: the flex title's gaps, and the plain-text trigger's gap and box relative to itself.
function observeLabelGap() {
  const read = (scope) => {
    const root = document.getElementById(scope);
    const title = getComputedStyle(root.querySelector('.muxui-disclosure__trigger > span'));
    const trigger = root.querySelectorAll('.muxui-disclosure__trigger')[1];
    const chevron = trigger.querySelector('.muxui-disclosure__trigger-icon').getBoundingClientRect();
    const box = trigger.getBoundingClientRect();
    const probe = Object.assign(document.createElement('div'), { style: 'display: flex; gap: var(--muxui-semantic-layout-action-gap)' });
    root.append(probe);
    const action = getComputedStyle(probe).columnGap;
    probe.remove();
    const round = (value) => Math.round(value * 100) / 100;
    return {
      title: { column: title.columnGap, row: title.rowGap },
      plain: { gap: getComputedStyle(trigger).columnGap, action, layout: [box.width, box.height, chevron.left - box.left, chevron.top - box.top, chevron.width].map(round).join(' ') },
    };
  };
  return { default: read('default'), moved: read('moved'), caller: read('caller') };
}

// The names of the checks that fail.
function labelGapFailures({ default: base, moved, caller }) {
  return [
    ['flex title takes the default label gap', base.title.column === '8px' && base.title.row === '8px'],
    ['theme override moves the label gap', moved.title.column === '20px' && moved.title.row === '20px'],
    ['plain-text trigger keeps its action gap and layout', [base, moved, caller].every(({ plain }) => plain.gap === plain.action) && base.plain.layout === moved.plain.layout && base.plain.layout === caller.plain.layout],
    ['unlayered caller gap wins', caller.title.column === '3px'],
    ['label gap still supplies the axis the caller leaves alone', caller.title.row === '8px'],
  ].filter(([, ok]) => !ok).map(([name]) => name);
}

test('DisclosureGroup gives the title node the label gap, and a plain-text title keeps the trigger layout', { timeout: 60_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const run = async (css) => {
      await page.setContent(`<!doctype html><html data-muxui-color-scheme="light"><head><style>${css}</style><style>${callerStyles}</style></head><body>${labelGapMarkup}</body></html>`);
      return page.evaluate(observeLabelGap);
    };
    const seen = await run(styles);
    assert.deepEqual(labelGapFailures(seen), [], JSON.stringify(seen));
    assert.equal(seen.default.plain.gap, seen.default.plain.action, 'the probe reads the action gap');
    assert.notEqual(seen.default.plain.action, '8px', 'the action gap differs from the label gap, so the plain-text check can tell them apart');
    // Mutants. Each must fail the checks named for it, and the checks it does not concern must keep passing.
    const rule = /\.muxui-disclosure-group > [^{}]*> :not\(\.muxui-disclosure__trigger-icon\) \{[^}]*label-gap[^}]*\}/u.exec(styles)?.[0];
    assert.ok(rule, 'the stylesheet has the label gap rule');
    const mutants = [
      // The rule is gone.
      ['without the rule', styles.replace(rule, ''), ['flex title takes the default label gap', 'theme override moves the label gap', 'label gap still supplies the axis the caller leaves alone']],
      // The rule is outside the components layer, so its specificity beats the caller's.
      ['outside the layer', `${styles}\n${rule}`, ['unlayered caller gap wins']],
      // The rule sets the trigger's gap, which is what the token is not: every plain-text title would take the label gap.
      ['on the trigger', styles.replace(rule, rule.replace(' > :not(.muxui-disclosure__trigger-icon)', '')), ['flex title takes the default label gap', 'theme override moves the label gap', 'plain-text trigger keeps its action gap and layout', 'label gap still supplies the axis the caller leaves alone']],
    ];
    for (const [name, css, expected] of mutants) {
      assert.notEqual(css, styles, `the "${name}" mutant changes the stylesheet`);
      assert.deepEqual(labelGapFailures(await run(css)), expected, name);
    }
  } finally {
    await browser.close();
  }
});

// A standalone Disclosure title wraps inside a narrow container instead of being cut off, an unbroken word included, and a
// title that fits keeps the one-line box it had when the trigger did not wrap. Chromium only, static markup under the
// published stylesheet.
const wrapMarkup = renderToString(h('div', null, ...[
  ['long', 'Ban from !community@a-very-long-host.example and remove their posts'],
  ['short', 'Details'],
].map(([id, title]) => h('div', { key: id, id, style: { inlineSize: '200px' } }, h(Disclosure, { title }, 'Body')))));

test('a standalone Disclosure title wraps inside its container and a short title keeps its one-line box', { timeout: 60_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html data-muxui-color-scheme="light"><head><style>${styles}</style></head><body>${markup}${wrapMarkup}</body></html>`);
    const measure = (id, nowrap) => page.evaluate(([scope, force]) => {
      const column = document.getElementById(scope);
      const trigger = column.querySelector('.muxui-disclosure__trigger');
      trigger.style.whiteSpace = force ? 'nowrap' : '';
      const [own, box] = [trigger.getBoundingClientRect(), column.getBoundingClientRect()];
      return { width: own.width, height: own.height, right: own.right - box.right, overflow: trigger.scrollWidth - trigger.clientWidth, minHeight: parseFloat(getComputedStyle(trigger).minBlockSize) };
    }, [id, nowrap]);
    const long = await measure('long', false);
    assert.ok(long.right <= 0.5, `the long title stays inside its column (${long.right}px past it)`);
    assert.ok(long.overflow <= 0, `the long title is not clipped (${long.overflow}px)`);
    assert.ok(long.height > long.minHeight + 1, `the long title wraps onto more lines (${long.height}px)`);
    assert.deepEqual(await measure('short', false), await measure('short', true), 'a short title has the box it had on one line');
  } finally {
    await browser.close();
  }
});

// The trigger's hover and pressed fill takes the item's own outline at a group radius larger than half the trigger's height
// (3rem here, the trigger is about 45px): an open item's fill keeps the item's top corners and is square where the panel
// starts, a closed item's fill is the item's shape, and no fill reaches the panel. Points sit 2px or more clear of any
// edge or arc, so antialiasing does not reach them. Chromium only, static markup under the published stylesheet.
const radiusMarkup = renderToString(h('div', { style: { '--muxui-component-disclosuregroup-radius': '3rem', inlineSize: '320px', padding: '24px' } },
  h('div', { id: 'open' }, h(DisclosureGroup, { defaultExpandedIds: ['a'] },
    h(Disclosure, { id: 'a', title: 'One' }, 'Body'), h(Disclosure, { id: 'b', title: 'Two' }, 'Body'))),
  h('div', { id: 'closed', style: { marginBlockStart: '24px' } }, h(DisclosureGroup, null,
    h(Disclosure, { id: 'a', title: 'One' }, 'Body'), h(Disclosure, { id: 'b', title: 'Two' }, 'Body')))));

/** The colours of screenshot pixels, read back through a canvas. */
async function pixelsAt(page, points) {
  const shot = await page.screenshot({ type: 'png' });
  return page.evaluate(async ({ data, at }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    // The pixel that covers the point.
    return at.map(([x, y]) => [...context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data.slice(0, 3)]);
  }, { data: shot.toString('base64'), at: points });
}

test('DisclosureGroup paints the hovered or pressed trigger fill in the item\'s outline at a large group radius', { timeout: 60_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 480 } });
    // Transitions off, so a sample reads the settled fill.
    await page.setContent(`<!doctype html><html data-muxui-color-scheme="light"><head><style>${styles}</style><style>*, ::before, ::after { transition-duration: 0s !important; }</style></head><body style="margin: 0; background: #fff">${radiusMarkup}</body></html>`);
    const boxes = (scope) => page.evaluate((id) => [...document.querySelectorAll(`#${id} .muxui-disclosure`)].map((item) => {
      const box = item.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, header: item.querySelector('.muxui-disclosure__header').getBoundingClientRect().height };
    }), scope);
    const [open] = await boxes('open');
    const [first, last] = await boxes('closed');
    assert.ok(48 > open.header / 2, `the 3rem radius is past the cap, half the row (${open.header / 2}px)`);
    // A point inside the trigger box but outside the item's top-left arc, and one inside the arc by the header's bottom edge.
    const outsideTopArc = (item) => [item.x + 2, item.y + 4];
    const insideByHeaderBottom = (item) => [item.x + 3, item.y + item.header - 3];
    const fillCentre = (item) => [item.x + item.width * 0.6, item.y + item.header / 2];
    // `surface` is a point on an unfilled item surface, which the fill must differ from.
    const check = async (state, item, surface, expectations) => {
      const points = [[4, 4], surface, fillCentre(item), ...expectations.map(([, point]) => point)];
      const [blank, panel, fill, ...seen] = await pixelsAt(page, points);
      assert.notDeepEqual(fill, panel, `${state}: the fill differs from the item surface`);
      const reference = { page: blank, fill };
      for (const [index, [name, , expected]] of expectations.entries()) {
        const close = seen[index].every((channel, at) => Math.abs(channel - reference[expected][at]) <= 2);
        assert.ok(close, `${state}: ${name} is ${expected} (${reference[expected]}), saw ${seen[index]}`);
      }
      return panel;
    };
    const trigger = (scope, index) => page.locator(`#${scope} .muxui-disclosure__trigger`).nth(index);

    await trigger('open', 0).hover();
    const panelPoint = [open.x + open.width * 0.6, open.y + open.height - 6];
    const panel = await check('open item hovered', open, panelPoint, [
      ['outside the top-left arc', outsideTopArc(open), 'page'],
      ['inside the arc by the header bottom', insideByHeaderBottom(open), 'fill'],
      ['inside the arc by the header bottom, right', [open.x + open.width - 3, open.y + open.header - 3], 'fill'],
    ]);
    const [below] = await pixelsAt(page, [[open.x + 3, open.y + open.header + 3]]);
    assert.ok(below.every((channel, at) => Math.abs(channel - panel[at]) <= 2), `open item hovered: no fill under the header (${below})`);

    // Pressed with the pointer still over it, and pressed by the keyboard.
    await page.mouse.down();
    await check('open item pressed', open, panelPoint, [['outside the top-left arc', outsideTopArc(open), 'page']]);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await trigger('open', 0).focus();
    await page.keyboard.down(' ');
    const [pressedCorner, pageColour] = await pixelsAt(page, [outsideTopArc(open), [4, 4]]);
    await page.keyboard.up(' ');
    assert.deepEqual(pressedCorner, pageColour, 'open item pressed by the keyboard: no fill outside the top-left arc');

    // The focus ring keeps its outer edge, the row under the header, on an open and a closed item.
    const ringEdge = (item) => [item.x + item.width * 0.6, item.y + item.header + 0.5];
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    const unfocused = await pixelsAt(page, [ringEdge(open), ringEdge(first)]);
    // The keyboard was the last input, so focusing a trigger shows its ring.
    await trigger('open', 0).focus();
    const [openEdge] = await pixelsAt(page, [ringEdge(open)]);
    assert.notDeepEqual(openEdge, unfocused[0], 'open item focused: the ring shows its edge under the header');
    await trigger('closed', 0).focus();
    const [closedEdge] = await pixelsAt(page, [ringEdge(first)]);
    assert.notDeepEqual(closedEdge, unfocused[1], 'closed item focused: the ring shows its edge under the header');

    // A closed last item: its fill is the item's own shape, rounded at the bottom.
    await trigger('closed', 1).hover();
    await check('closed last item hovered', last, fillCentre(first), [
      ['outside the bottom-left arc', [last.x + 2, last.y + last.height - 5], 'page'],
      ['inside the bottom-left arc', [last.x + 8, last.y + last.height / 2], 'fill'],
    ]);
  } finally {
    await browser.close();
  }
});

// A group item's corners render the same closed and open. The group caps its radius at half the trigger row's height,
// so a closed item, only as tall as its row, never scales its corners down: at 3rem both states are the row's pill, and
// at the default both keep the same corner. The corner is read from pixels: where the item's surface starts along rows
// near its top-left corner, to a fraction of a pixel from the antialiased coverage. Chromium only, static markup under
// the published stylesheet.
const cornerScopes = [['large', '3rem'], ['default', undefined]];
const cornerMarkup = renderToString(h('div', { style: { inlineSize: '320px', padding: '24px' } }, ...cornerScopes.flatMap(([id, radius]) => [false, true].map((open) => h('div', {
  key: `${id}-${open}`, id: `${id}-${open ? 'open' : 'closed'}`, style: { '--muxui-component-disclosuregroup-radius': radius, marginBlockEnd: '24px' },
}, h(DisclosureGroup, { defaultExpandedIds: open ? ['a'] : [] }, h(Disclosure, { id: 'a', title: 'One' }, 'Body')))))));

test('DisclosureGroup renders an item\'s corners the same closed and open, at a large radius and at the default', { timeout: 60_000 }, async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 640 } });
    await page.setContent(`<!doctype html><html data-muxui-color-scheme="light"><head><style>${styles}</style></head><body style="margin: 0; background: #fff">${cornerMarkup}</body></html>`);
    const span = 40;
    const rows = [0.5, 1.5, 3.5, 6.5, 10.5];
    // How far in from the item's left edge its surface starts on each row: the summed share of each pixel the surface
    // does not cover, against the page and an inside pixel of the item.
    const insets = async (id) => {
      const box = await page.locator(`#${id} .muxui-disclosure`).boundingBox();
      const points = rows.flatMap((row) => Array.from({ length: span }, (_, at) => [box.x + at + 0.5, box.y + row]));
      const [blank, surface, ...seen] = await pixelsAt(page, [[4, 4], [box.x + box.width / 2, box.y + 12], ...points]);
      const covered = ([red]) => (blank[0] - red) / (blank[0] - surface[0]);
      return rows.map((_, index) => seen.slice(index * span, (index + 1) * span).reduce((sum, pixel) => sum + 1 - Math.min(1, Math.max(0, covered(pixel))), 0));
    };
    for (const [id] of cornerScopes) {
      const [closed, open] = [await insets(`${id}-closed`), await insets(`${id}-open`)];
      assert.ok(closed[0] > 4, `${id}: the corner is rounded (${closed[0].toFixed(2)}px in on the first row)`);
      for (const [index, row] of rows.entries()) {
        assert.ok(Math.abs(closed[index] - open[index]) <= 0.25, `${id}: the corner ${row}px down starts ${closed[index].toFixed(2)}px in closed and ${open[index].toFixed(2)}px open`);
      }
    }
  } finally {
    await browser.close();
  }
});
