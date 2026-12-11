/** Library differences accepted for the composites group's families; see index.mjs. */
const FIXED_HEIGHT = 'The library fixes the root\'s height by hand; React sizes it to its content, so the generator hugs it. Figma should hug once the sync job rebuilds the set.';

export default Object.freeze([
  { family: 'list-box', set: 'ListBox', field: 'layout.sizing', library: ['FIXED', 'FIXED'], generator: ['FIXED', 'HUG'], reason: FIXED_HEIGHT, issue: 534 },
]);
