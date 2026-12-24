import { BUTTON_KINDS, buttonIconModes } from './shared/simple-controls.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'icon-button',
  components: [{
    name: 'IconButton',
    component: 'IconButton',
    axes: [{ prop: 'variant', name: 'Kind', values: [...BUTTON_KINDS] }, { prop: 'size', values: ['sm', 'md', 'lg'] }],
    rest: 'idle',
    states: ['idle', 'hovered', 'pressed', 'focus-visible', 'disabled', 'pending', ['pending', 'disabled'], ['pending', 'focus-visible'], ['hovered', 'focus-visible'], ['pressed', 'focus-visible']],
    semantics: { disabled: { disabled: true }, pending: { pending: true } },
    stateTarget: '.muxui-icon-button',
    fixture: { 'aria-label': 'Icon' },
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-icon-button',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
      },
      { id: 'label', parent: 'root', name: 'muxui-button__label', node: 'FRAME', selector: '.muxui-icon-button .muxui-button__label', bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, modes: buttonIconModes() },
      { id: 'icon', parent: 'label', name: 'muxui-icon-button__icon', node: 'FRAME', selector: '.muxui-icon-button__icon', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
    ],
    preview: ['variant=ghost,size=md,state=idle', 'variant=primary,size=md,state=idle', 'variant=ghost,size=md,state=hovered', 'variant=ghost,size=md,state=focus-visible', 'variant=ghost,size=md,state=disabled', 'variant=ghost,size=sm,state=idle', 'variant=ghost,size=lg,state=idle'],
    notes: [
      'IconButton is a Button with a square size; the icon sits in the label frame, which carries the Icon colour and Icon size modes as in the library.',
      'The icon itself is a Foundations helper in the library, which the generator does not plan yet; the icon frame is drawn empty.',
      'React leads: the xs size is new, so Size leaves it out until the sync job draws it (#627).',
    ],
  }],
};
