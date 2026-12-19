import React from 'react';
import type { ForwardRefExoticComponent, ReactNode, RefAttributes } from 'react';
import { AriaLink } from '../substrate.ts';
import { normalizeChoiceControlSize } from '../choice-context.mjs';
import { TabsMotion } from '../tabs-motion.mjs';
import { normalizeTabsVariant } from '../tabs.ts';
import { accessibleName } from '../control-utils.ts';
import { cx, h } from './part-utils.ts';
import type { ControlSize, MuxUIAriaAccessibleName } from '../fields.ts';

/** One page of a TabNav: its id, the visible label, and the address the link goes to. */
export type TabNavItem = {
  /** Names the item for `value`. */
  id: string;
  /** The link's visible content. */
  label: ReactNode;
  /** The page the link goes to. It navigates through the router given to MuxProvider, when there is one. */
  href: string;
};

/**
 * The props Mux UI defines for TabNav; the catalog's web.react API is derived from this type (Decision 0031).
 * The own props are a type literal, not an interface, as Tabs' are.
 */
type TabNavOwnProps = {
  /** The pages, one link each, in order. */
  items: readonly TabNavItem[];
  /** The id of the current page's item. Its link carries aria-current="page" and the selected look; with no match, no link does. */
  value?: string;
  /** The visual treatment of the list: underline, pill, overflow, or segment, as Tabs. */
  variant?: 'underline' | 'pill' | 'overflow' | 'segment';
  /** The control size, sm, md, or lg. */
  size?: ControlSize;
  /** The direction the links run. */
  orientation?: 'horizontal' | 'vertical';
};

export type TabNavProps = TabNavOwnProps & { className?: string } & MuxUIAriaAccessibleName;

/** A row of tabs where each tab is a link to its own page: a navigation landmark with Tabs' look and motion. */
export const TabNav: ForwardRefExoticComponent<TabNavProps & RefAttributes<HTMLElement>> = /*#__PURE__*/ React.forwardRef<HTMLElement, TabNavProps>(function TabNav({ items, value, variant = 'underline', size = 'md', orientation = 'horizontal', className, 'aria-label': ariaLabel, 'aria-labelledby': ariaLabelledby, ...props }, ref) {
  accessibleName({ ariaLabel, ariaLabelledby }, 'TabNav');
  const resolvedSize = normalizeChoiceControlSize(size, 'TabNav');
  const resolvedVariant = normalizeTabsVariant(variant, 'TabNav');
  // The root carries the Tabs class and the attributes React Aria gives a Tabs root, so every Tabs rule styles it.
  return h('nav', {
    ...props,
    ref,
    className: cx('muxui-tab-nav muxui-tabs', className),
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledby,
    'data-muxui-size': resolvedSize,
    'data-muxui-variant': resolvedVariant,
    'data-muxui-state-orientation': orientation,
  }, h(TabsMotion, { orientation, variant: resolvedVariant },
    h('ul', { className: 'muxui-tab-nav__list muxui-tabs__list' }, items.map((item) => {
      const current = item.id === value;
      return h('li', { key: item.id, className: 'muxui-tab-nav__item' },
        // The selected state attribute is the one React Aria gives a selected tab, so the Tabs rules, the static
        // first paint among them, draw the current link as the selected tab.
        h(AriaLink, { href: item.href, className: 'muxui-tab-nav__link muxui-tabs__tab', ...{ 'aria-current': current ? 'page' : undefined, 'data-muxui-state-selected': current || undefined } },
          h('span', { className: 'muxui-tabs__tab-label' }, item.label)));
    }))));
});
