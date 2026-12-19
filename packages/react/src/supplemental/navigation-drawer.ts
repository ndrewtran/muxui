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
// On a scroller inside the drawer that scrolls along the drag's axis, so the stylesheet leaves its touch moves to it.
const OWN_SCROLL = 'data-muxui-own-scroll';
// A press becomes a drag once it has moved this far, more along the drag's axis than across it and towards the edge;
// until then it is a tap, and a press that moves across or away first is left to the drawer's scroll or its click. A
// touch gets more room, so a tap that wobbles within the browser's own tap tolerance stays a tap.
const MOUSE_SLOP = 8;
const TOUCH_SLOP = 12;
// Controls that make their own drags (a text selection, a slider) keep them; so does anything whose touch-action is none.
const OWN_DRAG = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]';
// The release's click belongs to the drag, not a tap. iOS can hold a click back by a few frames, so the window is wider
// than one task.
const SWALLOW_WINDOW = 300;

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
  slop: number;
  // Whether the drawer has moved, so the release's click is the drag's.
  moved: boolean;
  samples: DragSample[];
};

type ScrimPress = { pointerId: number; x: number; y: number; slop: number; moved: boolean };

// Mux's own lists that scroll up and down inside Sidebar's drawer. A browser computes `overflow-x: auto` for anything
// declared `overflow-y: auto`, exactly as for a row declared `overflow-x: auto`, so a few pixels of wide content would
// otherwise read as a sideways scroller and take the drag from the whole list.
const SCROLLS_DOWN = '.muxui-sidebar__nav-list';

// Whether `node` scrolls along the drag's axis: sideways for a drawer from the inline-start edge, up and down for one
// from the top.
function scrollsAlong(node: Element, vertical: boolean) {
  if (!vertical && node.matches(SCROLLS_DOWN)) return false;
  const style = getComputedStyle(node);
  const overflow = vertical ? style.overflowY : style.overflowX;
  if (overflow !== 'auto' && overflow !== 'scroll') return false;
  return vertical ? node.scrollHeight > node.clientHeight + 1 : node.scrollWidth > node.clientWidth + 1;
}

// Whether a press on `target` belongs to a control with its own drag, or to a scroller along the drag's axis, up to
// the panel.
function keepsOwnDrag(target: EventTarget | null, panel: HTMLElement, vertical: boolean) {
  if (!target || (target as Node).nodeType !== 1) return false;
  const element = target as Element;
  if (element.closest(OWN_DRAG)) return true;
  for (let node: Element | null = element; node && node !== panel; node = node.parentElement) {
    if (getComputedStyle(node).touchAction === 'none' || scrollsAlong(node, vertical)) return true;
  }
  return false;
}

/**
 * The pixels and the drag of a navigation drawer, on its overlay and panel while React Aria owns the modal, its focus and
 * its dismissal. It slides in on the modal spring and out on the modal-dismiss composite, its scrim fading with it. A
 * primary pointer pressed anywhere on the panel and moved along the drawer's axis drags it towards its edge one for one;
 * the release closes it through `close` past the dismiss distance or on a flick (the sheet's rule), and otherwise returns
 * it. Reduced motion places it at once, its release included, but the drag itself stays. A drawer from the top marks
 * whether its content overflows, since there a vertical touch move either scrolls or drags. A press that starts and
 * stays on the scrim may dismiss the drawer through React Aria's outside press; `shouldDismiss` says which may.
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
  // A drag that Escape or another close ended while the pointer was still down: its release's click is still the drag's.
  let releasePending: number | null = null;
  let scrimPress: ScrimPress | null = null;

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
    const { edge } = optionsRef.current;
    if (!open || exiting || event.button !== 0 || keepsOwnDrag(event.target, panel, edge === 'top')) return;
    // The stylesheet places the drawer by :dir(), so the drag reads the same.
    const sign = edge === 'top' || !panel.matches(':dir(rtl)') ? -1 : 1;
    const slop = event.pointerType === 'mouse' ? MOUSE_SLOP : TOUCH_SLOP;
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, live: false, from: 1, size: 1, sign, slop, moved: false, samples: [{ time: event.timeStamp, position: 0 }] };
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
      if (Math.abs(dx) < drag.slop && Math.abs(dy) < drag.slop) return;
      const along = vertical ? dy : dx;
      if (Math.abs(along) <= Math.abs(vertical ? dx : dy) || along * drag.sign <= 0) {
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
    if (shown !== drag.from) drag.moved = true;
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.live) {
      drag = null;
      return;
    }
    const travel = towards(event, drag);
    trackDrag(drag.samples, event.timeStamp, travel);
    const { samples, size, moved } = drag;
    endDrag();
    // The release's click lands on whatever is under the pointer: after a drag that moved the drawer it is the drag's.
    if (moved) swallowUntil = event.timeStamp + SWALLOW_WINDOW;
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
  // Every click in the window after a drag's release is the drag's: an engine's own click on the panel and a delayed
  // one that reaches a link alike. The next press ends the window.
  // A keyboard or script click, such as Enter on the link a drag left focused, is never the drag's: a script's click has
  // detail 0, and a key press ends the window (Firefox gives a key's click detail 1).
  const onClick = (event: MouseEvent) => {
    if (event.detail === 0 || event.timeStamp > swallowUntil) return;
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

  // Presses on the scrim, followed on the window ahead of React Aria's outside-press listeners on the document: one that
  // moves past the slop is a drag, never a tap. The window also hears the release of a drag a close ended.
  const view = doc.defaultView;
  const scrimMove = (event: PointerEvent) => {
    if (scrimPress && event.pointerId === scrimPress.pointerId && Math.hypot(event.clientX - scrimPress.x, event.clientY - scrimPress.y) >= scrimPress.slop) scrimPress.moved = true;
  };
  const onWindowDown = (event: PointerEvent) => {
    releasePending = null;
    swallowUntil = 0;
    scrimPress = event.isPrimary && event.target === overlay
      ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY, slop: event.pointerType === 'mouse' ? MOUSE_SLOP : TOUCH_SLOP, moved: false }
      : null;
  };
  const onWindowUp = (event: PointerEvent) => {
    scrimMove(event);
    if (event.pointerId !== releasePending) return;
    releasePending = null;
    swallowUntil = event.timeStamp + SWALLOW_WINDOW;
  };
  const onWindowKey = () => {
    swallowUntil = 0;
  };
  const windowListeners = [
    ['keydown', onWindowKey],
    ['pointerdown', onWindowDown],
    ['pointermove', scrimMove],
    ['pointerup', onWindowUp],
  ] as const;
  for (const [type, listener] of windowListeners) view?.addEventListener(type, listener as EventListener, true);

  // A drawer from the top marks whether its content overflows it, and every drawer marks the scrollers inside it that
  // scroll along its axis, whenever its size or its content changes: nodes or text, an attribute that can show, hide or
  // restyle a part (the marks themselves are not among them), or an image inside it loading.
  const vertical = optionsRef.current.edge === 'top';
  const measure = () => {
    if (vertical) panel.toggleAttribute(OVERFLOWING, panel.scrollHeight > panel.clientHeight + 1);
    for (const node of panel.querySelectorAll('*')) node.toggleAttribute(OWN_SCROLL, scrollsAlong(node, vertical));
  };
  // Content changes are measured once a frame, however many arrive: a control that restyles itself as it moves (a
  // Slider's thumb) writes on every pointer move.
  let frame: number | null = null;
  const schedule = () => {
    if (frame === null && view) frame = view.requestAnimationFrame(() => {
      frame = null;
      measure();
    });
  };
  const resize = view?.ResizeObserver ? new view.ResizeObserver(measure) : null;
  if (resize) {
    resize.observe(panel);
    for (const child of panel.children) resize.observe(child);
  }
  const mutations = view?.MutationObserver ? new view.MutationObserver(schedule) : null;
  mutations?.observe(panel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'open'] });
  // A load does not bubble, so the panel hears its images' loads while they are captured.
  panel.addEventListener('load', schedule, true);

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
      if (drag?.live && drag.moved) releasePending = drag.pointerId;
      endDrag();
      exiting = true;
      move(true);
    },
    // Whether React Aria's outside press on `target` dismisses the drawer: a press that started on the scrim and
    // stayed within the slop.
    shouldDismiss(target: Element) {
      return open && !exiting && target === overlay && scrimPress !== null && !scrimPress.moved;
    },
    destroy() {
      endDrag();
      stop();
      for (const [type, listener] of listeners) panel.removeEventListener(type, listener as EventListener);
      for (const [type, listener] of windowListeners) view?.removeEventListener(type, listener as EventListener, true);
      doc.removeEventListener('click', onClick, true);
      resize?.disconnect();
      mutations?.disconnect();
      panel.removeEventListener('load', schedule, true);
      if (frame !== null) view?.cancelAnimationFrame(frame);
      panel.removeAttribute(OVERFLOWING);
      for (const node of panel.querySelectorAll(`[${OWN_SCROLL}]`)) node.removeAttribute(OWN_SCROLL);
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
 * drawer after a drag, and `trigger` is the menu button, for its reduced-motion scope. Pass `isDismissable` and
 * `shouldCloseOnInteractOutside` to the ModalOverlay too, so a tap on the scrim closes the drawer through React Aria
 * as Escape does, while a drag on the scrim does not. The overlay also carries the reduced-motion marker for what is
 * inside it.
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
  const shouldCloseOnInteractOutside = React.useCallback((target: Element) => motionRef.current?.shouldDismiss(target) ?? false, []);
  return { overlayRef: setOverlay, panelRef: setPanel, isExiting: !open && phase.exiting, isDismissable: true, shouldCloseOnInteractOutside };
}
