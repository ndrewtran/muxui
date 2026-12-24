import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';
import { buttonIconModes } from './shared/simple-controls.mjs';

const [iconColour, iconSize] = buttonIconModes();
// Lucide's plus, drawn inline (the fixture reaches only @muxui/react's exports); the slots' glyph is measured from it.
const icon = {
  $h: 'svg', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
  children: [{ $h: 'path', d: 'M5 12h14' }, { $h: 'path', d: 'M12 5v14' }],
};

/** A content slot (`Leading content`, `Trailing content`) on one of the sample icons, with its Lucide plus. */
const contentSlot = (id, name, edge) => {
  const selector = `.muxui-button__label > svg:${edge}-child`;
  return [
    { id, parent: 'root', name, node: 'FRAME', selector, bind: [], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, modes: [iconSize] },
    { id: `${id}-icon`, parent: id, name: `muxui-button__${id}-icon`, node: 'INSTANCE', of: 'lucide/plus', selector, bind: ['size', 'text'] },
  ];
};

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'button',
  components: [{
    name: 'Button',
    component: 'Button',
    axes: [{ prop: 'variant', name: 'Kind' }, { prop: 'size', values: ['sm', 'md', 'lg'] }],
    rest: 'idle',
    states: [
      'idle', 'hovered', 'pressed', 'focus-visible', 'disabled', 'pending', 'pending-inline',
      ['pending', 'disabled'], ['pending-inline', 'disabled'], ['pending', 'focus-visible'], ['pending-inline', 'focus-visible'],
      ['hovered', 'focus-visible'], ['pressed', 'focus-visible'],
    ],
    semantics: { disabled: { disabled: true }, pending: { pending: true } },
    scenarios: { 'pending-inline': { pending: true, showTextWhileLoading: true } },
    stateTarget: '.muxui-button',
    // A sample icon on each side of the label, so the content slots have elements to measure.
    fixture: { children: [icon, 'Button', icon] },
    properties: [
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Leading content', type: 'SLOT', part: 'leading' },
      { name: 'Show leading icon', type: 'BOOLEAN', part: 'leading', default: false },
      { name: 'Trailing content', type: 'SLOT', part: 'trailing' },
      { name: 'Show trailing icon', type: 'BOOLEAN', part: 'trailing', default: false },
    ],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: partSelector('button', 'root'),
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true },
        modes: [iconColour],
      },
      ...contentSlot('leading', 'Leading content', 'first'),
      { id: 'label', parent: 'root', name: 'muxui-button__label', node: 'FRAME', selector: partSelector('button', 'label'), bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'label-text', parent: 'label', node: 'TEXT', selector: partSelector('button', 'label'), bind: ['text'] },
      ...contentSlot('trailing', 'Trailing content', 'last'),
    ],
    preview: [
      'variant=primary,size=md,state=idle',
      'variant=primary,size=md,state=hovered',
      'variant=primary,size=md,state=pressed',
      'variant=primary,size=md,state=focus-visible',
      'variant=primary,size=md,state=disabled',
      'variant=primary,size=md,state=pending',
      'variant=primary,size=md,state=pending-inline',
      'variant=neutral,size=md,state=idle',
      'variant=outline,size=md,state=idle',
      'variant=ghost,size=md,state=hovered',
      'variant=ghost,size=md,state=focus-visible',
      'variant=danger,size=md,state=idle',
      'variant=danger-neutral,size=md,state=idle',
      'variant=danger-ghost,size=md,state=idle',
      'variant=inverse,size=md,state=idle',
      'variant=primary,size=sm,state=idle',
      'variant=primary,size=lg,state=idle',
    ],
    notes: [
      'The 1px outline with a -1px offset is the button border; it maps to an inside stroke.',
      'React places icons inside the label beside its text; the library draws them as Leading content and Trailing content slots beside the label frame, hidden until Show leading icon or Show trailing icon. The fixture renders a sample icon on each side so the slots measure, each holding a Lucide plus.',
      'Pending hides the label (pending) or keeps it beside the spinner (pending-inline); the spinner is motion, which Figma component export excludes, so it is not drawn.',
      'The root sets the Icon colour mode from Kind and each slot the Icon size mode from Size.',
      'React leads: the xs size and its control/size-xs variable are new, so Size leaves xs out until the sync job draws it (#627).',
    ],
  }],
};
