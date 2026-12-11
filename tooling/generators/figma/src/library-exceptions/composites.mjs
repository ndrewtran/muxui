/** Library differences accepted for the composites group's families; see index.mjs. */
const FIXED_HEIGHT = 'The library fixes the root\'s height by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';

export default Object.freeze([
  {
    family: 'list-box',
    set: 'ListBox',
    field: 'modeConsistency:item-1.background-color',
    library: null,
    generator: { 'light+comfortable': 'semantic.color.neutral-90', 'light+compact': 'semantic.color.neutral-90', 'dark+comfortable': 'semantic.color.neutral-default-94', 'dark+compact': 'semantic.color.neutral-default-94' },
    reason: 'A selected, focused item paints color/neutral-90 in light and neutral-default-94 in dark (React\'s dark focused-item rule); no library variable has those two values, so Figma draws the light token in both. A React change to one token per mode, or a new library variable, would clear it.',
    issue: 534,
  },
  { family: 'list-box', set: 'ListBox', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
]);
