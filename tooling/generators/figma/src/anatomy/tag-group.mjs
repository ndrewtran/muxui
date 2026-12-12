// One tag that can be removed: `onRemove` adds the remove button, which the library's Tag holds hidden.
const oneTag = { 'aria-label': 'Tags', items: ['Label'], onRemove: '$noop' };
const tag = '.muxui-tag-group__tag';
const remove = '.muxui-tag-group__remove';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'tag-group',
  components: [
    {
      name: 'Tag',
      component: 'TagGroup',
      axes: [{ prop: 'variant', name: 'Kind' }, { prop: 'color', name: 'Colour' }],
      rest: 'idle',
      states: [
        'idle', 'hovered', 'pressed', 'focus-visible', 'selected',
        ['selected', 'hovered'], ['selected', 'pressed'], ['selected', 'focus-visible'], 'disabled',
      ],
      semantics: { selected: { selectionMode: 'single', defaultSelectedKeys: ['Label'] }, disabled: { disabled: true } },
      stateTarget: tag,
      fixture: oneTag,
      properties: [
        { name: 'Label', type: 'TEXT', part: 'label-text' },
        { name: 'Removable', type: 'BOOLEAN', part: 'remove', default: false },
      ],
      parts: [
        { id: 'root', node: 'FRAME', selector: tag, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
        // The library wraps the dot and the label in a Content frame, and the label in a Label box; React's tag holds them directly.
        { id: 'content', parent: 'root', name: 'Content', node: 'FRAME', selector: tag, bind: ['gap'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
        { id: 'dot', parent: 'content', name: 'Dot', node: 'FRAME', selector: tag, pseudo: 'before', bind: ['fill', 'radius', 'size'], when: (variant) => variant.axes.variant === 'dot' },
        { id: 'label', parent: 'content', name: 'Label box', node: 'FRAME', selector: tag, bind: [], layout: { direction: 'HORIZONTAL' } },
        { id: 'label-text', parent: 'label', node: 'TEXT', selector: tag, bind: ['text'] },
        { id: 'remove', parent: 'root', name: 'Remove', node: 'INSTANCE', of: 'tag-group/Tag remove button', expose: true, selector: remove, bind: [] },
      ],
      preview: [
        'variant=soft,color=neutral,state=idle',
        'variant=soft,color=neutral,state=hovered',
        'variant=soft,color=neutral,state=selected',
        'variant=soft,color=neutral,state=focus-visible',
        'variant=soft,color=neutral,state=disabled',
        'variant=outline,color=neutral,state=idle',
        'variant=dot,color=neutral,state=idle',
        'variant=strong,color=neutral,state=idle',
        'variant=soft,color=brand,state=idle',
        'variant=soft,color=success,state=idle',
        'variant=soft,color=error,state=idle',
      ],
      notes: [
        'One tag of a TagGroup; Kind is the group\'s variant and Colour its colour.',
        'The tag text is a bare text node, so the label is measured on the tag element.',
        'The dot Kind draws its ::before dot as a frame before the label.',
        'The remove button is an instance of the private Tag remove button, shown by Removable. The fixture passes onRemove, so React drops the tag\'s end padding as it does for a removable tag.',
        'Selected tags come from single selection with the tag selected at first.',
      ],
    },
    {
      name: 'Tag remove button',
      // The library leaves the remove button unpublished.
      private: true,
      component: 'TagGroup',
      axes: [],
      rest: 'idle',
      states: ['idle', 'hovered', 'focus-visible'],
      stateTarget: remove,
      fixture: oneTag,
      parts: [
        { id: 'root', node: 'FRAME', selector: remove, bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
        { id: 'icon', parent: 'root', name: 'Remove icon', node: 'INSTANCE', of: 'lucide/x', selector: `${remove} svg`, bind: ['size', 'text'] },
      ],
      preview: ['state=idle', 'state=hovered', 'state=focus-visible'],
      notes: ['The remove action is a ghost IconButton; its X glyph is a Lucide icon instance.'],
    },
    {
      name: 'TagGroup',
      component: 'TagGroup',
      axes: [],
      fixture: { label: 'Tags', items: ['Design', 'Research'] },
      properties: [
        { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
        { name: 'Label', type: 'TEXT', part: 'label-text' },
        { name: 'Tags', type: 'SLOT', part: 'tags', default: { instanceOf: 'tag-group/Tag', count: 2 }, preferred: ['tag-group/Tag'] },
      ],
      parts: [
        { id: 'root', node: 'FRAME', selector: '.muxui-tag-group', bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
        { id: 'label', parent: 'root', name: 'muxui-field-label', node: 'FRAME', selector: '.muxui-tag-group > .muxui-field-label', bind: [], layout: { direction: 'HORIZONTAL' } },
        { id: 'label-text', parent: 'label', node: 'TEXT', selector: '.muxui-tag-group > .muxui-field-label', bind: ['text'] },
        // The tag list is the Tags slot; its default content is two Tag instances.
        { id: 'tags', parent: 'root', name: 'Tags', node: 'FRAME', selector: '.muxui-tag-group__list', bind: ['gap'], layout: { direction: 'HORIZONTAL' } },
      ],
      notes: [
        'The group is its label and a Tags slot that holds Tag instances, as the library draws it.',
        'The list wraps in CSS; the slot lays its tags out in a row.',
      ],
    },
  ],
};
