/** Library differences accepted for the overlays group's families; see index.mjs. */

export default Object.freeze([
  { family: 'popover', set: 'Popover', field: 'bindings:Content > p > text[0]', library: { fills: ['Colour/border/popup'], textStyle: 'Text/M' }, generator: { fills: ['Colour/content/on-strong'], textStyle: 'Text/M' }, reason: 'The library binds the text to the popup border colour; React paints it content/on-strong. Figma should rebind the text.', issue: 534 },
]);
