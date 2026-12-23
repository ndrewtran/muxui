import React from 'react';
import type { CSSProperties, ForwardRefExoticComponent, HTMLAttributes, ReactNode, RefAttributes } from 'react';
import XIcon from 'lucide-react/dist/esm/icons/x.mjs';
import { Button } from '../button.ts';
import { Link } from '../components.ts';
import { IconButton } from './icon-button.ts';
import { cx, h } from './part-utils.ts';
import { useMuxLabels } from '../mux-labels.ts';

/** The named colours of a Banner. */
export type BannerTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';
/** How strongly a Banner is coloured: a tint of its tone over the surface, the tone's solid fill, or a deep shade of the tone with diagonal stripes. */
export type BannerEmphasis = 'subtle' | 'solid' | 'striped';
/** Where a Banner's icon, text and actions sit. */
export type BannerAlign = 'start' | 'center';
/** One action Button on a Banner. The first is filled, the second outlined. */
export type BannerAction = { id: string; label: string; onAction: () => void };
/** The Link on a Banner, after its actions. */
export type BannerLink = { label: string; href: string };
/** How a page Banner shows its dismissal: an X at the end, or a Button with its label among the actions. */
export type BannerDismissControl = 'icon' | 'button';
/** Where a Banner sits: across the top of the page, or inside the content, beside what it is about. */
export type BannerPlacement = 'page' | 'inline';
/** How an inline Banner is announced: as a status, as an alert, or not at all when it is part of the page from the start. */
export type BannerRole = 'status' | 'alert';

/**
 * The props Mux UI defines for Banner; the catalog's web.react API is derived from this type (Decision 0031). The message
 * is the children. It is a type literal, not an interface, so the public props type stays assignable to Record<string, unknown>.
 * The public type is two arms built from it, one per placement.
 */
type BannerOwnProps = {
  /** Where the Banner sits: page, a named region across the top of the page, or inline, a notice inside the content. */
  placement?: BannerPlacement;
  /**
   * A short title. On the page it is a lead-in before the message in the label weight and names the region when no label is
   * given; inline it is a line of its own above the message.
   */
  title?: ReactNode;
  /** A decorative icon before the text, hidden from assistive technology. */
  icon?: ReactNode;
  /** The named colour. A valid customColor takes its place. */
  tone?: BannerTone;
  /** A tint of the colour over the surface, the colour as a solid fill, or a deep shade of it with diagonal stripes. Inline is subtle only. */
  emphasis?: BannerEmphasis;
  /**
   * An opaque colour, as #rgb, #rrggbb or rgb(), in place of the tone. Subtle keeps the default text colour on a tint of it, solid
   * has white or black text and controls, whichever contrasts more, and striped a light tint of the colour itself, or
   * draws as solid in a browser without relative colours. A colour that cannot be read or is not opaque falls back to the tone.
   * Page only.
   */
  customColor?: string;
  /** Where the icon, text and actions sit: at the start, or centred as a group. Inline is start only. */
  align?: BannerAlign;
  /**
   * On the page, up to two action Buttons, drawn in the Banner's own colours. Inline, any controls under the text, such as
   * Buttons, Links or a small form, drawn in the page's colours.
   */
  actions?: readonly BannerAction[] | ReactNode;
  /** A Link after the actions. Page only: inline, put a Link in the actions or the message. */
  link?: BannerLink;
  /** Shows the dismiss button. */
  dismissible?: boolean;
  /**
   * How a dismissible Banner shows its dismissal: icon, an X at the end, or button, an outlined Button with the dismiss label as
   * its text, after the actions and before the link. It is not one of the two actions. Page only: inline, put a Button in the
   * actions.
   */
  dismissControl?: BannerDismissControl;
  /** Whether the Banner is dismissed, when the caller controls it. A dismissed Banner renders nothing. */
  dismissed?: boolean;
  /** Whether the Banner starts dismissed, when Banner controls it. */
  defaultDismissed?: boolean;
  /** Reports the dismiss button being pressed. Banner stores nothing. */
  onDismiss?: () => void;
  /** The dismiss button's accessible name, which is also its text with dismissControl button. Defaults to the `bannerDismiss` label (Dismiss notice). */
  dismissLabel?: string;
  /** The region's accessible name. Without it the title names the region, and without a title the `bannerName` label (Notice) does. Page only. */
  label?: string;
  /** Announces a page Banner as an alert instead of a named region, for a notice that needs attention at once. Page only. */
  alert?: boolean;
  /**
   * How an inline Banner is announced: status for a result such as Saved, alert for an error after an action, or none for a
   * notice that is part of the page from the start. Inline only.
   */
  role?: BannerRole;
};

type BannerSharedProps = Pick<BannerOwnProps, 'title' | 'icon' | 'tone' | 'dismissible' | 'dismissed' | 'defaultDismissed' | 'onDismiss' | 'dismissLabel'>;

/** A page Banner: a named region, or an alert, across the top of the page. */
export type BannerPageProps = BannerSharedProps & Pick<BannerOwnProps, 'emphasis' | 'customColor' | 'align' | 'link' | 'dismissControl' | 'label' | 'alert'> & {
  placement?: 'page';
  actions?: readonly BannerAction[];
  role?: never;
};

/** An inline Banner: a notice inside the content, subtle and at the start, with any controls as its actions. */
export type BannerInlineProps = BannerSharedProps & Pick<BannerOwnProps, 'role'> & {
  placement: 'inline';
  /** A tint of the colour over the surface, the colour as a solid fill, or a deep shade of it with diagonal stripes. Inline is subtle only. */
  emphasis?: 'subtle';
  /** Where the icon, text and actions sit: at the start, or centred as a group. Inline is start only. */
  align?: 'start';
  actions?: ReactNode;
  customColor?: never;
  link?: never;
  dismissControl?: never;
  label?: never;
  alert?: never;
};

type BannerHostProps = Omit<HTMLAttributes<HTMLElement>, keyof BannerOwnProps | 'dangerouslySetInnerHTML'>;

export type BannerProps = (BannerPageProps | BannerInlineProps) & BannerHostProps;

// Keyed by the types, so a value added to one must be added here too.
const TONES: Record<BannerTone, true> = { neutral: true, brand: true, success: true, warning: true, danger: true };
const EMPHASES: Record<BannerEmphasis, true> = { subtle: true, solid: true, striped: true };
const ALIGNS: Record<BannerAlign, true> = { start: true, center: true };
const DISMISS_CONTROLS: Record<BannerDismissControl, true> = { icon: true, button: true };
const PLACEMENTS: Record<BannerPlacement, true> = { page: true, inline: true };
const ROLES: Record<BannerRole, true> = { status: true, alert: true };

function oneOf<T extends string>(name: string, value: unknown, values: Record<T, true>): T {
  if (typeof value !== 'string' || !Object.hasOwn(values, value)) throw new TypeError(`Banner ${name} must be one of: ${Object.keys(values).join(', ')}.`);
  return value as T;
}

type Rgb = readonly [number, number, number];

/** An opaque #rgb, #rrggbb, rgb() or rgba() colour as 0 to 255 channels; anything else, or any transparency, is null. */
function parseBannerColor(value: string): Rgb | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/u.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;
    return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as unknown as Rgb;
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/u.exec(text);
  if (!rgb) return null;
  const channels = rgb.slice(1, 4).map(Number);
  const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number.parseFloat(rgb[4]) / 100 : Number(rgb[4]);
  return channels.every((channel) => channel <= 255) && alpha === 1 ? channels as unknown as Rgb : null;
}

/** WCAG 2 relative luminance. */
function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The text colour on a custom fill: white or black, whichever has the higher WCAG 2 contrast ratio. One of them always
 * reaches at least 4.58:1 on an opaque fill, so a solid custom colour never needs a third colour.
 */
function bannerForeground(rgb: Rgb): '#ffffff' | '#000000' {
  const fill = luminance(rgb);
  return 1.05 / (fill + 0.05) >= (fill + 0.05) / 0.05 ? '#ffffff' : '#000000';
}

/** Whether a node renders anything: an empty list, a boolean, null and undefined render nothing. */
const renders = (node: ReactNode) => node != null && typeof node !== 'boolean' && node !== '' && !(Array.isArray(node) && node.length === 0);

/**
 * A notice: a message with an optional title and icon, actions and a dismiss button. On the page it is a named region, or an
 * alert when asked, with up to two actions, a dismiss Button when asked and a link that draw only the Banner's own two colours, so
 * they keep the message's contrast at rest, hover and press. Inline it is a subtle block inside the content, a status, an alert or unannounced, whose
 * title, message and actions stack, and whose actions are any controls in the page's colours.
 */
export const Banner: ForwardRefExoticComponent<BannerProps & RefAttributes<HTMLElement>> = /*#__PURE__*/ React.forwardRef<HTMLElement, BannerProps>(function Banner({
  placement = 'page', title, icon, tone = 'neutral', emphasis = 'subtle', customColor, align = 'start', actions = [], link,
  dismissible = false, dismissControl = 'icon', dismissed, defaultDismissed = false, onDismiss, dismissLabel, label, alert = false, role,
  // Untyped callers' HTML never reaches the element.
  className, style, children, dangerouslySetInnerHTML: _html, ...props
}: BannerProps & { dangerouslySetInnerHTML?: unknown }, ref) {
  const inline = oneOf('placement', placement, PLACEMENTS) === 'inline';
  const named = oneOf('tone', tone, TONES);
  const shown = oneOf('emphasis', emphasis, EMPHASES);
  const placed = oneOf('align', align, ALIGNS);
  const dismissedBy = oneOf('dismissControl', dismissControl, DISMISS_CONTROLS);
  if (inline) {
    // Inline draws its controls in the page's colours, which hold their contrast on a subtle tint at the start only.
    if (shown !== 'subtle') throw new TypeError('An inline Banner is subtle only.');
    if (placed !== 'start') throw new TypeError('An inline Banner aligns to the start only.');
    if (customColor !== undefined || link !== undefined || label !== undefined || alert || dismissedBy !== 'icon') throw new TypeError('An inline Banner takes no customColor, link, label, alert or dismissControl; give it a role instead of alert, and put a dismiss Button in its actions.');
    if (role !== undefined) oneOf('role', role, ROLES);
  } else {
    if (!Array.isArray(actions)) throw new TypeError('A page Banner takes its actions as a list.');
    if (actions.length > 2) throw new TypeError('Banner takes at most two actions.');
  }
  const [localDismissed, setLocalDismissed] = React.useState(defaultDismissed);
  const titleId = `${React.useId()}-title`;
  const labels = useMuxLabels();
  // Controlled while dismissed is set. A conditional, not ??: extraction reads a fallback on an owned prop as an executed default.
  const isDismissed = dismissed == null ? localDismissed : dismissed;
  if (isDismissed) return null;
  const dismiss = () => {
    if (dismissed === undefined) setLocalDismissed(true);
    onDismiss?.();
  };
  const iconPart = icon ? h('span', { className: 'muxui-banner__icon', 'aria-hidden': true }, icon) : null;
  const dismissName = dismissLabel === undefined ? labels.bannerDismiss : dismissLabel;
  const dismissAction = dismissible && dismissedBy === 'button'
    ? h(Button, { size: 'sm', variant: 'neutral', className: 'muxui-banner__action muxui-banner__dismiss-action', onActivate: dismiss }, dismissName) : null;
  const dismissButton = dismissible && dismissedBy === 'icon' ? h(IconButton, { className: 'muxui-banner__dismiss', size: 'sm', variant: 'ghost', 'aria-label': dismissName, onActivate: dismiss },
    h(XIcon, { className: 'muxui-banner__dismiss-icon', 'aria-hidden': 'true', focusable: 'false', size: 16 })) : null;
  const data = { 'data-muxui-tone': named, 'data-muxui-emphasis': shown, 'data-muxui-align': placed };

  if (inline) {
    // A div with no name: a status, an alert, or nothing when it is part of the page from the start. The title, the message and
    // the actions are blocks, so the message can hold paragraphs and lists.
    return h('div', { ...props, ref, role, className: cx('muxui-banner', className), style, 'data-muxui-placement': 'inline', ...data },
      h('div', { className: 'muxui-banner__body' },
        iconPart,
        h('div', { className: 'muxui-banner__text' },
          title ? h('div', { className: 'muxui-banner__title' }, title) : null,
          children != null ? h('div', { className: 'muxui-banner__message' }, children) : null),
        renders(actions as ReactNode) ? h('div', { className: 'muxui-banner__actions' }, actions as ReactNode) : null),
      dismissButton);
  }

  const pageActions = actions as readonly BannerAction[];
  const custom = customColor === undefined ? null : parseBannerColor(customColor);
  const colors = custom ? {
    '--muxui-banner-custom': `rgb(${custom.join(' ')})`,
    '--muxui-banner-custom-foreground': bannerForeground(custom),
  } as CSSProperties : undefined;
  const name = label ? { 'aria-label': label } : title ? { 'aria-labelledby': titleId } : { 'aria-label': labels.bannerName };
  // An untyped caller's role is dropped: a page Banner is a region, or an alert.
  return h('section', {
    ...props,
    ...name,
    ref,
    role: alert ? 'alert' : 'region',
    className: cx('muxui-banner', className),
    style: colors ? { ...style, ...colors } : style,
    ...data,
    'data-muxui-tone': custom ? 'custom' : named,
  },
  h('div', { className: 'muxui-banner__body' },
    iconPart,
    h('div', { className: 'muxui-banner__text' },
      title ? h('span', { id: titleId, className: 'muxui-banner__title' }, title) : null,
      title && children != null ? ' ' : null,
      children != null ? h('span', { className: 'muxui-banner__message' }, children) : null),
    pageActions.length > 0 || dismissAction || link ? h('div', { className: 'muxui-banner__actions' },
      // The first action is filled and the second outlined; the stylesheet tells them apart by order, and the dismiss Button, always outlined, by class.
      pageActions.map((action) => h(Button, { key: action.id, size: 'sm', variant: 'neutral', className: 'muxui-banner__action', onActivate: () => action.onAction() }, action.label)),
      dismissAction,
      link ? h(Link, { className: 'muxui-banner__link', href: link.href }, link.label) : null) : null),
  dismissButton);
});
Banner.displayName = 'Banner';
