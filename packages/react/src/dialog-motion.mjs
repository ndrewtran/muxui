import React from 'react';
import { animate } from 'motion/react';
import { UNSAFE_PortalProvider } from 'react-aria';
import { OverlayTriggerStateContext } from 'react-aria-components';
import { AriaModal } from './substrate.ts';
import { observeReducedMotion, resolvedMotionSpring, resolvedMotionTransition } from './motion.mjs';

const REDUCED_MARKER = 'data-muxui-motion-reduced';
const MODAL_INITIAL_Y = -8;
const MODAL_EXIT_Y = -8;
const MODAL_SETTLED_Y = 0;
const MODAL_INITIAL_SCALE = 0.97;
const MODAL_SETTLED_SCALE = 1;
const MODAL_Y_VARIABLE = '--muxui-modal-y';
const MODAL_SCALE_VARIABLE = '--muxui-modal-scale';
const SHEET_DRAGGING_ATTRIBUTE = 'data-muxui-state-dragging';
// How far the visible viewport is scrolled down the layout viewport, which the stylesheet adds to its height.
const SHEET_VIEWPORT_TOP_VARIABLE = '--muxui-dialog-viewport-top';
// A drag dismisses a panel when the pointer is released further towards its edge than the smaller of this distance and
// this share of the panel's size along the drag from where it was pressed, or when it is flung that way at least the
// flick distance at the flick speed or faster, in CSS pixels a second over the last 100 ms of the drag.
const DRAG_DISMISS_DISTANCE = 96;
const DRAG_DISMISS_SHARE = 0.5;
const DRAG_FLICK_DISTANCE = 16;
const DRAG_FLICK_SPEED = 800;
const DRAG_SPEED_WINDOW = 100;
// A drag starts on the grip or the title; a control inside the title keeps its own press.
const SHEET_DRAG_ZONES = '.muxui-dialog__grip, .muxui-dialog__title';
const SHEET_OWN_PRESS = 'a[href], area[href], button, input, select, textarea, label, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

function parseTranslate(value) {
  const match = /^\s*(-?(?:\d+\.?\d*|\.\d+))px(?:\s+(-?(?:\d+\.?\d*|\.\d+))px)?/u.exec(String(value ?? ''));
  return match ? Number(match[2] ?? match[1]) : MODAL_SETTLED_Y;
}

function parseScale(value) {
  const normalized = String(value ?? '').trim();
  if (!normalized || normalized === 'none') return MODAL_SETTLED_SCALE;
  const scale = Number(normalized.split(/\s+/u)[0]);
  return Number.isFinite(scale) && scale > 0 ? scale : MODAL_SETTLED_SCALE;
}

function readModalValues(node) {
  if (typeof window === 'undefined') return { opacity: 1, y: MODAL_SETTLED_Y, scale: MODAL_SETTLED_SCALE };
  const style = window.getComputedStyle(node);
  const opacity = Number(style.opacity);
  return {
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1,
    y: parseTranslate(style.getPropertyValue(MODAL_Y_VARIABLE)),
    scale: parseScale(style.getPropertyValue(MODAL_SCALE_VARIABLE)),
  };
}

function modalHiddenValues(fade = true) {
  return { opacity: fade ? 0 : 1, y: MODAL_EXIT_Y, scale: MODAL_INITIAL_SCALE };
}

function modalTargetValues(isOpen, fade) {
  return isOpen
    ? { opacity: 1, y: MODAL_SETTLED_Y, scale: MODAL_SETTLED_SCALE }
    : modalHiddenValues(fade);
}

// The panel runs the modal spring and exits on the modal-dismiss composite; the
// backdrop reads the same two composites in CSS, so both move in step.
function modalTransition(node, triggerNode, isOpen) {
  if (!isOpen) return resolvedMotionTransition(node, triggerNode, 'exit', 'modal');
  const spring = resolvedMotionSpring(node, triggerNode, 'modal-enter', 'modal');
  return spring && { type: 'spring', visualDuration: spring.visualDuration, bounce: spring.bounce };
}

function styleValues(node, values) {
  node.style.opacity = String(values.opacity);
  node.style.setProperty(MODAL_Y_VARIABLE, `${values.y}px`);
  node.style.setProperty(MODAL_SCALE_VARIABLE, String(values.scale));
}

/**
 * The inline styles a modal motion puts back once it settles. React Aria hides a modal node with inline styles of its own
 * until the node is ready, so a caller that owns the node's ref reads these there, before React Aria's layout effect runs.
 */
export function modalStyleSnapshot(node) {
  return {
    opacity: node.style.opacity,
    opacityPriority: node.style.getPropertyPriority('opacity'),
    y: node.style.getPropertyValue(MODAL_Y_VARIABLE),
    yPriority: node.style.getPropertyPriority(MODAL_Y_VARIABLE),
    scale: node.style.getPropertyValue(MODAL_SCALE_VARIABLE),
    scalePriority: node.style.getPropertyPriority(MODAL_SCALE_VARIABLE),
  };
}

function restoreStyles(node, original) {
  if (!original) return;
  if (original.opacity) node.style.setProperty('opacity', original.opacity, original.opacityPriority);
  else node.style.removeProperty('opacity');
  if (original.y) node.style.setProperty(MODAL_Y_VARIABLE, original.y, original.yPriority);
  else node.style.removeProperty(MODAL_Y_VARIABLE);
  if (original.scale) node.style.setProperty(MODAL_SCALE_VARIABLE, original.scale, original.scalePriority);
  else node.style.removeProperty(MODAL_SCALE_VARIABLE);
}

/**
 * Own the pixels of a finite modal open/close cycle while RAC retains portal,
 * focus, dismissal, and inertness ownership. Modal-only CSS variables compose
 * the panel's y/scale motion with each surface's existing centering transform.
 * `fade: false` keeps the panel at full opacity while it slides and scales, for
 * a panel with a backdrop filter: any fade shows the unfiltered page through it. `snapshot` is the node's
 * modalStyleSnapshot taken in its ref; without one the hook reads the node's styles when it first sees the node.
 */
export function useModalMotion({ node, snapshot, isOpen, triggerRef, fade = true, onExitComplete }) {
  const isOpenRef = React.useRef(Boolean(isOpen));
  const controlsRef = React.useRef(null);
  const valuesRef = React.useRef(null);
  const originalStylesRef = React.useRef(null);
  const animatedNodeRef = React.useRef(null);
  const phaseRef = React.useRef(null);
  const animationIdRef = React.useRef(0);
  const onExitCompleteRef = React.useRef(onExitComplete);
  onExitCompleteRef.current = onExitComplete;
  isOpenRef.current = Boolean(isOpen);

  const finishExit = React.useCallback((animationId) => {
    if (animationId !== animationIdRef.current || isOpenRef.current || phaseRef.current !== 'exit') return;
    phaseRef.current = null;
    controlsRef.current = null;
    onExitCompleteRef.current?.();
  }, []);

  const stopControls = React.useCallback((controls) => {
    controls?.stop();
    controls?.cancel?.();
    if (controlsRef.current === controls) controlsRef.current = null;
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!node || node.nodeType !== 1 || !node.isConnected) return undefined;
    originalStylesRef.current = snapshot ?? modalStyleSnapshot(node);
    valuesRef.current = null;
    return () => {
      animationIdRef.current += 1;
      stopControls(controlsRef.current);
      // A node let go of while it stays in the page, as when a Dialog becomes a sheet, keeps none of this motion's styles.
      if (node.isConnected) restoreStyles(node, originalStylesRef.current);
      valuesRef.current = null;
      originalStylesRef.current = null;
      animatedNodeRef.current = null;
    };
  }, [node, stopControls]);

  useIsomorphicLayoutEffect(() => {
    if (!node || node.nodeType !== 1 || !node.isConnected) return undefined;
    const disconnect = observeReducedMotion(node, triggerRef?.current, (reduced) => {
      node.toggleAttribute(REDUCED_MARKER, reduced);
      if (!reduced) return;
      animationIdRef.current += 1;
      stopControls(controlsRef.current);
      if (!node.isConnected) return;
      // A reduced close hides the panel at once, so it takes the faded values whether or not the panel fades.
      const target = modalTargetValues(Boolean(isOpenRef.current));
      styleValues(node, target);
      valuesRef.current = target;
      if (!isOpenRef.current && phaseRef.current === 'exit') finishExit(animationIdRef.current);
    });
    return () => {
      disconnect();
      node.removeAttribute(REDUCED_MARKER);
    };
  }, [finishExit, node, stopControls, triggerRef]);

  useIsomorphicLayoutEffect(() => {
    if (!node || node.nodeType !== 1 || !node.isConnected) return undefined;
    const animationId = animationIdRef.current + 1;
    animationIdRef.current = animationId;
    const initialOpen = Boolean(isOpen) && animatedNodeRef.current !== node;
    animatedNodeRef.current = node;
    const from = initialOpen ? modalHiddenValues(fade) : valuesRef.current ?? readModalValues(node);
    const to = modalTargetValues(Boolean(isOpen), fade);
    const transition = modalTransition(node, triggerRef?.current, Boolean(isOpen));
    let controls = null;
    let active = true;
    let completed = false;
    phaseRef.current = isOpen ? 'entry' : 'exit';

    const complete = () => {
      if (completed || !active || animationId !== animationIdRef.current || !node.isConnected) return;
      completed = true;
      if (controlsRef.current === controls) controlsRef.current = null;
      valuesRef.current = to;
      if (isOpen) restoreStyles(node, originalStylesRef.current);
      else styleValues(node, to);
      if (!isOpen) finishExit(animationId);
    };

    if (!transition) {
      complete();
      return () => {
        if (phaseRef.current === (isOpen ? 'entry' : 'exit')) phaseRef.current = null;
      };
    }

    const values = { opacity: from.opacity, y: from.y, scale: from.scale };
    const apply = (progress) => {
      if (!active || animationId !== animationIdRef.current || !node.isConnected) return;
      values.opacity = from.opacity + ((to.opacity - from.opacity) * progress);
      values.y = from.y + ((to.y - from.y) * progress);
      values.scale = from.scale + ((to.scale - from.scale) * progress);
      valuesRef.current = values;
      styleValues(node, values);
    };
    apply(0);
    controls = animate(0, 1, { ...transition, onUpdate: apply, onComplete: complete });
    controlsRef.current = controls;
    controls.then(() => {
      if (!active || animationId !== animationIdRef.current) return;
      complete();
    });
    return () => {
      active = false;
      if (node.isConnected) valuesRef.current = readModalValues(node);
      stopControls(controls);
      if (phaseRef.current === (isOpen ? 'entry' : 'exit')) phaseRef.current = null;
    };
  }, [fade, finishExit, isOpen, node, stopControls, triggerRef]);

  React.useEffect(() => () => {
    animationIdRef.current += 1;
    stopControls(controlsRef.current);
  }, [stopControls]);

  return null;
}

// The drag zone a press starts in, when it starts a drag of this sheet: a zone of this panel, and no control inside it.
function sheetDragZone(target, panel) {
  if (!target || target.nodeType !== 1) return null;
  const zone = target.closest(SHEET_DRAG_ZONES);
  if (!zone || zone.closest('.muxui-dialog') !== panel) return null;
  for (let node = target; node && node !== zone; node = node.parentElement) {
    if (node.matches(SHEET_OWN_PRESS)) return null;
  }
  return zone;
}

// How far down the sheet moves to leave: its resting top edge to the bottom of the viewport box it is fixed in.
function sheetHiddenY(node, y) {
  const rect = node.getBoundingClientRect();
  const box = node.closest('.muxui-dialog__backdrop')?.getBoundingClientRect();
  const bottom = box ? box.bottom : node.ownerDocument.documentElement.clientHeight;
  return Math.max(rect.height, bottom - (rect.top - y));
}

/**
 * Adds a drag's pointer position along its axis to `samples`, keeping only the last 100 ms (and at least two samples)
 * for the release's speed. The sheet and the navigation drawers share this and dragDismisses.
 */
export function trackDrag(samples, time, position) {
  samples.push({ time, position });
  while (samples.length > 2 && time - samples[0].time > DRAG_SPEED_WINDOW) samples.shift();
}

/**
 * Whether a released drag dismisses its panel: `distance` is the pointer's travel towards the panel's edge from where it
 * was pressed, `size` the panel's size along the drag, and `samples` positions from trackDrag that grow towards the edge.
 */
export function dragDismisses(samples, distance, size) {
  const first = samples[0];
  const last = samples[samples.length - 1];
  const elapsed = last.time - first.time;
  const speed = elapsed > 0 ? ((last.position - first.position) / elapsed) * 1000 : 0;
  return distance >= Math.min(DRAG_DISMISS_DISTANCE, size * DRAG_DISMISS_SHARE)
    || (distance >= DRAG_FLICK_DISTANCE && speed >= DRAG_FLICK_SPEED);
}

/**
 * The pixels and the drag of a sheet. The sheet rests at --muxui-modal-y 0 and slides up from below its box on the
 * modal spring and out on the modal-dismiss composite, without fading; the backdrop fades its scrim colour in CSS.
 * A primary pointer pressed on a drag zone moves it down one for one (never above rest) and, past rest up the screen,
 * scrolls its content; the release dismisses it through onDismiss or returns it to rest. A drag the sheet can no longer
 * make, or one whose resting place moves as the visible viewport changes, ends at rest. Reduced motion places it at once
 * and turns the drag off. The sheet's travel and viewport offset are written on `host`, the modal around the panel, so
 * the panel and the layer its overlays open in both read them. `optionsRef` holds the latest triggerRef, draggable,
 * onDismiss and onExitComplete.
 */
function createSheetMotion(node, host, optionsRef) {
  const view = node.ownerDocument.defaultView;
  const viewport = view?.visualViewport ?? null;
  let y = null;
  let open = false;
  let exiting = false;
  let reduced = false;
  let controls = null;
  let animationId = 0;
  let drag = null;
  let settleFrame = 0;

  const write = (value) => {
    y = Math.max(0, value);
    host.style.setProperty(MODAL_Y_VARIABLE, `${y}px`);
  };
  const rest = () => {
    y = 0;
    host.style.removeProperty(MODAL_Y_VARIABLE);
  };
  const stop = () => {
    animationId += 1;
    const running = controls;
    controls = null;
    running?.stop();
  };
  const cancelSettle = () => {
    if (settleFrame) view?.cancelAnimationFrame(settleFrame);
    settleFrame = 0;
  };
  const finishExit = () => {
    if (!exiting) return;
    exiting = false;
    optionsRef.current.onExitComplete?.();
  };
  // Moves the sheet to rest, or out of view when leaving, or puts it there at once when no motion resolves.
  const move = (leaving) => {
    stop();
    const id = animationId;
    const to = leaving ? sheetHiddenY(node, y ?? 0) : 0;
    const from = y ?? to;
    const trigger = optionsRef.current.triggerRef?.current;
    let transition = null;
    if (!reduced && from !== to) {
      if (leaving) {
        transition = resolvedMotionTransition(node, trigger, 'exit', 'modal');
      } else {
        const spring = resolvedMotionSpring(node, trigger, 'modal-enter', 'modal');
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
      write(to);
      finishExit();
    };
    if (!transition) {
      complete();
      return;
    }
    write(from);
    controls = animate(from, to, {
      ...transition,
      onUpdate: (value) => {
        if (id === animationId) write(value);
      },
      onComplete: complete,
    });
  };
  const endDrag = () => {
    if (!drag) return;
    const { pointerId } = drag;
    drag = null;
    node.removeAttribute(SHEET_DRAGGING_ATTRIBUTE);
    if (node.hasPointerCapture?.(pointerId)) node.releasePointerCapture(pointerId);
  };
  const canDrag = () => open && !exiting && !reduced && Boolean(optionsRef.current.draggable);
  const track = (event) => trackDrag(drag.samples, event.timeStamp, event.clientY);

  // A drag that ends without a release, such as one whose release never arrived because the mouse button was let go
  // outside the window, returns to rest.
  const cancelDrag = () => {
    endDrag();
    move(false);
  };

  const onPointerDown = (event) => {
    if (event.isPrimary === false) return;
    if (drag) cancelDrag();
    if (!canDrag() || event.button !== 0 || !sheetDragZone(event.target, node)) return;
    // The press keeps focus, and the selection of a focused field, where they are, and selects no text.
    event.preventDefault();
    cancelSettle();
    stop();
    drag = { pointerId: event.pointerId, startY: event.clientY, origin: y ?? 0, scrollTop: node.scrollTop, samples: [{ time: event.timeStamp, position: event.clientY }] };
    node.setAttribute(SHEET_DRAGGING_ATTRIBUTE, '');
    try {
      node.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that is no longer active cannot be captured; its pointerup or pointercancel still ends the drag.
    }
  };
  const onPointerMove = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      cancelDrag();
      return;
    }
    track(event);
    // Down the screen the drag moves the sheet. Past its resting place up the screen it scrolls the sheet's content, as a
    // swipe on the content would, so a header taller than the sheet never keeps the rest out of reach.
    const travel = drag.origin + event.clientY - drag.startY;
    write(travel);
    node.scrollTop = drag.scrollTop + Math.max(0, -travel);
  };
  const onPointerUp = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    track(event);
    const { samples } = drag;
    // The pointer's own travel, not the sheet's place: a press while the sheet slides in starts below rest.
    const distance = event.clientY - drag.startY;
    endDrag();
    if (!dragDismisses(samples, distance, node.getBoundingClientRect().height)) {
      move(false);
      return;
    }
    optionsRef.current.onDismiss?.();
    // An owner that keeps the Dialog open has rejected the close by the next frame, so the sheet then returns to rest.
    if (open && !exiting && view) {
      settleFrame = view.requestAnimationFrame(() => {
        settleFrame = 0;
        if (open && !exiting) move(false);
      });
    }
  };
  const onPointerCancel = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    endDrag();
    move(false);
  };
  // A press that would start a drag moves neither focus nor the text selection, in engines that still send mousedown.
  const onMouseDown = (event) => {
    if (event.button === 0 && canDrag() && sheetDragZone(event.target, node)) event.preventDefault();
  };
  const listeners = [
    ['pointerdown', onPointerDown],
    ['pointermove', onPointerMove],
    ['pointerup', onPointerUp],
    ['pointercancel', onPointerCancel],
    ['lostpointercapture', onPointerCancel],
    ['mousedown', onMouseDown],
  ];
  for (const [type, listener] of listeners) node.addEventListener(type, listener);

  // The sheet's bottom edge follows the visible viewport, which an on-screen keyboard shrinks and scrolls; a drag across
  // such a change would leave the sheet behind the pointer, so it ends. React Aria holds --visual-viewport-height while
  // the page is pinch-zoomed, so the scroll is held with it and the sheet keeps its place.
  let placed = null;
  const onViewportChange = () => {
    if (viewport.scale > 1) return;
    // A narrower viewport rewraps the sheet, and a shorter or scrolled one moves its bottom edge.
    const next = `${viewport.offsetTop} ${viewport.width} ${viewport.height}`;
    if (next === placed) return;
    placed = next;
    host.style.setProperty(SHEET_VIEWPORT_TOP_VARIABLE, `${viewport.offsetTop}px`);
    if (drag) cancelDrag();
  };
  if (viewport) {
    onViewportChange();
    viewport.addEventListener('resize', onViewportChange);
    viewport.addEventListener('scroll', onViewportChange);
  }

  const disconnect = observeReducedMotion(node, optionsRef.current.triggerRef?.current, (value) => {
    reduced = value;
    node.toggleAttribute(REDUCED_MARKER, value);
    if (!value) return;
    // A reduction ends a drag and puts the sheet where it is going at once.
    cancelSettle();
    endDrag();
    stop();
    if (open) {
      rest();
    } else if (exiting) {
      write(sheetHiddenY(node, y ?? 0));
      finishExit();
    }
  });

  return {
    setOpen(next) {
      open = next;
      cancelSettle();
      if (next) {
        exiting = false;
        if (y === null && !reduced) write(sheetHiddenY(node, 0));
        move(false);
        return;
      }
      endDrag();
      exiting = true;
      move(true);
    },
    // A drag the sheet can no longer make, as when the Dialog stops being dismissable, returns to rest.
    refresh() {
      if (drag && !canDrag()) cancelDrag();
    },
    // The panel keeps none of the sheet's styles, so a Dialog that stops being a sheet rests where its stylesheet puts it.
    destroy() {
      cancelSettle();
      endDrag();
      stop();
      for (const [type, listener] of listeners) node.removeEventListener(type, listener);
      viewport?.removeEventListener('resize', onViewportChange);
      viewport?.removeEventListener('scroll', onViewportChange);
      disconnect();
      host.style.removeProperty(MODAL_Y_VARIABLE);
      host.style.removeProperty(SHEET_VIEWPORT_TOP_VARIABLE);
      node.removeAttribute(REDUCED_MARKER);
    },
  };
}

// Runs a sheet's motion on its panel node, writing its styles on host; inert while node is null.
function useSheetMotion({ node, host, isOpen, triggerRef, draggable, onDismiss, onExitComplete }) {
  const optionsRef = React.useRef(null);
  optionsRef.current = { triggerRef, draggable, onDismiss, onExitComplete };
  const motionRef = React.useRef(null);
  useIsomorphicLayoutEffect(() => {
    if (!node || node.nodeType !== 1 || !node.isConnected || !host) return undefined;
    const motion = createSheetMotion(node, host, optionsRef);
    motionRef.current = motion;
    return () => {
      motion.destroy();
      if (motionRef.current === motion) motionRef.current = null;
    };
  }, [host, node]);
  useIsomorphicLayoutEffect(() => {
    motionRef.current?.setOpen(Boolean(isOpen));
  }, [isOpen, node]);
  useIsomorphicLayoutEffect(() => {
    motionRef.current?.refresh();
  }, [draggable]);
}

/**
 * Motion owns the panel pixels while RAC owns the modal lifecycle and focus behavior.
 * The parent supplies isExiting so RAC retains the portal until onExitComplete fires.
 * A sheet runs the sheet motion instead of the modal one, and `draggable` lets a drag dismiss it. The overlays a sheet's
 * content opens portal into the sheet's layer through React Aria's portal provider, unless one names its own container.
 */
export function DialogMotion({ children, originRef, sheet = false, draggable = true, onExitComplete }) {
  const state = React.useContext(OverlayTriggerStateContext);
  const isOpen = Boolean(state?.isOpen);
  const [modalNode, setModalNode] = React.useState(null);
  const [layer, setLayer] = React.useState(null);
  // Until the layer is in the page an overlay opened inside the sheet renders nothing, then portals into it.
  const getSheetLayer = React.useCallback(() => layer, [layer]);
  const panel = modalNode?.querySelector('.muxui-dialog') ?? null;
  useModalMotion({
    node: sheet ? null : panel,
    isOpen,
    triggerRef: originRef,
    onExitComplete,
  });
  // A drag dismisses through the overlay's own close, the path Escape and an outside press take.
  useSheetMotion({
    node: sheet ? panel : null,
    host: sheet ? modalNode : null,
    isOpen,
    triggerRef: originRef,
    draggable,
    onDismiss: state?.close,
    onExitComplete,
  });

  const assignModalRef = React.useCallback((node) => {
    setModalNode(node);
  }, []);

  // The provider is always there, so a change of presentation keeps the content mounted; a centred Dialog's provider
  // hands its overlays to whatever container the page already gives them. A sheet's layer sits on its resting bottom
  // edge and moves with it (see .muxui-dialog__layer), so an overlay React Aria places in it against a trigger in the
  // sheet moves with that trigger and is never placed again.
  return React.createElement(AriaModal, { ref: assignModalRef, className: 'muxui-dialog__modal' },
    React.createElement(UNSAFE_PortalProvider, { getContainer: sheet ? getSheetLayer : undefined }, children),
    sheet ? React.createElement('div', { ref: setLayer, className: 'muxui-dialog__layer' }) : null);
}
