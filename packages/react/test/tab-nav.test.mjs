import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { TabNav } from '../src/supplemental/tab-nav.ts';

const h = React.createElement;
const items = [
  { id: 'queue', label: 'Queue', href: '/queue' },
  { id: 'reports', label: 'Reports', href: '/reports' },
  { id: 'settings', label: 'Settings', href: '/settings' },
];
const parse = (props) => new JSDOM(renderToString(h(TabNav, { 'aria-label': 'Sections', items, ...props }))).window.document.querySelector('nav');

test('TabNav server-renders a named nav of links in the Tabs structure, with the current link marked', () => {
  const nav = parse({ value: 'reports', className: 'own', size: 'lg', variant: 'segment', orientation: 'vertical' });
  assert.equal(nav.className, 'muxui-tab-nav muxui-tabs own');
  assert.equal(nav.getAttribute('aria-label'), 'Sections');
  assert.deepEqual([nav.dataset.muxuiSize, nav.dataset.muxuiVariant, nav.dataset.muxuiStateOrientation], ['lg', 'segment', 'vertical']);
  assert.equal(nav.querySelector('.muxui-tabs__motion > ul.muxui-tab-nav__list.muxui-tabs__list').children.length, 3);
  const links = [...nav.querySelectorAll('li.muxui-tab-nav__item > a.muxui-tab-nav__link.muxui-tabs__tab')];
  assert.deepEqual(links.map((link) => link.getAttribute('href')), ['/queue', '/reports', '/settings']);
  assert.deepEqual(links.map((link) => link.querySelector('.muxui-tabs__tab-label').textContent), ['Queue', 'Reports', 'Settings']);
  assert.deepEqual(links.map((link) => link.getAttribute('aria-current')), [null, 'page', null]);
  assert.deepEqual(links.map((link) => link.hasAttribute('data-muxui-state-selected')), [false, true, false]);
  assert.equal(nav.querySelector('[role="tab"], [role="tablist"], [role="tabpanel"]'), null, 'no tab semantics');
});

test('TabNav defaults to underline, md and horizontal, and marks no link when value matches no item', () => {
  const nav = parse({ value: 'missing' });
  assert.deepEqual([nav.dataset.muxuiSize, nav.dataset.muxuiVariant, nav.dataset.muxuiStateOrientation], ['md', 'underline', 'horizontal']);
  assert.equal(nav.querySelector('[aria-current], [data-muxui-state-selected]'), null);
});

test('TabNav requires a name and refuses an unknown variant or size', () => {
  assert.throws(() => renderToString(h(TabNav, { items })), /TabNav requires label, aria-label, or aria-labelledby/u);
  assert.throws(() => renderToString(h(TabNav, { 'aria-label': 'Sections', items, variant: 'tabs' })), /TabNav variant must be one of: underline, pill, overflow, segment/u);
  assert.throws(() => renderToString(h(TabNav, { 'aria-label': 'Sections', items, size: 'xl' })), /TabNav size must be one of: sm, md, lg/u);
  assert.equal(parse({ 'aria-label': undefined, 'aria-labelledby': 'heading' }).getAttribute('aria-labelledby'), 'heading');
});
