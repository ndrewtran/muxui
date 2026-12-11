import React from 'react';
import { Popover } from '../../src/overlays.ts';
import { Button } from '../../src/button.ts';

const h = React.createElement;

const SENTENCE = 'The quarterly report lists every change to the shared budget, who approved it, and when it took effect.';

/** `count` paragraphs of plain text, each two sentences long. */
function paragraphs(count) {
  return Array.from({ length: count }, (_, index) => h('p', { key: index }, `${index + 1}. ${SENTENCE} ${SENTENCE}`));
}

/**
 * A Popover named Details whose content is `text` (30 paragraphs), `text-short` (8, which fit a tall window), or the
 * tall text plus one link (`link`), a textarea (`textarea`), or a disabled button and a span with tabIndex -1
 * (`disabled`), with an optional `colorScheme`. Fixed #before and #after buttons sit either side of the trigger, in
 * view, with tabindex 0 so WebKit's default Tab reaches them; the page below is taller than the window.
 * window.setModal(boolean) changes the Popover's mode while it is open.
 */
export function OverlayTabStopFixture({ content = 'text', modal: initialModal = false, colorScheme }) {
  const [modal, setModal] = React.useState(initialModal);
  React.useEffect(() => {
    window.setModal = setModal;
    document.documentElement.dataset.ready = 'true';
  }, []);
  const body = content === 'text-short' ? paragraphs(8) : [
    ...paragraphs(30),
    content === 'link' && h('a', { key: 'link', id: 'link', href: '#details' }, 'Read the full report'),
    content === 'textarea' && h('textarea', { key: 'textarea', id: 'note', 'aria-label': 'Note', rows: 2 }),
    content === 'disabled' && h('button', { key: 'button', id: 'disabled-button', type: 'button', disabled: true }, 'Approve'),
    content === 'disabled' && h('span', { key: 'span', id: 'untabbable', tabIndex: -1 }, 'Not in the Tab order'),
  ];
  return h('main', null,
    h('header', { style: { position: 'fixed', top: 0, insetInline: 0, display: 'flex', gap: '16px', padding: '8px 16px' } },
      h('button', { id: 'before', type: 'button', tabIndex: 0 }, 'Before'),
      h(Popover, { 'aria-label': 'Details', trigger: h(Button, { id: 'trigger' }, 'Open details'), modal, colorScheme }, body),
      h('button', { id: 'after', type: 'button', tabIndex: 0 }, 'After')),
    h('div', { style: { height: '2400px' } }));
}
