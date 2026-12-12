import { framedText } from './shared/common.mjs';
import { actionButton, iconButtonFrames } from './shared/overlays.mjs';

const dismissable = (variant) => variant.axes.dismissable === 'true';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'dialog',
  components: [{
    name: 'Dialog',
    component: 'Dialog',
    // Open on mount; the panel renders in a portal outside the fixture.
    portal: true,
    axes: [{ prop: 'presentation' }, { name: 'Dismissable', values: { true: { dismissable: true }, false: { dismissable: false } } }],
    fixture: {
      title: 'Title',
      description: 'Description',
      defaultOpen: true,
      trigger: { $h: 'Button', children: 'Open' },
      children: { $h: 'p', children: 'Body' },
      actions: [{ $h: 'Button', variant: 'neutral', slot: 'close', children: 'Cancel' }, { $h: 'Button', children: 'Confirm' }],
    },
    properties: [
      { name: 'Title', type: 'TEXT', part: 'title-text' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Show actions', type: 'BOOLEAN', part: 'actions', default: true },
      { name: 'Show close button', type: 'BOOLEAN', part: 'close', default: true },
      { name: 'Body', type: 'SLOT', part: 'body' },
      { name: 'Actions', type: 'SLOT', part: 'actions' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-dialog', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      { id: 'grip', parent: 'root', name: 'muxui-dialog__grip', node: 'FRAME', selector: '.muxui-dialog__grip', bind: ['fill', 'radius', 'size'], when: (variant) => variant.axes.presentation === 'sheet' && dismissable(variant) },
      ...framedText('title', 'root', '.muxui-dialog__title'),
      ...framedText('description', 'root', '.muxui-dialog__description'),
      { id: 'body', parent: 'root', name: 'Body', node: 'FRAME', selector: '.muxui-dialog__content', bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' } },
      ...framedText('paragraph', 'body', '.muxui-dialog__content > p').map((part) => (part.node === 'FRAME' ? { ...part, name: 'p' } : part)),
      { id: 'actions', parent: 'root', name: 'Actions', node: 'FRAME', selector: '.muxui-dialog__actions', bind: ['padding', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      actionButton('cancel', 'actions', '.muxui-dialog__actions .muxui-button:nth-child(1)', 'Neutral'),
      actionButton('confirm', 'actions', '.muxui-dialog__actions .muxui-button:nth-child(2)', 'Primary'),
      ...iconButtonFrames('close', 'root', '.muxui-dialog__close', { when: dismissable }),
    ],
    preview: ['presentation=center,dismissable=true', 'presentation=sheet,dismissable=true', 'presentation=center,dismissable=false'],
    notes: [
      'The panel only: the backdrop and trigger are not part of the library component. The fixture opens the Dialog on mount.',
      'The Body slot holds a paragraph and the Actions slot a Cancel and a Confirm Button, in the Neutral and Primary icon colour modes, as the library draws them.',
      'CSS places the close button absolutely in the top corner; the record draws it last in the panel\'s auto layout. Only a dismissable Dialog renders it.',
      'A dismissable sheet adds its drag grip above the title.',
      'CSS sizes the panel min(90vw, 30rem), which the spec does not fix, so the panel hugs its content.',
    ],
  }],
};
