import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'button',
  components: [{
    name: 'Button',
    component: 'Button',
    axes: [{ prop: 'variant', name: 'Kind' }, { prop: 'size', values: ['sm', 'md', 'lg'] }],
    rest: 'idle',
    states: ['idle', 'hovered', 'pressed', 'focus-visible', 'disabled', ['hovered', 'focus-visible'], ['pressed', 'focus-visible']],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-button',
    fixture: { children: 'Button' },
    properties: [{ name: 'Label', type: 'TEXT', part: 'label' }],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: partSelector('button', 'root'),
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true },
      },
      { id: 'label', parent: 'root', node: 'TEXT', selector: partSelector('button', 'label'), bind: ['text'] },
    ],
    preview: [
      'variant=primary,size=md,state=idle',
      'variant=primary,size=md,state=hovered',
      'variant=primary,size=md,state=pressed',
      'variant=primary,size=md,state=focus-visible',
      'variant=primary,size=md,state=disabled',
      'variant=neutral,size=md,state=idle',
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
      'Pending is omitted: its spinner is motion, which Figma component export excludes. The library also has leading and trailing content slots with show booleans, and Icon colour and Icon size modes; they wait for icon parts.',
    ],
  }],
};
