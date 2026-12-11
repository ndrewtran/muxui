/** Library differences accepted for the composites group's families; see index.mjs. */
const FIXED_HEIGHT = 'The library fixes the root\'s height by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';

const HUG_HEIGHT = 'The library fixes the root\'s height by hand while its width hugs; React sizes both to the content, so the generator hugs both. Figma should hug once the sync job rebuilds the set.';

const INSTANCE_TEXT = 'No layer of the library\'s default variant references this text property: its text sits inside a nested instance, which a property of this set cannot reference. The record leaves it out.';
const CALC_MIN_HEIGHT = 'React sizes a grouped toggle\'s height as calc(control size + divider), which binds no single variable, so the slot\'s min height stays unbound; the library binds the control size.';

const PREVIEW_HEIGHT = 'The library gives the set a fixed preview height; React takes its height from its container or content, and the fixture sets none, so the generator hugs the content.';

const REST_NOT_FIRST = 'The library\'s default variant is not its first State value; the generator makes the first state the rest state and the default variant, so it lists the library\'s default state first. Needs the generator to take a rest state that is not first (root).';

const FIXED_WIDTH = 'The library fixes the root\'s width by hand; React sizes the field to its content (max-content), so the generator hugs it. Figma should hug once the sync job rebuilds the set.';
const TEXT_HEIGHT = 'The stack of single-line texts renders 2 px taller in React than in the library; where Figma loses the height (likely text-style line heights) needs checking in the library.';
const RADIO_INDICATOR = 'React rounds the indicator with 50% (no token) and strokes it border/indicator; the library binds pill-radius and the checkbox indicator border. Figma should take React\'s stroke; the radius stays unbound until React names a token.';
const textStyle = (token) => `React sets this text with semantic.typography.${token}, which no text style binds, so the generator binds the font variables; the library uses a text style. A React token change to the text style's size token would remove this.`;

export default Object.freeze([
  { family: 'button-group', set: 'ButtonGroup', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: HUG_HEIGHT, issue: 534 },
  { family: 'button-group', set: 'ButtonGroup', field: 'layout.width', library: 209, generator: 207, reason: 'The width hugs the two sample labels, Primary and Secondary; the library\'s labels render 2 px wider than React\'s.', issue: 534 },
  { family: 'radio-group', set: 'RadioGroup', field: 'layout.sizing', library: ['FIXED', 'HUG'], generator: ['HUG', 'HUG'], reason: FIXED_WIDTH, issue: 534 },
  { family: 'radio-group', set: 'RadioGroup', field: 'layout.height', library: 100, generator: 102, reason: TEXT_HEIGHT, issue: 534 },
  { family: 'radio-group', set: 'RadioGroup', field: 'bindings:muxui-field-label > text[0]', library: { fills: ['Colour/content/label-muted'], textStyle: 'Label/S' }, generator: { fills: ['Colour/content/label-muted'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/control-weight' }, reason: textStyle('small-size'), issue: 534 },
  { family: 'radio-group', set: 'RadioGroup', field: 'bindings:muxui-radio-group > First radio > muxui-radio-group__indicator', library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/surface/subtle'], strokes: ['Colour/component/checkbox/indicator-border'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' }, generator: { fills: ['Colour/surface/subtle'], strokes: ['Colour/border/indicator'] }, reason: RADIO_INDICATOR, issue: 534 },
  { family: 'radio-group', set: 'RadioGroup', field: 'bindings:muxui-radio-group > Second radio > muxui-radio-group__indicator', library: { bottomLeftRadius: 'Size/shape/pill-radius', bottomRightRadius: 'Size/shape/pill-radius', fills: ['Colour/surface/subtle'], strokes: ['Colour/component/checkbox/indicator-border'], topLeftRadius: 'Size/shape/pill-radius', topRightRadius: 'Size/shape/pill-radius' }, generator: { fills: ['Colour/surface/subtle'], strokes: ['Colour/border/indicator'] }, reason: RADIO_INDICATOR, issue: 534 },
  { family: 'resizable', set: 'Resizable', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: PREVIEW_HEIGHT, issue: 534 },
  { family: 'resizable', set: 'Resizable', field: 'layout.height', library: 240, generator: 24, reason: PREVIEW_HEIGHT, issue: 534 },
  { family: 'toolbar', set: 'Toolbar', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
  { family: 'toolbar', set: 'Toolbar', field: 'bindings:Actions', library: { itemSpacing: 'Primitives/dimension/space-4xs' }, generator: { itemSpacing: 'Size/layout/tight-gap' }, reason: 'React spaces the actions by the toolbar gap (layout/tight-gap); the library binds the Actions slot to a primitive space. Figma should bind the semantic gap.', issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'componentProperty:First label', library: { name: 'First label', type: 'TEXT' }, generator: null, reason: INSTANCE_TEXT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'componentProperty:Second label', library: { name: 'Second label', type: 'TEXT' }, generator: null, reason: INSTANCE_TEXT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: HUG_HEIGHT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'layout.width', library: 131, generator: 150, reason: 'The width hugs the two sample labels, First and Second; the library\'s labels are shorter.', issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'bindings:First toggle', library: { minHeight: 'Size/control/size-md' }, generator: null, reason: CALC_MIN_HEIGHT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'bindings:Second toggle', library: { minHeight: 'Size/control/size-md' }, generator: null, reason: CALC_MIN_HEIGHT, issue: 534 },
  { family: 'checkbox-group', set: 'CheckboxGroup', field: 'layout.sizing', library: ['FIXED', 'HUG'], generator: ['HUG', 'HUG'], reason: FIXED_WIDTH, issue: 534 },
  { family: 'checkbox-group', set: 'CheckboxGroup', field: 'layout.height', library: 125, generator: 127, reason: TEXT_HEIGHT, issue: 534 },
  { family: 'checkbox-group', set: 'CheckboxGroup', field: 'bindings:muxui-checkbox-group > muxui-field-description > text[0]', library: { fills: ['Colour/content/default'], textStyle: 'Text/S' }, generator: { fills: ['Colour/content/default'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/body-weight' }, reason: textStyle('small-size'), issue: 534 },
  { family: 'checkbox-group', set: 'CheckboxGroup', field: 'bindings:muxui-field-label > text[0]', library: { fills: ['Colour/content/default'], textStyle: 'Label/S' }, generator: { fills: ['Colour/content/default'], fontSize: 'Typography/typography/small-size', fontWeight: 'Typography/typography/control-weight' }, reason: textStyle('small-size'), issue: 534 },
  { family: 'color-swatch-picker', set: 'ColorSwatchPicker', field: 'variantProperty:State', library: ['selected', 'empty', 'hovered', 'focus-visible', 'disabled'], generator: ['empty', 'selected', 'hovered', 'focus-visible', 'disabled'], reason: REST_NOT_FIRST, issue: 534 },
  { family: 'color-swatch-picker', set: 'ColorSwatchPicker', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
  { family: 'list-box', set: 'ListBox', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
]);
