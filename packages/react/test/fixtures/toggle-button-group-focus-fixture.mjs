import React from 'react';
import { ToggleButton } from '../../src/components.ts';
import { ToggleButtonGroup } from '../../src/collections.mjs';

const h = React.createElement;

// A grouped ToggleButton's id is its key in the group's selection, not a DOM id.
const buttons = (prefix) => ['One', 'Selected', 'Three'].map((label, index) => h(ToggleButton, { key: label, id: `${prefix}-${index}` }, label));

/**
 * Hydrated groups for the focus ring: every size and orientation in both schemes beside a standalone ToggleButton, then
 * the ways a page can bend a group: a stacking context on its buttons, a `display: contents` wrapper, a group radius
 * override, a large radius token on a vertical group, and a left-to-right button in a right-to-left group.
 */
export function ToggleButtonGroupFocusFixture() {
  React.useEffect(() => {
    // A button's own `dir`, which the group's direction must win over.
    document.querySelector('#rtl-ltr .muxui-toggle-button')?.setAttribute('dir', 'ltr');
    document.documentElement.dataset.toggleButtonGroupFocusHydrated = 'true';
    return () => { delete document.documentElement.dataset.toggleButtonGroupFocusHydrated; };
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
      h('div', { dir: 'rtl' }, group('rtl-ltr'))));
}
