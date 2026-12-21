import React from 'react';
import { ListBox } from '../../src/collections.mjs';

const h = React.createElement;

// A glyph with no colour of its own, so it draws in the icon box's colour.
const glyph = () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }, h('path', { d: 'M4 12h16' }));

const items = ({ disabled } = {}) => [
  h(ListBox.Item, { key: 'inbox', id: 'inbox', icon: glyph() }, 'Inbox'),
  h(ListBox.Item, { key: 'starred', id: 'starred', icon: glyph() }, 'Starred'),
  h(ListBox.Item, { key: 'drafts', id: 'drafts', icon: glyph(), disabled }, 'Drafts'),
];

// In each colour scheme: a single selection ListBox, whose selection layer draws the selected fill once ready; a
// multiple selection one, whose selected items keep their own fill, with Drafts disabled and selected; and a disabled
// ListBox with a value, whose layer draws under a faded item. Inbox starts selected; every item has an icon.
export function ListBoxSchemeSelectedFixture() {
  return h('main', null, ['dark', 'light'].map((scheme) => h('section', {
    key: scheme,
    'data-muxui-color-scheme': scheme,
    style: { display: 'flex', gap: 16, padding: 16, background: 'var(--muxui-semantic-surface-canvas)' },
  },
  h(ListBox, { id: `${scheme}-list`, 'aria-label': `${scheme} views`, defaultSelectedIds: ['inbox'] }, items()),
  h(ListBox, { id: `${scheme}-multiple`, 'aria-label': `${scheme} labels`, selectionMode: 'multiple', defaultSelectedIds: ['inbox', 'drafts'] }, items({ disabled: true })),
  h(ListBox, { id: `${scheme}-disabled`, 'aria-label': `${scheme} archive`, disabled: true, defaultSelectedIds: ['inbox'] }, items()))));
}
