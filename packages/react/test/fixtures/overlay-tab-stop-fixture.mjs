import React from 'react';
import { Popover } from '../../src/overlays.ts';
import { Button } from '../../src/button.ts';

const h = React.createElement;

const SENTENCE = 'The quarterly report lists every change to the shared budget, who approved it, and when it took effect.';

/** `count` paragraphs of plain text, each two sentences long. */
function paragraphs(count) {
  return Array.from({ length: count }, (_, index) => h('p', { key: index }, `${index + 1}. ${SENTENCE} ${SENTENCE}`));
}

/** Fills a shadow root with a field and a scroller of four paragraphs, 80px tall, once. */
function attachShadowContent(host) {
  if (!host || host.shadowRoot) return;
  const root = host.attachShadow({ mode: 'open' });
  const text = Array.from({ length: 4 }, (_, index) => `<p>${index + 1}. ${SENTENCE}</p>`).join('');
  root.innerHTML = `<input id="field" aria-label="Shadow note"><div id="scroller" tabindex="0" style="height: 80px; overflow-y: auto">${text}</div>`;
}

/** Wraps the host's own children in a shadow root's 80px scroller, through a slot, once. */
function attachSlotScroller(host) {
  if (!host || host.shadowRoot) return;
  host.attachShadow({ mode: 'open' }).innerHTML = '<div id="slot-scroller" style="height: 80px; overflow-y: auto"><slot></slot></div>';
}

/**
 * A Popover named Details whose content is `text` (30 paragraphs), `text-short` (8, which fit a tall window), or the
 * tall text plus one link (`link`), a textarea (`textarea`), a disabled button and a span with tabIndex -1
 * (`disabled`), a button that counts its presses in window.presses (`button`), a scrolling region with its own Tab stop
 * (`inner`), a line too wide for the surface and one that scrolls sideways in `dir`, on a page as wide (`wide`),
 * one short paragraph and a line too wide for the surface (`wide-short`, which fits the surface's height), a column
 * scrolled from its bottom (`reverse`, a flex column-reverse scroller ahead of the text), a shadow root holding a
 * field and a scroller (`shadow`), or four paragraphs a shadow root's scroller shows through a slot (`slotted`), with an optional `colorScheme`. Fixed #before and #after buttons sit either side of
 * the trigger, in view, with tabindex 0 so WebKit's default Tab reaches them; the page below is taller than the
 * window. window.setModal(boolean) changes the Popover's mode while it is open.
 */
export function OverlayTabStopFixture({ content = 'text', modal: initialModal = false, colorScheme, dir }) {
  const [modal, setModal] = React.useState(initialModal);
  React.useEffect(() => {
    window.setModal = setModal;
    document.documentElement.dataset.ready = 'true';
  }, []);
  const body = content === 'text-short' ? paragraphs(8) : content === 'wide-short' ? [
    h('p', { key: 'short' }, SENTENCE),
    h('p', { key: 'wide', style: { whiteSpace: 'nowrap' } }, `${SENTENCE} ${SENTENCE} ${SENTENCE}`),
  ] : content === 'reverse' ? [
    h('div', { key: 'reverse', id: 'reverse', tabIndex: 0, role: 'region', 'aria-label': 'Log', style: { display: 'flex', flexDirection: 'column-reverse', height: '80px', overflowY: 'auto' } }, paragraphs(4)),
    ...paragraphs(30),
  ] : [
    ...paragraphs(30),
    content === 'link' && h('a', { key: 'link', id: 'link', href: '#details' }, 'Read the full report'),
    content === 'textarea' && h('textarea', { key: 'textarea', id: 'note', 'aria-label': 'Note', rows: 2 }),
    content === 'disabled' && h('button', { key: 'button', id: 'disabled-button', type: 'button', disabled: true }, 'Approve'),
    content === 'disabled' && h('span', { key: 'span', id: 'untabbable', tabIndex: -1 }, 'Not in the Tab order'),
    content === 'button' && h('button', { key: 'inside', id: 'inside', type: 'button', onClick: () => { window.presses = (window.presses ?? 0) + 1; } }, 'Approve'),
    content === 'inner' && h('div', { key: 'inner', id: 'inner', tabIndex: 0, role: 'region', 'aria-label': 'History', style: { height: '80px', overflowY: 'auto' } }, paragraphs(4)),
    content === 'wide' && h('p', { key: 'wide', style: { whiteSpace: 'nowrap' } }, `${SENTENCE} ${SENTENCE} ${SENTENCE}`),
    content === 'wide' && h('pre', { key: 'code', id: 'code', tabIndex: 0, dir, style: { overflowX: 'auto' } }, `${SENTENCE} ${SENTENCE} ${SENTENCE}`),
    content === 'shadow' && h('div', { key: 'shadow', id: 'shadow-host', ref: attachShadowContent }),
    content === 'slotted' && h('div', { key: 'slotted', id: 'slot-host', ref: attachSlotScroller }, paragraphs(4)),
  ];
  return h('main', null,
    h('header', { style: { position: 'fixed', top: 0, insetInline: 0, display: 'flex', gap: '16px', padding: '8px 16px' } },
      h('button', { id: 'before', type: 'button', tabIndex: 0 }, 'Before'),
      h(Popover, { 'aria-label': 'Details', trigger: h(Button, { id: 'trigger' }, 'Open details'), modal, colorScheme }, body),
      h('button', { id: 'after', type: 'button', tabIndex: 0 }, 'After')),
    h('div', { style: { height: '2400px', width: content === 'wide' ? '3000px' : undefined } }));
}
