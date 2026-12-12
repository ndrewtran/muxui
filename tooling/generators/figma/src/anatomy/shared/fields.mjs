/*
 * Helpers the fields group's records share. A field in the library is a
 * vertical stack of a label, the control and a description, each text in a
 * frame named after its CSS class; the control's border is a "Focus outline"
 * frame over it, as the CSS draws it with an inset outline.
 */
import { framedText } from './common.mjs';

/** The library's field states: rest `idle`, then the interactions and the invalid compound. */
export const FIELD_STATES = Object.freeze(['idle', 'hovered', 'focused', 'disabled', 'invalid', ['invalid', 'focused']]);

/** Content axis: an empty control shows its placeholder, a filled one its value. */
export const contentAxis = (filled) => ({ name: 'Content', values: { empty: {}, filled } });
export const isEmpty = (variant) => variant.axes.content === 'empty';
export const isFilled = (variant) => variant.axes.content === 'filled';
export const isInvalid = (variant) => variant.state?.startsWith('invalid') ?? false;
/** Whether the state starts with one of `segments` (`open` matches `open-selected`). */
export const stateIs = (...segments) => (variant) => segments.some((segment) => variant.state === segment || (variant.state?.startsWith(`${segment}-`) ?? false));

/** The library's Size axis: sm, md, lg with md as the default variant's. */
export const SIZE_AXIS = Object.freeze({ prop: 'size', values: ['sm', 'md', 'lg'] });

/**
 * The control: its frame (named after its class), the placeholder when empty,
 * the value when filled, and the "Focus outline" frame that draws its outline.
 * `name` is the frame's layer name (the selector's last class by default),
 * `empty` and `filled` say when each text shows, `bind` replaces the frame's groups.
 */
export function controlParts(id, parent, selector, { name = selector.split(/[\s>]+/u).at(-1).replace(/^\./u, ''), empty = isEmpty, filled = isFilled, bind = ['fill', 'overlay', 'radius', 'padding', 'size', 'shadow'], outline = selector } = {}) {
  return [
    {
      id, parent, name, node: 'FRAME', selector, bind,
      layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true },
    },
    { id: 'placeholder', parent: id, node: 'TEXT', selector, pseudo: 'placeholder', bind: ['text'], when: empty },
    { id: 'value', parent: id, node: 'TEXT', selector, bind: ['text'], when: filled },
    { id: 'focus-outline', parent: id, name: 'Focus outline', node: 'FRAME', selector: outline, bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
  ];
}

/**
 * The label, description and error of a field, each a framed text named after
 * its class (`.muxui-field-label` and so on for the fields `fields.ts` renders).
 */
export function fieldTexts(parent, { label = '.muxui-field-label', description = '.muxui-field-description', error = '.muxui-field-error', errorWhen = isInvalid } = {}) {
  return {
    label: framedText('label', parent, label),
    description: framedText('description', parent, description),
    error: framedText('error', parent, error, { when: errorWhen }),
  };
}

/**
 * The field's component properties, by the library's names. `value`, `error`
 * and `placeholder` name their TEXT properties, or are false when the library
 * has none; each references the part of the same id (`error-text` for the error).
 */
export const fieldProperties = ({ value = 'Value', error = 'Error', placeholder = 'Placeholder' } = {}) => [
  { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
  { name: 'Label', type: 'TEXT', part: 'label-text' },
  ...(value ? [{ name: value, type: 'TEXT', part: 'value' }] : []),
  { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
  { name: 'Description', type: 'TEXT', part: 'description-text' },
  ...(error ? [{ name: error, type: 'TEXT', part: 'error-text' }] : []),
  ...(placeholder ? [{ name: placeholder, type: 'TEXT', part: 'placeholder' }] : []),
];

const layerName = (selector) => selector.split(/[\s>]+/u).at(-1).replace(/^\./u, '').replace(/:.*$/u, '');

/**
 * A wrapping group that draws the field's box around its tags and input (the
 * outline is the group's), as InputTags and TagSelect render it. Returns the
 * group, the input frame, the input's placeholder text and the outline, so a
 * record can put its tags between the group and the input.
 */
export function groupParts(parent, groupSelector, inputSelector, { placeholder = () => true } = {}) {
  return [
    { id: 'group', parent, name: layerName(groupSelector), node: 'FRAME', selector: groupSelector, bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true } },
    { id: 'input', parent: 'group', name: layerName(inputSelector), node: 'FRAME', selector: inputSelector, bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
    { id: 'placeholder', parent: 'input', node: 'TEXT', selector: inputSelector, pseudo: 'placeholder', bind: ['text'], when: placeholder },
    { id: 'focus-outline', parent: 'group', name: 'Focus outline', node: 'FRAME', selector: groupSelector, bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
  ];
}

/**
 * `count` tags selected by `selector` (found with `:nth-of-type`), each a frame
 * named after its class with its text, ids `<prefix>-<n>` and `<prefix>-<n>-text`.
 * `text` is the selector of a tag's text inside it, when the tag has more than text.
 */
export function tagParts(parent, selector, { count = 2, prefix = 'tag', when, text } = {}) {
  const gate = when ? { when } : {};
  return Array.from({ length: count }, (_, index) => {
    const at = `${selector}:nth-of-type(${index + 1})`;
    const id = `${prefix}-${index + 1}`;
    return [
      { id, parent, name: layerName(selector), node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
      { id: `${id}-text`, parent: id, node: 'TEXT', selector: text ? `${at} ${text}` : at, bind: ['text'], ...gate },
    ];
  }).flat();
}

/**
 * An open field's popup: the surface (`popup`), its list as the "Options"
 * slot (`list`), and `count` options (`option`, found with `:nth-child`),
 * each a frame with its text. The popup renders in a portal, so every
 * selector is scoped under `popup`; `when` gates all of them.
 */
export function popupParts({ parent, popup, list, option, count = 3, when }) {
  const gate = when ? { when } : {};
  const scoped = (selector) => `${popup} ${selector}`;
  return [
    { id: 'popup', parent, name: layerName(popup), node: 'FRAME', selector: popup, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'], layout: { direction: 'VERTICAL' }, ...gate },
    { id: 'options', parent: 'popup', name: 'Options', node: 'FRAME', selector: scoped(list), bind: ['gap', 'padding'], layout: { direction: 'VERTICAL' }, ...gate },
    ...Array.from({ length: count }, (_, index) => {
      const at = scoped(`${option}:nth-child(${index + 1})`);
      const id = `option-${index + 1}`;
      return [
        { id, parent: 'options', name: layerName(option), node: 'FRAME', selector: at, bind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' }, ...gate },
        { id: `${id}-text`, parent: id, node: 'TEXT', selector: at, bind: ['text'], ...gate },
      ];
    }).flat(),
  ];
}

/** The options a list fixture shows. */
export const OPTIONS = Object.freeze([{ id: 'one', label: 'Option 1' }, { id: 'two', label: 'Option 2' }, { id: 'three', label: 'Option 3' }]);

/** The library's slot-field states, in its order; the rest state is `empty` (its default variant). */
export const SLOT_FIELD_STATES = Object.freeze(['default', 'hovered', 'focus-visible', 'disabled', 'read-only', 'invalid', 'empty']);

/**
 * The label, then the input as the "Input" slot, then the description and
 * error as the "Description content" and "Error content" slots, as the library
 * draws DateField, TimeField and ColorField. `inputParts` are the input's
 * children (the outline is added last); the slots' frames are the parts
 * `input`, `description` and `error`.
 */
export function slotFieldParts({ input, inputBind, inputParts }) {
  const texts = fieldTexts('root');
  const [description, descriptionText] = texts.description;
  const [error, errorText] = texts.error;
  return [
    ...texts.label,
    { id: 'input', parent: 'root', name: 'Input', node: 'FRAME', selector: input, bind: inputBind, layout: { direction: 'HORIZONTAL', align: 'CENTER', centerInMinHeight: true } },
    ...inputParts,
    { id: 'focus-outline', parent: 'input', name: 'Focus outline', node: 'FRAME', selector: input, bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
    { ...description, name: 'Description content' },
    descriptionText,
    { ...error, name: 'Error content' },
    errorText,
  ];
}

/** The slot fields' component properties, by the library's names. */
export const SLOT_FIELD_PROPERTIES = Object.freeze([
  { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
  { name: 'Label', type: 'TEXT', part: 'label-text' },
  { name: 'Input', type: 'SLOT', part: 'input' },
  { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
  { name: 'Description content', type: 'SLOT', part: 'description' },
  { name: 'Show error', type: 'BOOLEAN', part: 'error', default: true },
  { name: 'Error content', type: 'SLOT', part: 'error' },
]);

/**
 * A date or time field's record: the input's `count` segments (literals
 * included), each a frame with its text, except the `empty` segments (by
 * index), which have no text. `value` is the default state's value.
 */
export function segmentField({ family, name, value, count, empty = [], notes }) {
  const segment = (index) => `.muxui-date-segment:nth-child(${index + 1})`;
  return {
    family,
    components: [{
      name,
      component: name,
      axes: [SIZE_AXIS],
      rest: 'empty',
      states: SLOT_FIELD_STATES,
      semantics: { disabled: { disabled: true }, 'read-only': { readOnly: true }, invalid: { invalid: true } },
      scenarios: { default: { defaultValue: value } },
      stateTarget: '.muxui-date-input',
      fixture: { label: 'Label', description: 'Description', errorMessage: 'Error' },
      properties: [...SLOT_FIELD_PROPERTIES],
      parts: [
        { id: 'root', node: 'FRAME', selector: `.muxui-${family}`, bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
        ...slotFieldParts({
          input: '.muxui-date-input',
          inputBind: ['fill', 'overlay', 'radius', 'padding', 'gap', 'size', 'shadow'],
          inputParts: Array.from({ length: count }, (_, index) => [
            { id: `segment-${index + 1}`, parent: 'input', name: 'muxui-date-segment', node: 'FRAME', selector: segment(index), bind: ['fill', 'radius', 'padding', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
            ...(empty.includes(index) ? [] : [{ id: `segment-${index + 1}-text`, parent: `segment-${index + 1}`, node: 'TEXT', selector: segment(index), bind: ['text'] }]),
          ]).flat(),
        }),
      ],
      preview: ['size=md,state=empty', 'size=md,state=default', 'size=md,state=focus-visible', 'size=md,state=invalid', 'size=md,state=disabled'],
      notes: [
        `The input is the Input slot; it holds the ${count} segments (literals included) of a ${name === 'DateField' ? 'date' : 'time'} in the locale the measurement pins, each a frame with its text.`,
        'The description and error are the Description content and Error content slots, as the library draws them.',
        'The field is as wide as its content (max-content), so the component hugs it.',
        ...notes,
      ],
    }],
  };
}
