const SOURCE = '## Heading\n\nParagraph with **strong** text, a [link](https://example.com) and `code`.\n\n- First item\n- Second item\n\n> Quote\n\n```\nCode block\n```';
const isContent = (variant) => variant.state === 'content';
const inDocument = (selector) => `.muxui-markdown > ${selector}`;
// A frame named after its class holding the element's text, present only with content.
const block = (id, parent, selector, { bind = [], layout = { direction: 'HORIZONTAL' }, text = true } = {}) => [
  { id, parent, name: selector.match(/muxui-[a-z_-]+/gu).at(-1), node: 'FRAME', selector, bind, layout, when: isContent },
  ...(text ? [{ id: `${id}-text`, parent: id, node: 'TEXT', selector, bind: ['text'], when: isContent }] : []),
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'markdown',
  components: [{
    name: 'Markdown',
    component: 'Markdown',
    axes: [],
    rest: 'content',
    states: ['content', 'invalid'],
    // An invalid base URL replaces the document with the invalid fallback.
    semantics: { invalid: { baseUrl: '' } },
    stateTarget: '.muxui-markdown',
    fixture: { source: SOURCE },
    properties: [{ name: 'Document content', type: 'SLOT', part: 'document' }],
    parts: [
      // The root hugs the document's height, so the frame has a size; the library draws it without auto layout.
      { id: 'root', node: 'FRAME', selector: '.muxui-markdown', bind: ['size'], layout: { direction: 'VERTICAL', previewWidth: 560 } },
      { id: 'document', parent: 'root', name: 'Document content', node: 'FRAME', selector: '.muxui-markdown', bind: ['gap'], layout: { direction: 'VERTICAL' } },
      ...block('heading', 'document', inDocument('.muxui-markdown__heading')),
      // The paragraph's own text, then its inline strong text, link and code.
      ...block('paragraph', 'document', inDocument('.muxui-markdown__paragraph')),
      ...block('strong', 'paragraph', '.muxui-markdown__paragraph .muxui-markdown__strong'),
      { id: 'link', parent: 'paragraph', name: 'muxui-link', node: 'INSTANCE', of: 'link/Link', selector: '.muxui-markdown__paragraph .muxui-link', bind: [], when: isContent },
      ...block('code', 'paragraph', '.muxui-markdown__paragraph .muxui-markdown__code', { bind: ['fill', 'radius', 'padding'] }),
      ...block('list', 'document', inDocument('.muxui-markdown__list'), { bind: ['padding', 'gap'], layout: { direction: 'VERTICAL' }, text: false }),
      ...block('item-1', 'list', '.muxui-markdown__list-item:nth-child(1)'),
      ...block('item-2', 'list', '.muxui-markdown__list-item:nth-child(2)'),
      ...block('quote', 'document', inDocument('.muxui-markdown__blockquote'), { bind: ['fill', 'stroke', 'padding', 'margin'], layout: { direction: 'VERTICAL' }, text: false }),
      ...block('quote-paragraph', 'quote', '.muxui-markdown__blockquote .muxui-markdown__paragraph'),
      ...block('code-block', 'document', inDocument('.muxui-markdown__code-block'), { bind: ['fill', 'stroke', 'radius', 'padding'], text: false }),
      ...block('code-block-content', 'code-block', '.muxui-markdown__code-block-content'),
      { id: 'fallback', parent: 'root', node: 'TEXT', selector: '.muxui-markdown', bind: ['text'], when: (variant) => !isContent(variant) },
    ],
    preview: ['state=content', 'state=invalid'],
    notes: [
      'The Document content slot holds a heading, a paragraph with strong text, a Link instance and inline code, a two-item list, a quote and a code block.',
      'Inline runs are drawn as frames beside the paragraph\'s own text; Figma has no inline flow.',
      'Invalid shows the invalid fallback text in place of the document.',
      'The document is a block that fills its container; the component takes the library\'s 560px preview width.',
    ],
  }],
};
