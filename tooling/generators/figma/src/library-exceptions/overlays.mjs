/** Library differences accepted for the overlays group's families; see index.mjs. */

export default Object.freeze([
  { family: 'popover', set: 'Popover', field: 'bindings:Content', library: null, generator: { paddingBottom: 'Size/layout/inset-small', paddingLeft: 'Size/layout/inset-small', paddingRight: 'Size/layout/inset-small', paddingTop: 'Size/layout/inset-small' }, reason: 'React pads the surface by layout/inset-small, which the record draws on the Content slot since the root has no auto layout; the library binds no padding on the surface or its slot. Figma should bind it.', issue: 534 },
]);
