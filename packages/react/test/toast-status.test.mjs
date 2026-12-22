import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createDom } from './support/dom.mjs';

// Toast's status parts and how long each variant stays: the icon per variant, the time-left ring only while a timer
// runs, and a danger toast that stays until it is dismissed unless it names a duration.

const installDom = () => createDom(undefined, { layoutStubs: true });

const moduleEnvironment = installDom();
const { Toast, ToastProvider, useToast } = await import('../src/overlays.ts');
moduleEnvironment.restore();

/** Renders a provider and returns its manager, the page, and a cleanup. */
async function mount(children = null) {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  let manager;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  const render = (next) => act(async () => root.render(React.createElement(ToastProvider, { maxVisible: 10 }, React.createElement(CaptureManager), next)));
  await render(children);
  return {
    manager: () => manager,
    render,
    toasts: () => [...document.body.querySelectorAll('.muxui-toast')],
    cleanup: async () => {
      if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
      env.restore();
    },
  };
}

const wait = (ms) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const ringOf = (toast) => toast.querySelector('.muxui-toast__dismiss .muxui-toast__time');

test('each variant shows its status icon first, hidden from assistive technology', async () => {
  const page = await mount();
  try {
    const icons = { neutral: 'lucide-info', success: 'lucide-circle-check', warning: 'lucide-triangle-alert', danger: 'lucide-circle-alert' };
    for (const variant of Object.keys(icons)) await act(async () => page.manager().add(variant, { variant, duration: 0 }));
    await act(async () => page.manager().add('none', { duration: 0 }));
    for (const toast of page.toasts()) {
      const message = toast.querySelector('.muxui-toast__message').textContent;
      const icon = toast.firstElementChild;
      assert.ok(icon.classList.contains('muxui-toast__icon'), `${message}: the icon is the first child`);
      assert.equal(icon.getAttribute('aria-hidden'), 'true');
      assert.ok(icon.querySelector('svg.muxui-toast__icon-glyph').classList.contains(icons[message] ?? icons.neutral), `${message}: ${icons[message] ?? icons.neutral}`);
    }
  } finally {
    await page.cleanup();
  }
});

test('the ring shows only while a timer runs: not for duration 0, nor for danger without a duration', async () => {
  const page = await mount();
  try {
    const cases = [
      ['neutral default', { variant: 'neutral' }, true],
      ['no variant', {}, true],
      ['success default', { variant: 'success' }, true],
      ['warning default', { variant: 'warning' }, true],
      ['danger default', { variant: 'danger' }, false],
      ['danger timed', { variant: 'danger', duration: 8000 }, true],
      ['neutral zero', { variant: 'neutral', duration: 0 }, false],
      ['danger zero', { variant: 'danger', duration: 0 }, false],
    ];
    for (const [message, options] of cases) await act(async () => page.manager().add(message, options));
    assert.equal(page.toasts().length, cases.length);
    for (const toast of page.toasts()) {
      const message = toast.querySelector('.muxui-toast__message').textContent;
      const [, , timed] = cases.find(([name]) => name === message);
      const ring = ringOf(toast);
      assert.equal(Boolean(ring), timed, `${message}: ${timed ? 'a ring' : 'no ring'}`);
      if (!ring) continue;
      assert.equal(ring.getAttribute('aria-hidden'), 'true', `${message}: the ring is hidden from assistive technology`);
      assert.equal(toast.querySelector('.muxui-toast__dismiss').getAttribute('aria-label'), 'Dismiss notification', 'the dismiss name is unchanged');
      assert.equal(ring.querySelectorAll('.muxui-toast__time-half > .muxui-toast__time-arc').length, 2);
    }
  } finally {
    await page.cleanup();
  }
});

test('the ring times its two halves from the duration, in whole steps for reduced motion', async () => {
  const page = await mount();
  try {
    // 5 s: halves of 2.5 s; reduced, 5 one-second steps, 3 for the end half and 2 for the start half.
    await act(async () => page.manager().add('five', { duration: 5000 }));
    // 4 s: 2 and 2 steps. 1.5 s rounds to 2 steps of 750 ms. 400 ms still takes the 2-step minimum.
    await act(async () => page.manager().add('four', { duration: 4000 }));
    await act(async () => page.manager().add('short', { duration: 1500 }));
    await act(async () => page.manager().add('tiny', { duration: 400 }));
    const timing = Object.fromEntries(page.toasts().map((toast) => {
      const { style } = ringOf(toast);
      const read = (name) => style.getPropertyValue(`--muxui-toast-time-${name}`);
      return [toast.querySelector('.muxui-toast__message').textContent, ['half', 'first', 'first-steps', 'second', 'second-steps'].map(read).join(' ')];
    }));
    assert.deepEqual(timing, {
      five: '2500ms 3000ms 3 2000ms 2',
      four: '2000ms 2000ms 2 2000ms 2',
      short: '750ms 750ms 1 750ms 1',
      tiny: '200ms 200ms 1 200ms 1',
    });
  } finally {
    await page.cleanup();
  }
});

test('a danger toast without a duration stays; with one it times out', async () => {
  const page = await mount();
  const dismissed = [];
  try {
    await act(async () => page.manager().add('Stays', { variant: 'danger', onDismiss: () => dismissed.push('Stays') }));
    await act(async () => page.manager().add('Leaves', { variant: 'danger', duration: 30, onDismiss: () => dismissed.push('Leaves') }));
    await act(async () => page.manager().add('Default', { variant: 'success', duration: 30, onDismiss: () => dismissed.push('Default') }));
    await wait(120);
    assert.deepEqual(dismissed.sort(), ['Default', 'Leaves']);
    assert.deepEqual(page.toasts().map((toast) => toast.querySelector('.muxui-toast__message').textContent), ['Stays']);
  } finally {
    await page.cleanup();
  }
});

test('a declarative Toast follows the same rules, and updating it in place keeps its ring', async () => {
  let update;
  function Owner() {
    const [props, setProps] = React.useState({ message: 'Saved', variant: 'success' });
    update = (next) => setProps((current) => ({ ...current, ...next }));
    return React.createElement(Toast, props);
  }
  const page = await mount(React.createElement(Owner));
  try {
    const [toast] = page.toasts();
    const ring = ringOf(toast);
    assert.ok(ring, 'a success Toast has a ring by default');
    assert.equal(ring.style.getPropertyValue('--muxui-toast-time-half'), '2500ms');
    // An in-place update keeps the toast and its ring element, so the ring's animation carries on.
    await act(async () => update({ message: 'Saved again', title: 'Draft' }));
    assert.equal(page.toasts()[0], toast);
    assert.equal(ringOf(toast), ring);
    assert.match(toast.textContent, /Saved again/u);
    // Danger without a duration changes how long it stays, so the notification is replaced by one without a ring.
    await act(async () => update({ variant: 'danger' }));
    await wait(600);
    const [danger] = page.toasts();
    assert.notEqual(danger, toast);
    assert.equal(danger.getAttribute('data-muxui-variant'), 'danger');
    assert.equal(ringOf(danger), null);
    // An explicit duration on danger brings the ring back.
    await act(async () => update({ duration: 9000 }));
    await wait(600);
    const [timed] = page.toasts();
    assert.equal(ringOf(timed)?.style.getPropertyValue('--muxui-toast-time-half'), '4500ms');
    // duration 0 keeps any variant without one.
    await act(async () => update({ variant: 'neutral', duration: 0 }));
    await wait(600);
    assert.equal(ringOf(page.toasts()[0]), null);
  } finally {
    await page.cleanup();
  }
});

test('a dismissed declarative Toast stays gone when a prop change would have replaced it', async () => {
  let update;
  const dismissals = [];
  function Owner() {
    const [props, setProps] = React.useState({ message: 'Saved', variant: 'neutral' });
    update = (next) => setProps((current) => ({ ...current, ...next }));
    return React.createElement(Toast, { ...props, onDismiss: () => dismissals.push(props.variant) });
  }
  const page = await mount(React.createElement(Owner));
  try {
    await act(async () => page.toasts()[0].querySelector('.muxui-toast__dismiss').click());
    await wait(600);
    assert.deepEqual(dismissals, ['neutral']);
    assert.equal(page.toasts().length, 0);
    // Danger without a duration would replace a shown toast; a dismissed one stays gone, as it does for a new duration.
    await act(async () => update({ variant: 'danger' }));
    await wait(100);
    assert.equal(page.toasts().length, 0, 'a variant change brings nothing back');
    await act(async () => update({ duration: 9000 }));
    await wait(100);
    assert.equal(page.toasts().length, 0, 'a duration change brings nothing back');
    // A timed-out Toast stays gone too.
    await page.render(null);
    await page.render(React.createElement(Toast, { message: 'Brief', duration: 30 }));
    await wait(200);
    assert.equal(page.toasts().length, 0);
    await page.render(React.createElement(Toast, { message: 'Brief', duration: 30, variant: 'danger' }));
    await wait(100);
    assert.equal(page.toasts().length, 0, 'the timed-out Toast does not come back as danger');
    // A remount, by a new key, shows it again.
    await page.render(React.createElement(Toast, { key: 'again', message: 'Brief', duration: 0 }));
    assert.equal(page.toasts().length, 1);
  } finally {
    await page.cleanup();
  }
});

test('a ToastProvider hidden and shown again by Activity starts with its timers running', async () => {
  const env = installDom();
  const root = createRoot(document.querySelector('#root'));
  let manager;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  const render = (mode) => act(async () => root.render(React.createElement(React.Activity, { mode }, React.createElement(ToastProvider, null, React.createElement(CaptureManager)))));
  try {
    assert.ok(React.Activity, 'this React has Activity');
    await render('visible');
    await render('hidden');
    // The teardown, which pauses the region, runs in a microtask.
    await act(async () => { await Promise.resolve(); });
    await render('visible');
    const dismissed = [];
    await act(async () => manager.add('After', { duration: 30, onDismiss: () => dismissed.push('After') }));
    const toast = document.body.querySelector('.muxui-toast');
    assert.equal(toast.hasAttribute('data-muxui-toast-paused-by-user'), false, 'the ring is not grey');
    await wait(150);
    assert.deepEqual(dismissed, ['After'], 'the toast times out');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('a declarative Toast comes back when Activity shows its provider again', async () => {
  const env = installDom();
  const root = createRoot(document.querySelector('#root'));
  const render = (mode) => act(async () => root.render(React.createElement(React.Activity, { mode },
    React.createElement(ToastProvider, null, React.createElement(Toast, { message: 'Stays', duration: 0 })))));
  const shown = () => [...document.body.querySelectorAll('.muxui-toast')].map((node) => node.querySelector('.muxui-toast__message').textContent);
  try {
    await render('visible');
    assert.deepEqual(shown(), ['Stays']);
    await render('hidden');
    // The provider's teardown runs in a microtask and clears the queue.
    await act(async () => { await Promise.resolve(); });
    await render('visible');
    await act(async () => { await Promise.resolve(); });
    assert.deepEqual(shown(), ['Stays'], 'the Toast enqueues again once its provider is active');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});
