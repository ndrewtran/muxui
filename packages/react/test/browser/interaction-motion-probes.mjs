import React from 'react';
import { renderToString } from 'react-dom/server';
import { InteractionMotionFixture } from '../fixtures/interaction-motion-fixture.mjs';
import { pageShell, withDeadline } from './harness.mjs';

// The page and the motion readers that the interaction-motion-*.test.mjs files share.

function documentHtml() {
  const body = renderToString(React.createElement('div', { id: 'root' }, React.createElement(InteractionMotionFixture)));
  return pageShell({ attributes: 'data-muxui-color-scheme="light" data-muxui-motion="full"', head: '<link rel="stylesheet" href="/generated/styles.css">', bodyAttributes: 'style="margin: 32px; display: flex; flex-direction: column; gap: 24px; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-strong);"', body, entry: '/test/fixtures/interaction-motion-browser-entry.mjs' });
}

export const serverOptions = {
  entries: ['src/components.ts', 'src/overlays.ts', 'src/supplemental/command-palette.ts', 'src/supplemental/alert-dialog.ts', 'src/supplemental/multi-select.ts', 'src/supplemental/tag-select.ts'],
  pages: { '/interaction-motion.html': documentHtml },
};

export async function readMetrics(page, selector) {
  return page.locator(selector).evaluate((node) => {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return {
      height: rect.height,
      width: rect.width,
      top: rect.top,
      left: rect.left,
      opacity: Number(style.opacity),
      translate: style.translate,
      transform: style.transform,
      modalY: Number.parseFloat(style.getPropertyValue('--muxui-modal-y')) || 0,
      modalScale: Number.parseFloat(style.getPropertyValue('--muxui-modal-scale')) || 1,
      styleHeight: node.style.height,
      styleOverflow: node.style.overflow,
      hidden: node.hasAttribute('hidden'),
      ariaHidden: node.getAttribute('aria-hidden'),
      inert: node.hasAttribute('inert') || node.inert === true,
      reduced: node.hasAttribute('data-muxui-motion-reduced'),
      entering: node.hasAttribute('data-muxui-state-entering'),
      exiting: node.hasAttribute('data-muxui-state-exiting') || node.hasAttribute('data-muxui-toast-exiting'),
    };
  });
}

export async function readDisclosureLayout(page, selector, { stableFrames = 0, padding } = {}) {
  return withDeadline(page.locator(selector).evaluate(async (panel, options) => {
    const host = panel.parentElement;
    const content = panel.firstElementChild;
    if (!host || !content) throw new Error('Disclosure motion wrapper is incomplete.');
    if (options.padding !== undefined) content.style.padding = options.padding;
    const number = (value) => Number.parseFloat(value) || 0;
    const read = () => {
      const hostStyle = getComputedStyle(host);
      const contentStyle = getComputedStyle(content);
      return {
        panelHeight: panel.getBoundingClientRect().height,
        hostHeight: host.getBoundingClientRect().height,
        contentHeight: content.getBoundingClientRect().height,
        hostPaddingTop: number(hostStyle.paddingTop),
        hostPaddingBottom: number(hostStyle.paddingBottom),
        contentPaddingTop: number(contentStyle.paddingTop),
        contentPaddingBottom: number(contentStyle.paddingBottom),
        contentPaddingLeft: number(contentStyle.paddingLeft),
        contentPaddingRight: number(contentStyle.paddingRight),
        styleHeight: panel.style.height,
        styleOverflow: panel.style.overflow,
        ariaHidden: panel.getAttribute('aria-hidden'),
        inert: panel.hasAttribute('inert') || panel.inert === true,
        hostHidden: host.hasAttribute('hidden'),
      };
    };
    if (!options.stableFrames) return read();

    let previous = read();
    let consecutiveStableFrames = 0;
    let minimumSampledPanelHeight = Infinity;
    const started = performance.now();
    while (performance.now() - started < 5000) {
      await new Promise(requestAnimationFrame);
      const current = read();
      minimumSampledPanelHeight = Math.min(minimumSampledPanelHeight, current.panelHeight);
      const settledOpen = !current.styleHeight
        && !current.styleOverflow
        && current.ariaHidden === null
        && !current.inert
        && !current.hostHidden
        && Math.abs(current.panelHeight - current.contentHeight) < 1;
      const stableGeometry = Math.abs(current.panelHeight - previous.panelHeight) < 0.1
        && Math.abs(current.hostHeight - previous.hostHeight) < 0.1
        && Math.abs(current.contentHeight - previous.contentHeight) < 0.1;
      consecutiveStableFrames = settledOpen && stableGeometry ? consecutiveStableFrames + 1 : 0;
      if (consecutiveStableFrames >= options.stableFrames) return { ...current, minimumSampledPanelHeight };
      previous = current;
    }
    throw new Error(`Disclosure layout did not settle: ${JSON.stringify(read())}`);
  }, { stableFrames, padding }), 10_000, `the disclosure layout of ${selector}`);
}

export async function captureDisclosureGroupMotion(page, triggerSelector, duration = 1150) {
  return withDeadline(page.locator(triggerSelector).evaluate(async (trigger, sampleDuration) => {
    const group = trigger.closest('.muxui-disclosure-group');
    if (!group) throw new Error('Disclosure trigger is outside its group.');
    const rows = [...group.children].filter((row) => row.classList.contains('muxui-disclosure'));
    const read = () => rows.map((row, index) => {
      const rect = row.getBoundingClientRect();
      const next = rows[index + 1];
      const nextRect = next?.getBoundingClientRect();
      const style = getComputedStyle(row);
      const panelHost = row.querySelector('.muxui-disclosure__panel-host');
      const content = row.querySelector('.muxui-disclosure__motion-content');
      const contentStyle = content && getComputedStyle(content);
      const icon = row.querySelector('.muxui-disclosure__trigger-icon');
      const iconMatrix = icon && new DOMMatrixReadOnly(getComputedStyle(icon).transform);
      return {
        expanded: row.hasAttribute('data-muxui-state-expanded'),
        top: rect.top,
        bottom: rect.bottom,
        panelHeight: panelHost?.getBoundingClientRect().height ?? 0,
        gapAfter: nextRect ? nextRect.top - rect.bottom : 0,
        marginBlockStart: Number.parseFloat(style.marginBlockStart) || 0,
        radiusTop: Number.parseFloat(style.borderTopLeftRadius) || 0,
        radiusBottom: Number.parseFloat(style.borderBottomLeftRadius) || 0,
        contentOpacity: contentStyle ? Number(contentStyle.opacity) : 1,
        contentTransform: contentStyle?.transform ?? 'none',
        iconAngle: iconMatrix ? Math.round(Math.atan2(iconMatrix.m12, iconMatrix.m11) * 180 / Math.PI) : 0,
      };
    });
    const before = read();
    trigger.click();
    const immediate = read();
    const frames = [];
    const started = performance.now();
    while (performance.now() - started < sampleDuration) {
      await new Promise(requestAnimationFrame);
      frames.push(read());
    }
    return { before, immediate, frames, after: read() };
  }, duration), duration + 10_000, `the disclosure group's motion from ${triggerSelector}`);
}

// Resolves with the in-flight geometry from the same frame that matched.
export async function waitForDisclosureIntermediate(page, selector) {
  const handle = await page.waitForFunction((value) => {
    const node = document.querySelector(value);
    const full = node?.firstElementChild?.scrollHeight ?? 0;
    const height = node?.getBoundingClientRect().height ?? 0;
    return full > 0 && height > 0.5 && height < full - 0.5 && { height, full };
  }, selector, { timeout: 1800 });
  try {
    return await handle.jsonValue();
  } finally {
    await handle.dispose();
  }
}

export async function waitForDisclosureOpen(page, selector) {
  await page.waitForFunction((value) => {
    const node = document.querySelector(value);
    const host = node?.parentElement;
    return Boolean(node)
      && !node.hasAttribute('aria-hidden')
      && !node.hasAttribute('inert')
      && !node.style.height
      && !node.style.overflow
      && !host?.hasAttribute('hidden');
  }, selector, { timeout: 5000 });
}

export async function waitForDisclosureClosed(page, selector) {
  await page.waitForFunction((value) => {
    const node = document.querySelector(value);
    const host = node?.parentElement;
    return Boolean(node)
      && (node.getBoundingClientRect().height ?? 1) <= 0.5
      && node.getAttribute('aria-hidden') === 'true'
      && node.hasAttribute('inert')
      && host?.hasAttribute('hidden');
  }, selector, { timeout: 5000 });
}

export async function waitForEntry(page, selector, independentTranslate = false) {
  await page.waitForFunction(([value, usesTranslate]) => {
    const node = document.querySelector(value);
    if (!node) return false;
    const style = getComputedStyle(node);
    const opacity = Number(style.opacity);
    const translate = style.translate;
    const transform = style.transform;
    return opacity < 0.99
      || (translate !== 'none' && translate !== '0px 0px')
      || (!usesTranslate && transform !== 'none' && transform !== 'matrix(1, 0, 0, 1, 0, 0)');
  }, [selector, independentTranslate], { timeout: 1800 });
}

export async function waitForModalIntermediate(page, selector) {
  const handle = await page.waitForFunction((value) => {
    const node = document.querySelector(value);
    if (!node) return false;
    const style = getComputedStyle(node);
    const opacity = Number(style.opacity);
    const y = Number.parseFloat(style.getPropertyValue('--muxui-modal-y'));
    const scale = Number.parseFloat(style.getPropertyValue('--muxui-modal-scale'));
    if (!(Number.isFinite(opacity) && opacity > 0 && opacity < 1
      && Number.isFinite(y) && y > -8 && y < 0
      && Number.isFinite(scale) && scale > 0.97 && scale < 1)) return false;
    return { opacity, modalY: y, modalScale: scale };
  }, selector, { timeout: 1800 });
  try {
    return await handle.jsonValue();
  } finally {
    await handle.dispose();
  }
}

export async function waitForSettledVisual(page, selector, independentTranslate = false) {
  await page.waitForFunction(([value, usesTranslate]) => {
    const node = document.querySelector(value);
    if (!node) return false;
    const style = getComputedStyle(node);
    return Number(style.opacity) >= 0.999
      && /^(?:none|0px(?: 0px)?)$/u.test(style.translate)
      && (usesTranslate || /^(?:none|matrix\(1, 0, 0, 1, 0, 0\))$/u.test(style.transform));
  }, [selector, independentTranslate], { timeout: 5000 });
}

export async function waitForReflow(page, selector) {
  await page.waitForFunction((value) => {
    const node = document.querySelector(value);
    if (!node) return false;
    const style = getComputedStyle(node);
    return style.translate !== 'none' && style.translate !== '0px 0px';
  }, selector, { timeout: 1800 });
}

export function disclosurePanel(id) {
  return `[data-motion-id="${id}"] .muxui-disclosure__motion-panel`;
}

export function toastSelector(id) {
  return `.muxui-toast.interaction-toast-${id}`;
}
