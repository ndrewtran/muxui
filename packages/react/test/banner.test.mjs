import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Banner } from '../src/supplemental/banner.ts';
import { createDom } from './support/dom.mjs';

const h = React.createElement;
const parse = (element) => new JSDOM(renderToString(element)).window.document;
const actions = [{ id: 'one', label: 'One', onAction: () => {} }, { id: 'two', label: 'Two', onAction: () => {} }];

test('Banner is a region named by its label, then its title, then Notice, and an alert when asked', () => {
  const full = parse(h(Banner, { title: 'Maintenance', icon: h('svg'), actions, link: { label: 'Status', href: '/status' }, dismissible: true, className: 'site', id: 'notice' }, 'Read-only on Saturday.')).querySelector('section');
  assert.equal(full.getAttribute('role'), 'region');
  assert.equal(full.className, 'muxui-banner site');
  assert.equal(full.id, 'notice');
  const title = full.querySelector('.muxui-banner__title');
  assert.equal(full.getAttribute('aria-labelledby'), title.id, 'the title names the region');
  assert.equal(full.querySelector('.muxui-banner__text').textContent, 'Maintenance Read-only on Saturday.');
  assert.equal(full.querySelector('.muxui-banner__icon').getAttribute('aria-hidden'), 'true');
  assert.deepEqual([...full.querySelectorAll('.muxui-banner__action')].map((node) => [node.tagName, node.textContent]), [['BUTTON', 'One'], ['BUTTON', 'Two']]);
  assert.equal(full.querySelector('a.muxui-banner__link').getAttribute('href'), '/status');
  assert.equal(full.querySelector('button.muxui-banner__dismiss').getAttribute('aria-label'), 'Dismiss notice');
  assert.deepEqual([full.dataset.muxuiTone, full.dataset.muxuiEmphasis, full.dataset.muxuiAlign], ['neutral', 'subtle', 'start']);

  const labelled = parse(h(Banner, { title: 'Maintenance', label: 'Site notice' }, 'Text')).querySelector('section');
  assert.equal(labelled.getAttribute('aria-label'), 'Site notice');
  assert.equal(labelled.getAttribute('aria-labelledby'), null);
  const plain = parse(h(Banner, null, 'Text')).querySelector('section');
  assert.equal(plain.getAttribute('aria-label'), 'Notice');
  assert.equal(plain.querySelector('.muxui-banner__actions, .muxui-banner__dismiss, .muxui-banner__icon, .muxui-banner__title'), null, 'nothing optional renders unasked');
  assert.equal(parse(h(Banner, { alert: true, role: 'note' }, 'Now')).querySelector('section').getAttribute('role'), 'alert');
});

test('Banner validates its options and takes at most two actions', () => {
  assert.throws(() => renderToString(h(Banner, { tone: 'info' }, 'x')), /Banner tone must be one of: neutral, brand, success, warning, danger\./u);
  assert.throws(() => renderToString(h(Banner, { emphasis: 'bold' }, 'x')), /Banner emphasis must be one of: subtle, solid, striped\./u);
  assert.throws(() => renderToString(h(Banner, { align: 'end' }, 'x')), /Banner align must be one of: start, center\./u);
  assert.throws(() => renderToString(h(Banner, { actions: [...actions, { id: 'three', label: 'Three', onAction: () => {} }] }, 'x')), /Banner takes at most two actions\./u);
  assert.throws(() => renderToString(h(Banner, { dismissControl: 'text' }, 'x')), /Banner dismissControl must be one of: icon, button\./u);
  assert.throws(() => renderToString(h(Banner, { actions: h('button') }, 'x')), /A page Banner takes its actions as a list\./u);
  assert.throws(() => renderToString(h(Banner, { placement: 'top' }, 'x')), /Banner placement must be one of: page, inline\./u);
  // Inline is subtle, at the start, in the page's colours and unnamed; an untyped caller's page-only option is an error, not dropped.
  const inline = (props) => () => renderToString(h(Banner, { placement: 'inline', ...props }, 'x'));
  for (const emphasis of ['solid', 'striped']) assert.throws(inline({ emphasis }), /An inline Banner is subtle only\./u, emphasis);
  assert.throws(inline({ align: 'center' }), /An inline Banner aligns to the start only\./u);
  for (const props of [{ customColor: '#6d28d9' }, { link: { label: 'Status', href: '/status' } }, { label: 'Notice' }, { alert: true }, { dismissControl: 'button' }]) {
    assert.throws(inline(props), /An inline Banner takes no customColor, link, label, alert or dismissControl/u, JSON.stringify(props));
  }
  assert.throws(inline({ role: 'region' }), /Banner role must be one of: status, alert\./u);
});

test('dismissControl button is a labelled Button after the actions and before the link, in place of the X, and needs dismissible', () => {
  const banner = (props) => parse(h(Banner, { dismissible: true, dismissControl: 'button', ...props }, 'Text')).querySelector('section');
  const group = (node) => [...node.querySelector('.muxui-banner__actions').children].map((control) => [control.tagName, control.textContent]);
  const link = { label: 'Status', href: '/status' };
  // Two actions is still the limit, and the dismiss Button is not one of them.
  const full = banner({ actions, link, dismissLabel: 'Dismiss' });
  assert.deepEqual(group(full), [['BUTTON', 'One'], ['BUTTON', 'Two'], ['BUTTON', 'Dismiss'], ['A', 'Status']]);
  const button = full.querySelector('.muxui-banner__dismiss-action');
  assert.equal(button.className, 'muxui-button muxui-banner__action muxui-banner__dismiss-action');
  assert.equal(button.dataset.muxuiSize, 'sm');
  assert.equal(button.getAttribute('aria-label'), null, 'its text is its name');
  assert.equal(full.querySelector('.muxui-banner__dismiss'), null, 'no X');
  assert.deepEqual(group(banner({})), [['BUTTON', 'Dismiss notice']], 'alone, the group renders for it, with the default label');
  // Not dismissible, it is not there, and the group goes with it when nothing else is in it.
  assert.equal(banner({ dismissible: false }).querySelector('.muxui-banner__actions'), null);
  assert.deepEqual(group(banner({ dismissible: false, link })), [['A', 'Status']]);
});

test('an inline Banner is an unnamed div with its role, a title line, a block message and any actions', () => {
  const inline = (props, children = 'Saved.') => parse(h(Banner, { placement: 'inline', ...props }, children)).body.firstElementChild;
  const full = inline({ role: 'alert', tone: 'danger', title: 'Not saved', icon: h('svg'), className: 'form-error', id: 'error', actions: h('form', { method: 'post' }, h('button', { type: 'submit' }, 'Retry')) },
    [h('p', { key: 'p' }, 'Two fields need a fix.'), h('ul', { key: 'ul' }, h('li', null, h('a', { href: '#name' }, 'Name')))]);
  assert.equal(full.tagName, 'DIV');
  assert.equal(full.getAttribute('role'), 'alert');
  assert.equal(full.className, 'muxui-banner form-error');
  assert.equal(full.id, 'error');
  assert.equal(full.getAttribute('aria-label'), null);
  assert.equal(full.getAttribute('aria-labelledby'), null);
  assert.deepEqual([full.dataset.muxuiPlacement, full.dataset.muxuiTone, full.dataset.muxuiEmphasis, full.dataset.muxuiAlign], ['inline', 'danger', 'subtle', 'start']);
  const title = full.querySelector('.muxui-banner__title');
  assert.equal(title.tagName, 'DIV', 'the title is a line of its own');
  assert.equal(title.id, '');
  const message = full.querySelector('.muxui-banner__message');
  assert.equal(message.tagName, 'DIV', 'the message is a block');
  assert.deepEqual([...message.children].map((node) => node.tagName), ['P', 'UL']);
  assert.equal(message.querySelector('a').getAttribute('href'), '#name');
  assert.equal(full.querySelector('.muxui-banner__actions > form > button[type="submit"]').textContent, 'Retry');

  assert.equal(inline({ role: 'status' }).getAttribute('role'), 'status');
  const plain = inline({});
  assert.equal(plain.getAttribute('role'), null, 'no role: part of the page from the start');
  assert.equal(plain.querySelector('.muxui-banner__actions, .muxui-banner__dismiss, .muxui-banner__icon, .muxui-banner__title'), null, 'nothing optional renders unasked');
  assert.equal(inline({ actions: [] }).querySelector('.muxui-banner__actions'), null, 'an empty list is no actions');
  assert.equal(inline({ dismissible: true }).querySelector('button.muxui-banner__dismiss').getAttribute('aria-label'), 'Dismiss notice');
});

test('a custom colour sets the fill and the more contrasting of white and black, and anything else falls back to the tone', () => {
  const custom = (customColor) => parse(h(Banner, { tone: 'warning', emphasis: 'solid', customColor }, 'x')).querySelector('section');
  const cases = [['#6d28d9', 'rgb(109 40 217)', '#ffffff'], ['#fde047', 'rgb(253 224 71)', '#000000'], ['#FFF', 'rgb(255 255 255)', '#000000'], ['rgb(0, 0, 0)', 'rgb(0 0 0)', '#ffffff'], ['rgba(10 20 30 / 100%)', 'rgb(10 20 30)', '#ffffff'],
    // The grey where white and black meet: white 4.54:1, black 4.62:1.
    ['#767676', 'rgb(118 118 118)', '#000000']];
  for (const [input, fill, foreground] of cases) {
    const node = custom(input);
    assert.equal(node.dataset.muxuiTone, 'custom', input);
    assert.equal(node.style.getPropertyValue('--muxui-banner-custom'), fill, input);
    assert.equal(node.style.getPropertyValue('--muxui-banner-custom-foreground'), foreground, input);
  }
  for (const input of ['red', '#12345', 'rgba(0, 0, 0, 0.5)', 'rgb(0 0 0 / 50%)', 'rgb(300, 0, 0)', 'oklch(0.5 0.1 200)', '']) {
    const node = custom(input);
    assert.equal(node.dataset.muxuiTone, 'warning', `${input} falls back to the tone`);
    assert.equal(node.style.getPropertyValue('--muxui-banner-custom'), '', input);
  }
});

test('Banner dismissal is kept by Banner, or by the caller, and reported once per press', async () => {
  const { restore } = createDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const calls = [];
  try {
    for (const [dismissControl, selector] of [['icon', '.muxui-banner__dismiss'], ['button', '.muxui-banner__dismiss-action']]) {
      const press = async () => act(async () => host.querySelector(selector).click());
      calls.length = 0;
      await act(async () => root.render(h(Banner, { key: dismissControl, dismissControl, dismissible: true, onDismiss: () => calls.push('own') }, 'Text')));
      await press();
      assert.equal(host.querySelector('.muxui-banner'), null, `${dismissControl}, uncontrolled: the Banner goes`);
      assert.deepEqual(calls, ['own'], dismissControl);

      const key = `controlled ${dismissControl}`;
      await act(async () => root.render(h(Banner, { key, dismissControl, dismissible: true, dismissed: false, onDismiss: () => calls.push('controlled') }, 'Text')));
      await press();
      assert.ok(host.querySelector('.muxui-banner'), `${dismissControl}, controlled: the Banner stays until the caller dismisses it`);
      assert.deepEqual(calls, ['own', 'controlled'], dismissControl);
      await act(async () => root.render(h(Banner, { key, dismissControl, dismissible: true, dismissed: true }, 'Text')));
      assert.equal(host.querySelector('.muxui-banner'), null, dismissControl);
    }

    await act(async () => root.render(h(Banner, { key: 'default', defaultDismissed: true }, 'Text')));
    assert.equal(host.querySelector('.muxui-banner'), null, 'defaultDismissed starts it dismissed');
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('Banner hydrates its server markup without a mismatch and forwards its ref', async () => {
  const { restore } = createDom();
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  const host = document.querySelector('#root');
  const ref = React.createRef();
  const element = h(Banner, { ref, title: 'Maintenance', customColor: '#6d28d9', emphasis: 'solid', actions, link: { label: 'Status', href: '/status' }, dismissible: true }, 'Text');
  host.innerHTML = renderToString(element);
  let root;
  try {
    await act(async () => { root = hydrateRoot(host, element, { onRecoverableError: (error) => errors.push(String(error)) }); });
    assert.deepEqual(errors, []);
    assert.equal(ref.current, host.querySelector('.muxui-banner'));
  } finally {
    await act(async () => root?.unmount());
    console.error = original;
    restore();
  }
});

test('each inline Banner tone draws its own edge token, that tone\'s icon colour at 20% over transparent', async () => {
  const styles = await readFile(new URL('../src/supplemental/banner.css', import.meta.url), 'utf8');
  const { tokens } = JSON.parse(await readFile(new URL('../../../catalog/tokens/default-theme.json', import.meta.url), 'utf8'));
  const cssVar = (id) => `var(--muxui-${id.replaceAll('.', '-')})`;
  // The declarations of the rule whose selector is exactly `selector`.
  const rule = (selector) => {
    const body = styles.match(new RegExp(`(?:^|\\n)${selector.replace(/[.[\]]/gu, '\\$&')}\\s*\\{([^}]*)\\}`, 'u'))?.[1];
    assert.ok(body, `banner.css has a ${selector} rule`);
    return Object.fromEntries([...body.matchAll(/([\w-]+):\s*([^;]+);/gu)].map(([, name, value]) => [name, value.trim()]));
  };
  assert.equal(rule(".muxui-banner[data-muxui-placement='inline']").border, '1px solid var(--muxui-banner-edge)');
  const base = rule('.muxui-banner');
  for (const tone of ['neutral', 'brand', 'success', 'warning', 'danger']) {
    const own = tone === 'neutral' ? base : { ...base, ...rule(`.muxui-banner[data-muxui-tone='${tone}']`) };
    const edge = `component.banner.${tone}-edge`;
    assert.equal(own['--muxui-banner-edge'], cssVar(edge), `${tone} reads its own edge`);
    const { mix } = tokens[edge] ?? {};
    assert.ok(mix, `${edge} is a mix`);
    assert.equal(cssVar(mix.token), own['--muxui-banner-icon'], `${edge} mixes the ${tone} icon colour`);
    assert.deepEqual([mix.space, mix.color, mix.weight], ['srgb', '#00000000', 0.2], `${edge} is that colour at 20% over transparent`);
  }
});
