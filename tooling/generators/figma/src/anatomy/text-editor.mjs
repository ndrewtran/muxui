import { framedText, marginFrame } from './shared/common.mjs';
import { iconButtonFrames } from './shared/scenarios.mjs';

const toolbar = '.muxui-text-editor__toolbar';
const hasToolbar = (variant) => variant.axes.toolbar !== 'none';
const isAdvanced = (variant) => variant.axes.toolbar.startsWith('advanced');
const isEmpty = (variant) => variant.state === 'empty';
const isInvalid = (variant) => variant.state === 'invalid';
const isLimited = (variant) => variant.state === 'limited';
// The toolbar in document order: its tools by their default labels, and its separators. Advanced adds the font
// selects, link, image and generate tools, and three separators.
const TOOLS = [
  { select: 1, advanced: true }, { select: 2, advanced: true }, { separator: 0, advanced: true },
  { label: 'Bold' }, { label: 'Italic' }, { label: 'Underline' }, { separator: 1 }, { label: 'Text color' }, { separator: 2 },
  { label: 'Insert link', advanced: true }, { label: 'Insert image', advanced: true }, { separator: 3, advanced: true },
  { label: 'Align left' }, { label: 'Align center' }, { label: 'Align right' }, { label: 'Bullet list' },
  { separator: 4, advanced: true }, { label: 'Generate with AI', advanced: true },
];
const slug = (label) => label.toLowerCase().replaceAll(' ', '-');
// The nth separator: each further one follows the first through the sibling combinator, so the selector's first match is it.
const separatorAt = (position) => `${toolbar} > ${Array(position).fill('.muxui-text-editor__separator').join(' ~ ')}`;
const toolParts = TOOLS.flatMap((tool) => {
  const when = tool.advanced ? (variant) => hasToolbar(variant) && isAdvanced(variant) : hasToolbar;
  if (tool.select) {
    const at = `${toolbar} > .muxui-text-editor__select:nth-of-type(${tool.select})`;
    return [
      { id: `select-${tool.select}`, parent: 'toolbar', name: 'muxui-text-editor__select', node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when },
      { id: `select-${tool.select}-text`, parent: `select-${tool.select}`, node: 'TEXT', selector: at, bind: ['text'], when },
    ];
  }
  if (tool.separator !== undefined) {
    // Advanced draws one more separator first, after its selects.
    const at = (variant) => separatorAt(tool.separator + (isAdvanced(variant) ? 1 : 0));
    const id = `separator-${tool.separator}`;
    return [
      { ...marginFrame(`${id}-margin`, 'toolbar', 'muxui-text-editor__separator', at), when },
      { id, parent: `${id}-margin`, name: 'muxui-text-editor__separator', node: 'FRAME', selector: at, bind: ['fill', 'radius', 'size'], layout: { direction: 'HORIZONTAL' }, when },
    ];
  }
  // Each tool is an IconButton drawn as frames; its glyph is a Foundations helper the generator does not plan.
  return iconButtonFrames(`tool-${slug(tool.label)}`, 'toolbar', `${toolbar} .muxui-text-editor__btn[aria-label="${tool.label}"]`, { when });
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'text-editor',
  components: [{
    name: 'TextEditor',
    component: 'TextEditor',
    axes: [
      {
        name: 'Toolbar',
        values: {
          simple: { toolbar: 'simple' },
          advanced: { toolbar: 'advanced' },
          floating: { toolbar: 'simple', floating: true },
          none: { toolbar: false },
          'advanced-floating': { toolbar: 'advanced', floating: true },
        },
      },
    ],
    // An empty document is the library's rest state; idle holds text.
    rest: 'empty',
    states: [
      'empty', 'idle', 'focus-visible', 'disabled', 'read-only', 'invalid', 'required', 'limited', 'text-color-open', 'bubble-menu',
      'selection-idle', 'selection-instruction', 'selection-expanded', 'selection-pending', 'selection-error', 'selection-review',
      'text-color-custom-focused', 'text-color-custom-value',
    ],
    semantics: {
      idle: { defaultValue: '<p>Text</p>' },
      disabled: { disabled: true },
      'read-only': { readOnly: true, defaultValue: '<p>Text</p>' },
      invalid: { invalid: true, errorMessage: 'Error message' },
      required: { required: true },
    },
    // The colour popup, the bubble menu and the selection actions open on a press or a text selection, which no prop
    // makes: those states set what props they can and draw the editor at rest.
    scenarios: {
      limited: { limit: 200, defaultValue: '<p>Text</p>' },
      'text-color-open': {},
      'bubble-menu': { bubbleMenu: true, defaultValue: '<p>Text</p>' },
      'selection-idle': { onSelectionRequest: '$noop', defaultValue: '<p>Text</p>' },
      'selection-instruction': { onSelectionRequest: '$noop', defaultValue: '<p>Text</p>' },
      'selection-expanded': { onSelectionRequest: '$noop', defaultValue: '<p>Text</p>' },
      'selection-pending': { onSelectionRequest: '$noop', defaultValue: '<p>Text</p>' },
      'selection-error': { onSelectionRequest: '$noop', defaultValue: '<p>Text</p>' },
      'selection-review': { onSelectionRequest: '$noop', defaultValue: '<p>Text</p>' },
      'text-color-custom-focused': {},
      'text-color-custom-value': {},
    },
    stateTarget: '.muxui-text-editor__content .ProseMirror',
    // Every state on the simple toolbar; the other toolbars at rest, with content, focused, unavailable and invalid.
    exclude: (variant) => variant.axes.toolbar !== 'simple' && !['empty', 'idle', 'focus-visible', 'disabled', 'read-only', 'invalid'].includes(variant.state),
    fixture: { label: 'Label', description: 'Description', placeholder: 'Placeholder' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show toolbar', type: 'BOOLEAN', part: 'toolbar', default: true },
      { name: 'Document content', type: 'SLOT', part: 'surface' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
      { name: 'Show character count', type: 'BOOLEAN', part: 'hint', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-text-editor', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 640 } },
      ...framedText('label', 'root', '.muxui-text-editor__label'),
      { id: 'toolbar', parent: 'root', name: 'muxui-text-editor__toolbar', node: 'FRAME', selector: toolbar, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: hasToolbar },
      ...toolParts,
      { id: 'content', parent: 'root', name: 'muxui-text-editor__content', node: 'FRAME', selector: '.muxui-text-editor__content', bind: ['gap'], layout: { direction: 'VERTICAL' } },
      { id: 'surface', parent: 'content', name: 'Document content', node: 'FRAME', selector: '.muxui-text-editor__surface', bind: [], layout: { direction: 'VERTICAL' } },
      { id: 'textbox', parent: 'surface', name: 'textbox', node: 'FRAME', selector: '.muxui-text-editor__content .ProseMirror', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      { id: 'paragraph', parent: 'textbox', name: 'p', node: 'FRAME', selector: '.muxui-text-editor__content .ProseMirror > p', bind: [], layout: { direction: 'HORIZONTAL' } },
      // An empty paragraph shows the placeholder from its ::before.
      { id: 'placeholder', parent: 'paragraph', node: 'TEXT', selector: '.muxui-text-editor__content .ProseMirror > p', pseudo: 'before', bind: ['text'], when: isEmpty },
      { id: 'text', parent: 'paragraph', node: 'TEXT', selector: '.muxui-text-editor__content .ProseMirror > p', bind: ['text'], when: (variant) => !isEmpty(variant) },
      ...framedText('description', 'root', '.muxui-text-editor__description'),
      ...framedText('error', 'root', '.muxui-text-editor__error', { when: isInvalid }),
      ...framedText('hint', 'root', '.muxui-text-editor__hint', { when: isLimited }),
    ],
    preview: ['toolbar=simple,state=empty', 'toolbar=simple,state=idle', 'toolbar=advanced,state=idle', 'toolbar=none,state=invalid'],
    notes: [
      'TextEditor is exported from @muxui/react/text-editor; the fixture renders it with a label, a description and a placeholder.',
      'Toolbar maps to the toolbar and floating props: floating is the simple toolbar floating, none is no toolbar.',
      'The colour popup, the bubble menu and the selection actions open on a press or a text selection, which no prop makes, so those states draw the editor at rest with what props they take.',
      'Each tool is an IconButton drawn as frames, as the library draws it; the tool glyphs are Foundations helpers in the library, which the generator does not plan. Separators keep their CSS margins as Margin frames.',
      'The editor fills its container; the component takes the library\'s 640px preview width.',
    ],
  }],
};
