import React from 'react';
import type {
  CSSProperties,
  FC,
  FocusEvent,
  ForwardRefExoticComponent,
  ForwardedRef,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
  RefAttributes,
  RefObject,
  TouchEvent,
} from 'react';
import CircleAlertIcon from 'lucide-react/dist/esm/icons/circle-alert.mjs';
import CircleCheckIcon from 'lucide-react/dist/esm/icons/circle-check.mjs';
import InfoIcon from 'lucide-react/dist/esm/icons/info.mjs';
import TriangleAlertIcon from 'lucide-react/dist/esm/icons/triangle-alert.mjs';
import XIcon from 'lucide-react/dist/esm/icons/x.mjs';
import { FocusScope } from 'react-aria/FocusScope';
import { mergeRefs } from 'react-aria/mergeRefs';
import { useInteractOutside } from 'react-aria/useInteractOutside';
import { usePreviewTrigger } from 'react-aria/usePreviewTrigger';
import type { DropEvent } from 'react-aria/useDrop';
// React Aria's PreviewTrigger passes trigger props through this provider; it is exported only from this subpath.
import { FocusableProvider } from 'react-aria/private/interactions/useFocusable';
// The modality useToastRegion uses; React Aria exports it only from this subpath.
import { getInteractionModality, getPointerType } from 'react-aria/private/interactions/useFocusVisible';
import { isFocusable, isTabbable } from 'react-aria/private/utils/isFocusable';
import { runAfterTransition } from 'react-aria/private/utils/runAfterTransition';
import { Button as MuxUIButton } from './button.ts';
import { overlayGeometry, normalizeBoolean, normalizeNonNegativeFinite } from './overlay-positioning.mjs';
import type { OverlayGeometry } from './overlay-positioning.mjs';
import { ButtonContext as AriaButtonContext, DEFAULT_SLOT as ARIA_DEFAULT_SLOT, Dialog as AriaDialog, DialogContext as AriaDialogContext, DialogTrigger as AriaDialogTrigger, FileTrigger as AriaFileTrigger, Heading as AriaHeading, OverlayTriggerStateContext as AriaOverlayTriggerStateContext, PopoverContext as AriaPopoverContext, Pressable as AriaPressable, Text as AriaText, TooltipContext as AriaTooltipContext, TooltipTrigger as AriaTooltipTrigger, UNSTABLE_ToastContent as AriaToastContent, UNSTABLE_ToastQueue } from 'react-aria-components';
import { AriaDropZone, AriaModalOverlay, AriaPopover, AriaTooltip, AriaToast, AriaToastRegion as UNSTABLE_ToastRegion } from './substrate.ts';
import type { DropItem, ModalOverlayProps, QueuedToast, TooltipProps as AriaTooltipProps } from 'react-aria-components';
import { DialogMotion } from './dialog-motion.mjs';
import { PopoverMotion } from './popover-motion.mjs';
import { endAnimation, observeReducedMotion } from './motion.mjs';
import { observeAncestorAttributes } from './motion-geometry.mjs';
import { useMotionLayout, useMotionLifecycle } from './motion-components.mjs';
import { IconButton } from './supplemental/icon-button.ts';
import { useMuxLabels } from './mux-labels.ts';
import type { ColorMode } from './supplemental/color-mode.ts';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

function classNames(base: string | undefined, className?: string) {
  return [base, className].filter(Boolean).join(' ');
}

// The geometry each anchored overlay falls back to. A parameter default and the geometry
// helper's fallback both read these records, so the default a block states is the one that runs.
const POPOVER_GEOMETRY = Object.freeze({ placement: 'bottom', offset: 8, crossOffset: 0, shouldFlip: true, containerPadding: 12 } as const);
const PREVIEW_GEOMETRY = Object.freeze({ placement: 'top', offset: 8, crossOffset: 0, shouldFlip: true, containerPadding: 12 } as const);
const TOOLTIP_GEOMETRY = Object.freeze({ placement: 'top', offset: 0, crossOffset: 0, shouldFlip: true, containerPadding: 12 } as const);
// How long a toast stays, in milliseconds, unless it says otherwise. A danger toast stays until it is dismissed.
const TOAST_DURATION = 5000;
// React Aria's types make the children of its triggers a required prop. createElement sets that
// prop from the children it takes after the props, so the props carry only this placeholder.
const CHILDREN_FOLLOW = undefined;

function normalizeMaxVisible(value: number | undefined) {
  const normalized = Math.floor(normalizeNonNegativeFinite(value, 5, 'Toast maxVisible'));
  if (normalized < 1) throw new TypeError('Toast maxVisible must be at least 1');
  return normalized;
}

// setTimeout converts delays above 2^31 - 1 ms to an immediate timeout.
// 2 ** 31 - 1, the setTimeout maximum, as a literal so the module does no import-time work.
const MAX_TIMEOUT = 2147483647;

function normalizeToastDuration(value: number | undefined, variant: ToastOwnProps['variant']) {
  const normalized = normalizeNonNegativeFinite(value, variant === 'danger' ? 0 : TOAST_DURATION, 'Toast duration');
  if (normalized > MAX_TIMEOUT) throw new TypeError(`Toast duration must not exceed ${MAX_TIMEOUT} ms`);
  return normalized;
}

// What the overlays read from an element a consumer supplies, whatever its type.
interface LabelledElementProps {
  'aria-label'?: unknown;
  'aria-labelledby'?: unknown;
  title?: unknown;
  children?: unknown;
}

function hasRenderableLabel(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return true;
  if (value === undefined || value === null || typeof value === 'boolean') return false;
  if (Array.isArray(value)) return value.some(hasRenderableLabel);
  if (React.isValidElement<LabelledElementProps>(value)) {
    if (value.type === React.Fragment) return hasRenderableLabel(value.props.children);
    // Custom React elements are opaque until React renders them; browser accessibility validation owns their output.
    if (typeof value.type !== 'string') return true;
    if (hasAccessibleName(value.props['aria-label']) || hasAccessibleName(value.props['aria-labelledby']) || hasAccessibleName(value.props.title)) return true;
    return hasRenderableLabel(value.props.children);
  }
  return true;
}

function hasAccessibleName(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0;
}

function fileList(files: FileList | null) {
  return files ? [...files] : [];
}

/** What a drop does with what it carries: copies, links, or moves it, or is cancelled. */
export type MuxUIDropOperation = 'copy' | 'link' | 'move' | 'cancel';

/** A dropped file. */
export interface MuxUIFileDropItem {
  readonly kind: 'file';
  readonly type: string;
  readonly name: string;
  readonly getFile: () => Promise<File>;
  readonly getText: () => Promise<string>;
}

/** A dropped directory. */
export interface MuxUIDirectoryDropItem {
  readonly kind: 'directory';
  readonly name: string;
  readonly getEntries: () => AsyncIterable<MuxUIDropItem>;
}

/** Dropped text, in each of the formats it carries. */
export interface MuxUITextDropItem {
  readonly kind: 'text';
  readonly types: ReadonlySet<string>;
  readonly getText: (type: string) => Promise<string>;
}

/** One item a drop carries. */
export type MuxUIDropItem = MuxUIFileDropItem | MuxUIDirectoryDropItem | MuxUITextDropItem;

/** What a drop reports. */
export interface MuxUIDropEvent {
  readonly type: 'drop';
  readonly x: number;
  readonly y: number;
  readonly dropOperation: MuxUIDropOperation;
  readonly items: MuxUIDropItem[];
}

/** What an activation of the drop target reports. */
export interface MuxUIDropActivateEvent {
  readonly type: 'activate';
  readonly x: number;
  readonly y: number;
}

// The members a dropped item carries, whichever kind it is: each kind has some and lacks the rest.
interface DropItemMembers {
  name?: string;
  type?: string;
  types?: Iterable<string>;
  getFile?(): Promise<File>;
  getText?(type?: string): Promise<string>;
  getEntries?(): AsyncIterable<DropItem>;
}

function hasEntries(members: DropItemMembers): members is DropItemMembers & Required<Pick<DropItemMembers, 'getEntries'>> {
  return typeof members.getEntries === 'function';
}

// The copy takes each member the item has, so it is built member by member and then typed as the item it copies.
interface DropItemCopy {
  kind: DropItem['kind'];
  name?: string;
  type?: string;
  types?: Set<string>;
  getFile?: () => Promise<File>;
  getText?: (type?: string) => Promise<string>;
  getEntries?: () => AsyncIterable<MuxUIDropItem>;
}

function normalizeDropItem(item: DropItem): MuxUIDropItem {
  const members: DropItemMembers = item;
  const normalized: DropItemCopy = { kind: item.kind };
  if (members.name !== undefined) normalized.name = members.name;
  if (members.type !== undefined) normalized.type = members.type;
  if (members.types !== undefined) normalized.types = new Set(members.types);
  if (typeof members.getFile === 'function') normalized.getFile = members.getFile.bind(item);
  if (typeof members.getText === 'function') normalized.getText = members.getText.bind(item);
  if (hasEntries(members)) {
    normalized.getEntries = async function* getEntries() {
      for await (const child of members.getEntries()) yield normalizeDropItem(child);
    };
  }
  return normalized as MuxUIDropItem;
}

function normalizeDropEvent(event: DropEvent): MuxUIDropEvent {
  return {
    type: 'drop',
    x: event.x,
    y: event.y,
    dropOperation: event.dropOperation,
    items: (event.items ?? []).map(normalizeDropItem),
  };
}

function composeEventHandlers<Event extends { defaultPrevented: boolean }>(first?: (event: Event) => void, second?: (event: Event) => void) {
  if (!first) return second;
  if (!second) return first;
  return (event: Event) => {
    first(event);
    if (!event.defaultPrevented) second(event);
  };
}

// What the overlays read from, or add to, the trigger element a consumer supplies.
interface TriggerElementProps {
  className?: string;
  disabled?: boolean;
  'aria-disabled'?: boolean;
  tabIndex?: number;
  onKeyDown?: (event: KeyboardEvent) => void;
  onPointerEnter?: (event: PointerEvent) => void;
  onPointerDown?: (event: PointerEvent) => void;
  onMouseEnter?: (event: MouseEvent) => void;
  onTouchStart?: (event: TouchEvent) => void;
  onFocus?: (event: FocusEvent) => void;
  onPointerLeave?: (event: PointerEvent) => void;
  onMouseLeave?: (event: MouseEvent) => void;
  onBlur?: (event: FocusEvent) => void;
}

const isDomElement = (element: ReactElement<TriggerElementProps>): element is ReactElement<TriggerElementProps, string> => typeof element.type === 'string';

function pressableTrigger(trigger: ReactNode, disabled = false, className?: string) {
  if (!React.isValidElement<TriggerElementProps>(trigger)) return trigger;
  const normalizedTrigger = className
    ? React.cloneElement(trigger, { className: classNames(trigger.props.className, className) })
    : trigger;
  // RAC trigger components (including MuxUI Button) consume DialogTrigger's
  // PressResponder context directly. Wrapping them in a second Pressable
  // shadows that context and prevents keyboard-triggered opening.
  if (!isDomElement(normalizedTrigger)) return normalizedTrigger;
  return React.createElement(AriaPressable, { isDisabled: disabled, children: normalizedTrigger });
}

/**
 * The props Mux UI defines for DropZone; the catalog's web.react API is derived from
 * this interface (Decision 0031). The children are the area's content, and the accessible
 * name is the native aria-label or aria-labelledby.
 */
export interface DropZoneOwnProps {
  /** Disables the DropZone: it accepts no drop and reports no activation, and a FileTrigger inside it is disabled too. */
  disabled?: boolean;
  /** Reports the items a drop, a paste, or a keyboard selection supplies. The items are file, directory, and text items rather than a File array, and they are read asynchronously. */
  onDrop?: (event: MuxUIDropEvent) => void;
  /** Reports an activation of the DropZone's own hidden button. A click on a control inside it, such as a FileTrigger, reports none. */
  onActivate?: (event: MuxUIDropActivateEvent) => void;
}

export interface DropZoneProps extends DropZoneOwnProps {
  children?: ReactNode;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

type DropButtonProps = { id?: string; 'aria-labelledby'?: string };

// RAC labels its hidden drop button by a label slot (and, with aria-labelledby, the button itself). Mux renders no such
// slot, so that id dangles in server markup and becomes an empty aria-labelledby once mounted. The button keeps only
// the references the DropZone was given, and the button itself when they combine with its aria-label.
function withOwnLabels(children: ReactNode, ariaLabelledby: string | undefined): ReactNode[] {
  if (!Array.isArray(children) || !React.isValidElement<{ children?: ReactNode }>(children[0])) return [children];
  const [hidden, ...rest] = children;
  const button = hidden.props.children;
  if (!React.isValidElement<DropButtonProps>(button)) return children;
  const given = new Set(ariaLabelledby?.split(/\s+/u).filter(Boolean));
  const kept = (button.props['aria-labelledby'] ?? '').split(/\s+/u).filter((id) => given.has(id) || (given.size > 0 && id === button.props.id));
  return [React.cloneElement(hidden, undefined, React.cloneElement(button, { 'aria-labelledby': kept.length > 0 ? kept.join(' ') : undefined })), ...rest];
}

// Tells a FileTrigger inside a disabled DropZone to disable itself as well.
const DropZoneDisabledContext = React.createContext(false);

/**
 * MuxUI owns the public callback shape while RAC owns drop, clipboard, hover, and focus semantics.
 */
export const DropZone: ForwardRefExoticComponent<DropZoneProps & RefAttributes<HTMLDivElement>> = React.forwardRef<HTMLDivElement, DropZoneProps>(function DropZone({
  children: suppliedChildren,
  disabled = false,
  onDrop,
  onActivate,
  className,
  ...props
}, ref) {
  const labels = useMuxLabels();
  const children = suppliedChildren === undefined ? labels.dropZonePrompt : suppliedChildren;
  const disabledRef = React.useRef(disabled);
  disabledRef.current = disabled;
  const handleDrop = React.useCallback((event: DropEvent) => {
    if (disabledRef.current) return;
    onDrop?.(normalizeDropEvent(event));
  }, [onDrop]);
  const handleActivate = React.useCallback((event: MouseEvent<HTMLDivElement>) => {
    // RAC's visually hidden drop button is the root's only own control; clicks
    // from consumer content, such as a nested FileTrigger, are not activation.
    const dropButton = event.currentTarget.firstElementChild?.firstElementChild;
    if (event.target !== dropButton || dropButton.tagName !== 'BUTTON' || disabledRef.current) return;
    onActivate?.({ type: 'activate', x: event.clientX ?? 0, y: event.clientY ?? 0 });
  }, [onActivate]);
  const ariaLabelledby = props['aria-labelledby'];
  // A trigger is disabled when any DropZone around it is, so an enabled zone inside a disabled one keeps it disabled.
  const triggersDisabled = React.useContext(DropZoneDisabledContext) || disabled;
  // RAC sets data-muxui-state-disabled on the root but does not forward aria-disabled, so the render function adds it.
  return React.createElement(DropZoneDisabledContext.Provider, { value: triggersDisabled }, React.createElement(AriaDropZone, {
    ...props,
    ref,
    isDisabled: disabled,
    render: (domProps) => React.createElement('div', { ...domProps, 'aria-disabled': disabled ? disabled : undefined }, ...withOwnLabels(domProps.children, ariaLabelledby)),
    onDrop: handleDrop,
    onClickCapture: handleActivate,
    className: classNames('muxui-drop-zone', className),
  }, children));
});

DropZone.displayName = 'DropZone';

/**
 * The props Mux UI defines for FileTrigger; the catalog's web.react API is derived from
 * this interface (Decision 0031). The children are the trigger: text, which becomes a Button,
 * or an element, which keeps its own styling.
 */
export interface FileTriggerOwnProps {
  /** The MIME types or extensions the picker offers. It sets the native accept attribute and narrows the picker without validating the choice. */
  acceptedFileTypes?: readonly string[];
  /** Lets the picker select more than one file. */
  allowsMultiple?: boolean;
  /** Lets the picker select a directory instead of files, through the native webkitdirectory attribute. */
  acceptDirectory?: boolean;
  /** Picks the camera a capture uses, the front one for user or the rear one for environment, through the native capture attribute. */
  defaultCamera?: 'user' | 'environment';
  /** Disables the trigger: the picker does not open, and onSelect is not called. Inside a disabled DropZone the trigger is disabled whatever this prop says. */
  disabled?: boolean;
  /** Reports the chosen files as an array of File objects. */
  onSelect?: (files: File[]) => void;
}

export interface FileTriggerProps extends FileTriggerOwnProps {
  children?: ReactNode;
  className?: string;
}

/** RAC resets the native input before each press, preserving same-file selection behavior. */
export const FileTrigger: ForwardRefExoticComponent<FileTriggerProps & RefAttributes<HTMLInputElement>> = React.forwardRef<HTMLInputElement, FileTriggerProps>(function FileTrigger({
  children: suppliedChildren,
  acceptedFileTypes,
  allowsMultiple = false,
  acceptDirectory = false,
  defaultCamera,
  disabled = false,
  onSelect,
  className,
  ...props
}, ref) {
  const labels = useMuxLabels();
  const children = suppliedChildren === undefined ? labels.fileTriggerLabel : suppliedChildren;
  // A disabled DropZone around the trigger wins over its own disabled prop.
  const triggerDisabled = React.useContext(DropZoneDisabledContext) || disabled;
  const disabledRef = React.useRef(triggerDisabled);
  disabledRef.current = triggerDisabled;
  const trigger = React.isValidElement<TriggerElementProps>(children)
    ? React.cloneElement(children, { className: classNames('muxui-file-trigger', classNames(children.props.className, className)), disabled: triggerDisabled ? true : children.props.disabled, 'aria-disabled': triggerDisabled ? true : undefined,
      // A disabled Pressable leaves tabIndex alone, so an element that is focusable by its own tabIndex or href leaves the Tab order here.
      tabIndex: triggerDisabled ? -1 : children.props.tabIndex })
    : React.createElement(MuxUIButton, { className: classNames('muxui-file-trigger', className), disabled: triggerDisabled }, children);
  return React.createElement(AriaFileTrigger, {
    ...props,
    ref,
    acceptedFileTypes,
    allowsMultiple,
    defaultCamera,
    acceptDirectory,
    onSelect: (files) => {
      if (disabledRef.current) return;
      onSelect?.(fileList(files));
    },
  }, pressableTrigger(trigger, triggerDisabled));
});

FileTrigger.displayName = 'FileTrigger';

// React Aria restores focus to the element focused when an overlay opened, one
// frame after the overlay unmounts; if that opener has left the DOM, focus
// falls to the body. Record the opener's ancestors on open, while they are
// still connected, so the nearest one that remains connected and focusable can
// take focus instead. With none, focus stays on the body. Call this from a
// component inside the overlay's FocusScope: React runs unmount cleanups
// parent first, so this frame runs after React Aria's own restore frame.
function useOpenerFocusFallback() {
  const [opener] = React.useState(() => {
    const element = typeof document === 'undefined' ? null : document.activeElement;
    if (!element || element === element.ownerDocument.body) return null;
    const ancestors: HTMLElement[] = [];
    for (let node = element.parentElement; node && node !== element.ownerDocument.body; node = node.parentElement) ancestors.push(node);
    return { element, ancestors };
  });
  useIsomorphicLayoutEffect(() => {
    if (!opener) return undefined;
    return () => {
      const { element, ancestors } = opener;
      const ownerDocument = element.ownerDocument;
      const fallback = () => {
        // Leave a connected opener, and any focus React Aria or the app placed, alone.
        const active = ownerDocument.activeElement;
        if (element.isConnected || (active && active !== ownerDocument.body)) return;
        ancestors.find((node) => node.isConnected && isFocusable(node))?.focus({ preventScroll: true });
      };
      ownerDocument.defaultView?.requestAnimationFrame(() => {
        // Under a virtual cursor React Aria defers its restore until running
        // transitions end; queueing here keeps the fallback behind it.
        if (getInteractionModality() === 'virtual') runAfterTransition(fallback);
        else fallback();
      });
    };
  }, [opener]);
}

type DialogPresentation = NonNullable<DialogOwnProps['presentation']>;

function normalizeDialogPresentation(value: unknown): DialogPresentation {
  if (value === 'center' || value === 'sheet') return value;
  throw new TypeError('Dialog presentation must be one of: center, sheet');
}

interface DialogContentProps {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  ariaLabel?: string;
  dismissable: boolean;
  presentation: DialogPresentation;
  explicitClose: () => void;
  className?: string;
  panelClassName?: string;
  titleClassName?: string;
  descriptionClassName?: string;
  contentClassName?: string;
  actionsClassName?: string;
  closeClassName?: string;
  contentRef: ForwardedRef<HTMLElement>;
  'aria-describedby'?: string;
  'aria-labelledby'?: string;
}

function DialogContent({ title, description, actions, children, ariaLabel, dismissable, presentation, explicitClose, className, panelClassName, titleClassName, descriptionClassName, contentClassName, actionsClassName, closeClassName, contentRef, 'aria-describedby': ariaDescribedby, ...props }: DialogContentProps) {
  const labels = useMuxLabels();
  const descriptionId = React.useId();
  const describedby = [ariaDescribedby, description !== undefined && description !== null ? descriptionId : undefined].filter(Boolean).join(' ') || undefined;
  const triggerState = React.useContext(AriaOverlayTriggerStateContext);
  useOpenerFocusFallback();
  // RAC routes slot="close" buttons through this state's close; those
  // explicit actions still close a non-dismissable Dialog.
  const explicitCloseState = React.useMemo(() => triggerState && { ...triggerState, close: explicitClose }, [triggerState, explicitClose]);
  const dialog = React.createElement(AriaDialog, { ...props, ref: contentRef, className: classNames(classNames('muxui-dialog', className), panelClassName), 'aria-label': ariaLabel, 'aria-describedby': describedby, ...{ 'data-muxui-presentation': presentation } },
    // The grip a sheet is dragged by. Dragging only repeats what Escape, an outside press and the close button do, so
    // the grip is hidden from assistive technology, and a sheet that cannot be dismissed has none.
    presentation === 'sheet' && dismissable ? React.createElement('div', { className: 'muxui-dialog__grip', 'aria-hidden': 'true' }) : null,
    hasRenderableLabel(title) ? React.createElement(AriaHeading, { slot: 'title', className: classNames('muxui-dialog__title', titleClassName) }, title) : null,
    description !== undefined && description !== null ? React.createElement('p', { id: descriptionId, className: classNames('muxui-dialog__description', descriptionClassName) }, description) : null,
    React.createElement('div', { className: classNames('muxui-dialog__content', contentClassName) }, children),
    actions !== undefined && actions !== null ? React.createElement('div', { className: classNames('muxui-dialog__actions', actionsClassName) }, actions) : null,
    dismissable ? React.createElement(IconButton, { slot: 'close', size: 'sm', className: classNames('muxui-dialog__close', closeClassName), 'aria-label': labels.dialogClose }, React.createElement(XIcon, { className: 'muxui-dialog__close-icon', 'aria-hidden': 'true', focusable: 'false', size: 16 })) : null);
  return React.createElement(AriaOverlayTriggerStateContext.Provider, { value: explicitCloseState }, dialog);
}

/** The open state a Dialog or Popover keeps for itself or hands back to its caller. */
interface DialogTriggerState {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  close: () => void;
}

interface DialogOverlayProps {
  dismissable: boolean;
  presentation: DialogPresentation;
  backdropClassName?: string;
  children?: ReactNode;
  state: DialogTriggerState;
  insideTrigger: boolean;
  originRef: RefObject<Element | null>;
}

function DialogOverlay({ dismissable, presentation, backdropClassName, children, state, insideTrigger, originRef }: DialogOverlayProps) {
  const isOpen = Boolean(state.isOpen);
  const [phase, setPhase] = React.useState({ open: isOpen, exiting: false });
  if (phase.open !== isOpen) setPhase({ open: isOpen, exiting: !isOpen });
  const [backdrop, setBackdrop] = React.useState<HTMLDivElement | null>(null);
  const popoverContext = React.useContext(AriaPopoverContext);
  // Only a Dialog with its own trigger reads React Aria's context: a modal does not clear it, so one without a trigger,
  // declared inside another Dialog, would read that Dialog's trigger in place of where it is declared.
  const triggerRef = insideTrigger ? (popoverContext && 'triggerRef' in popoverContext ? popoverContext.triggerRef : undefined) ?? originRef : originRef;

  const releaseExit = React.useCallback(() => {
    setPhase((current) => current.open || !current.exiting ? current : { ...current, exiting: false });
  }, []);
  // The backdrop reads the reduced inputs itself, from the trigger the panel reads them from: the panel reads the
  // backdrop's marker as a scope, so a marker the panel wrote here would keep it reduced. A Dialog's own
  // data-muxui-motion lands on the panel, inside the backdrop, so the backdrop reads that attribute (never the
  // panel's marker) as well.
  useIsomorphicLayoutEffect(() => {
    if (!backdrop) return undefined;
    let scopeReduced = false;
    const sync = () => {
      const reduced = scopeReduced || backdrop.querySelector('.muxui-dialog')?.getAttribute('data-muxui-motion') === 'reduced';
      backdrop.toggleAttribute('data-muxui-motion-reduced', reduced);
      if (!reduced || typeof backdrop.getAnimations !== 'function') return;
      const CSSTransition = backdrop.ownerDocument.defaultView?.CSSTransition;
      if (!CSSTransition) return;
      // A centred Dialog's backdrop fades its opacity; a sheet's fades its scrim colour.
      for (const animation of backdrop.getAnimations()) {
        if (animation instanceof CSSTransition && (animation.transitionProperty === 'opacity' || animation.transitionProperty === 'background-color')) endAnimation(animation);
      }
    };
    const disconnect = observeReducedMotion(backdrop, triggerRef.current, (reduced) => {
      scopeReduced = reduced;
      sync();
    });
    const panelObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(sync);
    panelObserver?.observe(backdrop, { subtree: true, attributes: true, attributeFilter: ['data-muxui-motion'] });
    return () => {
      disconnect();
      panelObserver?.disconnect();
      backdrop.removeAttribute('data-muxui-motion-reduced');
    };
  }, [backdrop, triggerRef]);
  const overlayProps: ModalOverlayProps & RefAttributes<HTMLDivElement> = {
    ref: setBackdrop,
    isDismissable: dismissable,
    isKeyboardDismissDisabled: !dismissable,
    className: classNames('muxui-dialog__backdrop', backdropClassName),
    isExiting: !isOpen && phase.exiting,
    ...{ 'data-muxui-presentation': presentation },
  };
  if (!insideTrigger) {
    overlayProps.isOpen = isOpen;
    overlayProps.onOpenChange = state.onOpenChange;
  }
  return React.createElement(AriaModalOverlay, overlayProps,
    React.createElement(DialogMotion, { originRef: triggerRef, sheet: presentation === 'sheet', draggable: dismissable, onExitComplete: releaseExit }, children));
}

function useDialogTriggerState({ open, defaultOpen, dismissable, onOpenChange }: { open?: boolean; defaultOpen: boolean; dismissable: boolean; onOpenChange?: (open: boolean) => void }): DialogTriggerState {
  const controlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const close = React.useCallback(() => {
    if (!controlled) setUncontrolledOpen(false);
    onOpenChange?.(false);
  }, [controlled, onOpenChange]);
  // RAC sends Escape, outside press, hidden dismiss buttons, and trigger
  // toggles here; dismissable false rejects those accidental close requests.
  const handleOpenChange = React.useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      if (dismissable) close();
      return;
    }
    if (!controlled) setUncontrolledOpen(true);
    onOpenChange?.(true);
  }, [close, controlled, dismissable, onOpenChange]);
  return {
    isOpen: controlled ? open : uncontrolledOpen,
    onOpenChange: handleOpenChange,
    close,
  };
}

/** How a floating overlay is placed beside its trigger. */
export type MuxUIPlacement = 'top' | 'bottom' | 'start' | 'end' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end' | 'start-top' | 'start-bottom' | 'end-top' | 'end-bottom';

/** An overlay's accessible name: an aria-label, or the id of the element that labels it, but not both. */
export type OverlayAccessibleName = { 'aria-label': string; 'aria-labelledby'?: never } | { 'aria-label'?: never; 'aria-labelledby': string };

/**
 * The props Mux UI defines for Dialog; the catalog's web.react API is derived from this
 * interface (Decision 0031). The children fill the content, and the accessible name is
 * the title, or else the native aria-label or aria-labelledby.
 */
export interface DialogOwnProps {
  /** The heading, which also names the Dialog. Without one, the Dialog needs an aria-label or aria-labelledby, and a blank title does not count. */
  title?: Exclude<ReactNode, null | undefined | boolean>;
  /** Supporting text under the title, which also describes the Dialog. */
  description?: ReactNode;
  /** The buttons under the content. */
  actions?: ReactNode;
  /** Whether the Dialog is open, when the caller controls it. */
  open?: boolean;
  /** Whether the Dialog starts open, when it controls itself. */
  defaultOpen?: boolean;
  /** Whether Escape, an outside press, the trigger, and the built-in close button close the Dialog. When false, the Dialog renders no close button of its own, and only a button in the close slot closes it. */
  dismissable?: boolean;
  /** Where the Dialog appears: center places it in the middle of the viewport; sheet places it along the bottom edge of the visible viewport, where a drag down from its grip or title dismisses it as Escape and an outside press do. */
  presentation?: 'center' | 'sheet';
  /** The element that opens the Dialog. Without one, only open or defaultOpen opens it. */
  trigger?: ReactElement;
  /** A class added to the backdrop beside Mux UI's own. */
  backdropClassName?: string;
  /** A class added to the dialog panel beside Mux UI's own. */
  panelClassName?: string;
  /** A class added to the title beside Mux UI's own. */
  titleClassName?: string;
  /** A class added to the description beside Mux UI's own. */
  descriptionClassName?: string;
  /** A class added to the content beside Mux UI's own. */
  contentClassName?: string;
  /** A class added to the actions beside Mux UI's own. */
  actionsClassName?: string;
  /** A class added to the built-in close button beside Mux UI's own. */
  closeClassName?: string;
  /** Reports the Dialog opening or closing. A Dialog that is not dismissable reports no close from Escape, an outside press, or the trigger. */
  onOpenChange?: (open: boolean) => void;
}

// A title names the Dialog, or the Dialog takes an aria-label or aria-labelledby of its own: the
// public type is the union of those arms, with the title's own type in the first.
type DialogArms =
  | { title: Exclude<ReactNode, null | undefined | boolean>; 'aria-label'?: string; 'aria-labelledby'?: string }
  | ({ title?: never } & OverlayAccessibleName);

export type DialogProps = Omit<DialogOwnProps, 'title'> & { 'aria-describedby'?: string; children?: ReactNode; className?: string } & DialogArms;

/** RAC Modal/ModalOverlay provide topmost overlay arbitration, inertness, focus scope, and portal lifecycle. */
export const Dialog: ForwardRefExoticComponent<DialogProps & RefAttributes<HTMLElement>> = /*#__PURE__*/ (() => {
  const component = React.forwardRef<HTMLElement, DialogProps>(function Dialog({
    children,
    title,
    open,
    defaultOpen = false,
    dismissable = true,
    presentation = 'center',
    description,
    actions,
    backdropClassName,
    panelClassName,
    titleClassName,
    descriptionClassName,
    contentClassName,
    actionsClassName,
    closeClassName,
    trigger,
    onOpenChange,
    className,
    'aria-label': ariaLabel,
    ...props
  }, ref) {
    const hasTitle = hasRenderableLabel(title);
    if (!hasTitle && !hasAccessibleName(ariaLabel) && !hasAccessibleName(props['aria-labelledby'])) throw new Error('Dialog requires a title or accessible name');
    const resolvedPresentation = normalizeDialogPresentation(presentation);
    const triggerState = useDialogTriggerState({ open, defaultOpen, dismissable, onOpenChange });
    const hasTrigger = React.isValidElement(trigger);
    const motionOriginRef = React.useRef<HTMLSpanElement>(null);
    const content = React.createElement(DialogOverlay, { dismissable, presentation: resolvedPresentation, backdropClassName, state: triggerState, insideTrigger: hasTrigger, originRef: motionOriginRef },
      React.createElement(DialogContent, { ...props, contentRef: ref, title, description, actions, ariaLabel, dismissable, presentation: resolvedPresentation, explicitClose: triggerState.close, className, panelClassName, titleClassName, descriptionClassName, contentClassName, actionsClassName, closeClassName }, children));
    if (hasTrigger) {
      return React.createElement(AriaDialogTrigger, { isOpen: triggerState.isOpen, onOpenChange: triggerState.onOpenChange, children: CHILDREN_FOLLOW }, pressableTrigger(trigger, false, 'muxui-dialog__trigger'), content);
    }
    return React.createElement(React.Fragment, null,
      React.createElement('span', { ref: motionOriginRef, className: 'muxui-dialog__motion-origin', hidden: true, 'aria-hidden': 'true' }),
      content);
  });
  component.displayName = 'Dialog';
  return component;
})();

// The attributes that pick a scope's palette: the color scheme, and the preset theme and contrast beside it. A scoped
// overlay copies what it needs of them from around its trigger, because the palette is chosen from the attributes on
// one element and the portal sits outside them.
const SCOPE_ATTRIBUTES = ['data-muxui-color-scheme', 'data-muxui-theme', 'data-muxui-contrast'] as const;

interface ColorScope {
  colorScheme: ColorMode;
  theme?: string;
  contrast?: string;
}

// The scope an element sits in. The scheme is the nearest one at or above `schemeFrom`, where only dark counts as dark,
// as the stylesheet reads it, so a page that sets none is light. The theme and contrast each come from the nearest
// element at or above `element` that carries it, else from the document root.
function readColorScope(element: Element, schemeFrom: Element | null = element): ColorScope {
  const root = element.ownerDocument.documentElement;
  const read = (name: string, from: Element | null) => (from?.closest(`[${name}]`) ?? root).getAttribute(name) ?? undefined;
  return {
    colorScheme: read('data-muxui-color-scheme', schemeFrom) === 'dark' ? 'dark' : 'light',
    theme: read('data-muxui-theme', element),
    contrast: read('data-muxui-contrast', element),
  };
}

const sameScope = (a: ColorScope | null, b: ColorScope) => a?.colorScheme === b.colorScheme && a.theme === b.theme && a.contrast === b.contrast;

/**
 * The scope around a node. `source` returns the node, or null for none; on the client it is read during every render,
 * so an overlay that opens paints its scope on its first frame and transitions nothing from another scheme. While
 * `source` returns null the last scope read stays, so a closing overlay keeps its scheme through its exit. After each
 * render a MutationObserver watches the node and its ancestors and re-renders when the scheme, theme or contrast there
 * changes; a node replaced since the last render is watched in its place, one replaced without a render is not read
 * before the next, and a node moved under other ancestors keeps the old ones watched until it changes. Watching stops
 * when `source` returns null or the component unmounts. The server reads nothing.
 */
function useColorScope(source: () => Element | null, read: (node: Element) => ColorScope = readColorScope): ColorScope | null {
  // The scope last read, which a render reuses while the source is gone.
  const last = React.useRef<ColorScope | null>(null);
  const [, rerender] = React.useReducer((count: number) => count + 1, 0);
  const node = typeof window === 'undefined' ? null : source();
  if (node) {
    const next = read(node);
    if (!sameScope(last.current, next)) last.current = next;
  }
  // The node being watched, and what stops the watching.
  const watching = React.useRef<{ node: Element; stop: () => void } | null>(null);
  const watch = () => {
    const current = source();
    if ((watching.current?.node ?? null) === current) return;
    watching.current?.stop();
    watching.current = null;
    if (!current) return;
    // Re-renders only when what the node reads differs from what was rendered, which also covers a node whose ref was
    // set after the render, so a render that finds the same node watched costs no further render.
    const sync = () => {
      if (!sameScope(last.current, read(current))) rerender();
    };
    sync();
    watching.current = { node: current, stop: observeAncestorAttributes([current, current.ownerDocument.documentElement], SCOPE_ATTRIBUTES, sync) };
  };
  // Before paint, so a node whose ref was set by this commit is read before its first frame. React attaches refs in
  // tree order, though, so a ref on an element after this one, such as a later anchor, is set only after this runs: the
  // passive effect, after the whole commit, sees it.
  useIsomorphicLayoutEffect(watch);
  React.useEffect(watch);
  useIsomorphicLayoutEffect(() => () => {
    watching.current?.stop();
    watching.current = null;
  }, []);
  return last.current;
}

interface PopoverSurfaceProps {
  modal: boolean;
  /** Whether the Popover is requested open; false while it stays mounted for its exit animation. */
  open: boolean;
  surfaceRef: RefObject<HTMLElement | null>;
  children?: ReactNode;
  onPointerDownCapture: () => void;
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  className: string;
}

/**
 * Brings a control that takes focus inside a scrolling Popover or preview fully inside the scroller's scroll padding, so
 * its focus ring is not clipped. Chromium and Firefox already scroll that far when focus moves; WebKit's focus scroll
 * ignores scroll padding and stops about two pixels from the edge, while its scrollIntoView honours it. Focus that
 * reaches the handler through a portal, such as a nested Select's list, is outside the scroller and left alone.
 */
function revealFocusInScrollPadding(event: FocusEvent<HTMLElement>) {
  const scroller = event.currentTarget.closest<HTMLElement>('.muxui-popover, .muxui-preview-trigger');
  const target = event.target;
  // A preview card's content, its Tab stop, is taller than the card; scrolling it into view would scroll the page.
  if (!scroller || target === scroller || target === event.currentTarget || !scroller.contains(target)) return;
  const style = getComputedStyle(scroller);
  const top = scroller.getBoundingClientRect().top + scroller.clientTop;
  const rect = target.getBoundingClientRect();
  // One pixel of slack keeps sub-pixel layout from scrolling a control that is already in place.
  const above = rect.top < top + (parseFloat(style.scrollPaddingTop) || 0) - 1;
  const below = rect.bottom > top + scroller.clientHeight - (parseFloat(style.scrollPaddingBottom) || 0) + 1;
  if (above || below) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Whether Tab can reach anything inside `element`. isTabbable counts a control in a disabled fieldset, which Tab skips. */
function hasTabbable(element: HTMLElement) {
  for (const node of element.querySelectorAll('*')) {
    if (isTabbable(node) && !node.matches(':disabled')) return true;
  }
  return false;
}

// Attributes that can change whether a descendant is tabbable; the filter keeps React Aria's data-* churn out.
// `type` covers an input changing to or from hidden, `controls` a media element gaining or losing its controls.
const TABBABLE_ATTRIBUTES = ['tabindex', 'disabled', 'hidden', 'inert', 'href', 'contenteditable', 'class', 'style', 'open', 'type', 'controls'];

/**
 * Whether a scrolling overlay surface needs a tab stop: while it overflows and its content holds nothing Tab can reach
 * (#572), so the keyboard can reach and scroll it. The stop goes on the surface itself or, in a preview card, on the
 * content inside it, which is what `contentRef` names and what is searched. The surface's height is min(content, the
 * cap React Aria sets), so a change that crosses the overflow threshold resizes the surface itself and one
 * ResizeObserver on it is enough. Its first report also corrects a first measure taken before React Aria clamps it.
 * Only vertical overflow counts: content that overflows only sideways does not create a stop.
 * A surface given a fixed height is measured the same way, but its box no longer resizes as content crosses the
 * threshold, so text edited inside an existing node (not observed) updates the stop only at the next resize or
 * observed mutation.
 */
function useScrollTabStop(surfaceRef: RefObject<HTMLElement | null>, contentRef: RefObject<HTMLElement | null>, enabled: boolean) {
  const [tabStop, setTabStop] = React.useState(false);
  React.useEffect(() => {
    const surface = surfaceRef.current;
    const content = contentRef.current;
    if (!enabled || !surface || !content) return undefined;
    // One pixel of slack keeps rounding from adding a stop.
    const update = () => setTabStop(surface.scrollHeight - surface.clientHeight > 1 && !hasTabbable(content));
    update();
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resizeObserver?.observe(surface);
    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(content, { subtree: true, childList: true, attributes: true, attributeFilter: TABBABLE_ATTRIBUTES });
    return () => {
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      setTabStop(false);
    };
  }, [surfaceRef, contentRef, enabled]);
  return enabled && tabStop;
}

// Which way each key scrolls a focused scroller, along which axis, and the one modifier (or none, '') it still scrolls
// with: Cmd or Option with Up or Down on macOS (to an end, by a page), Ctrl with Home or End elsewhere. Any other
// combination, such as Alt+Left (history), Alt+Home (home page) or Ctrl+Page Down (next tab), is not a scroll key.
// Space scrolls down, and up with Shift; Shift with any other key extends a selection, and passes. Left and Right are
// physical directions.
const SCROLL_KEYS = new Map([
  ['ArrowDown', { vertical: true, direction: 1, modifiers: ['', 'Alt', 'Meta'] }],
  ['ArrowUp', { vertical: true, direction: -1, modifiers: ['', 'Alt', 'Meta'] }],
  ['ArrowRight', { vertical: false, direction: 1, modifiers: [''] }],
  ['ArrowLeft', { vertical: false, direction: -1, modifiers: [''] }],
  ['End', { vertical: true, direction: 1, modifiers: ['', 'Control'] }],
  ['Home', { vertical: true, direction: -1, modifiers: ['', 'Control'] }],
  ['PageDown', { vertical: true, direction: 1, modifiers: [''] }],
  ['PageUp', { vertical: true, direction: -1, modifiers: [''] }],
  [' ', { vertical: true, direction: 1, modifiers: [''] }],
]);

/** How far `element` scrolls along an axis: its range, and where it is in it, from 0 at the top or left. */
function scrollPosition(element: Element, vertical: boolean) {
  const style = getComputedStyle(element);
  const flex = /flex/u.test(style.display);
  // Where the scroll origin is at the bottom or right, the offset runs from 0 there down to minus the range: a
  // column-reverse flex column, and sideways right to left or in a row-reverse flex row, but not both.
  const range = vertical ? element.scrollHeight - element.clientHeight : element.scrollWidth - element.clientWidth;
  const offset = vertical ? element.scrollTop : element.scrollLeft;
  const reversed = vertical ? flex && style.flexDirection === 'column-reverse' : (style.direction === 'rtl') !== (flex && style.flexDirection === 'row-reverse');
  return { range, at: reversed ? range + offset : offset };
}

// The element an event went down on, inside any open shadow root.
const composedTarget = (event: Event) => event.composedPath()[0];

/**
 * Whether a scroller on the event's path from its target up to `surface`, the surface included, can move `direction`
 * along an axis. The composed path passes through open shadow roots, and through a shadow tree's scroller around the
 * slot that shows a light-tree target.
 */
function canScrollBetween(event: Event, surface: Element, vertical: boolean, direction: number) {
  for (const node of event.composedPath()) {
    if (node instanceof Element && canScroll(node, vertical, direction)) return true;
    if (node === surface) return false;
  }
  return false;
}

/** Whether `element` scrolls along an axis and has room to move `direction` (1 down or right, -1 up or left). */
function canScroll(element: Element, vertical: boolean, direction: number) {
  const style = getComputedStyle(element);
  if (!/auto|scroll/u.test(vertical ? style.overflowY : style.overflowX)) return false;
  const { range, at } = scrollPosition(element, vertical);
  // One pixel of slack, as the Tab stop measure; at a fractional zoom a scroller can rest short of the rounded range at
  // its end, so the last 2px count as the end.
  return range > 1 && (direction < 0 ? at > 2 : at < range - 2);
}

/** Whether the focused element uses `key` itself: any key in a field, Space on a native control it presses. */
function keyUsedByTarget(target: Element, key: string) {
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target.matches('input[type=checkbox], input[type=button], input[type=submit], input[type=reset], input[type=image]')) return key === ' ';
  if (target.matches('input, textarea, select, audio[controls], video[controls]')) return true;
  return key === ' ' && target.matches('button, summary');
}

/**
 * Firefox and WebKit pass a scroll key at either end of a scroller to the page despite overscroll containment, and React
 * Aria closes a non-modal Popover when the page scrolls, so a key that would carry past the end of a scrolling Popover
 * or preview is cancelled, whether the surface or something inside it has focus. A key passes when the focused element
 * uses it, a handler already took it, or a scroller between the focus and the surface can still move that way. Keys from
 * a nested overlay in another portal reach this handler through React but are not inside the surface, and pass.
 */
function containScrollKeys(event: KeyboardEvent<HTMLElement>) {
  const surface = event.currentTarget.closest('.muxui-popover, .muxui-preview-trigger');
  // React retargets a key from inside a shadow root to its host, so the field the key went down on is read from the path.
  const target = composedTarget(event.nativeEvent);
  const scrollKey = SCROLL_KEYS.get(event.key);
  // Two or more held modifiers concatenate to a name no key lists.
  const modifier = `${event.ctrlKey ? 'Control' : ''}${event.altKey ? 'Alt' : ''}${event.metaKey ? 'Meta' : ''}`;
  if (!surface || !(event.target instanceof Element) || !(target instanceof Element) || !surface.contains(event.target) || event.defaultPrevented || !scrollKey?.modifiers.includes(modifier)) return;
  if ((event.shiftKey && event.key !== ' ') || keyUsedByTarget(target, event.key)) return;
  const { vertical } = scrollKey;
  const direction = event.key === ' ' && event.shiftKey ? -1 : scrollKey.direction;
  // Content that fits is left alone, as the page's own to scroll.
  if (scrollPosition(surface, vertical).range <= 1 || canScrollBetween(event.nativeEvent, surface, vertical, direction)) return;
  event.preventDefault();
}

/**
 * Firefox passes a wheel gesture that starts at the end of a scroller to the page despite overscroll containment, which
 * closes a non-modal Popover as a scroll key does, so a wheel that nothing from its target to the surface can take is
 * cancelled. Each axis the gesture moves along counts, as a trackpad swipe drifts: it passes if something can take it
 * along any of them, and is cancelled only if the surface overflows along one of them. A Shift wheel with no sideways
 * delta moves sideways. A zoom gesture (Ctrl or Cmd, or a trackpad pinch) is left to the page.
 */
function containWheel(event: WheelEvent) {
  const surface = event.currentTarget;
  if (event.ctrlKey || event.metaKey || event.defaultPrevented || !(surface instanceof Element) || !(event.target instanceof Element) || !surface.contains(event.target)) return;
  const shifted = event.shiftKey && event.deltaX === 0;
  const deltaX = shifted ? event.deltaY : event.deltaX;
  const deltaY = shifted ? 0 : event.deltaY;
  const moved = ([[true, deltaY], [false, deltaX]] as const).filter(([, delta]) => delta !== 0);
  if (moved.some(([vertical, delta]) => canScrollBetween(event, surface, vertical, Math.sign(delta)))) return;
  if (moved.some(([vertical]) => scrollPosition(surface, vertical).range > 1)) event.preventDefault();
}

function PopoverSurface({ modal, open, surfaceRef, children, onPointerDownCapture, ...props }: PopoverSurfaceProps) {
  useOpenerFocusFallback();
  // A modal surface takes the stop too: it takes focus when it opens, but axe and Shift+Tab need it in the Tab order. A
  // surface that loses the stop while focused keeps focus, since only the tab index changes.
  const tabStop = useScrollTabStop(surfaceRef, surfaceRef, open);
  // React's wheel listener is passive, so the wheel guard is a native one.
  React.useEffect(() => {
    const surface = surfaceRef.current;
    if (modal || !surface) return undefined;
    surface.addEventListener('wheel', containWheel, { passive: false });
    return () => surface.removeEventListener('wheel', containWheel);
  }, [modal, surfaceRef]);
  React.useEffect(() => {
    const surface = surfaceRef.current;
    if (modal && surface && !surface.contains(surface.ownerDocument.activeElement)) {
      surface.focus({ preventScroll: true });
    }
  }, [modal, surfaceRef]);
  // A stable scope releases containment without resetting consumer content.
  // The enclosing RAC Popover remains the focus-restoration owner.
  // A modal Popover needs no scroll key containment: React Aria locks the page's scroll while it is open.
  return React.createElement(FocusScope, {
    contain: modal,
    children: React.createElement('section', { ...props, ref: surfaceRef, role: 'dialog', tabIndex: tabStop ? 0 : -1, onPointerDownCapture, onFocus: revealFocusInScrollPadding, onKeyDown: modal ? undefined : containScrollKeys }, children),
  });
}

interface PopupContentProps {
  children?: ReactNode;
  className?: string;
  geometry: OverlayGeometry;
  dismissable: boolean;
  anchorRef?: RefObject<Element | null>;
  modal?: boolean;
  colorScheme?: ColorMode | 'inherit';
  onDismissOutside?: () => void;
  explicitClose: () => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

const PopupContent = /*#__PURE__*/ React.forwardRef<HTMLElement, PopupContentProps>(function PopupContent({ children, className, geometry, dismissable, anchorRef, modal = true, colorScheme, onDismissOutside, explicitClose, 'aria-label': ariaLabel, 'aria-labelledby': ariaLabelledby, ...props }, ref) {
  const dialogContext = React.useContext(AriaDialogContext);
  const popoverContext = React.useContext(AriaPopoverContext);
  const triggerRef = popoverContext && 'triggerRef' in popoverContext ? popoverContext.triggerRef : undefined;
  const open = React.useContext(AriaOverlayTriggerStateContext)?.isOpen === true;
  // An explicit scheme reads the theme and contrast around the trigger; inherit reads the scheme as well, from the
  // anchor's element when there is one, since that is where the Popover sits, and from the trigger until it mounts.
  const scope = useColorScope(() => {
    if (colorScheme === undefined || !open) return null;
    return (colorScheme === 'inherit' ? anchorRef?.current ?? triggerRef?.current : triggerRef?.current) ?? null;
  });
  const positionerRef = React.useRef<HTMLElement | null>(null);
  const surfaceRef = React.useRef<HTMLElement | null>(null);
  const setRef = React.useMemo(() => mergeRefs(positionerRef, ref), [ref]);
  // RAC never dismisses a non-modal popover on outside press. Presses inside
  // this popover's React tree, including portaled descendants, are not outside;
  // trigger presses are left to the trigger's own toggle.
  const pressedInsideRef = React.useRef(false);
  // Like RAC Dialog, a slot="close" button in the content closes the popover,
  // even when dismissable is false; it also stops an enclosing overlay's close
  // slot from leaking in.
  const buttonSlots = React.useMemo(() => ({ slots: { [ARIA_DEFAULT_SLOT]: {}, close: { onPress: explicitClose } } }), [explicitClose]);
  useInteractOutside({
    ref: positionerRef,
    isDisabled: !onDismissOutside,
    onInteractOutsideStart: () => {
      pressedInsideRef.current = false;
    },
    onInteractOutside: (event) => {
      if (pressedInsideRef.current || triggerRef?.current?.contains(event.target as Node)) return;
      onDismissOutside?.();
    },
  });
  return React.createElement(PopoverMotion, {
    ...props,
    ref: setRef,
    anchorRef,
    placement: geometry.placement,
    offset: geometry.offset,
    crossOffset: geometry.crossOffset,
    shouldFlip: geometry.shouldFlip,
    containerPadding: geometry.containerPadding,
    // The surface scrolls, not the positioner, so React Aria keeps the focused element where it was in the surface
    // when it repositions, such as when the viewport shrinks.
    scrollRef: surfaceRef,
    isNonModal: !modal,
    'data-muxui-modal': modal,
    // The positioner wraps the surface, so the scheme's rules reach the surface and everything inside it.
    ...(colorScheme !== undefined && { 'data-muxui-color-scheme': colorScheme === 'inherit' ? scope?.colorScheme : colorScheme, 'data-muxui-theme': scope?.theme, 'data-muxui-contrast': scope?.contrast }),
    className: 'muxui-popover__positioner',
    isKeyboardDismissDisabled: !dismissable,
    shouldCloseOnInteractOutside: dismissable ? undefined : () => false,
  }, React.createElement(PopoverSurface, {
    modal,
    open,
    surfaceRef,
    // Capture phase: RAC's usePress stops pointerdown propagation.
    onPointerDownCapture: () => {
      pressedInsideRef.current = true;
    },
    id: dialogContext && 'id' in dialogContext ? dialogContext.id : undefined,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledby,
    className: classNames('muxui-popover', className),
  }, React.createElement(AriaButtonContext.Provider, { value: buttonSlots }, children)));
});

/**
 * The props Mux UI defines for Popover; the catalog's web.react API is derived from this
 * type (Decision 0031). The children fill the popover, and the accessible name is
 * the native aria-label or aria-labelledby.
 * It is a type literal, not an interface, so the public props type stays assignable to
 * Record<string, unknown>, as it was before the move.
 */
export type PopoverOwnProps = {
  /** The focusable element that opens the Popover. Pressing it toggles the Popover. */
  trigger: ReactElement;
  /** Whether the Popover is open, when the caller controls it. */
  open?: boolean;
  /** Whether the Popover starts open, when it controls itself. */
  defaultOpen?: boolean;
  /** Whether Escape, an outside press, and the trigger close the Popover. When false, only a button in the close slot closes it, in modal and non-modal mode alike. */
  dismissable?: boolean;
  /** Where the Popover opens against its trigger or anchorRef. start and end follow the locale direction. */
  placement?: MuxUIPlacement;
  /** The distance in pixels between the Popover and its trigger, along the placement's side. */
  offset?: number;
  /** The shift in pixels along the side the Popover is placed against. */
  crossOffset?: number;
  /** Whether the Popover moves to the opposite side when the placed side has no room. */
  shouldFlip?: boolean;
  /** The least distance in pixels between the Popover and the edge of the viewport. Must not be negative. */
  containerPadding?: number;
  /** Whether the Popover contains focus until it closes. When false, it is non-blocking: it has no focus containment, outside-content exclusion, or scroll locking. */
  modal?: boolean;
  /** Makes the open Popover a scope of this color scheme, whatever the page's. Its surface is that scheme's raised popup surface, not the strong surface an unscoped Popover has, and its text and any Mux UI component inside follow the scheme. inherit takes the scheme of the trigger's nearest scope, or of anchorRef's element once the Popover renders after that element mounts, falling back to the document root and to light where nothing sets one. A Popover already open on its first client render reads its scope just after mounting, so colors inside it can ease in from the page's scheme. Unset leaves the Popover as the page styles it. A scoped Popover also carries the data-muxui-theme and data-muxui-contrast it reads from its trigger's nearest scope, or anchorRef's with inherit, or from the document root, when it opens. While it is open it follows a change to either, and with inherit to the scheme, on that element or its ancestors, and it picks up a replaced trigger node on its next render or the next time it opens. A trigger node moved under other ancestors while open is not watched there until it reopens. */
  colorScheme?: ColorMode | 'inherit';
  /** Reports the Popover opening or closing. */
  onOpenChange?: (open: boolean) => void;
};

export type PopoverProps = PopoverOwnProps & { children: ReactNode; className?: string; anchorRef?: RefObject<Element | null> } & OverlayAccessibleName;

/** RAC Popover owns positioning and dismissal; FocusScope controls optional focus containment. */
export const Popover: ForwardRefExoticComponent<PopoverProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ React.forwardRef<HTMLDivElement, PopoverProps>(function Popover({
  children,
  trigger,
  open,
  defaultOpen = false,
  dismissable = true,
  placement = POPOVER_GEOMETRY.placement,
  offset = POPOVER_GEOMETRY.offset,
  crossOffset = POPOVER_GEOMETRY.crossOffset,
  shouldFlip = POPOVER_GEOMETRY.shouldFlip,
  containerPadding = POPOVER_GEOMETRY.containerPadding,
  anchorRef,
  modal = true,
  colorScheme,
  onOpenChange,
  className,
  ...props
}, ref) {
  if (!React.isValidElement<TriggerElementProps>(trigger)) throw new Error('Popover requires a focusable React element as trigger');
  if (!hasAccessibleName(props['aria-label']) && !hasAccessibleName(props['aria-labelledby'])) throw new Error('Popover requires an accessible name');
  const geometry = overlayGeometry({ placement, offset, crossOffset, shouldFlip, containerPadding }, POPOVER_GEOMETRY, 'Popover');
  const normalizedModal = normalizeBoolean(modal, true, 'Popover modal');
  const triggerState = useDialogTriggerState({ open, defaultOpen, dismissable, onOpenChange });
  // Focus stays on the trigger of a non-modal popover, outside RAC's Escape handling.
  const dismissNonModal = triggerState.isOpen && !normalizedModal && dismissable ? triggerState.close : undefined;
  // React Aria stops every key on a control whose keydown handler runs unless the handler passes it on, so a key this
  // handler leaves alone goes on to the overlays and controls around the trigger, as it would with no handler. A
  // trigger with its own handler leaves that choice to it.
  const ownKeyDown = trigger.props.onKeyDown;
  const onTriggerKeyDown = (event: KeyboardEvent & { continuePropagation?: () => void }) => {
    if (event.key !== 'Escape' || !dismissNonModal) {
      if (!ownKeyDown) event.continuePropagation?.();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    dismissNonModal();
  };
  const dismissibleTrigger = React.cloneElement(trigger, { onKeyDown: composeEventHandlers(ownKeyDown, onTriggerKeyDown) });
  const content = React.createElement(PopupContent, { ...props, ref, geometry, className, dismissable, anchorRef, modal: normalizedModal, colorScheme, onDismissOutside: dismissNonModal, explicitClose: triggerState.close }, children);
  return React.createElement(AriaDialogTrigger, { isOpen: triggerState.isOpen, onOpenChange: triggerState.onOpenChange, children: CHILDREN_FOLLOW }, pressableTrigger(dismissibleTrigger, false, 'muxui-popover__trigger'), content);
});

function useDisabledTimedOverlay({ disabled, open, defaultOpen, onOpenChange }: { disabled: boolean; open?: boolean; defaultOpen: boolean; onOpenChange?: (open: boolean) => void }) {
  const controlled = open !== undefined;
  const disabledRef = React.useRef(disabled);
  const openRef = React.useRef(controlled ? open === true : defaultOpen);
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(controlled || disabled ? false : defaultOpen);
  const pendingRef = React.useRef(false);
  // Initial disabled state masks the trigger without representing a transition.
  const previousDisabledRef = React.useRef(disabled);
  const suppressStaleOpenRef = React.useRef(false);
  // Written once React commits, so a render it throws away, such as a suspended transition, changes nothing.
  useIsomorphicLayoutEffect(() => {
    disabledRef.current = disabled;
    if (controlled) openRef.current = open === true;
  });

  const markPending = React.useCallback(() => {
    if (!disabledRef.current) {
      pendingRef.current = true;
      suppressStaleOpenRef.current = false;
    }
  }, []);
  const clearPending = React.useCallback(() => {
    pendingRef.current = false;
  }, []);
  const handleOpenChange = React.useCallback((nextOpen: boolean) => {
    if (disabledRef.current) return;
    if (nextOpen && suppressStaleOpenRef.current && !pendingRef.current) {
      suppressStaleOpenRef.current = false;
      return;
    }
    suppressStaleOpenRef.current = false;
    openRef.current = nextOpen;
    if (!nextOpen) pendingRef.current = false;
    if (!controlled) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }, [controlled, onOpenChange]);

  React.useEffect(() => {
    const wasDisabled = previousDisabledRef.current;
    if (disabled && !wasDisabled) {
      const wasOpen = controlled ? open === true : openRef.current;
      const shouldRequestClose = wasOpen || pendingRef.current;
      openRef.current = false;
      pendingRef.current = false;
      suppressStaleOpenRef.current = true;
      if (!controlled) setUncontrolledOpen(false);
      if (shouldRequestClose) onOpenChange?.(false);
    } else if (!disabled && wasDisabled) {
      // The adapter-owned uncontrolled state remains closed after a disable cycle.
      pendingRef.current = false;
    }
    previousDisabledRef.current = disabled;
  }, [controlled, disabled, onOpenChange, open]);

  return {
    controlled,
    disabledRef,
    isOpen: disabled ? false : controlled ? open === true : uncontrolledOpen,
    markPending,
    clearPending,
    handleOpenChange,
  };
}

// Disabling a timed overlay only suppresses the overlay; the consumer's
// trigger keeps working, so it is never marked disabled.
function overlayTrigger(trigger: ReactNode, { disabled, className, markPending, clearPending }: { disabled: boolean; className?: string; markPending: () => void; clearPending: () => void }) {
  if (!React.isValidElement<TriggerElementProps>(trigger)) return trigger;
  return React.cloneElement(trigger, {
    className: classNames(trigger.props.className, className),
    onPointerEnter: composeEventHandlers(trigger.props.onPointerEnter, disabled ? undefined : markPending),
    onPointerDown: composeEventHandlers(trigger.props.onPointerDown, disabled ? undefined : markPending),
    onMouseEnter: composeEventHandlers(trigger.props.onMouseEnter, disabled ? undefined : markPending),
    onTouchStart: composeEventHandlers(trigger.props.onTouchStart, disabled ? undefined : markPending),
    onFocus: composeEventHandlers(trigger.props.onFocus, disabled ? undefined : markPending),
    onKeyDown: composeEventHandlers(trigger.props.onKeyDown, disabled ? undefined : markPending),
    onPointerLeave: composeEventHandlers(trigger.props.onPointerLeave, clearPending),
    onMouseLeave: composeEventHandlers(trigger.props.onMouseLeave, clearPending),
    onBlur: composeEventHandlers(trigger.props.onBlur, clearPending),
  });
}

/**
 * The props Mux UI defines for PreviewTrigger; the catalog's web.react API is derived from
 * this type (Decision 0031). The children fill the preview, and the accessible name is
 * the native aria-label or aria-labelledby.
 * It is a type literal, not an interface, so the public props type stays assignable to
 * Record<string, unknown>, as it was before the move.
 */
export type PreviewTriggerOwnProps = {
  /** The focusable element that opens the preview. Disabling the preview leaves it operable. */
  trigger: ReactElement;
  /** How long a hover waits before the preview opens, in milliseconds. */
  delay?: number;
  /** How long the preview stays open after the pointer leaves, in milliseconds. */
  closeDelay?: number;
  /** Whether the preview is open, when the caller controls it. */
  open?: boolean;
  /** Whether the preview starts open, when it controls itself. */
  defaultOpen?: boolean;
  /** Disables the preview: it does not open, and an open one closes. The trigger stays operable. */
  disabled?: boolean;
  /** Where the preview opens against its trigger. start and end follow the locale direction. */
  placement?: MuxUIPlacement;
  /** The distance in pixels between the preview and its trigger, along the placement's side. */
  offset?: number;
  /** The shift in pixels along the side the preview is placed against. */
  crossOffset?: number;
  /** Whether the preview moves to the opposite side when the placed side has no room. */
  shouldFlip?: boolean;
  /** The least distance in pixels between the preview and the edge of the viewport. Must not be negative. */
  containerPadding?: number;
  /** Reports the preview opening or closing. */
  onOpenChange?: (open: boolean) => void;
};

export type PreviewTriggerProps = PreviewTriggerOwnProps & { children: ReactNode; className?: string } & OverlayAccessibleName;

type PreviewTriggerState = Parameters<typeof usePreviewTrigger>[1];
type Timer = ReturnType<typeof setTimeout>;

/** One preview in previewRegistry, from when it starts to open until it has closed or is disabled. */
interface PreviewEntry {
  /** The previews whose cards hold this one, outermost first. */
  readonly ancestors: readonly PreviewEntry[];
  /** Whether the preview is rendered open. */
  open: boolean;
  /** Whether a close has been asked for and is waiting out closeDelay. */
  readonly closing: boolean;
  /** Closes at once, with no hold and no exit animation: an unrelated preview is opening. */
  closeNow(): void;
  /** A nested preview closed: a close this preview held goes ahead unless the pointer or focus is back on it. */
  release(): void;
}

/**
 * Mux's own registry of previews, kept apart from React Aria's tooltip registry, so a Tooltip neither closes a preview
 * nor shares its warm-up. As React Aria's registry did between previews: one unrelated preview is open at a time, so a
 * preview that starts to open closes the others at once, except the previews nested in it or holding it; and while the
 * group is warm, the next preview opens at once, with no enter or exit animation. A disabled preview takes no part.
 */
const previewRegistry: { entries: PreviewEntry[]; warm: boolean; cooldown: Timer | undefined } = { entries: [], warm: false, cooldown: undefined };
// React Aria's TOOLTIP_COOLDOWN (react-stately useTooltipTriggerState): the group stays warm this long after a close is
// asked for, or for the preview's closeDelay when that is longer, counted from the request.
const PREVIEW_COOLDOWN = 500;

// A warm swap's enter or exit runs with no transition instead of being skipped. React Aria's shouldSkipAnimation would
// unmount the closing card at once but leave its exit state 'exiting' with no element to finish it, so a later render
// without the skip remounted the card, invisible, exiting and never removed. With no transition, the exit has no
// animation to wait for and finishes in the same commit.
const INSTANT_TRANSITION = { transitionDuration: '0s' } as const;

const relatedPreviews = (a: PreviewEntry, b: PreviewEntry) => a === b || a.ancestors.includes(b) || b.ancestors.includes(a);

function coolPreviews(ms: number) {
  if (!previewRegistry.warm) return;
  if (previewRegistry.cooldown !== undefined) clearTimeout(previewRegistry.cooldown);
  previewRegistry.cooldown = setTimeout(() => {
    previewRegistry.cooldown = undefined;
    // A preview still open, and not waiting to close, keeps the group warm; its own close request starts the next
    // cooldown.
    if (!previewRegistry.entries.some((entry) => entry.open && !entry.closing)) previewRegistry.warm = false;
  }, ms);
}

/** The registry entries of the previews whose cards hold this one. */
const PreviewAncestorsContext = /*#__PURE__*/ React.createContext<readonly PreviewEntry[]>([]);

/**
 * The open state usePreviewTrigger drives: open() waits `delay` unless a close is pending or the previews are warm,
 * open(true) shows at once, close() waits `closeDelay` and close(true) closes at once.
 *
 * React Aria's own PreviewTrigger keeps this state in the global tooltip registry, where any Tooltip that opens closes
 * every other entry, so a Tooltip inside the preview closed the preview, and an open preview warmed the registry so
 * the inner Tooltip skipped its delay. This state uses previewRegistry instead: a Tooltip inside the preview, or
 * anywhere else, keeps its own delay and closes no preview.
 *
 * Overlays opened from the preview (a Menu, a Select, a nested Popover or PreviewTrigger) render in their own portals,
 * so to React Aria focus or the pointer on them is outside the preview. A close waits while focus is in such an
 * overlay, a mouse or pen rests on one, or a nested preview is open; once none holds, the close goes ahead after
 * `closeDelay` unless the pointer is back on the preview or its trigger, or keyboard focus is.
 */
function usePreviewTriggerState({ isOpen, onOpenChange, delay, closeDelay, disabled }: { isOpen: boolean; onOpenChange: (open: boolean) => void; delay: number; closeDelay: number; disabled: boolean }) {
  const ancestors = React.useContext(PreviewAncestorsContext);
  // The committed open state, an answer reported this tick that React has not rendered yet, and the last answer reported
  // since the preview last closed, which a consumer may apply later than this tick.
  const openRef = React.useRef(isOpen);
  const reportedRef = React.useRef<boolean | undefined>(undefined);
  const lastReportedRef = React.useRef<boolean | undefined>(undefined);
  const onOpenChangeRef = React.useRef(onOpenChange);
  const delaysRef = React.useRef({ delay, closeDelay });
  const disabledRef = React.useRef(disabled);
  const triggerRef = React.useRef<HTMLElement>(null);
  const popoverRef = React.useRef<HTMLElement>(null);
  const openTimer = React.useRef<Timer | undefined>(undefined);
  const closeTimer = React.useRef<Timer | undefined>(undefined);
  // The element in an overlay opened from the preview that has focus, and whether a close came while something held it.
  const nestedFocusRef = React.useRef<Element | null>(null);
  // The element in such an overlay that a mouse or pen is over, the id of that pointer, and the pointerover React last
  // passed through the content: one that reaches the document without passing through it went to an element outside
  // the preview's tree.
  const nestedPointerRef = React.useRef<Element | null>(null);
  const nestedPointerIdRef = React.useRef<number | undefined>(undefined);
  const pointerOverRef = React.useRef<Event | null>(null);
  const heldRef = React.useRef(false);
  // The open state a warm swap moves this preview to, whose enter or exit transition runs instantly. It applies only
  // while that state is rendered: a later close or open by another route (disabled, a controlled open) animates.
  const [instantFor, setInstantFor] = React.useState<boolean | undefined>(undefined);
  const instant = instantFor === isOpen;

  // Lazy state, not a memo, so the registry entry outlives a Fast Refresh; the nesting is read once, as a preview does
  // not move between cards.
  const [state] = React.useState(() => {
    // Set while unmounted, so a timer or a nested preview's release never reaches a removed preview.
    let disposed = false;
    const clear = (timer: React.RefObject<Timer | undefined>) => {
      if (timer.current !== undefined) clearTimeout(timer.current);
      timer.current = undefined;
    };
    // Reports only a change from what is rendered, or reported this tick, so a consumer never hears the same value twice;
    // `pending` reports a close to a consumer told to open that has not rendered it yet.
    const report = (next: boolean, pending = false) => {
      if (disposed || (!pending && (reportedRef.current ?? openRef.current) === next)) return;
      reportedRef.current = next;
      lastReportedRef.current = next;
      queueMicrotask(() => {
        reportedRef.current = undefined;
        // A declined open warmed the previews for nothing; the cooldown keeps them warm only while one is open.
        if (next && !openRef.current) coolPreviews(PREVIEW_COOLDOWN);
      });
      onOpenChangeRef.current(next);
    };
    const register = () => {
      if (!previewRegistry.entries.includes(entry)) previewRegistry.entries.push(entry);
      for (const other of [...previewRegistry.entries]) if (!relatedPreviews(entry, other)) other.closeNow();
    };
    // Leaves the registry, by any route: a held ancestor may now close, and the previews cool down unless one is open.
    // A cooldown already running counts from its close request, so leaving does not restart it.
    const leave = () => {
      const index = previewRegistry.entries.indexOf(entry);
      if (index < 0) return;
      previewRegistry.entries.splice(index, 1);
      for (const ancestor of entry.ancestors) ancestor.release();
      if (previewRegistry.cooldown === undefined) coolPreviews(PREVIEW_COOLDOWN);
    };
    // Focus is still on the element in a nested overlay that last took it; a lost blur cannot leave this set.
    const nestedFocus = () => {
      const node = nestedFocusRef.current;
      return Boolean(node?.isConnected && node.ownerDocument.activeElement === node);
    };
    // A node that has left the DOM holds nothing. Once the overlay under a resting pointer is removed, the browser sends
    // it a pointerover for what is under it now (observed in all three engines), which lets a held close go ahead.
    const nestedPointer = () => Boolean(nestedPointerRef.current?.isConnected);
    // A consumer told to open in an earlier tick that has not rendered it may still apply it, so a close is reported to
    // it too.
    const openPending = () => !openRef.current && reportedRef.current === undefined && lastReportedRef.current === true;
    // Another pointer than the one resting on a nested overlay says nothing about where that one is.
    const otherPointer = (event: { pointerId: number }) => nestedPointer() && event.pointerId !== nestedPointerIdRef.current;
    const held = () => nestedFocus() || nestedPointer() || previewRegistry.entries.some((other) => other.open && other.ancestors.includes(entry));
    // As usePreviewTrigger's own close check: focus keeps the preview open only while it is visible, which is while the
    // last interaction was not a pointer's.
    const engaged = () => [triggerRef.current, popoverRef.current].some((node) => node && ((getInteractionModality() !== 'pointer' && node.contains(node.ownerDocument.activeElement)) || node.matches(':hover')));
    const show = (skipAnimation: boolean) => {
      clear(openTimer);
      clear(closeTimer);
      heldRef.current = false;
      forcedClose = false;
      register();
      previewRegistry.warm = true;
      if (previewRegistry.cooldown !== undefined) clearTimeout(previewRegistry.cooldown);
      previewRegistry.cooldown = undefined;
      // A request for a preview that is already open (the pointer back on the trigger, focus, the pointer re-entering the
      // safe area) only cancels its close. It is no warm swap, so the preview keeps the instant state it opened with.
      if (!(reportedRef.current ?? openRef.current)) setInstantFor(skipAnimation ? true : undefined);
      report(true);
    };
    const hide = () => {
      clear(closeTimer);
      if (disposed) return;
      if (held()) {
        heldRef.current = true;
        return;
      }
      const released = heldRef.current;
      heldRef.current = false;
      // A close asked while something held the preview; usePreviewTrigger keeps an engaged preview open, so this does too.
      if (released && engaged()) return;
      setInstantFor(undefined);
      report(false, openPending());
    };
    // While disabled, open and close requests do nothing, so hovering or focusing the trigger closes no other preview
    // and starts or extends no cooldown. React Aria's hook is not disabled with the preview, as that would block the
    // trigger's own press.
    const open = (immediate?: boolean) => {
      if (disabledRef.current) return;
      // A card another preview has closed, before that close renders, does not take the group back on React Aria's
      // keep-open, as when the other trigger opens with the same pointer move that first enters this card's safe area:
      // the open would close that preview, while this one goes on to close. It still drops a pending close.
      if (immediate && forcedClose) {
        clear(closeTimer);
        return;
      }
      // A new request supersedes a close reported to a consumer that never applied the open before it.
      if (!openRef.current) lastReportedRef.current = undefined;
      const { delay } = delaysRef.current;
      const warm = previewRegistry.warm;
      // As React Aria does, a preview starting to open closes the unrelated ones at once, before its delay.
      if (!openRef.current) register();
      if (immediate || delay <= 0 || closeTimer.current !== undefined || warm) show(warm);
      else if (!openRef.current) {
        clear(openTimer);
        openTimer.current = setTimeout(() => show(false), delay);
      }
    };
    const close = (immediate?: boolean) => {
      if (disabledRef.current) return;
      clear(openTimer);
      // A new request, such as Escape, is not the resumption of a held one, so engaged focus does not keep it open.
      heldRef.current = false;
      coolPreviews(Math.max(PREVIEW_COOLDOWN, delaysRef.current.closeDelay));
      // A cancelled open leaves the registry.
      if (!openRef.current && reportedRef.current !== true) leave();
      if (immediate) hide();
      // A timer even for a closeDelay of 0, so focus that is moving into a nested overlay lands before the check.
      else if (closeTimer.current === undefined) closeTimer.current = setTimeout(hide, delaysRef.current.closeDelay);
    };
    const focusInside = () => {
      const active = triggerRef.current?.ownerDocument.activeElement;
      return Boolean(active && popoverRef.current?.contains(active)) || nestedFocus();
    };
    // Whether a close is asked for by a scroll that moves the card along with its trigger, as the page's does, while
    // keyboard focus is in the card or an overlay opened from it: moving that focus can be what scrolled the page.
    // React Aria calls close from its own scroll listener without the event, so this reads window.event, the event being
    // dispatched, as React DOM does. It is set in all three engines for a listener on window, where a page scroll is
    // heard, and undefined for one in a shadow tree, whose scroller cannot hold a card portalled to the body.
    const keepsOpenOnScroll = () => {
      const { event } = window;
      const card = popoverRef.current;
      if (event?.type !== 'scroll' || !card || (event.target instanceof Node && !event.target.contains(card))) return false;
      return getInteractionModality() !== 'pointer' && focusInside();
    };
    // Set from another preview closing this one at once until a render, which applies or refuses that close, or an open.
    let forcedClose = false;
    // Focus in a card that another preview closes at once, or in an overlay opened from it, goes back to the trigger once
    // the close commits, while the card is still mounted; a render that keeps the card open, as a controlled card
    // refusing the close does, drops the note. React Aria returns focus only to what had it when the card opened, which
    // for a card opened by hover is the page, and some engines move focus out of the closing card before that check
    // runs. The trigger's own focus handling is skipped while it takes focus here, so its card does not reopen; a
    // trigger that cannot take focus leaves it where the browser puts it.
    let focusToReturn = false;
    let returningFocus = false;
    const returnFocus = () => {
      if (!focusToReturn) return;
      focusToReturn = false;
      const trigger = triggerRef.current;
      if (!trigger || !focusInside()) return;
      returningFocus = true;
      try {
        trigger.focus({ preventScroll: true });
      } finally {
        returningFocus = false;
      }
    };
    // Something that held a close let go: the close goes ahead after closeDelay, counted from now, if nothing else holds.
    const resume = () => {
      if (heldRef.current && !disposed && closeTimer.current === undefined && !held()) closeTimer.current = setTimeout(hide, delaysRef.current.closeDelay);
    };
    const entry: PreviewEntry = {
      ancestors,
      open: false,
      get closing() {
        return closeTimer.current !== undefined;
      },
      closeNow() {
        clear(openTimer);
        clear(closeTimer);
        heldRef.current = false;
        forcedClose = true;
        focusToReturn = focusInside();
        // An open preview leaves once its close is committed, not when it is asked: a controlled one that declines stays
        // in the group, so the next preview to open asks it again.
        if (!openRef.current && reportedRef.current !== true) leave();
        setInstantFor(false);
        report(false, openPending());
      },
      release: resume,
    };
    return {
      entry,
      open,
      close,
      keepsOpenOnScroll,
      leave,
      returnFocus,
      // Whether the trigger is taking focus back from its closing card, when its own focus handling does nothing.
      returningFocus: () => returningFocus,
      // A render applies or refuses a forced close; one that keeps the card open drops a focus return it noted.
      rendered(open: boolean) {
        forcedClose = false;
        if (open) focusToReturn = false;
      },
      // A committed open by any route, its props included, joins the group as an open by interaction does: it closes
      // the unrelated previews and warms the group. An open committed after a close was reported is on its way out, and
      // closes nothing, but joins the group so that the next preview to open closes it, as a consumer may have applied
      // that close before the late open.
      opened() {
        if (lastReportedRef.current === false) {
          if (!previewRegistry.entries.includes(entry)) previewRegistry.entries.push(entry);
          return;
        }
        if (!previewRegistry.entries.includes(entry)) register();
        previewRegistry.warm = true;
        if (previewRegistry.cooldown !== undefined) clearTimeout(previewRegistry.cooldown);
        previewRegistry.cooldown = undefined;
      },
      // A committed close, by any route, drops a pending close, which would otherwise close a reopened preview, and the
      // hold, and leaves the registry.
      closed() {
        clear(closeTimer);
        nestedFocusRef.current = null;
        nestedPointerRef.current = null;
        heldRef.current = false;
        lastReportedRef.current = undefined;
        leave();
      },
      // Becoming disabled drops a pending open or close, which no later request can cancel, and leaves the registry.
      cancel() {
        clear(openTimer);
        clear(closeTimer);
        heldRef.current = false;
        leave();
      },
      mount() {
        disposed = false;
      },
      unmount() {
        disposed = true;
        clear(openTimer);
        clear(closeTimer);
        leave();
      },
      // React pointer events bubble through portals too. A touch leaves no hover behind, so it never holds the preview.
      onPointerOver(event: PointerEvent<HTMLElement>) {
        const target = event.target;
        if (otherPointer(event)) return;
        pointerOverRef.current = event.nativeEvent;
        nestedPointerRef.current = event.pointerType !== 'touch' && target instanceof Element && !event.currentTarget.contains(target) ? target : null;
        nestedPointerIdRef.current = event.pointerId;
      },
      // Every pointerover in the document, after React has handled it: the pointer is over a nested overlay only if
      // the content saw the event, and a held close goes ahead once it is not.
      pointerMoved(event: globalThis.PointerEvent) {
        if (otherPointer(event)) return;
        if (pointerOverRef.current !== event) nestedPointerRef.current = null;
        resume();
      },
      // A pointerout to nothing: the pointer left the window, or a pen left its range, so it rests on nothing. Moving into
      // a frame, embed or object sends one too, though the pointer still rests on the page.
      pointerOut(event: globalThis.PointerEvent) {
        if (event.relatedTarget !== null || event.pointerId !== nestedPointerIdRef.current) return;
        const target = event.target instanceof Node ? event.target.ownerDocument?.elementFromPoint(event.clientX, event.clientY) : null;
        if (target?.matches('iframe, embed, object')) return;
        nestedPointerRef.current = null;
        resume();
      },
      // Whether focus entering the card cancels a pending or held close, as React Aria's keep-open does. Focus moved into
      // the preview while it is closing, after mouse or pen input, does not keep it open: React Aria's own close check
      // counts focus only after a keyboard, and a Menu closed by a mouse or pen gives focus back to its trigger in the
      // card while the pointer that asked for the close is outside, where it would leave the card open until the pointer
      // came back. The close goes ahead as a held one does, closeDelay from now unless the pointer is then on the card or
      // its trigger. After a touch, a key or a screen reader, focus still keeps the card open.
      focusKeepsOpen() {
        const closing = closeTimer.current !== undefined || heldRef.current;
        const type = getPointerType();
        if (!closing || (type !== 'mouse' && type !== 'pen')) return true;
        clear(closeTimer);
        heldRef.current = true;
        resume();
        return false;
      },
      // React focus events bubble through portals, so the content sees focus move into and out of its nested overlays.
      onFocus(event: FocusEvent<HTMLElement>) {
        nestedFocusRef.current = event.currentTarget.contains(event.target) ? null : event.target;
      },
      onBlur(event: FocusEvent<HTMLElement>) {
        if (event.currentTarget.contains(event.target)) return;
        nestedFocusRef.current = null;
        resume();
      },
    };
  });
  // Written once React commits, so a render it throws away, such as a suspended transition, changes nothing.
  useIsomorphicLayoutEffect(() => {
    openRef.current = isOpen;
    onOpenChangeRef.current = onOpenChange;
    delaysRef.current = { delay, closeDelay };
    disabledRef.current = disabled;
    state.entry.open = isOpen;
    state.rendered(isOpen);
  });
  useIsomorphicLayoutEffect(() => {
    if (isOpen) state.opened();
    else state.returnFocus();
  }, [isOpen, state]);

  // Unmounting leaves the registry, so a later preview never reaches this one's onOpenChange. The effect mounts again
  // under StrictMode, which re-arms the entry.
  React.useEffect(() => {
    state.mount();
    return state.unmount;
  }, [state]);
  // While the preview is open, every pointerover in the document tells it whether the pointer is on a nested overlay.
  // React's listener sits on the root or the portal's container, below the document, so it runs first.
  React.useEffect(() => {
    const ownerDocument = triggerRef.current?.ownerDocument;
    if (!isOpen || !ownerDocument) return undefined;
    ownerDocument.addEventListener('pointerover', state.pointerMoved);
    ownerDocument.addEventListener('pointerout', state.pointerOut);
    return () => {
      ownerDocument.removeEventListener('pointerover', state.pointerMoved);
      ownerDocument.removeEventListener('pointerout', state.pointerOut);
    };
  }, [isOpen, state]);
  React.useEffect(() => {
    if (!isOpen) state.closed();
  }, [isOpen, state]);
  React.useEffect(() => {
    if (disabled) state.cancel();
  }, [disabled, state]);
  React.useEffect(() => {
    if (instantFor !== undefined && instantFor !== isOpen) setInstantFor(undefined);
  }, [instantFor, isOpen]);
  const nestedAncestors = React.useMemo(() => [...state.entry.ancestors, state.entry], [state]);
  const previewState: PreviewTriggerState = { isOpen, shouldSkipAnimation: false, open: state.open, close: state.close };
  return { ...state, triggerRef, popoverRef, previewState, nestedAncestors, instant };
}

/** PreviewTrigger renders React Aria's preview behaviour (long press, focus, Escape, safe-area hover) over its own open state. */
// A pure-annotated wrapper, as Dialog's: a bare forwardRef with a displayName assignment is kept by a bundler even when
// nothing uses it, and would bring PreviewTrigger's state and registry into every bundle that imports another overlay.
export const PreviewTrigger: ForwardRefExoticComponent<PreviewTriggerProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ (() => {
  const component = React.forwardRef<HTMLDivElement, PreviewTriggerProps>(function PreviewTrigger({
    children,
    trigger,
    delay = 600,
    closeDelay = 200,
    open,
    defaultOpen = false,
    disabled = false,
    onOpenChange,
    placement = PREVIEW_GEOMETRY.placement,
    offset = PREVIEW_GEOMETRY.offset,
    crossOffset = PREVIEW_GEOMETRY.crossOffset,
    shouldFlip = PREVIEW_GEOMETRY.shouldFlip,
    containerPadding = PREVIEW_GEOMETRY.containerPadding,
    className,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledby,
    ...props
  }, ref) {
    if (!React.isValidElement(trigger)) throw new Error('PreviewTrigger requires a focusable React element as trigger');
    if (!hasAccessibleName(ariaLabel) && !hasAccessibleName(ariaLabelledby)) throw new Error('PreviewTrigger requires an accessible name');
    const normalizedDelay = normalizeNonNegativeFinite(delay, 600, 'PreviewTrigger delay');
    const normalizedCloseDelay = normalizeNonNegativeFinite(closeDelay, 200, 'PreviewTrigger closeDelay');
    const geometry = overlayGeometry({ placement, offset, crossOffset, shouldFlip, containerPadding }, PREVIEW_GEOMETRY, 'PreviewTrigger');
    const adapter = useDisabledTimedOverlay({ disabled, open, defaultOpen, onOpenChange });
    const normalizedTrigger = overlayTrigger(trigger, { disabled, className: undefined, markPending: adapter.markPending, clearPending: adapter.clearPending });
    const preview = usePreviewTriggerState({ isOpen: adapter.isOpen, onOpenChange: adapter.handleOpenChange, delay: normalizedDelay, closeDelay: normalizedCloseDelay, disabled });
    const { triggerProps, popoverProps } = usePreviewTrigger({ triggerRef: preview.triggerRef, popoverRef: preview.popoverRef }, preview.previewState);
    // The preview portals out of the trigger's scope, so like every overlay it reflects a reduced-motion result onto the
    // shared marker, for the motion rules and motion code inside it.
    const [popover, setPopover] = React.useState<HTMLDivElement | null>(null);
    const setPopoverRef = React.useMemo(() => mergeRefs<HTMLDivElement>(setPopover, ref), [ref]);
    const reducedTriggerRef = preview.triggerRef;
    useIsomorphicLayoutEffect(() => {
      if (!popover) return undefined;
      const disconnect = observeReducedMotion(popover, reducedTriggerRef.current, (reduced) => {
        popover.toggleAttribute('data-muxui-motion-reduced', reduced);
        // A new transition-duration leaves a running fade as it is, so a reduction ends it. Ended, never cancelled:
        // React Aria unmounts an exiting preview only once its transitions finish.
        const CSSTransition = popover.ownerDocument.defaultView?.CSSTransition;
        if (!reduced || !CSSTransition || typeof popover.getAnimations !== 'function') return;
        for (const animation of popover.getAnimations()) {
          if (animation instanceof CSSTransition && animation.playState === 'running') endAnimation(animation);
        }
      });
      return () => {
        disconnect();
        popover.removeAttribute('data-muxui-motion-reduced');
      };
    }, [popover, reducedTriggerRef]);
    // The Popover reads an OverlayTriggerState, as under React Aria's PreviewTrigger: its Escape, close-on-blur and
    // close-on-scroll ask for a close that waits closeDelay. A scroll that keeps the preview open is no request at all,
    // so it leaves a close already pending for another reason to go ahead.
    const overlayState: NonNullable<React.ContextType<typeof AriaOverlayTriggerStateContext>> = {
      isOpen: adapter.isOpen,
      open: () => preview.open(),
      close: () => {
        if (!preview.keepsOpenOnScroll()) preview.close();
      },
      setOpen: (next) => (next ? preview.open() : preview.close()),
      toggle: () => (adapter.isOpen ? preview.close() : preview.open()),
      point: null,
      setPoint: () => {},
    };
    const onFocusWithin = (event: FocusEvent<Element>) => {
      if (preview.focusKeepsOpen()) popoverProps.onFocusWithin?.(event);
    };
    const popoverContext = { trigger: 'PreviewTrigger', triggerRef: preview.triggerRef, ref: preview.popoverRef, isNonModal: true, ...popoverProps, onFocusWithin };
    // React Aria writes tabIndex -1 on the card and its Tab from the trigger looks only inside it, so a card whose text
    // scrolls puts its Tab stop on the content. The card draws the ring, as the content scrolls with the text.
    const contentRef = React.useRef<HTMLDivElement>(null);
    const tabStop = useScrollTabStop(preview.popoverRef, contentRef, adapter.isOpen && popover !== null);
    // Tab from the trigger moves into the card as React Aria's does, but without scrolling: WebKit lines up the top of
    // focused content taller than the viewport with the viewport's, scrolling the page, which closes the card.
    const onTriggerKeyDown = (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Tab' && !event.shiftKey && tabStop && contentRef.current) {
        event.preventDefault();
        contentRef.current.focus({ preventScroll: true });
        return;
      }
      triggerProps.onKeyDown?.(event);
    };
    const onTriggerFocus = (event: FocusEvent<HTMLElement>) => {
      if (!preview.returningFocus()) triggerProps.onFocus?.(event);
    };
    // A stop that has focus when the content gains a control keeps tabIndex -1 until it blurs: without one, the browser
    // would drop focus to the page, which closes the card.
    const [stopFocused, setStopFocused] = React.useState(false);
    // Not every engine sends a blur when the card is removed with its stop focused.
    React.useEffect(() => {
      if (!adapter.isOpen) setStopFocused(false);
    }, [adapter.isOpen]);
    const onContentFocus = (event: FocusEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) setStopFocused(true);
      preview.onFocus(event);
      revealFocusInScrollPadding(event);
    };
    const onContentBlur = (event: FocusEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) setStopFocused(false);
      preview.onBlur(event);
    };
    return React.createElement(AriaOverlayTriggerStateContext.Provider, { value: overlayState },
      React.createElement(AriaPopoverContext.Provider, { value: popoverContext },
        React.createElement(FocusableProvider, { ...triggerProps, onFocus: onTriggerFocus, onKeyDown: onTriggerKeyDown, ref: preview.triggerRef }, pressableTrigger(normalizedTrigger)),
        React.createElement(AriaPopover, {
          ...props,
          ref: setPopoverRef,
          isNonModal: true,
          trigger: 'PreviewTrigger',
          placement: geometry.placement,
          offset: geometry.offset,
          crossOffset: geometry.crossOffset,
          shouldFlip: geometry.shouldFlip,
          containerPadding: geometry.containerPadding,
          className: classNames('muxui-preview-trigger', className),
          style: preview.instant ? INSTANT_TRANSITION : undefined,
          // React Aria names its own role="dialog" popover without auto-focusing it, so
          // focus stays on the trigger until Tab moves into the preview.
          'aria-label': ariaLabel,
          'aria-labelledby': ariaLabelledby,
        }, React.createElement('div', { ref: contentRef, className: 'muxui-preview-trigger__content', ...(tabStop ? { tabIndex: 0, role: 'document' } : stopFocused && { tabIndex: -1 }), onFocus: onContentFocus, onBlur: onContentBlur, onPointerOver: preview.onPointerOver, onKeyDown: containScrollKeys },
          React.createElement(PreviewAncestorsContext.Provider, { value: preview.nestedAncestors }, children)))));
  });
  component.displayName = 'PreviewTrigger';
  return component;
})();

// A tooltip's surface is the inverse of the scheme around it, read from its parent because the tooltip element takes
// its consumer's props. Its content is a scope of that inverse scheme, with the preset theme and contrast around the
// tooltip, because a palette is chosen from the attributes on one element.
function readContentScope(tooltip: Element): ColorScope {
  const around = readColorScope(tooltip, tooltip.parentElement);
  return { ...around, colorScheme: around.colorScheme === 'dark' ? 'light' : 'dark' };
}

// display: contents keeps the scope out of layout, so the surface and plain text paint as they would without it. Its
// class is internal, like the Dialog's motion origin: no anatomy part, and not a styling hook.
const CONTENT_SCOPE_STYLE = { display: 'contents' } as const;

const TooltipMotion = React.forwardRef<HTMLDivElement, Omit<AriaTooltipProps, 'children'> & { children?: ReactNode }>(function TooltipMotion({ children, triggerRef: requestedTriggerRef, ...props }, ref) {
  const triggerContext = React.useContext(AriaTooltipContext);
  const contextTriggerRef = triggerContext && 'triggerRef' in triggerContext ? triggerContext.triggerRef : undefined;
  const triggerRef = requestedTriggerRef ?? contextTriggerRef;
  const reducedMotionTriggerRef = contextTriggerRef ?? triggerRef;
  const [node, setNode] = React.useState<HTMLDivElement | null>(null);
  const setRef = React.useMemo(() => mergeRefs<HTMLDivElement>(setNode, ref), [ref]);
  // Read when the tooltip mounts and again whenever the scheme, theme or contrast changes around it, so tokens and
  // components inside read on the inverted surface.
  const scope = useColorScope(() => node?.nodeType === 1 && node.isConnected ? node : null, readContentScope);

  useIsomorphicLayoutEffect(() => {
    if (!node || node.nodeType !== 1 || !node.isConnected) return undefined;
    const settle = (reduced: boolean) => {
      node.toggleAttribute('data-muxui-motion-reduced', reduced);
      if (reduced && typeof node.getAnimations === 'function') {
        node.getAnimations().forEach(endAnimation);
      }
    };
    const disconnect = observeReducedMotion(node, reducedMotionTriggerRef?.current, settle);
    return () => {
      disconnect();
      node.removeAttribute('data-muxui-motion-reduced');
    };
  }, [node, reducedMotionTriggerRef]);

  return React.createElement(AriaTooltip, {
    ...props,
    ref: setRef,
    triggerRef,
    children: React.createElement('span', {
      className: 'muxui-tooltip__scope',
      style: CONTENT_SCOPE_STYLE,
      'data-muxui-color-scheme': scope?.colorScheme,
      'data-muxui-theme': scope?.theme,
      'data-muxui-contrast': scope?.contrast,
    }, children),
  });
});

/**
 * The props Mux UI defines for Tooltip; the catalog's web.react API is derived from this
 * type (Decision 0031). The tooltip describes its trigger and does not name it.
 * It is a type literal, not an interface, so the public props type stays assignable to
 * Record<string, unknown>, as it was before the move.
 */
export type TooltipOwnProps = {
  /** What the tooltip says. It is required, and a blank string does not count. */
  content: Exclude<ReactNode, null | undefined | boolean>;
  /** The focusable element the tooltip describes. */
  trigger: ReactElement;
  /** How long a hover waits before the tooltip opens, in milliseconds. Keyboard focus opens it at once. */
  delay?: number;
  /** How long the tooltip stays open after the pointer leaves, in milliseconds. */
  closeDelay?: number;
  /** Where the tooltip opens against its trigger or anchorRef. start and end follow the locale direction. */
  placement?: MuxUIPlacement;
  /** The distance in pixels between the tooltip and its trigger, along the placement's side. */
  offset?: number;
  /** The shift in pixels along the side the tooltip is placed against. */
  crossOffset?: number;
  /** Whether the tooltip moves to the opposite side when the placed side has no room. */
  shouldFlip?: boolean;
  /** The least distance in pixels between the tooltip and the edge of the viewport. Must not be negative. */
  containerPadding?: number;
  /** Whether the tooltip is open, when the caller controls it. */
  open?: boolean;
  /** Whether the tooltip starts open, when it controls itself. */
  defaultOpen?: boolean;
  /** Disables the tooltip: it does not open, and an open one closes. The trigger stays operable. */
  disabled?: boolean;
  /** Reports the tooltip opening or closing. */
  onOpenChange?: (open: boolean) => void;
};

export type TooltipProps = TooltipOwnProps & { className?: string; anchorRef?: RefObject<Element | null> };

/** RAC TooltipTrigger owns global hover/focus timing and keyboard modality semantics. */
export const Tooltip: ForwardRefExoticComponent<TooltipProps & RefAttributes<HTMLDivElement>> = React.forwardRef<HTMLDivElement, TooltipProps>(function Tooltip({
  content,
  trigger,
  delay = 500,
  closeDelay = 0,
  placement = TOOLTIP_GEOMETRY.placement,
  offset = TOOLTIP_GEOMETRY.offset,
  crossOffset = TOOLTIP_GEOMETRY.crossOffset,
  shouldFlip = TOOLTIP_GEOMETRY.shouldFlip,
  containerPadding = TOOLTIP_GEOMETRY.containerPadding,
  anchorRef,
  open,
  defaultOpen = false,
  disabled = false,
  onOpenChange,
  className,
  ...props
}, ref) {
  if (!React.isValidElement(trigger)) throw new Error('Tooltip requires a focusable React element as trigger');
  if (!hasRenderableLabel(content)) throw new Error('Tooltip requires content');
  const normalizedDelay = normalizeNonNegativeFinite(delay, 500, 'Tooltip delay');
  const normalizedCloseDelay = normalizeNonNegativeFinite(closeDelay, 0, 'Tooltip closeDelay');
  const geometry = overlayGeometry({ placement, offset, crossOffset, shouldFlip, containerPadding }, TOOLTIP_GEOMETRY, 'Tooltip');
  const adapter = useDisabledTimedOverlay({ disabled, open, defaultOpen, onOpenChange });
  const normalizedTrigger = overlayTrigger(trigger, { disabled, className: undefined, markPending: adapter.markPending, clearPending: adapter.clearPending });
  return React.createElement(AriaTooltipTrigger, {
    delay: normalizedDelay,
    closeDelay: normalizedCloseDelay,
    isOpen: adapter.isOpen,
    onOpenChange: adapter.handleOpenChange,
    children: CHILDREN_FOLLOW,
  }, pressableTrigger(normalizedTrigger), React.createElement(TooltipMotion, {
    ...props,
    ref,
    triggerRef: anchorRef,
    placement: geometry.placement,
    offset: geometry.offset,
    crossOffset: geometry.crossOffset,
    shouldFlip: geometry.shouldFlip,
    containerPadding: geometry.containerPadding,
    className: classNames('muxui-tooltip', className),
  }, content));
});

Tooltip.displayName = 'Tooltip';

/** A toast's content, which a declarative Toast updates in place. */
interface ToastContent {
  message: ReactNode;
  title?: ReactNode;
  variant?: ToastOwnProps['variant'];
  className?: string;
}

// React Aria's timer keeps its pending timeout in a private field, and the queue's records carry a flag for an exit.
interface ToastRecord extends QueuedToast<ToastContent> {
  isExiting?: boolean;
  // The order it was added in; React Aria copies it from the add options onto the record.
  sequence?: number;
}

// The options React Aria's queue copies onto a toast's record, with Mux's own order.
type ToastRecordOptions = { timeout?: number; onClose?: () => void; sequence: number };

const ToastContext = React.createContext<{
  manager: ToastManager;
  addDeclarative: (content: ToastContent, options: { duration: number; onDismiss?: () => void }) => string;
  dispose: (id: string, settle?: boolean) => void;
  refresh: () => void;
} | null>(null);
const TOAST_PLACEMENTS = new Set(['top-start', 'top-end', 'bottom-start', 'bottom-end']);

function createAnimatedToastQueue(queue: UNSTABLE_ToastQueue<ToastContent>, closingKeys: Set<string>) {
  let baseSnapshot: ToastRecord[] = [...queue.visibleToasts];
  let snapshot = baseSnapshot;
  const retained = new Map<string, ToastRecord>();
  const skipRetention = new Set<string>();
  const listeners = new Set<() => void>();
  let suppressRetention = false;
  // Timers pause while the region is hovered or focused and while a toast
  // enters. Resume only a stopped timer once neither applies: RAC's Timer
  // starts a second, unpausable timeout if resumed while running.
  let regionPaused = false;
  // Told when regionPaused changes, apart from `listeners`, whose layout pass a hover must not trigger.
  const pauseListeners = new Set<() => void>();
  const setRegionPaused = (paused: boolean) => {
    if (regionPaused === paused) return;
    regionPaused = paused;
    pauseListeners.forEach((listener) => listener());
  };
  const entryHolds = new Set<string>();
  const resumeTimer = (record: ToastRecord | undefined) => {
    if (record?.timer && Reflect.get(record.timer, 'timerId') == null && !regionPaused && !entryHolds.has(record.key)) record.timer.resume();
  };
  const visibleRecord = (key: string) => queue.visibleToasts.find((toast) => toast.key === key);
  let sequence = 0;
  const sameRecords = (first: ToastRecord[], second: ToastRecord[]) => first.length === second.length && first.every((record, index) => record === second[index]);
  // The list is newest first, shown and exiting toasts alike, by the order they were added in. So a toast never changes
  // place relative to another: React would move a surviving toast's element to fit, which restarts its ring.
  const rebuild = () => {
    const nextSnapshot = [...baseSnapshot, ...retained.values()].sort((first, second) => (second.sequence ?? 0) - (first.sequence ?? 0));
    // The region leaves with its last toast, and its hover and focus with it, so nothing is left to resume the timers.
    if (nextSnapshot.length === 0) setRegionPaused(false);
    if (sameRecords(snapshot, nextSnapshot)) return;
    snapshot = nextSnapshot;
    listeners.forEach((listener) => listener());
  };
  const onQueueChange = () => {
    const nextBase: ToastRecord[] = [...queue.visibleToasts];
    const nextKeys = new Set(nextBase.map((toast) => toast.key));
    for (const record of baseSnapshot) {
      if (nextKeys.has(record.key)) continue;
      // A visible record can leave the base snapshot because a newer toast
      // displaced it into RAC's private queue. Retain only records whose
      // queue-owned onClose callback marked an actual dismissal.
      if (suppressRetention || skipRetention.delete(record.key) || !closingKeys.delete(record.key)) continue;
      retained.set(record.key, { ...record, isExiting: true });
    }
    for (const key of nextKeys) retained.delete(key);
    baseSnapshot = nextBase;
    rebuild();
  };
  queue.subscribe(onQueueChange);
  const animatedQueue = {
    get visibleToasts() {
      return snapshot;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeRegionPaused(listener: () => void): () => void {
      pauseListeners.add(listener);
      return () => pauseListeners.delete(listener);
    },
    isRegionPaused() {
      return regionPaused;
    },
    add(content: ToastContent, options?: { timeout?: number; onClose?: () => void }) {
      sequence += 1;
      const numbered: ToastRecordOptions = { ...options, sequence };
      return queue.add(content, numbered);
    },
    close(key: string) {
      if (retained.has(key)) return;
      const wasVisible = baseSnapshot.some((record) => record.key === key);
      queue.visibleToasts.find((toast) => toast.key === key)?.timer?.pause();
      queue.close(key);
      if (!wasVisible) closingKeys.delete(key);
    },
    commitClose(key: string) {
      if (!retained.delete(key)) return;
      rebuild();
    },
    dispose(key: string, settle = true) {
      if (settle) return animatedQueue.close(key);
      skipRetention.add(key);
      retained.delete(key);
      const wasVisible = baseSnapshot.some((record) => record.key === key);
      queue.close(key);
      skipRetention.delete(key);
      if (!wasVisible) closingKeys.delete(key);
      rebuild();
    },
    holdTimer(key: string) {
      entryHolds.add(key);
      visibleRecord(key)?.timer?.pause();
    },
    releaseTimer(key: string) {
      if (entryHolds.delete(key)) resumeTimer(visibleRecord(key));
    },
    pauseAll() {
      queue.pauseAll();
      setRegionPaused(true);
    },
    resumeAll() {
      setRegionPaused(false);
      queue.visibleToasts.forEach(resumeTimer);
    },
    clear() {
      suppressRetention = true;
      retained.clear();
      closingKeys.clear();
      queue.clear();
      suppressRetention = false;
      rebuild();
    },
  };
  return animatedQueue;
}

// Exiting toasts become inert, which drops focus to the body. Move focus out
// first: keyboard users go to the next (else previous) toast, pointer users
// and the last toast return to the element focused before the region.
function moveFocusFromExitingToast(node: HTMLElement, returnFocus: Element | null) {
  const active = node.ownerDocument.activeElement;
  if (!active || !node.contains(active)) return;
  const region = node.closest('.muxui-toast__region');
  const remaining = region ? [...region.querySelectorAll('.muxui-toast:not([data-muxui-toast-exiting])')] : [];
  const next = remaining.find((candidate) => node.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING) ?? remaining.at(-1);
  const target = getInteractionModality() !== 'pointer' && next ? next : returnFocus;
  if (target?.isConnected) (target as HTMLElement).focus({ preventScroll: true });
  else (active as HTMLElement).blur();
}

const TOAST_ICONS = {
  neutral: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  danger: CircleAlertIcon,
} as const;

type ToastTimeStyle = CSSProperties & Record<`--muxui-toast-time-${'half' | 'first' | 'first-steps' | 'second' | 'second-steps'}`, string>;

/**
 * The ring's timing. Each half of the ring empties half the circle: with full motion, half the duration each. Reduced
 * motion drops the ring about once a second, in whole steps: the end half takes the first half of the steps, rounded
 * up, and the start half the rest, so every drop lands on a step and an odd count drops unevenly between the halves.
 */
function toastTimeStyle(duration: number): ToastTimeStyle {
  const steps = Math.max(2, Math.round(duration / 1000));
  const firstSteps = Math.ceil(steps / 2);
  const first = (duration * firstSteps) / steps;
  return {
    '--muxui-toast-time-half': `${duration / 2}ms`,
    '--muxui-toast-time-first': `${first}ms`,
    '--muxui-toast-time-first-steps': String(firstSteps),
    '--muxui-toast-time-second': `${duration - first}ms`,
    '--muxui-toast-time-second-steps': String(steps - firstSteps),
  };
}

// The time left, as a ring around the dismiss icon: two half-rings that rotate out of view, the spent one fading at its
// last moment (transform and opacity only). CSS runs
// it for the toast's duration and holds it while the toast carries data-muxui-toast-paused, as its timer does; it turns
// grey only while data-muxui-toast-paused-by-user says hover or focus holds it, not during the entry.
function ToastTime({ duration }: { duration: number }) {
  const half = (side: 'end' | 'start') => React.createElement('span', { className: `muxui-toast__time-half muxui-toast__time-half--${side}` },
    React.createElement('span', { className: 'muxui-toast__time-arc' }));
  return React.createElement('span', { className: 'muxui-toast__time', 'aria-hidden': 'true', style: toastTimeStyle(duration) },
    React.createElement('span', { className: 'muxui-toast__time-track' }), half('end'), half('start'));
}

interface ToastViewProps {
  toast: ToastRecord;
  queue: ReturnType<typeof createAnimatedToastQueue>;
  placement: NonNullable<ToastProviderProps['placement']>;
  layoutVersion: number;
  onExitComplete: (key: string) => void;
  originRef: RefObject<Element | null>;
  returnFocusRef: RefObject<Element | null>;
}

function ToastView({ toast, queue, placement, layoutVersion, onExitComplete, originRef, returnFocusRef }: ToastViewProps) {
  const labels = useMuxLabels();
  const value = toast.content;
  const hasTitle = hasRenderableLabel(value.title);
  const nodeRef = React.useRef<HTMLElement | null>(null);
  const entryFinishedRef = React.useRef(false);
  // The state, so the first commit already reads as held: the entry hold itself lands in an effect.
  const [entryFinished, setEntryFinished] = React.useState(false);
  const finishEntry = React.useCallback(() => {
    entryFinishedRef.current = true;
    setEntryFinished(true);
    queue.releaseTimer(toast.key);
  }, [queue, toast.key]);
  const regionPaused = React.useSyncExternalStore(queue.subscribeRegionPaused, queue.isRegionPaused, queue.isRegionPaused);
  // The timer runs once the entry ends, while neither hover nor focus holds the region. An exiting toast keeps the
  // state it left with, so a ring dismissed while held stays grey as the region's hover ends under it.
  const timeout = toast.timer ? toast.timeout : undefined;
  const holdRef = React.useRef({ paused: false, byUser: false });
  if (!toast.isExiting) holdRef.current = { paused: timeout !== undefined && (regionPaused || !entryFinished), byUser: timeout !== undefined && regionPaused };
  const { paused, byUser } = holdRef.current;
  const lifecycleRef = useMotionLifecycle({
    isOpen: !toast.isExiting,
    placement: placement.startsWith('bottom') ? 'bottom' : 'top',
    triggerRef: originRef,
    property: 'transform',
    onEntryComplete: finishEntry,
    onExitComplete: () => onExitComplete(toast.key),
  });
  React.useEffect(() => {
    if (toast.isExiting || !toast.timer || entryFinishedRef.current) return undefined;
    queue.holdTimer(toast.key);
    return () => queue.releaseTimer(toast.key);
  }, [queue, toast.isExiting, toast.key, toast.timer]);
  useIsomorphicLayoutEffect(() => {
    if (toast.isExiting && nodeRef.current) moveFocusFromExitingToast(nodeRef.current, returnFocusRef.current);
  }, [toast.isExiting, returnFocusRef]);
  useMotionLayout(nodeRef, layoutVersion, originRef);
  const setRef = React.useCallback((node: HTMLElement | null) => {
    nodeRef.current = node;
    lifecycleRef(node);
  }, [lifecycleRef]);
  return React.createElement(AriaToast, { ref: setRef, toast, className: classNames('muxui-toast', value.className), ...{ 'data-muxui-variant': value.variant, 'data-muxui-toast-paused': paused || undefined, 'data-muxui-toast-paused-by-user': byUser || undefined, 'data-muxui-toast-exiting': toast.isExiting || undefined, 'aria-hidden': toast.isExiting || undefined, inert: toast.isExiting || undefined } },
    React.createElement('span', { className: 'muxui-toast__icon', 'aria-hidden': 'true' },
      React.createElement(TOAST_ICONS[value.variant ?? 'neutral'], { className: 'muxui-toast__icon-glyph', 'aria-hidden': 'true', focusable: 'false' })),
    React.createElement(AriaToastContent, { className: 'muxui-toast__content' },
      React.createElement(AriaText, { slot: 'title', className: classNames('muxui-toast__title', hasTitle ? undefined : 'muxui-toast__title-fallback') }, hasTitle ? value.title : labels.toastFallbackTitle),
      React.createElement(AriaText, { slot: 'description', className: 'muxui-toast__message' }, value.message)),
    React.createElement(IconButton, { slot: 'close', size: 'sm', className: 'muxui-toast__dismiss', 'aria-label': labels.toastDismiss },
      React.createElement(XIcon, { className: 'muxui-toast__dismiss-icon', 'aria-hidden': 'true', focusable: 'false', size: 16 }),
      timeout === undefined ? null : React.createElement(ToastTime, { duration: timeout })));
}

/** What a notification added through the manager can say and do. */
export interface ToastOptions {
  title?: ReactNode;
  variant?: 'neutral' | 'success' | 'warning' | 'danger';
  duration?: number;
  onDismiss?: () => void;
  className?: string;
}

/** What useToast returns: add a notification, and close one by the key add returned. */
export interface ToastManager {
  add: (message: Exclude<ReactNode, null | undefined | boolean>, options?: ToastOptions) => string;
  remove: (key: string) => void;
}

export interface ToastProviderProps {
  children?: ReactNode;
  maxVisible?: number;
  placement?: 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end';
  className?: string;
}

/** Stable MuxUI facade over RAC's unstable queue/region implementation. */
export const ToastProvider: FC<ToastProviderProps> = function ToastProvider({ children, maxVisible = 5, className, placement = 'top-end' }) {
  if (!TOAST_PLACEMENTS.has(placement)) throw new TypeError('Toast placement must be one of top-start, top-end, bottom-start, or bottom-end');
  const labels = useMuxLabels();
  const queueRef = React.useRef<UNSTABLE_ToastQueue<ToastContent> | null>(null);
  if (!queueRef.current) queueRef.current = new UNSTABLE_ToastQueue({ maxVisibleToasts: normalizeMaxVisible(maxVisible) });
  const queue = queueRef.current;
  const closingKeysRef = React.useRef<Set<string> | null>(null);
  if (!closingKeysRef.current) closingKeysRef.current = new Set();
  const closingKeys = closingKeysRef.current;
  const animatedQueueRef = React.useRef<ReturnType<typeof createAnimatedToastQueue> | null>(null);
  if (!animatedQueueRef.current) animatedQueueRef.current = createAnimatedToastQueue(queue, closingKeys);
  const animatedQueue = animatedQueueRef.current;
  const motionOriginRef = React.useRef<HTMLSpanElement>(null);
  const [layoutVersion, setLayoutVersion] = React.useState(0);
  React.useEffect(() => animatedQueue.subscribe(() => setLayoutVersion((version) => version + 1)), [animatedQueue]);
  // The region mounts with its first toast and unmounts after its last one leaves. React Aria registers an F6 landmark
  // only on mount with a node, which the region has only while it shows a toast, and keeps a landmark's focus state
  // until its blur: a fresh region for each run of toasts registers, and starts with none.
  const hasToasts = React.useSyncExternalStore(animatedQueue.subscribe, () => animatedQueue.visibleToasts.length > 0, () => false);
  // The element focused before focus entered the region, for focus restoration.
  const returnFocusRef = React.useRef<Element | null>(null);
  const trackRegionFocus = React.useCallback((node: HTMLDivElement | null) => {
    node?.addEventListener('focusin', (event) => {
      if (!node.contains(event.relatedTarget as Node | null)) returnFocusRef.current = event.relatedTarget as Element | null;
    });
  }, []);
  const callbacksRef = React.useRef(new Map<string, (() => void) | undefined>());
  const activeRef = React.useRef(true);
  const teardownRequestedRef = React.useRef(false);
  const notifyDismissed = React.useCallback((key: string) => {
    if (!activeRef.current || teardownRequestedRef.current) return;
    if (!callbacksRef.current.has(key)) return;
    const callback = callbacksRef.current.get(key);
    callbacksRef.current.delete(key);
    callback?.();
  }, []);
  const enqueue = React.useCallback((content: ToastContent, { duration, onDismiss }: { duration: number; onDismiss?: () => void }, allowDuringTeardown: boolean) => {
    if (!activeRef.current || (teardownRequestedRef.current && !allowDuringTeardown)) return '';
    let key: string;
    key = animatedQueue.add(content, {
      timeout: duration,
      onClose: () => {
        closingKeys.add(key);
        notifyDismissed(key);
      },
    });
    callbacksRef.current.set(key, onDismiss);
    return key;
  }, [animatedQueue, notifyDismissed]);
  const add = React.useCallback((message: ToastContent['message'], options: ToastOptions = {}) => {
    if (!hasRenderableLabel(message)) throw new Error('Toast requires a message');
    const { duration, onDismiss, ...content } = options;
    return enqueue({ ...content, message }, { duration: normalizeToastDuration(duration, content.variant), onDismiss }, false);
  }, [enqueue]);
  const remove = React.useCallback((id: string) => {
    if (!activeRef.current || teardownRequestedRef.current) return;
    animatedQueue.close(id);
  }, [animatedQueue]);
  const dispose = React.useCallback((id: string, settle = true) => {
    if (!activeRef.current || teardownRequestedRef.current) return;
    animatedQueue.visibleToasts.find((toast) => toast.key === id)?.timer?.pause();
    if (!settle) callbacksRef.current.delete(id);
    animatedQueue.dispose(id, settle);
  }, [animatedQueue]);
  // Declarative Toasts own a mutable content record; refresh re-renders it in place.
  const addDeclarative = React.useCallback((content: ToastContent, options: { duration: number; onDismiss?: () => void }) => enqueue(content, options, true), [enqueue]);
  const refresh = React.useCallback(() => setLayoutVersion((version) => version + 1), []);
  const lifecycleRef = React.useRef(0);
  // Active again before any child's effect runs, so a declarative Toast that Activity shows again enqueues.
  useIsomorphicLayoutEffect(() => {
    activeRef.current = true;
    teardownRequestedRef.current = false;
  }, [queue]);
  React.useEffect(() => {
    activeRef.current = true;
    teardownRequestedRef.current = false;
    const generation = ++lifecycleRef.current;
    return () => {
      teardownRequestedRef.current = true;
      queueMicrotask(() => {
        if (lifecycleRef.current !== generation) return;
        activeRef.current = false;
        animatedQueue.pauseAll();
        animatedQueue.clear();
        callbacksRef.current.clear();
      });
    };
  }, [queue]);
  const manager = React.useMemo(() => ({ add, remove }), [add, remove]);
  const value = React.useMemo(() => ({ manager, addDeclarative, dispose, refresh }), [addDeclarative, dispose, manager, refresh]);
  return React.createElement(ToastContext.Provider, { value }, children,
    React.createElement('span', { ref: motionOriginRef, className: 'muxui-toast__motion-origin', hidden: true, 'aria-hidden': 'true' }),
    // The region reads the queue only through its subscribe, visibleToasts, add, close, pauseAll, resumeAll, and clear;
    // React Aria types it as the ToastQueue class, whose private members no other object has.
    hasToasts ? React.createElement(UNSTABLE_ToastRegion<ToastContent>, { ref: trackRegionFocus, queue: animatedQueue as unknown as UNSTABLE_ToastQueue<ToastContent>, className: classNames('muxui-toast__region', className), 'aria-label': labels.toastRegion, ...{ placement, 'data-muxui-placement': placement },
      children: ({ toast }) => React.createElement(ToastView, { toast, queue: animatedQueue, placement, layoutVersion, originRef: motionOriginRef, returnFocusRef, onExitComplete: animatedQueue.commitClose }) }) : null);
};

export function useToast(): ToastManager {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context.manager;
}

/**
 * The props Mux UI defines for Toast; the catalog's web.react API is derived from this
 * interface (Decision 0031). A Toast renders nothing where it is mounted: it enqueues one
 * notification in the nearest ToastProvider.
 */
export interface ToastOwnProps {
  /** What the notification says, in one short sentence. It is required, and a blank string does not count. */
  message: Exclude<ReactNode, null | undefined | boolean>;
  /** Says what the message is about. Without one, the notification shows the `toastFallbackTitle` label (Notification). */
  title?: ReactNode;
  /** How the notification looks, by what happened: its tint, border and icon. A `danger` notification without a `duration` stays until it is dismissed. */
  variant?: 'neutral' | 'success' | 'warning' | 'danger';
  /** How long the notification stays, in milliseconds: 5000 by default, and no limit for `danger`. 0 keeps it until it is dismissed or removed. Must be finite, not negative, and at most 2147483647. Changing it, or changing `variant` to or from `danger` without one, replaces a shown notification with a new one; a dismissed one stays gone until the Toast is remounted. */
  duration?: number;
  /** Reports the notification being dismissed, by a person or a timeout, at most once. An unmount does not call it. */
  onDismiss?: () => void;
}

export interface ToastProps extends ToastOwnProps {
  className?: string;
}

export const Toast: FC<ToastProps> = function Toast({
  message,
  title,
  variant = 'neutral',
  duration,
  onDismiss,
  className,
}) {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error('Toast must be used within ToastProvider');
  if (!hasRenderableLabel(message)) throw new Error('Toast requires a message');
  const normalizedDuration = normalizeToastDuration(duration, variant);
  const { addDeclarative, dispose, refresh } = context;
  const contentRef = React.useRef<ToastContent | null>(null);
  const onDismissRef = React.useRef(onDismiss);
  // Once dismissed, by a person or a timeout, this Toast stays gone until it is remounted: a prop change that would
  // replace a live notification does not bring it back.
  const dismissedRef = React.useRef(false);
  // Enqueue once; later renders update the same record in place, so inline
  // callbacks or JSX do not re-enqueue the toast or reset its timer.
  useIsomorphicLayoutEffect(() => {
    onDismissRef.current = onDismiss;
    const content = contentRef.current;
    if (!content) {
      contentRef.current = { message, title, variant, className };
      return;
    }
    if (content.message === message && content.title === title && content.variant === variant && content.className === className) return;
    Object.assign(content, { message, title, variant, className });
    refresh();
  });
  React.useEffect(() => {
    let dismissed = false;
    const content = contentRef.current;
    // The layout effect above has always filled the record by now.
    if (!content || dismissedRef.current) return undefined;
    const key = addDeclarative(content, {
      duration: normalizedDuration,
      onDismiss: () => {
        dismissed = true;
        dismissedRef.current = true;
        onDismissRef.current?.();
      },
    });
    return () => queueMicrotask(() => {
      // An accepted dismissal keeps its exit animation, even if onDismiss
      // unmounts this Toast. Other declarative teardown is silent.
      if (!dismissed) dispose(key, false);
    });
  }, [addDeclarative, dispose, normalizedDuration]);
  return null;
};
