import { framedText } from './shared/common.mjs';
import { classFrame, classText } from './shared/scenarios.mjs';

const BUTTON_BIND = ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'];
const expanded = (variant) => variant.axes.sources === 'expanded';
const action = '.muxui-message__actions > .muxui-button';
const followUp = (index) => `.muxui-message__follow-ups > .muxui-button:nth-of-type(${index})`;

/** A ghost or neutral Button holding only its label text, drawn as a frame as the library draws it. */
const textButton = (id, parent, selector) => [
  { ...classFrame(id, parent, selector, { bind: BUTTON_BIND, align: 'CENTER' }), name: 'muxui-button' },
  { id: `${id}-text`, parent: id, node: 'TEXT', selector, bind: ['text'] },
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'message',
  components: [{
    name: 'Message',
    component: 'Message',
    axes: [
      { prop: 'sender', values: ['assistant', 'user', 'system'] },
      { name: 'Sources', values: { collapsed: { defaultSourcesExpanded: false }, expanded: { defaultSourcesExpanded: true } } },
    ],
    rest: 'idle',
    // The states are the message action's: a toggle action pressed on (selected), and the interactions.
    states: ['idle', 'selected', 'hovered', 'pressed', 'focus-visible'],
    scenarios: { selected: { actions: [{ id: 'like', label: 'Like', onAction: '$noop', pressed: true }] } },
    stateTarget: action,
    fixture: {
      author: 'Assistant',
      children: { $h: 'p', children: 'Message' },
      actions: [{ id: 'like', label: 'Like', onAction: '$noop' }],
      sources: [{ id: 'guide', label: 'Guide', href: '#', description: 'Description' }],
      followUps: [{ id: 'more', label: 'Tell me more' }, { id: 'example', label: 'Show an example' }],
      onFollowUp: '$noop',
    },
    properties: [
      { name: 'Show author', type: 'BOOLEAN', part: 'author', default: true },
      { name: 'Author', type: 'TEXT', part: 'author-text' },
      { name: 'Show actions', type: 'BOOLEAN', part: 'actions', default: true },
      { name: 'Show sources', type: 'BOOLEAN', part: 'sources-trigger', default: true },
      { name: 'Sources label', type: 'TEXT', part: 'sources-trigger-text' },
      { name: 'Show follow-ups', type: 'BOOLEAN', part: 'follow-ups', default: true },
      { name: 'Content', type: 'SLOT', part: 'content' },
      { name: 'Actions', type: 'SLOT', part: 'actions' },
      { name: 'Follow-ups', type: 'SLOT', part: 'follow-ups' },
      { name: 'Source list', type: 'SLOT', part: 'sources' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-message', bind: ['size'], layout: { direction: 'VERTICAL', previewWidth: 640 } },
      ...framedText('author', 'root', '.muxui-message__author'),
      { ...classFrame('content', 'root', '.muxui-message__content', { bind: ['fill', 'radius', 'padding'], direction: 'VERTICAL' }), name: 'Content' },
      { id: 'paragraph', parent: 'content', name: 'p', node: 'FRAME', selector: '.muxui-message__content > p', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'paragraph-text', parent: 'paragraph', node: 'TEXT', selector: '.muxui-message__content > p', bind: ['text'] },
      classFrame('toolbar', 'root', '.muxui-message__toolbar', { bind: ['gap'], align: 'CENTER' }),
      { ...classFrame('actions', 'toolbar', '.muxui-message__actions', { bind: ['gap'], align: 'CENTER' }), name: 'Actions' },
      ...textButton('action', 'actions', action),
      // The sources trigger's chevron is a Foundations helper in the library, which the generator does not plan.
      ...textButton('sources-trigger', 'toolbar', '.muxui-message__sources-trigger'),
      { ...classFrame('sources', 'root', '.muxui-message__sources', { bind: ['gap'], when: expanded }), name: 'Source list' },
      classFrame('source', 'sources', '.muxui-message__source', { bind: ['stroke', 'radius', 'padding', 'gap'], when: expanded }),
      ...classText('source-index', 'source', '.muxui-message__source-index', { when: expanded }),
      classFrame('source-body', 'source', '.muxui-message__source-body', { direction: 'VERTICAL', when: expanded }),
      ...classText('source-link', 'source-body', '.muxui-message__source-body > .muxui-link', { when: expanded }),
      ...classText('source-description', 'source-body', '.muxui-message__source-description', { when: expanded }),
      { ...classFrame('follow-ups', 'root', '.muxui-message__follow-ups', { bind: ['gap'], direction: 'VERTICAL' }), name: 'Follow-ups' },
      ...framedText('follow-up-label', 'follow-ups', '.muxui-message__follow-up-label'),
      // Each follow-up's arrow is a Foundations helper in the library, which the generator does not plan.
      ...textButton('follow-up-1', 'follow-ups', followUp(1)),
      ...textButton('follow-up-2', 'follow-ups', followUp(2)),
    ],
    preview: ['sender=assistant,sources=collapsed,state=idle', 'sender=user,sources=collapsed,state=idle', 'sender=assistant,sources=expanded,state=idle', 'sender=assistant,sources=collapsed,state=selected'],
    notes: [
      'The fixture renders an author, a paragraph, one action, one source and two follow-ups. The states are the action\'s; selected is a toggle action pressed on.',
      'The author, toolbar, sources and follow-ups are spaced by CSS margins, which the record does not draw: the library draws no margin frames here.',
      'The action, sources and follow-up buttons are drawn as frames, as the library draws them; the chevron and arrow glyphs are Foundations helpers in the library, which the generator does not plan.',
      'A message fills its container; the component takes the library\'s 640px preview width.',
    ],
  }],
};
