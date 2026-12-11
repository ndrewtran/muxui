/*
 * A test-only record with three components, as a library family with nested
 * components has them: WidgetGroup, a standalone component whose Items slot
 * holds two Item instances by default and whose private `.Arrow` instance is
 * exposed; Item, a set with text, boolean and instance-swap properties and an
 * icon pinned to an Icon colour mode; and `.Arrow`, a private set. It names no
 * catalog family; the catalog record and React types are given here.
 */
export const catalogRecord = {
  id: 'muxui:component:widget-group',
  name: 'WidgetGroup',
  states: ['idle'],
  bindings: { 'web.react': { api: { props: [], defaults: {} } } },
};
export const reactTypes = '';

/** @type {import('../../src/anatomy.mjs').Anatomy} */
export const anatomy = {
  family: 'widget-group',
  components: [
    {
      name: 'WidgetGroup',
      component: 'WidgetGroup',
      axes: [],
      fixture: {},
      parts: [
        { id: 'root', node: 'FRAME', selector: '.widget-group', bind: ['fill', 'gap'], layout: { direction: 'VERTICAL' } },
        { id: 'title', parent: 'root', node: 'TEXT', name: 'Title', selector: '.widget-group__title', bind: ['text'] },
        { id: 'items', parent: 'root', node: 'FRAME', name: 'Items', selector: '.widget-group__items', bind: ['gap'], layout: { direction: 'HORIZONTAL' } },
        { id: 'more', parent: 'root', node: 'INSTANCE', name: 'More', selector: '.widget-group__more', bind: [], of: 'widget-group/.Arrow', values: { Edge: 'after' }, expose: true },
      ],
      properties: [
        { name: 'Title', type: 'TEXT', part: 'title' },
        {
          name: 'Items',
          type: 'SLOT',
          part: 'items',
          default: { instanceOf: 'widget-group/Item', count: 2, values: (index) => ({ Tone: index ? 'bold' : 'plain' }) },
          preferred: ['widget-group/Item'],
        },
        { name: 'Show more', type: 'BOOLEAN', part: 'more', default: false },
      ],
      preview: [''],
      notes: [],
    },
    {
      name: 'Item',
      component: 'WidgetItem',
      axes: [{ name: 'Tone', values: { plain: {}, bold: { bold: true } } }],
      rest: 'idle',
      states: ['idle', 'hovered'],
      stateTarget: '.widget-group__item',
      fixture: {},
      parts: [
        { id: 'root', node: 'FRAME', selector: '.widget-group__item', bind: ['fill', 'padding', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
        {
          id: 'icon',
          parent: 'root',
          node: 'INSTANCE',
          name: 'Icon',
          selector: '.widget-group__item svg',
          bind: ['size', 'text'],
          of: 'lucide/check',
          modes: [{ collection: 'Icon colour', mode: 'Primary' }],
        },
        { id: 'label', parent: 'root', node: 'TEXT', name: 'Label', selector: '.widget-group__label', bind: ['text'] },
      ],
      properties: [
        { name: 'Label', type: 'TEXT', part: 'label' },
        { name: 'Icon', type: 'INSTANCE_SWAP', part: 'icon', default: 'lucide/check', preferred: ['lucide/check', 'lucide/chevron-right'] },
        { name: 'Show icon', type: 'BOOLEAN', part: 'icon', default: true },
      ],
      preview: ['tone=plain,state=idle', 'tone=bold,state=hovered'],
      notes: [],
    },
    {
      name: '.Arrow',
      component: 'WidgetArrow',
      axes: [{ name: 'Edge', values: { before: {}, after: {} } }],
      fixture: {},
      parts: [
        { id: 'root', node: 'FRAME', selector: '.widget-group__arrow', bind: ['fill'], layout: { direction: 'HORIZONTAL' } },
        {
          id: 'glyph',
          parent: 'root',
          node: 'INSTANCE',
          name: 'Chevron',
          selector: '.widget-group__arrow svg',
          bind: ['size', 'text'],
          of: (variant) => (variant.axes.edge === 'before' ? 'lucide/chevron-left' : 'lucide/chevron-right'),
        },
      ],
      notes: [],
    },
  ],
};
