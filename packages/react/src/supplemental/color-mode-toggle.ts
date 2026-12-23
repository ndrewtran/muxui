import React from 'react';
import type { ForwardRefExoticComponent, LabelHTMLAttributes, ReactNode, RefAttributes } from 'react';
import MoonIcon from 'lucide-react/dist/esm/icons/moon.mjs';
import SunIcon from 'lucide-react/dist/esm/icons/sun.mjs';
import { AriaSwitch } from '../substrate.ts';
import type { SwitchProps as AriaSwitchProps } from 'react-aria-components';
import type { ButtonSize, ButtonVariant } from '../button.ts';
import { assertColorModePersistence, useColorMode } from './color-mode.ts';
import type { ColorMode } from './color-mode.ts';
import { h, cx } from './part-utils.ts';
import { useMuxLabels } from '../mux-labels.ts';

export type { ColorMode };

/** How a ColorModeToggle draws the mode: a sun that morphs into a moon, or a static icon per mode. */
export type ColorModeToggleAppearance = 'animated' | 'icon';

/** The icons an icon ColorModeToggle shows, each for the active mode. */
export type ColorModeToggleIcons = { light: ReactNode; dark: ReactNode };

/**
 * The props Mux UI defines for ColorModeToggle; the catalog's web.react API is derived from this type (Decision 0031).
 * The label is its children, and its accessible name is aria-label. The public type is built from it as two pairs of arms:
 * one per appearance, and one for a persisted or an unpersisted toggle.
 */
type ColorModeToggleOwnProps = {
  /** animated, the default, morphs a sun into a moon. icon shows a static icon per mode, drawn as an IconButton. */
  appearance?: ColorModeToggleAppearance;
  /** The icon for each mode, Lucide's Sun and Moon by default. Icon appearance only. */
  icons?: ColorModeToggleIcons;
  /** IconButton's visual recipe. Icon appearance only. */
  variant?: ButtonVariant;
  /** IconButton's square sizes: xs and sm draw a 16 px icon, md and lg a 20 px one. */
  size?: ButtonSize;
  /** Saves the mode in localStorage and writes it to the document root. Without it the page keeps the mode, and gives mode and onModeChange. */
  persist?: boolean;
  /** The color mode, when the page controls it. Required when persist is false. */
  mode?: ColorMode;
  /** The mode the toggle starts in, before a saved mode or the operating system's preference is read. Persisted only. */
  defaultMode?: ColorMode;
  /** The localStorage key the chosen mode is saved under. Persisted only. */
  storageKey?: string;
  /** Marks the toggle disabled. */
  disabled?: boolean;
  /** Called with the new mode when the toggle changes it. Required when persist is false. */
  onModeChange?: (mode: ColorMode) => void;
};

/** The sun and moon morph, the default. */
type ColorModeToggleAnimatedProps = {
  appearance?: 'animated';
  icons?: never;
  variant?: never;
};

/** A static icon per mode, drawn as an IconButton. */
type ColorModeToggleIconProps = Pick<ColorModeToggleOwnProps, 'icons' | 'variant'> & {
  appearance: 'icon';
};

/** Saved in localStorage and written to the document root, the default. */
type ColorModeTogglePersistedProps = Pick<ColorModeToggleOwnProps, 'mode' | 'defaultMode' | 'storageKey' | 'onModeChange'> & {
  persist?: true;
};

/**
 * Kept by the page: nothing is read or saved, and the document root is never written.
 * onModeChange is OwnProps's member made required by a `{}`, which adds nothing to a function type.
 */
type ColorModeToggleUnpersistedProps = Pick<ColorModeToggleOwnProps, 'onModeChange'> & {
  persist: false;
  mode: ColorMode;
  onModeChange: {};
  storageKey?: never;
  defaultMode?: never;
};

export type ColorModeToggleProps = LabelHTMLAttributes<HTMLLabelElement>
  & Pick<ColorModeToggleOwnProps, 'size' | 'disabled'>
  & (ColorModeToggleAnimatedProps | ColorModeToggleIconProps)
  & (ColorModeTogglePersistedProps | ColorModeToggleUnpersistedProps);

// Keyed by the types, so a value added to one must be added here too.
const APPEARANCES: Record<ColorModeToggleAppearance, true> = { animated: true, icon: true };
const SIZES: Record<ButtonSize, true> = { xs: true, sm: true, md: true, lg: true };
const VARIANTS: Record<ButtonVariant, true> = { primary: true, neutral: true, outline: true, ghost: true, danger: true, 'danger-neutral': true, 'danger-ghost': true, inverse: true };

function oneOf<T extends string>(name: string, value: unknown, values: Record<T, true>): T {
  if (typeof value !== 'string' || !Object.hasOwn(values, value)) throw new TypeError(`ColorModeToggle ${name} must be one of: ${Object.keys(values).join(', ')}.`);
  return value as T;
}

// The sun's eight rays on Lucide's 24 grid: the four axes, then the diagonals.
const RAYS = [[12, 2], [22, 12], [12, 22], [2, 12], [4.93, 4.93], [19.07, 4.93], [4.93, 19.07], [19.07, 19.07]] as const;

/**
 * The animated glyph: a disc with eight rays, and a mask whose circle slides over the disc to bite a crescent. The light and
 * dark shapes and the morph between them are in the stylesheet, so the markup is the same in both modes.
 */
function glyph(maskId: string) {
  return h('svg', { className: 'muxui-color-mode-toggle__glyph', viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true, focusable: 'false' },
    h('mask', { className: 'muxui-color-mode-toggle__mask', id: maskId },
      h('rect', { className: 'muxui-color-mode-toggle__mask-fill', width: 24, height: 24, fill: '#fff' }),
      h('circle', { className: 'muxui-color-mode-toggle__bite', cx: 17.5, cy: 6.5, r: 6.5, fill: '#000' })),
    h('g', { className: 'muxui-color-mode-toggle__body', mask: `url(#${maskId})` }, h('circle', { className: 'muxui-color-mode-toggle__disc', cx: 12, cy: 12, r: 9 })),
    h('g', { className: 'muxui-color-mode-toggle__rays' }, RAYS.map(([cx, cy]) => h('circle', { key: `${cx},${cy}`, className: 'muxui-color-mode-toggle__ray', cx, cy, r: 1.5 }))));
}

/* Color mode */
export const ColorModeToggle: ForwardRefExoticComponent<ColorModeToggleProps & RefAttributes<HTMLLabelElement>> = /*#__PURE__*/ React.forwardRef<HTMLLabelElement, ColorModeToggleProps>(function ColorModeToggle({
  appearance = 'animated',
  icons,
  variant = 'ghost',
  size = 'md',
  persist = true,
  mode,
  defaultMode,
  storageKey = 'muxui-color-mode',
  disabled = false,
  onModeChange,
  className,
  children,
  ...props
}, ref) {
  const drawn = oneOf('appearance', appearance, APPEARANCES);
  const sized = oneOf('size', size, SIZES);
  const recipe = oneOf('variant', variant, VARIANTS);
  assertColorModePersistence('ColorModeToggle', { persist, mode, onModeChange, storageKey, defaultMode });
  // As Banner checks its arms: a prop at its default is not one the caller set.
  if (drawn === 'animated' && (icons !== undefined || recipe !== 'ghost')) throw new TypeError('An animated ColorModeToggle takes no icons or variant; set appearance="icon" for them.');
  const maskId = `mask${React.useId().replace(/[^\w-]/gu, '-')}`;
  const { choice, select } = useColorMode({ mode, defaultMode, storageKey, persist, followSystem: false });
  const labels = useMuxLabels();
  const update = (selected: boolean) => {
    const next = selected ? 'dark' : 'light';
    select(next);
    onModeChange?.(next);
  };
  const dark = choice === 'dark';
  const shared = { 'data-muxui-mode': choice, 'data-muxui-appearance': drawn, 'data-muxui-size': sized };
  // IconButton's own classes and data hooks give the icon appearance its variants, sizes and states.
  const host = drawn === 'icon'
    ? { className: cx('muxui-color-mode-toggle', 'muxui-button', 'muxui-icon-button', className), 'data-muxui-icon-button': '', 'data-muxui-variant': recipe, ...shared }
    : { className: cx('muxui-color-mode-toggle', className), ...shared };
  const drawing = drawn === 'icon'
    ? h('span', { className: 'muxui-button__label' }, h('span', { className: 'muxui-icon-button__icon', 'aria-hidden': true },
      icons === undefined ? h(dark ? MoonIcon : SunIcon, { className: 'muxui-color-mode-toggle__icon', 'aria-hidden': 'true', focusable: 'false' }) : dark ? icons.dark : icons.light))
    : glyph(maskId);
  // React Aria's props type the handlers on Element, and these on the label; the rest is the label's native attributes.
  return h(AriaSwitch, { ...(props as AriaSwitchProps), ref, 'aria-label': props['aria-label'] ?? labels.colorModeToggleName, isSelected: dark, isDisabled: disabled, onChange: update, ...host }, drawing, children);
});
