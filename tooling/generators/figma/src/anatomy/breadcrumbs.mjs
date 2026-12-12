const items = (disabled) => [
  { id: 'home', label: 'Home', href: '/', disabled },
  { id: 'docs', label: 'Docs', href: '/docs' },
  { id: 'page', label: 'Page' },
];
const item = (index) => `.muxui-breadcrumbs__item:nth-child(${index})`;
// The first two items are links followed by a "/" separator, the ::after pseudo-element; the last is the current page.
const linkItem = (index) => [
  { id: `item-${index}`, parent: 'items', name: 'muxui-breadcrumbs__item', node: 'FRAME', selector: item(index), bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
  { id: `link-${index}`, parent: `item-${index}`, name: 'muxui-breadcrumbs__link', node: 'FRAME', selector: `${item(index)} .muxui-breadcrumbs__link`, bind: ['radius', 'shadow', 'stroke'], layout: { direction: 'HORIZONTAL' } },
  { id: `link-${index}-text`, parent: `link-${index}`, node: 'TEXT', selector: `${item(index)} .muxui-breadcrumbs__link`, bind: ['text'] },
  { id: `separator-${index}`, parent: `item-${index}`, name: '::after', node: 'FRAME', selector: item(index), pseudo: 'after', bind: ['margin'], layout: { direction: 'HORIZONTAL', marginAsPadding: true } },
  { id: `separator-${index}-text`, parent: `separator-${index}`, node: 'TEXT', selector: item(index), pseudo: 'after', bind: ['text'] },
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'breadcrumbs',
  components: [{
    name: 'Breadcrumbs',
    component: 'Breadcrumbs',
    axes: [],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'disabled', 'pressed'],
    semantics: { disabled: { items: items(true) } },
    // Interactions apply to the first link.
    stateTarget: `${item(1)} .muxui-breadcrumbs__link`,
    fixture: { 'aria-label': 'Breadcrumb', items: items(undefined) },
    properties: [{ name: 'Items', type: 'SLOT', part: 'items' }],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-breadcrumbs', bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', previewWidth: 560 } },
      // The Items slot is the list of items.
      { id: 'items', parent: 'root', name: 'Items', node: 'FRAME', selector: '.muxui-breadcrumbs__list', bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      ...linkItem(1),
      ...linkItem(2),
      { id: 'item-3', parent: 'items', name: 'muxui-breadcrumbs__item', node: 'FRAME', selector: item(3), bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'current', parent: 'item-3', name: 'muxui-breadcrumbs__current', node: 'FRAME', selector: '.muxui-breadcrumbs__current', bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'current-text', parent: 'current', node: 'TEXT', selector: '.muxui-breadcrumbs__current', bind: ['text'] },
    ],
    preview: ['state=default', 'state=hovered', 'state=focus-visible', 'state=disabled'],
    notes: [
      'The Items slot holds three items: two links, each followed by its "/" separator (the ::after pseudo-element), then the current page.',
      'Interaction states apply to the first link; disabled disables it.',
      'The breadcrumbs fill their container in CSS; the component takes the library\'s 560px preview width.',
    ],
  }],
};
