import React from 'react';
import type { ComponentProps, ForwardRefExoticComponent, RefAttributes } from 'react';
import Shuffle from 'lucide-react/dist/esm/icons/shuffle.mjs';
import { AriaRadio, AriaRadioGroup, AriaToggleButton } from '../substrate.ts';
import { MUXUI_THEME_ACTION_BACKGROUNDS, MUXUI_THEME_PRESETS } from '../themes.mjs';
import type { MuxUIThemeId } from '../themes.js';
import { cx, h } from './part-utils.ts';
import { useMuxLabels } from '../mux-labels.ts';

/**
 * The props Mux UI defines for ThemePicker; the catalog's web.react API is derived from this type (Decision 0031).
 * The picker is named by aria-label or aria-labelledby, and by the `themePickerName` label (Theme) when it has neither.
 */
type ThemePickerOwnProps = {
  /** The selected theme ID, when the page controls it. */
  value?: MuxUIThemeId;
  /** The theme ID that starts selected, when the picker controls itself. */
  defaultValue?: MuxUIThemeId;
  /** Called with the theme ID each time the user picks a preset. */
  onChange?: (value: MuxUIThemeId) => void;
  /** Whether Random is on, when the page controls it. */
  random?: boolean;
  /** Whether Random starts on, when the picker controls it. */
  defaultRandom?: boolean;
  /** Shows the Random toggle after the presets, and is called with each change to it. The page rolls the theme and sets value. */
  onRandomChange?: (on: boolean) => void;
  /** Disables the picker and every option in it. */
  disabled?: boolean;
};

export type ThemePickerProps = ThemePickerOwnProps & { className?: string; 'aria-label'?: string; 'aria-labelledby'?: string };

const COLUMNS = 4;

// The derived constants below are pure calls, so a bundler drops them with an unused ThemePicker.
const PRESET_IDS: readonly MuxUIThemeId[] = /*#__PURE__*/ MUXUI_THEME_PRESETS.map(({ id }) => id);

/** The visual rows of presets, top to bottom, COLUMNS to a row. */
const ROWS: readonly (readonly MuxUIThemeId[])[] = /*#__PURE__*/ (() => Array.from(
  { length: Math.ceil(PRESET_IDS.length / COLUMNS) },
  (_, row) => PRESET_IDS.slice(row * COLUMNS, (row + 1) * COLUMNS),
))();

/**
 * The radio group spans the root's preset rows as a subgrid, so the Random toggle, outside it, can take the cell after the
 * last preset and share that row's height. When the presets fill their last row, the toggle starts a row of its own.
 */
const PRESETS_AREA: React.CSSProperties = /*#__PURE__*/ (() => ({ gridRow: `1 / span ${ROWS.length}` }))();
const RANDOM_CELL: React.CSSProperties = /*#__PURE__*/ (() => PRESET_IDS.length % COLUMNS === 0
  ? { gridRow: ROWS.length + 1, gridColumn: 1 }
  : { gridRow: ROWS.length, gridColumn: (PRESET_IDS.length % COLUMNS) + 1 })();

/** A preset's theme ID, or undefined for one the package does not list, such as a saved ID of a removed preset. */
const presetOf = (id: string | undefined): MuxUIThemeId | undefined => PRESET_IDS.find((candidate) => candidate === id);

/**
 * Where a key moves focus: Home and End go to the first and last preset, and Up and Down to the same column of the
 * row above or below. A row too short for the column takes its last preset. Left and Right are not here: the radio
 * group moves them by one. Random is a separate toggle, reached with Tab, so no key here reaches it.
 */
function targetOf(key: string, value: MuxUIThemeId): MuxUIThemeId | undefined {
  if (key === 'Home') return PRESET_IDS[0];
  if (key === 'End') return PRESET_IDS.at(-1);
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;
  const at = ROWS.findIndex((row) => row.includes(value));
  const next = ROWS[at + (key === 'ArrowDown' ? 1 : -1)];
  return next?.[Math.min(ROWS[at]?.indexOf(value) ?? 0, next.length - 1)];
}

type RadioKeyDown = NonNullable<ComponentProps<typeof AriaRadio>['onKeyDown']>;

export const ThemePicker: ForwardRefExoticComponent<ThemePickerProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ React.forwardRef<HTMLDivElement, ThemePickerProps>(function ThemePicker({
  value,
  defaultValue,
  onChange,
  random,
  defaultRandom = false,
  onRandomChange,
  disabled = false,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
}, ref) {
  // The selection is held here, not in React Aria, so the picker can tell a press on the selected preset from a change.
  // An ID no preset has selects nothing: React Aria would otherwise take every radio out of the tab order.
  const labels = useMuxLabels();
  const [internal, setInternal] = React.useState<MuxUIThemeId | undefined>(defaultValue);
  const selected = presetOf(value !== undefined ? value : internal);
  const [internalRandom, setInternalRandom] = React.useState(defaultRandom);
  // Random is on only while the toggle is shown, so without onRandomChange a press on the selected preset reports nothing.
  const randomOn = onRandomChange !== undefined && (random === undefined ? internalRandom : random);
  const setRandom = (on: boolean) => {
    if (random === undefined) setInternalRandom(on);
    onRandomChange?.(on);
  };
  const pick = (id: MuxUIThemeId) => {
    if (value === undefined) setInternal(id);
    onChange?.(id);
    if (randomOn) setRandom(false);
  };
  // React Aria's group reports a string; the presets say which ID it was.
  const select = (next: string) => {
    const id = presetOf(next);
    if (id !== undefined) pick(id);
  };
  // A press on the preset already selected changes nothing in the group, but while Random is on it still picks that
  // preset, so Random turns off. A press on any other preset picks it through the group's onChange.
  const pressed = (id: MuxUIThemeId) => () => {
    if (randomOn && id === selected) pick(id);
  };
  // One tab stop and Left and Right come from the radio group. The 2D keys select as they move, as a radio group's arrows do.
  const keyDown = (id: MuxUIThemeId): RadioKeyDown => (event) => {
    const moves = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && /^(?:Arrow(?:Up|Down)|Home|End)$/u.test(event.key);
    if (!moves) {
      event.continuePropagation();
      return;
    }
    event.preventDefault();
    const target = targetOf(event.key, id);
    if (target === undefined || target === id) return;
    const inputs = event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll('input') ?? [];
    const input = [...inputs].find((candidate) => candidate.value === target);
    if (input) {
      input.focus();
      input.click();
    }
  };
  const swatch = (children?: React.ReactNode, props?: Record<string, unknown>) => h('span', { className: 'muxui-theme-picker__swatch', 'aria-hidden': true, ...props }, children);
  const name = (text: string) => h('span', { className: 'muxui-theme-picker__name' }, text);
  return h('div', { ref, className: cx('muxui-theme-picker', className) },
    h(AriaRadioGroup, {
      value: selected ?? null,
      onChange: select,
      isDisabled: disabled,
      orientation: 'horizontal',
      'aria-label': ariaLabelledby === undefined ? ariaLabel ?? labels.themePickerName : undefined,
      'aria-labelledby': ariaLabelledby,
      className: 'muxui-theme-picker__presets',
      style: PRESETS_AREA,
      children: MUXUI_THEME_PRESETS.map(({ id, name: label }) => h(AriaRadio, {
        key: id,
        value: id,
        className: 'muxui-theme-picker__option',
        onKeyDown: keyDown(id),
        onPress: pressed(id),
        children: h(React.Fragment, null,
          // The preset's own colours, so the swatch needs neither themes.css nor a theme scope. The stylesheet picks one by color scheme.
          swatch(null, { 'data-muxui-color-paint': 'sample', style: { '--muxui-theme-picker-swatch-light': MUXUI_THEME_ACTION_BACKGROUNDS[id].light, '--muxui-theme-picker-swatch-dark': MUXUI_THEME_ACTION_BACKGROUNDS[id].dark } }),
          name(label)),
      })),
    }),
    onRandomChange && h(AriaToggleButton, {
      isSelected: randomOn,
      onChange: setRandom,
      isDisabled: disabled,
      className: 'muxui-theme-picker__random',
      style: RANDOM_CELL,
      // The visible text (themePickerRandom) should stay at the start of the name (themePickerRandomName).
      'aria-label': labels.themePickerRandomName,
      children: h(React.Fragment, null,
        swatch(h(Shuffle, { className: 'muxui-theme-picker__random-icon', size: 14, 'aria-hidden': true, focusable: 'false' })),
        name(labels.themePickerRandom)),
    }));
});
