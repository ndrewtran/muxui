import { partSelector } from '../../../../../packages/react/test/support/styling-parts.ts';

const removable = (variant) => variant.axes.removable === 'true';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'tag-group',
  components: [{
    name: 'TagGroup',
    component: 'TagGroup',
    // The story's default tag is not removable; `onRemove` adds the remove action.
    axes: [{ name: 'Removable', values: { false: {}, true: { onRemove: '$noop' } } }],
    rest: 'rest',
    states: ['rest', 'hovered', 'pressed', 'focus-visible', 'disabled'],
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-tag-group__tag',
    fixture: { label: 'Tags', items: ['Design'] },
    parts: [
      { id: 'root', node: 'FRAME', selector: partSelector('tag-group', 'root'), bind: ['gap'], layout: { direction: 'VERTICAL' } },
      { id: 'label', parent: 'root', node: 'TEXT', selector: partSelector('tag-group', 'label'), bind: ['text'] },
      { id: 'list', parent: 'root', node: 'FRAME', selector: partSelector('tag-group', 'list'), bind: ['gap'], layout: { direction: 'HORIZONTAL' } },
      {
        id: 'tag',
        parent: 'list',
        node: 'FRAME',
        selector: partSelector('tag-group', 'tag'),
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER' },
      },
      { id: 'tag-label', parent: 'tag', node: 'TEXT', selector: partSelector('tag-group', 'tag'), bind: ['text'] },
      {
        id: 'remove',
        parent: 'tag',
        node: 'FRAME',
        selector: partSelector('tag-group', 'remove'),
        bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
        when: removable,
      },
      { id: 'remove-glyph', parent: 'remove', node: 'INSTANCE', selector: '.muxui-tag-group__remove svg', bind: ['size', 'text'], of: 'lucide/x', when: removable },
    ],
    preview: [
      'removable=false,state=rest',
      'removable=false,state=hovered',
      'removable=false,state=pressed',
      'removable=false,state=focus-visible',
      'removable=false,state=disabled',
    ],
    notes: [
      'The tag text is a bare text node, so the tag label is measured on the tag element.',
      'The remove action is a ghost IconButton; its X glyph is a Lucide icon instance. Removable=true variants add it, as onRemove does.',
    ],
  }],
};
