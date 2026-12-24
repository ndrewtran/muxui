import React from 'react';
import type { ForwardRefExoticComponent, ReactNode, RefAttributes } from 'react';
import { TabPanels as AriaTabPanels } from 'react-aria-components';
import { AriaTabs, AriaTabList, AriaTab, AriaTabPanel } from './substrate.ts';
import type { Key } from 'react-aria-components';
import { normalizeChoiceControlSize } from './choice-context.mjs';
import { TabsMotion } from './tabs-motion.mjs';
import { classNames, accessibleName } from './control-utils.ts';
import { normalizeItems } from './collection-items.ts';
import type { MuxUICollectionItem, NormalizedItem } from './collection-items.ts';
import type { ControlSize, MuxUIAriaAccessibleName } from './fields.ts';

/** An item Tabs renders from data. Its content is the `panel` Tabs draws, or an element the caller draws and names with `panelId`. */
export interface MuxUITabItem extends MuxUICollectionItem {
  /** The content Tabs shows while the tab is selected. Without a `panel` or a `panelId`, the tab shows an empty panel. */
  panel?: ReactNode;
  /** In place of `panel`, the id of an element the caller draws elsewhere on the page. Tabs draws no panel for the item, and the tab points at the element with `aria-controls` while it is selected. The caller gives the element the `tabpanel` role and a name of its own, shows and hides it, and keeps it on the page while its tab is selected. An item with both a `panel` and a `panelId` throws a TypeError. */
  panelId?: string;
}

// The accessible name's arms (aria-label and aria-labelledby) and className stay in the public type and are
// not Mux UI-owned members. The own props are a type literal, not an interface, so the public props type
// stays assignable to Record<string, unknown>, as it was before the move.

/** The props Mux UI defines for Tabs. */
export type TabsOwnProps = {
  /** The tabs as data: strings, or items with an `id`, a `label`, a `textValue`, `disabled`, and either the `panel` the tab shows or the `panelId` of an element the caller draws. */
  items?: (MuxUITabItem | string)[];
  /** The id of the selected tab, when the caller controls the selection. */
  value?: string;
  /** The id of the tab selected at first, when Tabs controls its own selection. Without one, the first enabled tab is selected. */
  defaultValue?: string;
  /** Disables every tab. A tab's own `disabled` disables just that tab. */
  disabled?: boolean;
  /** The direction the tabs run, which arrow keys follow. */
  orientation?: 'horizontal' | 'vertical';
  /** How arrow keys act. With `automatic`, an arrow key selects the tab it reaches. With `manual`, arrow keys only move focus, and Enter or Space selects the focused tab. */
  keyboardActivation?: 'automatic' | 'manual';
  /** The control size, sm, md, or lg. */
  size?: ControlSize;
  /** The visual treatment of the tab list: underline, pill, overflow, or segment. */
  variant?: 'underline' | 'pill' | 'overflow' | 'segment';
  /** Called with the id of the tab the user selects. It is not called for a disabled tab or while Tabs is disabled. */
  onChange?: (value: string) => void;
};

export type TabsProps = TabsOwnProps & { className?: string } & MuxUIAriaAccessibleName;

// Tabs takes and drops `children`, which its public type never offered, so the render function is typed beside it.
type TabsRenderProps = TabsProps & { children?: unknown };

type NormalizedTab = NormalizedItem & Pick<MuxUITabItem, 'panel' | 'panelId'>;

/** normalizeItems for Tabs, keeping each item's panel and panelId typed and refusing an item with both. */
function normalizeTabs(items: (MuxUITabItem | string)[] = []): NormalizedTab[] {
  return normalizeItems(items).map((item, index) => {
    const source = items[index];
    if (typeof source === 'string') return item;
    const { panel, panelId } = source ?? {};
    if (panel !== undefined && panelId !== undefined) throw new TypeError(`Tabs item ${item.id} takes panel or panelId, not both`);
    return { ...item, panel, panelId };
  });
}

type TabsVariant = NonNullable<TabsOwnProps['variant']>;
const TABS_VARIANTS: ReadonlySet<string> = new Set(['underline', 'pill', 'overflow', 'segment']);

function isTabsVariant(value: string): value is TabsVariant {
  return TABS_VARIANTS.has(value);
}

/** Checks a Tabs or TabNav variant; `family` names the component in the error. */
export function normalizeTabsVariant(value: string = 'underline', family: string = 'Tabs'): TabsVariant {
  if (!isTabsVariant(value)) {
    throw new TypeError(`${family} variant must be one of: underline, pill, overflow, segment`);
  }
  return value;
}

export const Tabs: ForwardRefExoticComponent<TabsProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ (() => {
  const component = React.forwardRef<HTMLDivElement, TabsRenderProps>(function Tabs({ items, value, defaultValue, onChange, keyboardActivation = 'automatic', orientation = 'horizontal', disabled = false, size = 'md', variant = 'underline', children: _children, className, 'aria-label': ariaLabel, 'aria-labelledby': ariaLabelledby, ...props }, ref) {
    // normalizeTabs takes no items as an empty list, so an omitted list has no default here to state.
    const normalized = normalizeTabs(items);
    // The tabs Tabs draws a panel for, an empty one included. The panels element goes only when the caller draws them all.
    const panelled = normalized.filter((item) => item.panelId === undefined);
    const drawsPanels = panelled.length > 0 || normalized.length === 0;
    accessibleName({ ariaLabel, ariaLabelledby }, 'Tabs');
    const resolvedSize = normalizeChoiceControlSize(size, 'Tabs');
    const resolvedVariant = normalizeTabsVariant(variant);
    return React.createElement(AriaTabs, {
      ...props,
      ref,
      selectedKey: value,
      // Conditionals, not ?? and ||: extraction reads a fallback on an owned prop as an executed default.
      defaultSelectedKey: defaultValue === undefined || defaultValue === null ? (normalized.find((item) => !item.disabled) ?? normalized[0])?.id : defaultValue,
      onSelectionChange: (key: Key) => { const item = normalized.find((candidate) => candidate.id === String(key)); if (!disabled && !item?.disabled) onChange?.(String(key)); },
      orientation,
      keyboardActivation,
      // React Aria's Tabs props name neither isDisabled nor the data hooks the styles read, and TypeScript accepts such a key in a call only from a spread.
      ...{ isDisabled: disabled },
      className: classNames('muxui-tabs', className),
      ...{ 'data-muxui-size': resolvedSize, 'data-muxui-variant': resolvedVariant },
    },
    React.createElement(TabsMotion, { orientation, variant: resolvedVariant, disabled }, React.createElement(AriaTabList<NormalizedTab>, {
      items: normalized,
      className: 'muxui-tabs__list',
      // React Aria names a tablist from the TabList's own props; the Tabs root is a div with no role to name.
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledby,
      // A render function is a child of React Aria's collection parts, which TypeScript accepts as a prop here and not as a createElement child.
      children: (item) => React.createElement(AriaTab, {
        id: item.id,
        ...{
          isDisabled: disabled ? disabled : item.disabled,
          'data-muxui-state-disabled': (disabled ? disabled : item.disabled) || undefined,
          'aria-disabled': (disabled ? disabled : item.disabled) || undefined,
        },
        className: 'muxui-tabs__tab',
        // React Aria points every selected tab at the panel it would draw, whether or not there is one, and lets no prop
        // change that, so the tab of a caller's panel takes its aria-controls where the element renders.
        render: item.panelId === undefined ? undefined : (domProps, { isSelected }) => React.createElement('div', { ...domProps, 'aria-controls': isSelected ? item.panelId : undefined }),
      }, React.createElement('span', { className: 'muxui-tabs__tab-label' }, item.label)),
    })),
    drawsPanels ? React.createElement(AriaTabPanels<NormalizedTab>, {
      items: panelled,
      className: 'muxui-tabs__panels',
      children: (item) => React.createElement(AriaTabPanel, { id: item.id, className: 'muxui-tabs__panel' }, item.panel),
    }) : null,
    );
  });
  component.displayName = 'Tabs';
  return component;
})();
