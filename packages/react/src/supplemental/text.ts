import React from 'react';
import type { ComponentPropsWithoutRef, ForwardRefExoticComponent, ReactElement, RefAttributes } from 'react';
import {
  Text as AriaText,
  TextContext as AriaTextContext,
  DEFAULT_SLOT as ARIA_DEFAULT_SLOT,
} from 'react-aria-components';
import type { TextProps as AriaTextProps } from 'react-aria-components';
import { h, cx } from './part-utils.ts';

export type TextVariant = 'display' | 'heading' | 'title' | 'label' | 'body' | 'expressive' | 'mono';
export type TextSize = 'xs' | 'sm' | 'md' | 'lg';
export type TextColor = 'default' | 'muted';
export type TextElement = 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'div' | 'label';

/** The variant and size a Text takes together: the display roles have no extra-small size. */
export type TextVisualProps =
  | { variant?: 'body'; size?: TextSize }
  | { variant: 'display' | 'heading' | 'title'; size?: Exclude<TextSize, 'xs'> }
  | { variant: 'label' | 'expressive' | 'mono'; size?: TextSize };

/**
 * The props Mux UI defines for Text; the catalog's web.react API is derived from this type (Decision 0031).
 * It is generic over the element Text renders, as the public type is, and the catalog records `as` at its
 * constraint. The public type states `variant` and `size` as the arms of TextVisualProps, which together
 * take every value these two take.
 */
type TextOwnProps<T extends TextElement = 'span'> = {
  /** The typographic role: its size and weight. Body when left out, except in the label or description of a Menu or ListBox item, or an item of a family built on them such as Select or ComboBox: there a Text other than a heading, left without a variant and size, takes the item's type. */
  variant?: TextVariant;
  /** The size within the role, md when left out. The display roles (display, heading, title) have no extra-small size. */
  size?: TextSize;
  /** The text colour: the default, or the muted tone. Text that takes an item's type keeps the item's colour by default. */
  color?: TextColor;
  /** The element Text renders. */
  as?: T;
  /** Cuts a line that does not fit short with an ellipsis. */
  truncate?: boolean;
};

export type TextProps<T extends TextElement = 'span'> = Omit<ComponentPropsWithoutRef<T>, 'as' | 'className' | 'color' | 'size' | 'variant'> & TextVisualProps & Pick<TextOwnProps<T>, 'as' | 'color' | 'truncate'> & {
  className?: string;
};

export interface TextComponent {
  <T extends TextElement = 'span'>(props: TextProps<T> & RefAttributes<HTMLElementTagNameMap[T]>): ReactElement | null;
}

const TEXT_VARIANTS: ReadonlySet<TextVariant> = new Set(['display', 'heading', 'title', 'label', 'body', 'expressive', 'mono']);
const TEXT_SIZES: Readonly<Record<TextVariant, ReadonlySet<TextSize>>> = Object.freeze({
  display: new Set<TextSize>(['sm', 'md', 'lg']),
  heading: new Set<TextSize>(['sm', 'md', 'lg']),
  title: new Set<TextSize>(['sm', 'md', 'lg']),
  label: new Set<TextSize>(['xs', 'sm', 'md', 'lg']),
  body: new Set<TextSize>(['xs', 'sm', 'md', 'lg']),
  expressive: new Set<TextSize>(['xs', 'sm', 'md', 'lg']),
  mono: new Set<TextSize>(['xs', 'sm', 'md', 'lg']),
});
const TEXT_COLORS: ReadonlySet<TextColor> = new Set(['default', 'muted']);
const TEXT_ELEMENTS: ReadonlySet<TextElement> = new Set(['p', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'label']);
const HEADING_ELEMENTS: ReadonlySet<TextElement> = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

type TextSlotContext = { slots?: Record<string | symbol, unknown> } | null | undefined;

// An unslotted Text joins a context's default slot (ListBoxItem and MenuItem
// map it to the item label). Contexts with only named slots, such as field
// labels and descriptions, would throw, so it opts out of those instead.
function resolveTextSlot(context: TextSlotContext, slot: string | undefined) {
  if (slot !== undefined) return slot;
  return context?.slots && !(ARIA_DEFAULT_SLOT in context.slots) ? null : undefined;
}

// Whether the slot is a Menu or ListBox item's label or description, which take the item's type. Only
// those items, which Select, ComboBox, Autocomplete, CommandPalette, TagSelect, MultiSelect and Virtualizer
// render too, give React Aria's TextContext a label slot beside the default one; a GridList, Tree,
// Dialog or Toast context has a default and a description slot alone, and a field's has no default.
function isItemTextSlot(context: TextSlotContext, slot: string | null | undefined) {
  const slots = context?.slots;
  return !!slots && 'label' in slots && ARIA_DEFAULT_SLOT in slots && (slot === undefined || slot === 'label' || slot === 'description');
}

function normalizeTextOption<Value extends string>(value: string | undefined, allowed: ReadonlySet<Value>, option: string): Value {
  if (!allowed.has(value as Value)) throw new TypeError(`Text ${option} must be one of: ${[...allowed].join(', ')}.`);
  return value as Value;
}

// The props the function reads include RAC's implementation-only elementType, which it drops and the public type omits.
type TextRootProps = TextProps<TextElement> & { elementType?: unknown };

/** Apply a canonical Mux typography role while keeping the native host and RAC slot contract. */
const TextRoot: ForwardRefExoticComponent<TextRootProps & RefAttributes<HTMLElement>> = React.forwardRef<HTMLElement, TextRootProps>(function Text({
  // Each role prop is bound twice: as given, which tells an explicit role from none, then with its default, the one
  // extraction reads (the last binding of a name).
  variant: givenVariant,
  size: givenSize,
  variant = 'body',
  size = 'md',
  color = 'default',
  as = 'span',
  truncate = false,
  className,
  elementType: _elementType,
  ...props
}, ref) {
  const resolvedVariant = normalizeTextOption(variant, TEXT_VARIANTS, 'variant');
  const resolvedSize = normalizeTextOption(size, TEXT_SIZES[resolvedVariant], 'size');
  const resolvedColor = normalizeTextOption(color, TEXT_COLORS, 'color');
  const resolvedElement = normalizeTextOption(as, TEXT_ELEMENTS, 'as');
  const textContext = React.useContext(AriaTextContext) as TextSlotContext;
  const slot = resolveTextSlot(textContext, props.slot);
  // An item's label or description given no variant or size sets no role class, so it inherits the item's
  // font size, line height and colour, focused and disabled included. The muted colour still applies. A heading
  // keeps its role: without the class, the base heading rules would give it heading type in the item.
  const followsItem = givenVariant === undefined && givenSize === undefined && !HEADING_ELEMENTS.has(resolvedElement)
    && isItemTextSlot(textContext, slot);
  return h(AriaText, {
    ...(props as AriaTextProps),
    ref,
    // null opts out of a context's slots, which the props type of the attribute does not admit.
    slot: slot as AriaTextProps['slot'],
    elementType: resolvedElement,
    className: cx(
      'muxui-text',
      !followsItem && `muxui-text--${resolvedVariant}-${resolvedSize}`,
      resolvedColor !== 'default' && `muxui-text--${resolvedColor}`,
      truncate && 'muxui-text--truncate',
      className,
    ),
  });
});

TextRoot.displayName = 'Text';

// The public type is a generic call signature, which a forwardRef component does not have.
export const Text: TextComponent = TextRoot as unknown as TextComponent;
