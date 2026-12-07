import React from 'react';
import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import MonitorIcon from 'lucide-react/dist/esm/icons/monitor.mjs';
import MoonIcon from 'lucide-react/dist/esm/icons/moon.mjs';
import SunIcon from 'lucide-react/dist/esm/icons/sun.mjs';
import { ToggleButton } from '../components.ts';
import { ToggleButtonGroup } from '../toggle-button-group.ts';
import { assertColorModePersistence, useColorMode } from './color-mode.ts';
import type { ColorModeChoice } from './color-mode.ts';
import { cx, h } from './part-utils.ts';
import { useMuxLabels } from '../mux-labels.ts';

export type { ColorModeChoice };

/**
 * The props Mux UI defines for ColorModePicker; the catalog's web.react API is derived from this type (Decision 0031).
 * The picker is named by aria-label or aria-labelledby, and by the `colorModePickerName` label (Color mode) when it has neither. The public type is built
 * from it as two arms, for a persisted or an unpersisted picker.
 */
type ColorModePickerOwnProps = {
  /** Saves the mode in localStorage and writes it to the document root. Without it the page keeps the mode, and gives mode and onModeChange. */
  persist?: boolean;
  /** The color mode, when the page controls it. System follows the operating system's preference. Required when persist is false. */
  mode?: ColorModeChoice;
  /** The mode the picker starts in, before a saved mode is read. Without one it starts on System. Persisted only. */
  defaultMode?: ColorModeChoice;
  /** The localStorage key a light or dark choice is saved under, and System removes. Persisted only. */
  storageKey?: string;
  /** Disables the picker and every option in it. */
  disabled?: boolean;
  /** Called with the new mode when the user changes it. Required when persist is false. */
  onModeChange?: (mode: ColorModeChoice) => void;
};

/** Saved in localStorage and written to the document root, the default. */
type ColorModePickerPersistedProps = Pick<ColorModePickerOwnProps, 'mode' | 'defaultMode' | 'storageKey' | 'onModeChange'> & {
  persist?: true;
};

/**
 * Kept by the page: nothing is read or saved, the document root is never written, and System is only a choice.
 * onModeChange is OwnProps's member made required by a `{}`, which adds nothing to a function type.
 */
type ColorModePickerUnpersistedProps = Pick<ColorModePickerOwnProps, 'onModeChange'> & {
  persist: false;
  mode: ColorModeChoice;
  onModeChange: {};
  storageKey?: never;
  defaultMode?: never;
};

export type ColorModePickerProps = Pick<ColorModePickerOwnProps, 'disabled'>
  & (ColorModePickerPersistedProps | ColorModePickerUnpersistedProps)
  & { className?: string; 'aria-label'?: string; 'aria-labelledby'?: string };

// Each option leads with a decorative icon, a direct child of its button, so ToggleButton's icon rule sizes it and its gap
// spaces it. The label alone names the option.
const OPTIONS: readonly { id: ColorModeChoice; Icon: typeof SunIcon }[] = [
  { id: 'light', Icon: SunIcon },
  { id: 'dark', Icon: MoonIcon },
  { id: 'system', Icon: MonitorIcon },
];

export const ColorModePicker: ForwardRefExoticComponent<ColorModePickerProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ React.forwardRef<HTMLDivElement, ColorModePickerProps>(function ColorModePicker({
  persist = true,
  mode,
  defaultMode,
  storageKey = 'muxui-color-mode',
  disabled = false,
  onModeChange,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
}, ref) {
  assertColorModePersistence('ColorModePicker', { persist, mode, onModeChange, storageKey, defaultMode });
  const { choice, select } = useColorMode({ mode, defaultMode, storageKey, persist, followSystem: true });
  const labels = useMuxLabels();
  const text = { light: labels.colorModeLight, dark: labels.colorModeDark, system: labels.colorModeSystem };
  const name = ariaLabelledby === undefined ? { 'aria-label': ariaLabel ?? labels.colorModePickerName } : { 'aria-labelledby': ariaLabelledby };
  return h(ToggleButtonGroup, {
    ...name,
    ref,
    selectionMode: 'single',
    disallowEmptySelection: true,
    selectedIds: [choice],
    disabled,
    className: cx('muxui-color-mode-picker', className),
    onSelectionChange: ([id]) => {
      const next = OPTIONS.find((option) => option.id === id);
      if (!next) return;
      select(next.id);
      onModeChange?.(next.id);
    },
  }, OPTIONS.map(({ id, Icon }) => h(ToggleButton, { key: id, id },
    h(Icon, { className: 'muxui-color-mode-picker__icon', 'aria-hidden': 'true', focusable: 'false' }),
    text[id])));
});
