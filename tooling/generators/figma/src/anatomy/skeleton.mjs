const line = { $h: 'Skeleton.Line' };
const shapes = (children) => ({ children });
const PART = (variant) => variant.axes.part;

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'skeleton',
  components: [{
    name: 'Skeleton',
    component: 'Skeleton.Root',
    axes: [
      {
        name: 'Part',
        values: {
          line: shapes([line]),
          circle: shapes([{ $h: 'Skeleton.Circle' }]),
          block: shapes([{ $h: 'Skeleton.Block' }]),
          composition: shapes([{ $h: 'div', children: [{ $h: 'Skeleton.Circle', size: 'sm' }, line, line, line] }, { $h: 'Skeleton.Block' }]),
        },
        default: 'composition',
      },
      // Size applies after Part: a circle's size, or a block's own width and height.
      {
        name: 'Size',
        values: {
          default: {},
          custom: shapes([{ $h: 'Skeleton.Block', width: 240, height: 120 }]),
          sm: shapes([{ $h: 'Skeleton.Circle', size: 'sm' }]),
          md: shapes([{ $h: 'Skeleton.Circle', size: 'md' }]),
          lg: shapes([{ $h: 'Skeleton.Circle', size: 'lg' }]),
        },
      },
    ],
    // A circle takes sm, md or lg; a block is drawn at a custom size; a line and the composition at the default.
    exclude: (variant) => {
      const size = variant.axes.size;
      if (PART(variant) === 'circle') return !['sm', 'md', 'lg'].includes(size);
      if (PART(variant) === 'block') return size !== 'custom';
      return size !== 'default';
    },
    fixture: { label: 'Loading' },
    properties: [{ name: 'Shapes', type: 'SLOT', part: 'shapes' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-skeleton', bind: ['size'] },
      { id: 'shapes', parent: 'root', name: 'Shapes', node: 'FRAME', selector: '.muxui-skeleton', bind: ['gap'], layout: { direction: 'VERTICAL' } },
      // The composition: a row of a circle and three lines, then a block.
      { id: 'row', parent: 'shapes', name: 'div', node: 'FRAME', selector: '.muxui-skeleton > div', bind: ['gap'], layout: { direction: 'VERTICAL' }, when: (variant) => PART(variant) === 'composition' },
      { id: 'row-circle', parent: 'row', name: 'muxui-skeleton__circle', node: 'FRAME', selector: '.muxui-skeleton > div > .muxui-skeleton__circle', bind: ['fill', 'radius', 'size'], when: (variant) => PART(variant) === 'composition' },
      ...[2, 3, 4].flatMap((child) => [
        { id: `row-line-${child}`, parent: 'row', name: 'muxui-skeleton__line', node: 'FRAME', selector: `.muxui-skeleton > div > .muxui-skeleton__line:nth-child(${child})`, bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: (variant) => PART(variant) === 'composition' },
        { id: `row-bar-${child}`, parent: `row-line-${child}`, name: 'muxui-skeleton__bar', node: 'FRAME', selector: `.muxui-skeleton > div > .muxui-skeleton__line:nth-child(${child}) > .muxui-skeleton__bar`, bind: ['fill', 'radius', 'size'], when: (variant) => PART(variant) === 'composition' },
      ]),
      // One shape on its own.
      { id: 'line', parent: 'shapes', name: 'muxui-skeleton__line', node: 'FRAME', selector: '.muxui-skeleton > .muxui-skeleton__line', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: (variant) => PART(variant) === 'line' },
      { id: 'bar', parent: 'line', name: 'muxui-skeleton__bar', node: 'FRAME', selector: '.muxui-skeleton > .muxui-skeleton__line > .muxui-skeleton__bar', bind: ['fill', 'radius', 'size'], when: (variant) => PART(variant) === 'line' },
      { id: 'circle', parent: 'shapes', name: 'muxui-skeleton__circle', node: 'FRAME', selector: '.muxui-skeleton > .muxui-skeleton__circle', bind: ['fill', 'radius', 'size'], when: (variant) => PART(variant) === 'circle' },
      { id: 'block', parent: 'shapes', name: 'muxui-skeleton__block', node: 'FRAME', selector: '.muxui-skeleton > .muxui-skeleton__block', bind: ['fill', 'radius', 'size'], when: (variant) => ['block', 'composition'].includes(PART(variant)) },
    ],
    preview: ['part=composition,size=default', 'part=line,size=default', 'part=circle,size=md', 'part=block,size=custom'],
    notes: [
      'The Shapes slot holds the caller\'s shapes; the composition is a circle and three lines over a block, as the library draws it.',
      'The library has six variants; React allows a custom width on a line too, but the record follows the library: a line at the default size, a block at a custom size.',
      'The sweep animation and the visually hidden label are not drawn.',
    ],
  }],
};
