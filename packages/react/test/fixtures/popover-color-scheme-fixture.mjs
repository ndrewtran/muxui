import React from 'react';
import { Popover } from '../../src/overlays.ts';
import { Button } from '../../src/button.ts';

const h = React.createElement;

// The data-muxui-* attributes of a scope such as { 'color-scheme': 'dark', theme: 'standard-harbour' }.
const scopeAttributes = (scope = {}) => Object.fromEntries(Object.entries(scope).map(([axis, value]) => [`data-muxui-${axis}`, value]));

/**
 * A Popover whose panel holds text and a button, so a test can read what each paints in the panel's scheme. The trigger
 * sits in a scope with the triggerScope attributes; with anchorScope, the Popover is anchored to an element in a second
 * scope with those attributes. With lateAnchor, that anchor element mounts only when the page calls showAnchor().
 */
export function PopoverColorSchemeFixture({ colorScheme, defaultOpen, triggerScope, anchorScope, lateAnchor = false }) {
  const anchorRef = React.useRef(null);
  const [anchorShown, setAnchorShown] = React.useState(!lateAnchor);
  React.useEffect(() => {
    if (lateAnchor) globalThis.showAnchor = () => setAnchorShown(true);
  }, [lateAnchor]);
  return h('main', null,
    h('div', { id: 'trigger-scope', ...scopeAttributes(triggerScope) },
      h(Popover, { 'aria-label': 'Appearance', colorScheme, defaultOpen, anchorRef: anchorScope ? anchorRef : undefined, trigger: h(Button, { id: 'trigger' }, 'Open') },
        h('p', { id: 'panel-text' }, 'Panel text'),
        h(Button, { id: 'panel-button' }, 'Action'))),
    anchorScope && h('div', { id: 'anchor-scope', ...scopeAttributes(anchorScope) }, anchorShown && h('span', { id: 'anchor', ref: anchorRef }, 'Anchor')));
}
