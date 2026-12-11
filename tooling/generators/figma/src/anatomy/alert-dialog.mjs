import { framedText, marginFrame } from './shared/common.mjs';
import { actionButton } from './shared/overlays.mjs';

/** The open AlertDialog's compound parts; `disabled` disables its destructive action. */
const tree = (disabled) => [
  { $h: 'AlertDialog.Trigger', children: 'Open' },
  {
    $h: 'AlertDialog.Backdrop',
    children: {
      $h: 'AlertDialog.Popup',
      children: {
        $h: 'AlertDialog.Content',
        children: [
          { $h: 'AlertDialog.Title', children: 'Title' },
          { $h: 'AlertDialog.Description', children: 'Description' },
          { $h: 'AlertDialog.Actions', children: [{ $h: 'AlertDialog.Close', children: 'Cancel' }, { $h: 'Button', variant: 'danger', disabled, children: 'Delete' }] },
        ],
      },
    },
  },
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'alert-dialog',
  components: [{
    name: 'AlertDialog',
    component: 'AlertDialog.Root',
    // Open on mount; the popup renders in a portal outside the fixture.
    portal: true,
    axes: [],
    rest: 'default',
    states: ['default', 'hovered', 'disabled'],
    semantics: { disabled: { children: tree(true) } },
    // The destructive action carries the state.
    stateTarget: '.muxui-alert-dialog__actions .muxui-button:nth-child(2)',
    fixture: { defaultOpen: true, children: tree(false) },
    properties: [
      { name: 'Title', type: 'TEXT', part: 'title-text' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Actions', type: 'SLOT', part: 'actions' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-alert-dialog__popup', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      { id: 'content', parent: 'root', name: 'muxui-alert-dialog__content', node: 'FRAME', selector: '.muxui-alert-dialog__content', bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' } },
      ...framedText('title', 'content', '.muxui-alert-dialog__title'),
      ...framedText('description', 'content', '.muxui-alert-dialog__description'),
      marginFrame('margin-actions', 'content', 'Actions', '.muxui-alert-dialog__actions'),
      { id: 'actions', parent: 'margin-actions', name: 'Actions', node: 'FRAME', selector: '.muxui-alert-dialog__actions', bind: ['padding', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      actionButton('cancel', 'actions', '.muxui-alert-dialog__actions .muxui-button:nth-child(1)', 'Neutral'),
      actionButton('delete', 'actions', '.muxui-alert-dialog__actions .muxui-button:nth-child(2)', 'Danger'),
    ],
    preview: ['state=default', 'state=hovered', 'state=disabled'],
    notes: [
      'The popup only: the backdrop and trigger are not part of the library component. The fixture opens the AlertDialog on mount.',
      'The Actions slot holds a Cancel close Button and a danger Button, in the Neutral and Danger icon colour modes, as the library draws them; the destructive action carries the hovered and disabled states.',
      'The actions row sits in a Margin / Actions frame, as the library draws it.',
      'CSS sizes the popup min(90vw, 27.5rem), which the spec does not fix, so the popup hugs its content.',
    ],
  }],
};
