import React from 'react';
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  ForwardRefExoticComponent,
  MouseEvent,
  ReactNode,
  RefAttributes,
} from 'react';
import { AriaButton } from './substrate.ts';
import { withHostAttributes } from './control-utils.ts';
import type { ButtonProps as AriaButtonProps, PressEvent } from 'react-aria-components';

export type ButtonPointerType = 'mouse' | 'pen' | 'touch' | 'keyboard' | 'virtual' | undefined;

/** The visual recipes Button and IconButton share. */
export type ButtonVariant = 'primary' | 'neutral' | 'ghost' | 'danger' | 'danger-neutral' | 'danger-ghost' | 'inverse';

/** The control sizes Button and IconButton share. */
export type ButtonSize = 'sm' | 'md' | 'lg';

/** What `onActivate` reports for one activation. */
export interface ButtonActivationEvent {
  readonly type: 'activate';
  readonly pointerType: ButtonPointerType;
  readonly target: HTMLButtonElement;
}

/**
 * The props Mux UI defines for Button; the catalog's web.react API is derived
 * from this interface (Decision 0031).
 */
export interface ButtonOwnProps {
  /** Applies the native disabled attribute: the Button is neither focusable nor activatable. */
  disabled?: boolean;
  /** Marks an action in flight: the Button shows a spinner, stays focusable, and does not activate. */
  pending?: boolean;
  /** Keeps the label visible beside the spinner while pending. */
  showTextWhileLoading?: boolean;
  /** The visual recipe, chosen by the action's emphasis and consequence. */
  variant?: ButtonVariant;
  /** The control size. */
  size?: ButtonSize;
  /** Requests the Button's one immediate action. */
  onActivate?: (event: ButtonActivationEvent) => void;
  /** An icon before the label, hidden from assistive technology. */
  icon?: ReactNode;
  /** A decorative icon after the label, such as a chevron. Hidden when square. */
  trailingIcon?: ReactNode;
  /** Squares the Button to IconButton's size, its label clipped but still its name: `square` always, `narrow` on a viewport 30rem wide or narrower. Requires `icon` and label children. */
  iconOnly?: 'narrow' | 'square';
}

/**
 * Button's props: its own props and the native button attributes it passes through. `iconOnly` is
 * left out: Button's own type adds it with the `icon` and label it requires.
 */
export interface ButtonProps extends Omit<ButtonOwnProps, 'iconOnly'>, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className' | 'disabled' | 'onClick' | 'style'> {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

// An icon-only Button needs the icon it keeps and the label that names it. The arm requires both as
// ReactNode, the type the API derives; Button refuses, when it renders, either one that renders nothing. Each arm
// spells its own members, since a library that re-exports Button must name them through the package's exports. The text
// arm types iconOnly `undefined`, not `never`, so `iconOnly={compact ? 'square' : undefined}` compiles under exactOptionalPropertyTypes.
type ButtonIconOnlyForms =
  | { iconOnly?: undefined }
  | { iconOnly: 'narrow' | 'square'; icon: ReactNode; children: ReactNode };

/** Button's own type: ButtonProps, with the icon-only forms. */
type ButtonComponentProps = ButtonProps & ButtonIconOnlyForms;

// Records keyed by the prop types, so a value added to a type must be added here too.
const BUTTON_VARIANTS: Readonly<Record<ButtonVariant, true>> = {
  primary: true, neutral: true, ghost: true, danger: true, 'danger-neutral': true, 'danger-ghost': true, inverse: true,
};
const BUTTON_SIZES: Readonly<Record<ButtonSize, true>> = { sm: true, md: true, lg: true };
const BUTTON_ICON_ONLY: Readonly<Record<NonNullable<ButtonOwnProps['iconOnly']>, true>> = { narrow: true, square: true };

const subscribeToNothing = () => () => {};

/**
 * DOM button props that keep a pending submit button from submitting its form, or `undefined`
 * when `pending` and `type` do not call for them. Spread them onto the rendered `<button>` of
 * a React Aria Button (Button and Card.Button) after its own DOM props.
 */
export function usePendingSubmitProps(pending: boolean | undefined, type: ButtonHTMLAttributes<HTMLButtonElement>['type']) {
  // React Aria renders a pending submit Button as type=button, but a form with one text field
  // still submits on Enter when it has no submit button. Keep type=submit so Enter clicks this
  // Button, and cancel that click along with any other click on it. A script's
  // form.requestSubmit(button) fires no click and is application code, so it is not blocked.
  // Server markup has no click handler until hydration, so a pending submit Button is natively
  // disabled until then: it cannot be clicked, and a disabled default button makes Enter submit
  // nothing. False while hydrating and true for client-only renders, so hydration finds the same markup.
  const hydrated = React.useSyncExternalStore(subscribeToNothing, () => true, () => false);
  if (!pending || type !== 'submit') return undefined;
  return {
    type: 'submit' as const,
    onClick: (event: MouseEvent<HTMLButtonElement>) => event.preventDefault(),
    ...(hydrated ? {} : { disabled: true }),
  };
}

// Whether React renders the node as nothing: nullish, a boolean, or only whitespace. Elements count as content,
// since a component's text cannot be read before it renders.
const rendersNothing = (node: ReactNode): boolean => React.Children.toArray(node)
  .every((child) => typeof child === 'string' && child.trim().length === 0);

// Untyped callers can pass anything; Object.hasOwn alone would coerce ['primary'] or a String object to a key.
function assertButtonOption(name: string, value: unknown, allowed: Readonly<Record<string, true>>) {
  if (typeof value !== 'string' || !Object.hasOwn(allowed, value)) {
    throw new TypeError(`Button ${name} must be one of: ${Object.keys(allowed).join(', ')}`);
  }
}

/**
 * Mux UI's Button is an immediate-action control. The React Aria primitive is
 * deliberately kept behind this boundary so the public package can replace
 * its substrate without changing the MuxUI contract.
 */
export const Button: ForwardRefExoticComponent<ButtonComponentProps & RefAttributes<HTMLButtonElement>> = React.forwardRef<HTMLButtonElement, ButtonComponentProps>(function Button({
  children,
  icon,
  trailingIcon,
  iconOnly,
  className,
  disabled,
  pending,
  showTextWhileLoading = false,
  variant = 'primary',
  size = 'md',
  onActivate,
  type = 'button',
  'aria-busy': ariaBusy,
  ...props
}, ref) {
  assertButtonOption('variant', variant, BUTTON_VARIANTS);
  assertButtonOption('size', size, BUTTON_SIZES);
  if (iconOnly !== undefined) {
    assertButtonOption('iconOnly', iconOnly, BUTTON_ICON_ONLY);
    if (rendersNothing(icon) || rendersNothing(children)) {
      throw new TypeError(`Button with iconOnly="${iconOnly}" requires an icon and non-empty label children.`);
    }
    // The square has no room for the label beside the spinner.
    if (showTextWhileLoading) throw new TypeError(`Button with iconOnly="${iconOnly}" cannot showTextWhileLoading.`);
  }

  const handlePress = (event: PressEvent) => {
    const activation: ButtonActivationEvent = {
      type: 'activate',
      pointerType: event.pointerType,
      // React Aria presses on the rendered <button>.
      target: event.target as HTMLButtonElement,
    };
    onActivate?.(activation);
  };

  const pendingSubmitProps = usePendingSubmitProps(pending, type);

  const showPendingText = pending && showTextWhileLoading;
  const callerNamesButton = props['aria-label'] != null || props['aria-labelledby'] != null;
  const pendingContentLabelId = `muxui-button-label-${React.useId()}`;
  const labelPendingContent = pending && !showTextWhileLoading && !callerNamesButton;
  // Omit undefined state props so RAC slots can supply their own state; an explicit false still wins.
  const inheritedStateProps = {
    ...(disabled === undefined ? {} : { isDisabled: disabled }),
    ...(pending === undefined ? {} : { isPending: pending }),
  };
  const pendingAriaProps = pending === undefined && ariaBusy === undefined
    ? {}
    // A conditional, not pending || ...: extraction reads a fallback on an owned prop as an executed default.
    : { 'aria-busy': pending ? true : ariaBusy || undefined };
  // With an icon or a trailing icon, the label holds those parts around the text part, so an icon-only Button can clip
  // the text alone. A pending Button is then named by the text part: a hidden label reached through aria-labelledby
  // reads all its content, an aria-hidden icon's title included.
  const hasIcon = !rendersNothing(icon);
  const hasTrailingIcon = !rendersNothing(trailingIcon);
  const hasParts = hasIcon || hasTrailingIcon;
  const hasText = hasParts && !rendersNothing(children);
  const pendingLabelId = labelPendingContent ? pendingContentLabelId : undefined;
  const content = React.createElement('span', {
    className: ['muxui-button__label', showPendingText ? 'muxui-button__label--with-spinner' : ''].filter(Boolean).join(' '),
    id: hasText ? undefined : pendingLabelId,
    style: pending && !showTextWhileLoading ? { visibility: 'hidden' } : undefined,
  }, ...(hasParts
    ? [
      hasIcon ? React.createElement('span', { key: 'icon', className: 'muxui-button__icon', 'aria-hidden': true }, icon) : null,
      hasText ? React.createElement('span', { key: 'text', className: 'muxui-button__text', id: pendingLabelId }, children) : null,
      hasTrailingIcon ? React.createElement('span', { key: 'trailing-icon', className: 'muxui-button__trailing-icon', 'aria-hidden': true }, trailingIcon) : null,
    ]
    : [children]));
  const spinner = pending ? React.createElement('svg', {
    className: ['muxui-button__spinner', showPendingText ? 'muxui-button__spinner--inline' : ''].filter(Boolean).join(' '),
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
  }, React.createElement('circle', {
    className: 'muxui-button__spinner-track', cx: '12', cy: '12', r: '10', strokeWidth: '3',
  }), React.createElement('circle', {
    className: 'muxui-button__spinner-arc', cx: '12', cy: '12', r: '10', strokeWidth: '3', strokeLinecap: 'round',
  })) : null;
  return React.createElement(AriaButton, {
    // React Aria passes the native attributes it does not own through to the <button>; its
    // focus and keyboard handler types name Element where React's name HTMLButtonElement.
    ...(props as AriaButtonProps),
    ...inheritedStateProps,
    ref,
    type,
    className: ['muxui-button', className].filter(Boolean).join(' '),
    render: (domProps) => React.createElement('button', {
      ...withHostAttributes(props, domProps),
      ...(labelPendingContent && !callerNamesButton
        ? { 'aria-labelledby': pendingContentLabelId }
        : {}),
      'data-muxui-variant': variant,
      'data-muxui-size': size,
      'data-muxui-icon-only': iconOnly,
      ...pendingAriaProps,
      ...pendingSubmitProps,
    }),
    onPress: handlePress,
  }, content, spinner);
});

Button.displayName = 'Button';
