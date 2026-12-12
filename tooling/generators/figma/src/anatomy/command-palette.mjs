import { framedText, marginFrame } from './shared/common.mjs';
import { iconButtonFrames, namedText } from './shared/overlays.mjs';

const item = (id, title, extra = [], disabled = false) => ({
  $h: 'CommandPalette.Item',
  id,
  textValue: title,
  ...(disabled ? { disabled } : {}),
  children: [{ $h: 'CommandPalette.ItemContent', children: [{ $h: 'CommandPalette.ItemTitle', children: title }, { $h: 'CommandPalette.ItemDescription', children: 'Description' }] }, ...extra],
});

/**
 * The open palette's parts: two sections of commands, the first command with
 * meta text and a shortcut. As an application filters its own list, `query`
 * fills the search and `commands` keeps all, only the first, or none (which
 * shows the empty message); `chips` adds the chips row and the footer, and
 * `disabled` disables the first command.
 */
const palette = ({ query, commands = 'all', chips = false, disabled = false } = {}) => {
  const first = item('first', 'First', [{ $h: 'CommandPalette.ItemMeta', children: 'Meta' }, { $h: 'CommandPalette.Shortcut', keys: ['Ctrl', 'K'] }], disabled);
  const sections = {
    all: [
      { $h: 'CommandPalette.Section', children: [{ $h: 'CommandPalette.SectionHeader', children: 'Section' }, first, item('second', 'Second')] },
      { $h: 'CommandPalette.Section', children: [{ $h: 'CommandPalette.SectionHeader', children: 'Section' }, item('third', 'Third')] },
    ],
    first: [{ $h: 'CommandPalette.Section', children: [{ $h: 'CommandPalette.SectionHeader', children: 'Section' }, first] }],
    none: [],
  }[commands];
  return [
    { $h: 'CommandPalette.Trigger', children: 'Open' },
    {
      $h: 'CommandPalette.Backdrop',
      children: {
        $h: 'CommandPalette.Popup',
        'aria-label': 'Commands',
        children: [
          { $h: 'CommandPalette.Title', children: 'Title' },
          { $h: 'CommandPalette.Close', 'aria-label': 'Close' },
          { $h: 'CommandPalette.Description', children: 'Description' },
          {
            $h: 'CommandPalette.Content',
            children: [
              { $h: 'CommandPalette.SearchField', 'aria-label': 'Search', children: { $h: 'CommandPalette.Input', 'aria-label': 'Search', placeholder: 'Placeholder', ...(query ? { value: query, onChange: '$noop' } : {}) } },
              ...(chips ? [{ $h: 'CommandPalette.Chips', children: [{ $h: 'CommandPalette.Chip', children: ['Chip', { $h: 'CommandPalette.ChipRemove', 'aria-label': 'Remove' }] }] }] : []),
              { $h: 'CommandPalette.ListBox', 'aria-label': 'Commands', children: sections },
              ...(commands === 'none' ? [{ $h: 'CommandPalette.Empty', children: 'No results' }] : []),
            ],
          },
          // The hint's words sit in their own span, so the text part reads them without the key.
          ...(chips ? [{ $h: 'CommandPalette.Footer', children: { $h: 'span', children: [{ $h: 'span', children: 'Open' }, { $h: 'CommandPalette.Shortcut', keys: ['Enter'] }] } }] : []),
        ],
      },
    },
  ];
};

const state = (variant) => variant.state ?? 'default';
const filtered = (variant) => state(variant) === 'filtered';
const empty = (variant) => state(variant) === 'empty';
const chipsFooter = (variant) => state(variant) === 'chips-footer';
// A query hides the commands it does not match: First alone, or none.
const allCommands = (variant) => !filtered(variant) && !empty(variant);
const ITEM = '.muxui-command-palette__item';

/** An item's frame and its title and description, under `parent`. */
const itemParts = (id, parent, key, { when } = {}) => {
  const at = `${ITEM}[data-key="${key}"]`;
  const gate = when ? { when } : {};
  return [
    { id, parent, name: 'muxui-command-palette__item', node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    { id: `${id}-content`, parent: id, name: 'muxui-command-palette__item-content', node: 'FRAME', selector: `${at} .muxui-command-palette__item-content`, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    ...namedText(`${id}-title`, `${id}-content`, `${at} .muxui-command-palette__item-title`, 'muxui-command-palette__item-title', { when }),
    ...namedText(`${id}-description`, `${id}-content`, `${at} .muxui-command-palette__item-description`, 'muxui-command-palette__item-description', { when }),
  ];
};
const section = (index) => `.muxui-command-palette__section:nth-child(${index})`;
const CHIP = '.muxui-command-palette__chip';
const HINT = '.muxui-command-palette__footer > span';

/** Chips-footer's chip row and footer: a chip with its remove button, and the footer's hint with its Enter key. */
const chipsFooterParts = () => {
  const gate = { when: chipsFooter };
  return [
    { id: 'chips', parent: 'content', name: 'Chips', node: 'FRAME', selector: '.muxui-command-palette__chips', bind: ['fill', 'stroke', 'padding', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    { id: 'chip', parent: 'chips', name: 'muxui-command-palette__chip', node: 'FRAME', selector: CHIP, bind: ['fill', 'stroke', 'radius', 'padding', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    { id: 'chip-text', parent: 'chip', node: 'TEXT', selector: CHIP, bind: ['text'], ...gate },
    ...iconButtonFrames('chip-remove', 'chip', `${CHIP} .muxui-command-palette__chip-remove`, gate),
    { id: 'chip-remove-glyph', parent: 'chip-remove-icon', name: 'muxui-command-palette__chip-remove-icon', node: 'INSTANCE', of: 'lucide/x', selector: `${CHIP} .muxui-command-palette__chip-remove svg`, bind: ['size', 'text'], ...gate },
  ];
};
const footerParts = () => {
  const gate = { when: chipsFooter };
  return [
    { id: 'footer', parent: 'dialog', name: 'Footer', node: 'FRAME', selector: '.muxui-command-palette__footer', bind: ['fill', 'stroke', 'padding', 'gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    { id: 'hint', parent: 'footer', name: 'span', node: 'FRAME', selector: HINT, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    { id: 'hint-text', parent: 'hint', node: 'TEXT', selector: `${HINT} > span`, bind: ['text'], ...gate },
    { id: 'hint-shortcut', parent: 'hint', name: 'muxui-command-palette__shortcut', node: 'FRAME', selector: `${HINT} > .muxui-command-palette__shortcut`, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
    ...namedText('hint-key', 'hint-shortcut', `${HINT} .muxui-command-palette__shortcut-key`, 'muxui-command-palette__shortcut-key', gate)
      .map((part) => (part.node === 'FRAME' ? { ...part, bind: ['fill', 'stroke', 'radius', 'padding', 'size'] } : part)),
  ];
};

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'command-palette',
  components: [{
    name: 'CommandPalette',
    component: 'CommandPalette.Root',
    // Open on mount; the popup renders in a portal outside the fixture.
    portal: true,
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }],
    rest: 'default',
    states: ['default', 'filtered', 'empty', 'focused', 'focus-visible', 'pressed', 'hovered', 'disabled', 'chips-footer'],
    semantics: { filtered: { children: palette({ query: 'First', commands: 'first' }) }, empty: { children: palette({ query: 'Nothing', commands: 'none' }) }, disabled: { children: palette({ disabled: true }) } },
    scenarios: { 'chips-footer': { children: palette({ chips: true }) } },
    // The search input takes focus, and is the target where no command renders; the first command carries the other interactions and the disabled state.
    stateTarget: (variant) => (variant.state === 'focused' || empty(variant) ? '.muxui-command-palette__input' : `${ITEM}[data-key="first"]`),
    fixture: { defaultOpen: true, children: palette() },
    properties: [
      { name: 'Title', type: 'TEXT', part: 'title-text' },
      { name: 'Show description', type: 'BOOLEAN', part: ['margin-description', 'description'], default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Show close button', type: 'BOOLEAN', part: 'close', default: true },
      { name: 'Empty message', type: 'TEXT', part: 'empty-text' },
      { name: 'Commands', type: 'SLOT', part: 'commands' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
      { name: 'Search query', type: 'TEXT', part: 'query' },
      { name: 'Empty results query', type: 'TEXT', part: 'empty-query' },
      { name: 'Show chips', type: 'BOOLEAN', part: 'chips', default: true },
      { name: 'Chips', type: 'SLOT', part: 'chips' },
      { name: 'Footer', type: 'SLOT', part: 'footer' },
      { name: 'Show footer', type: 'BOOLEAN', part: 'footer', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-command-palette__popup', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      { id: 'dialog', parent: 'root', name: 'muxui-command-palette__dialog', node: 'FRAME', selector: '.muxui-command-palette__dialog', bind: ['padding', 'gap', 'size'], layout: { direction: 'VERTICAL' } },
      marginFrame('margin-title', 'dialog', 'muxui-command-palette__title', '.muxui-command-palette__title'),
      ...framedText('title', 'margin-title', '.muxui-command-palette__title'),
      marginFrame('margin-description', 'dialog', 'muxui-command-palette__description', '.muxui-command-palette__description'),
      ...framedText('description', 'margin-description', '.muxui-command-palette__description'),
      { id: 'content', parent: 'dialog', name: 'muxui-command-palette__content', node: 'FRAME', selector: '.muxui-command-palette__content', bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' } },
      { id: 'search', parent: 'content', name: 'muxui-command-palette__search-field', node: 'FRAME', selector: '.muxui-command-palette__search-field', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      // The field's decorative Search icon (#637), before the input.
      { id: 'search-icon', parent: 'search', name: 'muxui-command-palette__search-icon', node: 'INSTANCE', of: 'lucide/search', selector: '.muxui-command-palette__search-icon', bind: ['size', 'text'] },
      { id: 'input', parent: 'search', name: 'muxui-command-palette__input', node: 'FRAME', selector: '.muxui-command-palette__input', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true } },
      { id: 'placeholder', parent: 'input', node: 'TEXT', selector: '.muxui-command-palette__input', pseudo: 'placeholder', bind: ['text'], when: allCommands },
      { id: 'query', parent: 'input', node: 'TEXT', selector: '.muxui-command-palette__input', bind: ['text'], when: filtered },
      { id: 'empty-query', parent: 'input', node: 'TEXT', selector: '.muxui-command-palette__input', bind: ['text'], when: empty },
      ...chipsFooterParts(),
      { id: 'commands', parent: 'content', name: 'Commands', node: 'FRAME', selector: '.muxui-command-palette__listbox', bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' } },
      { id: 'section-1', parent: 'commands', name: 'muxui-command-palette__section', node: 'FRAME', selector: section(1), bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' }, when: (variant) => !empty(variant) },
      ...namedText('header-1', 'section-1', `${section(1)} > .muxui-command-palette__section-header`, 'muxui-command-palette__section-header', { when: (variant) => !empty(variant) }),
      ...itemParts('first', 'section-1', 'first', { when: (variant) => !empty(variant) }),
      ...namedText('first-meta', 'first', `${ITEM}[data-key="first"] .muxui-command-palette__item-meta`, 'muxui-command-palette__item-meta', { when: (variant) => !empty(variant) })
        .map((part) => (part.node === 'FRAME' ? { ...part, bind: ['gap'] } : part)),
      { id: 'shortcut', parent: 'first', name: 'muxui-command-palette__shortcut', node: 'FRAME', selector: `${ITEM}[data-key="first"] .muxui-command-palette__shortcut`, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: (variant) => !empty(variant) },
      ...[1, 2].flatMap((key) => namedText(`key-${key}`, 'shortcut', `${ITEM}[data-key="first"] .muxui-command-palette__shortcut-key:nth-child(${key})`, 'muxui-command-palette__shortcut-key', { when: (variant) => !empty(variant) }))
        .map((part) => (part.node === 'FRAME' ? { ...part, bind: ['fill', 'stroke', 'radius', 'padding', 'size'] } : part)),
      ...itemParts('second', 'section-1', 'second', { when: allCommands }),
      { id: 'section-2', parent: 'commands', name: 'muxui-command-palette__section', node: 'FRAME', selector: section(2), bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' }, when: allCommands },
      ...namedText('header-2', 'section-2', `${section(2)} > .muxui-command-palette__section-header`, 'muxui-command-palette__section-header', { when: allCommands }),
      ...itemParts('third', 'section-2', 'third', { when: allCommands }),
      ...namedText('empty', 'content', '.muxui-command-palette__empty', 'muxui-command-palette__empty', { when: empty }),
      ...footerParts(),
      ...iconButtonFrames('close', 'dialog', '.muxui-command-palette__close'),
      { id: 'close-glyph', parent: 'close-icon', name: 'muxui-command-palette__close-icon', node: 'INSTANCE', of: 'lucide/x', selector: '.muxui-command-palette__close svg', bind: ['size', 'text'] },
    ],
    preview: ['size=md,state=default', 'size=md,state=filtered', 'size=md,state=empty', 'size=md,state=hovered', 'size=md,state=chips-footer'],
    notes: [
      'The popup only: the backdrop and trigger are not part of the library component. The fixture opens the palette on mount with two sections of commands; the first command has meta text and a Ctrl K shortcut.',
      'Filtered shows the query First and only the first command, as an application filters its own list; empty shows a query nothing matches and the empty message. Chips-footer adds a chip row (one chip with its remove button) and a footer whose hint reads Open with the Enter key.',
      'The library\'s Translucent and Search axes are not planned: they set props on the Popup and the SearchField inside the fixture\'s children, and the fixture props of axes and states merge shallowly, so they cannot combine with the states that change the children.',
      'The title and description sit in Margin frames, as the library draws them. CSS places the close button absolutely; the record draws it last in the dialog\'s auto layout.',
    ],
  }],
};
