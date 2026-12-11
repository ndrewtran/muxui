import React from 'react';
import type { ForwardRefExoticComponent, ForwardedRef, HTMLAttributes, RefAttributes, RefObject } from 'react';
import { OverlayTriggerStateContext, PopoverContext } from 'react-aria-components';
import { AriaModal, AriaModalOverlay } from '../substrate.ts';
import type { ModalOverlayProps as AriaModalOverlayProps } from 'react-aria-components';
import { modalStyleSnapshot, useModalMotion } from '../dialog-motion.mjs';
import { endAnimation, observeReducedMotion } from '../motion.mjs';
import { h, useIsomorphicLayoutEffect } from './part-utils.ts';

/* AlertDialog */
type ModalMotion = {
  isOpen: boolean;
  isExiting: boolean;
  triggerRef: RefObject<Element | null> | undefined;
  onExitComplete: () => void;
};
const ModalMotionContext = React.createContext<ModalMotion | null>(null);
const REDUCED_MARKER = 'data-muxui-motion-reduced';

export type MotionModalBackdropProps = HTMLAttributes<HTMLDivElement> & {
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  isDismissable?: boolean;
  triggerRef?: RefObject<Element | null>;
} & (
  /** The family's class for the hidden span that marks where the Backdrop is declared. */
  | { originClassName: string; declarationRef?: never }
  /** An element of the family's own at the place the Backdrop is declared, in place of the span. */
  | { declarationRef: RefObject<Element | null>; originClassName?: never }
);
// fade: whether the popup fades as it slides and scales; true unless set.
export type MotionModalPopupProps = HTMLAttributes<HTMLDivElement> & { isExiting?: boolean; fade?: boolean };

// PopoverContext is slotted, and a popover's value carries its trigger: the only member read from it.
type PopoverTrigger = { triggerRef?: RefObject<Element | null> } | null | undefined;

function MotionModalBackdrop({ children, className, originClassName, declarationRef: providedDeclarationRef, onOpenChange, triggerRef: providedTriggerRef, ...props }: MotionModalBackdropProps, ref: ForwardedRef<HTMLDivElement>) {
  const state = React.useContext(OverlayTriggerStateContext);
  const popoverContext = React.useContext(PopoverContext) as PopoverTrigger;
  const triggerRef = providedTriggerRef ?? popoverContext?.triggerRef;
  // A modal with no trigger in the page (a controlled AlertDialog or CommandPalette with no Trigger part) takes motion
  // from where its Backdrop is declared: the family's own element there, or a hidden span while it is open or exiting.
  const spanRef = React.useRef<HTMLSpanElement>(null);
  const declarationRef = providedDeclarationRef ?? spanRef;
  const originRef = React.useMemo(() => ({
    get current(): Element | null { return triggerRef?.current ?? declarationRef.current; },
  }), [triggerRef, declarationRef]);
  const isOpen = props.isOpen ?? state?.isOpen ?? false;
  const [backdropNode, setBackdropNode] = React.useState<HTMLDivElement | null>(null);
  const [phase, setPhase] = React.useState({ open: Boolean(isOpen), exiting: false });
  if (phase.open !== Boolean(isOpen)) setPhase({ open: Boolean(isOpen), exiting: !isOpen });
  const releaseExit = React.useCallback(() => {
    setPhase((current) => current.open || !current.exiting ? current : { ...current, exiting: false });
  }, []);
  const setBackdropRef = React.useCallback((node: HTMLDivElement | null) => {
    setBackdropNode(node);
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  // The stylesheet settles a reduced backdrop from the marker alone, so its inline styles stay React Aria's, which hides
  // the backdrop with them until it is ready. Its running fade is finished first: React Aria unmounts an exiting backdrop
  // only once that ends, and a translucent palette's marker changes the exit's end colour, which cancels the fade.
  useIsomorphicLayoutEffect(() => {
    if (!backdropNode) return undefined;
    const disconnect = observeReducedMotion(backdropNode, originRef.current, (reduced) => {
      const CSSTransition = backdropNode.ownerDocument.defaultView?.CSSTransition;
      if (reduced && CSSTransition && typeof backdropNode.getAnimations === 'function') {
        for (const animation of backdropNode.getAnimations()) {
          if (animation instanceof CSSTransition && (animation.transitionProperty === 'opacity' || animation.transitionProperty === 'background-color')) endAnimation(animation);
        }
      }
      backdropNode.toggleAttribute(REDUCED_MARKER, reduced);
    });
    return () => {
      disconnect();
      backdropNode.removeAttribute(REDUCED_MARKER);
    };
  }, [backdropNode, originRef]);
  // The div's native attributes reach React Aria's overlay and modal, whose props type names only their own.
  return h(React.Fragment, null,
    !providedDeclarationRef && (isOpen || phase.exiting) ? h('span', { ref: spanRef, className: originClassName, hidden: true, 'aria-hidden': 'true' }) : null,
    h(AriaModalOverlay, {
      ...(props as AriaModalOverlayProps),
      ref: setBackdropRef,
      onOpenChange,
      isExiting: !isOpen && phase.exiting,
      className,
    }, h(ModalMotionContext.Provider, { value: { isOpen: Boolean(isOpen), isExiting: !isOpen && phase.exiting, triggerRef: originRef, onExitComplete: releaseExit } }, children)));
}

export const MotionModalBackdropForwardRef: ForwardRefExoticComponent<MotionModalBackdropProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ React.forwardRef(MotionModalBackdrop);

function MotionModalPopup({ children, className, fade, ...props }: MotionModalPopupProps, ref: ForwardedRef<HTMLDivElement>) {
  const state = React.useContext(OverlayTriggerStateContext);
  const motion = React.useContext(ModalMotionContext);
  const popoverContext = React.useContext(PopoverContext) as PopoverTrigger;
  const isOpen = motion?.isOpen ?? state?.isOpen ?? true;
  const [popupNode, setPopupNode] = React.useState<HTMLDivElement | null>(null);
  // React Aria hides the modal node with inline styles until it is ready, from a layout effect that runs after this ref,
  // so the styles the motion settles back to are read in the ref, once for each node.
  const snapshotRef = React.useRef<{ node: HTMLDivElement; styles: ReturnType<typeof modalStyleSnapshot> } | null>(null);
  useModalMotion({
    node: popupNode,
    snapshot: snapshotRef.current?.node === popupNode ? snapshotRef.current.styles : undefined,
    isOpen,
    triggerRef: motion?.triggerRef ?? popoverContext?.triggerRef,
    fade,
    onExitComplete: motion?.onExitComplete,
  });
  const setRef = React.useCallback((node: HTMLDivElement | null) => {
    if (node && snapshotRef.current?.node !== node) snapshotRef.current = { node, styles: modalStyleSnapshot(node) };
    setPopupNode(node);
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  return h(AriaModal, { ...(props as AriaModalOverlayProps), ref: setRef, isExiting: props.isExiting ?? motion?.isExiting, className }, children);
}

export const MotionModalPopupForwardRef: ForwardRefExoticComponent<MotionModalPopupProps & RefAttributes<HTMLDivElement>> = /*#__PURE__*/ React.forwardRef(MotionModalPopup);
