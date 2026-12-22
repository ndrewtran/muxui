import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Avatar } from '../src/supplemental/avatar.ts';
import { Image } from '../src/supplemental/image.ts';
import { installDom } from './support/dom.mjs';

function imageElement(document) {
  const image = document.querySelector('img.muxui-image');
  assert.ok(image, 'expected a Mux image');
  return image;
}

function avatarRoot(document) {
  const root = document.querySelector('.muxui-avatar');
  assert.ok(root, 'expected an Avatar root');
  return root;
}

test('Image requires alt, preserves native media props, and renders Mux styling hooks', () => {
  assert.throws(
    () => renderToStaticMarkup(React.createElement(Image, { src: '/logo.svg' })),
    /Image requires an alt string/u,
  );

  const html = renderToStaticMarkup(React.createElement(Image, {
    src: '/logo.svg',
    srcSet: '/logo.svg 1x, /logo@2x.svg 2x',
    alt: 'Mux logo',
    width: 160,
    height: 96,
    loading: 'lazy',
    decoding: 'async',
    radius: 'md',
    fit: 'contain',
    className: 'consumer-image',
  }));
  const document = new JSDOM(html).window.document;
  const image = imageElement(document);
  assert.equal(image.getAttribute('alt'), 'Mux logo');
  assert.equal(image.getAttribute('src'), '/logo.svg');
  assert.equal(image.getAttribute('srcset'), '/logo.svg 1x, /logo@2x.svg 2x');
  assert.equal(image.getAttribute('width'), '160');
  assert.equal(image.getAttribute('height'), '96');
  assert.equal(image.getAttribute('loading'), 'lazy');
  assert.equal(image.getAttribute('decoding'), 'async');
  assert.equal(image.className, 'muxui-image muxui-image--radius-md muxui-image--fit-contain consumer-image');
  // Both dimensions keep the declared box so fit applies before and after load.
  assert.equal(image.style.getPropertyValue('--muxui-image-ratio'), '160 / 96');

  const decorative = imageElement(new JSDOM(renderToStaticMarkup(React.createElement(Image, {
    src: '/decorative.svg', alt: '',
  }))).window.document);
  assert.equal(decorative.getAttribute('alt'), '');
  assert.equal(decorative.classList.contains('muxui-image--fit-cover'), true);
  assert.equal(decorative.getAttribute('style'), null);

  const styled = imageElement(new JSDOM(renderToStaticMarkup(React.createElement(Image, {
    src: '/wide.svg', alt: '', width: '320', height: 180, style: { aspectRatio: '1', opacity: 0.5 },
  }))).window.document);
  assert.equal(styled.style.aspectRatio, '1 / 1', 'caller style wins');
  assert.equal(styled.style.opacity, '0.5');
});

test('Image recovers once, forwards errors and refs, and resets recovery for a new source', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  const restore = installDom(dom);
  const rootElement = document.querySelector('#root');
  const ref = React.createRef();
  let errorCount = 0;
  let loadCount = 0;
  let root;
  const render = (props = {}) => React.createElement(Image, {
    src: '/primary.svg',
    fallbackSrc: '/fallback.svg',
    alt: 'Workspace logo',
    width: 32,
    height: 32,
    ref,
    onError: () => { errorCount += 1; },
    onLoad: () => { loadCount += 1; },
    ...props,
  });
  try {
    await act(async () => { root = createRoot(rootElement); root.render(render()); });
    const image = imageElement(document);
    assert.equal(ref.current, image);
    assert.equal(image.getAttribute('src'), '/primary.svg');
    assert.equal(image.hasAttribute('data-muxui-fallback'), false);
    assert.equal(image.hasAttribute('data-muxui-error'), false);

    await act(async () => { image.dispatchEvent(new Event('error', { bubbles: false })); });
    assert.equal(errorCount, 1);
    assert.equal(imageElement(document).getAttribute('src'), '/fallback.svg');
    assert.equal(imageElement(document).getAttribute('data-muxui-fallback'), '');
    assert.equal(imageElement(document).hasAttribute('data-muxui-error'), false);

    await act(async () => { imageElement(document).dispatchEvent(new Event('load', { bubbles: false })); });
    assert.equal(loadCount, 1);
    await act(async () => { imageElement(document).dispatchEvent(new Event('error', { bubbles: false })); });
    assert.equal(errorCount, 2);
    assert.equal(imageElement(document).getAttribute('data-muxui-error'), '');
    assert.equal(imageElement(document).getAttribute('src'), '/fallback.svg');

    await act(async () => { root.render(render({ src: '/next.svg', fallbackSrc: '/next-fallback.svg' })); });
    assert.equal(imageElement(document).getAttribute('src'), '/next.svg');
    assert.equal(imageElement(document).hasAttribute('data-muxui-fallback'), false);
    assert.equal(imageElement(document).hasAttribute('data-muxui-error'), false);
    assert.equal(ref.current, imageElement(document));

    await act(async () => { root.render(render()); });
    assert.equal(imageElement(document).getAttribute('src'), '/primary.svg');
    assert.equal(imageElement(document).hasAttribute('data-muxui-fallback'), false);
    assert.equal(imageElement(document).hasAttribute('data-muxui-error'), false);

    await act(async () => {
      root.render(render({
        src: '/responsive.svg',
        srcSet: '/responsive.svg 1x, /responsive@2x.svg 2x',
        fallbackSrc: undefined,
        fallbackSrcSet: '/responsive-fallback.svg 1x',
      }));
    });
    await act(async () => { imageElement(document).dispatchEvent(new Event('error', { bubbles: false })); });
    assert.equal(imageElement(document).getAttribute('srcset'), '/responsive-fallback.svg 1x');
    assert.equal(imageElement(document).hasAttribute('data-muxui-fallback'), true);
    await act(async () => {
      root.render(render({
        src: '/responsive.svg',
        srcSet: '/responsive-next.svg 1x',
        fallbackSrc: undefined,
        fallbackSrcSet: '/responsive-next-fallback.svg 1x',
      }));
    });
    assert.equal(imageElement(document).getAttribute('srcset'), '/responsive-next.svg 1x');
    assert.equal(imageElement(document).hasAttribute('data-muxui-fallback'), false);
    assert.equal(imageElement(document).hasAttribute('data-muxui-error'), false);
  } finally {
    await act(async () => root?.unmount());
    restore();
  }
});

test('Avatar supports fallback-only content and avoids duplicate accessible names', () => {
  const fallbackOnly = new JSDOM(renderToStaticMarkup(React.createElement(
    Avatar.Root,
    { size: 'sm' },
    React.createElement(Avatar.Fallback, null, React.createElement('strong', null, 'WS')),
  ))).window.document;
  const fallback = avatarRoot(fallbackOnly).querySelector('.muxui-avatar__fallback');
  assert.equal(avatarRoot(fallbackOnly).dataset.muxuiImageState, 'fallback');
  assert.equal(fallback.hidden, false);
  assert.equal(fallback.textContent, 'WS');
  assert.equal(fallback.getAttribute('aria-hidden'), null);

  const named = new JSDOM(renderToStaticMarkup(React.createElement(
    Avatar.Root,
    { size: 'lg', 'aria-label': 'Workspace avatar' },
    React.createElement(Avatar.Image, { src: '/avatar.svg', alt: 'Workspace avatar' }),
    React.createElement(Avatar.Fallback, null, 'WS'),
  ))).window.document;
  const namedRoot = avatarRoot(named);
  const namedImage = namedRoot.querySelector('.muxui-avatar__image');
  assert.equal(namedRoot.getAttribute('role'), 'img');
  assert.equal(namedRoot.getAttribute('aria-label'), 'Workspace avatar');
  assert.equal(namedImage.getAttribute('aria-hidden'), 'true');
  assert.equal(namedRoot.querySelector('.muxui-avatar__fallback').getAttribute('aria-hidden'), 'true');
});

test('Avatar accepts fragments, treats unavailable sources as fallback, and rejects opaque wrappers', () => {
  const fragmented = new JSDOM(renderToStaticMarkup(React.createElement(
    Avatar.Root,
    null,
    React.createElement(React.Fragment, null,
      React.createElement(Avatar.Image, { src: '/avatar.svg', alt: 'Alex avatar' }),
      React.createElement(Avatar.Fallback, null, 'AX'),
    ),
  ))).window.document;
  // Server markup shows the fallback while the image loads; the root carries the alt name.
  const fragmentedRoot = avatarRoot(fragmented);
  assert.equal(fragmentedRoot.dataset.muxuiImageState, 'loading');
  assert.equal(fragmentedRoot.querySelector('.muxui-avatar__image').hidden, false);
  assert.equal(fragmentedRoot.querySelector('.muxui-avatar__image').getAttribute('aria-hidden'), 'true');
  assert.equal(fragmentedRoot.querySelector('.muxui-avatar__fallback').hidden, false);
  assert.equal(fragmentedRoot.querySelector('.muxui-avatar__fallback').getAttribute('aria-hidden'), 'true');
  assert.equal(fragmentedRoot.getAttribute('role'), 'img');
  assert.equal(fragmentedRoot.getAttribute('aria-label'), 'Alex avatar');

  assert.throws(
    () => renderToStaticMarkup(React.createElement(Avatar.Root, null, React.createElement(Avatar.Image, { src: '/avatar.svg' }))),
    /Avatar.Image requires an alt string/u,
  );

  const unavailable = new JSDOM(renderToStaticMarkup(React.createElement(
    Avatar.Root,
    null,
    React.createElement(Avatar.Image, { alt: 'Alex avatar' }),
    React.createElement(Avatar.Fallback, null, 'AX'),
  ))).window.document;
  const unavailableRoot = avatarRoot(unavailable);
  assert.equal(unavailableRoot.dataset.muxuiImageState, 'fallback');
  assert.equal(unavailableRoot.getAttribute('role'), 'img');
  assert.equal(unavailableRoot.getAttribute('aria-label'), 'Alex avatar');
  assert.equal(unavailableRoot.querySelector('.muxui-avatar__image').hidden, true);
  assert.equal(unavailableRoot.querySelector('.muxui-avatar__fallback').hidden, false);
  assert.equal(unavailableRoot.querySelector('.muxui-avatar__fallback').getAttribute('aria-hidden'), 'true');

  const decorativeUnavailable = new JSDOM(renderToStaticMarkup(React.createElement(
    Avatar.Root,
    null,
    React.createElement(Avatar.Image, { src: '  ', srcSet: '', alt: '' }),
    React.createElement(Avatar.Fallback, null, 'AX'),
  ))).window.document;
  const decorativeRoot = avatarRoot(decorativeUnavailable);
  assert.equal(decorativeRoot.getAttribute('role'), null);
  assert.equal(decorativeRoot.getAttribute('aria-label'), null);
  assert.equal(decorativeRoot.querySelector('.muxui-avatar__fallback').getAttribute('aria-hidden'), 'true');

  function OpaqueImageWrapper() {
    return React.createElement(Avatar.Image, { src: '/avatar.svg', alt: 'Alex avatar' });
  }
  assert.throws(
    () => renderToStaticMarkup(React.createElement(
      Avatar.Root,
      null,
      React.createElement(OpaqueImageWrapper),
      React.createElement(Avatar.Fallback, null, 'AX'),
    )),
    /direct children or fragment children/u,
  );
});

test('Avatar takes a named size or any length, and keeps the caller\'s style', () => {
  const root = (size, props) => avatarRoot(new JSDOM(renderToStaticMarkup(React.createElement(Avatar.Root, { size, ...props }))).window.document);
  for (const size of ['sm', 'md', 'lg']) {
    const named = root(size, { style: { margin: '4px' } });
    assert.equal(named.dataset.muxuiSize, size);
    assert.equal(named.className, `muxui-avatar muxui-avatar--${size}`);
    assert.equal(named.getAttribute('style'), 'margin:4px');
  }
  for (const [size, length] of [
    [96, '96px'], [24.5, '24.5px'], ['6rem', '6rem'], ['.5rem', '.5rem'], ['20cqi', '20cqi'], ['10dvh', '10dvh'], ['10svmin', '10svmin'], ['10lvi', '10lvi'],
    ['var(--profile-avatar)', 'var(--profile-avatar)'], ['clamp(3.5rem, calc(1rem + 20vw), 6rem)', 'clamp(3.5rem, calc(1rem + 20vw), 6rem)'],
  ]) {
    const custom = root(size, { className: 'mine', style: { margin: '4px', '--mine': '1' } });
    assert.equal(custom.dataset.muxuiSize, 'custom');
    assert.equal(custom.className, 'muxui-avatar mine');
    assert.equal(custom.getAttribute('style'), `margin:4px;--mine:1;--muxui-avatar-size:${length}`);
  }
  for (const size of [
    'xl', '', ' ', '96', '50%', '2em', '3ch', '0px', '-4px', '0rem', '6 rem', '6REM', 0, -8, Number.NaN, Number.POSITIVE_INFINITY, null, ['md'], {},
    'var()', 'var(--a', 'env(x)', 'var(--a); color: red; --b: var(--c)',
  ]) {
    assert.throws(() => root(size), { name: 'TypeError', message: /^Avatar size must be sm, md, lg, a number of pixels above 0, or a CSS length such as 96px, 6rem, var\(--size\) or clamp/u }, JSON.stringify(size));
  }
});

// The looks are pinned: a change here moves people to other colours, which is a breaking release.
test('Avatar colorKey gives a string one fixed colour, on the fallback only', async () => {
  const avatar = (props) => React.createElement(Avatar.Root, props, React.createElement(Avatar.Fallback, null, 'A'));
  for (const [colorKey, color] of [
    ['@ana@example.social', 'lime'], ['@Ana@example.social', 'fuchsia'], [' @ana@example.social', 'orange'],
    ['!ceramics@example.social', 'red'], ['@ирина@example.social', 'purple'], ['42', 'lime'],
  ]) {
    const root = avatarRoot(new JSDOM(renderToStaticMarkup(avatar({ colorKey }))).window.document);
    assert.equal(root.querySelector('.muxui-avatar__fallback').dataset.muxuiColor, color, JSON.stringify(colorKey));
    assert.deepEqual(root.getAttributeNames(), ['class', 'data-muxui-size', 'data-muxui-image-state'], 'the root carries nothing of the key');
  }

  const today = '<span class="muxui-avatar muxui-avatar--md" data-muxui-size="md" data-muxui-image-state="fallback"><span class="muxui-avatar__fallback">A</span></span>';
  for (const props of [{}, { colorKey: undefined }, { colorKey: '' }]) assert.equal(renderToStaticMarkup(avatar(props)), today);

  const server = renderToString(avatar({ colorKey: '@ирина@example.social' }));
  const dom = new JSDOM(`<!doctype html><div id="root">${server}</div>`, { url: 'http://localhost/' });
  const restore = installDom(dom);
  const consoleError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args);
  let root;
  try {
    await act(async () => {
      root = hydrateRoot(document.querySelector('#root'), avatar({ colorKey: '@ирина@example.social' }), { onRecoverableError: (error) => errors.push(error) });
    });
    assert.equal(document.querySelector('#root').innerHTML, server);
    assert.deepEqual(errors, []);
  } finally {
    await act(async () => root?.unmount());
    console.error = consoleError;
    restore();
  }
});

test('Avatar keeps a decorative fallback out of the accessibility tree after an image error', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  const restore = installDom(dom);
  const rootElement = document.querySelector('#root');
  let root;
  try {
    await act(async () => {
      root = createRoot(rootElement);
      root.render(React.createElement(
        Avatar.Root,
        null,
        React.createElement(Avatar.Image, { src: '/decorative.svg', alt: '' }),
        React.createElement(Avatar.Fallback, null, 'AX'),
      ));
    });
    const image = avatarRoot(document).querySelector('.muxui-avatar__image');
    await act(async () => { image.dispatchEvent(new Event('error', { bubbles: false })); });
    const avatar = avatarRoot(document);
    assert.equal(avatar.dataset.muxuiImageState, 'error');
    assert.equal(image.hidden, true);
    assert.equal(avatar.querySelector('.muxui-avatar__fallback').hidden, false);
    assert.equal(avatar.querySelector('.muxui-avatar__fallback').getAttribute('aria-hidden'), 'true');
    assert.equal(avatar.getAttribute('role'), null);
    assert.equal(avatar.getAttribute('aria-label'), null);
  } finally {
    await act(async () => root?.unmount());
    restore();
  }
});

test('Avatar swaps image and fallback states, forwards refs, and recovers on source changes', async () => {
  const server = renderToString(React.createElement(
    Avatar.Root,
    { size: 'md' },
    React.createElement(Avatar.Image, { src: '/avatar.svg', alt: 'Alex avatar' }),
    React.createElement(Avatar.Fallback, null, 'AX'),
  ));
  const dom = new JSDOM(`<!doctype html><div id="root">${server}</div>`, { url: 'http://localhost/' });
  const restore = installDom(dom);
  const rootElement = document.querySelector('#root');
  const rootRef = React.createRef();
  const imageRef = React.createRef();
  let errorCount = 0;
  let loadCount = 0;
  let root;
  const render = (src = '/avatar.svg') => React.createElement(
    Avatar.Root,
    { size: 'md', ref: rootRef },
    React.createElement(Avatar.Image, {
      ref: imageRef,
      src,
      alt: 'Alex avatar',
      onError: () => { errorCount += 1; },
      onLoad: () => { loadCount += 1; },
    }),
    React.createElement(Avatar.Fallback, null, 'AX'),
  );
  try {
    await act(async () => { root = hydrateRoot(rootElement, render()); });
    const avatar = avatarRoot(document);
    assert.equal(rootRef.current, avatar);
    assert.equal(imageRef.current, avatar.querySelector('.muxui-avatar__image'));
    assert.equal(avatar.dataset.muxuiImageState, 'loading');
    assert.equal(imageRef.current.hidden, false);
    assert.equal(avatar.querySelector('.muxui-avatar__fallback').hidden, false);
    assert.equal(avatar.getAttribute('role'), 'img');
    assert.equal(avatar.getAttribute('aria-label'), 'Alex avatar');

    await act(async () => { imageRef.current.dispatchEvent(new Event('error', { bubbles: false })); });
    assert.equal(errorCount, 1);
    assert.equal(avatarRoot(document).dataset.muxuiImageState, 'error');
    assert.equal(imageRef.current.hidden, true);
    assert.equal(avatarRoot(document).getAttribute('role'), 'img');
    assert.equal(avatarRoot(document).getAttribute('aria-label'), 'Alex avatar');
    assert.equal(avatarRoot(document).querySelector('.muxui-avatar__fallback').hidden, false);
    assert.equal(avatarRoot(document).querySelector('.muxui-avatar__fallback').getAttribute('aria-hidden'), 'true');

    await act(async () => { root.render(render('/new-avatar.svg')); });
    assert.equal(avatarRoot(document).dataset.muxuiImageState, 'loading');
    assert.equal(imageRef.current.getAttribute('src'), '/new-avatar.svg');
    assert.equal(imageRef.current.hidden, false);
    assert.equal(avatarRoot(document).querySelector('.muxui-avatar__fallback').hidden, false);
    assert.equal(avatarRoot(document).getAttribute('role'), 'img');
    assert.equal(avatarRoot(document).getAttribute('aria-label'), 'Alex avatar');

    await act(async () => { root.render(render('/avatar.svg')); });
    assert.equal(avatarRoot(document).dataset.muxuiImageState, 'loading');
    assert.equal(imageRef.current.getAttribute('src'), '/avatar.svg');
    assert.equal(imageRef.current.hidden, false);
    assert.equal(avatarRoot(document).querySelector('.muxui-avatar__fallback').hidden, false);

    await act(async () => { root.render(render('/new-avatar.svg')); });
    assert.equal(avatarRoot(document).dataset.muxuiImageState, 'loading');
    assert.equal(imageRef.current.getAttribute('src'), '/new-avatar.svg');
    assert.equal(imageRef.current.hidden, false);

    await act(async () => { imageRef.current.dispatchEvent(new Event('load', { bubbles: false })); });
    assert.equal(loadCount, 1);
    assert.equal(avatarRoot(document).dataset.muxuiImageState, 'loaded');
    // Once loaded, the image replaces the fallback and names itself.
    assert.equal(avatarRoot(document).querySelector('.muxui-avatar__fallback').hidden, true);
    assert.equal(imageRef.current.getAttribute('aria-hidden'), null);
    assert.equal(imageRef.current.getAttribute('alt'), 'Alex avatar');
    assert.equal(avatarRoot(document).getAttribute('role'), null);
    assert.equal(avatarRoot(document).getAttribute('aria-label'), null);
  } finally {
    await act(async () => root?.unmount());
    restore();
  }
});

test('native image errors before hydration recover without replaying callbacks', async () => {
  const server = renderToString(React.createElement(Image, {
    src: '/missing.svg',
    fallbackSrc: '/fallback.svg',
    alt: 'Workspace logo',
  }));
  const dom = new JSDOM(`<!doctype html><div id="root">${server}</div>`, { url: 'http://localhost/' });
  const restore = installDom(dom);
  const image = document.querySelector('.muxui-image');
  const rootElement = document.querySelector('#root');
  let errorCount = 0;
  let loadCount = 0;
  let root;
  Object.defineProperty(image, 'complete', { configurable: true, value: true });
  Object.defineProperty(image, 'naturalWidth', {
    configurable: true,
    get: () => image.getAttribute('src') === '/fallback.svg' ? 16 : 0,
  });
  try {
    await act(async () => {
      root = hydrateRoot(rootElement, React.createElement(Image, {
        src: '/missing.svg',
        fallbackSrc: '/fallback.svg',
        alt: 'Workspace logo',
        onError: () => { errorCount += 1; },
        onLoad: () => { loadCount += 1; },
      }));
    });
    assert.equal(image.getAttribute('src'), '/fallback.svg');
    assert.equal(image.hasAttribute('data-muxui-fallback'), true);
    assert.equal(image.hasAttribute('data-muxui-error'), false);
    assert.equal(errorCount, 0);
    assert.equal(loadCount, 0);
  } finally {
    await act(async () => root?.unmount());
    restore();
  }
});
