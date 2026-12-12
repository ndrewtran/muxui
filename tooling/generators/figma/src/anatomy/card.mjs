import { framedText, marginFrame } from './shared/common.mjs';

const isStatic = (variant) => variant.axes.composition === 'static';
// The header and body texts sit in frames the library names after their slots.
const [headerFrame, headerText] = framedText('header', 'root', '.muxui-card__header');
const [bodyFrame, bodyText] = framedText('body', 'margin-body', '.muxui-card__body');
const header = { $h: 'Card.Header', children: 'Header' };
const body = { $h: 'Card.Body', children: 'Body' };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'card',
  components: [{
    name: 'Card',
    // A static card is Card.Root with a footer action; a button card is Card.Button, which holds no other button.
    component: (variant) => (isStatic(variant) ? 'Card.Root' : 'Card.Button'),
    axes: [
      { name: 'Composition', values: { static: { children: [header, body, { $h: 'Card.Footer', children: { $h: 'Button', children: 'Action' } }] }, button: { children: [header, body] } } },
      { prop: 'variant', values: ['elevated', 'outlined', 'filled'] },
      { prop: 'padding', values: ['sm', 'md', 'lg'] },
    ],
    rest: 'idle',
    states: ['idle', 'hovered', 'pressed', 'focus-visible', 'selected', ['selected', 'hovered'], ['selected', 'pressed'], 'pending', 'disabled'],
    semantics: { selected: { selected: true }, pending: { pending: true }, disabled: { disabled: true } },
    stateTarget: '.muxui-card',
    // Only a button card has interaction states.
    exclude: (variant) => isStatic(variant) && variant.state !== 'idle',
    fixture: {},
    properties: [
      { name: 'Show header', type: 'BOOLEAN', part: 'header', default: true },
      { name: 'Show footer', type: 'BOOLEAN', part: ['margin-footer', 'footer'], default: true },
      { name: 'Header', type: 'SLOT', part: 'header' },
      { name: 'Body', type: 'SLOT', part: 'body' },
      { name: 'Footer', type: 'SLOT', part: 'footer' },
    ],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-card',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'VERTICAL', previewWidth: 320 },
      },
      { ...headerFrame, name: 'Header' },
      headerText,
      marginFrame('margin-body', 'root', 'Body', '.muxui-card__body'),
      { ...bodyFrame, name: 'Body' },
      bodyText,
      marginFrame('margin-footer', 'root', 'Footer', '.muxui-card__footer', { when: isStatic }),
      { id: 'footer', parent: 'margin-footer', name: 'Footer', node: 'FRAME', selector: '.muxui-card__footer', bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: isStatic },
      { id: 'action', parent: 'footer', name: 'muxui-button', node: 'INSTANCE', of: 'button/Button', selector: '.muxui-card__footer .muxui-button', bind: [], modes: [{ collection: 'Icon colour', mode: 'Primary' }], when: isStatic },
    ],
    preview: ['composition=static,variant=outlined,padding=md,state=idle', 'composition=button,variant=outlined,padding=md,state=selected', 'composition=button,variant=elevated,padding=md,state=hovered'],
    notes: [
      'Composition chooses the React part: Card.Root for a static card, Card.Button for a pressable one. Only a button card has interaction states.',
      'The body and footer margins are drawn as Margin / Body and Margin / Footer frames, as the library draws them.',
      'The footer action is a Button instance in the Primary icon colour mode, as in the library.',
      'The card is a block that fills its container; the component takes the library\'s 320px preview width.',
    ],
  }],
};
