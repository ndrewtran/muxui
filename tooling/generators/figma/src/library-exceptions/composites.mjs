/** Library differences accepted for the composites group's families; see index.mjs. */
const FIXED_HEIGHT = 'The library fixes the root\'s height by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';

const HUG_HEIGHT = 'The library fixes the root\'s height by hand while its width hugs; React sizes both to the content, so the generator hugs both. Figma should hug once the sync job rebuilds the set.';

const INSTANCE_TEXT = 'No layer of the library\'s default variant references this text property: its text sits inside a nested instance, which a property of this set cannot reference. The record leaves it out.';
const CALC_MIN_HEIGHT = 'React sizes a grouped toggle\'s height as calc(control size + divider), which binds no single variable, so the slot\'s min height stays unbound; the library binds the control size.';

export default Object.freeze([
  { family: 'button-group', set: 'ButtonGroup', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: HUG_HEIGHT, issue: 534 },
  { family: 'button-group', set: 'ButtonGroup', field: 'layout.width', library: 209, generator: 207, reason: 'The width hugs the two sample labels, Primary and Secondary; the library\'s labels render 2 px wider than React\'s.', issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'componentProperty:First label', library: { name: 'First label', type: 'TEXT' }, generator: null, reason: INSTANCE_TEXT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'componentProperty:Second label', library: { name: 'Second label', type: 'TEXT' }, generator: null, reason: INSTANCE_TEXT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'layout.sizing', library: ['HUG', 'FIXED'], generator: ['HUG', 'HUG'], reason: HUG_HEIGHT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'layout.width', library: 131, generator: 150, reason: 'The width hugs the two sample labels, First and Second; the library\'s labels are shorter.', issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'bindings:First toggle', library: { minHeight: 'Size/control/size-md' }, generator: null, reason: CALC_MIN_HEIGHT, issue: 534 },
  { family: 'toggle-button-group', set: 'ToggleButtonGroup', field: 'bindings:Second toggle', library: { minHeight: 'Size/control/size-md' }, generator: null, reason: CALC_MIN_HEIGHT, issue: 534 },
  { family: 'list-box', set: 'ListBox', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
]);
