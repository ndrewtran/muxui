import { framedText } from './shared/common.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'badge',
  components: [{
    name: 'Badge',
    component: 'Badge',
    axes: [{ prop: 'tone', values: ['neutral', 'brand', 'success', 'warning', 'error'] }, { prop: 'variant', values: ['soft', 'solid'] }],
    fixture: { icon: { $h: 'svg', viewBox: '0 0 24 24' }, children: 'Badge' },
    properties: [
      { name: 'Show icon', type: 'BOOLEAN', part: 'icon', default: true },
      { name: 'Label', type: 'TEXT', part: 'text-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-badge', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'icon', parent: 'root', name: 'muxui-badge__icon', node: 'FRAME', selector: '.muxui-badge__icon', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
      ...framedText('text', 'root', '.muxui-badge__text'),
    ],
    preview: ['tone=neutral,variant=soft', 'tone=brand,variant=soft', 'tone=success,variant=solid', 'tone=error,variant=solid'],
    notes: [
      'The icon frame shows with the Show icon boolean; the icon in it is a Foundations helper in the library, which the generator does not plan yet.',
      'The visually hidden label React adds for assistive technology is not drawn.',
    ],
  }],
};
