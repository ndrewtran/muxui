import React from 'react';
import { Popover, PreviewTrigger } from '../../src/overlays.ts';
import { Button } from '../../src/button.ts';
import { TextField } from '../../src/fields.ts';

const h = React.createElement;

/**
 * A Popover opened from a header button, or from a footer button near the bottom of the window (at="bottom"), holding
 * a form of `fields` text fields and a submit button, with an optional offset, containerPadding and modal. With
 * kind="preview", the same form fills a PreviewTrigger that starts open. The page below is taller than the window, so
 * its scroll is locked while a modal Popover is open.
 */
export function PopoverScrollFixture({ kind = 'popover', fields = 16, at = 'top', offset, containerPadding, modal }) {
  const trigger = h(Button, { id: 'trigger' }, 'Open form');
  const content = h('form', { id: 'form', onSubmit: (event) => event.preventDefault() },
    Array.from({ length: fields }, (_, index) => h(TextField, { key: index, label: `Field ${index + 1}`, name: `field-${index + 1}` })),
    h(Button, { id: 'submit', type: 'submit' }, 'Submit'));
  const bar = { position: 'fixed', insetInline: 0, padding: '8px 16px', display: 'flex', ...(at === 'bottom' ? { bottom: 0 } : { top: 0 }) };
  return h('main', null,
    h('header', { style: bar },
      kind === 'preview'
        ? h(PreviewTrigger, { 'aria-label': 'Details', trigger, offset, containerPadding, defaultOpen: true }, content)
        : h(Popover, { 'aria-label': 'Details', trigger, offset, containerPadding, modal }, content)),
    h('div', { style: { height: '2400px' } }));
}
