/** Library differences accepted for the simple-controls group's families; see index.mjs. */
const FOUNDATIONS = 'Foundations helper: the generator does not plan Foundations components; waits on the owner\'s decision.';
const UNBOUND_HEIGHT = 'React sizes the square control with the same token on both axes; the library binds only the width and min height. Figma should bind the height.';

export default Object.freeze([
  { family: 'icon-button', set: 'IconButton', field: 'instances', library: [{ path: ['muxui-button__label', 'muxui-icon-button__icon', 'svg'], of: 'foundations/Icon / svg@24' }], generator: [], reason: FOUNDATIONS, issue: 534 },
  { family: 'icon-button', set: 'IconButton', field: 'propertyReferences', library: [{ path: ['muxui-button__label', 'muxui-icon-button__icon', 'svg'], node: 'INSTANCE', references: { mainComponent: 'Icon' } }], generator: [], reason: FOUNDATIONS, issue: 534 },
  { family: 'icon-button', set: 'IconButton', field: 'componentProperty:Icon', library: { name: 'Icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / svg@24' }, generator: null, reason: FOUNDATIONS, issue: 534 },
  {
    family: 'icon-button', set: 'IconButton', field: 'bindings',
    library: { bottomLeftRadius: 'Size/component/button/radius', bottomRightRadius: 'Size/component/button/radius', itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/component/button/min-height', topLeftRadius: 'Size/component/button/radius', topRightRadius: 'Size/component/button/radius', width: 'Size/component/button/min-height' },
    generator: { bottomLeftRadius: 'Size/component/button/radius', bottomRightRadius: 'Size/component/button/radius', height: 'Size/component/button/min-height', itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/component/button/min-height', topLeftRadius: 'Size/component/button/radius', topRightRadius: 'Size/component/button/radius', width: 'Size/component/button/min-height' },
    reason: UNBOUND_HEIGHT, issue: 534,
  },
]);
