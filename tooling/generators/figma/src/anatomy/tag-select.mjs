import { framedText } from './shared/common.mjs';
import { groupParts, SIZE_AXIS, stateIs, tagParts } from './shared/fields.mjs';

const isInvalid = stateIs('invalid');
// The states that select options show two tags; the interactions on their own show the empty field.
const hasTags = (variant) => variant.props.defaultSelectedKeys?.length > 0;
const SELECTED = ['one', 'two'];
const [group, input, placeholder, outline] = groupParts('combobox', '.muxui-tag-select__group', '.muxui-tag-select__input', { placeholder: (variant) => !hasTags(variant) });
const tags = tagParts('group', '.muxui-tag-select__tag', { when: hasTags, text: '.muxui-tag-select__tag-text' });
const removeButton = (index) => ({
  id: `remove-${index}`, parent: `tag-${index}`, name: 'muxui-tag-select__tag-remove', node: 'FRAME', selector: `.muxui-tag-select__tag:nth-of-type(${index}) .muxui-tag-select__tag-remove`,
  bind: ['fill', 'overlay', 'radius', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, when: hasTags,
});

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'tag-select',
  components: [{
    name: 'TagSelect',
    component: 'TagSelect.Root',
    axes: [SIZE_AXIS],
    rest: 'idle',
    states: ['idle', 'selected', 'hovered', 'focus-visible', 'disabled', 'invalid', 'required', 'open', ['invalid', 'focus-visible'], ['remove', 'hovered'], ['remove', 'focus-visible']],
    semantics: {
      selected: { defaultSelectedKeys: SELECTED },
      disabled: { disabled: true, defaultSelectedKeys: SELECTED },
      invalid: { invalid: true, defaultSelectedKeys: SELECTED },
    },
    // `remove` adds the tags and moves the interaction to the first tag's remove button (see stateTarget).
    // No prop opens the list (it opens on focus or typing), so `open` renders the closed field.
    scenarios: { required: { required: true, defaultSelectedKeys: SELECTED }, open: {}, remove: { defaultSelectedKeys: SELECTED } },
    stateTarget: (variant) => (variant.state?.startsWith('remove-') ? '.muxui-tag-select__tag:nth-of-type(1) .muxui-tag-select__tag-remove' : '.muxui-tag-select__group'),
    fixture: {
      label: 'Label',
      description: 'Description',
      errorMessage: 'Error',
      placeholder: 'Placeholder',
      items: [{ id: 'one', label: 'Option 1' }, { id: 'two', label: 'Option 2' }, { id: 'three', label: 'Option 3' }],
    },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Placeholder', type: 'TEXT', part: 'placeholder' },
      { name: 'Selected tag 1', type: 'TEXT', part: 'tag-1-text' },
      { name: 'Selected tag 2', type: 'TEXT', part: 'tag-2-text' },
      { name: 'Show remove button', type: 'BOOLEAN', part: ['remove-1', 'remove-2'], default: true },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description', type: 'TEXT', part: 'description-text' },
      { name: 'Error message', type: 'TEXT', part: 'error-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-tag-select', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 360 } },
      ...framedText('label', 'root', '.muxui-tag-select__label'),
      { id: 'combobox', parent: 'root', name: 'muxui-tag-select__combobox', node: 'FRAME', selector: '.muxui-tag-select__combobox', bind: ['size'], layout: { direction: 'VERTICAL' } },
      group,
      ...tags.slice(0, 2),
      removeButton(1),
      ...tags.slice(2),
      removeButton(2),
      input,
      placeholder,
      outline,
      // The error replaces the description while invalid.
      ...framedText('description', 'root', '.muxui-tag-select__description', { when: (variant) => !isInvalid(variant) }),
      ...framedText('error', 'root', '.muxui-tag-select__error', { when: isInvalid }),
    ],
    preview: ['size=md,state=idle', 'size=md,state=selected', 'size=md,state=remove-hovered', 'size=md,state=invalid', 'size=md,state=disabled'],
    notes: [
      'Selected options show as tags before the input, each with its text and a remove button; the remove icon is a Foundations helper, left out. Hovered and focus-visible add no props, so they show the empty field.',
      'The open list is not drawn: TagSelect opens on focus or typing, and no prop opens it for a fixture.',
      'The error replaces the description while the field is invalid, as React renders one supporting text.',
      'The field fills its container in CSS; the component takes the library\'s 360px preview width.',
    ],
  }],
};
