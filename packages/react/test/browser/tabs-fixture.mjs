import assert from 'node:assert/strict';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// The Tab variants, scheme setups, contrast and Link-tab page that the tabs-*.test.mjs files share. Each test file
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
export async function withLinkTabs(engine, run) {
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
