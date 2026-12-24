import { framedText } from './shared/common.mjs';
import { classFrame, ICON, iconButtonFrames } from './shared/scenarios.mjs';

const isPage = (variant) => variant.axes.placement === 'page';
const twoActions = (variant) => variant.state === 'two-actions';
const action = (id, label) => ({ id, label, onAction: '$noop' });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'banner',
  components: [{
    name: 'Banner',
    component: 'Banner',
    axes: [
      'tone',
      'emphasis',
      'align',
      // A page Banner takes its actions as a list and a Link; an inline one takes any controls and no Link.
      {
        name: 'Placement',
        values: {
          page: { placement: 'page', actions: [action('action', 'Action')], link: { label: 'Link', href: '#' } },
          inline: { placement: 'inline', actions: { $h: 'Button', size: 'sm', variant: 'neutral', children: 'Action' } },
        },
      },
    ],
    rest: 'idle',
    // The library lists State before Placement.
    statePosition: 3,
    states: ['idle', ['action', 'hovered'], ['action', 'pressed'], ['action', 'focus-visible'], ['dismiss', 'hovered'], ['dismiss', 'focus-visible'], 'two-actions'],
    targets: { action: '.muxui-banner__action', dismiss: '.muxui-banner__dismiss' },
    scenarios: { 'two-actions': { actions: [action('action', 'Action'), action('second', 'Second action')] } },
    stateTarget: '.muxui-banner',
    // The library's 31 variants: every page tone, emphasis and alignment at rest, the interaction states on the
    // default page Banner, and each tone inline, which is subtle and at the start only. Striped waits for the library sync.
    exclude: (variant) => {
      const { tone, emphasis, align, placement } = variant.axes;
      if (emphasis === 'striped') return true;
      if (placement === 'inline') return emphasis !== 'subtle' || align !== 'start' || variant.state !== 'idle';
      return variant.state !== 'idle' && (tone !== 'neutral' || emphasis !== 'subtle' || align !== 'start');
    },
    fixture: { title: 'Planned maintenance', children: 'Message', icon: ICON, dismissible: true },
    properties: [
      { name: 'Show icon', type: 'BOOLEAN', part: 'icon', default: true },
      { name: 'Show title', type: 'BOOLEAN', part: 'title', default: true },
      { name: 'Title', type: 'TEXT', part: 'title-text' },
      { name: 'Message', type: 'TEXT', part: 'message-text' },
      { name: 'Show actions', type: 'BOOLEAN', part: 'actions', default: true },
      { name: 'Show dismiss button', type: 'BOOLEAN', part: 'dismiss', default: true },
      { name: 'Actions', type: 'SLOT', part: 'actions' },
    ],
    parts: [
      {
        id: 'root',
        node: 'FRAME',
        selector: '.muxui-banner',
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', previewWidth: 1000 },
      },
      classFrame('body', 'root', '.muxui-banner__body', { bind: ['gap'], align: 'CENTER' }),
      classFrame('icon', 'body', '.muxui-banner__icon', { bind: ['size'] }),
      classFrame('text', 'body', '.muxui-banner__text', { bind: ['gap'], direction: (variant) => (isPage(variant) ? 'HORIZONTAL' : 'VERTICAL') }),
      ...framedText('title', 'text', '.muxui-banner__title'),
      ...framedText('message', 'text', '.muxui-banner__message'),
      { ...classFrame('actions', 'body', '.muxui-banner__actions', { bind: ['gap'], align: 'CENTER' }), name: 'Actions' },
      { id: 'action', parent: 'actions', name: 'muxui-button', node: 'INSTANCE', of: 'button/Button', values: { Kind: 'neutral', Size: 'sm' }, selector: '.muxui-banner__actions .muxui-button', bind: [], modes: [{ collection: 'Icon colour', mode: 'Inverse' }] },
      { id: 'second-action', parent: 'actions', name: 'muxui-button', node: 'INSTANCE', of: 'button/Button', values: { Kind: 'neutral', Size: 'sm' }, selector: '.muxui-banner__action + .muxui-banner__action', bind: [], modes: [{ collection: 'Icon colour', mode: 'Inverse' }], when: twoActions },
      { id: 'link', parent: 'actions', name: 'muxui-link', node: 'INSTANCE', of: 'link/Link', selector: '.muxui-banner__link', bind: [], when: (variant) => variant.axes.placement === 'page' },
      ...iconButtonFrames('dismiss', 'root', '.muxui-banner__dismiss'),
    ],
    preview: [
      'tone=neutral,emphasis=subtle,align=start,state=idle,placement=page',
      'tone=brand,emphasis=solid,align=start,state=idle,placement=page',
      'tone=warning,emphasis=subtle,align=center,state=idle,placement=page',
      'tone=danger,emphasis=subtle,align=start,state=idle,placement=inline',
      'tone=neutral,emphasis=subtle,align=start,state=two-actions,placement=page',
    ],
    notes: [
      'The fixture renders a page Banner with a title, a message, an icon, one action, a Link and the dismiss button; the inline placement takes a Button as its actions and no Link.',
      'The icon and the dismiss glyph are Foundations helpers in the library, which the generator does not plan: their frames are drawn empty.',
      'React leads: dismissControl button, which draws the dismissal as an outlined Button among the actions, has no property or variant here until the library sync (#627); every variant keeps the X.',
      'The dismiss IconButton is drawn as frames, as the library draws it; the actions are Button instances in the Inverse icon colour mode.',
      'The Banner fills its container; the component takes the library\'s 1000px preview width.',
    ],
  }],
};
