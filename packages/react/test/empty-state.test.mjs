import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { EmptyState } from '../src/supplemental/empty-state.ts';

const h = React.createElement;
const parse = (element) => new JSDOM(renderToString(element)).window.document.querySelector('.muxui-empty-state');

test('EmptyState renders its parts in order, with a decorative icon and no role', () => {
  const root = parse(h(EmptyState, { icon: h('svg'), title: 'No bookmarks', description: 'Bookmark a page to keep it here.', actions: h('button', { type: 'button' }, 'Import'), className: 'own', id: 'empty' }));
  assert.equal(root.tagName, 'DIV');
  assert.equal(root.className, 'muxui-empty-state own');
  assert.equal(root.id, 'empty');
  assert.equal(root.getAttribute('role'), null);
  assert.equal(root.getAttribute('data-muxui-size'), 'md');
  assert.deepEqual([...root.children].map((child) => child.className), ['muxui-empty-state__icon', 'muxui-empty-state__title', 'muxui-empty-state__description', 'muxui-empty-state__actions']);
  assert.equal(root.querySelector('.muxui-empty-state__icon').getAttribute('aria-hidden'), 'true');
  assert.equal(root.querySelector('.muxui-empty-state__title').tagName, 'P');
  const bare = parse(h(EmptyState, { title: 'No results', size: 'sm', icon: false, description: '', actions: [] }));
  assert.equal(bare.getAttribute('data-muxui-size'), 'sm');
  assert.deepEqual([...bare.children].map((child) => child.className), ['muxui-empty-state__title'], 'parts that render nothing are left out');
});

test('an EmptyState title is a heading of headingLevel when one is given', () => {
  assert.equal(parse(h(EmptyState, { title: 'No projects', headingLevel: 1 })).querySelector('.muxui-empty-state__title').tagName, 'H1');
  assert.equal(parse(h(EmptyState, { title: 'No projects', headingLevel: 2 })).querySelector('.muxui-empty-state__title').tagName, 'H2');
  assert.equal(parse(h(EmptyState, { title: 'No projects', headingLevel: 6 })).querySelector('.muxui-empty-state__title').tagName, 'H6');
});

test('EmptyState refuses a missing title, an unknown size or heading level, and keeps children and HTML off the root', () => {
  assert.throws(() => renderToString(h(EmptyState, { title: '' })), /EmptyState needs a title that says what is empty\./u);
  assert.throws(() => renderToString(h(EmptyState, {})), /EmptyState needs a title/u);
  for (const title of ['  ', h(React.Fragment), h(React.Fragment, null, ' ', null), [false, ''], h('span', null, '')]) {
    assert.throws(() => renderToString(h(EmptyState, { title })), /EmptyState needs a title/u);
  }
  assert.equal(parse(h(EmptyState, { title: h(React.Fragment, null, h('b', null, 3), ' tabs') })).querySelector('.muxui-empty-state__title').textContent, '3 tabs');
  // An iterable is taken apart once, so a Set or a generator of blank text is refused, at the top or inside an element, and one
  // with text renders all of it.
  function* words(...values) { yield* values; }
  for (const title of [new Set([' ', '']), words(' '), h('span', null, new Set([' '])), h(React.Fragment, null, words('', ' '))]) {
    assert.throws(() => renderToString(h(EmptyState, { title })), /EmptyState needs a title/u);
  }
  const title = (value) => parse(h(EmptyState, { title: value })).querySelector('.muxui-empty-state__title').textContent;
  assert.equal(title(new Set(['No ', 'tabs'])), 'No tabs');
  assert.equal(title(words('No ', 'tabs')), 'No tabs');
  assert.equal(title(h('span', null, words('No ', h('b', null, 'tabs')))), 'No tabs');
  assert.throws(() => renderToString(h(EmptyState, { title: 'x', size: 'lg' })), /EmptyState size must be one of: sm, md\./u);
  for (const headingLevel of [0, 7, '2']) {
    assert.throws(() => renderToString(h(EmptyState, { title: 'x', headingLevel })), /EmptyState headingLevel must be one of: 1, 2, 3, 4, 5, 6\./u);
  }
  const root = parse(h(EmptyState, { title: 'Empty', dangerouslySetInnerHTML: { __html: '<b>raw</b>' } }, 'stray child'));
  assert.equal(root.querySelector('b'), null);
  assert.doesNotMatch(root.textContent, /stray child/u);
});

test('EmptyState is silent by default and takes a role the caller gives it', () => {
  assert.equal(parse(h(EmptyState, { title: 'No results' })).getAttribute('role'), null);
  assert.equal(parse(h(EmptyState, { title: 'No results', role: 'status' })).getAttribute('role'), 'status');
});
