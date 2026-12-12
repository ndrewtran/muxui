import { framedText } from './shared/common.mjs';
import { classFrame, classText, iconButtonFrames } from './shared/scenarios.mjs';

const isEmpty = (variant) => variant.state !== 'filled';
const hasAttachments = (variant) => variant.state === 'attachments';
const isInvalid = (variant) => variant.state === 'invalid';
const isPending = (variant) => variant.state === 'pending';
const field = '.muxui-prompt-composer__field';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'prompt-composer',
  components: [{
    name: 'PromptComposer',
    component: 'PromptComposer',
    axes: [],
    // An empty composer is the library's rest state.
    rest: 'empty',
    states: ['empty', 'filled', 'hovered', 'focus-visible', 'attachments', 'pending', 'disabled', 'invalid', 'sources', 'commands', 'model-menu-open'],
    semantics: { pending: { pending: true, onStop: '$noop' }, disabled: { disabled: true } },
    scenarios: {
      filled: { defaultValue: 'Message' },
      attachments: { attachments: [{ id: 'brief', label: 'brief.pdf' }, { id: 'notes', label: 'notes.md' }], onRemoveAttachment: '$noop' },
      invalid: { error: 'Error message' },
      // The suggestions and the model menu open from typing and pressing, which no prop sets: the fixture draws them closed.
      sources: { sources: [{ id: 'docs', label: 'Docs' }] },
      commands: { commands: [{ id: 'summarise', label: 'Summarise' }] },
      'model-menu-open': {},
    },
    stateTarget: (variant) => (variant.state === 'focus-visible' ? '.muxui-prompt-composer__input' : '.muxui-prompt-composer'),
    fixture: { inputLabel: 'Message', inputProps: { placeholder: 'Placeholder' }, onSubmit: '$noop', onFilesSelected: '$noop', models: [{ id: 'fast', label: 'Fast' }, { id: 'deep', label: 'Deep' }], onModelChange: '$noop' },
    properties: [
      { name: 'Show attach', type: 'BOOLEAN', part: 'attach', default: true },
      { name: 'Message', type: 'TEXT', part: 'value' },
      { name: 'Show model picker', type: 'BOOLEAN', part: 'model', default: true },
      { name: 'Model label', type: 'TEXT', part: 'model-value-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
      { name: 'Attachments', type: 'SLOT', part: 'attachments' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-prompt-composer', bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'VERTICAL', previewWidth: 640 } },
      { ...classFrame('attachments', 'root', '.muxui-prompt-composer__attachments', { bind: ['padding', 'gap'], align: 'CENTER', when: hasAttachments }), name: 'Attachments' },
      ...[1, 2].flatMap((index) => {
        const at = `.muxui-prompt-composer__attachment:nth-child(${index})`;
        return [
          classFrame(`attachment-${index}`, 'attachments', at, { bind: ['stroke', 'radius', 'padding'], align: 'CENTER', when: hasAttachments }),
          ...classText(`attachment-${index}-label`, `attachment-${index}`, `${at} .muxui-prompt-composer__attachment-label`, { when: hasAttachments }),
          ...iconButtonFrames(`attachment-${index}-remove`, `attachment-${index}`, `${at} .muxui-icon-button`, { label: false, when: hasAttachments }),
        ];
      }),
      classFrame('field', 'root', field, { bind: ['padding', 'gap'], align: 'MAX' }),
      ...iconButtonFrames('attach', 'field', `${field} > .muxui-prompt-composer__button`, { label: false }),
      { id: 'input', parent: 'field', name: 'muxui-prompt-composer__input', node: 'FRAME', selector: '.muxui-prompt-composer__input', bind: ['fill', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'placeholder', parent: 'input', node: 'TEXT', selector: '.muxui-prompt-composer__input', pseudo: 'placeholder', bind: ['text'], when: isEmpty },
      { id: 'value', parent: 'input', node: 'TEXT', selector: '.muxui-prompt-composer__input', bind: ['text'], when: (variant) => !isEmpty(variant) },
      classFrame('controls', 'field', '.muxui-prompt-composer__controls', { bind: ['gap'], align: 'CENTER' }),
      // The model picker is a Select, drawn as frames as the library draws it; its trigger's border is an inset outline.
      classFrame('model', 'controls', '.muxui-prompt-composer__model', { bind: ['gap'], direction: 'VERTICAL', name: 'muxui-select' }),
      classFrame('model-trigger', 'model', '.muxui-prompt-composer__model .muxui-select__trigger', { bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size'], align: 'CENTER' }),
      ...classText('model-value', 'model-trigger', '.muxui-prompt-composer__model .muxui-select__value'),
      { id: 'model-outline', parent: 'model-trigger', name: 'Focus outline', node: 'FRAME', selector: '.muxui-prompt-composer__model .muxui-select__trigger', bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      // Send, or Stop while pending.
      ...iconButtonFrames('send', 'controls', '.muxui-prompt-composer__send', { label: false }),
      ...framedText('error', 'root', '.muxui-prompt-composer__error', { when: isInvalid }),
    ],
    preview: ['state=empty', 'state=filled', 'state=attachments', 'state=pending', 'state=invalid'],
    notes: [
      'The fixture renders the attach button, the textarea, a model picker of two models and the send button; pending swaps send for stop.',
      'The suggestion list opens only while a source (@) or command (/) is being typed, and the model menu only on a press: no prop opens either, so the sources, commands and model-menu-open states draw them closed and the record has no Suggestions slot yet.',
      'The attach, send, stop and remove buttons and the model Select are drawn as frames, as the library draws them; their glyphs are Foundations helpers in the library, which the generator does not plan.',
      'The composer fills its container; the component takes the library\'s 640px preview width.',
    ],
  }],
};
