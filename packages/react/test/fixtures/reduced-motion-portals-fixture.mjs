import React from 'react';
import { Button } from '../../src/button.ts';
import { Calendar } from '../../src/collections.mjs';
import { Menu } from '../../src/menu.ts';
import { Dialog, Popover, PreviewTrigger } from '../../src/overlays.ts';
import { Select } from '../../src/select.ts';
import { AlertDialog } from '../../src/supplemental/alert-dialog.ts';
import { CommandPalette } from '../../src/supplemental/command-palette.ts';
import { IconButton } from '../../src/supplemental/icon-button.ts';
import { HeaderNav } from '../../src/supplemental/header-nav.ts';
import { Lightbox, LightboxBackdrop, LightboxClose, LightboxContent, LightboxPopup, LightboxTrigger } from '../../src/supplemental/lightbox.ts';
import { Sidebar } from '../../src/supplemental/sidebar.ts';
import { TextEditor } from '../../src/text-editor/index.ts';

const e = React.createElement;
const icon = e('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor' }, e('path', { d: 'm6 6 12 12M18 6 6 18' }));
const pending = (id) => e(IconButton, { id, 'aria-label': id, pending: true }, icon);
const ITEMS = [{ id: 'one', label: 'One', textValue: 'One' }, { id: 'two', label: 'Two', textValue: 'Two' }];

// A Popover, a Menu and a Select opened from one side of the area and placed against an anchor on the other: each takes
// motion from where it was opened.
const anchored = (name, anchorRef) => [
  e(Popover, { 'aria-label': `${name} popover`, anchorRef, trigger: e(Button, { id: `open-${name}-popover` }, `Open ${name} popover`) },
    pending(`${name}-popover-pending`)),
  e(Menu.Root, null, e(Menu.Trigger, { id: `open-${name}-menu` }, `Open ${name} menu`),
    e(Menu.Popup, { anchorRef }, e(Menu.List, { 'aria-label': `${name} menu`, items: ['One', 'Two'] }))),
  e('div', { id: `${name}-select` }, e(Select, { 'aria-label': `${name} select`, items: ITEMS, anchorRef })),
];

// Overlays opened from a reduced-motion area, and overlays opened from inside those. Most hold a pending IconButton
// whose spinner should stay still; the Menu's focus indicator and a Calendar's selection in a Popover should jump, and the
// TextEditor's colour popover and selection toolbar take the reduced timing. The pending IconButton outside the area keeps its motion.
export function ReducedMotionPortalsFixture() {
  const insideAnchor = React.useRef(null);
  const outsideAnchor = React.useRef(null);
  const [swapReduced, setSwapReduced] = React.useState(false);
  // Overlays with no trigger of their own, opened from outside the area they are declared in.
  const [controlled, setControlled] = React.useState({ lightbox: false, alert: false, palette: false, declared: false });
  const openState = (name) => ({ open: controlled[name], onOpenChange: (open) => setControlled((current) => ({ ...current, [name]: open })) });
  const opener = (name) => e(Button, { id: `open-controlled-${name}`, onActivate: () => setControlled((current) => ({ ...current, [name]: true })) }, `Open controlled ${name}`);
  React.useEffect(() => {
    window.__setSwapReduced = setSwapReduced;
    document.documentElement.dataset.ready = 'true';
  }, []);
  return e(React.Fragment, null,
    pending('outside-pending'),
    // Probes whose ::after transition reads the state duration token where they sit.
    e('span', { id: 'probe-outside', className: 'motion-token-probe' }),
    // Dialogs that ask for reduced motion on themselves, before opening or (with no attribute here) during entry.
    ...['center', 'sheet'].flatMap((presentation) => [['before', { 'data-muxui-motion': 'reduced' }], ['entry', {}]].map(([when, own]) =>
      e(Dialog, { title: `${presentation} ${when}`, presentation, ...own, trigger: e(Button, { id: `open-${presentation}-${when}` }, `Open ${presentation} ${when}`) },
        e(Button, { id: `${presentation}-${when}-content` }, 'Content')))),
    e('span', { id: 'outside-anchor', ref: outsideAnchor }, 'Outside anchor'),
    ...anchored('reverse', insideAnchor),
    // An open Popover whose trigger is replaced (by its key) or moved into, out of and back from a reduced area.
    e('div', { id: 'reduced-dock', 'data-muxui-motion': 'reduced' }),
    opener('lightbox'), opener('alert'), opener('palette'),
    // An area that reduces motion only once its preview is already moving.
    e('div', { id: 'late-scope' },
      e(PreviewTrigger, { 'aria-label': 'Late preview', delay: 0, closeDelay: 0, trigger: e('a', { id: 'late-preview-link', href: '#late-preview' }, 'Late preview') },
        e('span', { id: 'late-preview-body' }, 'Late preview'))),
    // A Dialog without a trigger, declared in a reduced area inside a Dialog opened from outside it.
    e(Dialog, { title: 'Plain outer', trigger: e(Button, { id: 'open-plain-outer' }, 'Open plain outer') },
      pending('plain-outer-pending'),
      e(Button, { id: 'open-declared-inner', onActivate: () => setControlled((current) => ({ ...current, declared: true })) }, 'Open declared inner'),
      e('div', { 'data-muxui-motion': 'reduced' },
        e(Dialog, { title: 'Declared inner', ...openState('declared') }, pending('declared-inner-pending')))),
    e(Popover, { 'aria-label': 'Swap popover', modal: false, trigger: e(Button, { key: swapReduced ? 'reduced' : 'plain', id: 'swap-trigger', 'data-muxui-motion': swapReduced ? 'reduced' : undefined }, 'Swap') },
      pending('swap-pending')),
    e(PreviewTrigger, { 'aria-label': 'Outside preview', delay: 100, closeDelay: 100, trigger: e('a', { id: 'outside-preview-link', href: '#outside-preview' }, 'Outside preview') },
      e('span', { id: 'outside-preview-body' }, 'Outside preview')),
    e('div', { id: 'scope', 'data-muxui-motion': 'reduced' },
      e('span', { id: 'probe-scope', className: 'motion-token-probe' }),
      e('span', { id: 'inside-anchor', ref: insideAnchor }, 'Inside anchor'),
      ...anchored('anchored', outsideAnchor),
      e(Lightbox, { items: [{ key: 'one', label: 'One' }], ...openState('lightbox') },
        e(LightboxBackdrop, null,
          e(LightboxPopup, { 'aria-label': 'Controlled lightbox' },
            e(LightboxContent, { renderContent: () => pending('controlled-lightbox-pending') }),
            e(LightboxClose)))),
      e(AlertDialog.Root, openState('alert'),
        e(AlertDialog.Backdrop, null,
          e(AlertDialog.Popup, null,
            e(AlertDialog.Content, null,
              e(AlertDialog.Title, null, 'Controlled alert'),
              pending('controlled-alert-pending'),
              e(AlertDialog.Actions, null, e(AlertDialog.Close, null, 'Cancel')))))),
      e(CommandPalette.Root, openState('palette'),
        e(CommandPalette.Backdrop, null,
          e(CommandPalette.Popup, { 'aria-label': 'Controlled palette' }, pending('controlled-palette-pending')))),
      e(Lightbox, { items: [{ key: 'one', label: 'One' }] },
        e(LightboxTrigger, { id: 'open-lightbox', itemKey: 'one' }, 'Open lightbox'),
        e(LightboxBackdrop, null,
          e(LightboxPopup, { 'aria-label': 'Pending lightbox' },
            e(LightboxContent, { renderContent: () => pending('lightbox-pending') }),
            e(LightboxClose)))),
      e(Dialog, { title: 'Outer dialog', trigger: e(Button, { id: 'open-outer-dialog' }, 'Open outer dialog') },
        pending('outer-dialog-pending'),
        e('span', { id: 'probe-in-dialog', className: 'motion-token-probe' }),
        e(Popover, { 'aria-label': 'Inner popover', trigger: e(Button, { id: 'open-inner-popover' }, 'Open inner popover') },
          pending('inner-popover-pending')),
        e(Menu.Root, null, e(Menu.Trigger, { id: 'open-inner-menu' }, 'Open inner menu'),
          e(Menu.Popup, null, e(Menu.List, { 'aria-label': 'Inner menu', items: ['One', 'Two', 'Three'] }))),
        e(Popover, { 'aria-label': 'Calendar popover', trigger: e(Button, { id: 'open-calendar-popover' }, 'Open calendar popover') },
          e('div', { id: 'popover-calendar' }, e(Calendar, { label: 'Popover calendar', defaultValue: '2026-02-14' }))),
        e(TextEditor, { label: 'Dialog note', toolbar: false, defaultValue: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Select these words' }] }] }, selectionActions: [{ id: 'replace', label: 'Replace' }], onSelectionRequest() {} }),
        e(Dialog, { title: 'Inner dialog', trigger: e(Button, { id: 'open-inner-dialog' }, 'Open inner dialog') },
          pending('inner-dialog-pending'),
          e(Popover, { 'aria-label': 'Deepest popover', trigger: e(Button, { id: 'open-deepest-popover' }, 'Open deepest popover') },
            pending('deepest-popover-pending')))),
      e(PreviewTrigger, { 'aria-label': 'Pending preview', delay: 0, closeDelay: 0, trigger: e('a', { id: 'preview-link', href: '#preview' }, 'Preview') },
        pending('preview-pending')),
      e(Sidebar.MobileTrigger, { logo: 'Mux' }, pending('sidebar-pending')),
      e(HeaderNav.Root, null, e(HeaderNav.MobileTrigger, null, pending('header-nav-pending'))),
      e(TextEditor, { label: 'Note' })),
  );
}
