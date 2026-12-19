import React from 'react';
import type { RefObject } from 'react';
import { animate } from 'motion/react';
import type { AnimationPlaybackControls, ValueAnimationTransition } from 'motion/react';
import { observeReducedMotion, resolvedMotionSpring, resolvedMotionTransition } from '../motion.mjs';
import { dragDismisses, trackDrag } from '../dialog-motion.mjs';
import type { DragSample } from '../dialog-motion.mjs';
import { useIsomorphicLayoutEffect } from './part-utils.ts';

/** Where focus can be sent: a rendered element, or nothing. */
type Focusable = HTMLElement | null | undefined;

// The focus helpers from here through SidebarDrawerExit also serve HeaderNav's drawer.
// Focus that folding would hide: a display:none or visibility:hidden control.
export const sidebarUnreachable = (node: Element) => node.getClientRects().length === 0 || getComputedStyle(node).visibility === 'hidden';
/** Focuses the first candidate that is rendered and really takes focus, and says whether one did; a Root reached this way gets a tabindex only then. */
export function sidebarFocusFirst(candidates: Iterable<Focusable>, roots: ReadonlySet<Element>): boolean {
  for (const candidate of candidates) {
    if (!candidate?.isConnected || sidebarUnreachable(candidate)) continue;
    if (roots.has(candidate) && !candidate.hasAttribute('tabindex')) candidate.tabIndex = -1;
    candidate.focus({ preventScroll: true });
    if ((candidate.getRootNode() as Document | ShadowRoot).activeElement === candidate) return true;
  }
  return false;
}

/**
 * Hands lost focus over to the first candidate that takes it, retrying on animation frames for about half a second:
 * an overlay that is still closing keeps the target inert. It only acts while focus is lost, on nothing, on the body,
 * or on `stale` content, so a newer deliberate focus is never overwritten.
 */
export function sidebarHandoff(candidates: () => Iterable<Focusable>, roots: ReadonlySet<Element>, stale: (active: Element) => unknown): void {
  const started = performance.now();
  const attempt = () => {
    const active = document.activeElement;
    if (active && active !== document.body && !stale(active)) return;
    if (!sidebarFocusFirst(candidates(), roots) && performance.now() - started < 500) requestAnimationFrame(attempt);
  };
  attempt();
}
/** Runs `exit` once the drawer content unmounts, after any exit animation. */
export function SidebarDrawerExit({ exit }: { exit: () => void }): null {
  const latest = React.useRef(exit);
  latest.current = exit;
  React.useEffect(() => () => latest.current(), []);
  return null;
}

// The drawer's place, from 0 (off its edge) to 1 (in place), which the stylesheet reads on the overlay for both the
// panel's translate and the scrim's opacity. Unset it is 1, so a drawer no script moves rests in place.
const SHOWN = '--muxui-navigation-drawer-shown';
const REDUCED_MARKER = 'data-muxui-motion-reduced';
const DRAGGING = 'data-muxui-state-dragging';
// On a drawer from the top edge whose content overflows it, so the stylesheet hands vertical touch moves back to scrolling.
const OVERFLOWING = 'data-muxui-overflowing';
// A press becomes a drag once it has moved this far, more along the drag's axis than across it; until then it is a tap,
// and a press that moves across first is left to the drawer's scroll.
const DRAG_SLOP = 8;

/** Sidebar's drawer comes from the inline-start edge, HeaderNav's from the top. */
export type DrawerEdge = 'inline-start' | 'top';

type DrawerOptions = {
  close: () => void;
  trigger: RefObject<HTMLElement | null>;
  edge: DrawerEdge;
  onExitComplete: () => void;
};

type DrawerDrag = {
  pointerId: number;
  x: number;
  y: number;
  live: boolean;
  from: number;
  size: number;
  // 1 or -1: which way along the axis is towards the edge.
  sign: number;
  samples: DragSample[];
};

/**
 * The pixels and the drag of a navigation drawer, on its overlay and panel while React Aria owns the modal, its focus and
 * its dismissal. It slides in on the modal spring and out on the modal-dismiss composite, its scrim fading with it. A
 * primary pointer pressed anywhere on the panel and moved along the drawer's axis drags it towards its edge one for one;
 * the release closes it through `close` past the dismiss distance or on a flick (the sheet's rule), and otherwise returns
 * it. Reduced motion places it at once, its release included, but the drag itself stays. A drawer from the top marks
 * whether its content overflows, since there a vertical touch move either scrolls or drags.
 */
function createDrawerMotion(overlay: HTMLElement, panel: HTMLElement, optionsRef: RefObject<DrawerOptions>) {
  const doc = overlay.ownerDocument;
  let shown: number | null = null;
  let open = false;
  let exiting = false;
  let reduced = false;
  let controls: AnimationPlaybackControls | null = null;
  let animationId = 0;
  let drag: DrawerDrag | null = null;
  let swallowUntil = 0;

  const write = (value: number) => {
    shown = Math.min(1, Math.max(0, value));
    overlay.style.setProperty(SHOWN, String(shown));
  };
  const rest = () => {
    shown = 1;
    overlay.style.removeProperty(SHOWN);
  };
  const stop = () => {
    animationId += 1;
    const running = controls;
    controls = null;
    running?.stop();
  };
  const finishExit = () => {
    if (!exiting) return;
    exiting = false;
    optionsRef.current.onExitComplete();
  };
  // Moves the drawer into place, or off its edge when leaving, or puts it there at once when no motion resolves.
  const move = (leaving: boolean) => {
    stop();
    const id = animationId;
    const to = leaving ? 0 : 1;
    const from = shown ?? to;
    const trigger = optionsRef.current.trigger.current;
    let transition: ValueAnimationTransition<number> | null = null;
    if (!reduced && from !== to) {
      if (leaving) transition = resolvedMotionTransition(panel, trigger, 'exit', 'modal');
      else {
        const spring = resolvedMotionSpring(panel, trigger, 'modal-enter', 'modal');
        transition = spring && { type: 'spring', visualDuration: spring.visualDuration, bounce: spring.bounce };
      }
    }
    const complete = () => {
      if (id !== animationId) return;
      controls = null;
      if (!leaving) {
        rest();
        return;
      }
      write(0);
      finishExit();
    };
    if (!transition) {
      complete();
      return;
    }
    write(from);
    controls = animate(from, to, { ...transition, onUpdate: (value) => { if (id === animationId) write(value); }, onComplete: complete });
  };

  const endDrag = () => {
    if (!drag) return;
    const { pointerId, live } = drag;
    drag = null;
    if (!live) return;
    panel.removeAttribute(DRAGGING);
    if (panel.hasPointerCapture(pointerId)) panel.releasePointerCapture(pointerId);
  };
  // A drag that ends without a release returns the drawer to its place.
  const cancelDrag = () => {
    const live = drag?.live;
    endDrag();
    if (live && open && !exiting) move(false);
  };
  const towards = (event: PointerEvent, current: DrawerDrag) => (optionsRef.current.edge === 'top' ? event.clientY - current.y : event.clientX - current.x) * current.sign;

  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    if (drag) cancelDrag();
    swallowUntil = 0;
    const { edge } = optionsRef.current;
    if (!open || exiting || event.button !== 0) return;
    const sign = edge === 'top' || getComputedStyle(panel).direction !== 'rtl' ? -1 : 1;
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, live: false, from: 1, size: 1, sign, samples: [] };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      cancelDrag();
      return;
    }
    const vertical = optionsRef.current.edge === 'top';
    if (!drag.live) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) < DRAG_SLOP && Math.abs(dy) < DRAG_SLOP) return;
      if (Math.abs(vertical ? dy : dx) <= Math.abs(vertical ? dx : dy)) {
        drag = null;
        return;
      }
      stop();
      drag.live = true;
      drag.from = shown ?? 1;
      drag.size = Math.max(1, vertical ? panel.offsetHeight : panel.offsetWidth);
      panel.setAttribute(DRAGGING, '');
      // Capturing the pointer also ends the press of the link or button it started on, which React Aria tracks by target.
      try {
        panel.setPointerCapture(event.pointerId);
      } catch {
        // A pointer that is no longer active cannot be captured; its pointerup or pointercancel still ends the drag.
      }
      // Text the press began to select before the drag took over is let go.
      const selection = doc.getSelection();
      if (selection && !selection.isCollapsed && panel.contains(selection.anchorNode)) selection.removeAllRanges();
    }
    const travel = towards(event, drag);
    trackDrag(drag.samples, event.timeStamp, travel);
    write(drag.from - travel / drag.size);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.live) {
      drag = null;
      return;
    }
    const travel = towards(event, drag);
    trackDrag(drag.samples, event.timeStamp, travel);
    const { samples, size } = drag;
    endDrag();
    // The release's click lands on whatever is under the pointer: it belongs to the drag, not a tap. iOS can hold a
    // click back by a few frames, so the window is wider than one task.
    swallowUntil = event.timeStamp + 300;
    if (dragDismisses(samples, travel, size)) optionsRef.current.close();
    else move(false);
  };
  const onPointerCancel = (event: PointerEvent) => {
    if (drag && event.pointerId === drag.pointerId) cancelDrag();
  };
  // Only the panel's own capture: a touch starts captured to what it lands on, which lets go once the drag begins.
  const onLostCapture = (event: PointerEvent) => {
    if (event.target === panel) onPointerCancel(event);
  };
  // A press on a link or an image would start the browser's own drag of it, which takes the pointer away.
  const onDragStart = (event: DragEvent) => event.preventDefault();
  const onClick = (event: MouseEvent) => {
    if (!swallowUntil) return;
    const swallow = event.timeStamp <= swallowUntil;
    swallowUntil = 0;
    if (!swallow) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const listeners = [
    ['pointerdown', onPointerDown],
    ['pointermove', onPointerMove],
    ['pointerup', onPointerUp],
    ['pointercancel', onPointerCancel],
    ['lostpointercapture', onLostCapture],
    ['dragstart', onDragStart],
  ] as const;
  for (const [type, listener] of listeners) panel.addEventListener(type, listener as EventListener);
  doc.addEventListener('click', onClick, true);

  const view = doc.defaultView;
  const resize = optionsRef.current.edge === 'top' && view?.ResizeObserver
    ? new view.ResizeObserver(() => panel.toggleAttribute(OVERFLOWING, panel.scrollHeight > panel.clientHeight + 1))
    : null;
  if (resize) {
    resize.observe(panel);
    for (const child of panel.children) resize.observe(child);
  }

  const disconnect = observeReducedMotion(overlay, optionsRef.current.trigger.current, (value) => {
    reduced = value;
    overlay.toggleAttribute(REDUCED_MARKER, value);
    if (!value || !controls) return;
    // A reduction puts a moving drawer where it is going at once; a drag in progress carries on.
    stop();
    if (open) rest();
    else {
      write(0);
      finishExit();
    }
  });

  return {
    setOpen(next: boolean) {
      if (next === open && (next || exiting || shown === 0)) return;
      open = next;
      if (next) {
        exiting = false;
        if (shown === null && !reduced) write(0);
        move(false);
        return;
      }
      endDrag();
      exiting = true;
      move(true);
    },
    destroy() {
      endDrag();
      stop();
      for (const [type, listener] of listeners) panel.removeEventListener(type, listener as EventListener);
      doc.removeEventListener('click', onClick, true);
      resize?.disconnect();
      panel.removeAttribute(OVERFLOWING);
      disconnect();
      overlay.style.removeProperty(SHOWN);
      overlay.removeAttribute(REDUCED_MARKER);
    },
  };
}

type DrawerMotion = ReturnType<typeof createDrawerMotion>;

/**
 * The motion of a MobileTrigger's drawer. Pass `overlayRef` and `panelRef` to the ModalOverlay and Modal, and
 * `isExiting` to the ModalOverlay, which React Aria then keeps until the drawer has slid out. `close` closes the
 * drawer after a drag, and `trigger` is the menu button, for its reduced-motion scope. The overlay also carries the
 * reduced-motion marker for what is inside it.
 */
export function useDrawerMotion({ open, close, trigger, edge }: { open: boolean; close: () => void; trigger: RefObject<HTMLElement | null>; edge: DrawerEdge }) {
  const [phase, setPhase] = React.useState({ open, exiting: false });
  if (phase.open !== open) setPhase({ open, exiting: !open });
  const [overlay, setOverlay] = React.useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = React.useState<HTMLDivElement | null>(null);
  const onExitComplete = React.useCallback(() => {
    setPhase((current) => (current.open || !current.exiting ? current : { ...current, exiting: false }));
  }, []);
  const optionsRef = React.useRef<DrawerOptions>({ close, trigger, edge, onExitComplete });
  optionsRef.current = { close, trigger, edge, onExitComplete };
  const motionRef = React.useRef<DrawerMotion | null>(null);
  useIsomorphicLayoutEffect(() => {
    if (!overlay || !panel) return undefined;
    const motion = createDrawerMotion(overlay, panel, optionsRef);
    motionRef.current = motion;
    return () => {
      motion.destroy();
      if (motionRef.current === motion) motionRef.current = null;
    };
  }, [overlay, panel]);
  useIsomorphicLayoutEffect(() => {
    motionRef.current?.setOpen(open);
  }, [open, overlay, panel]);
  return { overlayRef: setOverlay, panelRef: setPanel, isExiting: !open && phase.exiting };
}
