import { framedText } from './shared/common.mjs';
import { classFrame, classText, iconButtonFrames } from './shared/scenarios.mjs';

const isDiff = (variant) => variant.axes.mode === 'diff';
const lineNumbers = (variant) => variant.axes.linenumbers === 'true' && !['no-line-numbers', 'independent-options'].includes(variant.state);
const copyable = (variant) => variant.axes.copyable === 'true' && !['no-copy', 'independent-options'].includes(variant.state);
const source = ['const total = 3;', 'const items = [];', 'items.push(total);', 'export default items;'].join('\n');
const before = ['const total = 3;', 'const items = [];', 'items.push(total);'].join('\n');
const after = ['const total = 4;', 'const items = [];', 'items.push(total);', 'export default items;'].join('\n');
// Four lines in both modes: code shows the source; diff shows the removed, added and context lines of the change, the last four of five.
const LINES = 4;
const line = (index, mode) => `.muxui-code-block__code > .muxui-code-block__line:nth-child(${mode === 'diff' ? index + 1 : index})`;
const lineOf = (index) => (variant) => line(index, variant.axes.mode);

/** One listing line: its line number (drawn by ::before), its diff marker, and its text. */
function lineParts(index) {
  const id = `line-${index}`;
  const at = lineOf(index);
  return [
    { id, parent: 'code', name: 'muxui-code-block__line', node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'stroke', 'padding', 'gap'], layout: { direction: 'HORIZONTAL' } },
    { id: `${id}-number`, parent: id, name: 'muxui-code-block__number', node: 'FRAME', selector: (variant) => `${at(variant)} > .muxui-code-block__number`, bind: ['padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'MAX' }, when: lineNumbers },
    { id: `${id}-marker`, parent: id, name: 'muxui-code-block__marker', node: 'FRAME', selector: (variant) => `${at(variant)} > .muxui-code-block__marker`, bind: ['padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, when: isDiff },
    { id: `${id}-text`, parent: id, name: 'muxui-code-block__text', node: 'FRAME', selector: (variant) => `${at(variant)} > .muxui-code-block__text`, bind: [], layout: { direction: 'HORIZONTAL' } },
    { id: `${id}-text-text`, parent: `${id}-text`, node: 'TEXT', selector: (variant) => `${at(variant)} > .muxui-code-block__text`, bind: ['text'] },
  ];
}

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'code-block',
  components: [{
    name: 'CodeBlock',
    component: 'CodeBlock',
    axes: [
      { name: 'Mode', values: { code: { mode: 'code', source }, diff: { mode: 'diff', before, after } } },
      { name: 'Wrap', values: { false: { wrap: false }, true: { wrap: true } } },
      { name: 'LineNumbers', values: { true: { lineNumbers: true }, false: { lineNumbers: false } } },
      { name: 'Copyable', values: { true: { copyable: true }, false: { copyable: false } } },
    ],
    rest: 'idle',
    // The library repeats its option axes as states on the default options, and shows them changed together.
    states: ['idle', 'wrap', 'no-line-numbers', 'no-copy', 'focus-visible', 'copied', 'independent-options'],
    scenarios: {
      wrap: { wrap: true },
      'no-line-numbers': { lineNumbers: false },
      'no-copy': { copyable: false },
      // The copy button's feedback is its own state after a press, which no prop sets: the fixture draws it at rest.
      copied: {},
      'independent-options': { wrap: true, lineNumbers: false, copyable: false },
    },
    // The listing takes focus so it can scroll.
    stateTarget: '.muxui-code-block__pre',
    // The library's 28 variants: every option at rest in both modes, and the states on the default options.
    exclude: (variant) => variant.state !== 'idle' && (variant.axes.wrap !== 'false' || variant.axes.linenumbers !== 'true' || variant.axes.copyable !== 'true'),
    fixture: { filename: 'example.ts' },
    properties: [
      { name: 'Filename', type: 'TEXT', part: 'filename-text' },
      { name: 'Show copy', type: 'BOOLEAN', part: 'copy', default: true },
      { name: 'Code content', type: 'SLOT', part: 'code' },
      { name: 'Show diff counts', type: 'BOOLEAN', part: 'counts', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-code-block', bind: ['fill', 'overlay', 'stroke', 'radius', 'size'], layout: { direction: 'VERTICAL', previewWidth: 600 } },
      classFrame('header', 'root', '.muxui-code-block__header', { bind: ['fill', 'overlay', 'stroke', 'padding', 'gap'], align: 'CENTER' }),
      ...framedText('filename', 'header', '.muxui-code-block__filename'),
      { ...classFrame('counts', 'header', '.muxui-code-block__counts', { bind: ['gap'], align: 'CENTER' }), when: isDiff },
      ...classText('added-count', 'counts', '.muxui-code-block__added-count', { when: isDiff }),
      ...classText('removed-count', 'counts', '.muxui-code-block__removed-count', { when: isDiff }),
      ...iconButtonFrames('copy', 'header', '.muxui-code-block__copy', { when: copyable }),
      classFrame('copy-glyph', 'copy-icon', '.muxui-code-block__copy-icon', { bind: ['size'], align: 'CENTER', when: copyable }),
      classFrame('pre', 'root', '.muxui-code-block__pre', { bind: ['fill', 'padding'], direction: 'VERTICAL' }),
      { ...classFrame('code', 'pre', '.muxui-code-block__code', { direction: 'VERTICAL' }), name: 'Code content' },
      ...Array.from({ length: LINES }, (_, index) => lineParts(index + 1)).flat(),
    ],
    preview: [
      'mode=code,wrap=false,linenumbers=true,copyable=true,state=idle',
      'mode=diff,wrap=false,linenumbers=true,copyable=true,state=idle',
      'mode=code,wrap=true,linenumbers=false,copyable=false,state=idle',
      'mode=code,wrap=false,linenumbers=true,copyable=true,state=focus-visible',
    ],
    notes: [
      'The fixture shows four lines without a language, so each line is one text; a language would split lines into highlighted tokens.',
      'Diff mode compares a four-line before with an after that changes the first line and adds the last, and draws the last four lines of the listing.',
      'The library repeats Wrap, LineNumbers and Copyable as states on the default options; the record sets the same props for them. Copied is the copy button\'s own feedback after a press, which no prop sets, so it measures at rest.',
      'Line numbers are drawn by each number\'s ::before from a data attribute, which the record cannot read as text: the number frames are drawn empty.',
      'The file, copy and check glyphs are Foundations helpers in the library, which the generator does not plan. The copy IconButton is drawn as frames, as the library draws it.',
      'The CodeBlock fills its container; the component takes the library\'s 600px preview width.',
    ],
  }],
};
