// React allows xs only for body, label, expressive and mono.
const LARGE_ONLY = new Set(['display', 'heading', 'title']);

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'text',
  components: [{
    name: 'Text',
    component: 'Text',
    axes: [
      { prop: 'variant', name: 'Role', values: ['display', 'heading', 'title', 'label', 'body', 'expressive', 'mono'] },
      { prop: 'size', values: ['sm', 'md', 'lg', 'xs'] },
      { prop: 'color', values: ['default', 'muted'] },
      { name: 'Overflow', values: { wrap: {}, truncate: { truncate: true } } },
    ],
    exclude: (variant) => LARGE_ONLY.has(variant.axes.variant) && variant.axes.size === 'xs',
    fixture: { children: 'Text' },
    properties: [{ name: 'Text', type: 'TEXT', part: 'text' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-text', bind: [], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'text', parent: 'root', node: 'TEXT', selector: '.muxui-text', bind: ['text'] },
    ],
    preview: ['variant=body,size=md,color=default,overflow=wrap', 'variant=heading,size=md,color=default,overflow=wrap', 'variant=label,size=sm,color=muted,overflow=wrap', 'variant=mono,size=md,color=default,overflow=wrap'],
    notes: [
      'Display, heading and title have no xs size in React, so those variants are left out.',
      'Every role, size and colour is drawn wrapping and truncated, as React allows; the library has fewer variants.',
    ],
  }],
};
