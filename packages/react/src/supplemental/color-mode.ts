import React from 'react';

// A color scheme: the two values `data-muxui-color-scheme` takes and a saved choice can hold.
export type ColorMode = 'light' | 'dark';

// What a color mode control can choose: a scheme, or the operating system's preference.
export type ColorModeChoice = ColorMode | 'system';

type ColorModeOptions = {
  /** The choice when the page controls it. */
  mode: ColorModeChoice | undefined;
  /** The choice the control starts with, before a saved choice or the operating system's preference is read. */
  defaultMode: ColorModeChoice | undefined;
  storageKey: string;
  /** Whether the choice is saved in localStorage and written to the document root. Without it the page owns both. */
  persist: boolean;
  /** Whether System is a choice that follows the operating system. Without it, the preference is read once as a fallback. */
  followSystem: boolean;
};

const SYSTEM_DARK = '(prefers-color-scheme: dark)';

function savedMode(storageKey: string): ColorMode | undefined {
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Storage can be disabled by privacy settings; the default and the operating system still decide.
  }
  return undefined;
}

/**
 * The mode state ColorModeToggle and ColorModePicker share: the storage key and format (`light` or `dark`, absent for
 * System), the scheme written to the document root, and the restore order.
 *
 * The first render uses `defaultMode` (System when the control follows it, else light) so server rendering and the
 * first client render match. After mount the saved choice wins, then `defaultMode`, then the operating system's
 * preference. Nothing is written until that restore ran, so a saved choice is never overwritten by the default.
 *
 * Without `persist` the control is display only: it reads and writes no storage, never writes the document root and
 * listens to no media query, so `mode` alone decides what it shows.
 */
export function useColorMode({ mode, defaultMode, storageKey, persist, followSystem }: ColorModeOptions) {
  const [internalMode, setInternalMode] = React.useState<ColorModeChoice>(defaultMode ?? (followSystem ? 'system' : 'light'));
  const [restored, setRestored] = React.useState(false);
  React.useEffect(() => {
    if (!persist) return;
    const prefersDark = () => window.matchMedia?.(SYSTEM_DARK).matches;
    const next = savedMode(storageKey) ?? defaultMode ?? (followSystem ? 'system' : prefersDark() ? 'dark' : 'light');
    setInternalMode((previous) => previous === next ? previous : next);
    setRestored(true);
  }, [defaultMode, storageKey, persist, followSystem]);
  const choice = mode ?? internalMode;
  React.useEffect(() => {
    if (!persist || !restored) return;
    const root = document.documentElement;
    if (choice !== 'system') {
      root.setAttribute('data-muxui-color-scheme', choice);
      try { window.localStorage.setItem(storageKey, choice); } catch { /* best effort */ }
      return;
    }
    try { window.localStorage.removeItem(storageKey); } catch { /* best effort */ }
    // System resolves the scheme now and again whenever the operating system's preference changes.
    const query = window.matchMedia?.(SYSTEM_DARK);
    const apply = () => root.setAttribute('data-muxui-color-scheme', query?.matches ? 'dark' : 'light');
    apply();
    query?.addEventListener('change', apply);
    return () => query?.removeEventListener('change', apply);
  }, [choice, restored, storageKey, persist]);
  /** Records a user's choice when the control manages itself. A controlled control leaves it to the page. */
  const select = (next: ColorModeChoice) => {
    if (mode === undefined || mode === null) setInternalMode(next);
  };
  return { choice, select };
}

// The storage key both controls default to, which a control kept by the page must leave alone.
const DEFAULT_STORAGE_KEY = 'muxui-color-mode';

/**
 * Throws when an unpersisted control is missing what the page must give it, or is given what only persistence reads.
 * Without persistence the page alone keeps the mode, so it supplies `mode` and `onModeChange`, and nothing is restored.
 * As Banner checks its arms, a storageKey at its default is one the caller did not set.
 */
export function assertColorModePersistence(component: string, { persist, mode, onModeChange, storageKey, defaultMode }: {
  persist: unknown;
  mode: unknown;
  onModeChange: unknown;
  storageKey: unknown;
  defaultMode: unknown;
}) {
  if (typeof persist !== 'boolean') throw new TypeError(`${component} persist must be true or false.`);
  if (persist) return;
  if (mode === undefined || typeof onModeChange !== 'function') throw new TypeError(`${component} with persist={false} needs mode and onModeChange.`);
  if (storageKey !== DEFAULT_STORAGE_KEY || defaultMode !== undefined) throw new TypeError(`${component} with persist={false} takes no storageKey or defaultMode.`);
}
