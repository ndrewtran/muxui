import { framedText } from './shared/common.mjs';
import { groupParts, SIZE_AXIS, stateIs, tagParts } from './shared/fields.mjs';

const isInvalid = stateIs('invalid');
const isBelow = (variant) => variant.axes.tagPlacement === 'below';
// The states that set tags show two; the interactions on their own show the empty field.
const hasTags = (variant) => variant.props.defaultValue?.length > 0;
const TAGS = ['Tag 1', 'Tag 2'];
const [group, input, placeholder, outline] = groupParts('root', '.muxui-input-tags__group', '.muxui-input-tags__input', {
  // Inline tags take the placeholder's place.
  placeholder: (variant) => !hasTags(variant) || isBelow(variant),
});
const [slot, slotText, ...inlineTags] = tagParts('group', '.muxui-input-tags__tag', { when: (variant) => hasTags(variant) && !isBelow(variant) });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'input-tags',
  components: [{
    name: 'InputTags',
    component: 'InputTags.Root',
    axes: [SIZE_AXIS, { prop: 'tagPlacement', name: 'Placement' }],
    rest: 'empty',
    states: ['empty', 'idle', 'hovered', 'focus-visible', 'disabled', 'invalid', 'required', ['invalid', 'focus-visible'], ['tag', 'hovered'], ['tag', 'focus-visible']],
    semantics: { disabled: { disabled: true, defaultValue: TAGS }, invalid: { invalid: true, defaultValue: TAGS } },
    // `tag` adds the tags and moves the interaction to the first one (see stateTarget).
    scenarios: { idle: { defaultValue: TAGS }, required: { required: true, defaultValue: TAGS }, tag: { defaultValue: TAGS } },
    stateTarget: (variant) => (variant.state?.startsWith('tag-') ? '.muxui-input-tags__tag:nth-of-type(1)' : '.muxui-input-tags__group'),
    // Below the field, the library has no invalid focus or tag interaction states.
    exclude: (variant) => isBelow(variant) && ['invalid-focus-visible', 'tag-hovered', 'tag-focus-visible'].includes(variant.state),
    fixture: { label: 'Label', description: 'Description', errorMessage: 'Error', placeholder: 'Placeholder' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Tag content', type: 'SLOT', part: 'tag-1' },
      { name: 'Tag 2', type: 'TEXT', part: 'tag-2-text' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-input-tags', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 360 } },
      ...framedText('label', 'root', '.muxui-input-tags__label'),
      group,
      { ...slot, name: 'Tag content' },
      slotText,
      ...inlineTags,
      input,
      placeholder,
      outline,
      { id: 'tags-below', parent: 'root', name: 'muxui-input-tags__tags', node: 'FRAME', selector: '.muxui-input-tags__tags', bind: ['gap'], layout: { direction: 'HORIZONTAL' }, when: (variant) => hasTags(variant) && isBelow(variant) },
      ...tagParts('tags-below', '.muxui-input-tags__tag', { prefix: 'below-tag', when: (variant) => hasTags(variant) && isBelow(variant) }),
      // The error replaces the description while invalid.
      ...framedText('description', 'root', '.muxui-input-tags__description', { when: (variant) => !isInvalid(variant) }),
      ...framedText('error', 'root', '.muxui-input-tags__error', { when: isInvalid }),
    ],
    preview: ['size=md,tagPlacement=inline,state=empty', 'size=md,tagPlacement=inline,state=idle', 'size=md,tagPlacement=below,state=idle', 'size=md,tagPlacement=inline,state=invalid'],
    notes: [
      'The states that set tags show two (hovered and focus-visible add no props, so they show the empty field); inline, the tags sit in the group before the input and take the placeholder\'s place.',
      'The first inline tag is the Tag content slot; the second carries the Tag 2 text.',
      'The error replaces the description while the field is invalid, as React renders one supporting text.',
      'The field fills its container in CSS; the component takes the library\'s 360px preview width.',
    ],
  }],
};
