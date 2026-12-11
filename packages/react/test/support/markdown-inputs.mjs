// Long inputs for the Markdown converters, each a function of the characters asked for: ordinary and pathological
// Markdown, documents that almost write as syntax, emphasis whose closers find no opener, and table delimiter rows that
// almost read. The work counts read them at 2,000 to 8,000 characters, the unit tests at 100 kB and the megabyte tests at
// a megabyte.

// Whole units, an even number for each 2,000 characters asked, so the counted inputs hold exactly one, two and four
// times as many and delimiters pair up alike in each: work linear in the units then counts as exactly linear.
const fill = (unit) => (size) => unit.repeat(2 * Math.ceil(1_000 / unit.length) * (size / 2_000));

export const markdownInputs = {
  prose: fill('Some *emphasis*, **strong**, ~~struck~~, `code` and [a link](https://example.com/).\n\n- item\n  1. nested\n\n> a quote\n\n```js\nconst x = 1;\n```\n\n'),
  stars: fill('*a'), underscores: fill('_a'), tildes: fill('~~a'), ticks: fill('`a'), links: fill('[a]('), images: fill('!['), brackets: fill('['),
  closers: fill(']'), tags: fill('<a b="'), comments: fill('<!--'), declarations: fill('<!a'), instructions: fill('<?'), entities: fill('&amp;'),
  // The same after text, where they read inline and a search for their end could start again at each.
  inlineComments: fill('a<!--'), inlineDeclarations: fill('a<!a'), inlineInstructions: fill('a<?'),
  escapes: fill('\\*'), spaces: (size) => `a${' '.repeat(size)}b`, tabs: (size) => `a${'\t'.repeat(size)}b`,
  mailto: (size) => `[x](mailto:${':'.repeat(size)})`, lines: fill('a\n'), breaks: fill('a  \n'), pipes: fill('| a '), quotes: fill('> '),
  dashes: fill('- '), hashes: fill('#'), headings: fill('# a #\n'), fences: fill('```\n'),
  // The patterns with neighbouring quantifiers over one class: an email autolink's labels, a tag's spaces and attributes,
  // and an HTML block's first line, each with no end.
  labels: (size) => `<a@${'b.'.repeat(size / 2)}!`, tagSpaces: (size) => `<a${' '.repeat(size)}x`, attributes: (size) => `<a${' b'.repeat(size / 2)}`,
  block: (size) => `<a${' b'.repeat(size / 2)} x`,
};

const paragraph = (...content) => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
// The same patterns on writing: a line start that almost reads as a rule or an underline, link text that almost reads as
// an email address, and a heading that almost ends in a closing sequence.
export const documentInputs = {
  rule: (size) => paragraph({ type: 'text', text: `${'- '.repeat(size / 2)}x` }),
  underline: (size) => paragraph({ type: 'text', text: `${'='.repeat(size)} x` }),
  email: (size) => paragraph({ type: 'text', text: `a@${'b.'.repeat(size / 2)}!`, marks: [{ type: 'link', attrs: { href: 'mailto:a@example.com' } }] }),
  closing: (size) => ({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: `a ${'#'.repeat(size)}x` }] }] }),
};

// Each word leaves an opening `_` that nothing closes, and its first `**` finds no opener, so the next `**` searches only
// down to the delimiter below it. The word's closing `_` then matches, which takes that delimiter out of the list; a
// search that stopped only on meeting it went back to the start of the paragraph every time.
export const closerUnit = '_~~def~~_bc_bc**~~bc~~**_ ';
// A closer of one kind passes the openers of another that nothing closes; without a floor below which it does not
// search again, each closer went back over all of them.
export const mixedUnit = '*a_ ';

// Second lines of a one-line paragraph with a pipe, each almost a delimiter row: spaces or tabs before a stray character,
// many cells, one long cell.
export const tableRows = {
  spaces: (size) => `|-${' '.repeat(size)}x`, tabs: (size) => `|-${'\t'.repeat(size)}x`, cells: (size) => `${'| - '.repeat(size / 4)}x`,
  aligned: (size) => `${'|:-: '.repeat(size / 5)}x`, dashes: (size) => `|${'-'.repeat(size)}x`,
};
