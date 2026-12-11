/** Library differences accepted for the simple-controls group's families; see index.mjs. */
const FOUNDATIONS = 'Foundations helper: the generator does not plan Foundations components; waits on the owner\'s decision.';
const FIXED_HEIGHT = 'The library fixes the root\'s height by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';
const FIXED_SIZE = 'The library fixes the root\'s size by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';
const PILL = 'React rounds this circle with border-radius 50%, which no token names, so the generator binds no radius; the library binds shape/pill-radius.';
const SWITCH_THUMB = 'The library places the thumb beside the track; the generator nests it in the track, as the Switch record does, so auto layout positions it at either end. React sizes the thumb and track with component-local literals, which the library binds to variables of the same value.';
const ONE_VARIANT = 'The library makes this a set of one variant, Default=Default; a record axis needs two values, so the record plans a standalone component. Root: allow a one-value record axis, or Figma should drop the variant property.';
const SAMPLE_WIDTH = 'The root hugs its sample text, which differs from the library\'s; the width follows whatever text a designer types.';
const noStyle = (token, style) => `React sets this text with ${token}, which no text style binds, so the generator binds the font variables; the library uses the ${style} style. A React token change to the text style\'s tokens would remove this.`;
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

  { family: 'badge', set: 'Badge', field: 'instances', library: [{ path: ['muxui-badge__icon', 'svg'], of: 'foundations/Icon / svg@24 [2]' }], generator: [], reason: FOUNDATIONS, issue: 534 },
  {
    family: 'badge', set: 'Badge', field: 'propertyReferences',
    library: [{ path: ['muxui-badge__icon', 'svg'], node: 'INSTANCE', references: { mainComponent: 'Icon' } }, { path: ['muxui-badge__icon'], node: 'FRAME', references: { visible: 'Show icon' } }, { path: ['muxui-badge__text', 'text[0]'], node: 'TEXT', references: { characters: 'Label' } }],
    generator: [{ path: ['muxui-badge__icon'], node: 'FRAME', references: { visible: 'Show icon' } }, { path: ['muxui-badge__text', 'text[0]'], node: 'TEXT', references: { characters: 'Label' } }],
    reason: FOUNDATIONS, issue: 534,
  },
  { family: 'badge', set: 'Badge', field: 'componentProperty:Icon', library: { name: 'Icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / svg@24 [2]' }, generator: null, reason: FOUNDATIONS, issue: 534 },
  { family: 'badge', set: 'Badge', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
  { family: 'badge', set: 'Badge', field: 'layout.width', library: 89, generator: 60, reason: SAMPLE_WIDTH, issue: 534 },
  {
    family: 'badge', set: 'Badge', field: 'bindings',
    library: { bottomLeftRadius: 'Size/shape/radius-xs', bottomRightRadius: 'Size/shape/radius-xs', fills: ['Colour/component/taggroup/tag-background'], itemSpacing: 'Size/layout/dense-gap', paddingLeft: 'Size/layout/inset-tight', paddingRight: 'Size/layout/inset-tight', strokes: ['#000000'], topLeftRadius: 'Size/shape/radius-xs', topRightRadius: 'Size/shape/radius-xs' },
    generator: { bottomLeftRadius: 'Size/shape/radius-xs', bottomRightRadius: 'Size/shape/radius-xs', fills: ['Colour/component/taggroup/tag-background'], itemSpacing: 'Size/layout/dense-gap', paddingLeft: 'Size/layout/inset-tight', paddingRight: 'Size/layout/inset-tight', topLeftRadius: 'Size/shape/radius-xs', topRightRadius: 'Size/shape/radius-xs' },
    reason: 'React\'s 1px transparent border keeps the box size and shows only in forced colours; the library draws it as a fully transparent literal black stroke, the generator draws no stroke. Figma should drop the stroke.', issue: 534,
  },
  { family: 'badge', set: 'Badge', field: 'bindings:muxui-badge__text > text[0]', library: { fills: ['Colour/component/taggroup/tag-foreground'], textStyle: 'Strong/XS' }, generator: { fills: ['Colour/component/taggroup/tag-foreground'], fontSize: 'Typography/typography/badge-size', fontWeight: 'Typography/typography/strong-font-weight' }, reason: noStyle('semantic.typography.badge-size', 'Strong/XS'), issue: 534 },
  {
    family: 'avatar', set: 'Avatar', field: 'bindings',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/component/avatar/fallback-background'], height: 'Size/control/size-md', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-md' },
    generator: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', height: 'Size/control/size-md', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-md' },
    reason: 'React paints the disc as the current text colour at 5% (color-mix), which no token names, so the generator binds no fill; the library binds component/avatar/fallback-background. React should paint the disc with that token.', issue: 534,
  },
  { family: 'link', set: 'Link', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
  { family: 'link', set: 'Link', field: 'layout.width', library: 63, generator: 31, reason: SAMPLE_WIDTH, issue: 534 },
  { family: 'link', set: 'Link', field: 'bindings:text[0]', library: { fills: ['Colour/content/link'], textStyle: 'Text/M/Underline' }, generator: { fills: ['Colour/content/link'], textStyle: 'Text/M' }, reason: 'React underlines the link with text-decoration, which the generator does not carry into the text style; the library uses Text/M/Underline. The generator should pick the underlined style.', issue: 534 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'layout.width', library: 52, generator: 80, reason: SAMPLE_WIDTH, issue: 534 },
  {
    family: 'toggle-button', set: 'ToggleButton', field: 'bindings',
    library: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/control/size-md', paddingLeft: 'Size/layout/inset-medium', paddingRight: 'Size/layout/inset-medium', topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' },
    generator: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', itemSpacing: 'Size/layout/control-gap', paddingLeft: 'Size/layout/inset-medium', paddingRight: 'Size/layout/inset-medium', topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' },
    reason: 'React\'s minimum height is calc(control/size-md + the group divider), which the generator cannot bind to one variable; the library binds control/size-md.', issue: 534,
  },
  { family: 'toggle-button', set: 'ToggleButton', field: 'bindings:text[0]', library: { fills: ['Colour/content/label-muted'], textStyle: 'Label/M' }, generator: { fills: ['Colour/content/label-muted'], fontSize: 'Typography/typography/label-m-font-size', fontWeight: 'Typography/typography/control-weight' }, reason: noStyle('semantic.typography.control-weight', 'Label/M'), issue: 534 },
  { family: 'checkbox-field', set: 'CheckboxField', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
  { family: 'radio-field', set: 'RadioField', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_SIZE, issue: 534 },
  {
    family: 'radio-field', set: 'RadioField', field: 'bindings:muxui-radio-field__button > muxui-radio-field__indicator',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-10'], strokes: ['Colour/color/neutral-40'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' },
    generator: { fills: ['Colour/color/neutral-10'], strokes: ['Colour/color/neutral-40'] },
    reason: PILL, issue: 534,
  },
  {
    family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > ::before',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-20'], strokes: ['Colour/color/neutral-30'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-lg' },
    generator: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-20'], strokes: ['Colour/color/neutral-30'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' },
    reason: SWITCH_THUMB, issue: 534,
  },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > ::before > muxui-switch__indicator', library: null, generator: { fills: ['Colour/surface/emphasis'] }, reason: SWITCH_THUMB, issue: 534 },
  {
    family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > muxui-switch__indicator',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/surface/emphasis'], height: 'Primitives/dimension/space-xs', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Primitives/dimension/space-xs' },
    generator: null, reason: SWITCH_THUMB, issue: 534,
  },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > text[0]', library: { fills: ['Colour/component/switch/label'], textStyle: 'Label/M' }, generator: { fills: ['Colour/component/switch/label'], fontSize: 'Typography/typography/body-size', fontWeight: 'Typography/typography/control-weight' }, reason: noStyle('semantic.typography.body-size and control-weight', 'Label/M'), issue: 534 },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch-field__description > text[0]', library: { fills: ['Colour/content/default'], textStyle: 'Text/S' }, generator: { fills: ['Colour/content/default'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/body-weight' }, reason: noStyle('semantic.typography.small-size', 'Text/S'), issue: 534 },
  { family: 'text', set: 'Text', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_SIZE, issue: 534 },
  { family: 'text', set: 'Text', field: 'layout.height', library: 24, generator: 20, reason: 'React\'s text is an inline span, whose box is its font\'s content area (20 px); the line it sits in, and the library\'s fixed root, are the 24 px line height.', issue: 534 },
  { family: 'image', set: 'Image', field: 'bindings:Image content', library: { fills: [null] }, generator: null, reason: 'The library fills Image content with a sample picture; the picture is the designer\'s, so the generator draws the layer without a fill.', issue: 534 },
  { family: 'separator', set: 'Separator', field: 'bindings', library: { fills: ['Colour/color/neutral-20'], height: 'Size/layout/micro-gap' }, generator: { fills: ['Colour/color/neutral-20'] }, reason: 'React draws the line 1px thick with a literal; the library binds layout/micro-gap, whose value is 1px. React should use the token.', issue: 534 },
  { family: 'tooltip', set: 'Tooltip', field: 'kind', library: 'set', generator: 'component', reason: ONE_VARIANT, issue: 534 },
  { family: 'tooltip', set: 'Tooltip', field: 'variantCount', library: 1, generator: null, reason: ONE_VARIANT, issue: 534 },
  { family: 'tooltip', set: 'Tooltip', field: 'defaultVariant', library: 'Default=Default', generator: null, reason: ONE_VARIANT, issue: 534 },
  { family: 'tooltip', set: 'Tooltip', field: 'variantProperty:Default', library: ['Default'], generator: null, reason: ONE_VARIANT, issue: 534 },
  {
    family: 'tooltip', set: 'Tooltip', field: 'bindings:muxui-tooltip__scope', library: null,
    generator: { paddingBottom: 'Size/layout/inset-tight', paddingLeft: 'Size/layout/inset-tiny', paddingRight: 'Size/layout/inset-tiny', paddingTop: 'Size/layout/inset-tight' },
    reason: 'React pads the tooltip, which the record draws on its content frame since the root has no auto layout; the library binds no padding there. Figma should bind it.', issue: 534,
  },
  { family: 'tooltip', set: 'Tooltip', field: 'bindings:muxui-tooltip__scope > text[0]', library: { fills: ['Colour/content/on-solid'], textStyle: 'Label/XS' }, generator: { fills: ['Colour/content/on-solid'], fontSize: 'Typography/typography/tiny-size', fontWeight: 'Typography/typography/control-weight' }, reason: noStyle('semantic.typography.tiny-size', 'Label/XS'), issue: 534 },
]);
