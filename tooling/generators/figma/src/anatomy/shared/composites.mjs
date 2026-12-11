/*
 * Helpers the composites group's records share. The library draws an item
 * set as its first item turned into an "Item content" slot, then the other
 * items as frames named after their class, each text an "Item <n>" property.
 */

/**
 * The parts and properties of an item set of `count` items selected by
 * `selector`, which must be the first children of their parent (items are
 * found with `:nth-child`). `item` gives each item frame's bind groups and
 * layout. With `cell` ({ selector, name }), each item holds its text in a
 * cell frame (a GridList row's gridcell): the first item keeps its class name
 * and its cell becomes the "Item content" slot.
 */
export function itemSet({ parent, selector, count, item, cell }) {
  const parts = [];
  const properties = [{ name: 'Item content', type: 'SLOT', part: cell ? 'item-1-cell' : 'item-1' }];
  const className = selector.replace(/^\./u, '');
  for (let index = 1; index <= count; index += 1) {
    const at = `${selector}:nth-child(${index})`;
    const id = `item-${index}`;
    if (cell) {
      parts.push(
        { id, parent, name: className, node: 'FRAME', selector: at, ...item },
        { id: `${id}-cell`, parent: id, name: index === 1 ? 'Item content' : cell.name, node: 'FRAME', selector: `${at} > ${cell.selector}`, bind: [], layout: { direction: 'HORIZONTAL' } },
        { id: `${id}-text`, parent: `${id}-cell`, node: 'TEXT', selector: `${at} > ${cell.selector}`, bind: ['text'] },
      );
    } else {
      parts.push(
        { id, parent, name: index === 1 ? 'Item content' : className, node: 'FRAME', selector: at, ...item },
        { id: `${id}-text`, parent: id, node: 'TEXT', selector: at, bind: ['text'] },
      );
    }
    if (index > 1) properties.push({ name: `Item ${index}`, type: 'TEXT', part: `${id}-text` });
  }
  return { parts, properties };
}

/**
 * A slot holding one instance of another record's component, both named
 * `name` as the library draws them. React has no wrapper, so the slot frame
 * measures the instance's own element: its corners and height. `iconColour`
 * sets the instance's Icon colour mode.
 */
export function actionSlot({ id, parent, name, selector, of, iconColour, bind = ['radius', 'size'] }) {
  return {
    property: { name, type: 'SLOT', part: id },
    parts: [
      { id, parent, name, node: 'FRAME', selector, bind, layout: { direction: 'HORIZONTAL' } },
      { id: `${id}-instance`, parent: id, name, node: 'INSTANCE', of, selector, bind: [], ...(iconColour ? { modes: [{ collection: 'Icon colour', mode: iconColour }] } : {}) },
    ],
  };
}

/** Layout direction from the Orientation axis. */
export const byOrientation = (variant) => (variant.axes.orientation === 'horizontal' ? 'HORIZONTAL' : 'VERTICAL');

/** Whether a variant's state is invalid or compounds it. */
export const isInvalid = (variant) => variant.state?.startsWith('invalid') ?? false;

/**
 * The frame of a labelled group of choices (RadioGroup, CheckboxGroup): the
 * field root, its `muxui-field-label` text and the group that lays the
 * choices out by orientation. Choices, description and error go in `group`.
 */
export function choiceGroupParts({ field, group }) {
  return [
    { id: 'root', node: 'FRAME', selector: field, bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
    { id: 'label', parent: 'root', name: 'muxui-field-label', node: 'FRAME', selector: `${field} > .muxui-field-label`, bind: [], layout: { direction: 'HORIZONTAL' } },
    { id: 'label-text', parent: 'label', node: 'TEXT', selector: `${field} > .muxui-field-label`, bind: ['text'] },
    { id: 'group', parent: 'root', name: group.replace(/^\./u, ''), node: 'FRAME', selector: group, bind: ['gap'], layout: { direction: byOrientation } },
  ];
}

/** The Show label and Label properties of `choiceGroupParts`. */
export const labelProperties = () => [{ name: 'Show label', type: 'BOOLEAN', part: 'label', default: true }, { name: 'Label', type: 'TEXT', part: 'label-text' }];
