import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Button } from '../src/button.ts';
import { Menu } from '../src/collections.mjs';

const h = React.createElement;
const icon = h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
const render = (element) => new JSDOM(renderToStaticMarkup(element)).window.document.querySelector('button');

test('Button puts its icon and label in their own parts, and keeps a plain label as it was', () => {
  const button = render(h(Button, { icon, iconOnly: 'narrow', variant: 'neutral' }, 'Share'));
  const label = button.querySelector(':scope > .muxui-button__label');
  assert.equal(button.dataset.muxuiIconOnly, 'narrow');
  assert.equal(button.dataset.muxuiVariant, 'neutral');
  assert.deepEqual([...label.children].map((part) => part.className), ['muxui-button__icon', 'muxui-button__text']);
  assert.equal(label.querySelector('.muxui-button__icon').getAttribute('aria-hidden'), 'true');
  assert.equal(label.querySelector('.muxui-button__text').textContent, 'Share');
  assert.equal(button.getAttribute('aria-label'), null);

  const withIcon = render(h(Button, { icon }, 'Share'));
  assert.equal(withIcon.hasAttribute('data-muxui-icon-only'), false, 'an icon alone keeps the label at every width');
  assert.ok(withIcon.querySelector('.muxui-button__icon + .muxui-button__text'));
  assert.equal(render(h(Button, null, 'Share')).innerHTML, '<span class="muxui-button__label">Share</span>');
  // An icon that renders nothing, as show && <Icon /> can, leaves no empty icon box.
  for (const nothing of [false, '', null]) {
    assert.equal(render(h(Button, { icon: nothing }, 'Share')).innerHTML, '<span class="muxui-button__label">Share</span>');
  }
});

test('a pending narrow Button is named by its text part alone, not the icon beside it', () => {
  const button = render(h(Button, { icon, iconOnly: 'narrow', pending: true }, 'Share'));
  const text = button.querySelector('.muxui-button__text');
  assert.equal(button.getAttribute('aria-labelledby'), text.id);
  assert.equal(text.textContent, 'Share');
  assert.equal(button.querySelector('.muxui-button__label').hasAttribute('id'), false);
});

test('an icon with no label renders no empty text part, so the icon centres', () => {
  const button = render(h(Button, { icon, 'aria-label': 'Add' }));
  assert.deepEqual([...button.querySelector('.muxui-button__label').children].map((part) => part.className), ['muxui-button__icon']);
});

test('Button iconOnly="narrow" requires an icon and a label that render something, and refuses an inline pending label', () => {
  for (const [props, children] of [[{}, 'Share'], [{ icon: null }, 'Share'], [{ icon: false }, 'Share'], [{ icon }, undefined], [{ icon }, ' '], [{ icon }, [null, '']]]) {
    assert.throws(() => renderToStaticMarkup(h(Button, { ...props, iconOnly: 'narrow' }, children)), /requires an icon and non-empty label children/u);
  }
  // A component's text is not known before it renders, so an element counts as a label.
  assert.doesNotThrow(() => renderToStaticMarkup(h(Button, { icon, iconOnly: 'narrow' }, h('span', null, 'Share'))));
  assert.throws(() => renderToStaticMarkup(h(Button, { icon, iconOnly: 'narrow', pending: true, showTextWhileLoading: true }, 'Share')), /cannot showTextWhileLoading/u);
  assert.throws(() => renderToStaticMarkup(h(Button, { icon, iconOnly: true }, 'Share')), /iconOnly must be one of: narrow/u);
});

test('Menu.Trigger iconOnly="narrow" renders Button\'s narrow form in the text trigger\'s neutral variant', () => {
  const trigger = (props) => render(h(Menu.Root, null, h(Menu.Trigger, { icon, iconOnly: 'narrow', ...props }, 'Share')));
  const button = trigger({});
  assert.ok(button.classList.contains('muxui-menu__trigger'));
  assert.equal(button.classList.contains('muxui-icon-button'), false);
  assert.equal(button.dataset.muxuiIconOnly, 'narrow');
  assert.equal(button.dataset.muxuiVariant, 'neutral');
  assert.equal(button.querySelector('.muxui-button__text').textContent, 'Share');
  assert.equal(trigger({ variant: 'ghost' }).dataset.muxuiVariant, 'ghost');
  assert.throws(() => trigger({ icon: undefined }), /requires an icon and non-empty label children/u);
  // iconOnly={true} keeps the IconButton form.
  const iconButton = render(h(Menu.Root, null, h(Menu.Trigger, { iconOnly: true, 'aria-label': 'Share' }, icon)));
  assert.ok(iconButton.classList.contains('muxui-icon-button'));
  assert.equal(iconButton.hasAttribute('data-muxui-icon-only'), false);
});
