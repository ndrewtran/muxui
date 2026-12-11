const EXPANDED = { none: [], one: ['first'], all: ['first', 'second'] };
const isExpanded = (id) => (variant) => EXPANDED[variant.axes.expansion].includes(id);

/** One Disclosure of the group, drawn as frames: its header and trigger with the title, and its panel as a content slot while open. */
function disclosureParts(id, index, title) {
  const at = `.muxui-disclosure-group > .muxui-disclosure:nth-child(${index})`;
  const trigger = `${at} .muxui-disclosure__trigger`;
  const panel = `${at} .muxui-disclosure__panel`;
  const open = { when: isExpanded(id) };
  return [
    { id, parent: 'root', name: 'muxui-disclosure', node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'stroke', 'radius', 'margin'], layout: { direction: 'VERTICAL' } },
    { id: `${id}-header`, parent: id, name: 'muxui-disclosure__header', node: 'FRAME', selector: `${at} > .muxui-disclosure__header`, bind: ['fill', 'radius'], layout: { direction: 'HORIZONTAL' } },
    {
      id: `${id}-trigger`,
      parent: `${id}-header`,
      name: 'muxui-disclosure__trigger',
      node: 'FRAME',
      selector: trigger,
      bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'],
      layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'SPACE_BETWEEN' },
    },
    { id: `${id}-title`, parent: `${id}-trigger`, node: 'TEXT', selector: trigger, bind: ['text'] },
    { id: `${id}-content`, parent: id, name: `${title} content`, node: 'FRAME', selector: panel, bind: ['padding'], layout: { direction: 'VERTICAL' }, ...open },
    { id: `${id}-content-text`, parent: `${id}-content`, node: 'TEXT', selector: panel, bind: ['text'], ...open },
  ];
}

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'disclosure-group',
  components: [{
    name: 'DisclosureGroup',
    component: 'DisclosureGroup',
    axes: [{ name: 'Expansion', values: { none: {}, one: { defaultExpandedIds: EXPANDED.one }, all: { defaultExpandedIds: EXPANDED.all } } }],
    rest: 'default',
    states: ['default', 'hovered', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    // The first trigger carries the interaction state.
    stateTarget: '.muxui-disclosure-group > .muxui-disclosure:nth-child(1) .muxui-disclosure__trigger',
    fixture: {
      children: [
        { $h: 'Disclosure', id: 'first', title: 'First title', children: 'First content' },
        { $h: 'Disclosure', id: 'second', title: 'Second title', children: 'Second content' },
      ],
    },
    properties: [
      { name: 'First title', type: 'TEXT', part: 'first-title' },
      { name: 'Second title', type: 'TEXT', part: 'second-title' },
      { name: 'First content', type: 'SLOT', part: 'first-content' },
      { name: 'Second content', type: 'SLOT', part: 'second-content' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-disclosure-group', bind: ['fill', 'stroke', 'radius', 'gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 400 } },
      ...disclosureParts('first', 1, 'First'),
      ...disclosureParts('second', 2, 'Second'),
    ],
    preview: ['expansion=none,state=default', 'expansion=one,state=default', 'expansion=all,state=default', 'expansion=none,state=hovered'],
    notes: [
      'Each Disclosure is drawn as frames, as the library draws it: header, trigger and title, and while open its panel as a content slot.',
      'The trigger\'s chevron is a Foundations helper in the library and is left out.',
      'The first trigger carries the interaction state; Disabled disables the whole group.',
      'The group fills its container; the component takes the library\'s 400px preview width.',
    ],
  }],
};
