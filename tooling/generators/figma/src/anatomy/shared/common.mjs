/*
 * Helpers every record group may use. Group lanes import these and leave
 * the file to root; a helper only one group needs lives in that group's file.
 */

/** A text in a frame named after its class, as the library draws labels, descriptions and errors. */
export function framedText(id, parent, selector, { when } = {}) {
  const gate = when ? { when } : {};
  return [
    { id, parent, name: selector.replace(/^\./u, ''), node: 'FRAME', selector, bind: [], layout: { direction: 'HORIZONTAL' }, ...gate },
    { id: `${id}-text`, parent: id, node: 'TEXT', selector, bind: ['text'], ...gate },
  ];
}

/**
 * The `Margin / <name>` frame the library wraps a part in to draw its CSS
 * margins as padding; the part itself goes inside it, on the same element.
 */
export function marginFrame(id, parent, name, selector, { when } = {}) {
  return { id, parent, name: `Margin / ${name}`, node: 'FRAME', selector, bind: ['margin'], layout: { direction: 'VERTICAL', marginAsPadding: true }, ...(when ? { when } : {}) };
}
