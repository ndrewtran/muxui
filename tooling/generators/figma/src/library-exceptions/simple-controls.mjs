/** Library differences accepted for the simple-controls group's families; see index.mjs. */
const FOUNDATIONS = 'Foundations helper: the generator does not plan Foundations components; records will reference them by name (#627).';
const FIXED_HEIGHT = 'The library fixes the root\'s height by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';
const FIXED_SIZE = 'The library fixes the root\'s size by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';
const PILL = 'React rounds this circle with border-radius 50%, which no token names, so the generator binds no radius; the library binds shape/pill-radius.';
const SWITCH_THUMB = 'The library places the thumb beside the track; the generator nests it in the track, as the Switch record does, so auto layout positions it at either end. React sizes the thumb and track with component-local literals, which the library binds to variables of the same value.';
const VALUE_GAP = 'React spaces the bar with layout/tight-gap; the library uses an unbound 5.188 px gap. Figma should bind it.';
const VALUE_MARGIN = 'React separates the header with a layout/control-gap bottom margin; the library\'s Margin frame leaves its padding unbound. Figma should bind it.';
const OUTPUT_COLOUR = 'React paints the value with the progress value colour, which resolves to content/label-muted; the library binds color/neutral-70. React should use the library\'s token, or Figma rebind.';
const valuePins = (family, set) => {
  const header = `Margin / muxui-${family}__header > muxui-${family}__header`;
  return [
    { family, set, field: 'layout.gap', library: 5.188, generator: 4, reason: VALUE_GAP, issue: 627 },
    { family, set, field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
    { family, set, field: 'bindings', library: null, generator: { itemSpacing: 'Size/layout/tight-gap' }, reason: VALUE_GAP, issue: 627 },
    { family, set, field: `bindings:Margin / muxui-${family}__header`, library: null, generator: { paddingBottom: 'Size/layout/control-gap' }, reason: VALUE_MARGIN, issue: 627 },
    { family, set, field: `bindings:${header} > muxui-value-label > text[0]`, library: { fills: ['Colour/component/meter/label-foreground'], textStyle: 'Label/M' }, generator: { fills: ['Colour/component/meter/label-foreground'], textStyle: 'Label/S' }, reason: VALUE_LABEL_S, issue: 627 },
    { family, set, field: `bindings:${header} > muxui-value-output > text[0]`, library: { fills: ['Colour/color/neutral-70'], textStyle: 'Text/S' }, generator: { fills: ['Colour/content/label-muted'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/body-weight' }, reason: `${OUTPUT_COLOUR} ${noStyle('semantic.typography.small-size', 'Text/S')}`, issue: 627 },
  ];
};
const MARKDOWN_HEIGHT = 'The library fixes the root at 560 by 430; the record\'s sample document renders 306 px tall, and the root takes that height.';
const MARKDOWN_PADDING = 'React pads this block with layout tokens; the library leaves its padding unbound. Figma should bind it.';
const MARKDOWN_MARKER = 'The library draws each list marker as an ellipse; React\'s marker is the list item\'s ::marker, which the generator does not draw (a record has no ellipse part).';
const MARKDOWN_STRONG = 'React leaves the strong text\'s weight to the browser\'s bold, which no token names, so no text style matches; the library uses Strong/M.';
const SPARSE = 'The library draws a subset of the combinations React allows; the record draws every combination React allows, since the snapshot does not say which ones the library keeps.';
const HUGS = 'The library draws this root without auto layout at a size fixed by hand; React sizes it to its content, so the record gives the root auto layout and hugs it, which gives the frame a size.';
const hugPins = (family, set, direction, sizing) => [
  { family, set, field: 'layout.direction', library: 'NONE', generator: direction, reason: HUGS, issue: 627 },
  { family, set, field: 'layout.gap', library: null, generator: 0, reason: HUGS, issue: 627 },
  { family, set, field: 'layout.padding', library: null, generator: [0, 0, 0, 0], reason: HUGS, issue: 627 },
  { family, set, field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: sizing, reason: HUGS, issue: 627 },
];
const INDICATOR_GAP = 'React spaces the indicator from the label by twice the control gap, 8 px, so the 4 px focus ring stays clear of the label (#630). Figma has no calc(), so the generator draws the 8 px unbound; the library still binds layout/control-gap, 4 px. Figma should take the 8 px gap.';
const SAMPLE_WIDTH = 'The root hugs its sample text, which differs from the library\'s; the width follows whatever text a designer types.';
const noStyle = (token, style) => `React sets this text with ${token}, which no text style binds, so the generator binds the font variables; the library uses the ${style} style. A React token change to the text style\'s tokens would remove this.`;
const UNBOUND_HEIGHT = 'React sizes the square control with the same token on both axes; the library binds only the width and min height. Figma should bind the height.';
const GRID = 'The library is not yet synced to the 4 px grid (#625).';
// FileTrigger renders a Button, so its root carries the Button's control elevation too.
const EDGE_SHADOW_LAYER = 'The library draws the control elevation\'s edge as a rectangle layer with a literal stroke; React paints it as the root\'s box shadow, which the generator draws as an effect, not a layer.';
const TIE_FOCUS_OUTLINE = 'React paints this border content/strong in light mode and neutral-80 through a dark-scope rule; component/switch/label and component/tabs/panel-foreground carry that pair in every mode, and the library binds color/neutral-22 on this layer, which is neither, so no rule picks one. The compile binds component/switch/label, the first by key, which draws every mode as React does.';
const MODE_SWAP = 'React paints this with one token in light mode and another through a dark-scope rule; no library variable holds both values, so the compile binds the light token in every mode. One React token per mode, or a library variable with both values, would clear it.';
const BUTTON_SAMPLE_ICONS = 'The fixture renders a sample icon on each side of the label so the content slots measure; Figma hides both slots by default, so the library\'s button is narrower. The width also follows the sample text.';
const LABEL_S = 'React sets sm and md Button and ToggleButton labels in Label/S; the library still uses Label/M until the next Figma sync.';
const BUTTON_SLOT_GAP = 'The library\'s content slot binds the control gap as its own item spacing, which shows only with more than one item in it; React has no wrapper around an icon, so the slot measures the icon and has no gap.';
const CHOICE_TEXT_S = 'React sets a Checkbox, radio or Switch label in the field text, Text/S where the pointer is fine and the window wider than a phone; the library still draws Text/M. The next Figma sync takes it.';
const SWITCH_TEXT_S = 'React sets a Switch label at the field text size, Text/S where the pointer is fine and the window wider than a phone, in the label weight; no text style binds that pair, so the generator binds the font variables. The library still draws Label/M. The next Figma sync takes it.';
const VALUE_LABEL_S = 'React sets the ProgressBar and Meter label in Label/S, on a 20 px line; the library still uses Label/M until the next Figma sync.';
const OUTLINE_KIND = 'React leads: the outline variant is new, and the library has no outline Kind until the sync job draws it.';

export default Object.freeze([
  { family: 'button', set: 'Button', field: 'variantCount', library: 273, generator: 312, reason: OUTLINE_KIND, issue: 627 },
  { family: 'button', set: 'Button', field: 'variantProperty:Kind', library: ['primary', 'neutral', 'ghost', 'danger', 'danger-neutral', 'danger-ghost', 'inverse'], generator: ['primary', 'neutral', 'outline', 'ghost', 'danger', 'danger-neutral', 'danger-ghost', 'inverse'], reason: OUTLINE_KIND, issue: 627 },
  { family: 'icon-button', set: 'IconButton', field: 'variantCount', library: 210, generator: 240, reason: OUTLINE_KIND, issue: 627 },
  { family: 'icon-button', set: 'IconButton', field: 'variantProperty:Kind', library: ['primary', 'neutral', 'ghost', 'danger', 'danger-neutral', 'danger-ghost', 'inverse'], generator: ['primary', 'neutral', 'outline', 'ghost', 'danger', 'danger-neutral', 'danger-ghost', 'inverse'], reason: OUTLINE_KIND, issue: 627 },
  { family: 'icon-button', set: 'IconButton', field: 'instances', library: [{ path: ['muxui-button__label', 'muxui-icon-button__icon', 'svg'], of: 'foundations/Icon / svg@24' }], generator: [], reason: FOUNDATIONS, issue: 627 },
  { family: 'icon-button', set: 'IconButton', field: 'propertyReferences', library: [{ path: ['muxui-button__label', 'muxui-icon-button__icon', 'svg'], node: 'INSTANCE', references: { mainComponent: 'Icon' } }], generator: [], reason: FOUNDATIONS, issue: 627 },
  { family: 'icon-button', set: 'IconButton', field: 'componentProperty:Icon', library: { name: 'Icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / svg@24' }, generator: null, reason: FOUNDATIONS, issue: 627 },
  {
    family: 'icon-button', set: 'IconButton', field: 'bindings',
    library: { bottomLeftRadius: 'Size/component/button/radius', bottomRightRadius: 'Size/component/button/radius', itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/component/button/min-height', topLeftRadius: 'Size/component/button/radius', topRightRadius: 'Size/component/button/radius', width: 'Size/component/button/min-height' },
    generator: { bottomLeftRadius: 'Size/component/button/radius', bottomRightRadius: 'Size/component/button/radius', height: 'Size/component/button/min-height', itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/component/button/min-height', topLeftRadius: 'Size/component/button/radius', topRightRadius: 'Size/component/button/radius', width: 'Size/component/button/min-height' },
    reason: UNBOUND_HEIGHT, issue: 627,
  },
  { family: 'icon-button', set: 'IconButton', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },

  { family: 'badge', set: 'Badge', field: 'instances', library: [{ path: ['muxui-badge__icon', 'svg'], of: 'foundations/Icon / svg@24 [2]' }], generator: [], reason: FOUNDATIONS, issue: 627 },
  {
    family: 'badge', set: 'Badge', field: 'propertyReferences',
    library: [{ path: ['muxui-badge__icon', 'svg'], node: 'INSTANCE', references: { mainComponent: 'Icon' } }, { path: ['muxui-badge__icon'], node: 'FRAME', references: { visible: 'Show icon' } }, { path: ['muxui-badge__text', 'text[0]'], node: 'TEXT', references: { characters: 'Label' } }],
    generator: [{ path: ['muxui-badge__icon'], node: 'FRAME', references: { visible: 'Show icon' } }, { path: ['muxui-badge__text', 'text[0]'], node: 'TEXT', references: { characters: 'Label' } }],
    reason: FOUNDATIONS, issue: 627,
  },
  { family: 'badge', set: 'Badge', field: 'componentProperty:Icon', library: { name: 'Icon', type: 'INSTANCE_SWAP', default: 'foundations/Icon / svg@24 [2]' }, generator: null, reason: FOUNDATIONS, issue: 627 },
  { family: 'badge', set: 'Badge', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'badge', set: 'Badge', field: 'layout.width', library: 89, generator: 61, reason: SAMPLE_WIDTH, issue: 627 },
  {
    family: 'badge', set: 'Badge', field: 'bindings',
    library: { bottomLeftRadius: 'Size/shape/radius-xs', bottomRightRadius: 'Size/shape/radius-xs', fills: ['Colour/component/taggroup/tag-background'], itemSpacing: 'Size/layout/dense-gap', paddingLeft: 'Size/layout/inset-tight', paddingRight: 'Size/layout/inset-tight', strokes: ['#000000'], topLeftRadius: 'Size/shape/radius-xs', topRightRadius: 'Size/shape/radius-xs' },
    generator: { bottomLeftRadius: 'Size/shape/radius-xs', bottomRightRadius: 'Size/shape/radius-xs', fills: ['Colour/component/taggroup/tag-background'], itemSpacing: 'Size/layout/dense-gap', paddingLeft: 'Size/layout/inset-tight', paddingRight: 'Size/layout/inset-tight', topLeftRadius: 'Size/shape/radius-xs', topRightRadius: 'Size/shape/radius-xs' },
    reason: 'React\'s 1px transparent border keeps the box size and shows only in forced colours; the library draws it as a fully transparent literal black stroke, the generator draws no stroke. Figma should drop the stroke.', issue: 627,
  },
  { family: 'badge', set: 'Badge', field: 'bindings:muxui-badge__text > text[0]', library: { fills: ['Colour/component/taggroup/tag-foreground'], textStyle: 'Strong/XS' }, generator: { fills: ['Colour/component/taggroup/tag-foreground'], fontSize: 'Typography/typography/badge-size', fontWeight: 'Typography/typography/strong-font-weight' }, reason: noStyle('semantic.typography.badge-size', 'Strong/XS'), issue: 627 },
  { family: 'badge', set: 'Badge', field: 'layout.padding', library: [0, 5.2, 0, 5.2], generator: [0, 4, 0, 4], reason: GRID, issue: 627 },
  { family: 'badge', set: 'Badge', field: 'layout.height', library: 16, generator: 18, reason: GRID, issue: 627 },
  {
    family: 'avatar', set: 'Avatar', field: 'bindings',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/component/avatar/fallback-background'], height: 'Size/control/size-md', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-md' },
    generator: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', height: 'Size/control/size-md', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-md' },
    reason: 'React paints the disc as the current text colour at 5% (color-mix), which no token names, so the generator binds no fill; the library binds component/avatar/fallback-background. React should paint the disc with that token.', issue: 627,
  },
  { family: 'link', set: 'Link', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'link', set: 'Link', field: 'layout.width', library: 63, generator: 31, reason: SAMPLE_WIDTH, issue: 627 },
  { family: 'link', set: 'Link', field: 'bindings:text[0]', library: { fills: ['Colour/content/link'], textStyle: 'Text/M/Underline' }, generator: { fills: ['Colour/content/link'], textStyle: 'Text/M' }, reason: 'React underlines the link with text-decoration, which no token names; the token export builds text styles from typography roles and sizes only, so it has no Text/M/Underline (one of the library text styles with no token source), and the generator measures no text decoration to choose one. A decoration in the token source, carried into the export\'s text styles and the text compile, would remove this.', issue: 627 },
  { family: 'link', set: 'Link', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'layout.width', library: 52, generator: 78, reason: SAMPLE_WIDTH, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'bindings:text[0]', library: { fills: ['Colour/content/label-muted'], textStyle: 'Label/M' }, generator: { fills: ['Colour/content/label-muted'], textStyle: 'Label/S' }, reason: LABEL_S, issue: 627 },
  {
    family: 'toggle-button', set: 'ToggleButton', field: 'bindings',
    library: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/control/size-md', paddingLeft: 'Size/layout/inset-medium', paddingRight: 'Size/layout/inset-medium', topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' },
    generator: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', itemSpacing: 'Size/layout/control-gap', paddingLeft: 'Size/layout/inset-medium', paddingRight: 'Size/layout/inset-medium', topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' },
    reason: 'React\'s minimum height is calc(control/size-md + the group divider), which the generator cannot bind to one variable; the library binds control/size-md.', issue: 627,
  },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-top-color', variant: 'variant=default,size=md,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.label-muted', 'light+compact': 'semantic.content.label-muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-right-color', variant: 'variant=default,size=md,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.label-muted', 'light+compact': 'semantic.content.label-muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-bottom-color', variant: 'variant=default,size=md,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.label-muted', 'light+compact': 'semantic.content.label-muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-left-color', variant: 'variant=default,size=md,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.label-muted', 'light+compact': 'semantic.content.label-muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-top-color', variant: 'variant=default,size=md,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.default', 'light+compact': 'semantic.content.default', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-right-color', variant: 'variant=default,size=md,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.default', 'light+compact': 'semantic.content.default', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-bottom-color', variant: 'variant=default,size=md,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.default', 'light+compact': 'semantic.content.default', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-left-color', variant: 'variant=default,size=md,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.default', 'light+compact': 'semantic.content.default', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-top-color', variant: 'variant=default,size=md,selected=true,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.color.neutral-80-fg', 'light+compact': 'semantic.color.neutral-80-fg', 'dark+comfortable': 'semantic.color.neutral-80', 'dark+compact': 'semantic.color.neutral-80' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-right-color', variant: 'variant=default,size=md,selected=true,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.color.neutral-80-fg', 'light+compact': 'semantic.color.neutral-80-fg', 'dark+comfortable': 'semantic.color.neutral-80', 'dark+compact': 'semantic.color.neutral-80' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-bottom-color', variant: 'variant=default,size=md,selected=true,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.color.neutral-80-fg', 'light+compact': 'semantic.color.neutral-80-fg', 'dark+comfortable': 'semantic.color.neutral-80', 'dark+compact': 'semantic.color.neutral-80' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-left-color', variant: 'variant=default,size=md,selected=true,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.color.neutral-80-fg', 'light+compact': 'semantic.color.neutral-80-fg', 'dark+comfortable': 'semantic.color.neutral-80', 'dark+compact': 'semantic.color.neutral-80' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-top-color', variant: 'variant=quiet,size=lg,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.muted', 'light+compact': 'semantic.content.muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-right-color', variant: 'variant=quiet,size=lg,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.muted', 'light+compact': 'semantic.content.muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-bottom-color', variant: 'variant=quiet,size=lg,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.muted', 'light+compact': 'semantic.content.muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-left-color', variant: 'variant=quiet,size=lg,selected=false,state=disabled', library: null, generator: { 'light+comfortable': 'semantic.content.muted', 'light+compact': 'semantic.content.muted', 'dark+comfortable': 'semantic.color.neutral-22', 'dark+compact': 'semantic.color.neutral-22' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-top-color', variant: 'variant=quiet,size=lg,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.strong', 'light+compact': 'semantic.content.strong', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-right-color', variant: 'variant=quiet,size=lg,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.strong', 'light+compact': 'semantic.content.strong', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-bottom-color', variant: 'variant=quiet,size=lg,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.strong', 'light+compact': 'semantic.content.strong', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'modeConsistency:focus-outline.border-left-color', variant: 'variant=quiet,size=lg,selected=false,state=pressed', library: null, generator: { 'light+comfortable': 'semantic.content.strong', 'light+compact': 'semantic.content.strong', 'dark+comfortable': 'semantic.color.neutral-28', 'dark+compact': 'semantic.color.neutral-28' }, reason: MODE_SWAP, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'toggle-button', set: 'ToggleButton', field: 'layout.padding', library: [0, 14, 0, 14], generator: [0, 16, 0, 16], reason: GRID, issue: 627 },
  { family: 'checkbox-field', set: 'CheckboxField', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'checkbox-field', set: 'CheckboxField', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'checkbox-field', set: 'CheckboxField', field: 'layout.height', library: 61, generator: 60, reason: GRID, issue: 627 },
  { family: 'radio-field', set: 'RadioField', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_SIZE, issue: 627 },
  {
    family: 'radio-field', set: 'RadioField', field: 'bindings:muxui-radio-field__button > muxui-radio-field__indicator',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-10'], strokes: ['Colour/color/neutral-40'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' },
    generator: { fills: ['Colour/color/neutral-10'], strokes: ['Colour/color/neutral-40'] },
    reason: PILL, issue: 627,
  },
  { family: 'radio-field', set: 'RadioField', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'radio-field', set: 'RadioField', field: 'layout.height', library: 61, generator: 60, reason: GRID, issue: 627 },
  {
    family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > ::before',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-20'], strokes: ['Colour/color/neutral-30'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-lg' },
    generator: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-20'], strokes: ['Colour/color/neutral-30'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' },
    reason: SWITCH_THUMB, issue: 627,
  },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > ::before > muxui-switch__indicator', library: null, generator: { fills: ['Colour/surface/emphasis'] }, reason: SWITCH_THUMB, issue: 627 },
  {
    family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > muxui-switch__indicator',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/surface/emphasis'], height: 'Primitives/dimension/space-xs', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Primitives/dimension/space-xs' },
    generator: null, reason: SWITCH_THUMB, issue: 627,
  },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch-field__description > text[0]', library: { fills: ['Colour/content/default'], textStyle: 'Text/S' }, generator: { fills: ['Colour/content/default'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/body-weight' }, reason: noStyle('semantic.typography.small-size', 'Text/S'), issue: 627 },
  { family: 'text', set: 'Text', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_SIZE, issue: 627 },
  { family: 'text', set: 'Text', field: 'layout.height', library: 24, generator: 20, reason: 'React\'s text is an inline span that measures 20 px tall in the default variant; the library fixes the root at 24 px.', issue: 627 },
  { family: 'image', set: 'Image', field: 'bindings:Image content', library: { fills: [null] }, generator: null, reason: 'The library fills Image content with a sample picture; the picture is the designer\'s, so the generator draws the layer without a fill.', issue: 627 },
  { family: 'separator', set: 'Separator', field: 'bindings', library: { fills: ['Colour/color/neutral-20'], height: 'Size/layout/micro-gap' }, generator: { fills: ['Colour/color/neutral-20'] }, reason: 'React draws the line 1px thick with a literal; the library binds layout/micro-gap, whose value is 1px. React should use the token.', issue: 627 },
  {
    family: 'tooltip', set: 'Tooltip', field: 'bindings:muxui-tooltip__scope', library: null,
    generator: { paddingBottom: 'Size/layout/inset-tight', paddingLeft: 'Size/layout/inset-tiny', paddingRight: 'Size/layout/inset-tiny', paddingTop: 'Size/layout/inset-tight' },
    reason: 'React pads the tooltip, which the record draws on its content frame since the root has no auto layout; the library binds no padding there. Figma should bind it.', issue: 627,
  },
  { family: 'tooltip', set: 'Tooltip', field: 'bindings:muxui-tooltip__scope > text[0]', library: { fills: ['Colour/content/on-solid'], textStyle: 'Label/XS' }, generator: { fills: ['Colour/content/on-solid'], fontSize: 'Typography/typography/tiny-size', fontWeight: 'Typography/typography/control-weight' }, reason: noStyle('semantic.typography.tiny-size', 'Label/XS'), issue: 627 },
  { family: 'tooltip', set: 'Tooltip', field: 'layout.height', library: 26, generator: 24, reason: GRID, issue: 627 },
  ...valuePins('progress-bar', 'ProgressBar'),
  ...valuePins('meter', 'Meter'),
  { family: 'progress-circle', set: 'ProgressCircle', field: 'instances', library: [{ path: ['muxui-progress-circle__track'], of: 'foundations/Icon / muxui-progress-circle__track@48 [5]' }], generator: [], reason: FOUNDATIONS, issue: 627 },
  { family: 'progress-circle', set: 'ProgressCircle', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'progress-circle', set: 'ProgressCircle', field: 'bindings:muxui-progress-circle__label > text[0]', library: { fills: ['Colour/color/neutral-80'], textStyle: 'Label/S' }, generator: { fills: ['Colour/color/neutral-80'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/control-weight' }, reason: noStyle('semantic.typography.small-size and control-weight', 'Label/S'), issue: 627 },
  { family: 'progress-circle', set: 'ProgressCircle', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'progress-circle', set: 'ProgressCircle', field: 'layout.height', library: 78, generator: 76, reason: GRID, issue: 627 },
  { family: 'skeleton', set: 'Skeleton', field: 'layout.height', library: 320, generator: 122, reason: 'The library draws the composition in a 384 by 320 frame; React\'s group is the caller\'s layout box and is as tall as its shapes.', issue: 627 },
  { family: 'group', set: 'Group', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'group', set: 'Group', field: 'layout.gap', library: 9.9, generator: 12, reason: GRID, issue: 627 },
  { family: 'form', set: 'Form', field: 'layout.height', library: 128, generator: 131, reason: 'The library\'s stack is 3 px shorter than the rendered form at this width; where Figma loses the height (likely text-style line heights, as for Input) needs checking in the library.', issue: 627 },
  {
    family: 'form', set: 'Form', field: 'bindings:Field > muxui-field-input',
    library: { bottomLeftRadius: 'Size/shape/option-radius', bottomRightRadius: 'Size/shape/option-radius', fills: ['Colour/field/background'], minHeight: 'Size/control/size-md', topLeftRadius: 'Size/shape/option-radius', topRightRadius: 'Size/shape/option-radius' },
    generator: { bottomLeftRadius: 'Size/shape/option-radius', bottomRightRadius: 'Size/shape/option-radius', fills: ['Colour/field/background'], minHeight: 'Size/control/size-md', paddingLeft: 'Size/layout/inset-small', paddingRight: 'Size/layout/inset-small', topLeftRadius: 'Size/shape/option-radius', topRightRadius: 'Size/shape/option-radius' },
    reason: 'React pads the input with the field inset token (layout/inset-small); the library\'s horizontal padding is unbound. Figma should bind it.', issue: 627,
  },
  { family: 'form', set: 'Form', field: 'bindings:Field > muxui-field-label > text[0]', library: { fills: ['Colour/component/textfield/label'], textStyle: 'Label/S' }, generator: { fills: ['Colour/component/textfield/label'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/control-weight' }, reason: noStyle('semantic.typography.small-size and control-weight', 'Label/S'), issue: 627 },
  { family: 'form', set: 'Form', field: 'layout.gap', library: 19.8, generator: 20, reason: GRID, issue: 627 },
  { family: 'file-trigger', set: 'FileTrigger', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'file-trigger', set: 'FileTrigger', field: 'layout.width', library: 123, generator: 119, reason: SAMPLE_WIDTH, issue: 627 },
  { family: 'file-trigger', set: 'FileTrigger', field: 'bindings:Trigger content > text[0]', library: { fills: ['Colour/component/button/foreground'], textStyle: 'Label/M' }, generator: { fills: ['Colour/component/button/foreground'], textStyle: 'Label/S' }, reason: LABEL_S, issue: 627 },
  {
    family: 'file-trigger', set: 'FileTrigger', field: 'bindings:CSS shadow 0 · inside',
    library: { bottomLeftRadius: 'Size/component/button/radius', bottomRightRadius: 'Size/component/button/radius', strokes: ['#0a0d12'], topLeftRadius: 'Size/component/button/radius', topRightRadius: 'Size/component/button/radius' },
    generator: null,
    reason: EDGE_SHADOW_LAYER, issue: 627,
  },
  { family: 'file-trigger', set: 'FileTrigger', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'file-trigger', set: 'FileTrigger', field: 'layout.padding', library: [0, 14, 0, 14], generator: [0, 16, 0, 16], reason: GRID, issue: 627 },
  { family: 'drop-zone', set: 'DropZone', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'drop-zone', set: 'DropZone', field: 'modeConsistency:root.background-color', variant: 'state=drop-target', library: null, generator: { 'light+comfortable': 'component.dropzone.drop-target-background', 'light+compact': 'component.dropzone.drop-target-background', 'dark+comfortable': 'semantic.surface.canvas', 'dark+compact': 'semantic.surface.canvas' }, reason: MODE_SWAP, issue: 627 },
  { family: 'drop-zone', set: 'DropZone', field: 'layout.padding', library: [19.8, 19.8, 19.8, 19.8], generator: [20, 20, 20, 20], reason: GRID, issue: 627 },
  { family: 'breadcrumbs', set: 'Breadcrumbs', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  ...['::after', '::after [2]'].map((separator) => ({
    family: 'breadcrumbs', set: 'Breadcrumbs', field: `bindings:Items > muxui-breadcrumbs__item > ${separator}`, library: null,
    generator: { paddingLeft: 'Size/layout/control-gap', paddingRight: 'Size/layout/control-gap' },
    reason: 'React spaces the "/" separator with a layout/control-gap inline margin, which the record draws as the separator frame\'s padding; the library leaves it unbound. Figma should bind it.', issue: 627,
  })),
  { family: "breadcrumbs", set: "Breadcrumbs", field: "bindings:Items > muxui-breadcrumbs__item > muxui-breadcrumbs__current > text[0]", library: {"fills": ["Colour/content/default"], "textStyle": "Strong/M"}, generator: {"fills": ["Colour/content/default"], "fontSize": "Typography/typography/text-m-font-size", "fontWeight": "Typography/typography/strong-font-weight"}, reason: noStyle('semantic.typography.text-m-font-size (inherited from the list) with the strong weight', 'Strong/M'), issue: 627 },
  { family: 'disclosure', set: 'Disclosure', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  {
    family: 'disclosure', set: 'Disclosure', field: 'bindings:muxui-disclosure__trigger',
    library: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', fills: ['Colour/action/neutral-background'], itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/control/size-md', paddingBottom: 'Size/layout/navigation-inset-inline', paddingLeft: 'Size/control/padding-inline', paddingRight: 'Size/control/padding-inline', paddingTop: 'Size/layout/navigation-inset-inline', topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' },
    generator: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', fills: ['Colour/action/neutral-background'], itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/control/size-md', paddingLeft: 'Size/control/padding-inline', paddingRight: 'Size/control/padding-inline', topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' },
    reason: 'React\'s block padding is a calc() that centres one line in the minimum height, which the generator draws by centring; the library binds layout/navigation-inset-inline.', issue: 627,
  },
  { family: 'markdown', set: 'Markdown', field: 'layout.height', library: 430, generator: 306, reason: MARKDOWN_HEIGHT, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__blockquote', library: { fills: ['Colour/color/neutral-10'], strokes: ['Colour/color/color-40'] }, generator: { fills: ['Colour/color/neutral-10'], paddingBottom: 'Size/layout/inset-medium', paddingLeft: 'Size/layout/inset-large', paddingRight: 'Size/layout/inset-large', paddingTop: 'Size/layout/inset-medium', strokes: ['Colour/color/color-40'] }, reason: MARKDOWN_PADDING, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__code-block', library: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', fills: ['Colour/color/neutral-10'], strokes: ['Colour/color/neutral-20'], topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' }, generator: { bottomLeftRadius: 'Size/control/radius', bottomRightRadius: 'Size/control/radius', fills: ['Colour/color/neutral-10'], paddingBottom: 'Size/layout/inset-medium', paddingLeft: 'Size/layout/inset-medium', paddingRight: 'Size/layout/inset-medium', paddingTop: 'Size/layout/inset-medium', strokes: ['Colour/color/neutral-20'], topLeftRadius: 'Size/control/radius', topRightRadius: 'Size/control/radius' }, reason: MARKDOWN_PADDING, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__code-block > muxui-markdown__code-block-content > text[0]', library: { fills: ['Colour/color/neutral-90'], textStyle: 'Mono/S' }, generator: { fills: ['Colour/color/neutral-90'], fontSize: 'Typography/typography/mono-s-font-size', fontWeight: 'Typography/typography/text-font-weight' }, reason: noStyle('semantic.typography.mono-s-font-size with text-font-weight', 'Mono/S'), issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__list', library: null, generator: { paddingLeft: 'Size/layout/content-indent' }, reason: MARKDOWN_PADDING, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__list > muxui-markdown__list-item > List marker / source disc', library: { fills: ['Colour/color/neutral-90'] }, generator: null, reason: MARKDOWN_MARKER, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__list > muxui-markdown__list-item > List marker / source disc [2]', library: { fills: ['Colour/color/neutral-90'] }, generator: null, reason: MARKDOWN_MARKER, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__paragraph > muxui-markdown__code', library: { bottomLeftRadius: 'Size/shape/indicator-radius', bottomRightRadius: 'Size/shape/indicator-radius', fills: ['Colour/color/neutral-12'], topLeftRadius: 'Size/shape/indicator-radius', topRightRadius: 'Size/shape/indicator-radius' }, generator: { bottomLeftRadius: 'Size/shape/indicator-radius', bottomRightRadius: 'Size/shape/indicator-radius', fills: ['Colour/color/neutral-12'], paddingBottom: 'Size/layout/inset-tight', paddingLeft: 'Size/layout/inset-tiny', paddingRight: 'Size/layout/inset-tiny', paddingTop: 'Size/layout/inset-tight', topLeftRadius: 'Size/shape/indicator-radius', topRightRadius: 'Size/shape/indicator-radius' }, reason: MARKDOWN_PADDING, issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__paragraph > muxui-markdown__code > text[0]', library: { fills: ['Colour/color/neutral-90'], textStyle: 'Mono/S' }, generator: { fills: ['Colour/color/neutral-90'], fontSize: 'Typography/typography/mono-s-font-size', fontWeight: 'Typography/typography/text-font-weight' }, reason: noStyle('semantic.typography.mono-s-font-size with text-font-weight', 'Mono/S'), issue: 627 },
  { family: 'markdown', set: 'Markdown', field: 'bindings:Document content > muxui-markdown__paragraph > muxui-markdown__strong > text[0]', library: { fills: ['Colour/color/neutral-90'], textStyle: 'Strong/M' }, generator: { fills: ['Colour/color/neutral-90'], fontSize: 'Typography/typography/text-m-font-size' }, reason: MARKDOWN_STRONG, issue: 627 },
  { family: 'text', set: 'Text', field: 'variantCount', library: 52, generator: 100, reason: SPARSE, issue: 627 },
  { family: 'image', set: 'Image', field: 'variantCount', library: 21, generator: 40, reason: SPARSE, issue: 627 },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch', library: { itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/control/size-md' }, generator: { itemSpacing: 'Size/layout/inset-tiny', minHeight: 'Size/control/size-md' }, reason: 'React reserves the track in the start padding and spaces the label from it by layout/inset-tiny; the record draws the track as a child with that spacing, as the Switch record does. The library binds layout/control-gap, the CSS gap, which separates nothing in React.', issue: 627 },
  { family: 'switch-field', set: 'SwitchField', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'switch-field', set: 'SwitchField', field: 'layout.height', library: 61, generator: 60, reason: GRID, issue: 627 },
  ...hugPins('skeleton', 'Skeleton', 'VERTICAL', ['HUG', 'HUG']),
  ...hugPins('tooltip', 'Tooltip', 'HORIZONTAL', ['HUG', 'HUG']),
  ...hugPins('markdown', 'Markdown', 'VERTICAL', ['FIXED', 'HUG']),

  { family: 'button', set: 'Button', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'button', set: 'Button', field: 'layout.padding', library: [0, 14, 0, 14], generator: [0, 16, 0, 16], reason: GRID, issue: 627 },
  { family: 'button', set: 'Button', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'button', set: 'Button', field: 'layout.width', library: 66, generator: 124, reason: BUTTON_SAMPLE_ICONS, issue: 627 },
  { family: 'button', set: 'Button', field: 'bindings:muxui-button__label > text[0]', library: { fills: ['Colour/component/button/foreground'], textStyle: 'Label/M' }, generator: { fills: ['Colour/component/button/foreground'], textStyle: 'Label/S' }, reason: LABEL_S, issue: 627 },
  {
    family: 'button', set: 'Button', field: 'bindings:CSS shadow 0 · inside',
    library: { bottomLeftRadius: 'Size/component/button/radius', bottomRightRadius: 'Size/component/button/radius', strokes: ['#0a0d12'], topLeftRadius: 'Size/component/button/radius', topRightRadius: 'Size/component/button/radius' },
    generator: null,
    reason: EDGE_SHADOW_LAYER, issue: 627,
  },
  { family: 'button', set: 'Button', field: 'bindings:Leading content', library: { itemSpacing: 'Size/layout/control-gap' }, generator: null, reason: BUTTON_SLOT_GAP, issue: 627 },
  { family: 'button', set: 'Button', field: 'bindings:Trailing content', library: { itemSpacing: 'Size/layout/control-gap' }, generator: null, reason: BUTTON_SLOT_GAP, issue: 627 },
  { family: 'checkbox', set: 'Checkbox', field: 'layout.gap', library: 9.9, generator: 12, reason: GRID, issue: 627 },
  { family: 'checkbox', set: 'Checkbox', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: FIXED_HEIGHT, issue: 627 },
  { family: 'switch', set: 'Switch', field: 'layout.gap', library: 5.2, generator: 4, reason: GRID, issue: 627 },
  { family: 'switch', set: 'Switch', field: 'layout.height', library: 61, generator: 60, reason: GRID, issue: 627 },
  {
    family: 'switch', set: 'Switch', field: 'bindings:muxui-switch',
    library: { itemSpacing: 'Size/layout/control-gap', minHeight: 'Size/control/size-md' },
    generator: { itemSpacing: 'Size/layout/inset-tiny', minHeight: 'Size/control/size-md' },
    reason: 'React reserves the track in the start padding and spaces the label from it by layout/inset-tiny; the record draws the track as a child with that spacing. The library binds layout/control-gap, the CSS gap, which separates nothing in React.', issue: 627,
  },
  {
    family: 'switch', set: 'Switch', field: 'bindings:muxui-switch > ::before',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-20'], strokes: ['Colour/color/neutral-30'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Size/control/size-lg' },
    generator: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/color/neutral-20'], strokes: ['Colour/color/neutral-30'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' },
    reason: SWITCH_THUMB, issue: 627,
  },
  { family: 'switch', set: 'Switch', field: 'bindings:muxui-switch > ::before > muxui-switch__indicator', library: null, generator: { fills: ['Colour/surface/emphasis'] }, reason: SWITCH_THUMB, issue: 627 },
  {
    family: 'switch', set: 'Switch', field: 'bindings:muxui-switch > muxui-switch__indicator',
    library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/surface/emphasis'], height: 'Primitives/dimension/space-xs', topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius', width: 'Primitives/dimension/space-xs' },
    generator: null, reason: SWITCH_THUMB, issue: 627,
  },
  { family: 'switch', set: 'Switch', field: 'bindings:muxui-field-description > text[0]', library: { fills: ['Colour/content/default'], textStyle: 'Text/S' }, generator: { fills: ['Colour/content/default'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/body-weight' }, reason: noStyle('semantic.typography.small-size', 'Text/S'), issue: 627 },
  { family: 'meter', set: 'Meter', field: 'layout.height', library: 42, generator: 36, reason: `${GRID} ${VALUE_LABEL_S}`, issue: 627 },
  { family: 'progress-bar', set: 'ProgressBar', field: 'layout.height', library: 42, generator: 36, reason: `${GRID} ${VALUE_LABEL_S}`, issue: 627 },
  { family: "toggle-button", set: "ToggleButton", field: "modeConsistency:focus-outline.border-top-color", variant: "variant=quiet,size=sm,selected=true,state=idle", library: null, generator: {"light+comfortable": "semantic.content.strong", "light+compact": "semantic.content.strong", "dark+comfortable": "semantic.color.neutral-80", "dark+compact": "semantic.color.neutral-80"}, reason: TIE_FOCUS_OUTLINE, issue: 627 },
  { family: "toggle-button", set: "ToggleButton", field: "modeConsistency:focus-outline.border-right-color", variant: "variant=quiet,size=sm,selected=true,state=idle", library: null, generator: {"light+comfortable": "semantic.content.strong", "light+compact": "semantic.content.strong", "dark+comfortable": "semantic.color.neutral-80", "dark+compact": "semantic.color.neutral-80"}, reason: TIE_FOCUS_OUTLINE, issue: 627 },
  { family: "toggle-button", set: "ToggleButton", field: "modeConsistency:focus-outline.border-bottom-color", variant: "variant=quiet,size=sm,selected=true,state=idle", library: null, generator: {"light+comfortable": "semantic.content.strong", "light+compact": "semantic.content.strong", "dark+comfortable": "semantic.color.neutral-80", "dark+compact": "semantic.color.neutral-80"}, reason: TIE_FOCUS_OUTLINE, issue: 627 },
  { family: "toggle-button", set: "ToggleButton", field: "modeConsistency:focus-outline.border-left-color", variant: "variant=quiet,size=sm,selected=true,state=idle", library: null, generator: {"light+comfortable": "semantic.content.strong", "light+compact": "semantic.content.strong", "dark+comfortable": "semantic.color.neutral-80", "dark+compact": "semantic.color.neutral-80"}, reason: TIE_FOCUS_OUTLINE, issue: 627 },
  { family: "checkbox", set: "Checkbox", field: "layout.width", library: 179, generator: 68, reason: SAMPLE_WIDTH, issue: 627 },
  { family: "checkbox-field", set: "CheckboxField", field: "bindings:muxui-checkbox-field__button", library: {"itemSpacing": "Size/layout/control-gap", "minHeight": "Size/control/size-md"}, generator: {"minHeight": "Size/control/size-md"}, reason: INDICATOR_GAP, issue: 627 },
  { family: "radio-field", set: "RadioField", field: "bindings:muxui-radio-field__button", library: {"itemSpacing": "Size/layout/control-gap", "minHeight": "Size/control/size-md"}, generator: {"minHeight": "Size/control/size-md"}, reason: INDICATOR_GAP, issue: 627 },
  { family: 'checkbox', set: 'Checkbox', field: 'bindings:muxui-checkbox__label > text[0]', library: { fills: ['Colour/color/neutral-90'], textStyle: 'Text/M' }, generator: { fills: ['Colour/color/neutral-90'], textStyle: 'Text/S' }, reason: CHOICE_TEXT_S, issue: 627 },
  { family: 'checkbox-field', set: 'CheckboxField', field: 'bindings:muxui-checkbox-field__button > text[0]', library: { fills: ['Colour/typography/text-color'], textStyle: 'Text/M' }, generator: { fills: ['Colour/typography/text-color'], textStyle: 'Text/S' }, reason: CHOICE_TEXT_S, issue: 627 },
  { family: 'radio-field', set: 'RadioField', field: 'bindings:muxui-radio-field__button > text[0]', library: { fills: ['Colour/typography/text-color'], textStyle: 'Text/M' }, generator: { fills: ['Colour/typography/text-color'], textStyle: 'Text/S' }, reason: CHOICE_TEXT_S, issue: 627 },
  { family: 'switch', set: 'Switch', field: 'bindings:muxui-switch > muxui-switch__label > text[0]', library: { fills: ['Colour/component/switch/label'], textStyle: 'Label/M' }, generator: { fills: ['Colour/component/switch/label'], fontSize: 'Typography/typography/text-s-font-size', fontWeight: 'Typography/typography/label-font-weight' }, reason: SWITCH_TEXT_S, issue: 627 },
  { family: 'switch-field', set: 'SwitchField', field: 'bindings:muxui-switch > text[0]', library: { fills: ['Colour/component/switch/label'], textStyle: 'Label/M' }, generator: { fills: ['Colour/component/switch/label'], fontSize: 'Typography/typography/text-s-font-size', fontWeight: 'Typography/typography/label-font-weight' }, reason: SWITCH_TEXT_S, issue: 627 },
]);
