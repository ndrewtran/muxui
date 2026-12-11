import assert from 'node:assert/strict';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// The Tab variants, scheme setups, contrast and Link-tab check that the tabs-*.test.mjs files share. Each test file
// picks its own engines.

export const hoverVariants = ['underline', 'pill', 'segment', 'overflow'];

export const hoverSetups = {
  attribute: (scheme) => ({ attributes: `data-muxui-color-scheme="${scheme}"`, style: '' }),
  property: (scheme) => ({ attributes: '', style: `color-scheme: ${scheme};` }),
  both: (scheme) => ({ attributes: `data-muxui-color-scheme="${scheme}"`, style: `color-scheme: ${scheme};` }),
};

export const schemePage = (entry) => (url) => {
  const { attributes, style } = hoverSetups[url.searchParams.get('setup')](url.searchParams.get('scheme'));
  return pageShell({
    attributes: `${attributes} data-muxui-motion="full"${style ? ` style="${style}"` : ''}`,
    head: '<link rel="stylesheet" href="/generated/styles.css">',
    bodyAttributes: 'style="margin: 24px; background: var(--muxui-semantic-surface-canvas)"',
    body: '<div id="root"></div>',
    entry,
  });
};

export const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
};
export const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const linkEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tabs } from '/src/collections.mjs';
import { Link } from '/src/components.ts';

const h = React.createElement;
const labels = ['First', 'Second', 'Third'];
const items = labels.map((label) => ({ id: label.toLowerCase(), label, panel: h('p', null, label + ' panel') }));
const links = (variant) => h('nav', { className: 'muxui-tabs', 'aria-label': variant + ' links' },
  h('div', { className: 'muxui-tabs__motion', 'data-muxui-tabs-variant': variant },
    h('div', { className: 'muxui-tabs__list' }, labels.map((label, index) => h(Link, {
      key: label, href: '#' + label, current: index === 0, className: 'muxui-tabs__tab', 'data-muxui-state-selected': index === 0 ? '' : undefined,
    }, h('span', { className: 'muxui-tabs__tab-label' }, label))))));
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  ${JSON.stringify(hoverVariants)}.map((variant) => h('div', { key: variant, style: { marginBlockEnd: '16px' } },
    h('div', { id: 'buttons-' + variant }, h(Tabs, { 'aria-label': variant, items, defaultValue: 'first', variant })),
    h('div', { id: 'links-' + variant }, links(variant))))));
`;

// Serialized into the page. Paints the tab's backgrounds onto a pixel and its label over them, and resolves the
// default content and tab foreground colours beside the tab.
function readTabLabel(tab) {
  const label = tab.querySelector('.muxui-tabs__tab-label') ?? tab;
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pixel = () => String(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  const paint = (color) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  };
  const resolved = (value) => {
    const probe = document.createElement('span');
    probe.style.color = value;
    tab.parentElement.append(probe);
    paint('#fff');
    paint(getComputedStyle(probe).color);
    probe.remove();
    return pixel();
  };
  const chain = [];
  for (let node = tab; node; node = node.parentElement) chain.unshift(node);
  paint('#fff');
  for (const node of chain) paint(getComputedStyle(node).backgroundColor);
  const fill = pixel();
  paint(getComputedStyle(label).color);
  const text = pixel();
  paint('#fff');
  paint(getComputedStyle(label).color);
  return {
    fill: fill.split(',').map(Number),
    text: text.split(',').map(Number),
    label: pixel(),
    defaultColor: resolved('var(--muxui-semantic-content-default)'),
    selected: tab.matches('[data-muxui-state-selected], [aria-selected="true"]'),
  };
}

/**
 * Starts a server and a browser for one Link-tab test and runs `run` with its page and helpers: `open` loads a scheme
 * setup, `read` reads a tab's label and fill once it settles, and `touchDown` and `touchCancel` press by touch. After
 * `run`, the page must have logged no errors.
 */
async function withLinkTabs(engine, run) {
  const { url, close } = await startServer({
    entries: ['src/collections.mjs', 'src/components.ts'],
    pages: { '/tabs-links.html': schemePage('/tabs-links-entry.mjs') },
    modules: { '/tabs-links-entry.mjs': linkEntry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const tab = await browser.newPage({ viewport: { width: 800, height: 900 }, locale: 'en-US' });
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    const open = async (setup, scheme) => {
      await tab.goto(`${url}/tabs-links.html?setup=${setup}&scheme=${scheme}`, { waitUntil: 'load' });
      await tab.waitForFunction((count) => document.querySelectorAll('.muxui-tabs__tab').length === count, hoverVariants.length * 6);
      await awaitFontsAndFrames(tab);
      await tab.mouse.move(0, 0);
    };
    const settle = (locator) => locator.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    const read = async (locator) => {
      await settle(locator);
      return locator.evaluate(readTabLabel);
    };
    const touchDown = (locator) => locator.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 2, isPrimary: true, button: 0, buttons: 1 });
    const touchCancel = (locator) => locator.dispatchEvent('pointercancel', { pointerType: 'touch', pointerId: 2, isPrimary: true });

    await run({ tab, open, read, touchDown, touchCancel });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await close();
  }
}

/**
 * Checks Link tabs for each of `setups` (keys of hoverSetups) in both schemes, one subtest of `t` each. Each
 * tabs-link-label*.test.mjs file passes its own literal list, so a part never passes with nothing selected.
 *
 * A list of navigation tabs is Mux Links that carry the tab classes. Link's own colours (rest, hover, pressed, and the
 * dark scheme's) must not reach such a tab: an unselected one paints the label a Tab button paints at rest, and the
 * default content colour hovered and pressed, at 4.5:1 on its fill. Pressed is checked under the pointer, with the
 * pointer moved off while the button is held (`:active` alone), and from a touch pointer that never hovers. A Tab
 * button takes the selection on a mouse press, so its touch press is the unselected pressed reference.
 */
export async function checkLinkLabels(t, engine, setups) {
  assert.ok(setups.length > 0 && setups.every((setup) => Object.hasOwn(hoverSetups, setup)), `unknown or empty scheme setups: ${JSON.stringify(setups)}`);
  await withLinkTabs(engine, async ({ tab, open, read, touchDown, touchCancel }) => {
    for (const setup of setups) {
      for (const scheme of ['light', 'dark']) {
        await t.test(`${scheme} scheme set by ${setup}`, async () => {
          const problems = [];
          for (const variant of hoverVariants) {
            await open(setup, scheme);
            const button = tab.locator(`#buttons-${variant} [role="tab"]`).nth(1);
            const link = tab.locator(`#links-${variant} .muxui-tabs__tab`).nth(1);
            const where = (state) => `${variant} link tab ${state} in the ${scheme} scheme set by ${setup}`;
            const expectDefault = (state, read) => {
              if (read.selected) problems.push(`${where(state)}: the tab became selected`);
              if (read.label !== read.defaultColor) problems.push(`${where(state)}: label rgb(${read.label}) is not the default content colour rgb(${read.defaultColor})`);
              const ratio = contrast(read.text, read.fill);
              if (ratio < 4.5) problems.push(`${where(state)}: label rgb(${read.text}) on fill rgb(${read.fill}) is ${ratio.toFixed(2)}:1`);
            };

            const [buttonRest, linkRest] = [await read(button), await read(link)];
            if (linkRest.label !== buttonRest.label) problems.push(`${where('at rest')}: label rgb(${linkRest.label}) is not the Tab button's rgb(${buttonRest.label})`);

            await touchDown(button);
            await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await button.elementHandle());
            const buttonTouch = await read(button);
            await touchCancel(button);
            if (buttonTouch.selected || buttonTouch.label !== buttonTouch.defaultColor) problems.push(`${variant} Tab button pressed by touch in the ${scheme} scheme set by ${setup}: label rgb(${buttonTouch.label}), selected ${buttonTouch.selected}`);

            const box = await link.boundingBox();
            await tab.mouse.move(box.x + (box.width / 2), box.y + (box.height / 2));
            await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-hovered'), await link.elementHandle());
            expectDefault('hovered', await read(link));
            await tab.mouse.down();
            await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await link.elementHandle());
            expectDefault('pressed', await read(link));
            await tab.mouse.move(box.x + (box.width / 2), box.y + 400);
            await tab.waitForFunction((node) => !node.matches(':hover') && node.matches(':active'), await link.elementHandle());
            expectDefault('held with the pointer moved off', await read(link));
            await tab.mouse.up();

            await open(setup, scheme);
            await touchDown(link);
            await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await link.elementHandle());
            expectDefault('pressed by touch', await read(link));
            await touchCancel(link);
          }
          assert.deepEqual(problems, []);
        });
      }
    }
  });
}
