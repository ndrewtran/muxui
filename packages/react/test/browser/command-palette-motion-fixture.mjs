import assert from 'node:assert/strict';
import { recordFrames } from '../fixtures/frame-recorder.mjs';
import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';

// The translucent CommandPalette page, its slowed modal motion and the frame readers that the
// command-palette-motion-*.test.mjs files share. Each test file picks its own engines.

const motionEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AlertDialog } from '/src/supplemental/alert-dialog.ts';
import { CommandPalette } from '/src/supplemental/command-palette.ts';

const h = React.createElement;
// ?translucent and ?scrim set those props on the palette; ?alert renders an AlertDialog in its place.
const params = new URLSearchParams(location.search);
createRoot(document.getElementById('root')).render(params.has('alert')
  ? h(AlertDialog.Root, null,
    h(AlertDialog.Trigger, { id: 'motion-trigger' }, 'Delete'),
    h(AlertDialog.Backdrop, null, h(AlertDialog.Popup, null, h(AlertDialog.Content, null,
      h(AlertDialog.Title, null, 'Delete item'),
      h(AlertDialog.Actions, null, h(AlertDialog.Close, null, 'Cancel'))))))
  : h(CommandPalette.Root, null,
    h(CommandPalette.Trigger, { id: 'motion-trigger' }, 'Commands'),
    h(CommandPalette.Backdrop, { scrim: params.has('scrim') }, h(CommandPalette.Popup, { translucent: params.has('translucent') },
      h(CommandPalette.Title, null, 'Commands'),
      // An empty stretch of the Popup, where only the page behind it shows.
      h('div', { id: 'motion-glass', style: { height: '240px' } })))));
`;

// Sharp stripes, which the translucent Popup's blur turns into an even grey.
const motionPage = pageShell({
  attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"',
  head: '<link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin: 0; min-height: 100vh; background: repeating-linear-gradient(90deg, #000 0 6px, #fff 6px 12px)"',
  body: '<div id="root"></div>',
  entry: '/command-palette-motion-entry.mjs',
});

// The modal motion, slowed so each open and close spans many frames and screenshots.
const SLOWED = '1500ms';
export const modalParts = {
  backdrop: '.muxui-command-palette__backdrop, .muxui-alert-dialog__backdrop',
  popup: '.muxui-command-palette__popup, .muxui-alert-dialog__popup',
};

// Serialized into the page by recordFrames, so it must stay self-contained.
export function sampleModal(parts) {
  const backdrop = document.querySelector(parts.backdrop);
  const popup = document.querySelector(parts.popup);
  if (!backdrop || !popup) return null;
  const backdropStyle = getComputedStyle(backdrop);
  const popupStyle = getComputedStyle(popup);
  // The alpha of the computed scrim colour: the value after the slash of color() and the like, or rgba()'s fourth.
  const color = backdropStyle.backgroundColor;
  const alpha = /\/\s*([\d.]+)\s*\)$/u.exec(color)?.[1] ?? /^rgba\((?:[^,]+,){3}\s*([\d.]+)\)$/u.exec(color)?.[1] ?? '1';
  return {
    backdrop: Number(backdropStyle.opacity),
    fading: backdrop.getAnimations().some((animation) => animation.transitionProperty === 'opacity'),
    scrim: Number(alpha),
    popup: Number(popupStyle.opacity),
    y: Number.parseFloat(popupStyle.getPropertyValue('--muxui-modal-y')) || 0,
    scale: Number.parseFloat(popupStyle.getPropertyValue('--muxui-modal-scale')) || 1,
  };
}

// Whether the open modal has settled: the Popup at rest and the Backdrop's transitions done. Serialized like sampleModal.
export function modalSettled(parts) {
  const backdrop = document.querySelector(parts.backdrop);
  const popup = document.querySelector(parts.popup);
  if (!backdrop || !popup || backdrop.hasAttribute('data-muxui-state-entering')) return false;
  if (backdrop.getAnimations().some((animation) => animation.playState === 'running')) return false;
  const style = getComputedStyle(popup);
  return Number(style.opacity) === 1
    && Math.abs(Number.parseFloat(style.getPropertyValue('--muxui-modal-y')) || 0) < 0.01
    && Math.abs((Number.parseFloat(style.getPropertyValue('--muxui-modal-scale')) || 1) - 1) < 0.0001;
}

// The mean change in luminance between neighbouring pixels of each PNG: about 42 for the bare stripes, near 0 once blurred.
export function sharpness(images) {
  return Promise.all(images.map(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data, width } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const luminance = (pixel) => (0.2126 * data[pixel * 4]) + (0.7152 * data[(pixel * 4) + 1]) + (0.0722 * data[(pixel * 4) + 2]);
    let sum = 0;
    let count = 0;
    for (let pixel = 0; (pixel + 1) * 4 < data.length; pixel += 1) {
      if (pixel % width === width - 1) continue;
      sum += Math.abs(luminance(pixel) - luminance(pixel + 1));
      count += 1;
    }
    return sum / count;
  }));
}

/**
 * Starts a server and a browser for one CommandPalette motion test and runs `run` with `open`, which loads the page
 * with the modal motion slowed, and `cycle`, which records the frames of one open and close. After `run`, the pages
 * must have logged no errors.
 */
export async function withMotion(engine, run) {
  const { url, close } = await startServer({
    entries: ['src/supplemental/alert-dialog.ts', 'src/supplemental/command-palette.ts'],
    pages: { '/command-palette-motion.html': motionPage },
    modules: { '/command-palette-motion-entry.mjs': motionEntry },
  });
  let browser;
  try {
    browser = await launchBrowser(engine);
    const errors = [];
    const open = async (query) => {
      const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US', reducedMotion: 'no-preference' });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${url}/command-palette-motion.html?${query}`, { waitUntil: 'load' });
      await page.locator('#motion-trigger').waitFor();
      await awaitFontsAndFrames(page);
      await page.evaluate((duration) => {
        for (const token of ['enter-duration', 'transition-spring-duration', 'dismiss-transition-duration']) {
          document.documentElement.style.setProperty(`--muxui-semantic-motion-modal-${token}`, duration);
        }
      }, SLOWED);
      return page;
    };
    // The frames from the Trigger press until the modal settles and from Escape until it leaves, and the frame at rest.
    const cycle = async (page) => {
      const opening = await recordFrames(page, sampleModal, modalParts);
      await page.locator('#motion-trigger').click();
      await page.waitForFunction(modalSettled, modalParts);
      const opened = await opening.stop();
      const rest = await page.evaluate(sampleModal, modalParts);
      const closing = await recordFrames(page, sampleModal, modalParts);
      await page.keyboard.press('Escape');
      await page.locator(modalParts.popup).waitFor({ state: 'detached' });
      return { opened, closed: await closing.stop(), rest };
    };

    // A GPU-less engine (CI's Linux WebKit) compiles its software renderer's shaders on its first blurred draw and
    // freezes long enough to swallow the slowed motion, so one unmeasured cycle pays for that first. Its page errors
    // count like any other page's.
    const warmUp = await open('translucent&scrim');
    await cycle(warmUp);
    await warmUp.close();

    await run({ open, cycle });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await close();
  }
}
