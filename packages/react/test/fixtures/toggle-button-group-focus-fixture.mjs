import React from 'react';
import { ToggleButton } from '../../src/components.ts';
import { ToggleButtonGroup } from '../../src/collections.mjs';

const h = React.createElement;

// A grouped ToggleButton's id is its key in the group's selection, not a DOM id.
const buttons = (prefix) => ['One', 'Selected', 'Three'].map((label, index) => h(ToggleButton, { key: label, id: `${prefix}-${index}` }, label));

/**
 * Hydrated groups for the focus ring: every size and orientation in both schemes beside a standalone ToggleButton, then
 * the ways a page can bend a group: a stacking context on its buttons, a `display: contents` wrapper, a group radius
 * override, a large radius token on a vertical group, a left-to-right button in a right-to-left group, and selected
 * members in their own colour scope. Then groups whose members move: fixed sizes, a direction flip and a scale, and
 * a group whose member widths the test sets to fractions of a pixel.
 */
export function ToggleButtonGroupFocusFixture() {
  const [orientation, setOrientation] = React.useState('horizontal');
  React.useEffect(() => {
    // A button's own `dir`, which the group's direction must win over.
    document.querySelector('#rtl-ltr .muxui-toggle-button')?.setAttribute('dir', 'ltr');
    // Selected members of a light group that paint their own fill in another scope: a dark scheme, and fill tokens
    // overridden on the member itself.
    const [, dark, tokens] = document.querySelectorAll('#scoped .muxui-toggle-button');
    dark?.setAttribute('data-muxui-color-scheme', 'dark');
    tokens?.style.setProperty('--muxui-semantic-color-neutral-80', '#f9f8f8');
    tokens?.style.setProperty('--muxui-semantic-color-neutral-80-fg', '#11100f');
    window.__toggleFixedOrientation = setOrientation;
    document.documentElement.dataset.toggleButtonGroupFocusHydrated = 'true';
    return () => {
      delete window.__toggleFixedOrientation;
      delete document.documentElement.dataset.toggleButtonGroupFocusHydrated;
    };
  }, []);

  const group = (id, props = {}, children = buttons(id)) => h(ToggleButtonGroup, { id, 'aria-label': id, defaultSelectedIds: [`${id}-1`], ...props }, children);
  return h('main', { id: 'toggle-button-group-focus-fixture' },
    ...['light', 'dark'].map((scheme) => h('section', { key: scheme, className: 'scheme', 'data-muxui-color-scheme': scheme },
      h(ToggleButton, { id: `standalone-${scheme}` }, 'Standalone'),
      ...['sm', 'md', 'lg'].flatMap((size) => ['horizontal', 'vertical'].map((orientation) => h('div', { key: `${size}-${orientation}` },
        group(`${scheme}-${size}-${orientation}`, { size, orientation })))))),
    h('section', { className: 'scheme', 'data-muxui-color-scheme': 'light' },
      group('will-change'),
      group('contents', {}, [
        h(ToggleButton, { key: 'a', id: 'contents-0' }, 'One'),
        h('div', { key: 'b', style: { display: 'contents' } }, h(ToggleButton, { id: 'contents-1' }, 'Selected')),
        h(ToggleButton, { key: 'c', id: 'contents-2' }, 'Three'),
      ]),
      group('radius-19'),
      h('div', { style: { '--muxui-semantic-control-radius': '48px' } }, group('radius-48', { orientation: 'vertical' })),
      h('div', { dir: 'rtl' }, group('rtl-ltr')),
      group('scoped', { selectionMode: 'multiple', defaultSelectedIds: ['scoped-1', 'scoped-2'] })),
    // Layout that moves a member without resizing the group, and a scaled ancestor.
    h('section', { className: 'scheme', 'data-muxui-color-scheme': 'light' },
      group('fixed-width'),
      group('fixed-size', { orientation }),
      h('div', { id: 'dir-flip', dir: 'ltr' }, group('dir-flip')),
      h('div', { style: { transform: 'scale(0.75)', transformOrigin: '0 0' } }, group('scaled')),
      // A member and a group edge that land between device pixels, as other fonts can make them.
      h('div', null, group('fractional', { size: 'lg' }))));
}
