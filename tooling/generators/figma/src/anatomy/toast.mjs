import { framedText } from './shared/common.mjs';
import { iconButtonFrames } from './shared/overlays.mjs';

// Toast renders only inside a ToastProvider; a duration of 0 keeps it from timing out while it is measured.
const toast = (variant) => ({ children: { $h: 'Toast', title: 'Title', message: 'Message', variant, duration: 0 } });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'toast',
  components: [{
    name: 'Toast',
    component: 'ToastProvider',
    // The toast renders in a region portalled outside the fixture.
    portal: true,
    // A record axis: the variant is a prop of the Toast inside the provider.
    axes: [{ name: 'Variant', values: Object.fromEntries(['neutral', 'success', 'warning', 'danger'].map((variant) => [variant, toast(variant)])) }],
    rest: 'visible',
    states: ['visible', ['dismiss', 'hovered'], ['dismiss', 'pressed'], ['dismiss', 'focus-visible']],
    targets: { dismiss: '.muxui-toast__dismiss' },
    stateTarget: '.muxui-toast__dismiss',
    fixture: {},
    properties: [
      { name: 'Show title', type: 'BOOLEAN', part: 'title', default: true },
      { name: 'Title', type: 'TEXT', part: 'title-text' },
      { name: 'Message', type: 'TEXT', part: 'message-text' },
      { name: 'Show dismiss button', type: 'BOOLEAN', part: 'dismiss', default: true },
    ],
    parts: [
      // The border is not bound: its inline-start side takes the variant's tone colour, and the spec draws one stroke colour.
      // The toast fills its region, which CSS sizes to 384 px.
      { id: 'root', node: 'FRAME', selector: '.muxui-toast', bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', previewWidth: 384 } },
      { id: 'content', parent: 'root', name: 'muxui-toast__content', node: 'FRAME', selector: '.muxui-toast__content', bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
      ...framedText('title', 'content', '.muxui-toast__title'),
      ...framedText('message', 'content', '.muxui-toast__message'),
      ...iconButtonFrames('dismiss', 'root', '.muxui-toast__dismiss'),
    ],
    preview: ['variant=neutral,state=visible', 'variant=success,state=visible', 'variant=warning,state=visible', 'variant=danger,state=visible', 'variant=neutral,state=dismiss-hovered'],
    notes: [
      'One toast in its provider\'s region; the region is not part of the library component. A duration of 0 keeps it visible.',
      'The dismiss button carries the interaction states, as dismiss-hovered, dismiss-pressed and dismiss-focus-visible.',
      'CSS lays the toast out as a grid of the content and the dismiss button; the record draws it as a row.',
      'The border is not drawn: its inline-start side takes the variant\'s tone colour, and a Figma stroke has one colour; it waits on per-side stroke colours in the spec.',
    ],
  }],
};
