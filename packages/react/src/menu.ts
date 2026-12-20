import React from 'react';
import type {
  ButtonHTMLAttributes,
  ContextType,
  ForwardRefExoticComponent,
  HTMLAttributes,
  ReactElement,
  ReactNode,
  RefAttributes,
  RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import CheckIcon from 'lucide-react/dist/esm/icons/check.mjs';
import ChevronRightIcon from 'lucide-react/dist/esm/icons/chevron-right.mjs';
import { MenuMotion } from './menu-motion.mjs';
import { MenuSection as AriaMenuSection, MenuTrigger as AriaMenuTrigger, SubmenuTrigger as AriaSubmenuTrigger, Separator as AriaSeparator, Header as AriaHeader, PopoverContext, RootMenuTriggerStateContext, useSlottedContext } from 'react-aria-components';
import { AriaMenu, AriaMenuItem } from './substrate.ts';
import type {
  Key,
  MenuItemProps as AriaMenuItemProps,
  MenuSectionProps as AriaMenuSectionProps,
  PopoverProps as AriaPopoverProps,
} from 'react-aria-components';
import { overlayGeometry, normalizeBoolean } from './overlay-positioning.mjs';
import { createFocusManager } from 'react-aria/private/focus/FocusScope';
import { usePress } from 'react-aria/usePress';
import { PopoverMotion } from './popover-motion.mjs';
import { Button } from './button.ts';
import type { ButtonActivationEvent, ButtonSize, ButtonVariant } from './button.ts';
import { IconButton } from './supplemental/icon-button.ts';
import type { IconButtonProps } from './supplemental/icon-button.ts';
import { classNames, accessibleName, withHostAttributes } from './control-utils.ts';
import { textContent, normalizeItems, collectionItem, optionIcon } from './collection-items.ts';
import type { MuxUICollectionItem, NormalizedItem } from './collection-items.ts';
import type { MuxUIAriaAccessibleName } from './fields.ts';
import type { MuxUIPlacement } from './overlays.ts';

// The props each part defines, as one type per part: the catalog's web.react API is derived from them
// (Decision 0031), Menu.Root's as the family-level block and every other part's under partApis. Each is a
// type literal, so its public props type stays assignable to Record<string, unknown>, as it was before the
// move. The accessible name's arms (aria-label and aria-labelledby), children, className, and anchorRef
// stay in the public types and are not Mux UI-owned members. Menu.Header and Menu.Separator own no prop.

/** The props Mux UI defines for Menu.Root. Every other attribute of a div passes through to the root. */
export type MenuOwnProps = {
  /** Whether the menu is open, when the caller controls it. A disabled menu is closed whatever this says. */
  open?: boolean;
  /** Whether the menu starts open, when it controls itself. */
  defaultOpen?: boolean;
  /** Called with the next open state when the menu opens or closes. It is not called for a request to open a disabled menu. */
  onOpenChange?: (open: boolean) => void;
  /** Disables the trigger and every item. A child's own `disabled={false}` cannot re-enable them under a disabled root. */
  disabled?: boolean;
  /** Whether choosing an item closes the menu. A Menu.List or Menu.Item can set its own, which wins over this. Left unset, an action closes the menu; checking an item closes it as the menu pattern does: a pointer press closes a `single` list and keeps a `multiple` list open, Enter closes either, and Space keeps either open. */
  shouldCloseOnSelect?: boolean;
  /** Called when the user activates an item in any list of the menu, after the item's own `onAction` and the list's callbacks. A list built from `items` passes the item record; one built from children passes the identity fields `id`, `key`, and `value`. It is not called for a disabled item or while the menu is disabled. */
  onAction?: (item?: MuxUICollectionItem) => void;
  /** Called with the same item as `onAction`, right after it. */
  onSelect?: (item?: MuxUICollectionItem) => void;
};

export type MenuRootProps = Omit<HTMLAttributes<HTMLDivElement>, 'onSelect'> & MenuOwnProps;

/** The props Mux UI defines for Menu.Trigger. Every other attribute of a button passes through to it. */
export type MenuTriggerOwnProps = {
  /** Disables the trigger: it can be neither focused nor activated. A disabled menu disables it whatever this says. */
  disabled?: boolean | undefined;
  /** Marks an action in flight, as Button's `pending` does: the trigger shows a spinner, stays focusable, and does not open the menu. */
  pending?: boolean;
  /** Button's visual recipe. Left unset, a text trigger is `neutral` and an icon-only trigger is `ghost`, as IconButton is. */
  variant?: ButtonVariant;
  /** Button's control size. An icon-only trigger is square at every size. */
  size?: ButtonSize;
  /** Button's icon, shown before the label. A narrow or square trigger requires it. */
  icon?: ReactNode;
  /** Button's decorative icon after the label, such as a chevron. Hidden in the square form. */
  trailingIcon?: ReactNode;
  /** `true` renders the trigger as an IconButton: its children are the icon, and it requires an `aria-label` or `aria-labelledby`. `narrow` and `square` render Button's icon-only forms: the icon and the label children, squared with the label hidden visually, which stays the name, on a viewport 30rem wide or narrower for `narrow` and always for `square`. Leave it out for a text trigger. */
  iconOnly?: true | 'narrow' | 'square';
  /** Called when the user activates the trigger, before the menu opens or closes. It is not called while the trigger is disabled. */
  onActivate?: (event: ButtonActivationEvent) => void;
};

// A text trigger takes its name from its children; an icon-only trigger requires one, as IconButton's props do; a narrow
// or square trigger takes it from its label children, as Button's icon-only forms require. Each icon-only arm requires one
// of MenuTriggerOwnProps's iconOnly values, and an IconButton trigger takes no icon props: its children are the icon. The
// text arm types iconOnly `undefined`, as Button's does, so a toggle to undefined compiles under exactOptionalPropertyTypes.
type MenuTriggerForms =
  | { iconOnly?: undefined; icon?: ReactNode; trailingIcon?: ReactNode }
  | ({ iconOnly: true; icon?: never; trailingIcon?: never } & ({ 'aria-label': string; 'aria-labelledby'?: string } | { 'aria-label'?: string; 'aria-labelledby': string }))
  | { iconOnly: 'narrow' | 'square'; icon: ReactNode; trailingIcon?: ReactNode; children: ReactNode };

// As ButtonProps, it takes onActivate in place of onClick, which Button does not forward.
export type MenuTriggerProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled' | 'onClick'> & Omit<MenuTriggerOwnProps, 'iconOnly' | 'icon' | 'trailingIcon'> & MenuTriggerForms;

/** The props Mux UI defines for Menu.Popup. Every other attribute of a div passes through to the popup. */
export type MenuPopupOwnProps = {
  /** Where the popup opens against its trigger or anchorRef. start and end follow the locale direction. Without one, a top-level popup opens at `bottom-start`, and a popup inside a Menu.Submenu opens beside its item at `end-top`. */
  placement?: MuxUIPlacement;
  /** The distance in pixels between the popup and its trigger, along the placement's side. Must be finite. */
  offset?: number;
  /** The shift in pixels along the side the popup is placed against. Must be finite. */
  crossOffset?: number;
  /** Whether the popup moves to the opposite side when the placed side has no room. */
  shouldFlip?: boolean;
  /** The least distance in pixels between the popup and the edge of the viewport. Must be finite and not negative. */
  containerPadding?: number;
  /** Whether the rest of the page is made inaccessible while the popup is open. When false, outside content stays accessible. */
  modal?: boolean;
};

export type MenuPopupProps = HTMLAttributes<HTMLDivElement> & MenuPopupOwnProps & { anchorRef?: RefObject<Element | null> };

/** The props Mux UI defines for Menu.List, and for the standalone Menu, which is the same list. */
export type MenuListOwnProps = {
  /** The options as data: strings, or items with an `id`, a `label`, a `textValue`, `disabled`, and a `variant`. Children take precedence: when both are supplied, the items are not rendered. */
  items?: (MuxUIMenuItem | string)[];
  /** Disables every item and stops the action callbacks. An item's own `disabled={false}` cannot re-enable it under a disabled list. */
  disabled?: boolean;
  /** Whether choosing an item closes the menu, in place of the root's setting. A Menu.Item can still set its own. Left unset with the root's unset too, a plain list closes and a checkable list follows the menu pattern, as the root describes. */
  shouldCloseOnSelect?: boolean;
  /** Called when the user activates an item. A list built from `items` passes the item record; one built from children passes the identity fields `id`, `key`, and `value`. It is not called for a disabled item or while the list is disabled. */
  onAction?: (item?: MuxUICollectionItem) => void;
  /** Called with the same item as `onAction`, right after it. */
  onSelect?: (item?: MuxUICollectionItem) => void;
  /** Whether the items can be checked. `single` makes them radio items, one checked at a time, and pressing the checked item keeps it checked; `multiple` makes them checkbox items, each pressed on and off. Each item of a checkable list shows a check mark while it is checked. Left unset, the items are plain actions. A checkable list also takes `selectedIds` and `onSelectionChange`. */
  selectionMode?: 'single' | 'multiple';
  /** The checked item ids, which the application owns. A `single` list takes at most one distinct id. */
  selectedIds?: string[];
  /** Called with the next checked item ids when an activated item is checked or unchecked (a click, Shift+click, Enter or Space), before the item's and the list's `onAction`. Moving focus, with Shift or not, checks nothing. Pressing the checked item of a `single` list changes nothing, so it calls only `onAction`. A submenu's item id is never among the ids. It is not called while the list or the menu is disabled. */
  onSelectionChange?: (ids: string[]) => void;
};

// A checkable list takes its mode, its checked ids and their callback together; a plain action list takes none of them.
// The checkable arm picks MenuListOwnProps' mode and callback and requires each, the mode by spelling its values again and
// the callback by a `{}`, which adds nothing to a function type (as ColorModeToggle's onModeChange). It declares the ids
// itself, since TypeScript keeps an intersection of the picked ids with their own type unreduced.
type MenuSelectionArms =
  | { selectionMode?: never; selectedIds?: never; onSelectionChange?: never }
  | (Pick<MenuListOwnProps, 'selectionMode' | 'onSelectionChange'> & { selectionMode: 'single' | 'multiple'; selectedIds: string[]; onSelectionChange: {} });

type MenuListFields = Omit<MenuListOwnProps, 'selectionMode' | 'selectedIds' | 'onSelectionChange'> & MenuSelectionArms & { children?: ReactNode; className?: string };

export type MenuProps = MenuListFields & MuxUIAriaAccessibleName;

export type MenuListProps = MenuListFields & { 'aria-label'?: string; 'aria-labelledby'?: string };

/** The props Mux UI defines for Menu.Item. Every other attribute of a div passes through to the item. */
export type MenuItemOwnProps = {
  /** The stable string id the action callbacks report. */
  id: string;
  /** The text typeahead matches. Without one it is the text of the item's children, which is unambiguous only for plain text, so give rich children a `textValue`. */
  textValue?: string;
  /** Disables the item. A disabled list or menu disables every item whatever this says. */
  disabled?: boolean;
  /** A decorative icon before the label, after a checkable list's check mark, hidden from assistive technology. The item's name and typeahead still come from its label. */
  icon?: ReactNode;
  /** `danger` draws the label and icon in the danger colour, for an item that destroys or removes something. Left unset, the item is a plain one. */
  variant?: 'danger';
  /** Called when the user activates the item, before the list's and the root's callbacks. It is not called while the item is disabled. */
  onAction?: () => void;
  /** Whether choosing this item closes the menu, in place of the list's and the root's setting. Left unset, the item follows them. */
  shouldCloseOnSelect?: boolean;
};

export type MenuItemProps = Omit<HTMLAttributes<HTMLDivElement>, 'id'> & MenuItemOwnProps;

/** An item a Menu.List renders from data, which may be a danger item. */
export interface MuxUIMenuItem extends MuxUICollectionItem {
  /** As Menu.Item's `variant`. */
  variant?: 'danger';
}

/** The props Mux UI defines for Menu.Section. Every other attribute of a section passes through to it. */
export type MenuSectionOwnProps = {
  /** The visible heading of the section, rendered in a Menu.Header. Without one, name the section with `aria-label`. */
  title?: ReactNode;
};

export type MenuSectionProps = Omit<HTMLAttributes<HTMLElement>, 'title'> & MenuSectionOwnProps;

/** The props Mux UI defines for Menu.Submenu, which renders no element of its own. */
export type MenuSubmenuOwnProps = {
  /** How long in milliseconds the pointer rests on the submenu's item before the submenu opens. Must be finite and not negative. */
  delay?: number;
};

export type MenuSubmenuProps = MenuSubmenuOwnProps & { children: ReactNode };

/** The props Mux UI defines for Menu.Shortcut. Every other attribute of a span passes through to it. */
export type MenuShortcutOwnProps = {
  /** The keys of the shortcut, each shown in a kbd element. The children show when there are none. */
  keys?: readonly string[];
};

export type MenuShortcutProps = HTMLAttributes<HTMLSpanElement> & MenuShortcutOwnProps;

// A forwardRef result carries no statics, so the compound states them.
type MenuComponent = ForwardRefExoticComponent<MenuProps & RefAttributes<HTMLDivElement>> & {
  Root: ForwardRefExoticComponent<MenuRootProps & RefAttributes<HTMLDivElement>>;
  Trigger: ForwardRefExoticComponent<MenuTriggerProps & RefAttributes<HTMLButtonElement>>;
  Popup: ForwardRefExoticComponent<MenuPopupProps & RefAttributes<HTMLDivElement>>;
  List: ForwardRefExoticComponent<MenuListProps & RefAttributes<HTMLDivElement>>;
  Item: ForwardRefExoticComponent<MenuItemProps & RefAttributes<HTMLDivElement>>;
  Submenu: (props: MenuSubmenuProps) => ReactElement;
  Section: ForwardRefExoticComponent<MenuSectionProps & RefAttributes<HTMLElement>>;
  Header: ForwardRefExoticComponent<HTMLAttributes<HTMLElement> & RefAttributes<HTMLElement>>;
  Separator: ForwardRefExoticComponent<HTMLAttributes<HTMLHRElement> & RefAttributes<HTMLHRElement>>;
  Shortcut: ForwardRefExoticComponent<MenuShortcutProps & RefAttributes<HTMLSpanElement>>;
};

// Menu.List takes one prop beyond the public ones: the standalone Menu renders it without the popup class.
type MenuListInnerProps = MenuListProps & { standalone?: boolean };

interface MenuContextValue {
  disabled: boolean;
  shouldCloseOnSelect?: boolean | undefined;
  onAction?: ((item?: MuxUICollectionItem) => void) | undefined;
  onSelect?: ((item?: MuxUICollectionItem) => void) | undefined;
  // A checkable list's: checks or unchecks an activated item, and the ids of its submenus' items, kept by MenuSubmenuItemMark.
  check?: ((id: string) => void) | undefined;
  submenuIds?: Set<string> | undefined;
}

// The selection props of React Aria's Menu that Mux sets. disallowSelectAll reaches React Aria's collection through its
// Menu, whose props type does not name it.
type AriaMenuSelectionProps = { selectionMode?: 'single' | 'multiple'; selectedKeys?: Set<string>; disallowSelectAll?: boolean };

const useMenuLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

// The geometry a popup falls back to, bar its placement, which depends on whether a submenu holds it. A parameter
// default and the geometry helper's fallback both read this record, so the default a block states is the one that runs.
const MENU_POPUP_GEOMETRY = Object.freeze({ offset: 4, crossOffset: 0, shouldFlip: true, containerPadding: 12 } as const);

const MenuContext = React.createContext<MenuContextValue>({ disabled: false });
// What a popup knows about its opening, for the list inside it: the element the popup is anchored to, and the trigger React
// Aria's PopoverContext names. React Aria hides that context from a popover's own content, so the popup, which sits outside
// its popover, reads it and passes it down. It reaches everything inside the popup, overlays opened from it included.
type MenuPopupContextValue = { anchorRef: RefObject<Element | null> | null; trigger: AriaPopoverProps['trigger']; triggerRef: AriaPopoverProps['triggerRef'] | undefined };
const MenuPopupContext = React.createContext<MenuPopupContextValue | null>(null);

// Tab leaves an open menu: the whole menu tree closes, which makes the rest of the page interactive again, and focus goes to
// the first of `origins` that is still in the page and takes it (the trigger, else the element focused as the menu opened,
// else its anchor). The browser then moves on from there by its own rules, so Tab's default action is left alone.
function leaveMenuOnTab(menuTrigger: NonNullable<ContextType<typeof RootMenuTriggerStateContext>>, origins: (Element | null | undefined)[], shiftKey: boolean) {
  flushSync(() => menuTrigger.close());
  for (const origin of origins) {
    if (!origin?.isConnected || origin === origin.ownerDocument.body) continue;
    // Any element React Aria hands focus to here takes it, an SVG one included.
    (origin as HTMLElement).focus({ preventScroll: true });
    // A Toolbar may hand focus on to the control it last held, so focus anywhere in it counts.
    const toolbar = origin.closest('[role="toolbar"]');
    const focused = origin.ownerDocument.activeElement;
    if (focused !== origin && !toolbar?.contains(focused)) continue;
    // A Toolbar sends Tab out of itself by focusing its last control (first for Shift+Tab) before the default action, but
    // it ignores keys from a portalled menu, so the menu does the same.
    if (toolbar) {
      const toolbarFocus = createFocusManager({ current: toolbar });
      if (shiftKey) toolbarFocus.focusFirst();
      else toolbarFocus.focusLast();
    }
    return;
  }
}

// The Tab key events a menu has already left on, so that only the innermost of nested menus acts on each.
const tabsLeftMenu = new WeakSet<Event>();

// Whether a key event's target sits in a menu popup: an element by its node type, so one from another window counts too.
function fromMenuPopup(target: EventTarget): boolean {
  const node = target as Partial<Element>;
  return node.nodeType === 1 && node.closest?.('.muxui-menu__popup') != null;
}

// Keeps a submenu item's id in its checkable list's set while the item is mounted, after render, so the list never reports it.
function MenuSubmenuItemMark({ id }: { id: string }): null {
  const { submenuIds } = React.useContext(MenuContext);
  useMenuLayoutEffect(() => {
    if (submenuIds === undefined) return undefined;
    submenuIds.add(id);
    return () => { submenuIds.delete(id); };
  }, [submenuIds, id]);
  return null;
}

function MenuSubmenu({ children, delay = 200 }: MenuSubmenuProps): ReactElement {
  if (!Number.isFinite(delay) || delay < 0) throw new TypeError('Menu.Submenu delay must be a nonnegative finite number');
  const pair = React.Children.toArray(children);
  if (pair.length !== 2 || !pair.every(React.isValidElement)) throw new TypeError('Menu.Submenu requires an item and a popup');
  return React.createElement(AriaSubmenuTrigger, { delay, children: pair });
}

// React Aria's MenuTrigger wraps Menu.Root's children in a PressResponder, which warns in development when nothing pressable registers
// with it. A Menu.Root opened against an anchorRef has no Menu.Trigger, so this registers instead; its press props go nowhere.
function RegisterMenuPressResponder() {
  usePress({});
  return null;
}

export const Menu: MenuComponent = /*#__PURE__*/ (() => {
  const Menu = React.forwardRef<HTMLDivElement, MenuProps>(function Menu(props, ref) {
    accessibleName({ ariaLabel: props['aria-label'], ariaLabelledby: props['aria-labelledby'] }, 'Menu');
    return React.createElement(MenuList, { ...props, ref, standalone: true });
  }) as MenuComponent;
  Menu.displayName = 'Menu';

  const MenuRoot = React.forwardRef<HTMLDivElement, MenuRootProps>(function MenuRoot({ open, defaultOpen = false, onOpenChange, onAction, onSelect, disabled = false, shouldCloseOnSelect, className, children, ...props }, ref) {
    const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
    // Conditionals, not ?? and || on the owned props: extraction reads a fallback on an owned prop as an executed default.
    const currentOpen = !disabled && (open == null ? internalOpen : open);
    const setOpen = (next: boolean) => {
      if (disabled && next) return;
      if (open === undefined) setInternalOpen(next);
      onOpenChange?.(next);
    };
    const context: MenuContextValue = { disabled, shouldCloseOnSelect, onAction, onSelect };
    return React.createElement(MenuContext.Provider, { value: context },
      React.createElement(AriaMenuTrigger, {
        isOpen: currentOpen,
        onOpenChange: setOpen,
        children: React.createElement('div', { ...props, ref, className: classNames('muxui-menu__root', className), 'data-muxui-state-open': currentOpen || undefined, 'data-muxui-state-disabled': disabled ? disabled : undefined }, React.createElement(RegisterMenuPressResponder), children),
      }));
  });

  // The trigger is a Button, or an IconButton when icon-only, so it has their look, sizes and states. React Aria's MenuTrigger
  // gives the button its menu semantics and press handling through the PressResponder around Menu.Root's children.
  const MenuTrigger = React.forwardRef<HTMLButtonElement, MenuTriggerProps>(function MenuTrigger({ disabled = false, pending, variant, size = 'md', iconOnly, icon, trailingIcon, onActivate, className, children, ...props }, ref) {
    const context = React.useContext(MenuContext);
    const effectiveDisabled = disabled ? disabled : context.disabled;
    const buttonProps = { ...props, ref, disabled: effectiveDisabled, pending, size, onActivate, className: classNames('muxui-menu__trigger', className) };
    // IconButton checks the name the icon-only arm of the props requires, and falls back to its own ghost variant.
    if (iconOnly === true) return React.createElement(IconButton, { ...buttonProps, variant } as IconButtonProps, children);
    // A narrow or square trigger is a text trigger that Button squares, so it keeps the text trigger's neutral default.
    // Button checks the icon and label it requires.
    return React.createElement(Button, { ...buttonProps, icon, trailingIcon, iconOnly, variant: variant === undefined ? 'neutral' : variant } as React.ComponentProps<typeof Button>, children);
  });

  const MenuPopup = /*#__PURE__*/ React.forwardRef<HTMLDivElement, MenuPopupProps>(function MenuPopup({ children, placement, offset = MENU_POPUP_GEOMETRY.offset, crossOffset = MENU_POPUP_GEOMETRY.crossOffset, shouldFlip = MENU_POPUP_GEOMETRY.shouldFlip, containerPadding = MENU_POPUP_GEOMETRY.containerPadding, anchorRef, modal = true, className, ...props }, ref) {
    // The placement has no default of its own to state: a top-level popup falls back to bottom-start, and a popup in a submenu to none, so the
    // placement React Aria gives a submenu, beside its item (end top), applies. React Aria renders that popup outside Menu.Submenu's React
    // subtree, so only its PopoverContext, which names the trigger, says the popup is nested; it is read through the popup's own slot, as
    // React Aria reads it. A SubmenuTrigger marker a consumer puts directly around a popup reads as nested too, and Menu.Root replaces any outside it.
    const popover = useSlottedContext(PopoverContext, props.slot) as AriaPopoverProps | null;
    const nested = popover?.trigger === 'SubmenuTrigger';
    const { placement: validPlacement, ...geometry } = overlayGeometry({ placement, offset, crossOffset, shouldFlip, containerPadding }, { ...MENU_POPUP_GEOMETRY, placement: 'bottom-start' }, 'Menu.Popup');
    return React.createElement(PopoverMotion, { ...(props as AriaPopoverProps), ...geometry, placement: nested && placement === undefined ? undefined : validPlacement, ref, anchorRef, isNonModal: !normalizeBoolean(modal, true, 'Menu.Popup modal'), className: classNames('muxui-menu__popup', className) },
      React.createElement(MenuPopupContext.Provider, { value: { anchorRef: anchorRef ?? null, trigger: popover?.trigger, triggerRef: popover?.triggerRef } }, children));
  });

  const MenuList = React.forwardRef<HTMLDivElement, MenuListInnerProps>(function MenuList({ items, children, disabled = false, shouldCloseOnSelect, onAction, onSelect, selectionMode, selectedIds, onSelectionChange, className, standalone = false, ...props }, ref) {
    const context = React.useContext(MenuContext);
    const effectiveDisabled = context.disabled || disabled;
    // normalizeItems takes no items as an empty list, so an omitted list has no default here to state.
    const normalized = normalizeItems(items);
    const hasChildren = children !== undefined && children !== null;
    const disabledKeys = new Set(normalized.filter((item) => effectiveDisabled || item.disabled).map((item) => item.id));
    // A radio list checks at most one item.
    if (selectionMode === 'single' && selectedIds !== undefined && new Set(selectedIds).size > 1) {
      throw new TypeError('Menu.List selectedIds of a single-selection list takes at most one id');
    }
    // The application owns the checked ids, so a checkable list is always controlled: one given no ids checks none. React
    // Aria draws them, but its own selection changes are not reported: it also selects on Shift with the navigation keys and
    // extends a range on Shift+click, and neither is a check in a menu. An item is checked only when it is activated (a
    // click, Enter or Space, Shift or not), through `check`, which Menu.Item calls before its own onAction.
    const submenuIds = React.useRef(new Set<string>());
    const selection: AriaMenuSelectionProps = selectionMode === undefined ? {} : {
      selectionMode,
      selectedKeys: new Set(selectedIds === undefined ? [] : selectedIds),
      // No select-all: Cmd or Ctrl+A is left to the browser.
      disallowSelectAll: true,
    };
    const check = selectionMode === undefined ? undefined : (id: string) => {
      const current = selectedIds === undefined ? [] : selectedIds;
      // Pressing the checked item of a radio list changes nothing.
      if (effectiveDisabled || (selectionMode === 'single' && current.includes(id))) return;
      const next = selectionMode === 'single' ? [id] : current.includes(id) ? current.filter((each) => each !== id) : [...current, id];
      // A submenu's item is never checked, so its id is never reported, even when the application's ids name it.
      onSelectionChange?.(next.filter((each) => !submenuIds.current.has(each)));
    };
    // Tab leaves an open menu, as it does for a menu button. Only the root list handles it, since a submenu's Tab bubbles
    // to it through the React tree.
    const popup = React.useContext(MenuPopupContext);
    const menuTrigger = React.useContext(RootMenuTriggerStateContext);
    // A menu with no trigger button, opened from another control, gives focus back to that control: the one focused as each
    // opening starts, before focus moves into the menu. The list stays mounted while the menu exits, so this follows the
    // open state, not the mount; focus already inside a menu popup is the menu's own, as when StrictMode replays the effect
    // after focus moved in, so it never replaces the opener.
    const opener = React.useRef<Element | null>(null);
    const menuOpen = menuTrigger?.isOpen ?? false;
    useMenuLayoutEffect(() => {
      if (!menuOpen) opener.current = null;
      else if (!document.activeElement?.closest('.muxui-menu__popup')) opener.current = document.activeElement;
    }, [menuOpen]);
    // React Aria moves focus into a menu only as its list mounts, and a menu opened again while it exits keeps the list it
    // is leaving with, so focus stayed outside it (on the page, once the modal popup makes the rest inert). Each opening of
    // a list that has closed mounts a new one.
    const [opening, setOpening] = React.useState(0);
    const closedRef = React.useRef(false);
    useMenuLayoutEffect(() => {
      if (!menuOpen) closedRef.current = true;
      else if (closedRef.current) {
        closedRef.current = false;
        setOpening((count) => count + 1);
      }
    }, [menuOpen]);
    const menu = React.createElement(AriaMenu<NormalizedItem>, {
      ...props,
      key: opening,
      // The list's own Tab handling moves focus back into the list, so the handler must run after it, which `render` allows.
      // React Aria's MenuTrigger provides both the popover's trigger and the menu's state for as long as the popover reports one.
      render: popup?.trigger === 'MenuTrigger' ? (domProps) => React.createElement('div', {
        ...domProps,
        onKeyDown: (event) => {
          domProps.onKeyDown?.(event);
          // A Tab bubbles here through the React tree from the menu's submenus, which sit in menu popups, and also from an
          // overlay opened inside the menu, which does not and keeps its own Tab. A menu button in such an overlay has a
          // popup of its own, and its list acts on the Tab first, so this one leaves it alone.
          if (event.key !== 'Tab' || !fromMenuPopup(event.target) || tabsLeftMenu.has(event.nativeEvent)) return;
          tabsLeftMenu.add(event.nativeEvent);
          leaveMenuOnTab(menuTrigger!, [popup.triggerRef?.current, opener.current, popup.anchorRef?.current], event.shiftKey);
        },
      }) : undefined,
      items: hasChildren ? undefined : normalized,
      disabledKeys,
      ...selection,
      // A conditional, not ??: extraction reads a fallback on an owned prop as an executed default, and the root's setting is the next
      // fallback. Unset on both, a plain list closes and a checkable list leaves it to React Aria, which follows the menu pattern.
      shouldCloseOnSelect: shouldCloseOnSelect == null ? (context.shouldCloseOnSelect ?? (selectionMode === undefined ? true : undefined)) : shouldCloseOnSelect,
      onAction: (key: Key) => {
        const item = normalized.find((candidate) => candidate.id === String(key)) ?? collectionItem(key);
        if (!effectiveDisabled && !item.disabled) {
          onAction?.(item);
          onSelect?.(item);
          context.onAction?.(item);
          context.onSelect?.(item);
        }
      },
      // React Aria's props do not name aria-disabled or the data-* hooks the styles read, and TypeScript accepts such a key in a call only from a spread.
      ...{ 'data-muxui-state-disabled': effectiveDisabled || undefined, 'aria-disabled': effectiveDisabled || undefined },
      className: classNames(standalone ? 'muxui-menu' : 'muxui-menu muxui-menu__list', className),
      children: hasChildren ? children : (item: NormalizedItem) => React.createElement(MenuItem, { id: item.id, textValue: item.textValue, disabled: item.disabled, variant: item.variant === 'danger' ? 'danger' : undefined }, item.label),
    });
    return React.createElement(MenuContext.Provider, { value: { ...context, disabled: effectiveDisabled, check, submenuIds: submenuIds.current } },
      React.createElement(MenuMotion, { rootRef: ref, children: menu }));
  });

  const MenuItem = React.forwardRef<HTMLDivElement, MenuItemProps>(function MenuItem({ children, id, textValue, disabled = false, icon, variant, className, onAction, shouldCloseOnSelect, ...props }, ref) {
    const context = React.useContext(MenuContext);
    const effectiveDisabled = disabled ? disabled : context.disabled;
    // The menu moves the tab stop between its items, so the caller's tabIndex is not laid under React Aria's DOM props.
    const { tabIndex: _tabIndex, ...hostAttributes } = props;
    // The element React Aria renders: an anchor for an item an untyped caller gives an href, otherwise a div.
    const itemElement = 'href' in props && props.href ? 'a' : 'div';
    return React.createElement(AriaMenuItem, {
      ...(props as AriaMenuItemProps), ref, id,
      // A conditional, not ??: extraction reads a fallback on an owned prop as an executed default, and the item's own text is none.
      textValue: textValue == null ? (textContent(children) || undefined) : textValue,
      isDisabled: effectiveDisabled,
      // Forwarded as given: left unset, React Aria applies the menu's setting.
      shouldCloseOnSelect,
      // An item of a checkable list is checked first, then runs its own onAction; React Aria never calls it for a submenu's item.
      onAction: onAction || context.check ? () => {
        if (effectiveDisabled) return;
        context.check?.(id);
        onAction?.();
      } : undefined,
      ...{ 'data-muxui-state-disabled': effectiveDisabled || undefined, 'aria-disabled': effectiveDisabled || undefined, 'data-muxui-variant': variant },
      className: classNames('muxui-menu__item', className),
      render: (domProps: object) => React.createElement(itemElement, withHostAttributes(hostAttributes, domProps)),
      // An item of a checkable list leads with a slot for its check mark, empty while unchecked, so the labels stay
      // aligned. The mark is decoration: the item's role and aria-checked carry the checked state.
      // A submenu's item keeps the slot but is never checked, though React Aria reports it selected when the ids name it.
      // A submenu's item, in any list, ends with a chevron after its children, decoration too: the item's role and
      // aria-haspopup carry the submenu, and textValue comes from the children alone.
      // An icon sits right before the children, after the check mark's slot, and is decoration as well; only an item
      // given one draws its box.
      children: ({ selectionMode, isSelected, hasSubmenu }: { selectionMode: 'none' | 'single' | 'multiple'; isSelected: boolean; hasSubmenu: boolean }) => {
        const chevron = hasSubmenu ? React.createElement(ChevronRightIcon, { className: 'muxui-menu__item-chevron', 'aria-hidden': 'true', focusable: 'false', size: 16 }) : null;
        const leadingIcon = optionIcon(icon, 'muxui-menu__item-icon');
        if (selectionMode === 'none') return chevron || leadingIcon ? React.createElement(React.Fragment, null, leadingIcon, children, chevron) : children;
        return React.createElement(React.Fragment, null,
          React.createElement('span', { className: 'muxui-menu__item-indicator', 'aria-hidden': 'true' },
            isSelected && !hasSubmenu ? React.createElement(CheckIcon, { className: 'muxui-menu__item-check', 'aria-hidden': 'true', focusable: 'false', size: 16 }) : null),
          hasSubmenu ? React.createElement(MenuSubmenuItemMark, { id }) : null,
          leadingIcon, children, chevron);
      },
    });
  });

  const MenuSection = React.forwardRef<HTMLElement, MenuSectionProps>(function MenuSection({ children, title, className, ...props }, ref) {
    return React.createElement(AriaMenuSection, { ...(props as AriaMenuSectionProps<unknown>), ref, className: classNames('muxui-menu__section', className) },
      title !== undefined ? React.createElement(MenuHeader, null, title) : null, children);
  });

  const MenuHeader = React.forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>(function MenuHeader({ children, className, ...props }, ref) {
    return React.createElement(AriaHeader, { ...props, ref, className: classNames('muxui-menu__header', className) }, children);
  });

  const MenuSeparator = React.forwardRef<HTMLHRElement, HTMLAttributes<HTMLHRElement>>(function MenuSeparator({ className, ...props }, ref) {
    return React.createElement(AriaSeparator, { ...props, ref, elementType: 'hr', className: classNames('muxui-menu__separator', className) });
  });

  // The keys are decoration, hidden from assistive technology: the item states its real shortcut with aria-keyshortcuts.
  const MenuShortcut = React.forwardRef<HTMLSpanElement, MenuShortcutProps>(function MenuShortcut({ keys, children, className, ...props }, ref) {
    return React.createElement('span', { ...props, ref, 'aria-hidden': 'true', className: classNames('muxui-menu__shortcut', className) },
      keys && keys.length > 0 ? keys.map((key) => React.createElement('kbd', { key, className: 'muxui-menu__shortcut-key' }, key)) : children);
  });

  Menu.Root = MenuRoot;
  Menu.Trigger = MenuTrigger;
  Menu.Popup = MenuPopup;
  Menu.List = MenuList;
  Menu.Item = MenuItem;
  Menu.Submenu = MenuSubmenu;
  Menu.Section = MenuSection;
  Menu.Header = MenuHeader;
  Menu.Separator = MenuSeparator;
  Menu.Shortcut = MenuShortcut;
  return Menu;
})();
