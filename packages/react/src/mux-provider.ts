import React from 'react';
import type { ReactNode } from 'react';
import { I18nProvider, RouterProvider, useLocale } from 'react-aria-components';
import { MuxLabelsContext } from './mux-labels.ts';
import type { MuxLabels } from './mux-labels.ts';

/** The props Mux UI defines for MuxProvider. */
export type MuxProviderProps = {
  /**
   * The BCP 47 language tag components format numbers and dates in and read their text direction from, such as `de-DE`
   * or `ar-EG`. Pass the same value on the server and the client so the markup hydrates unchanged. Without it,
   * components render `en-US` on the server and switch to the browser's language after hydration. A nested provider
   * without one keeps its parent's.
   */
  locale?: string;
  /**
   * Replaces the strings components write on their own, such as Dialog's close button name, key by key. A key left
   * out, or given as undefined, null or a blank string, keeps the enclosing provider's string, or the English one in
   * `MUXUI_DEFAULT_LABELS`. A label prop on a component instance, such as Banner's `dismissLabel`, still wins.
   */
  labels?: { [Key in keyof MuxLabels]?: MuxLabels[Key] | null | undefined };
  /**
   * Opens the `href` of a `Link` or a breadcrumb in place of a browser navigation. Pass a router's navigate function so
   * those links change the route without a page load. Modified clicks, such as opening in a new tab, still reach the
   * browser.
   */
  navigate?: (href: string) => void;
  /** Turns a link's `href` into the URL the browser shows, such as a router's base path joined to it. It runs as a hook. */
  useHref?: (href: string) => string;
  children?: ReactNode;
};

/**
 * Sets the application-wide context Mux UI components read: the locale, the component labels and, optionally, the
 * router. It renders no element, so place it once near the root, inside the document body. A nested provider overrides
 * only what it sets. The page still owns `<html lang dir>`.
 */
export function MuxProvider(props: MuxProviderProps): ReactNode {
  const { locale, labels, navigate, useHref, children } = props;
  const parent = React.useContext(MuxLabelsContext);
  // Without a locale the provider keeps the enclosing one's, or the browser's: React Aria's I18nProvider would reset an
  // outer locale to the browser's. The locale and label providers always render, so a locale or labels that comes or goes
  // never remounts the tree.
  const inherited = useLocale().locale;
  // A key given as undefined, null or a blank string keeps the parent's string rather than blanking it.
  const merged: MuxLabels = React.useMemo(() => (labels
    ? { ...parent, ...Object.fromEntries(Object.entries(labels).filter(([, value]) => value != null && (typeof value !== 'string' || value.trim() !== ''))) }
    : parent), [parent, labels]);
  const localized = React.createElement(I18nProvider, {
    locale: locale || inherited,
    children: React.createElement(MuxLabelsContext.Provider, { value: merged }, children),
  });
  return navigate ? React.createElement(RouterProvider, { navigate, useHref, children: localized }) : localized;
}
