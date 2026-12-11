import type {
  AutocompleteOwnProps,
  CheckboxGroupOwnProps,
  ControlSize,
  DateFieldOwnProps,
  DatePickerOwnProps,
  DateRangePickerOwnProps,
  FieldValidationProps,
  MuxUIAccessibleName,
  NumberFieldOwnProps,
  SearchFieldOwnProps,
  SwitchOwnProps,
  TextFieldOwnProps,
  TimeFieldOwnProps,
} from '../generated/fields.js';
import type { CheckboxFieldRootProps } from '../generated/checkbox-field.js';
import type { ColorFieldOwnProps } from '../generated/color-field.js';
import type { ComboBoxOwnProps } from '../generated/combo-box.js';
import type { InputRootProps } from '../generated/input.js';
import type { PaymentInputRootProps } from '../generated/payment-input.js';
import type { RadioFieldRootProps } from '../generated/radio-field.js';
import type { RadioGroupOwnProps } from '../generated/radio-group.js';
import type { SelectOwnProps } from '../generated/select.js';
import type { SliderOwnProps } from '../generated/slider.js';
import type { SwitchFieldRootProps } from '../generated/switch-field.js';
import type { TextAreaRootProps } from '../generated/text-area.js';
import type { ToggleButtonGroupOwnProps } from '../generated/toggle-button-group.js';
import type { TokenFieldOwnProps } from '../generated/token-field.js';

// The fields, the field families and the control families restate the members they share, because the catalog's
// grammar lets a type list its members and nothing else. The pins below keep each copy equal to the shared member,
// so one cannot drift from the rest. Each group's names carry its own prefix, so a drifted copy only fails its own pin.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Expect<T extends true> = T;

type NameArm = Extract<MuxUIAccessibleName, { label: unknown }>;
type PinsMembers<Props extends { [Member in Members]?: unknown }, Members extends keyof FieldValidationProps> =
  Same<Pick<Props, Members>, Pick<FieldValidationProps, Members>>;

// ---- the fields ---------------------------------------------------------------------------------------------------

// Each field's OwnProps restates the members every field shares. These pins keep the thirteen copies equal to
// FieldValidationProps and the shared size and label types.
type Shared = 'description' | 'errorMessage' | 'disabled' | 'readOnly' | 'required' | 'invalid';

type PinsSharedMembers<Props extends { [Member in Shared | 'size' | 'label']?: unknown }> =
  Same<Pick<Props, Shared>, Pick<FieldValidationProps, Shared>> extends true
    ? Same<Props['size'], FieldValidationProps['size']> extends true
      ? Same<Props['label'], NameArm['label'] | undefined>
      : false
    : false;

export type FieldPins = [
  Expect<PinsSharedMembers<TextFieldOwnProps>>,
  Expect<PinsSharedMembers<SearchFieldOwnProps>>,
  Expect<PinsSharedMembers<NumberFieldOwnProps>>,
  Expect<PinsSharedMembers<CheckboxGroupOwnProps>>,
  Expect<PinsSharedMembers<SwitchOwnProps>>,
  Expect<PinsSharedMembers<DateFieldOwnProps>>,
  Expect<PinsSharedMembers<TimeFieldOwnProps>>,
  Expect<PinsSharedMembers<DatePickerOwnProps>>,
  Expect<PinsSharedMembers<DateRangePickerOwnProps>>,
  Expect<PinsSharedMembers<AutocompleteOwnProps>>,
  Expect<PinsSharedMembers<ColorFieldOwnProps>>,
  Expect<PinsSharedMembers<ComboBoxOwnProps>>,
  Expect<PinsSharedMembers<SelectOwnProps>>,
  // The size is the shared ControlSize, whether a family names it or writes its three values out.
  Expect<Same<NonNullable<CheckboxGroupOwnProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<AutocompleteOwnProps['size']>, ControlSize>>,
];

// A copy that drifts from the shared member fails the pin.
type FieldDriftedInvalid = Omit<TextFieldOwnProps, 'invalid'> & { invalid?: string };
type FieldDriftedSize = Omit<TextFieldOwnProps, 'size'> & { size?: 'sm' | 'md' };
type FieldDriftedLabel = Omit<TextFieldOwnProps, 'label'> & { label?: string };
// @ts-expect-error The shared invalid member is a boolean.
export type FieldDriftedInvalidPin = Expect<PinsSharedMembers<FieldDriftedInvalid>>;
// @ts-expect-error The shared size is ControlSize.
export type FieldDriftedSizePin = Expect<PinsSharedMembers<FieldDriftedSize>>;
// @ts-expect-error The shared label is the accessible name's label.
export type FieldDriftedLabelPin = Expect<PinsSharedMembers<FieldDriftedLabel>>;

// ---- the field families -------------------------------------------------------------------------------------------

export type FieldFamilyPins = [
  Expect<PinsMembers<InputRootProps, 'disabled' | 'readOnly' | 'required' | 'invalid'>>,
  Expect<PinsMembers<TextAreaRootProps, 'disabled' | 'readOnly' | 'required' | 'invalid'>>,
  Expect<PinsMembers<PaymentInputRootProps, 'disabled' | 'readOnly' | 'required' | 'invalid'>>,
  Expect<PinsMembers<CheckboxFieldRootProps, 'disabled' | 'readOnly' | 'required' | 'invalid'>>,
  Expect<PinsMembers<SwitchFieldRootProps, 'disabled' | 'readOnly' | 'required' | 'invalid'>>,
  // A RadioField takes no read-only flag: the group owns it.
  Expect<PinsMembers<RadioFieldRootProps, 'disabled' | 'required' | 'invalid'>>,
  // The size is the shared ControlSize, written out as its three values.
  Expect<Same<NonNullable<InputRootProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<TextAreaRootProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<PaymentInputRootProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<CheckboxFieldRootProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<SwitchFieldRootProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<RadioFieldRootProps['size']>, ControlSize>>,
];

// A copy that drifts from the shared member fails the pin.
type FieldFamilyDriftedInvalid = Omit<InputRootProps, 'invalid'> & { invalid?: string };
type FieldFamilyDriftedSize = Omit<RadioFieldRootProps, 'size'> & { size?: 'sm' | 'md' };
// @ts-expect-error The shared invalid member is a boolean.
export type FieldFamilyDriftedInvalidPin = Expect<PinsMembers<FieldFamilyDriftedInvalid, 'invalid'>>;
// @ts-expect-error The shared size is ControlSize.
export type FieldFamilyDriftedSizePin = Expect<Same<NonNullable<FieldFamilyDriftedSize['size']>, ControlSize>>;

// ---- the control families -----------------------------------------------------------------------------------------

// A control family is pinned only on the members it exposes: none of them takes FieldValidationProps whole, so none
// is intersected with it.
type PinsLabel<Props extends { label?: unknown }> = Same<Props['label'], NameArm['label'] | undefined>;

export type ControlPins = [
  Expect<PinsLabel<RadioGroupOwnProps>>,
  Expect<PinsMembers<RadioGroupOwnProps, 'errorMessage' | 'disabled' | 'readOnly' | 'required' | 'invalid'>>,
  Expect<PinsLabel<SliderOwnProps>>,
  Expect<PinsMembers<SliderOwnProps, 'disabled' | 'readOnly'>>,
  Expect<PinsLabel<TokenFieldOwnProps>>,
  Expect<PinsMembers<TokenFieldOwnProps, 'disabled' | 'readOnly'>>,
  Expect<PinsMembers<ToggleButtonGroupOwnProps, 'disabled'>>,
  // The size is the shared ControlSize, written out as its three values.
  Expect<Same<NonNullable<RadioGroupOwnProps['size']>, ControlSize>>,
  Expect<Same<NonNullable<ToggleButtonGroupOwnProps['size']>, ControlSize>>,
];

// A copy that drifts from the shared member fails the pin.
type ControlDriftedDisabled = Omit<SliderOwnProps, 'disabled'> & { disabled?: string };
type ControlDriftedLabel = Omit<SliderOwnProps, 'label'> & { label?: string };
type ControlDriftedSize = Omit<ToggleButtonGroupOwnProps, 'size'> & { size?: 'sm' | 'md' };
type ControlDriftedInvalid = Omit<RadioGroupOwnProps, 'invalid'> & { invalid?: string };
// @ts-expect-error The shared invalid member is a boolean.
export type ControlDriftedInvalidPin = Expect<PinsMembers<ControlDriftedInvalid, 'invalid'>>;
// @ts-expect-error The shared disabled member is a boolean.
export type ControlDriftedDisabledPin = Expect<PinsMembers<ControlDriftedDisabled, 'disabled' | 'readOnly'>>;
// @ts-expect-error The shared label is the accessible name's label.
export type ControlDriftedLabelPin = Expect<PinsLabel<ControlDriftedLabel>>;
// @ts-expect-error The shared size is ControlSize.
export type ControlDriftedSizePin = Expect<Same<NonNullable<ControlDriftedSize['size']>, ControlSize>>;
