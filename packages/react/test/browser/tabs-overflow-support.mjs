import React from 'react';
import { renderToString } from 'react-dom/server';
import { OverflowEndsFixture } from '../fixtures/tabs-overflow-ends-fixture.mjs';
import { pageShell } from './harness.mjs';

// The overflow rows page and the helpers that tabs-overflow-ends.test.mjs and tabs-overflow-guard.test.mjs share. One
// server-rendered page is served twice: /static.html without its script, and /overflow-ends.html hydrated.

export const ENTRY = '/test/fixtures/tabs-overflow-ends-browser-entry.mjs';

export function documentHtml(entry) {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(OverflowEndsFixture)));
  return pageShell({
    attributes: 'data-muxui-color-scheme="light" data-muxui-motion="reduced"',
    head: '<link rel="stylesheet" href="/generated/styles.css"><style>.muxui-tabs__panels { display: none; } .overflow-ends-vertical .muxui-tabs { block-size: 12rem; }</style>',
    bodyAttributes: 'style="margin: 0; padding: 16px; background: var(--muxui-semantic-surface-canvas)"',
    body,
    entry,
  });
}

// Serialized into the page. Scrolls row `id` by `distance` towards its far end, or to the far end for Infinity, or back
// to its start for 0, and returns each tab's position along the axis just before and just after.
export function scrollRow([id, distance]) {
  const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
  const viewport = motion.querySelector('.muxui-tabs__motion-overflow-viewport');
  const vertical = motion.dataset.muxuiStateOrientation === 'vertical';
  const sign = !vertical && getComputedStyle(motion).direction === 'rtl' ? -1 : 1;
  const read = () => [...motion.querySelectorAll('.muxui-tabs__tab')].map((tab) => tab.getBoundingClientRect()[vertical ? 'top' : 'left']);
  const before = read();
  const max = vertical ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth;
  const current = Math.abs(vertical ? viewport.scrollTop : viewport.scrollLeft);
  const target = distance === Infinity ? max : distance === 0 ? 0 : current + distance;
  if (vertical) viewport.scrollTop = target;
  else viewport.scrollLeft = sign * target;
  return { before, after: read() };
}

// Serialized into the page. Which tab is selected in row `id`, and the page's hash, which a TabNav link navigates.
export function activation(id) {
  const tabs = [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)];
  return { selected: tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'), hash: location.hash };
}

// Serialized into the page. The tab of row `id` under a point, by index, with the hash its link goes to.
export function tabAt([id, { x, y }]) {
  const tab = document.elementFromPoint(x, y)?.closest('.muxui-tabs__tab');
  return tab && { index: [...document.querySelectorAll(`#${id} .muxui-tabs__tab`)].indexOf(tab), hash: tab.getAttribute('href') };
}

// Whether `after` is the activation of `tab`: Tabs selects it, and a TabNav link navigates to its hash.
export const activated = (kind, after, tab) => (kind === 'tabs' ? after.selected === tab.index : after.hash === tab.hash);

export const centre = (locator) => locator.evaluate((node) => {
  const rect = node.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
});

export const ends = (page, id) => page.evaluate((id) => {
  const motion = document.getElementById(id).querySelector('.muxui-tabs__motion');
  return [motion.hasAttribute('data-muxui-tabs-scroll-before'), motion.hasAttribute('data-muxui-tabs-scroll-after')];
}, id);
