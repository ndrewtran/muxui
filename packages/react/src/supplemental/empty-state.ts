import React from 'react';
import type { ForwardRefExoticComponent, HTMLAttributes, ReactNode, RefAttributes } from 'react';
import { cx, h } from './part-utils.ts';

/** The sizes of an EmptyState: md for a page or a panel, sm for a side pane or a collection's empty slot. */
export type EmptyStateSize = 'sm' | 'md';
/** The heading levels an EmptyState title can take. */
export type EmptyStateHeadingLevel = 2 | 3 | 4 | 5 | 6;

/**
 * The props Mux UI defines for EmptyState; the catalog's web.react API is derived from this type (Decision 0031).
 * It is a type literal, not an interface, so the public props type stays assignable to Record<string, unknown>.
 */
type EmptyStateOwnProps = {
  /** What is empty, in a few words, such as No bookmarks or No results. */
  title: ReactNode;
  /** A sentence or two on why it is empty or what to do next. */
  description?: ReactNode;
  /** A decorative icon above the title, hidden from assistive technology. */
  icon?: ReactNode;
  /** Controls under the text, such as a Button that adds the first item or clears the filters. */
  actions?: ReactNode;
  /** md for a page or a panel; sm, with a smaller icon, title and inset, for a side pane or a collection's empty slot. */
  size?: EmptyStateSize;
  /** Makes the title a heading of this level, for an empty state that stands for a whole page or section. Without it the title is a paragraph. */
  headingLevel?: EmptyStateHeadingLevel;
};

export type EmptyStateProps = EmptyStateOwnProps & Omit<HTMLAttributes<HTMLDivElement>, keyof EmptyStateOwnProps | 'children' | 'dangerouslySetInnerHTML'>;

// Keyed by the types, so a value added to one must be added here too.
const SIZES: Record<EmptyStateSize, true> = { sm: true, md: true };
const LEVELS: Record<EmptyStateHeadingLevel, true> = { 2: true, 3: true, 4: true, 5: true, 6: true };

/** Whether a node renders anything: an empty list, a boolean, null, undefined and an empty string render nothing. */
const renders = (node: ReactNode) => node != null && typeof node !== 'boolean' && node !== '' && !(Array.isArray(node) && node.length === 0);

/**
 * The content of an empty area, such as a list with no items or a search with no results: a title, an optional description,
 * a decorative icon and actions, centred in the space it is given. It has no role and announces nothing; a search that
 * empties its results announces the count itself.
 */
export const EmptyState: ForwardRefExoticComponent<EmptyStateProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ React.forwardRef<HTMLDivElement, EmptyStateProps>(function EmptyState({
  title, description, icon, actions, size = 'md', headingLevel, className,
  // Not EmptyState props: an untyped caller's children and HTML never reach the root.
  children: _children, dangerouslySetInnerHTML: _html, ...props
}: EmptyStateProps & { children?: unknown; dangerouslySetInnerHTML?: unknown }, ref) {
  if (typeof size !== 'string' || !Object.hasOwn(SIZES, size)) throw new TypeError(`EmptyState size must be one of: ${Object.keys(SIZES).join(', ')}.`);
  if (headingLevel !== undefined && !Object.hasOwn(LEVELS, headingLevel)) throw new TypeError(`EmptyState headingLevel must be one of: ${Object.keys(LEVELS).join(', ')}.`);
  if (!renders(title)) throw new TypeError('EmptyState needs a title that says what is empty.');
  return h('div', { ...props, ref, className: cx('muxui-empty-state', className), 'data-muxui-size': size },
    renders(icon) && h('span', { className: 'muxui-empty-state__icon', 'aria-hidden': true }, icon),
    h(headingLevel === undefined ? 'p' : `h${headingLevel}`, { className: 'muxui-empty-state__title' }, title),
    renders(description) && h('div', { className: 'muxui-empty-state__description' }, description),
    renders(actions) && h('div', { className: 'muxui-empty-state__actions' }, actions));
});
EmptyState.displayName = 'EmptyState';
