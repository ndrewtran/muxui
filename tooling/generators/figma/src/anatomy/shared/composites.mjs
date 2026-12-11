/*
 * Helpers the composites group's records share. The library draws an item
 * set as its first item turned into an "Item content" slot, then the other
 * items as frames named after their class, each text an "Item <n>" property.
 */

/**
 * The parts and properties of an item set of `count` items selected by
 * `selector`, which must be the first children of their parent (items are
 * found with `:nth-child`). `item` gives each item frame's bind groups and layout.
 */
export function itemSet({ parent, selector, count, item }) {
  const parts = [];
  const properties = [{ name: 'Item content', type: 'SLOT', part: 'item-1' }];
  for (let index = 1; index <= count; index += 1) {
    const at = `${selector}:nth-child(${index})`;
    const id = `item-${index}`;
    parts.push(
      { id, parent, name: index === 1 ? 'Item content' : selector.replace(/^\./u, ''), node: 'FRAME', selector: at, ...item },
      { id: `${id}-text`, parent: id, node: 'TEXT', selector: at, bind: ['text'] },
    );
    if (index > 1) properties.push({ name: `Item ${index}`, type: 'TEXT', part: `${id}-text` });
  }
  return { parts, properties };
}
