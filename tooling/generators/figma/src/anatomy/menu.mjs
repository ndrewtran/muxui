const isPopup = (variant) => variant.axes.composition === 'popup';
// The popup composition renders in a portal, where the whole document is searched: parts sit under its surface.
const surface = (variant) => (isPopup(variant) ? '.muxui-menu__popup .muxui-menu' : '.muxui-menu');
const items = [{ id: 'first', label: 'Item 1' }, { id: 'second', label: 'Item 2' }, { id: 'third', label: 'Item 3' }];
const itemProps = (id, label) => ({ $h: 'Menu.Item', id, children: label });
const ITEM_BIND = ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'];

/** The menu's three items, each a frame named after its class holding its text. */
const itemParts = [1, 2, 3].flatMap((index) => {
  const at = (variant) => `${surface(variant)} > .muxui-menu__item:nth-child(${index})`;
  return [
    { id: `item-${index}`, parent: 'items', name: 'muxui-menu__item', node: 'FRAME', selector: at, bind: ITEM_BIND, layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
    { id: `item-${index}-text`, parent: `item-${index}`, node: 'TEXT', selector: at, bind: ['text'] },
  ];
});

// A danger item takes the variant through the list's items data, as the fixture's one item.
const variantValues = {
  default: {},
  danger: { items: [{ id: 'item', label: 'Label', variant: 'danger' }] },
};

const indicatorValues = {
  none: {},
  unchecked: { selectionMode: 'multiple', selectedIds: [] },
  checked: { selectionMode: 'multiple', selectedIds: ['item'] },
};

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'menu',
  components: [
    {
      name: 'Menu',
      // The library leaves Menu and Menu Item unpublished.
      private: true,
      // A standalone Menu is the list itself; a popup is Menu.Root opened on mount with its trigger and list.
      component: (variant) => (isPopup(variant) ? 'Menu.Root' : 'Menu'),
      portal: true,
      axes: [{
        name: 'Composition',
        values: {
          standalone: { 'aria-label': 'Actions', items },
          popup: { defaultOpen: true, children: [{ $h: 'Menu.Trigger', children: 'Open' }, { $h: 'Menu.Popup', children: { $h: 'Menu.List', 'aria-label': 'Actions', items } }] },
        },
      }],
      rest: 'default',
      states: ['default', 'hovered', 'disabled', 'focus-visible', 'compound-parts'],
      semantics: { disabled: { disabled: true } },
      // Compound parts add a separator and an item with a shortcut after the three items, so their selectors hold.
      scenarios: {
        'compound-parts': {
          children: [
            ...items.map(({ id, label }) => itemProps(id, label)),
            { $h: 'Menu.Separator' },
            { $h: 'Menu.Item', id: 'shortcut', textValue: 'Shortcut', children: ['Shortcut', { $h: 'Menu.Shortcut', keys: ['Ctrl', 'K'] }] },
          ],
        },
      },
      // The popup shows rest, hover and focus only: a disabled Menu.Root stays closed, and a scenario's list children cannot reach the list inside it.
      exclude: (variant) => isPopup(variant) && ['disabled', 'compound-parts'].includes(variant.state),
      stateTarget: (variant) => `${surface(variant)} > .muxui-menu__item:nth-child(1)`,
      fixture: {},
      properties: [{ name: 'Items', type: 'SLOT', part: 'items' }],
      parts: [
        { id: 'root', node: 'FRAME', selector: surface, bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
        // The list's padding and gap: the library's root has no auto layout, so its Items slot carries them.
        { id: 'items', parent: 'root', name: 'Items', node: 'FRAME', selector: surface, bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' } },
        ...itemParts,
      ],
      preview: ['composition=standalone,state=default', 'composition=standalone,state=hovered', 'composition=standalone,state=compound-parts', 'composition=popup,state=default'],
      notes: [
        'Composition chooses the React part: the standalone Menu list, or Menu.Root opened on mount, whose surface is measured in its portal.',
        'The items sit in an Items slot, as the library draws them; the slot carries the list\'s padding.',
        'Compound parts adds a separator and an item with a keyboard shortcut after the three items.',
        'Submenu open is left out: a submenu opens only on interaction, which a fixture cannot render.',
      ],
    },
    {
      name: 'Menu Item',
      private: true,
      component: 'Menu',
      axes: [{ name: 'Variant', values: variantValues }, { name: 'Indicator', values: indicatorValues }],
      rest: 'default',
      states: ['default', 'hovered', 'focus-visible', 'disabled'],
      semantics: { disabled: { disabled: true } },
      stateTarget: '.muxui-menu__item',
      fixture: { 'aria-label': 'Actions', items: [{ id: 'item', label: 'Label' }] },
      properties: [{ name: 'Label', type: 'TEXT', part: 'label' }],
      parts: [
        { id: 'root', node: 'FRAME', selector: '.muxui-menu__item', bind: ITEM_BIND, layout: { direction: 'HORIZONTAL', align: 'CENTER', previewWidth: 160 } },
        {
          id: 'indicator',
          parent: 'root',
          name: 'muxui-menu__item-indicator',
          node: 'FRAME',
          selector: '.muxui-menu__item-indicator',
          bind: ['size'],
          layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
          when: (variant) => variant.axes.indicator !== 'none',
        },
        { id: 'check', parent: 'indicator', node: 'INSTANCE', of: 'lucide/check', selector: '.muxui-menu__item-indicator svg', bind: ['size', 'text'], when: (variant) => variant.axes.indicator === 'checked' },
        { id: 'label', parent: 'root', node: 'TEXT', selector: '.muxui-menu__item', bind: ['text'] },
      ],
      preview: ['variant=default,indicator=none,state=default', 'variant=default,indicator=none,state=hovered', 'variant=default,indicator=checked,state=default', 'variant=default,indicator=unchecked,state=default', 'variant=danger,indicator=none,state=default'],
      notes: [
        'One item of a Menu: Indicator adds the multiple-selection indicator, with a Lucide check when checked.',
        'Variant danger draws the label in the Menu danger foreground; its hover tint is on the menu\'s focus layer, which this item set does not draw.',
        'The item fills its menu in CSS; the component takes the library\'s 160px preview width.',
      ],
    },
  ],
};
